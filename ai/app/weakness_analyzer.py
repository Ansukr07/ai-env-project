from __future__ import annotations

from collections import Counter, defaultdict
from datetime import datetime, timezone
from typing import Iterable, Mapping, Sequence

from .curriculum import (
    MISCONCEPTIONS,
    TOPIC_IDS,
    TOPIC_LABELS,
    misconception_info,
    topic_label,
)
from .level_controller import bloom_label
from .schemas import (
    Advisory,
    AdvisoryEvidence,
    AdvisoryStudyItem,
    AdvisoryWeakArea,
    ByLevel,
    OverallAnalysis,
    PriorityParts,
    RepeatedMisconception,
    Response,
    TopicAnalysis,
    ValidationResult,
    WeaknessAnalysis,
)

POLICY_VERSION = "weakness-v1"
MINIMUM_ANSWERS = 3
MAX_WEAK_AREAS = 3
STRUGGLE_ACCURACY = 0.6
WEAK_ACCURACY = 0.7
WEAK_SKIP_RATE = 0.2

DEFAULT_WEIGHTS = {
    "accuracy_gap": 0.45,
    "misconception": 0.25,
    "skip": 0.15,
    "confident_wrong": 0.15,
}


def _normalized_weights(weights: Mapping[str, float] | None) -> dict[str, float]:
    merged = {**DEFAULT_WEIGHTS, **dict(weights or {})}
    merged = {key: max(0.0, float(value)) for key, value in merged.items()}
    total = sum(merged.values())
    if total <= 0:
        merged = dict(DEFAULT_WEIGHTS)
        total = sum(merged.values())
    return {key: round(value / total, 4) for key, value in merged.items()}


def _accuracy(correct: int, scored: int) -> float | None:
    return round(correct / scored, 4) if scored else None


def _by_level(responses: Sequence[Response], level: int) -> ByLevel:
    rows = [response for response in responses if int(response.level) == level]
    answered = len(rows)
    skipped = sum(1 for row in rows if row.skipped)
    scored_rows = [row for row in rows if not row.skipped]
    scored = len(scored_rows)
    correct = sum(1 for row in scored_rows if row.correct)
    return ByLevel(
        level=level,
        label=bloom_label(level),
        answered=answered,
        scored=scored,
        correct=correct,
        accuracy=_accuracy(correct, scored),
        skipped=skipped,
    )


def _repeated_misconceptions(topic: str, responses: Sequence[Response]) -> list[RepeatedMisconception]:
    counts: Counter[str] = Counter(
        response.misconception
        for response in responses
        if response.misconception and not response.skipped and not response.correct
    )
    repeated = []
    for tag, count in counts.items():
        if count < 2:
            continue
        info = misconception_info(topic, tag)
        repeated.append(
            RepeatedMisconception(
                tag=tag,
                count=count,
                label=(info or {}).get("label", tag.replace("-", " ").title()),
                concept=(info or {}).get("concept"),
            )
        )
    return sorted(repeated, key=lambda item: (-item.count, item.tag))


def _stuck_level(by_level: list[ByLevel], *, insufficient: bool) -> int | None:
    if insufficient:
        return None
    scored_levels = [row for row in by_level if row.scored > 0]
    if not scored_levels:
        return None
    highest = max(row.level for row in scored_levels)
    struggling = [
        row.level
        for row in scored_levels
        if row.accuracy is not None and row.accuracy < STRUGGLE_ACCURACY
    ]
    return min(struggling) if struggling else highest


