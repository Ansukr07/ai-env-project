from __future__ import annotations

import argparse
import sys
from datetime import datetime, timezone
from pathlib import Path

# Allow `python scripts/ingest_corpus.py` from the ai/ directory.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import Settings
from app.curriculum import TOPIC_IDS, Topic
from app.retrieval import HybridRetriever
from app.schemas import Chunk
from app.store import ChromaChunkStore
from app.teacher_pipeline.chunking import chunk_text
from app.teacher_pipeline.extraction import clean_text, extract_pdf
from app.teacher_pipeline.topic_classifier import classify_topic


def parse_args() -> argparse.Namespace:
    project_root = Path(__file__).resolve().parents[2]
    parser = argparse.ArgumentParser(description="Ingest the base Corpus PDFs into ChromaDB as global approved chunks.")
    parser.add_argument("--corpus-dir", type=Path, default=project_root / "Corpus")
    parser.add_argument("--data-dir", type=Path, default=None)
    parser.add_argument("--topic", choices=TOPIC_IDS, default=None)
    parser.add_argument("--limit", type=int, default=None)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--reset", action="store_true")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    settings = Settings()
    if args.data_dir:
        settings.data_dir = args.data_dir
    settings.ensure_dirs()
    if not args.corpus_dir.exists():
        print(f"Corpus directory not found: {args.corpus_dir}")
        return 1
    pdfs = sorted(args.corpus_dir.glob("*.pdf"))
    if args.limit:
        pdfs = pdfs[: args.limit]
    if not pdfs:
        print(f"No PDFs found in {args.corpus_dir}")
        return 1

    store = ChromaChunkStore(path=settings.chroma_dir, collection_name=settings.chroma_collection)
    if args.reset:
        store.clear()
    retriever = HybridRetriever(store, default_k=settings.retrieval_k)

    now = datetime.now(timezone.utc)
    all_chunks: list[Chunk] = []
    summary: list[tuple[str, str, int, int]] = []
    for pdf in pdfs:
        print(f"Reading {pdf.name} ...")
        try:
            document = extract_pdf(pdf.read_bytes(), ocr_enabled=settings.corpus_ocr_enabled)
        except Exception as exc:
            print(f"  skipped: {type(exc).__name__}: {exc}")
            continue
        cleaned = clean_text(document.text)
        classification = classify_topic(cleaned)
        topic = args.topic or classification.topic
        if topic is None:
            print("  skipped: no topic could be inferred; rerun with --topic")
            continue
        drafts = chunk_text(cleaned, min_tokens=300, max_tokens=500, overlap=50)
        source_id = f"corpus:{pdf.stem}"
        tokens = 0
        for index, draft in enumerate(drafts):
            tokens += draft.token_count
            all_chunks.append(
                Chunk(
                    chunk_id=f"{source_id}:{index}",
                    source_id=source_id,
                    source_version=1,
                    topic=Topic(topic),
                    scope="global",
                    owner_id=None,
                    text=draft.text,
                    token_count=draft.token_count,
                    heading=draft.heading,
                    page=draft.page,
                    status="approved",
                    approved_at=now,
                    expires_at=None,
                    metadata={
                        "filename": pdf.name,
                        "path": str(pdf),
                        "title": pdf.stem,
                        "topic_confidence": classification.confidence,
                    },
                )
            )
        summary.append((pdf.name, topic, len(drafts), tokens))
        print(f"  topic={topic} confidence={classification.confidence:.2f} chunks={len(drafts)} tokens={tokens}")

    if args.dry_run:
        print("Dry run: no chunks were written.")
        return 0
    if not all_chunks:
        print("No chunks to ingest.")
        return 1
    written = retriever.ingest(all_chunks)
    print(f"Ingested {written} chunks into Chroma collection '{settings.chroma_collection}'.")
    print(f"Collection size: {store.count()}")
    for name, topic, chunks, tokens in summary:
        print(f"  {name}: topic={topic} chunks={chunks} tokens={tokens}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
