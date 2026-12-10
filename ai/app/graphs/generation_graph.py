"""LangGraph-only generation workflow.

The graph owns retrieval, cache lookup, generation, ordered validation,
one regeneration, and the final pool fallback. No LangChain chains or agents
are involved.
"""

from __future__ import annotations

import logging
from typing import TypedDict
from uuid import uuid4

from langgraph.graph import END, START, StateGraph

from ..llm import LLMClient, LLMRateLimited
from ..prompts import generation_messages
from ..retrieval import HybridRetriever
from ..curriculum import Topic
from ..schemas import (
    GeneratedQuestion,
    RetrieveResponse,
    RetrievedChunk,
    ValidationReport,
)
from ..store import QuestionCacheStore
from ..validators import QuestionDraft, normalize_question_payload, run_validators

logger = logging.getLogger("ecogyaan.ai.generation")


class GenerationState(TypedDict, total=False):
    topic: str
    level: int
    scope: str
    owner_id: str | None
    query: str | None
    k: int
    recent_stems: list[str]
    notes: str
    seed_questions: list[dict]
    skip_cache: bool
    max_attempts: int
    fast_validation: bool
    chunks: list[RetrievedChunk]
    retrieval: RetrieveResponse | None
    source_version: str
    cache_key: str
    question: GeneratedQuestion | None
    validation: ValidationReport | None
    attempts: int
    status: str
    error: str | None
    from_cache: bool


def initial_generation_state(
    *,
    topic: str,
    level: int,
    scope: str = "global",
    owner_id: str | None = None,
    query: str | None = None,
    k: int = 4,
    recent_stems: list[str] | None = None,
    notes: str | None = None,
    seed_questions: list[dict] | None = None,
    max_attempts: int = 2,
    fast_validation: bool = False,
) -> GenerationState:
    return {
        "topic": topic,
        "level": int(level),
        "scope": scope,
        "owner_id": owner_id,
        "query": query,
        "k": k,
        "recent_stems": list(recent_stems or []),
        "notes": (notes or "").strip(),
        "seed_questions": list(seed_questions or []),
        "skip_cache": False,
        "max_attempts": max_attempts,
        "fast_validation": fast_validation,
        "attempts": 0,
        "status": "pending",
        "error": None,
        "from_cache": False,
    }


def _notes_text(state: GenerationState) -> str:
    """Teacher notes for this request only. They are not written into Chroma."""
    parts = [(state.get("notes") or "").strip()]
    for item in state.get("seed_questions") or []:
        note = str(item.get("notes") or "").strip()
        if note:
            parts.append(note)
    return "\n\n".join(part for part in parts if part).strip()


def _notes_chunk(topic: str, text: str, index: int) -> RetrievedChunk:
    words = text.split()
    return RetrievedChunk(
        chunk_id=f"teacher-notes-{index}",
        source_id="teacher-notes",
        source_version=1,
        topic=Topic(topic),
        scope="teacher",
        text=text,
        token_count=min(4000, max(1, len(words))),
        heading=f"Teacher notes, part {index}",
        status="pending_review",
        metadata={"persisted": False},
    )


