from __future__ import annotations

from datetime import datetime, timedelta, timezone
from io import BytesIO

import pytest
from pypdf import PdfWriter

from app.curriculum import Topic
from app.schemas import TeacherUploadRequest
from app.teacher_pipeline.chunking import chunk_text
from app.teacher_pipeline.extraction import (
    EICAR_SIGNATURE,
    UploadValidationError,
    extract_pdf,
    fetch_url_text,
    scan_bytes,
)


def long_text() -> str:
    paragraph = (
        "Clean cardboard belongs in the paper recycling bin. "
        "Food residue contaminates paper recycling, so scrape food into the compost bin first. "
        "Flattened cardboard saves space but does not change which bin it belongs in."
    )
    return "# Waste sorting\n\n" + "\n\n".join([paragraph] * 24)


def text_request(*, filename: str = "lesson.txt", topic: Topic | None = Topic.waste, text: str | None = None) -> TeacherUploadRequest:
    return TeacherUploadRequest(
        kind="text",
        filename=filename,
        text=text or long_text(),
        topic=topic,
    )


def test_text_upload_stays_pending_until_approval(pipeline, store) -> None:
    record = pipeline.create_upload(text_request(), owner_id="teacher-1", teacher_name="Ms. Green")
    assert record.status == "pending_review"
    assert record.chunk_count > 0
    assert record.chunk_ids
    assert store.count() == 0
    assert record.audit


def test_topic_confirmation_moves_to_review(pipeline) -> None:
    request = text_request(
        filename="schedule.txt",
        topic=None,
        text="This document contains general classroom instructions and a schedule. " * 20,
    )
    record = pipeline.create_upload(request, owner_id="teacher-1")
    assert record.status == "pending_topic_confirmation"
    confirmed = pipeline.confirm_topic(record.upload_id, owner_id="teacher-1", topic=Topic.waste)
    assert confirmed.status == "pending_review"
    assert confirmed.topic == "waste"
    assert confirmed.chunk_count > 0


def test_approval_embeds_chunks_and_enables_retrieval(pipeline, retriever, store) -> None:
    record = pipeline.create_upload(text_request(), owner_id="teacher-1")
    approved = pipeline.approve(record.upload_id, reviewer="staff-1")
    assert approved.status == "approved"
    assert approved.expires_at is not None
    assert store.count() == approved.chunk_count
    response = retriever.retrieve(
        topic="waste",
        level=1,
        scope="teacher",
        owner_id="teacher-1",
        k=5,
    )
    assert response.chunks
    assert all(chunk.scope == "teacher" for chunk in response.chunks)
    assert all(chunk.owner_id == "teacher-1" for chunk in response.chunks)


def test_reject_removes_indexed_chunks(pipeline, store) -> None:
    record = pipeline.create_upload(text_request(), owner_id="teacher-1")
    pipeline.approve(record.upload_id, reviewer="staff-1")
    assert store.count() > 0
    rejected = pipeline.reject(record.upload_id, reviewer="staff-1", note="Not suitable.")
    assert rejected.status == "rejected"
    assert store.count() == 0


def test_reupload_creates_new_version_and_revokes_previous(pipeline, store) -> None:
    first = pipeline.create_upload(text_request(), owner_id="teacher-1")
    pipeline.approve(first.upload_id, reviewer="staff-1")
    second = pipeline.create_upload(text_request(), owner_id="teacher-1")
    assert second.version == 2
    assert second.previous_upload_id == first.upload_id
    pipeline.approve(second.upload_id, reviewer="staff-1")
    previous = pipeline.get_upload(first.upload_id, staff=True)
    assert previous.status == "revoked"
    assert store.count() == second.chunk_count


def test_archive_removes_chunks(pipeline, store) -> None:
    record = pipeline.create_upload(text_request(), owner_id="teacher-1")
    pipeline.approve(record.upload_id, reviewer="staff-1")
    archived = pipeline.archive(record.upload_id, owner_id="teacher-1")
    assert archived.status == "archived"
    assert store.count() == 0


def test_expire_due_removes_chunks(pipeline, store, upload_store) -> None:
    record = pipeline.create_upload(text_request(), owner_id="teacher-1")
    approved = pipeline.approve(record.upload_id, reviewer="staff-1")
    approved.expires_at = datetime.now(timezone.utc) - timedelta(days=1)
    upload_store.upsert_record(approved)
    assert pipeline.expire_due() == 1
    expired = pipeline.get_upload(approved.upload_id, staff=True)
    assert expired.status == "expired"
    assert store.count() == 0


def test_oversize_upload_is_rejected(pipeline, settings) -> None:
    settings.teacher_upload_max_bytes = 100
    record = pipeline.create_upload(text_request(), owner_id="teacher-1")
    assert record.status == "rejected"
    assert record.rejection_reason


def test_chunking_is_heading_aware_and_bounded() -> None:
    drafts = chunk_text(long_text(), min_tokens=300, max_tokens=500, overlap=50)
    assert drafts
    assert any(draft.heading == "Waste sorting" for draft in drafts)
    assert all(draft.token_count <= 650 for draft in drafts)


def test_malware_signature_is_rejected() -> None:
    result = scan_bytes(EICAR_SIGNATURE, filename="test.txt")
    assert result.clean is False
    assert result.findings


def test_scanned_pdf_pages_are_ocr_read_when_enabled(monkeypatch) -> None:
    writer = PdfWriter()
    writer.add_blank_page(width=612, height=792)
    writer.add_blank_page(width=612, height=792)
    stream = BytesIO()
    writer.write(stream)
    seen = []

    def read_page(_content, page_number):
        seen.append(page_number)
        return f"Waste sorting guidance from scanned page {page_number}."

    monkeypatch.setattr("app.teacher_pipeline.extraction._ocr_pdf_page", read_page)
    document = extract_pdf(stream.getvalue(), ocr_enabled=True)
    assert document.pages == 2
    assert seen == [1, 2]
    assert "scanned page 1" in document.text
    assert "scanned page 2" in document.text


def test_url_fetch_blocks_private_hosts() -> None:
    with pytest.raises(UploadValidationError):
        fetch_url_text("https://127.0.0.1/secret")
    with pytest.raises(UploadValidationError):
        fetch_url_text("http://example.com/")
