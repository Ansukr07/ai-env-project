#!/bin/sh
set -u
if [ "${ECOGYAAN_INGEST_CORPUS:-}" = "1" ]; then
  python scripts/ingest_corpus.py --corpus-dir "${CORPUS_DIR:-/corpus}" \
    || echo "Corpus ingest did not complete; starting with the current index."
fi
exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8002}"
