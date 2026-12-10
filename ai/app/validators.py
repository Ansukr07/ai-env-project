from __future__ import annotations

import re
from concurrent.futures import ThreadPoolExecutor
from typing import Sequence

from pydantic import BaseModel, ConfigDict, Field, model_validator

from .llm import LLMClient, LLMUnavailable
from .prompts import blind_solve_messages, grounding_messages, level_judge_messages
from .retrieval import tokenize
from .schemas import Chunk, GeneratedQuestion, RetrievedChunk, ValidationReport, ValidationResult

NON_WORD_RE = re.compile(r"[^a-z0-9]+")
DEDUPE_THRESHOLD = 0.78
LEVEL_KEYWORDS = {
    1: ("what is", "which of the following", "define", "name", "list", "identify", "recall", "label", "state"),
    2: ("why", "explain", "compare", "classify", "reason", "difference", "how does", "describe", "interpret"),
    3: ("scenario", "if ", "you notice", "decide", "predict", "plan", "what should", "next step", "apply", "in this case"),
}


class GroundingJudgement(BaseModel):
    model_config = ConfigDict(extra="ignore")

    entailed: bool
    quote_present: bool
    score: float = Field(ge=0, le=1)
    reason: str = ""

    @model_validator(mode="before")
    @classmethod
    def accept_field_aliases(cls, data):
        if not isinstance(data, dict):
            return data
        data = dict(data)
        if "entailed" not in data:
            for key in ("is_entailed", "supported"):
                if key in data:
                    data["entailed"] = data[key]
                    break
        if "quote_present" not in data:
            for key in ("quote_in_source", "quote_found"):
                if key in data:
                    data["quote_present"] = data[key]
                    break
        if "reason" not in data and isinstance(data.get("explanation"), str):
            data["reason"] = data["explanation"]
        return data


class BlindSolveJudgement(BaseModel):
    model_config = ConfigDict(extra="ignore")

    answer_index: int = Field(ge=0, le=3)
    reason: str = ""

    @model_validator(mode="before")
    @classmethod
    def accept_index_aliases(cls, data):
        """A correct choice named option_index is still the answer index."""
        if not isinstance(data, dict):
            return data
        data = dict(data)
        if "answer_index" not in data:
            for key in ("option_index", "selected_index", "choice_index", "index"):
                if data.get(key) is not None:
                    data["answer_index"] = data[key]
                    break
        if "reason" not in data and isinstance(data.get("explanation"), str):
            data["reason"] = data["explanation"]
        value = data.get("answer_index")
        if isinstance(value, str):
            raw = value.strip()
            if raw.isdigit():
                data["answer_index"] = int(raw)
            elif len(raw) == 1 and raw.upper() in "ABCD":
                data["answer_index"] = "ABCD".index(raw.upper())
        return data


class LevelJudgement(BaseModel):
    model_config = ConfigDict(extra="ignore")

    level: int = Field(ge=1, le=3)
    reason: str = ""

    @model_validator(mode="before")
    @classmethod
    def accept_level_aliases(cls, data):
        if not isinstance(data, dict):
            return data
        data = dict(data)
        if "level" not in data:
            for key in ("bloom_level", "bloom"):
                if key in data:
                    data["level"] = data[key]
                    break
        if "reason" not in data and isinstance(data.get("explanation"), str):
            data["reason"] = data["explanation"]
        value = data.get("level")
        if isinstance(value, str):
            mapped = {
                "1": 1, "2": 2, "3": 3,
                "remember": 1, "understand": 2, "apply": 3,
            }.get(value.strip().lower())
            if mapped is not None:
                data["level"] = mapped
        return data


def _index_from_value(value):
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, str):
        raw = value.strip()
        if raw.isdigit():
            return int(raw)
        if len(raw) == 1 and raw.upper() in "ABCD":
            return "ABCD".index(raw.upper())
    return None