def _select_note_chunks(topic: str, notes: str, query: str | None) -> list[RetrievedChunk]:
    """Bound provider context while retaining the first and most relevant notes."""
    if len(notes) < 20:
        return []
    size = 1200
    parts = [_notes_chunk(topic, notes[start:start + size], start // size + 1)
             for start in range(0, len(notes), size)]
    if len(parts) <= 2:
        return parts
    terms = set((query or "").lower().split()) | set(topic.lower().split())
    ranked = sorted(parts[1:], key=lambda chunk: (
        -len(terms & set(chunk.text.lower().split())), chunk.chunk_id,
    ))
    selected = [parts[0], *ranked[:1]]
    return sorted(selected, key=lambda chunk: int(chunk.chunk_id.rsplit("-", 1)[1]))


def build_generation_graph(
    retriever: HybridRetriever,
    llm: LLMClient,
    cache: QuestionCacheStore,
):
    def prepare(state: GenerationState) -> dict:
        topic = state["topic"]
        level = int(state["level"])
        scope = state.get("scope", "global")
        owner_id = state.get("owner_id")
        source_version = retriever.source_version(topic=topic, scope=scope, owner_id=owner_id)
        cache_key = QuestionCacheStore.make_key(topic, level, source_version)
        if _notes_text(state):
            return {
                "source_version": source_version,
                "cache_key": "",
                "from_cache": False,
                "skip_cache": True,
            }
        cached = cache.get(
            cache_key,
            exclude_stems=set(state.get("recent_stems", [])),
        )
        if cached is not None:
            return {
                "source_version": source_version,
                "cache_key": cache_key,
                "question": cached,
                "status": "validated",
                "from_cache": True,
            }
        return {
            "source_version": source_version,
            "cache_key": cache_key,
            "from_cache": False,
        }

    def retrieve(state: GenerationState) -> dict:
        topic = state["topic"]
        level = int(state["level"])
        scope = state.get("scope", "global")
        owner_id = state.get("owner_id")
        k = int(state.get("k", 4))
        chunks, candidate_count = retriever.retrieve_chunks(
            topic=topic,
            level=level,
            scope=scope,
            owner_id=owner_id,
            query=state.get("query"),
            k=k,
        )
        notes = _notes_text(state)
        note_chunks = _select_note_chunks(topic, notes, state.get("query"))
        chunks = [*chunks, *note_chunks]
        retrieval = RetrieveResponse(
            topic=topic,
            level=level,
            scope=scope,
            k=k,
            candidate_count=candidate_count + len(note_chunks),
            chunks=chunks,
        )
        if not chunks:
            return {
                "chunks": [],
                "retrieval": retrieval,
                "status": "rejected",
                "error": "No approved textbook passages or teacher notes were available for this topic and level.",
            }
        return {"chunks": chunks, "retrieval": retrieval}

    def generate(state: GenerationState) -> dict:
        attempts = int(state.get("attempts", 0)) + 1
        try:
            draft = llm.invoke_json(
                generation_messages(
                    topic=state["topic"],
                    level=int(state["level"]),
                    chunks=state.get("chunks", []),
                    recent_stems=state.get("recent_stems", []),
                    misconceptions=[],
                    seed_questions=state.get("seed_questions") or [],
                ),
                QuestionDraft,
                max_tokens=450,
            )
            question = normalize_question_payload(
                draft.model_dump(),
                topic=state["topic"],
                level=int(state["level"]),
            )
        except Exception as exc:
            logger.warning("generation_failed attempt=%s error=%s", attempts, type(exc).__name__)
            return {
                "attempts": attempts,
                "question": None,
                "status": "provider_rate_limited" if isinstance(exc, LLMRateLimited) else "generation_error",
                "error": f"Generation failed: {type(exc).__name__}",
            }
        return {
            "attempts": attempts,
            "question": question,
            "status": "generated",
            "error": None,
        }

    def validate(state: GenerationState) -> dict:
        question = state.get("question")
        if question is None:
            return {"validation": None, "status": "rejected"}
        validation = run_validators(
            question,
            chunks=state.get("chunks", []),
            target_level=int(state["level"]),
            recent_stems=state.get("recent_stems", []),
            llm=llm,
            fast_mode=bool(state.get("fast_validation")),
        )
        return {"validation": validation}

    def store_in_cache(state: GenerationState) -> dict:
        question = state["question"]
        if question is None:
            return {"status": "rejected", "error": "No question to cache."}
        updates: dict = {
            "model": llm.model_name,
            "prompt_version": "bloom-question-v6",
            "source_version": state.get("source_version"),
        }
        if not question.question_id:
            updates["question_id"] = f"gen-{uuid4().hex[:12]}"
        question = question.model_copy(update=updates)
        if not state.get("skip_cache") and state.get("cache_key"):
            cache.put(state["cache_key"], question)
        return {"question": question, "status": "validated", "error": None}

    def fallback(state: GenerationState) -> dict:
        validation = state.get("validation")
        error = state.get("error")
        if not error and validation is not None and validation.errors:
            error = validation.errors[0]
        return {
            "question": None,
            "status": "rejected",
            "error": error or "Question generation failed validation.",
        }

    def after_prepare(state: GenerationState) -> str:
        return "end" if state.get("from_cache") else "retrieve"

    def after_retrieve(state: GenerationState) -> str:
        return "generate" if state.get("chunks") else "fallback"

    def after_generate(state: GenerationState) -> str:
        if state.get("status") == "provider_rate_limited":
            return "fallback"
        if state.get("question") is not None:
            return "validate"
        if int(state.get("attempts", 0)) < int(state.get("max_attempts", 2)):
            return "generate"
        return "fallback"

    def after_validate(state: GenerationState) -> str:
        validation = state.get("validation")
        if validation is not None and validation.passed:
            return "cache"
        if int(state.get("attempts", 0)) < int(state.get("max_attempts", 2)):
            return "generate"
        return "fallback"

    graph = StateGraph(GenerationState)
    graph.add_node("prepare", prepare)
    graph.add_node("retrieve", retrieve)
    graph.add_node("generate", generate)
    graph.add_node("validate", validate)
    graph.add_node("cache", store_in_cache)
    graph.add_node("fallback", fallback)
    graph.add_edge(START, "prepare")
    graph.add_conditional_edges(
        "prepare",
        after_prepare,
        {"retrieve": "retrieve", "end": END},
    )
    graph.add_conditional_edges(
        "retrieve",
        after_retrieve,
        {"generate": "generate", "fallback": "fallback"},
    )
    graph.add_conditional_edges(
        "generate",
        after_generate,
        {"validate": "validate", "generate": "generate", "fallback": "fallback"},
    )
    graph.add_conditional_edges(
        "validate",
        after_validate,
        {"cache": "cache", "generate": "generate", "fallback": "fallback"},
    )
    graph.add_edge("cache", END)
    graph.add_edge("fallback", END)
    return graph.compile()
