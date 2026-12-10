from __future__ import annotations

from datetime import datetime
from enum import Enum, IntEnum
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .curriculum import TOPIC_IDS, Topic


class BloomLevel(IntEnum):
    remember = 1
    understand = 2
    apply = 3


class LevelAnswer(BaseModel):
    model_config = ConfigDict(extra="ignore")

    question_id: str = Field(min_length=1, max_length=120)
    topic: Topic
    level: BloomLevel = BloomLevel.remember
    correct: bool = False
    skipped: bool = False
    misconception: str | None = Field(default=None, max_length=120)
    confidence: int | None = Field(default=None, ge=1, le=3)
    created_at: datetime | None = None


class LevelState(BaseModel):
    model_config = ConfigDict(extra="ignore")

    level: int = Field(default=1, ge=1, le=3)
    streak: int = Field(default=0, ge=0)
    wrong_streak: int = Field(default=0, ge=0)
    asked: list[str] = Field(default_factory=list)
    answers: list[LevelAnswer] = Field(default_factory=list)
    promotion_count: int = Field(default=0, ge=0)

    @field_validator("level")
    @classmethod
    def clamp_level(cls, value: int) -> int:
        return min(3, max(1, value))


class LevelDecisionRequest(BaseModel):
    state: LevelState = Field(default_factory=LevelState)
    answer: LevelAnswer
    demote_after_wrong_streak: int | None = Field(default=None, ge=2, le=10)


class LevelTrace(BaseModel):
    decision_type: Literal["bloom-level"] = "bloom-level"
    policy_version: str = "bloom-v1"
    after_response_count: int
    level_before: int
    level_after: int
    streak_before: int
    streak_after: int
    promotion: bool
    demotion: bool
    selected_level: int
    topic: str | None = None
    question_id: str | None = None
    question_level: int | None = None
    reason: str


class LevelDecisionResponse(BaseModel):
    state: LevelState
    duplicate: bool
    promotion: bool
    demotion: bool
    previous_level: int
    new_level: int
    streak_before: int
    streak_after: int
    trace: LevelTrace


class LevelReplayRequest(BaseModel):
    answers: list[LevelAnswer] = Field(default_factory=list, max_length=200)
    initial_level: int = Field(default=1, ge=1, le=3)
    demote_after_wrong_streak: int | None = Field(default=None, ge=2, le=10)


class LevelReplayResponse(BaseModel):
    state: LevelState
    traces: list[LevelTrace]


class Response(BaseModel):
    model_config = ConfigDict(extra="ignore")

    question_id: str = Field(default="", max_length=120)
    topic: Topic
    level: BloomLevel = BloomLevel.remember
    correct: bool = False
    skipped: bool = False
    misconception: str | None = Field(default=None, max_length=120)
    confidence: int | None = Field(default=None, ge=1, le=3)
    created_at: datetime | None = None


class ByLevel(BaseModel):
    level: int
    label: str
    answered: int
    scored: int
    correct: int
    accuracy: float | None
    skipped: int


class RepeatedMisconception(BaseModel):
    tag: str
    count: int
    label: str
    concept: str | None = None


class PriorityParts(BaseModel):
    accuracy_gap: float
    misconception: float
    skip: float
    confident_wrong: float


class TopicAnalysis(BaseModel):
    topic: str
    label: str
    answered: int
    scored: int
    correct: int
    skipped: int
    accuracy: float | None
    accuracy_percent: int | None
    by_level: list[ByLevel]
    highest_level_reached: int | None
    highest_level_label: str | None
    stuck_level: int | None
    stuck_level_label: str | None
    repeated_misconceptions: list[RepeatedMisconception]
    skip_rate: float
    skip_percent: int
    confident_wrong: int
    mean_confidence: float | None
    insufficient_data: bool
    priority: float
    priority_parts: PriorityParts


class OverallAnalysis(BaseModel):
    answered: int
    scored: int
    correct: int
    skipped: int
    accuracy: float | None
    accuracy_percent: int | None
    skip_rate: float