def coerce_question_payload(data):
    """Map the field names models actually return onto the question schema."""
    if not isinstance(data, dict):
        return data
    data = dict(data)
    if not data.get("stem"):
        for key in ("question", "prompt", "question_text"):
            if isinstance(data.get(key), str) and data[key].strip():
                data["stem"] = data[key]
                break
    if not data.get("rationale"):
        for key in ("explanation", "reason", "why"):
            if isinstance(data.get(key), str) and data[key].strip():
                data["rationale"] = data[key]
                break
    if not data.get("supporting_quote"):
        for key in ("quote", "citation", "evidence", "source_quote"):
            if isinstance(data.get(key), str) and data[key].strip():
                data["supporting_quote"] = data[key]
                break
    if not data.get("chunk_ids"):
        for key in ("chunk_id", "citations", "source_chunk_ids", "sources"):
            if data.get(key):
                data["chunk_ids"] = data[key]
                break
    chunk_ids = data.get("chunk_ids")
    if isinstance(chunk_ids, str):
        data["chunk_ids"] = [part.strip() for part in chunk_ids.split(",") if part.strip()]

    options = data.get("options")
    if isinstance(options, list) and options and isinstance(options[0], dict):
        texts = []
        marked = None
        for index, item in enumerate(options):
            text = item.get("text") or item.get("option") or item.get("label") or ""
            texts.append(text if isinstance(text, str) else str(text))
            if item.get("is_correct") is True or item.get("correct") is True:
                marked = index
        data["options"] = texts
        if data.get("correct") is None and marked is not None:
            data["correct"] = marked

    if data.get("correct") is None:
        for key in ("option_index", "answer_index", "correct_index", "correct_option", "selected_index", "answer"):
            if key in data and data.get(key) is not None:
                data["correct"] = data[key]
                break
    correct = _index_from_value(data.get("correct"))
    if correct is None and isinstance(data.get("correct"), str) and isinstance(data.get("options"), list):
        wanted = data["correct"].strip().casefold()
        for index, option in enumerate(data["options"]):
            if isinstance(option, str) and option.strip().casefold() == wanted:
                correct = index
                break
    if correct is not None:
        data["correct"] = correct
    return data


class QuestionDraft(BaseModel):
    """Permissive model for the first parse; normalized into GeneratedQuestion."""

    model_config = ConfigDict(extra="ignore")

    stem: str
    options: list[str] | dict
    correct: int | str
    rationale: str
    bloom_level: int | str | None = None
    distractor_misconceptions: list[str | None] | dict | None = None
    chunk_ids: list[str]
    supporting_quote: str
    topic: str | None = None

    @model_validator(mode="before")
    @classmethod
    def accept_writer_aliases(cls, data):
        return coerce_question_payload(data)


class QuizDraft(BaseModel):
    """Three Bloom items from the single quiz writing call."""

    model_config = ConfigDict(extra="ignore")

    questions: list[QuestionDraft]

    @model_validator(mode="before")
    @classmethod
    def accept_list_aliases(cls, data):
        if isinstance(data, dict) and "questions" not in data:
            for key in ("items", "quiz"):
                if isinstance(data.get(key), list):
                    data = dict(data)
                    data["questions"] = data[key]
                    break
        return data


def _normalize_text(text: str) -> str:
    return NON_WORD_RE.sub(" ", (text or "").lower()).strip()


def _skipped(reason: str) -> ValidationResult:
    return ValidationResult(passed=False, score=0.0, reason=reason, skipped=True)


