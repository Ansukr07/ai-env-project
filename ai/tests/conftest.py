from __future__ import annotations

import hashlib
import math
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import Settings
from app.curriculum import Topic
from app.factory import create_app
from app.llm import LLMClient
from app.retrieval import HybridRetriever
from app.schemas import Chunk
from app.store import AuditLog, ChromaChunkStore, QuestionCacheStore, UploadStore
from app.teacher_pipeline import TeacherPipeline
from app.validators import (
    BlindSolveJudgement,
    GroundingJudgement,
    LevelJudgement,
    QuestionDraft,
    QuizDraft,
)


class FakeEmbeddingFunction:
    """Deterministic 384-dimensional stand-in for all-MiniLM-L6-v2 in tests."""

    def __call__(self, input):
        if isinstance(input, str):
            input = [input]
        return [self._embed(text) for text in input]

    def name(self) -> str:
        return "fake-all-MiniLM-L6-v2"

    @staticmethod
    def _embed(text: str) -> list[float]:
        vector = [0.0] * 384
        for token in re.findall(r"[a-z0-9]+", str(text).lower()):
            digest = hashlib.sha256(token.encode("utf-8")).digest()
            index = int.from_bytes(digest[:2], "little") % 384
            vector[index] += 1.0
        norm = math.sqrt(sum(value * value for value in vector)) or 1.0
        return [value / norm for value in vector]


class FakeLLM:
    available = True
    provider_configured = True
    model_name = "fake-qwen3.8-27b"

    def invoke_json(self, messages, schema, temperature=None, max_tokens=None):
        if schema is QuizDraft:
            user = messages[-1]["content"] if messages else ""
            chunk_match = re.search(r"\[([A-Za-z0-9_.:-]+)\]", user)
            chunk_id = chunk_match.group(1) if chunk_match else "waste:1"
            stems = {
                1: "Which of the following bins should clean cardboard go into?",
                2: "Why does food residue change how cardboard is sorted?",
                3: "You notice sauce on a cardboard tray. What should you do next?",
            }
            return QuizDraft(questions=[
                QuestionDraft(
                    topic="waste",
                    bloom_level=level,
                    stem=stem,
                    options=["Paper recycling", "General waste", "Compost", "E-waste"],
                    correct=0,
                    rationale="The source says clean cardboard belongs in the paper recycling bin.",
                    distractor_misconceptions=[
                        None,
                        "nearest-bin-is-correct",
                        "residue-does-not-affect-recycling",
                        "small-electronics-belong-in-mixed-recycling",
                    ],
                    chunk_ids=[chunk_id],
                    supporting_quote="Clean cardboard belongs in the paper recycling bin.",
                )
                for level, stem in stems.items()
            ])
        if schema is QuestionDraft:
            user = messages[-1]["content"] if messages else ""
            level_match = re.search(r"Target Bloom level: (\d)", user)
            level = int(level_match.group(1)) if level_match else 1
            chunk_match = re.search(r"\[([A-Za-z0-9_.:-]+)\]", user)
            chunk_id = chunk_match.group(1) if chunk_match else "waste:1"
            stems = {
                1: "Which of the following bins should clean cardboard go into?",
                2: "Why does food residue change how cardboard is sorted?",
                3: "You notice sauce on a cardboard tray. What should you do next?",
            }
            return QuestionDraft(
                topic="waste",
                bloom_level=level,
                stem=stems.get(level, stems[1]),
                options=["Paper recycling", "General waste", "Compost", "E-waste"],
                correct=0,
                rationale="The source says clean cardboard belongs in the paper recycling bin.",
                distractor_misconceptions=[
                    None,
                    "nearest-bin-is-correct",
                    "residue-does-not-affect-recycling",
                    "small-electronics-belong-in-mixed-recycling",
                ],
                chunk_ids=[chunk_id],
                supporting_quote="Clean cardboard belongs in the paper recycling bin.",
            )
        if schema is GroundingJudgement:
            return GroundingJudgement(entailed=True, quote_present=True, score=1.0, reason="fake grounding")
        if schema is BlindSolveJudgement:
            return BlindSolveJudgement(answer_index=0, reason="fake blind solve")
        if schema is LevelJudgement:
            text = (messages[-1]["content"] if messages else "").lower()
            level = 3 if "you notice" in text or "what should" in text else 2 if "why does" in text else 1
            return LevelJudgement(level=level, reason="fake level judge")
        raise ValueError(f"FakeLLM does not handle {schema}")

    def invoke_text(self, messages, temperature=None):
        return "fake text"


@pytest.fixture
def settings(tmp_path) -> Settings:
    settings = Settings(
        data_dir=tmp_path,
        chroma_collection=f"test_{uuid4().hex}",
        llm_provider="openai_compatible",
        llm_api_key=None,
        groq_api_key=None,
    )
    settings.ensure_dirs()
    return settings


@pytest.fixture
def fake_embedding_function() -> FakeEmbeddingFunction:
    return FakeEmbeddingFunction()


@pytest.fixture
def store(settings, fake_embedding_function) -> ChromaChunkStore:
    import chromadb

    client = chromadb.EphemeralClient()
    return ChromaChunkStore(
        client=client,
        collection_name=settings.chroma_collection,
        embedding_function=fake_embedding_function,
    )


@pytest.fixture
def retriever(store) -> HybridRetriever:
    return HybridRetriever(store, default_k=4)


@pytest.fixture
def cache(settings) -> QuestionCacheStore:
    return QuestionCacheStore(settings.questions_path)


@pytest.fixture
def upload_store(settings) -> UploadStore:
    return UploadStore(settings.uploads_path)


@pytest.fixture
def audit(settings) -> AuditLog:
    return AuditLog(settings.audit_path)


@pytest.fixture
def fake_llm() -> FakeLLM:
    return FakeLLM()


@pytest.fixture
def pipeline(settings, store, retriever, cache, upload_store, audit) -> TeacherPipeline:
    return TeacherPipeline(
        settings=settings,
        upload_store=upload_store,
        chunk_store=store,
        retriever=retriever,
        question_cache=cache,
        audit=audit,
    )


@pytest.fixture
def sample_chunk() -> Chunk:
    return Chunk(
        chunk_id="waste:1",
        source_id="waste",
        source_version=1,
        topic=Topic.waste,
        scope="global",
        text=(
            "Clean cardboard belongs in the paper recycling bin. "
            "Food residue contaminates paper recycling, so scrape food into the compost bin first. "
            "Flattened cardboard saves space but does not change which bin it belongs in."
        ),
        token_count=42,
        heading="Paper recycling",
        status="approved",
        approved_at=datetime.now(timezone.utc),
        metadata={"filename": "waste.pdf"},
    )


@pytest.fixture
def client(settings, store, retriever, cache, upload_store, audit, fake_llm) -> TestClient:
    app = create_app(
        settings,
        chunk_store=store,
        retriever=retriever,
        llm=fake_llm,
        cache=cache,
        upload_store=upload_store,
        audit=audit,
    )
    return TestClient(app)