class WeaknessAnalysis(BaseModel):
    policy_version: str
    generated_at: datetime
    minimum_answers: int
    weights: dict[str, float]
    overall: OverallAnalysis
    topics: list[TopicAnalysis]
    ranked_topics: list[str]
    weak_areas: list[TopicAnalysis]
    strengths: list[TopicAnalysis]
    insufficient_topics: list[str]
    focus_order: list[str]


class WeaknessAnalyzeRequest(BaseModel):
    responses: list[Response] = Field(default_factory=list, max_length=200)
    weights: dict[str, float] | None = None
    max_weak_areas: int = Field(default=3, ge=1, le=5)


class ChunkScope(str, Enum):
    global_ = "global"
    teacher = "teacher"


class ChunkStatus(str, Enum):
    pending_review = "pending_review"
    approved = "approved"
    revoked = "revoked"
    expired = "expired"
    archived = "archived"


class Chunk(BaseModel):
    model_config = ConfigDict(extra="ignore")

    chunk_id: str = Field(min_length=1, max_length=160)
    source_id: str = Field(min_length=1, max_length=160)
    source_version: int = Field(default=1, ge=1)
    topic: Topic
    scope: Literal["global", "teacher"] = "global"
    owner_id: str | None = Field(default=None, max_length=120)
    text: str = Field(min_length=20, max_length=20000)
    token_count: int = Field(default=1, ge=1, le=4000)
    heading: str | None = Field(default=None, max_length=240)
    page: int | None = Field(default=None, ge=1)
    status: Literal["pending_review", "approved", "revoked", "expired", "archived"] = "approved"
    approved_at: datetime | None = None
    expires_at: datetime | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)

    @field_validator("chunk_id", "source_id", "text")
    @classmethod
    def strip_nonblank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank.")
        return value


class IngestRequest(BaseModel):
    action: Literal["upsert", "delete"] = "upsert"
    chunks: list[Chunk] = Field(default_factory=list, max_length=5000)
    source_id: str | None = Field(default=None, max_length=160)
    source_version: int | None = Field(default=None, ge=1)

    @model_validator(mode="after")
    def require_payload(self):
        if self.action == "upsert" and not self.chunks:
            raise ValueError("Upsert requires at least one chunk.")
        if self.action == "delete" and not self.source_id:
            raise ValueError("Delete requires source_id.")
        return self


class IngestResponse(BaseModel):
    action: str
    ingested: int
    deleted: int
    index_size: int


class RetrieveRequest(BaseModel):
    topic: Topic
    level: BloomLevel = BloomLevel.remember
    scope: Literal["global", "teacher"] = "global"
    owner_id: str | None = Field(default=None, max_length=120)
    query: str | None = Field(default=None, max_length=2000)
    k: int = Field(default=4, ge=1, le=12)


class RetrievedChunk(Chunk):
    score: float = 0.0
    bm25_score: float = 0.0
    dense_score: float = 0.0
    rerank_score: float = 0.0
    teacher_boost: float = 0.0


class RetrieveResponse(BaseModel):
    topic: str
    level: int
    scope: str
    k: int
    candidate_count: int
    chunks: list[RetrievedChunk]