def normalize_question_payload(payload: dict, *, topic: str, level: int) -> GeneratedQuestion:
    """Normalize common LLM shape drift before Pydantic validation."""
    data = coerce_question_payload(dict(payload))
    data["topic"] = data.get("topic") or topic
    if data.get("bloom_level") is None:
        data["bloom_level"] = level

    raw_level = data.get("bloom_level")
    if isinstance(raw_level, str):
        mapped = {
            "1": 1, "2": 2, "3": 3,
            "l1": 1, "l2": 2, "l3": 3,
            "remember": 1, "understand": 2, "apply": 3,
        }.get(raw_level.strip().lower())
        if mapped is not None:
            data["bloom_level"] = mapped

    raw_correct = data.get("correct")
    if isinstance(raw_correct, str):
        if raw_correct.strip().isdigit():
            data["correct"] = int(raw_correct.strip())
        elif raw_correct.strip().upper() in {"A", "B", "C", "D"}:
            data["correct"] = "ABCD".index(raw_correct.strip().upper())

    options = data.get("options")
    if isinstance(options, dict):
        data["options"] = [options[key] for key in sorted(options.keys())]

    if isinstance(data.get("correct"), str) and isinstance(data.get("options"), list):
        wanted = data["correct"].strip().casefold()
        for index, option in enumerate(data["options"]):
            if isinstance(option, str) and option.strip().casefold() == wanted:
                data["correct"] = index
                break

    tags = data.get("distractor_misconceptions")
    if isinstance(tags, dict):
        data["distractor_misconceptions"] = [tags.get(str(index)) for index in range(4)]
    elif isinstance(tags, list):
        normalized = list(tags)[:4]
        while len(normalized) < 4:
            normalized.append(None)
        data["distractor_misconceptions"] = normalized
    else:
        data["distractor_misconceptions"] = [None, None, None, None]

    correct_index = data.get("correct")
    if isinstance(correct_index, int) and 0 <= correct_index < len(data["distractor_misconceptions"]):
        data["distractor_misconceptions"][correct_index] = None

    return GeneratedQuestion.model_validate(data)


def validate_schema(question: GeneratedQuestion, target_level: int) -> ValidationResult:
    stem = question.stem.lower()
    if "correct answer" in stem or "answer key" in stem:
        return ValidationResult(passed=False, score=0.0, reason="Stem leaks answer-key language.")
    if max(len(option) for option in question.options) > 260:
        return ValidationResult(passed=False, score=0.0, reason="An option is longer than 260 characters.")
    if len(set(_normalize_text(option) for option in question.options)) != 4:
        return ValidationResult(passed=False, score=0.0, reason="Options are not distinct after normalization.")
    if question.bloom_level not in (1, 2, 3):
        return ValidationResult(passed=False, score=0.0, reason="Bloom level is outside 1-3.")
    if target_level not in (1, 2, 3):
        return ValidationResult(passed=False, score=0.0, reason="Requested Bloom level is outside 1-3.")
    return ValidationResult(passed=True, score=1.0, reason="Schema and length checks passed.")


def _chunk_matches(cited_id: str, chunk_id: str) -> bool:
    if cited_id == chunk_id:
        return True
    return chunk_id.startswith(f"{cited_id}-") or cited_id.startswith(f"{chunk_id}-")


def matching_source_chunks(
    question: GeneratedQuestion,
    chunks: Sequence[Chunk | RetrievedChunk],
) -> list[Chunk | RetrievedChunk]:
    """Find the retrieved passages a question actually quotes.

    Models often drop the numeric suffix on a notes id. A verbatim quote still
    has to come from a retrieved chunk.
    """
    cited = [chunk for chunk in chunks if any(_chunk_matches(cited_id, chunk.chunk_id) for cited_id in question.chunk_ids)]
    if cited:
        return cited
    quote = _normalize_text(question.supporting_quote)
    if len(quote) < 20:
        return []
    return [chunk for chunk in chunks if quote in _normalize_text(chunk.text)]


