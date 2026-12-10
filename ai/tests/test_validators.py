from __future__ import annotations

from app.curriculum import Topic
from app.prompts import blind_solve_messages, generation_messages, grounding_messages, level_judge_messages
from app.schemas import BloomLevel, GeneratedQuestion
from app.validators import (
    BlindSolveJudgement,
    QuestionDraft,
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
    assert "answer_index" in blind
    assert "option_index" in blind
    assert "entailed" in grounding
    assert "quote_present" in grounding
    assert '"level"' in level


def test_question_draft_accepts_option_index_and_clears_the_correct_tag() -> None:
    draft = QuestionDraft.model_validate({
        "question": "Which bin should clean cardboard go into?",
        "options": ["Paper recycling", "General waste", "Compost", "E-waste"],
        "option_index": "A",
        "explanation": "The source says clean cardboard belongs in the paper recycling bin.",
        "chunk_ids": "teacher-notes-1",
        "quote": "Clean cardboard belongs in the paper recycling bin.",
        "distractor_misconceptions": [
            "wrong-bin",
            "nearest-bin-is-correct",
            "residue-does-not-affect-recycling",
            "small-electronics-belong-in-mixed-recycling",
        ],
    })
    question = normalize_question_payload(draft.model_dump(), topic="waste", level=1)
    assert question.correct == 0
    assert question.distractor_misconceptions[0] is None
    assert question.chunk_ids == ["teacher-notes-1"]
    assert question.supporting_quote.startswith("Clean cardboard")


def test_fast_mode_keeps_a_grounded_question_without_another_model_call(sample_chunk) -> None:
    report = run_validators(
        make_question(),
        chunks=[sample_chunk],
        target_level=1,
        recent_stems=[],
        llm=NoLLM(),
        fast_mode=True,
    )
    assert report.passed is True
    assert report.grounding.passed is True
    assert report.blind_solve.skipped is True


def test_fast_mode_rejects_a_stem_from_another_level(sample_chunk) -> None:
    question = make_question().model_copy(update={"stem": "Why does food residue change how cardboard is sorted?"})
    report = run_validators(
        question,
        chunks=[sample_chunk],
        target_level=1,
        recent_stems=[],
        llm=NoLLM(),
        fast_mode=True,
    )
    assert report.passed is False
    assert report.errors[0].startswith("level:")


def test_grounding_matches_a_notes_id_without_its_suffix(sample_chunk) -> None:
    chunk = sample_chunk.model_copy(update={"chunk_id": "teacher-notes-1"})
    question = make_question().model_copy(update={"chunk_ids": ["teacher-notes"]})
    report = run_validators(
        question,
        chunks=[chunk],
        target_level=1,
        recent_stems=[],
        llm=NoLLM(),
        fast_mode=True,
    )
    assert report.passed is True
    assert report.grounding.passed is True


def test_generation_prompt_quotes_a_short_excerpt(sample_chunk) -> None:
    long_chunk = sample_chunk.model_copy(update={
        "text": "Clean cardboard belongs in the paper recycling bin. " + ("Extra campus policy detail. " * 200),
    })
    user = generation_messages(
        topic="waste",
        level=1,
        chunks=[long_chunk],
        recent_stems=[],
        misconceptions=[],
        seed_questions=[],
    )[-1]["content"]
    assert "which of the following" in user
    assert "not option_index" in user
    assert "Clean cardboard belongs in the paper recycling bin." in user
    assert long_chunk.text not in user
    assert len(user) < len(long_chunk.text)


def test_level_heuristic_without_llm() -> None:
    question = make_question()
    assert validate_level(question, 1, NoLLM()).passed is True
    applied = question.model_copy(update={"stem": "If you notice a leaking tap, what should you do next?"})
    assert validate_level(applied, 3, NoLLM()).passed is True
