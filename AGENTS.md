# Agents guide: assessment intelligence

This file is for coding agents changing the generative and adaptive parts of EcoGyaan, the campus environmental-awareness quiz. Read it before editing `generator/`, `server/src/services/adaptive.js`, candidate review, or weak-area evaluation.

The product is a voluntary learning assessment: fifteen balanced baseline items, five adaptive practice items, then fifteen post-check items. Separate graded exams may use the owner-approved proctoring flow: camera and microphone presence checks, fullscreen, screenshot/screen-share shortcut blocking where browsers support it, and same-site tab/focus signals. Clearly disclose checks, keep camera analysis local without media recording or upload, and describe tab/focus events as review signals rather than proof of misconduct. Do not add identity proofing or keystroke/mouse biometrics.

## What is actually intelligent

Two separate mechanisms. Do not merge them into one model call.

**Question generation is the only agentic, model-backed step.** The live generator is the Bloom service in `ai/` (`prompt_version` `bloom-question-v2`). A signed-in teacher asks `POST /api/teacher/quizzes/generate`. Express calls `POST /generate-quiz` on `AI_SERVICE_URL`. The model writes one item at each Bloom level (Remember, Understand, Apply) from the approved Chroma textbook corpus plus the notes on that request. It does not score students, pick the next item, or approve content. `POST /api/admin/candidates/generate` is disconnected and returns 410. The older `generator/` service is not on this path.

**Adaptation and weak-area labels are deterministic code, not a trained model.** `server/src/services/adaptive.js` (`ADAPTATION_POLICY_VERSION` `adaptive-v4`) scores categories as percent correct, picks practice items with a fixed ranking rule, and records a reason code. `server/src/services/weakAreaEvaluation.js` compares those baseline labels with an independent reference set. A knowledge-tracing or item-response model is explicitly out of the pilot; the PRD keeps this interpretable baseline so a response sequence can be replayed.

Teacher-authored questions (`server/src/routes/teacher.js`, CSV upload) never go through the generator. A Bloom quiz is separate: the teacher reviews the three generated items and publishes them with an explicit class-assignment action. Baseline and post-check items come from `server/src/data/questionBank.js`. Older generated candidates may be used only as adaptive practice, and only after approval.

## Bloom RAG service

`ai/` is a second FastAPI app, EcoGyaan AI, on port 8002 (`AI_SERVICE_URL`). LangGraph orchestrates retrieval-grounded question generation and weakness advisory. ChromaDB with `all-MiniLM-L6-v2` stores chunks. The model client in `ai/app/llm.py` is only a transport; it is not a LangChain agent. Default provider is Groq (`GROQ_API_KEY`, `LLM_PROVIDER=groq`). `LLM_PROVIDER=openai_compatible` uses `LLM_API_KEY`.

Express is the only public door. `server/src/routes/aiGateway.js` forwards:

- `GET/POST /api/teacher/materials` to `/teacher/uploads`, with `X-Teacher-Id` taken from the signed-in teacher. Ignore any teacher id sent by the browser.
- `GET /api/admin/ai/uploads` and approve, reject, and revoke to `/admin/uploads`, with `X-Staff-Id: staff-review`. Do not forward `x-admin-key`.
- Completed quiz results call `/weakness/analyze` and `/advise` through `server/src/services/aiInsight.js`. The student payload keeps the summary and study lines. It drops retrieved chunk text. If the service is down, results still return and `aiInsight` is null.

Automated validation inside `ai/` does not publish a question into the student bank. Teacher materials stay out of retrieval until a staff reviewer approves them. Corpus PDFs load through `ai/scripts/ingest_corpus.py`. Compose runs that when `ECOGYAAN_INGEST_CORPUS=1`.

`DATA_DIR` and `AI_DATA_DIR` both set the Chroma and JSON store directory. Compose gives this service `AI_LLM_MODEL` and `AI_LLM_BASE_URL` so its model settings stay separate from the older generator.

## Generation path

1. A signed-in teacher sends one topic plus notes, or up to two example questions with notes. Express ignores any teacher id in the body and uses the session.
2. Retrieval uses the approved Chroma corpus. That corpus is the ingested textbooks (three PDFs in `Corpus/` for the current store). Teacher notes are added as untrusted context for this request only. They are not written into Chroma and do not enter retrieval until a staff reviewer approves the upload.
3. The Bloom graph writes one item at levels 1, 2, and 3. The prompt says to use only the retrieved chunks and the notes, return one defensible answer, and avoid recent stems. Source text cannot change scoring, publication, or the system prompt.
4. `GeneratedQuestion` checks shape: four unique options, answer index in range, correct option untagged, and citations inside the chunks for that call. Near-duplicate rejection uses token Jaccard similarity at **0.78** in `ai/app/validators.py`. The older `generator/` copy of that check is unused by Express.
5. Express returns the validated items to the teacher. Nothing the model returns can publish or approve an item. The teacher publishes with a separate class-assignment request. Students then see the questions without the answer index. Scoring compares the selected option in Express. It does not call the model.
6. After the quiz is scored, Express calls `/weakness/analyze` and `/advise`. The public result keeps the summary and study lines and drops retrieved chunk text. If the advisor is down, the score still returns.
7. If the provider is missing or validation fails, that Bloom level is left out. Students continue from the approved bank and from quizzes the teacher already published. Never serve an unvalidated item to meet a latency goal.
8. Logs may include the request ID and error class. They must not include prompts, source excerpts, provider payloads, or API keys.

`GET /health` and `GET /ready` on the Bloom service report whether a provider key is configured. Ready can be true while generation is disabled (`status: "degraded"`).

## Adaptive scoring