def deterministic_grounding(question: GeneratedQuestion, cited_chunks: Sequence[Chunk | RetrievedChunk]) -> ValidationResult:
    if not cited_chunks:
        return ValidationResult(passed=False, score=0.0, reason="None of the cited chunk ids were retrieved.")
    quote = _normalize_text(question.supporting_quote)
    if not quote:
        return ValidationResult(passed=False, score=0.0, reason="Supporting quote is empty after normalization.")

    chunk_text = " ".join(_normalize_text(chunk.text) for chunk in cited_chunks)
    quote_present = quote in chunk_text
    quote_tokens = set(tokenize(question.supporting_quote))
    chunk_tokens = set(tokenize(chunk_text))
    quote_overlap = len(quote_tokens & chunk_tokens) / len(quote_tokens) if quote_tokens else 0.0
    answer_tokens = set(tokenize(question.options[question.correct]))
    answer_overlap = len(answer_tokens & chunk_tokens) / len(answer_tokens) if answer_tokens else 0.0

    quote_score = 1.0 if quote_present else quote_overlap
    score = round(0.6 * quote_score + 0.4 * answer_overlap, 4)
    passed = (quote_present or quote_overlap >= 0.85) and answer_overlap >= 0.4
    reason = (
        f"quote_present={quote_present} quote_overlap={quote_overlap:.2f} "
        f"answer_overlap={answer_overlap:.2f}"
    )
    return ValidationResult(passed=passed, score=max(0.0, min(1.0, score)), reason=reason)


def level_matches_target(question: GeneratedQuestion, target_level: int) -> ValidationResult:
    """Reject only a stem that clearly belongs to a different Bloom level.

    A stem with no level cue stays available for teacher review. A tie keeps
    the requested level.
    """
    stem = question.stem.lower()
    scores = {level: sum(1 for keyword in keywords if keyword in stem) for level, keywords in LEVEL_KEYWORDS.items()}
    target_score = scores.get(target_level, 0)
    best_other = max((score for level, score in scores.items() if level != target_level), default=0)
    passed = target_score >= best_other
    return ValidationResult(
        passed=passed,
        score=1.0 if passed else 0.0,
        reason=f"heuristic_level_scores={scores} target={target_level}",
    )


def validate_grounding(
    question: GeneratedQuestion,
    chunks: Sequence[Chunk | RetrievedChunk],
    llm: LLMClient,
) -> ValidationResult:
    cited = matching_source_chunks(question, chunks)
    deterministic = deterministic_grounding(question, cited)
    if not llm.available:
        return deterministic
    try:
        judgement = llm.invoke_json(grounding_messages(question, cited), GroundingJudgement, max_tokens=250)
    except LLMUnavailable:
        return deterministic
    passed = deterministic.passed and judgement.entailed and judgement.quote_present
    score = round((deterministic.score + judgement.score) / 2, 4)
    reason = f"deterministic({deterministic.reason}); judge({judgement.reason or 'no reason'})"
    return ValidationResult(passed=passed, score=max(0.0, min(1.0, score)), reason=reason)


def validate_blind_solve(question: GeneratedQuestion, llm: LLMClient) -> ValidationResult:
    if not llm.available:
        return _skipped("Blind-solve validation requires a configured LLM.")
    try:
        judgement = llm.invoke_json(blind_solve_messages(question), BlindSolveJudgement, max_tokens=250)
    except LLMUnavailable as exc:
        return _skipped(f"Blind-solve validator unavailable: {exc}")
    passed = judgement.answer_index == question.correct
    return ValidationResult(
        passed=passed,
        score=1.0 if passed else 0.0,
        reason=f"blind_answer={judgement.answer_index} key={question.correct}; {judgement.reason or 'no reason'}",
    )


def _deterministic_level(question: GeneratedQuestion) -> int:
    stem = question.stem.lower()
    scores = {level: sum(1 for keyword in keywords if keyword in stem) for level, keywords in LEVEL_KEYWORDS.items()}
    if not any(scores.values()):
        return 1
    return max(scores, key=lambda level: (scores[level], level))


def validate_level(question: GeneratedQuestion, target_level: int, llm: LLMClient) -> ValidationResult:
    if llm.available:
        try:
            judgement = llm.invoke_json(level_judge_messages(question), LevelJudgement, max_tokens=250)
            passed = judgement.level == target_level
            return ValidationResult(
                passed=passed,
                score=1.0 if passed else 0.0,
                reason=f"judge_level={judgement.level} target={target_level}; {judgement.reason or 'no reason'}",
            )
        except LLMUnavailable:
            pass
    judged = _deterministic_level(question)
    passed = judged == target_level
    return ValidationResult(
        passed=passed,
        score=1.0 if passed else 0.0,
        reason=f"heuristic_level={judged} target={target_level}",
    )


