from __future__ import annotations

from collections import Counter
from datetime import datetime, timezone
from typing import Iterable, Sequence

from .curriculum import TOPIC_IDS
from .schemas import (
    BloomLevel,
    LevelAnswer,
    LevelDecisionResponse,
    LevelState,
    LevelTrace,
)

PROMOTION_STREAK = 3
MAX_LEVEL = 3
MIN_LEVEL = 1
QUESTIONS_PER_TOPIC = 10
TOPIC_COUNT = len(TOPIC_IDS)
SESSION_LENGTH = QUESTIONS_PER_TOPIC * TOPIC_COUNT
POLICY_VERSION = "bloom-v1"


def new_state(level: int = MIN_LEVEL) -> LevelState:
    return LevelState(level=max(MIN_LEVEL, min(MAX_LEVEL, level)))


def _topic_counts(state: LevelState) -> Counter[str]:
    return Counter(answer.topic.value for answer in state.answers)


def next_topic(state: LevelState, topics: Sequence[str] | None = None, questions_per_topic: int = QUESTIONS_PER_TOPIC) -> str | None:
    """Deterministically rotate topics by least-answered, then curriculum order."""
    ordered = list(topics or TOPIC_IDS)
    counts = _topic_counts(state)
    available = [topic for topic in ordered if counts[topic] < questions_per_topic]
    if not available:
        return None
    return min(available, key=lambda topic: (counts[topic], ordered.index(topic)))


def is_session_complete(
    state: LevelState,
    topics: Sequence[str] | None = None,
    questions_per_topic: int = QUESTIONS_PER_TOPIC,
) -> bool:
    ordered = list(topics or TOPIC_IDS)
    counts = _topic_counts(state)
    return all(counts[topic] >= questions_per_topic for topic in ordered)


def session_progress(
    state: LevelState,
    topics: Sequence[str] | None = None,
    questions_per_topic: int = QUESTIONS_PER_TOPIC,
) -> dict[str, int]:
    ordered = list(topics or TOPIC_IDS)
    counts = _topic_counts(state)
    return {topic: min(counts[topic], questions_per_topic) for topic in ordered}


def _build_trace(
    *,
    answer: LevelAnswer,
    level_before: int,
    level_after: int,
    streak_before: int,
    streak_after: int,
    promotion: bool,
    demotion: bool,
    after_response_count: int,
    reason: str,
) -> LevelTrace:
    return LevelTrace(
        policy_version=POLICY_VERSION,
        after_response_count=after_response_count,
        level_before=level_before,
        level_after=level_after,
        streak_before=streak_before,
        streak_after=streak_after,
        promotion=promotion,
        demotion=demotion,
        selected_level=level_after,
        topic=answer.topic.value,
        question_id=answer.question_id,
        question_level=int(answer.level),
        reason=reason,
    )


