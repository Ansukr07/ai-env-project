from __future__ import annotations

from app.curriculum import TOPIC_IDS, Topic
from app.level_controller import (
    is_session_complete,
    new_state,
    next_topic,
    record_answer,
    record_answers,
    replay_bloom_decision,
    replay_level_state,
    session_progress,
    targeted_state,
)
from app.schemas import BloomLevel, LevelAnswer


def make_answer(
    question_id: str,
    *,
    correct: bool = True,
    skipped: bool = False,
    level: int = 1,
    topic: Topic = Topic.waste,
    misconception: str | None = None,
    confidence: int | None = None,
) -> LevelAnswer:
    return LevelAnswer(
        question_id=question_id,
        topic=topic,
        level=BloomLevel(level),
        correct=correct,
        skipped=skipped,
        misconception=misconception,
        confidence=confidence,
    )


def test_three_correct_promote() -> None:
    state = new_state()
    for index in range(3):
        decision = record_answer(state, make_answer(f"q{index}"))
        state = decision.state
    assert state.level == 2
    assert state.streak == 0
    assert state.promotion_count == 1
    assert decision.promotion is True
    assert decision.trace.reason == "three-correct-promotion"


def test_skip_is_neutral_and_does_not_break_streak() -> None:
    state = record_answers(
        new_state(),
        [
            make_answer("q1"),
            make_answer("q2"),
            make_answer("q3", skipped=True),
            make_answer("q4"),
        ],
    )
    assert state.level == 2
    assert state.streak == 0
    assert len(state.answers) == 4
    assert state.answers[2].skipped is True


def test_wrong_answer_resets_correct_streak() -> None:
    state = record_answers(
        new_state(),
        [
            make_answer("q1"),
            make_answer("q2"),
            make_answer("q3", correct=False),
            make_answer("q4"),
            make_answer("q5"),
        ],
    )
    assert state.level == 1
    assert state.streak == 2


def test_max_level_caps_promotion() -> None:
    state = record_answers(
        targeted_state(3),
        [make_answer(f"q{index}", level=3) for index in range(3)],
    )
    assert state.level == 3
    assert state.promotion_count == 0
    assert state.streak == 3


def test_default_has_no_demotion() -> None:
    state = record_answers(
        targeted_state(2),
        [make_answer(f"q{index}", correct=False, level=2) for index in range(5)],
    )
    assert state.level == 2
    assert state.wrong_streak == 5


def test_optional_demotion_after_wrong_streak() -> None:
    state = record_answers(
        targeted_state(3),
        [
            make_answer("q1", correct=False, level=3),
            make_answer("q2", correct=False, level=3),
        ],
        demote_after_wrong_streak=2,
    )
    assert state.level == 2
    assert state.wrong_streak == 0


def test_duplicate_question_is_idempotent() -> None:
    first = record_answer(new_state(), make_answer("q1"))
    second = record_answer(first.state, make_answer("q1"))
    assert second.duplicate is True
    assert len(second.state.answers) == 1
    assert second.trace.reason == "duplicate-question-ignored"


def test_replay_matches_live_decisions() -> None:
    answers = [make_answer(f"q{index}", correct=(index % 4 != 0)) for index in range(12)]
    live = record_answers(new_state(), answers)
    replay = replay_level_state(answers)
    assert live.level == replay.level
    assert live.streak == replay.streak
    assert live.promotion_count == replay.promotion_count
    assert len(live.answers) == len(replay.answers)
    traces = replay_bloom_decision(answers)
    assert len(traces) == len(answers)
    assert all(trace.policy_version == "bloom-v1" for trace in traces)


def test_topic_rotation_prefers_least_answered() -> None:
    state = new_state()
    assert next_topic(state) == "waste"
    state = record_answers(state, [make_answer("q1", topic=Topic.waste)])
    assert next_topic(state) == "water"
    state = record_answers(
        state,
        [make_answer(f"waste-{index}", topic=Topic.waste) for index in range(9)],
    )
    assert next_topic(state) == "water"


def test_session_completion_and_progress() -> None:
    answers = [
        make_answer(f"{topic}-{index}", topic=Topic(topic))
        for topic in TOPIC_IDS
        for index in range(10)
    ]
    state = record_answers(new_state(), answers)
    assert is_session_complete(state) is True
    assert session_progress(state) == {topic: 10 for topic in TOPIC_IDS}
