"""Teacher document ingestion, review, and lifecycle."""

from .chunking import ChunkDraft, chunk_text, count_tokens
from .extraction import (
    ExtractedDocument,
    ExtractionError,
    ScanResult,
    UploadValidationError,
    clean_text,
    decode_base64,
    detect_language,
    extract_document,
    extract_pdf,
    extract_text,
    fetch_url_text,
    scan_bytes,
    validate_upload,
)
from .pipeline import TeacherPipeline
from .topic_classifier import TopicClassification, classify_topic

__all__ = [
    "ChunkDraft",
    "ExtractedDocument",
    "ExtractionError",
    "ScanResult",
    "TeacherPipeline",
    "TopicClassification",
    "UploadValidationError",
    "chunk_text",
    "classify_topic",
    "clean_text",
    "count_tokens",
    "decode_base64",
    "detect_language",
    "extract_document",
    "extract_pdf",
    "extract_text",
    "fetch_url_text",
    "scan_bytes",
    "validate_upload",
]
