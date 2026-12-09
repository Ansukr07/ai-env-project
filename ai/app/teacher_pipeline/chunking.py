from __future__ import annotations

import re
from dataclasses import dataclass
from functools import lru_cache

HEADING_RE = re.compile(r"^(#{1,6}\s+|\d+(\.\d+)*[\).]?\s+)")
SENTENCE_RE = re.compile(r"(?<=[.!?])\s+")


@dataclass
class ChunkDraft:
    text: str
    heading: str | None
    token_count: int
    page: int | None = None


@lru_cache(maxsize=1)
def _encoder():
    try:
        import tiktoken

        return tiktoken.get_encoding("cl100k_base")
    except Exception:
        return None


def count_tokens(text: str) -> int:
    encoder = _encoder()
    if encoder is not None:
        return max(1, len(encoder.encode(text)))
    return max(1, int(len((text or "").split()) * 1.3))


def _tail_tokens(text: str, count: int) -> str:
    if count <= 0 or not text:
        return ""
    encoder = _encoder()
    if encoder is not None:
        ids = encoder.encode(text)
        return encoder.decode(ids[-count:]) if len(ids) > count else text
    words = text.split()
    return " ".join(words[-count:]) if len(words) > count else text


def _is_heading(line: str) -> bool:
    stripped = line.strip()
    if not stripped or len(stripped) > 110:
        return False
    if HEADING_RE.match(stripped):
        return True
    if stripped.isupper() and len(stripped.split()) <= 12:
        return True
    if stripped.endswith(":") and len(stripped.split()) <= 12:
        return True
    return False


def split_sections(text: str) -> list[tuple[str | None, str]]:
    sections: list[tuple[str | None, str]] = []
    heading: str | None = None
    body: list[str] = []
    for line in text.split("\n"):
        if _is_heading(line):
            if body:
                sections.append((heading, "\n".join(body).strip()))
            heading = line.strip().lstrip("#").strip()
            body = []
        else:
            body.append(line)
    if body or heading:
        sections.append((heading, "\n".join(body).strip()))
    return [(item_heading, item_body) for item_heading, item_body in sections if item_body]


def _split_long_text(text: str, max_tokens: int) -> list[str]:
    if count_tokens(text) <= max_tokens:
        return [text]
    sentences = [part.strip() for part in SENTENCE_RE.split(text) if part.strip()]
    pieces: list[str] = []
    current: list[str] = []
    current_tokens = 0
    for sentence in sentences:
        sentence_tokens = count_tokens(sentence)
        if sentence_tokens > max_tokens:
            if current:
                pieces.append(" ".join(current))
                current = []
                current_tokens = 0
            words = sentence.split()
            word_chunk: list[str] = []
            word_tokens = 0
            for word in words:
                if word_tokens + 1 > max_tokens and word_chunk:
                    pieces.append(" ".join(word_chunk))
                    word_chunk = []
                    word_tokens = 0
                word_chunk.append(word)
                word_tokens += 1
            if word_chunk:
                pieces.append(" ".join(word_chunk))
            continue
        if current and current_tokens + sentence_tokens > max_tokens:
            pieces.append(" ".join(current))
            current = []
            current_tokens = 0
        current.append(sentence)
        current_tokens += sentence_tokens
    if current:
        pieces.append(" ".join(current))
    return pieces


def _merge_short(chunks: list[str], *, min_tokens: int, max_tokens: int) -> list[str]:
    merged: list[str] = []
    for chunk in chunks:
        if merged and count_tokens(merged[-1]) < min_tokens:
            candidate = f"{merged[-1]}\n\n{chunk}"
            if count_tokens(candidate) <= max_tokens:
                merged[-1] = candidate
                continue
        merged.append(chunk)
    return merged


def _pack_paragraphs(paragraphs: list[str], *, max_tokens: int, overlap_tokens: int) -> list[str]:
    expanded: list[str] = []
    for paragraph in paragraphs:
        expanded.extend(_split_long_text(paragraph, max_tokens))
    chunks: list[str] = []
    current: list[str] = []
    current_tokens = 0
    for paragraph in expanded:
        paragraph_tokens = count_tokens(paragraph)
        if current and current_tokens + paragraph_tokens > max_tokens:
            emitted = "\n\n".join(current)
            chunks.append(emitted)
            overlap = _tail_tokens(emitted, overlap_tokens)
            current = [overlap] if overlap else []
            current_tokens = count_tokens(overlap) if overlap else 0
        current.append(paragraph)
        current_tokens += paragraph_tokens
    if current:
        chunks.append("\n\n".join(current))
    return chunks


def chunk_text(
    text: str,
    *,
    min_tokens: int = 300,
    max_tokens: int = 500,
    overlap: int = 50,
    page: int | None = None,
) -> list[ChunkDraft]:
    sections = split_sections(text)
    if not sections:
        sections = [(None, text.strip())]
    drafts: list[ChunkDraft] = []
    for heading, body in sections:
        heading_tokens = count_tokens(heading) if heading else 0
        body_budget = max(120, max_tokens - heading_tokens)
        paragraphs = [part.strip() for part in re.split(r"\n{2,}", body) if part.strip()]
        if not paragraphs:
            continue
        raw_chunks = _pack_paragraphs(paragraphs, max_tokens=body_budget, overlap_tokens=overlap)
        raw_chunks = _merge_short(raw_chunks, min_tokens=min_tokens - heading_tokens, max_tokens=body_budget)
        for raw in raw_chunks:
            chunk_body = raw.strip()
            if not chunk_body:
                continue
            chunk_text_value = f"{heading}\n{chunk_body}" if heading else chunk_body
            drafts.append(
                ChunkDraft(
                    text=chunk_text_value,
                    heading=heading,
                    token_count=count_tokens(chunk_text_value),
                    page=page,
                )
            )
    return drafts
