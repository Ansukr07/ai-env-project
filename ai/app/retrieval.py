from __future__ import annotations

import hashlib
import logging
import re
from datetime import datetime, timezone
from typing import Iterable, Sequence

from rank_bm25 import BM25Okapi

from .curriculum import topic_label
from .level_controller import bloom_label
from .schemas import Chunk, RetrievedChunk, RetrieveResponse
from .store import ChromaChunkStore

logger = logging.getLogger("ecogyaan.ai.retrieval")

TOKEN_RE = re.compile(r"[a-z0-9]+")

STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has", "have",
    "in", "is", "it", "its", "of", "on", "or", "that", "the", "this", "to", "was",
    "were", "with", "you", "your", "we", "our", "can", "should", "would", "could",
}

LEVEL_KEYWORDS = {
    1: {"define", "definition", "what", "which", "name", "list", "identify", "label", "recall", "state"},
    2: {"why", "explain", "compare", "contrast", "classify", "reason", "difference", "because", "describe", "interpret"},
    3: {"scenario", "apply", "decide", "predict", "plan", "choose", "solve", "use", "case", "if", "next"},
}


def tokenize(text: str) -> list[str]:
    return [token for token in TOKEN_RE.findall((text or "").lower()) if token not in STOPWORDS]


def _is_expired(chunk: Chunk) -> bool:
    if chunk.expires_at is None:
        return False
    expires = chunk.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    return expires <= datetime.now(timezone.utc)


def _level_fit(chunk: Chunk, level: int) -> float:
    metadata_levels = chunk.metadata.get("bloom_levels")
    if isinstance(metadata_levels, list):
        normalized = {int(value) for value in metadata_levels if str(value).isdigit()}
        if normalized:
            return 1.0 if level in normalized else 0.25
    tokens = set(tokenize(chunk.text))
    keywords = LEVEL_KEYWORDS.get(level, set())
    hits = len(tokens & keywords)
    return min(1.0, hits / 3.0) if hits else 0.5


def _lexical_overlap(query_tokens: set[str], text: str) -> float:
    if not query_tokens:
        return 0.0
    text_tokens = set(tokenize(text))
    return len(query_tokens & text_tokens) / len(query_tokens)