def _topic_analysis(topic: str, responses: Sequence[Response], weights: dict[str, float]) -> TopicAnalysis:
    answered = len(responses)
    skipped = sum(1 for response in responses if response.skipped)
    scored_rows = [response for response in responses if not response.skipped]
    scored = len(scored_rows)
    correct = sum(1 for response in scored_rows if response.correct)
    accuracy = _accuracy(correct, scored)
    by_level = [_by_level(responses, level) for level in (1, 2, 3)]
    insufficient = answered < MINIMUM_ANSWERS
    stuck_level = _stuck_level(by_level, insufficient=insufficient)
    highest_row = next(
        (row for row in reversed(by_level) if row.scored > 0),
        None,
    )
    repeated = _repeated_misconceptions(topic, responses)
    skip_rate = round(skipped / answered, 4) if answered else 0.0
    confident_wrong = sum(
        1
        for response in scored_rows
        if not response.correct and response.confidence == 3
    )
    confidence_values = [response.confidence for response in responses if response.confidence is not None]
    mean_confidence = (
        round(sum(confidence_values) / len(confidence_values), 2)
        if confidence_values
        else None
    )

    accuracy_gap = 0.0 if accuracy is None or insufficient else round(1.0 - accuracy, 4)
    misconception_part = 0.0
    if not insufficient and repeated:
        misconception_part = min(1.0, sum(item.count for item in repeated) / 4.0)
    skip_part = 0.0 if insufficient else skip_rate
    confident_wrong_part = 0.0
    if not insufficient and scored:
        confident_wrong_part = min(1.0, confident_wrong / scored)

    parts = PriorityParts(
        accuracy_gap=round(accuracy_gap, 4),
        misconception=round(misconception_part, 4),
        skip=round(skip_part, 4),
        confident_wrong=round(confident_wrong_part, 4),
    )
    priority = 0.0
    if not insufficient:
        priority = round(
            weights["accuracy_gap"] * parts.accuracy_gap
            + weights["misconception"] * parts.misconception
            + weights["skip"] * parts.skip
            + weights["confident_wrong"] * parts.confident_wrong,
            4,
        )

    return TopicAnalysis(
        topic=topic,
        label=topic_label(topic),
        answered=answered,
        scored=scored,
        correct=correct,
        skipped=skipped,
        accuracy=accuracy,
        accuracy_percent=round(accuracy * 100) if accuracy is not None else None,
        by_level=by_level,
        highest_level_reached=highest_row.level if highest_row else None,
        highest_level_label=highest_row.label if highest_row else None,
        stuck_level=stuck_level,
        stuck_level_label=bloom_label(stuck_level) if stuck_level else None,
        repeated_misconceptions=repeated,
        skip_rate=skip_rate,
        skip_percent=round(skip_rate * 100),
        confident_wrong=confident_wrong,
        mean_confidence=mean_confidence,
        insufficient_data=insufficient,
        priority=priority,
        priority_parts=parts,
    )


def _is_weak(analysis: TopicAnalysis) -> bool:
    if analysis.insufficient_data:
        return False
    level_gap = any(
        row.scored > 0 and row.accuracy is not None and row.accuracy < STRUGGLE_ACCURACY
        for row in analysis.by_level
    )
    return bool(
        level_gap
        or (analysis.accuracy is not None and analysis.accuracy < WEAK_ACCURACY)
        or analysis.repeated_misconceptions
        or analysis.skip_rate > WEAK_SKIP_RATE
        or analysis.confident_wrong > 0
    )


def analyze_weaknesses(
    responses: Iterable[Response],
    *,
    weights: Mapping[str, float] | None = None,
    max_weak_areas: int = MAX_WEAK_AREAS,
) -> WeaknessAnalysis:
    """Deterministic per-topic analysis. The LLM never chooses the weak areas."""
    rows = list(responses)
    normalized = _normalized_weights(weights)
    topics = [_topic_analysis(topic, [row for row in rows if row.topic.value == topic], normalized) for topic in TOPIC_IDS]

    answered = len(rows)
    skipped = sum(1 for row in rows if row.skipped)
    scored_rows = [row for row in rows if not row.skipped]
    scored = len(scored_rows)
    correct = sum(1 for row in scored_rows if row.correct)
    overall_accuracy = _accuracy(correct, scored)
    overall = OverallAnalysis(
        answered=answered,
        scored=scored,
        correct=correct,
        skipped=skipped,
        accuracy=overall_accuracy,
        accuracy_percent=round(overall_accuracy * 100) if overall_accuracy is not None else None,
        skip_rate=round(skipped / answered, 4) if answered else 0.0,
    )

    sufficient = [topic for topic in topics if not topic.insufficient_data]
    ranked = sorted(
        sufficient,
        key=lambda item: (
            -item.priority,
            item.accuracy if item.accuracy is not None else 1.0,
            TOPIC_IDS.index(item.topic),
        ),
    )
    weak = [topic for topic in ranked if _is_weak(topic)][:max_weak_areas]
    weak_ids = {topic.topic for topic in weak}
    strengths = sorted(
        [topic for topic in sufficient if topic.topic not in weak_ids],
        key=lambda item: (-(item.accuracy or 0.0), TOPIC_IDS.index(item.topic)),
    )
    insufficient = [topic for topic in topics if topic.insufficient_data]

    focus_order = [topic.topic for topic in weak]
    focus_order.extend(topic.topic for topic in strengths if topic.topic not in focus_order)
    focus_order.extend(topic.topic for topic in insufficient if topic.topic not in focus_order)

    return WeaknessAnalysis(
        policy_version=POLICY_VERSION,
        generated_at=datetime.now(timezone.utc),
        minimum_answers=MINIMUM_ANSWERS,
        weights=normalized,
        overall=overall,
        topics=topics,
        ranked_topics=[topic.topic for topic in ranked],
        weak_areas=weak,
        strengths=strengths,
        insufficient_topics=[topic.topic for topic in insufficient],
        focus_order=focus_order[:8],
    )


