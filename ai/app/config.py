from functools import lru_cache
from pathlib import Path

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "EcoGyaan AI"
    llm_provider: str = "groq"
    llm_model: str = "qwen/qwen3.8-27b"
    llm_temperature: float = Field(default=0.1, ge=0, le=1)
    # Writing calls reserve this many output tokens. Validation calls use the
    # smaller budget below so a short JSON answer does not reserve a full item.
    llm_max_tokens: int = Field(default=900, ge=200, le=8000)
    llm_validation_max_tokens: int = Field(default=160, ge=64, le=512)
    groq_api_key: str | None = None
    llm_api_key: str | None = None
    llm_base_url: str | None = "https://api.groq.com/openai/v1"

    chroma_collection: str = "ecogyaan_chunks"
    chroma_embedding_model: str = "all-MiniLM-L6-v2"

    data_dir: Path = Field(
        default_factory=lambda: Path(__file__).resolve().parent.parent / "data",
        validation_alias=AliasChoices("data_dir", "DATA_DIR", "AI_DATA_DIR"),
    )
    mongodb_uri: str | None = None
    mongodb_db_name: str = "ecogyaan"
    atlas_vector_index: str | None = None

    retrieval_k: int = Field(default=4, ge=1, le=12)
    advisory_k: int = Field(default=3, ge=1, le=8)
    recent_stem_limit: int = Field(default=10, ge=0, le=50)

    teacher_upload_max_bytes: int = Field(default=10 * 1024 * 1024, ge=1024)
    teacher_content_ttl_days: int = Field(default=365, ge=1, le=3650)
    ocr_enabled: bool = False
    clamav_host: str | None = None
    clamav_port: int = 3310

    @property
    def chroma_dir(self) -> Path:
        return self.data_dir / "chroma"

    @property
    def uploads_path(self) -> Path:
        return self.data_dir / "uploads.json"

    @property
    def questions_path(self) -> Path:
        return self.data_dir / "generated_questions.json"

    @property
    def audit_path(self) -> Path:
        return self.data_dir / "audit.json"

    @property
    def raw_uploads_dir(self) -> Path:
        return self.data_dir / "raw_uploads"

    def ensure_dirs(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.raw_uploads_dir.mkdir(parents=True, exist_ok=True)
        self.chroma_dir.mkdir(parents=True, exist_ok=True)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    settings = Settings()
    settings.ensure_dirs()
    return settings
