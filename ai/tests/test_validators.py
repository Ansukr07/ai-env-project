from __future__ import annotations

from app.curriculum import Topic
from app.prompts import blind_solve_messages, grounding_messages, level_judge_messages
from app.schemas import BloomLevel, GeneratedQuestion
from app.validators import (
    BlindSolveJudgement,
    deterministic_grounding,
    normalize_question_payload,
    run_validators,
    validate_blind_solve,
    validate_dedupe,
    validate_level,
    validate_schema,
)


class NoLLM:
    available = False
    provider_configured = False
    model_name = "none"

    def invoke_json(self, *args, **kwargs):
        raise AssertionError("NoLLM should not be called")


def make_question() -> GeneratedQuestion:
    return GeneratedQuestion(
        topic=Topic.waste,
        bloom_level=BloomLevel.remember,
        stem="Which bin should clean cardboard go into?",
        options=["Paper recycling", "General waste", "Compost", "E-waste"],
        correct=0,
        rationale="The source says clean cardboard belongs in the paper recycling bin.",
        distractor_misconceptions=[
            None,
            "nearest-bin-is-correct",
            "residue-does-not-affect-recycling",
            "small-electronics-belong-in-mixed-recycling",
        ],
        chunk_ids=["waste:1"],
        supporting_quote="Clean cardboard belongs in the paper recycling bin.",
    )


def test_normalize_question_payload_handles_shape_drift() -> None:
    question = normalize_question_payload(
        {
            "topic": None,
            "bloom_level": "Remember",
            "stem": "Which bin should clean cardboard go into?",
            "options": {
                "A": "Paper recycling",
                "B": "General waste",
                "C": "Compost",
                "D": "E-waste",
            },
            "correct": "A",
            "rationale": "The source says clean cardboard belongs in the paper recycling bin.",
            "distractor_misconceptions": {
                "0": None,
                "1": "nearest-bin-is-correct",
                "2": "residue-does-not-affect-recycling",
                "3": "small-electronics-belong-in-mixed-recycling",
            },
            "chunk_ids": ["waste:1"],
            "supporting_quote": "Clean cardboard belongs in the paper recycling bin.",
        },
        topic="waste",
        level=1,
    )
    assert int(question.bloom_level) == 1
    assert question.correct == 0
    assert len(question.options) == 4
    assert question.distractor_misconceptions[0] is None


def test_schema_rejects_answer_key_leak() -> None:
    question = make_question().model_copy(update={"stem": "The correct answer is paper recycling. Which bin?"})
    result = validate_schema(question, 1)
    assert result.passed is False
    assert "answer-key" in result.reason


def test_deterministic_grounding_accepts_exact_quote(sample_chunk) -> None:
    result = deterministic_grounding(make_question(), [sample_chunk])
    assert result.passed is True
    assert result.score >= 0.6


def test_deterministic_grounding_rejects_unsupported_quote(sample_chunk) -> None:
    question = make_question().model_copy(
        update={"supporting_quote": "A completely unrelated statement about solar panels."}
    )
    result = deterministic_grounding(question, [sample_chunk])
    assert result.passed is False


def test_dedupe_rejects_similar_stem() -> None:
    result = validate_dedupe(
        "Which bin should clean cardboard go into?",
        ["Which bin should clean cardboard go into today?"],
    )
    assert result.passed is False


def test_run_validators_with_fake_llm(sample_chunk, fake_llm) -> None:
    report = run_validators(
        make_question(),
        chunks=[sample_chunk],
        target_level=1,
        recent_stems=[],
        llm=fake_llm,
    )
    assert report.passed is True
    assert report.grounding.passed is True
    assert report.blind_solve.passed is True
    assert report.level.passed is True


def test_blind_solve_requires_llm(sample_chunk) -> None:
    result = validate_blind_solve(make_question(), NoLLM())
    assert result.passed is False
    assert result.skipped is True


def test_blind_solve_accepts_option_index_alias() -> None:
    judgement = BlindSolveJudgement.model_validate(
        {"option_index": 2, "explanation": "The third option follows the source."}
    )
    assert judgement.answer_index == 2
    assert "source" in judgement.reason


def test_blind_solve_accepts_letter_answer() -> None:
    judgement = BlindSolveJudgement.model_validate({"answer_index": "C", "reason": "letter"})
    assert judgement.answer_index == 2


def test_validator_prompts_name_response_fields() -> None:
    question = make_question()
    blind = "\n".join(message["content"] for message in blind_solve_messages(question))
    grounding = "\n".join(message["content"] for message in grounding_messages(question, []))
    level = "\n".join(message["content"] for message in level_judge_messages(question))
    assert '"answer_index"' in blind
    assert "option_index" in blind
    assert '"entailed"' in grounding
    assert '"quote_present"' in grounding
    assert '"level"' in level


def test_run_validators_uses_one_model_check(sample_chunk, fake_llm) -> None:
    calls = []
    original = fake_llm.invoke_json

    def wrapped(messages, schema, temperature=None, max_tokens=None):
        calls.append((schema.__name__, max_tokens))
        return original(messages, schema, temperature=temperature, max_tokens=max_tokens)

    fake_llm.invoke_json = wrapped
    report = run_validators(
        make_question(),
        chunks=[sample_chunk],
        target_level=1,
        recent_stems=[],
        llm=fake_llm,
    )
    assert report.passed is True
    assert calls == [("BlindSolveJudgement", 160)]


def test_level_heuristic_without_llm() -> None:
    question = make_question()
    assert validate_level(question, 1, NoLLM()).passed is True
    applied = question.model_copy(update={"stem": "If you notice a leaking tap, what should you do next?"})
    assert validate_level(applied, 3, NoLLM()).passed is True