def analyze_topic(
    responses: Iterable[Response],
    topic: str,
    *,
    weights: Mapping[str, float] | None = None,
) -> TopicAnalysis:
    filtered = [row for row in responses if row.topic.value == topic]
    analysis = analyze_weaknesses(filtered, weights=weights, max_weak_areas=1)
    return next(item for item in analysis.topics if item.topic == topic)


def build_advisory_evidence(analysis: WeaknessAnalysis, *, k: int = 3) -> list[AdvisoryEvidence]:
    evidence: list[AdvisoryEvidence] = []
    for topic in analysis.weak_areas:
        level = topic.stuck_level or topic.highest_level_reached or 1
        tag = topic.repeated_misconceptions[0].tag if topic.repeated_misconceptions else None
        info = misconception_info(topic.topic, tag)
        query_parts = [topic.label, bloom_label(level)]
        if info:
            query_parts.append(info["label"])
        evidence.append(
            AdvisoryEvidence(
                topic=topic.topic,
                topic_label=topic.label,
                bloom_level=level,
                misconception=tag,
                misconception_label=(info or {}).get("label"),
                query=" ".join(query_parts),
                k=k,
            )
        )
    return evidence


def validate_advisory(
    advisory: Advisory,
    analysis: WeaknessAnalysis,
    chunks_by_topic: Mapping[str, Sequence],
) -> ValidationResult:
    """Guardrail: the advisor may explain and prioritize, but it cannot invent weakness or level."""
    issues: list[str] = []
    weak_topics = {item.topic: item for item in analysis.weak_areas}

    if not advisory.summary.strip():
        issues.append("Advisory summary is empty.")

    if len(advisory.weak_areas) > 3:
        issues.append("Advisory has more than three weak areas.")

    if not weak_topics and advisory.weak_areas:
        issues.append("Advisory invented weak areas when the analyzer found none.")

    seen_topics: set[str] = set()
    for area in advisory.weak_areas:
        if area.topic in seen_topics:
            issues.append(f"Duplicate weak area topic: {area.topic}.")
            continue
        seen_topics.add(area.topic)

        analyzer_area = weak_topics.get(area.topic)
        if analyzer_area is None:
            issues.append(f"Advisory topic {area.topic} is not an analyzer weak area.")
            continue

        expected_level = analyzer_area.stuck_level or analyzer_area.highest_level_reached or 1
        if area.bloom_level != expected_level:
            issues.append(
                f"Advisory changed the level for {area.topic}: expected {expected_level}, got {area.bloom_level}."
            )

        allowed_tags = {item.tag for item in analyzer_area.repeated_misconceptions}
        if area.misconception and area.misconception not in allowed_tags:
            issues.append(f"Advisory invented misconception {area.misconception} for {area.topic}.")

        available_chunks = {chunk.chunk_id for chunk in chunks_by_topic.get(area.topic, [])}
        if not available_chunks:
            issues.append(f"No approved chunks were retrieved for {area.topic}.")
        for item in area.what_to_study:
            if not item.chunk_id:
                issues.append(f"Study item for {area.topic} has no chunk_id.")
            elif item.chunk_id not in available_chunks:
                issues.append(f"Study item cites unknown chunk {item.chunk_id} for {area.topic}.")
        for chunk_id in area.chunk_ids:
            if chunk_id not in available_chunks:
                issues.append(f"Advisory cites unknown chunk {chunk_id} for {area.topic}.")

    for topic in advisory.focus_order:
        if topic not in TOPIC_IDS:
            issues.append(f"Focus order contains unknown topic {topic}.")
    for area in advisory.weak_areas:
        if area.topic not in advisory.focus_order:
            issues.append(f"Focus order is missing weak area {area.topic}.")

    score = max(0.0, round(1.0 - 0.2 * len(issues), 4))
    return ValidationResult(
        passed=not issues,
        score=score,
        reason="; ".join(issues) if issues else "Advisory matches analyzer topics, levels, and retrieved evidence.",
    )