class HybridRetriever:
    """Hybrid Chroma dense retrieval plus BM25 lexical retrieval and reranking."""

    def __init__(self, store: ChromaChunkStore, *, default_k: int = 4):
        self.store = store
        self.default_k = default_k
        self._chunks: list[Chunk] = []
        self._ids: list[str] = []
        self._tokenized: list[list[str]] = []
        self._bm25: BM25Okapi | None = None
        self._by_id: dict[str, int] = {}
        self.rebuild()

    def rebuild(self) -> None:
        self._chunks = self.store.approved()
        self._ids = [chunk.chunk_id for chunk in self._chunks]
        self._by_id = {chunk_id: index for index, chunk_id in enumerate(self._ids)}
        self._tokenized = [tokenize(f"{chunk.heading or ''} {chunk.text}") for chunk in self._chunks]
        self._bm25 = BM25Okapi(self._tokenized) if self._tokenized else None

    def ingest(self, chunks: Iterable[Chunk]) -> int:
        written = self.store.upsert_chunks(chunks)
        self.rebuild()
        return written

    def delete_source(self, source_id: str, source_version: int | None = None) -> int:
        removed = self.store.delete_source(source_id, source_version)
        if removed:
            self.rebuild()
        return removed

    def refresh(self) -> None:
        self.rebuild()

    def _eligible(
        self,
        chunk: Chunk,
        *,
        topic: str,
        scope: str,
        owner_id: str | None,
    ) -> bool:
        if chunk.topic.value != topic:
            return False
        if chunk.status != "approved" or _is_expired(chunk):
            return False
        if scope == "global":
            return chunk.scope == "global"
        if chunk.scope == "global":
            return True
        return bool(owner_id and chunk.scope == "teacher" and chunk.owner_id == owner_id)

    def eligible_chunks(self, *, topic: str, scope: str, owner_id: str | None) -> list[Chunk]:
        return [
            chunk
            for chunk in self._chunks
            if self._eligible(chunk, topic=topic, scope=scope, owner_id=owner_id)
        ]

    def source_version(self, *, topic: str, scope: str, owner_id: str | None) -> str:
        eligible = self.eligible_chunks(topic=topic, scope=scope, owner_id=owner_id)
        if not eligible:
            return "empty"
        parts = sorted(f"{chunk.source_id}:{chunk.source_version}:{chunk.chunk_id}" for chunk in eligible)
        return hashlib.sha256("\n".join(parts).encode("utf-8")).hexdigest()[:16]

    def _where(self, *, topic: str, scope: str, owner_id: str | None) -> dict:
        now = datetime.now(timezone.utc).timestamp()
        expiry = {"$or": [{"expires_at": 0}, {"expires_at": {"$gt": now}}]}
        clauses: list[dict] = [{"topic": topic}, {"status": "approved"}, expiry]
        if scope == "global":
            clauses.append({"scope": "global"})
        elif owner_id:
            clauses.append(
                {
                    "$or": [
                        {"scope": "global"},
                        {"$and": [{"scope": "teacher"}, {"owner_id": owner_id}]},
                    ]
                }
            )
        else:
            clauses.append({"scope": "global"})
        return {"$and": clauses}

    def retrieve_chunks(
        self,
        *,
        topic: str,
        level: int,
        scope: str = "global",
        owner_id: str | None = None,
        query: str | None = None,
        k: int | None = None,
    ) -> tuple[list[RetrievedChunk], int]:
        k = k or self.default_k
        eligible = self.eligible_chunks(topic=topic, scope=scope, owner_id=owner_id)
        if not eligible:
            return [], 0
        eligible_ids = {chunk.chunk_id for chunk in eligible}

        query_text = query or f"{topic_label(topic)} {bloom_label(level)}"
        query_tokens = tokenize(query_text)

        dense_scores: dict[str, float] = {}
        try:
            n_results = min(max(k * 4, 10), max(1, self.store.count()))
            result = self.store.collection.query(
                query_texts=[query_text],
                n_results=n_results,
                where=self._where(topic=topic, scope=scope, owner_id=owner_id),
                include=["metadatas", "distances"],
            )
            ids = (result.get("ids") or [[]])[0]
            distances = (result.get("distances") or [[]])[0]
            for chunk_id, distance in zip(ids, distances):
                if chunk_id in eligible_ids:
                    dense_scores[chunk_id] = max(0.0, 1.0 - float(distance))
        except Exception as exc:  # Chroma filter syntax can vary by version
            logger.warning("chroma_query_failed error=%s", type(exc).__name__)

        bm25_scores: dict[str, float] = {}
        if self._bm25 is not None and query_tokens:
            raw = self._bm25.get_scores(query_tokens)
            for chunk in eligible:
                index = self._by_id.get(chunk.chunk_id)
                if index is not None:
                    bm25_scores[chunk.chunk_id] = float(raw[index])

        candidate_ids = set(dense_scores) | set(bm25_scores)
        if not candidate_ids:
            return [], len(eligible)

        max_bm25 = max((bm25_scores.get(chunk_id, 0.0) for chunk_id in candidate_ids), default=0.0)
        max_dense = max((dense_scores.get(chunk_id, 0.0) for chunk_id in candidate_ids), default=0.0)
        query_set = set(query_tokens)
        by_id = {chunk.chunk_id: chunk for chunk in eligible}

        scored: list[RetrievedChunk] = []
        for chunk_id in candidate_ids:
            chunk = by_id.get(chunk_id)
            if chunk is None:
                continue
            bm25 = bm25_scores.get(chunk_id, 0.0)
            dense = dense_scores.get(chunk_id, 0.0)
            bm25_norm = bm25 / max_bm25 if max_bm25 > 0 else 0.0
            dense_norm = dense / max_dense if max_dense > 0 else 0.0
            combined = 0.55 * bm25_norm + 0.45 * dense_norm
            teacher_boost = 0.2 if scope == "teacher" and chunk.scope == "teacher" and chunk.owner_id == owner_id else 0.0
            overlap = _lexical_overlap(query_set, f"{chunk.heading or ''} {chunk.text}")
            fit = _level_fit(chunk, level)
            rerank = 0.65 * (combined + teacher_boost) + 0.2 * overlap + 0.15 * fit
            scored.append(
                RetrievedChunk(
                    **chunk.model_dump(),
                    score=round(combined + teacher_boost, 6),
                    bm25_score=round(bm25, 6),
                    dense_score=round(dense, 6),
                    rerank_score=round(rerank, 6),
                    teacher_boost=teacher_boost,
                )
            )

        scored.sort(key=lambda item: (-item.rerank_score, item.chunk_id))
        return scored[:k], len(eligible)

    def retrieve(
        self,
        *,
        topic: str,
        level: int,
        scope: str = "global",
        owner_id: str | None = None,
        query: str | None = None,
        k: int | None = None,
    ) -> RetrieveResponse:
        chunks, candidate_count = self.retrieve_chunks(
            topic=topic,
            level=level,
            scope=scope,
            owner_id=owner_id,
            query=query,
            k=k,
        )
        return RetrieveResponse(
            topic=topic,
            level=level,
            scope=scope,
            k=k or self.default_k,
            candidate_count=candidate_count,
            chunks=chunks,
        )

    def stats(self) -> dict:
        return self.store.stats()
