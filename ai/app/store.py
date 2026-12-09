from __future__ import annotations

import copy
import hashlib
import json
import os
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable

from .schemas import Chunk, GeneratedQuestion, TeacherUploadRecord


def _now() -> datetime:
    return datetime.now(timezone.utc)


class JsonStore:
    """Small atomic JSON store for uploads, cached questions, and audit events."""

    def __init__(self, path: Path, default: dict[str, Any] | None = None):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._default = copy.deepcopy(default or {})
        self._data: dict[str, Any] = {}
        self._load()

    def _load(self) -> None:
        if not self.path.exists():
            self._data = copy.deepcopy(self._default)
            self._save()
            return
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
            self._data = raw if isinstance(raw, dict) else copy.deepcopy(self._default)
        except (json.JSONDecodeError, OSError):
            self._data = copy.deepcopy(self._default)
            self._save()

    def _save(self) -> None:
        tmp = self.path.with_suffix(self.path.suffix + ".tmp")
        tmp.write_text(json.dumps(self._data, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
        os.replace(tmp, self.path)

    def read(self) -> dict[str, Any]:
        with self._lock:
            return copy.deepcopy(self._data)

    def write(self, data: dict[str, Any]) -> None:
        with self._lock:
            self._data = copy.deepcopy(data)
            self._save()

    def upsert(self, key: str, value: dict[str, Any]) -> None:
        with self._lock:
            self._data[key] = copy.deepcopy(value)
            self._save()

    def get(self, key: str) -> dict[str, Any] | None:
        with self._lock:
            value = self._data.get(key)
            return copy.deepcopy(value) if value is not None else None

    def all(self) -> dict[str, dict[str, Any]]:
        with self._lock:
            return copy.deepcopy(self._data)

    def delete(self, key: str) -> bool:
        with self._lock:
            if key not in self._data:
                return False
            del self._data[key]
            self._save()
            return True

    def clear(self) -> None:
        with self._lock:
            self._data = {}
            self._save()

    def count(self) -> int:
        with self._lock:
            return len(self._data)


class ChromaChunkStore:
    """ChromaDB collection backed by the all-MiniLM-L6-v2 embedding model.

    Chroma's ONNX MiniLM function is the all-MiniLM-L6-v2 model. Documents are
    embedded explicitly before upsert, so the vector DB never stores an
    unembedded chunk. The full chunk payload is also kept in metadata so the
    service can reconstruct typed chunks without a second database.
    """

    def __init__(
        self,
        *,
        path: Path | None = None,
        client=None,
        collection_name: str = "ecogyaan_chunks",
        embedding_function=None,
    ):
        import chromadb

        if client is None:
            if path is None:
                raise ValueError("A Chroma path or client is required.")
            client = chromadb.PersistentClient(path=str(path))
        self.client = client
        self.collection_name = collection_name
        if embedding_function is None:
            from chromadb.utils.embedding_functions import ONNXMiniLM_L6_V2

            embedding_function = ONNXMiniLM_L6_V2()
        self.embedding_function = embedding_function
        self.collection = self._get_collection()

    def _get_collection(self):
        return self.client.get_or_create_collection(
            name=self.collection_name,
            embedding_function=self.embedding_function,
            metadata={"hnsw:space": "cosine"},
        )

    @staticmethod
    def _chunk_metadata(chunk: Chunk) -> dict[str, Any]:
        expires = chunk.expires_at
        if expires is not None and expires.tzinfo is None:
            expires = expires.replace(tzinfo=timezone.utc)
        return {
            "chunk_id": chunk.chunk_id,
            "source_id": chunk.source_id,
            "source_version": chunk.source_version,
            "topic": chunk.topic.value,
            "scope": chunk.scope,
            "owner_id": chunk.owner_id or "",
            "status": chunk.status,
            "expires_at": expires.timestamp() if expires else 0.0,
            "heading": chunk.heading or "",
            "page": chunk.page or 0,
            "token_count": chunk.token_count,
            "payload": chunk.model_dump_json(),
        }

    @staticmethod
    def _chunk_from_metadata(metadata: dict[str, Any] | None) -> Chunk | None:
        if not metadata:
            return None
        payload = metadata.get("payload")
        if not payload:
            return None
        return Chunk.model_validate_json(payload)

    def upsert_chunks(self, chunks: Iterable[Chunk]) -> int:
        rows = list(chunks)
        if not rows:
            return 0
        ids = [chunk.chunk_id for chunk in rows]
        documents = [chunk.text for chunk in rows]
        metadatas = [self._chunk_metadata(chunk) for chunk in rows]
        # Embed with all-MiniLM-L6-v2 before the vectors are written to Chroma.
        embeddings = self.embedding_function(documents)
        self.collection.upsert(
            ids=ids,
            documents=documents,
            metadatas=metadatas,
            embeddings=embeddings,
        )
        return len(rows)

    def list_chunks(self) -> list[Chunk]:
        result = self.collection.get(include=["metadatas"])
        metadatas = result.get("metadatas") or []
        chunks = [self._chunk_from_metadata(metadata) for metadata in metadatas]
        return [chunk for chunk in chunks if chunk is not None]

    def get_chunk(self, chunk_id: str) -> Chunk | None:
        result = self.collection.get(ids=[chunk_id], include=["metadatas"])
        metadatas = result.get("metadatas") or []
        if not metadatas:
            return None
        return self._chunk_from_metadata(metadatas[0])

    def delete_source(self, source_id: str, source_version: int | None = None) -> int:
        where: dict[str, Any] = {"source_id": source_id}
        if source_version is not None:
            where = {"$and": [{"source_id": source_id}, {"source_version": source_version}]}
        before = self.collection.count()
        self.collection.delete(where=where)
        after = self.collection.count()
        return max(0, before - after)

    def approved(self) -> list[Chunk]:
        now = _now().timestamp()
        where = {
            "$and": [
                {"status": "approved"},
                {
                    "$or": [
                        {"expires_at": 0},
                        {"expires_at": {"$gt": now}},
                    ]
                },
            ]
        }
        result = self.collection.get(where=where, include=["metadatas"])
        metadatas = result.get("metadatas") or []
        chunks = [self._chunk_from_metadata(metadata) for metadata in metadatas]
        return [chunk for chunk in chunks if chunk is not None]

    def count(self) -> int:
        return self.collection.count()

    def clear(self) -> None:
        self.client.delete_collection(self.collection_name)
        self.collection = self._get_collection()

    def stats(self) -> dict[str, Any]:
        approved = self.approved()
        topics: dict[str, int] = {}
        for chunk in approved:
            topics[chunk.topic.value] = topics.get(chunk.topic.value, 0) + 1
        return {
            "chunks": self.count(),
            "approved": len(approved),
            "topics": topics,
            "embedding_model": "all-MiniLM-L6-v2",
        }


class UploadStore(JsonStore):
    def upsert_record(self, record: TeacherUploadRecord) -> TeacherUploadRecord:
        self.upsert(record.upload_id, record.model_dump(mode="json"))
        return record

    def get_record(self, upload_id: str) -> TeacherUploadRecord | None:
        value = self.get(upload_id)
        return TeacherUploadRecord.model_validate(value) if value else None

    def list_records(self, owner_id: str | None = None, status: str | None = None) -> list[TeacherUploadRecord]:
        records = [TeacherUploadRecord.model_validate(value) for value in self.all().values()]
        if owner_id is not None:
            records = [record for record in records if record.owner_id == owner_id]
        if status is not None:
            records = [record for record in records if record.status == status]
        return sorted(records, key=lambda record: record.created_at or _now(), reverse=True)

    def latest_version(self, owner_id: str, original_name: str) -> TeacherUploadRecord | None:
        matching = [
            record
            for record in self.list_records(owner_id=owner_id)
            if (record.original_name or "").casefold() == original_name.casefold()
        ]
        return max(matching, key=lambda record: record.version, default=None)


class QuestionCacheStore(JsonStore):
    """Cache keyed by (topic, level, source version). Values are question lists."""

    @staticmethod
    def make_key(topic: str, level: int, source_version: str) -> str:
        digest = hashlib.sha256(f"{topic}:{level}:{source_version}".encode("utf-8")).hexdigest()[:16]
        return f"{topic}:{level}:{digest}"

    def put(self, cache_key: str, question: GeneratedQuestion) -> None:
        with self._lock:
            bucket = self._data.setdefault(cache_key, [])
            if not isinstance(bucket, list):
                bucket = []
                self._data[cache_key] = bucket
            payload = question.model_dump(mode="json")
            if any(item.get("question_id") == payload.get("question_id") for item in bucket):
                return
            bucket.append(payload)
            self._save()

    def get(
        self,
        cache_key: str,
        exclude_ids: set[str] | None = None,
        exclude_stems: set[str] | None = None,
    ) -> GeneratedQuestion | None:
        exclude_ids = exclude_ids or set()
        normalized_excluded = {
            " ".join(str(stem).lower().split()) for stem in (exclude_stems or set())
        }
        with self._lock:
            bucket = self._data.get(cache_key, [])
            if not isinstance(bucket, list):
                return None
            for payload in bucket:
                if payload.get("question_id") in exclude_ids:
                    continue
                normalized_stem = " ".join(str(payload.get("stem", "")).lower().split())
                if normalized_stem in normalized_excluded:
                    continue
                return GeneratedQuestion.model_validate(payload)
        return None

    def invalidate_source(self, source_id: str) -> int:
        removed = 0
        with self._lock:
            for key in list(self._data.keys()):
                bucket = self._data[key]
                if not isinstance(bucket, list):
                    del self._data[key]
                    continue
                kept = []
                for payload in bucket:
                    chunk_ids = payload.get("chunk_ids", [])
                    if any(str(chunk_id).startswith(f"{source_id}:") for chunk_id in chunk_ids):
                        removed += 1
                    else:
                        kept.append(payload)
                if kept:
                    self._data[key] = kept
                else:
                    del self._data[key]
            if removed:
                self._save()
        return removed

    def all_questions(self) -> list[GeneratedQuestion]:
        questions: list[GeneratedQuestion] = []
        with self._lock:
            for bucket in self._data.values():
                if isinstance(bucket, list):
                    questions.extend(GeneratedQuestion.model_validate(payload) for payload in bucket)
        return questions


class AuditLog(JsonStore):
    def append(self, event: str, actor: str, target: str, details: dict[str, Any] | None = None) -> dict[str, Any]:
        entry = {
            "audit_id": uuid.uuid4().hex,
            "event": event,
            "actor": actor,
            "target": target,
            "details": details or {},
            "created_at": _now().isoformat(),
        }
        self.upsert(entry["audit_id"], entry)
        return entry

    def list_for(self, target: str) -> list[dict[str, Any]]:
        events = [value for value in self.all().values() if value.get("target") == target]
        return sorted(events, key=lambda item: item.get("created_at", ""))