def record_answer(
    state: LevelState,
    answer: LevelAnswer,
    *,
    demote_after_wrong_streak: int | None = None,
) -> LevelDecisionResponse:
    """Apply one answer to a copy of the state.

    Rules:
    - A skip is neutral: it is recorded, but it neither builds nor breaks a streak.
    - Three consecutive correct answers promote one level, capped at L3.
    - A wrong answer resets the correct streak. Demotion is opt-in only.
    - Duplicate question ids are ignored and flagged, so replay is idempotent.
    """
    working = state.model_copy(deep=True)
    level_before = working.level
    streak_before = working.streak

    if answer.question_id in working.asked:
        trace = _build_trace(
            answer=answer,
            level_before=level_before,
            level_after=level_before,
            streak_before=streak_before,
            streak_after=working.streak,
            promotion=False,
            demotion=False,
            after_response_count=len(working.answers),
            reason="duplicate-question-ignored",
        )
        return LevelDecisionResponse(
            state=working,
            duplicate=True,
            promotion=False,
            demotion=False,
            previous_level=level_before,
            new_level=working.level,
            streak_before=streak_before,
            streak_after=working.streak,
            trace=trace,
        )

    working.asked.append(answer.question_id)
    working.answers.append(answer)

    promotion = False
    demotion = False
    reason = "recorded"

    if answer.skipped:
        reason = "skip-neutral"
    elif answer.correct:
        working.wrong_streak = 0
        if working.level >= MAX_LEVEL:
            working.streak = min(PROMOTION_STREAK, working.streak + 1)
            reason = "max-level-correct"
        else:
            working.streak += 1
            if working.streak >= PROMOTION_STREAK:
                working.level += 1
                working.streak = 0
                working.promotion_count += 1
                promotion = True
                reason = "three-correct-promotion"
            else:
                reason = "correct-streak"
    else:
        working.streak = 0
        working.wrong_streak += 1
        reason = "wrong-reset-streak"
        if (
            demote_after_wrong_streak is not None
            and working.wrong_streak >= demote_after_wrong_streak
            and working.level > MIN_LEVEL
        ):
            working.level -= 1
            working.wrong_streak = 0
            demotion = True
            reason = "wrong-streak-demotion"

    trace = _build_trace(
        answer=answer,
        level_before=level_before,
        level_after=working.level,
        streak_before=streak_before,
        streak_after=working.streak,
        promotion=promotion,
        demotion=demotion,
        after_response_count=len(working.answers),
        reason=reason,
    )
    return LevelDecisionResponse(
        state=working,
        duplicate=False,
        promotion=promotion,
        demotion=demotion,
        previous_level=level_before,
        new_level=working.level,
        streak_before=streak_before,
        streak_after=working.streak,
        trace=trace,
    )


def record_answers(
    state: LevelState,
    answers: Iterable[LevelAnswer],
    *,
    demote_after_wrong_streak: int | None = None,
) -> LevelState:
    working = state.model_copy(deep=True)
    for answer in answers:
        working = record_answer(
            working,
            answer,
            demote_after_wrong_streak=demote_after_wrong_streak,
        ).state
    return working


def replay_level_state(
    answers: Iterable[LevelAnswer],
    *,
    initial_level: int = MIN_LEVEL,
    demote_after_wrong_streak: int | None = None,
) -> LevelState:
    return record_answers(
        new_state(initial_level),
        answers,
        demote_after_wrong_streak=demote_after_wrong_streak,
    )


def replay_bloom_decision(
    answers: Iterable[LevelAnswer],
    *,
    initial_level: int = MIN_LEVEL,
    demote_after_wrong_streak: int | None = None,
) -> list[LevelTrace]:
    """Replay a stored answer list and return the same trace the live path would store."""
    state = new_state(initial_level)
    traces: list[LevelTrace] = []
    for answer in answers:
        decision = record_answer(
            state,
            answer,
            demote_after_wrong_streak=demote_after_wrong_streak,
        )
        state = decision.state
        traces.append(decision.trace)
    return traces


def level_summary(state: LevelState) -> dict:
    counts = _topic_counts(state)
    return {
        "policy_version": POLICY_VERSION,
        "level": state.level,
        "streak": state.streak,
        "wrong_streak": state.wrong_streak,
        "answered": len(state.answers),
        "asked": len(state.asked),
        "promotion_count": state.promotion_count,
        "topic_counts": {topic: counts[topic] for topic in TOPIC_IDS},
        "session_length": SESSION_LENGTH,
        "complete": is_session_complete(state),
        "next_topic": next_topic(state),
    }


def targeted_state(level: int) -> LevelState:
    """State used by a 'Practice this' targeted session at a stuck level."""
    return new_state(level)


def bloom_label(level: int) -> str:
    return {
        int(BloomLevel.remember): "Remember",
        int(BloomLevel.understand): "Understand",
        int(BloomLevel.apply): "Apply",
    }.get(level, "Remember")


def now_utc() -> datetime:
    return datetime.now(timezone.utc)