def template_advisory(
    analysis: WeaknessAnalysis,
    evidence: Sequence[AdvisoryEvidence],
    chunks_by_topic: Mapping[str, Sequence],
) -> Advisory:
    """Deterministic fallback used when the advisor LLM is unavailable or fails validation."""
    if not analysis.weak_areas:
        if analysis.insufficient_topics:
            summary = (
                "There is not enough evidence for a reliable weakness summary yet. "
                "Answer at least three questions in a topic, then ask for advice again."
            )
        else:
            summary = (
                "No clear weakness pattern has emerged. Keep practicing across topics and "
                "watch for the first repeated misconception."
            )
        return Advisory(
            summary=summary,
            weak_areas=[],
            strengths=[item.label for item in analysis.strengths[:3]],
            focus_order=analysis.focus_order,
        )

    evidence_by_topic = {item.topic: item for item in evidence}
    weak_areas: list[AdvisoryWeakArea] = []
    for topic in analysis.weak_areas:
        level = topic.stuck_level or topic.highest_level_reached or 1
        tag = topic.repeated_misconceptions[0].tag if topic.repeated_misconceptions else None
        info = misconception_info(topic.topic, tag)
        chunks = list(chunks_by_topic.get(topic.topic, []))[:3]
        study_items = [
            AdvisoryStudyItem(
                text=(chunk.heading or chunk.text[:220]).strip(),
                chunk_id=chunk.chunk_id,
            )
            for chunk in chunks
        ]
        if not study_items:
            study_items = [
                AdvisoryStudyItem(
                    text=f"Review the approved {topic.label} material at {bloom_label(level)} level.",
                    chunk_id=None,
                )
            ]
        accuracy_text = (
            f"{topic.accuracy_percent}% correct"
            if topic.accuracy_percent is not None
            else "not enough scored answers"
        )
        wrong = f"You answered {accuracy_text} in {topic.label}."
        if info:
            wrong += f" A repeated pattern is: {info['label']}."
        if topic.skip_percent:
            wrong += f" You skipped {topic.skip_percent}% of this topic."
        weak_areas.append(
            AdvisoryWeakArea(
                topic=topic.topic,
                bloom_level=level,
                what_went_wrong=wrong,
                misconception=tag,
                what_to_study=study_items,
                next_step=(
                    f"Practice three {bloom_label(level)} questions on {topic.label}, "
                    "then explain the rule or decision in your own words."
                ),
                chunk_ids=[chunk.chunk_id for chunk in chunks],
                source_links=[
                    str(chunk.metadata.get("source_url"))
                    for chunk in chunks
                    if chunk.metadata.get("source_url")
                ],
            )
        )

    summary = (
        f"Your clearest weak areas are {', '.join(item.label for item in analysis.weak_areas[:3])}. "
        "Start with the first one, then re-check the same pattern in a short practice set."
    )
    return Advisory(
        summary=summary,
        weak_areas=weak_areas,
        strengths=[item.label for item in analysis.strengths[:3]],
        focus_order=analysis.focus_order,
    )


def compare_sessions(previous: WeaknessAnalysis, current: WeaknessAnalysis) -> dict:
    """Small deterministic comparison used by the end-of-session summary."""
    previous_by_topic = {item.topic: item for item in previous.topics}
    changes = []
    for item in current.topics:
        before = previous_by_topic.get(item.topic)
        if before is None or before.accuracy is None or item.accuracy is None:
            continue
        changes.append(
            {
                "topic": item.topic,
                "label": item.label,
                "accuracy_before": before.accuracy,
                "accuracy_after": item.accuracy,
                "delta": round(item.accuracy - before.accuracy, 4),
            }
        )
    return {
        "previous_generated_at": previous.generated_at.isoformat(),
        "current_generated_at": current.generated_at.isoformat(),
        "changes": sorted(changes, key=lambda item: item["delta"]),
        "improved": [item for item in changes if item["delta"] > 0],
        "regressed": [item for item in changes if item["delta"] < 0],
    }
