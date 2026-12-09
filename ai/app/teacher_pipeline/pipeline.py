from __future__ import annotations

import hashlib
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse
from uuid import uuid4

from ..config import Settings
from ..curriculum import Topic
from ..retrieval import HybridRetriever
from ..schemas import Chunk, TeacherUploadRecord, TeacherUploadRequest
from ..store import AuditLog, ChromaChunkStore, QuestionCacheStore, UploadStore
from .chunking import chunk_text
from .extraction import (
    ExtractionError,
    UploadValidationError,
    clean_text,
    decode_base64,
    detect_language,
    extract_document,
    scan_bytes,
    validate_upload,
)
from .topic_classifier import classify_topic


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _as_aware(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


class TeacherPipeline:
    def __init__(
        self,
        *,
        settings: Settings,
        upload_store: UploadStore,
        chunk_store: ChromaChunkStore,
        retriever: HybridRetriever,
        question_cache: QuestionCacheStore,
        audit: AuditLog,
    ):
        self.settings = settings
        self.upload_store = upload_store
        self.chunk_store = chunk_store
        self.retriever = retriever
        self.question_cache = question_cache
        self.audit = audit

    def _event(self, record: TeacherUploadRecord, event: str, actor: str, details: dict | None = None) -> None:
        record.audit.append(
            {
                "event": event,
                "actor": actor,
                "at": _now().isoformat(),
                "details": details or {},
            }
        )
        record.updated_at = _now()

    def _reject_record(self, record: TeacherUploadRecord, reason: str, actor: str) -> TeacherUploadRecord:
        record.status = "rejected"
        record.rejection_reason = reason
        record.reviewed_by = actor
        record.reviewed_at = _now()
        self._event(record, "rejected", actor, {"reason": reason})
        self.upload_store.upsert_record(record)
        return record

    def _base_record(
        self,
        *,
        upload_id: str,
        owner_id: str,
        teacher_name: str | None,
        original_name: str,
        mime_type: str,
        kind: str,
        version: int,
        previous_upload_id: str | None,
        source_url: str | None,
    ) -> TeacherUploadRecord:
        now = _now()
        return TeacherUploadRecord(
            upload_id=upload_id,
            owner_id=owner_id,
            teacher_name=teacher_name,
            original_name=original_name,
            mime_type=mime_type,
            kind=kind,
            version=version,
            previous_upload_id=previous_upload_id,
            source_url=source_url,
            status="received",
            audit=[],
            created_at=now,
            updated_at=now,
        )

    def create_upload(
        self,
        request: TeacherUploadRequest,
        *,
        owner_id: str,
        teacher_name: str | None = None,
    ) -> TeacherUploadRecord:
        kind = request.kind
        if kind == "pdf":
            content = decode_base64(request.content_base64 or "")
            original_name = Path(request.filename or "upload.pdf").name
            mime_type = request.mime_type or "application/pdf"
            source_url = None
            size_bytes = len(content)
        elif kind == "text":
            content = (request.text or "").encode("utf-8")
            original_name = Path(request.filename or "upload.txt").name
            mime_type = request.mime_type or "text/plain"
            source_url = None
            size_bytes = len(content)
        else:
            content = None
            source_url = request.url
            url_path = urlparse(request.url or "").path.rsplit("/", 1)[-1]
            original_name = Path(request.filename or url_path or "url-upload").name
            mime_type = request.mime_type or "text/html"
            size_bytes = 1

        latest = self.upload_store.latest_version(owner_id, original_name)
        version = latest.version + 1 if latest else 1
        upload_id = uuid4().hex
        record = self._base_record(
            upload_id=upload_id,
            owner_id=owner_id,
            teacher_name=teacher_name,
            original_name=original_name,
            mime_type=mime_type,
            kind=kind,
            version=version,
            previous_upload_id=latest.upload_id if latest else None,
            source_url=source_url,
        )
        self._event(
            record,
            "upload_received",
            owner_id,
            {"kind": kind, "filename": original_name, "size_bytes": size_bytes},
        )

        try:
            validate_upload(
                kind=kind,
                filename=request.url if kind == "url" else original_name,
                mime_type=mime_type,
                size_bytes=size_bytes,
                max_bytes=self.settings.teacher_upload_max_bytes,
            )
        except UploadValidationError as exc:
            return self._reject_record(record, str(exc), owner_id)

        if content is not None:
            scan = scan_bytes(
                content,
                filename=original_name,
                clamav_host=self.settings.clamav_host,
                clamav_port=self.settings.clamav_port,
            )
            self._event(record, "scanned", "system", {"scanner": scan.scanner, "findings": scan.findings})
            if not scan.clean:
                return self._reject_record(record, "; ".join(scan.findings), "system")

        try:
            document = extract_document(
                kind=kind,
                content=content,
                url=request.url,
                ocr_enabled=self.settings.ocr_enabled,
                max_bytes=self.settings.teacher_upload_max_bytes,
            )
        except (UploadValidationError, ExtractionError) as exc:
            return self._reject_record(record, str(exc), "system")

        cleaned = clean_text(document.text)
        if not cleaned:
            return self._reject_record(record, "No readable text remained after cleaning.", "system")
        language = detect_language(cleaned)
        classification = classify_topic(cleaned)
        topic = request.topic.value if request.topic else classification.topic
        status = "pending_review" if topic else "pending_topic_confirmation"

        drafts = chunk_text(cleaned, min_tokens=300, max_tokens=500, overlap=50)
        chunk_ids = [f"{upload_id}:{version}:{index}" for index in range(len(drafts))]

        safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", original_name) or "upload"
        upload_dir = self.settings.raw_uploads_dir / upload_id
        upload_dir.mkdir(parents=True, exist_ok=True)
        if kind == "url":
            storage_path = upload_dir / "source.txt"
            storage_path.write_text(cleaned, encoding="utf-8")
        else:
            storage_path = upload_dir / safe_name
            storage_path.write_bytes(content or b"")

        record.mime_type = mime_type
        record.size_bytes = len(content) if content is not None else len(cleaned.encode("utf-8"))
        record.checksum = hashlib.sha256((content if content is not None else cleaned.encode("utf-8"))).hexdigest()
        record.storage_path = str(storage_path)
        record.language = language
        record.topic = topic
        record.topic_confidence = classification.confidence
        record.extracted_text = cleaned
        record.extracted_text_preview = cleaned[:500]
        record.chunk_count = len(drafts)
        record.chunk_ids = chunk_ids
        record.status = status
        record.off_topic = classification.off_topic
        record.source_url = document.source_url or source_url
        self._event(
            record,
            "extracted",
            "system",
            {"pages": document.pages, "language": language, "characters": len(cleaned)},
        )
        self._event(
            record,
            "classified",
            "system",
            {
                "suggested_topic": classification.topic,
                "confidence": classification.confidence,
                "needs_confirmation": classification.needs_confirmation,
                "off_topic": classification.off_topic,
            },
        )
        self._event(record, "chunked", "system", {"chunks": len(drafts)})
        self._event(record, status, "system", {"topic": topic})
        self.upload_store.upsert_record(record)
        return record

    def confirm_topic(self, upload_id: str, *, owner_id: str, topic: Topic) -> TeacherUploadRecord:
        record = self.get_upload(upload_id, owner_id=owner_id)
        if record.status not in {"pending_topic_confirmation", "pending_review"}:
            raise ValueError(f"Cannot confirm a topic for an upload in status {record.status}.")
        record.topic = topic.value
        drafts = chunk_text(record.extracted_text, min_tokens=300, max_tokens=500, overlap=50)
        record.chunk_count = len(drafts)
        record.chunk_ids = [f"{record.upload_id}:{record.version}:{index}" for index in range(len(drafts))]
        record.status = "pending_review"
        self._event(record, "topic_confirmed", owner_id, {"topic": topic.value, "chunks": len(drafts)})
        self.upload_store.upsert_record(record)
        return record

    def _build_chunks(
        self,
        record: TeacherUploadRecord,
        *,
        approved_at: datetime,
        expires_at: datetime,
    ) -> list[Chunk]:
        if not record.topic:
            raise ValueError("A confirmed topic is required before approval.")
        drafts = chunk_text(record.extracted_text, min_tokens=300, max_tokens=500, overlap=50)
        metadata = {
            "original_name": record.original_name,
            "teacher_name": record.teacher_name,
            "language": record.language,
            "topic_confidence": record.topic_confidence,
        }
        if record.source_url:
            metadata["source_url"] = record.source_url
        return [
            Chunk(
                chunk_id=f"{record.upload_id}:{record.version}:{index}",
                source_id=record.upload_id,
                source_version=record.version,
                topic=Topic(record.topic),
                scope="teacher",
                owner_id=record.owner_id,
                text=draft.text,
                token_count=draft.token_count,
                heading=draft.heading,
                page=draft.page,
                status="approved",
                approved_at=approved_at,
                expires_at=expires_at,
                metadata=metadata,
            )
            for index, draft in enumerate(drafts)
        ]

    def _deactivate_previous(self, record: TeacherUploadRecord, reviewer: str) -> None:
        if not record.previous_upload_id:
            return
        previous = self.upload_store.get_record(record.previous_upload_id)
        if previous is None or previous.status != "approved":
            return
        self._remove_chunks(previous.upload_id)
        previous.status = "revoked"
        previous.reviewed_by = reviewer
        previous.reviewed_at = _now()
        self._event(previous, "revoked_by_new_version", reviewer, {"new_upload_id": record.upload_id})
        self.upload_store.upsert_record(previous)

    def _remove_chunks(self, source_id: str) -> None:
        self.retriever.delete_source(source_id)
        self.question_cache.invalidate_source(source_id)

    def approve(self, upload_id: str, *, reviewer: str) -> TeacherUploadRecord:
        record = self.get_upload(upload_id, staff=True)
        if record.status not in {"pending_review", "pending_topic_confirmation"}:
            raise ValueError(f"Cannot approve an upload in status {record.status}.")
        if not record.topic:
            raise ValueError("The upload needs a confirmed topic before approval.")
        now = _now()
        expires_at = now + timedelta(days=self.settings.teacher_content_ttl_days)
        self._deactivate_previous(record, reviewer)
        chunks = self._build_chunks(record, approved_at=now, expires_at=expires_at)
        if not chunks:
            raise ValueError("No chunks were produced from the upload.")
        self.retriever.ingest(chunks)
        self.question_cache.invalidate_source(record.upload_id)
        record.status = "approved"
        record.approved_at = now
        record.expires_at = expires_at
        record.reviewed_by = reviewer
        record.reviewed_at = now
        record.rejection_reason = None
        record.chunk_count = len(chunks)
        record.chunk_ids = [chunk.chunk_id for chunk in chunks]
        self._event(
            record,
            "approved",
            reviewer,
            {"chunks": len(chunks), "expires_at": expires_at.isoformat()},
        )
        self.upload_store.upsert_record(record)
        self.audit.append(
            "teacher_upload_approved",
            reviewer,
            record.upload_id,
            {"chunks": len(chunks), "topic": record.topic, "owner_id": record.owner_id},
        )
        return record

    def reject(self, upload_id: str, *, reviewer: str, note: str | None = None) -> TeacherUploadRecord:
        record = self.get_upload(upload_id, staff=True)
        self._remove_chunks(record.upload_id)
        record.status = "rejected"
        record.rejection_reason = note or "Rejected during staff review."
        record.review_note = note
        record.reviewed_by = reviewer
        record.reviewed_at = _now()
        self._event(record, "rejected_by_staff", reviewer, {"note": note})
        self.upload_store.upsert_record(record)
        self.audit.append("teacher_upload_rejected", reviewer, record.upload_id, {"note": note})
        return record

    def revoke(self, upload_id: str, *, reviewer: str, note: str | None = None) -> TeacherUploadRecord:
        record = self.get_upload(upload_id, staff=True)
        self._remove_chunks(record.upload_id)
        record.status = "revoked"
        record.review_note = note
        record.reviewed_by = reviewer
        record.reviewed_at = _now()
        self._event(record, "revoked", reviewer, {"note": note})
        self.upload_store.upsert_record(record)
        self.audit.append("teacher_upload_revoked", reviewer, record.upload_id, {"note": note})
        return record

    def archive(self, upload_id: str, *, owner_id: str, note: str | None = None) -> TeacherUploadRecord:
        record = self.get_upload(upload_id, owner_id=owner_id)
        self._remove_chunks(record.upload_id)
        record.status = "archived"
        record.review_note = note
        record.reviewed_by = owner_id
        record.reviewed_at = _now()
        self._event(record, "archived", owner_id, {"note": note})
        self.upload_store.upsert_record(record)
        self.audit.append("teacher_upload_archived", owner_id, record.upload_id, {"note": note})
        return record

    def expire_due(self) -> int:
        now = _now()
        expired = 0
        for record in self.upload_store.list_records(status="approved"):
            expires_at = _as_aware(record.expires_at)
            if expires_at is None or expires_at > now:
                continue
            self._remove_chunks(record.upload_id)
            record.status = "expired"
            self._event(record, "expired", "system", {"expires_at": expires_at.isoformat()})
            self.upload_store.upsert_record(record)
            self.audit.append("teacher_upload_expired", "system", record.upload_id, {})
            expired += 1
        return expired

    def get_upload(self, upload_id: str, *, owner_id: str | None = None, staff: bool = False) -> TeacherUploadRecord:
        record = self.upload_store.get_record(upload_id)
        if record is None:
            raise KeyError(f"Unknown upload: {upload_id}")
        if owner_id is not None and record.owner_id != owner_id and not staff:
            raise PermissionError("This upload belongs to another teacher.")
        return record

    def list_uploads(self, *, owner_id: str | None = None, status: str | None = None) -> list[TeacherUploadRecord]:
        return self.upload_store.list_records(owner_id=owner_id, status=status)
