"""LangGraph-only weakness advisory workflow."""

from __future__ import annotations

import logging
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

from ..llm import LLMClient
from ..prompts import advisor_messages
from ..retrieval import HybridRetriever
from ..schemas import (
    Advisory,
    AdvisoryEvidence,
    RetrievedChunk,
    ValidationResult,
    WeaknessAnalysis,
)
from ..weakness_analyzer import build_advisory_evidence, template_advisory, validate_advisory

logger = logging.getLogger("ecogyaan.ai.advisory")


class AdvisoryState(TypedDict, total=False):
    analysis: WeaknessAnalysis
    scope: str
    owner_id: str | None
    k: int
    evidence: list[AdvisoryEvidence]
    chunks_by_topic: dict[str, list[RetrievedChunk]]
    advisory: Advisory | None
    validation: ValidationResult | None
    attempts: int
    max_attempts: int
    status: str
    error: str | None
    template: bool


def initial_advisory_state(
    *,
    analysis: WeaknessAnalysis,
    scope: str = "global",
    owner_id: str | None = None,
    k: int = 3,
    max_attempts: int = 2,
) -> AdvisoryState:
    return {
        "analysis": analysis,
        "scope": scope,
        "owner_id": owner_id,
        "k": k,
        "attempts": 0,
        "max_attempts": max_attempts,
        "status": "pending",
        "error": None,
        "template": False,
    }


def build_advisory_graph(retriever: HybridRetriever, llm: LLMClient):
    def prepare(state: AdvisoryState) -> dict:
        evidence = build_advisory_evidence(state["analysis"], k=int(state.get("k", 3)))
        return {"evidence": evidence}

    def retrieve(state: AdvisoryState) -> dict:
        chunks_by_topic: dict[str, list[RetrievedChunk]] = {}
        for item in state.get("evidence", []):
            chunks, _ = retriever.retrieve_chunks(
                topic=item.topic,
                level=item.bloom_level,
                scope=state.get("scope", "global"),
                owner_id=state.get("owner_id"),
                query=item.query,
                k=item.k,
            )
            chunks_by_topic[item.topic] = chunks
        return {"chunks_by_topic": chunks_by_topic}

    def generate(state: AdvisoryState) -> dict:
        attempts = int(state.get("attempts", 0)) + 1
        try:
            advisory = llm.invoke_json(
                advisor_messages(
                    analysis=state["analysis"],
                    evidence=[item.model_dump() for item in state.get("evidence", [])],
                    chunks_by_topic=state.get("chunks_by_topic", {}),
                ),
                Advisory,
            )
        except Exception as exc:
            logger.warning("advisory_generation_failed attempt=%s error=%s", attempts, type(exc).__name__)
            return {
                "attempts": attempts,
                "advisory": None,
                "status": "generation_error",
                "error": f"Advisory generation failed: {type(exc).__name__}",
            }
        return {"attempts": attempts, "advisory": advisory, "status": "generated", "error": None}

    def validate(state: AdvisoryState) -> dict:
        advisory = state.get("advisory")
        if advisory is None:
            return {"validation": None, "status": "rejected"}
        validation = validate_advisory(
            advisory,
            state["analysis"],
            state.get("chunks_by_topic", {}),
        )
        return {"validation": validation}

    def template_fallback(state: AdvisoryState) -> dict:
        advisory = template_advisory(
            state["analysis"],
            state.get("evidence", []),
            state.get("chunks_by_topic", {}),
        )
        return {
            "advisory": advisory,
            "validation": ValidationResult(
                passed=True,
                score=1.0,
                reason="Deterministic template fallback; no LLM judgement was used.",
                skipped=True,
            ),
            "status": "template",
            "template": True,
            "error": state.get("error"),
        }

    def after_prepare(state: AdvisoryState) -> str:
        return "retrieve" if state.get("evidence") else "template_fallback"

    def after_retrieve(state: AdvisoryState) -> str:
        chunks_by_topic = state.get("chunks_by_topic", {})
        return "generate" if any(chunks_by_topic.values()) else "template_fallback"

    def after_generate(state: AdvisoryState) -> str:
        if state.get("advisory") is not None:
            return "validate"
        if int(state.get("attempts", 0)) < int(state.get("max_attempts", 2)):
            return "generate"
        return "template_fallback"

    def after_validate(state: AdvisoryState) -> str:
        validation = state.get("validation")
        if validation is not None and validation.passed:
            return "end"
        if int(state.get("attempts", 0)) < int(state.get("max_attempts", 2)):
            return "generate"
        return "template_fallback"

    graph = StateGraph(AdvisoryState)
    graph.add_node("prepare", prepare)
    graph.add_node("retrieve", retrieve)
    graph.add_node("generate", generate)
    graph.add_node("validate", validate)
    graph.add_node("template_fallback", template_fallback)
    graph.add_edge(START, "prepare")
    graph.add_conditional_edges(
        "prepare",
        after_prepare,
        {"retrieve": "retrieve", "template_fallback": "template_fallback"},
    )
    graph.add_conditional_edges(
        "retrieve",
        after_retrieve,
        {"generate": "generate", "template_fallback": "template_fallback"},
    )
    graph.add_conditional_edges(
        "generate",
        after_generate,
        {"validate": "validate", "generate": "generate", "template_fallback": "template_fallback"},
    )
    graph.add_conditional_edges(
        "validate",
        after_validate,
        {"end": END, "generate": "generate", "template_fallback": "template_fallback"},
    )
    graph.add_edge("template_fallback", END)
    return graph.compile()
