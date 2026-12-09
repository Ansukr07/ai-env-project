from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.curriculum import Topic
from app.schemas import Chunk


def make_chunk(
    chunk_id: str,
    *,
    text: str,
    scope: str = "global",
    owner_id: str | None = None,
    status: str = "approved",
    expires_at=None,
    source_version: int = 1,
) -> Chunk:
    return Chunk(
        chunk_id=chunk_id,
        source_id=chunk_id.split(":")[0],
        source_version=source_version,
        topic=Topic.waste,
        scope=scope,
        owner_id=owner_id,
        text=text,
        token_count=30,
        heading="Waste",
        status=status,
        approved_at=datetime.now(timezone.utc),
        expires_at=expires_at,
    )


def test_ingest_and_retrieve(retriever, sample_chunk) -> None:
    retriever.ingest([sample_chunk])
    response = retriever.retrieve(topic="waste", level=1, scope="global", k=2)
    assert response.candidate_count == 1
    assert response.chunks
    assert response.chunks[0].chunk_id == "waste:1"
    assert response.chunks[0].dense_score >= 0


def test_pending_and_expired_chunks_are_excluded(retriever, sample_chunk) -> None:
    pending = make_chunk(
        "waste:pending",
        text="Pending teacher content about cardboard and bins.",
        status="pending_review",
    )
    expired = make_chunk(
        "waste:expired",
        text="Expired content about cardboard and bins.",
        expires_at=datetime.now(timezone.utc) - timedelta(days=1),
    )
    retriever.ingest([sample_chunk, pending, expired])
    response = retriever.retrieve(topic="waste", level=1, scope="global", k=5)
    ids = {chunk.chunk_id for chunk in response.chunks}
    assert "waste:1" in ids
    assert "waste:pending" not in ids
    assert "waste:expired" not in ids


def test_teacher_boost_and_owner_isolation(retriever, sample_chunk) -> None:
    own_teacher = make_chunk(
        "waste:own",
        text="Teacher example about checking the material before choosing a bin.",
        scope="teacher",
        owner_id="teacher-1",
    )
    other_teacher = make_chunk(
        "waste:other",
        text="Another teacher's example about cardboard and bins.",
        scope="teacher",
        owner_id="teacher-2",
    )
    retriever.ingest([sample_chunk, own_teacher, other_teacher])
    response = retriever.retrieve(
        topic="waste",
        level=1,
        scope="teacher",
        owner_id="teacher-1",
        k=5,
    )
    ids = {chunk.chunk_id for chunk in response.chunks}
    assert "waste:1" in ids
    assert "waste:own" in ids
    assert "waste:other" not in ids
    own = next(chunk for chunk in response.chunks if chunk.chunk_id == "waste:own")
    assert own.teacher_boost == 0.2


def test_delete_source_removes_chunks(retriever, sample_chunk, store) -> None:
    retriever.ingest([sample_chunk])
    removed = retriever.delete_source("waste")
    assert removed == 1
    assert store.count() == 0
    response = retriever.retrieve(topic="waste", level=1, scope="global", k=2)
    assert response.chunks == []


def test_source_version_changes_after_upsert(retriever, sample_chunk) -> None:
    retriever.ingest([sample_chunk])
    first = retriever.source_version(topic="waste", scope="global", owner_id=None)
    updated = sample_chunk.model_copy(update={"source_version": 2})
    retriever.ingest([updated])
    second = retriever.source_version(topic="waste", scope="global", owner_id=None)
    assert first != second
