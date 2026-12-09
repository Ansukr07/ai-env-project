from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

from app.curriculum import Topic
from app.schemas import (
    Advisory,
    AdvisoryStudyItem,
    AdvisoryWeakArea,
    BloomLevel,
    Chunk,
    Response,
)
from app.weakness_analyzer import (
    analyze_topic,
    analyze_weaknesses,
    build_advisory_evidence,
    compare_sessions,
    template_advisory,
    validate_advisory,
)


def response(
    topic: str,
    level: int,
    *,
    correct: bool,
    skipped: bool = False,
    misconception: str | None = None,
    confidence: int | None = None,
) -> Response:
    return Response(
        question_id=uuid4().hex,
        topic=Topic(topic),
        level=BloomLevel(level),
        correct=correct,
        skipped=skipped,
        misconception=misconception,
        confidence=confidence,
    )


def weak_waste_analysis():
    rows = [
        response("waste", 1, correct=True),
        response("waste", 1, correct=True),
        response("waste", 1, correct=True),
        response("waste", 2, correct=True),
        response("waste", 2, correct=False, misconception="nearest-bin-is-correct"),
        response("waste", 2, correct=False, misconception="nearest-bin-is-correct"),
    ]
    return analyze_weaknesses(rows)


def test_insufficient_data_is_explicit() -> None:
    analysis = analyze_weaknesses(
        [
            response("waste", 1, correct=True),
            response("waste", 1, correct=False),
        ]
    )
    waste = next(item for item in analysis.topics if item.topic == "waste")
    assert waste.insufficient_data is True
    assert waste.priority == 0.0
    assert analysis.weak_areas == []
    assert "waste" in analysis.insufficient_topics


def test_level_accuracy_and_stuck_level() -> None:
    rows = [
        response("waste", 1, correct=True),
        response("waste", 1, correct=True),
        response("waste", 1, correct=True),
        response("waste", 2, correct=True),
        response("waste", 2, correct=False),
    ]
    analysis = analyze_weaknesses(rows)
    waste = next(item for item in analysis.topics if item.topic == "waste")
    assert waste.accuracy == 0.8
    assert waste.highest_level_reached == 2
    assert waste.stuck_level == 2
    assert waste.by_level[0].accuracy == 1.0
    assert waste.by_level[1].accuracy == 0.5
    assert waste in analysis.weak_areas


def test_repeated_misconception_and_priority() -> None:
    rows = [
        response("waste", 1, correct=False, misconception="all-paper-items-are-recyclable"),
        response("waste", 1, correct=False, misconception="all-paper-items-are-recyclable"),
        response("waste", 1, correct=True),
    ]
    analysis = analyze_weaknesses(rows)
    waste = next(item for item in analysis.topics if item.topic == "waste")
    assert waste.repeated_misconceptions[0].tag == "all-paper-items-are-recyclable"
    assert waste.repeated_misconceptions[0].count == 2
    assert waste.priority > 0
    assert waste in analysis.weak_areas


def test_skip_rate_and_confident_wrong() -> None:
    rows = [
        response("water", 1, correct=False, skipped=True),
        response("water", 1, correct=False, confidence=3),
        response("water", 1, correct=False, confidence=3),
    ]
    analysis = analyze_weaknesses(rows)
    water = next(item for item in analysis.topics if item.topic == "water")
    assert water.skip_rate == 0.3333
    assert water.confident_wrong == 2
    assert water.accuracy == 0.0
    assert water in analysis.weak_areas


def test_weak_areas_are_limited_and_ranked() -> None:
    rows = []
    for topic in ("waste", "water", "energy", "ewaste", "plastics"):
        rows.extend([response(topic, 1, correct=False) for _ in range(3)])
    rows.extend([response("waste", 1, correct=True) for _ in range(3)])
    analysis = analyze_weaknesses(rows, max_weak_areas=3)
    assert len(analysis.weak_areas) == 3
    priorities = [item.priority for item in analysis.weak_areas]
    assert priorities == sorted(priorities, reverse=True)
    assert len({item.topic for item in analysis.weak_areas}) == 3


def test_template_advisory_uses_retrieved_chunks() -> None:
    analysis = weak_waste_analysis()
    evidence = build_advisory_evidence(analysis, k=3)
    chunk = Chunk(
        chunk_id="waste:1",
        source_id="waste",
        source_version=1,
        topic=Topic.waste,
        scope="global",
        text="Check the material and the local sorting rule before choosing a bin.",
        token_count=20,
        heading="Sorting rules",
        status="approved",
        approved_at=datetime.now(timezone.utc),
    )
    advisory = template_advisory(analysis, evidence, {"waste": [chunk]})
    assert advisory.weak_areas
    assert advisory.weak_areas[0].topic == "waste"
    assert advisory.weak_areas[0].bloom_level == 2
    assert advisory.weak_areas[0].what_to_study[0].chunk_id == "waste:1"


def test_advisory_validator_rejects_level_change() -> None:
    analysis = weak_waste_analysis()
    chunk = Chunk(
        chunk_id="waste:1",
        source_id="waste",
        source_version=1,
        topic=Topic.waste,
        scope="global",
        text="Check the material and the local sorting rule before choosing a bin.",
        token_count=20,
        heading="Sorting rules",
        status="approved",
        approved_at=datetime.now(timezone.utc),
    )
    advisory = Advisory(
        summary="You have a repeated sorting misconception at the Understand level.",
        weak_areas=[
            AdvisoryWeakArea(
                topic="waste",
                bloom_level=1,
                what_went_wrong="You chose the nearest bin instead of checking the material rule.",
                misconception="nearest-bin-is-correct",
                what_to_study=[AdvisoryStudyItem(text="Review the sorting rule.", chunk_id="waste:1")],
                next_step="Practice three sorting questions.",
                chunk_ids=["waste:1"],
            )
        ],
        strengths=[],
        focus_order=["waste"],
    )
    result = validate_advisory(advisory, analysis, {"waste": [chunk]})
    assert result.passed is False
    assert "changed the level" in result.reason


def test_advisory_validator_accepts_grounded_advisory() -> None:
    analysis = weak_waste_analysis()
    chunk = Chunk(
        chunk_id="waste:1",
        source_id="waste",
        source_version=1,
        topic=Topic.waste,
        scope="global",
        text="Check the material and the local sorting rule before choosing a bin.",
        token_count=20,
        heading="Sorting rules",
        status="approved",
        approved_at=datetime.now(timezone.utc),
    )
    advisory = Advisory(
        summary="You have a repeated sorting misconception at the Understand level.",
        weak_areas=[
            AdvisoryWeakArea(
                topic="waste",
                bloom_level=2,
                what_went_wrong="You chose the nearest bin instead of checking the material rule.",
                misconception="nearest-bin-is-correct",
                what_to_study=[AdvisoryStudyItem(text="Review the sorting rule.", chunk_id="waste:1")],
                next_step="Practice three Understand questions about sorting rules.",
                chunk_ids=["waste:1"],
            )
        ],
        strengths=[],
        focus_order=["waste"],
    )
    result = validate_advisory(advisory, analysis, {"waste": [chunk]})
    assert result.passed is True


def test_analyze_topic_and_compare_sessions() -> None:
    first = analyze_weaknesses([response("waste", 1, correct=False) for _ in range(3)])
    second = analyze_weaknesses([response("waste", 1, correct=True) for _ in range(3)])
    waste = analyze_topic([response("waste", 1, correct=True)], "waste")
    assert waste.topic == "waste"
    comparison = compare_sessions(first, second)
    assert comparison["improved"]