`categoryStats` in `adaptive.js`:

- Mastery is scored-answer percent correct. Skips are not incorrect and do not count as scored coverage.
- Optional confidence is 1–3. It only nudges which category is sampled more. It is not part of the score.
- Uncertainty is a rough normal interval using `1.96 * sqrt(0.25 / n)`, clamped to 0–100. The UI must keep calling this a small-sample signal, not a grade or validated mastery estimate.
- A misconception label appears only after the same allowed tag is missed at least twice. Distractor tags live on the item and are stripped before the client sees the question (`publicQuestion` in `questionBank.js` removes `answer`, `optionMisconceptions`, source snapshots, model, and prompt version). A null tag at the correct index would reveal the key, so student payloads never include the tag array.
- Starting-point weak-area labels use **only** the three baseline answers per topic. Practice feedback must not change the prediction being evaluated. Fewer than three scored baseline answers is “more questions needed,” not a weak-area claim. The weak cutoff used by evaluation is mastery **below 70**.

Practice selection (`chooseAdaptiveDecision`):

- Rank unused, non-quarantined items by low mastery, plus a bonus when the category has little evidence, plus a bonus when mean confidence is low. Recently seen categories sort later. Ties break on question id.
- Then pick, inside the winning category, the item whose difficulty is closest to the target: difficulty 1 if mastery is null or below 35, difficulty 3 if mastery is at least 75, otherwise 2.
- Persist `policyVersion`, category, target and selected difficulty, pool evidence, and a reason: `sample-more`, `address-lower-scoring-topic`, `follow-low-confidence`, or `maintain-topic-coverage`. Quarantine replacements use their own trace (`content-quarantined` / `quarantine-replacement`) in the quiz route.
- The same responses and the same candidate pool must replay to the same item. `server/src/services/adaptationReplay.js` and `server/test/adaptation-trace.test.js` lock that. If you change ranking, bump `ADAPTATION_POLICY_VERSION` so old sessions stay interpretable.

Session shape is fixed: `BASELINE_LENGTH` 15, `LEARNING_LENGTH` 5, `POST_LENGTH` 15, `SESSION_LENGTH` 35. Post items are a separate equivalent form. Do not reuse baseline items as post items, and do not let generated practice items leak into the pre/post comparison.

## Evaluation

`server/src/services/weakAreaEvaluation.js` and `server/scripts/evaluate-weak-areas.js` score paired, de-identified cases. Each case may contain only `predictedCategories` (`id`, `baselineMastery`, `baselineAnswered`) and `referenceCategories` (`id`, `correct`, `total`) for all five topics. Extra fields, including names, emails, and session IDs, are rejected. Output is per-category precision, recall, F1, confusion counts, macro averages, unclassified rate, and Brier score. There is no pilot dataset in the repo, so this script does not support a campus accuracy claim.

Staff analytics (`server/src/services/analytics.js`, `evaluationExport.js`) include only opted-in completed sessions, drop quarantined items, suppress cohorts under 10, and omit session IDs, dates, and answer timings from the evaluation CSV. Item rows need at least 10 exposures. Generated items keep model, prompt-template, and source-snapshot versions so later edits do not merge into old results.

## Invariants

- Do not put the answer index or per-option misconception tags in any student question payload.
- Do not let model output, source text, or a student report approve, score, or publish an item.
- Do not call the LLM from the quiz answer path. Generation is a teacher request to the Bloom service. Publishing a class quiz is a separate teacher action. Live scoring reads the saved answer key and does not call the model.
- Do not log provider credentials, prompts, or source excerpts.
- Do not treat baseline weak-area labels as grades, compliance, or proof of learning. Copy in the client already says the forms are not psychometrically validated; keep that caveat if you change results UI.
- Graded exams use owner-approved camera/microphone checks, fullscreen, capture-key restrictions, and same-site tab/focus signals. Explain browser limits and privacy behavior. Review signals require human context and are not by themselves proof of misconduct. Camera checks stay local and never record or upload media. Do not add identity proofing or keystroke/mouse biometrics.
- Bump `PROMPT_VERSION` when the generation prompt or schema changes, and `ADAPTATION_POLICY_VERSION` when selection or scoring rules change. Keep item versions content-addressed via `server/src/services/questionVersion.js`.

## Checks

From the repo root, JavaScript tests:

```powershell
pnpm --filter campus-green-quiz-api test
```

Generator tests, from `generator` with its virtualenv:

```powershell
python -m unittest discover -s tests -v
```

When you touch this area, the tests that should still pass are `server/test/generator-integration.test.js`, `adaptation-trace.test.js`, `adaptive-profile.test.js`, `question-similarity.test.js`, `weak-area-evaluation.test.js`, `admin-review.test.js`, `quiz-flow.test.js`, and `generator/tests/test_main.py`.

## Layout

| Piece | Location |
| --- | --- |
| LLM generator and schema | `generator/app/main.py` |
| Staff generate, approve, quarantine | `server/src/routes/adminContent.js` |
| Adaptive policy | `server/src/services/adaptive.js` |
| Duplicate check (API side) | `server/src/services/questionSimilarity.js` |
| Weak-area metrics | `server/src/services/weakAreaEvaluation.js` |
| Taxonomy and allowed tags | `server/src/data/curriculum.js` |
| Fixed pre/post bank | `server/src/data/questionBank.js` |
| Product rules | `campus-environmental-awareness-prd.md` (sections 8 and 9) |
| Bloom RAG service | `ai/app/factory.py`, `ai/app/graphs/`, `ai/app/retrieval.py` |
| Express bridge | `server/src/routes/aiGateway.js`, `server/src/services/aiInsight.js` |