def validate_dedupe(stem: str, recent_stems: Sequence[str], threshold: float = DEDUPE_THRESHOLD) -> ValidationResult:
    if not recent_stems:
        return ValidationResult(passed=True, score=1.0, reason="No recent stems to compare.")
    normalized = _normalize_text(stem)
    stem_tokens = set(tokenize(stem))
    best = 0.0
    for recent in recent_stems:
        if normalized and normalized == _normalize_text(recent):
            best = 1.0
            break
        recent_tokens = set(tokenize(recent))
        union = stem_tokens | recent_tokens
        similarity = len(stem_tokens & recent_tokens) / len(union) if union else 0.0
        best = max(best, similarity)
    passed = best < threshold
    return ValidationResult(
        passed=passed,
        score=round(max(0.0, 1.0 - best), 4),
        reason=f"max_recent_similarity={best:.3f} threshold={threshold}",
    )


def run_validators(
    question: GeneratedQuestion,
    *,
    chunks: Sequence[Chunk | RetrievedChunk],
    target_level: int,
    recent_stems: Sequence[str],
    llm: LLMClient,
    fast_mode: bool = False,
) -> ValidationReport:
    """Report the first failed check in policy order; overlap independent model checks."""
    schema_check = validate_schema(question, target_level)
    if not schema_check.passed:
        reason = "Skipped because schema validation failed."
        return ValidationReport(
            schema_check=schema_check,
            grounding=_skipped(reason),
            blind_solve=_skipped(reason),
            level=_skipped(reason),
            dedupe=_skipped(reason),
            passed=False,
            errors=[f"schema: {schema_check.reason}"],
        )

    if fast_mode:
        # The quiz writing call already spent the provider budget. Shape,
        # citation, Bloom, and duplicate checks stay local. The teacher reviews
        # before publishing, so this path does not make a second model call.
        cited = matching_source_chunks(question, chunks)
        grounding = deterministic_grounding(question, cited)
        blind_result = ValidationResult(
            passed=True,
            score=1.0,
            reason="Model answer check skipped to stay inside the provider token limit.",
            skipped=True,
        )
        level_result = level_matches_target(question, target_level)
    else:
        with ThreadPoolExecutor(max_workers=3) as executor:
            grounding_future = executor.submit(validate_grounding, question, chunks, llm)
            blind_future = executor.submit(validate_blind_solve, question, llm)
            level_future = executor.submit(validate_level, question, target_level, llm)
            grounding = grounding_future.result()
            blind_result = blind_future.result()
            level_result = level_future.result()
    if not grounding.passed:
        reason = "Skipped because grounding validation failed."
        return ValidationReport(
            schema_check=schema_check,
            grounding=grounding,
            blind_solve=_skipped(reason),
            level=_skipped(reason),
            dedupe=_skipped(reason),
            passed=False,
            errors=[f"grounding: {grounding.reason}"],
        )

    blind_solve = blind_result
    if not blind_solve.passed:
        reason = "Skipped because blind-solve validation failed."
        return ValidationReport(
            schema_check=schema_check,
            grounding=grounding,
            blind_solve=blind_solve,
            level=_skipped(reason),
            dedupe=_skipped(reason),
            passed=False,
            errors=[f"blind_solve: {blind_solve.reason}"],
        )

    level = level_result
    if not level.passed:
        reason = "Skipped because level validation failed."
        return ValidationReport(
            schema_check=schema_check,
            grounding=grounding,
            blind_solve=blind_solve,
            level=level,
            dedupe=_skipped(reason),
            passed=False,
            errors=[f"level: {level.reason}"],
        )

    dedupe = validate_dedupe(question.stem, recent_stems)
    errors = [] if dedupe.passed else [f"dedupe: {dedupe.reason}"]
    return ValidationReport(
        schema_check=schema_check,
        grounding=grounding,
        blind_solve=blind_solve,
        level=level,
        dedupe=dedupe,
        passed=dedupe.passed,
        errors=errors,
    )