class GeneratedQuestion(BaseModel):
    model_config = ConfigDict(extra="ignore")

    question_id: str | None = Field(default=None, max_length=120)
    topic: Topic
    bloom_level: BloomLevel
    stem: str = Field(min_length=20, max_length=700)
    options: list[str] = Field(min_length=4, max_length=4)
    correct: int = Field(ge=0, le=3)
    rationale: str = Field(min_length=20, max_length=1600)
    distractor_misconceptions: list[str | None] = Field(min_length=4, max_length=4)
    chunk_ids: list[str] = Field(min_length=1, max_length=8)
    supporting_quote: str = Field(min_length=10, max_length=1200)
    model: str | None = Field(default=None, max_length=120)
    prompt_version: str = Field(default="bloom-question-v5", max_length=120)
    source_version: str | None = Field(default=None, max_length=120)

    @field_validator("stem", "rationale", "supporting_quote")
    @classmethod
    def strip_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank.")
        return value

    @field_validator("options")
    @classmethod
    def validate_options(cls, value: list[str]) -> list[str]:
        cleaned = [option.strip() for option in value]
        if len(cleaned) != 4 or any(not option for option in cleaned):
            raise ValueError("Exactly four nonblank options are required.")
        if len({option.casefold() for option in cleaned}) != 4:
            raise ValueError("Options must be distinct.")
        return cleaned

    @field_validator("distractor_misconceptions")
    @classmethod
    def normalize_tags(cls, value: list[str | None]) -> list[str | None]:
        return [tag.strip().lower().replace(" ", "-") if isinstance(tag, str) and tag.strip() else None for tag in value]

    @field_validator("chunk_ids")
    @classmethod
    def unique_chunks(cls, value: list[str]) -> list[str]:
        cleaned = [item.strip() for item in value if item.strip()]
        if not cleaned:
            raise ValueError("At least one cited chunk is required.")
        if len(set(cleaned)) != len(cleaned):
            raise ValueError("Cited chunks must be unique.")
        return cleaned

    @model_validator(mode="after")
    def align_diagnostics(self):
        if len(self.distractor_misconceptions) != 4:
            raise ValueError("Each option needs a misconception tag or null.")
        if self.distractor_misconceptions[self.correct] is not None:
            raise ValueError("The correct answer cannot be tagged as a misconception.")
        return self


class ValidationResult(BaseModel):
    passed: bool
    score: float = Field(ge=0, le=1)
    reason: str = ""
    skipped: bool = False


class ValidationReport(BaseModel):
    schema_check: ValidationResult = Field(serialization_alias="schema")
    grounding: ValidationResult
    blind_solve: ValidationResult
    level: ValidationResult
    dedupe: ValidationResult
    passed: bool
    errors: list[str] = Field(default_factory=list)


class GenerateQuestionRequest(BaseModel):
    topic: Topic
    level: BloomLevel = BloomLevel.remember
    scope: Literal["global", "teacher"] = "global"
    owner_id: str | None = Field(default=None, max_length=120)
    k: int = Field(default=4, ge=1, le=8)
    recent_stems: list[str] = Field(default_factory=list, max_length=30)
    session_id: str | None = Field(default=None, max_length=120)
    prefetch: bool = False


class GenerateQuestionResponse(BaseModel):
    status: Literal["validated", "rejected"]
    question: GeneratedQuestion | None = None
    validation: ValidationReport | None = None
    retrieval: RetrieveResponse | None = None
    attempts: int = 0
    error: str | None = None


class SeedQuestion(BaseModel):
    prompt: str = Field(default="", max_length=600)
    notes: str = Field(default="", max_length=2000)


class GenerateQuizRequest(BaseModel):
    """One quiz grounded in the approved textbook corpus plus this request's notes.

    Notes are untrusted context for the call. They are not ingested into Chroma.
    """

    topic: Topic
    notes: str = Field(default="", max_length=200000)
    seed_questions: list[SeedQuestion] = Field(default_factory=list, max_length=2)
    scope: Literal["global", "teacher"] = "global"
    owner_id: str | None = Field(default=None, max_length=120)
    k: int = Field(default=4, ge=1, le=8)

    @model_validator(mode="after")
    def require_grounding_text(self):
        pieces = [self.notes.strip()]
        for item in self.seed_questions:
            pieces.append(item.prompt.strip())
            pieces.append(item.notes.strip())
        combined = "\n".join(piece for piece in pieces if piece)
        if len(combined) < 40:
            raise ValueError("Provide notes or example questions with enough text to ground a quiz.")
        if len(combined) > 200000:
            raise ValueError("Notes are too long.")
        return self


class QuizLevelResult(BaseModel):
    level: int = Field(ge=1, le=3)
    status: Literal["validated", "rejected"]
    question: GeneratedQuestion | None = None
    error: str | None = None


class GenerateQuizResponse(BaseModel):
    topic: str
    questions: list[QuizLevelResult]


class AdvisoryStudyItem(BaseModel):
    text: str = Field(min_length=8, max_length=300)
    chunk_id: str | None = Field(default=None, max_length=160)


class AdvisoryWeakArea(BaseModel):
    topic: str
    bloom_level: int = Field(ge=1, le=3)
    what_went_wrong: str = Field(min_length=10, max_length=400)
    misconception: str | None = Field(default=None, max_length=120)
    what_to_study: list[AdvisoryStudyItem] = Field(min_length=1, max_length=5)
    next_step: str = Field(min_length=10, max_length=400)
    chunk_ids: list[str] = Field(default_factory=list)
    source_links: list[str] = Field(default_factory=list)


class Advisory(BaseModel):
    summary: str = Field(min_length=20, max_length=700)
    weak_areas: list[AdvisoryWeakArea] = Field(default_factory=list, max_length=3)
    strengths: list[str] = Field(default_factory=list, max_length=5)
    focus_order: list[str] = Field(default_factory=list, max_length=8)


class AdvisoryEvidence(BaseModel):
    topic: str
    topic_label: str
    bloom_level: int = Field(ge=1, le=3)
    misconception: str | None = None
    misconception_label: str | None = None
    query: str
    k: int = 3


class AdviseRequest(BaseModel):
    analysis: WeaknessAnalysis
    scope: Literal["global", "teacher"] = "global"
    owner_id: str | None = Field(default=None, max_length=120)
    k: int = Field(default=3, ge=1, le=8)


class AdviseResponse(BaseModel):
    advisory: Advisory
    validation: ValidationResult
    evidence: list[AdvisoryEvidence]
    chunks: dict[str, list[RetrievedChunk]] = Field(default_factory=dict)
    status: Literal["validated", "template"] = "validated"
    attempts: int = 0


class TeacherUploadRequest(BaseModel):
    kind: Literal["pdf", "text", "url"]
    filename: str | None = Field(default=None, max_length=240)
    mime_type: str | None = Field(default=None, max_length=120)
    content_base64: str | None = None
    text: str | None = None
    url: str | None = Field(default=None, max_length=2048)
    topic: Topic | None = None

    @model_validator(mode="after")
    def require_kind_payload(self):
        if self.kind == "pdf" and not self.content_base64:
            raise ValueError("PDF uploads require content_base64.")
        if self.kind == "text" and not (self.text and self.text.strip()):
            raise ValueError("Text uploads require text.")
        if self.kind == "url" and not (self.url and self.url.startswith("https://")):
            raise ValueError("URL uploads require an HTTPS URL.")
        return self


class TeacherUploadRecord(BaseModel):
    upload_id: str
    owner_id: str
    teacher_name: str | None = None
    original_name: str | None = None
    mime_type: str | None = None
    size_bytes: int = 0
    kind: str
    storage_path: str | None = None
    source_url: str | None = None
    checksum: str | None = None
    status: str
    topic: str | None = None
    topic_confidence: float | None = None
    language: str = "en"
    extracted_text: str = ""
    extracted_text_preview: str = ""
    chunk_count: int = 0
    chunk_ids: list[str] = Field(default_factory=list)
    version: int = 1
    previous_upload_id: str | None = None
    off_topic: bool = False
    rejection_reason: str | None = None
    review_note: str | None = None
    reviewed_by: str | None = None
    reviewed_at: datetime | None = None
    approved_at: datetime | None = None
    expires_at: datetime | None = None
    audit: list[dict[str, Any]] = Field(default_factory=list)
    created_at: datetime | None = None
    updated_at: datetime | None = None


class UploadTopicRequest(BaseModel):
    topic: Topic


class UploadReviewRequest(BaseModel):
    note: str | None = Field(default=None, max_length=500)


class HealthResponse(BaseModel):
    status: str
    service: str
    provider_configured: bool
    model: str
    embedding_provider: str
    chunk_count: int
    llm_ready: bool


class CorpusChunkPreview(BaseModel):
    source_id: str
    filename: str
    topic: str
    chunks: int
    tokens: int
