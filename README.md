# EcoGyaan

Student-facing adaptive environmental awareness quiz. The current demo covers waste and recycling, water care, energy use, e-waste, and single-use plastics.

The public landing page is at `/`. Its **Start now** action opens the student dashboard at `/dashboard`. Assignments, announcements, topics, and resources have separate pages at `/dashboard/assignments`, `/dashboard/announcements`, `/dashboard/topics`, and `/dashboard/resources`. Older check-in links open Assignments. Until teachers publish assignments, three clearly labeled example activities illustrate the assignment view. Students can mark an assignment done; that state is saved to their account and is not a submission to a teacher.

Students and teachers can create separate accounts with email and password. Student accounts open `/dashboard`; teacher accounts open `/teacher`. The API stores password hashes and HTTP-only login sessions, enforces role checks, and ties saved student assignments and completion marks to the student account. Teacher publishing no longer uses the shared staff key. Teacher accounts can publish assignments, announcements, HTTPS resources, and practice questions. Teachers can enter questions one at a time or upload a CSV of up to 50 questions. CSV columns are `teacher,topic,difficulty,question,option_a,option_b,option_c,option_d,option_e,correct_answer,explanation`; `correct_answer` is A–E. The signed-in teacher name is used on published content. Published questions can appear during the five adaptive practice questions in a student's sustainability assignment. Archiving removes a question from new practice selections while saved sessions retain their existing question snapshots. Teacher role is currently self-selected at sign-up; a deployment that requires verified teachers should add an invitation or institution approval step.

The 35-question student flow uses fifteen balanced baseline questions (three per topic), five adaptive practice questions with feedback, and fifteen new post-check questions (three per topic at the same three difficulty levels). Results base starting-point weak-area labels only on the fifteen pre-practice answers, so feedback cannot change the prediction being evaluated. The demo forms are not psychometrically validated; their score change is a prototype signal, not evidence of measured learning.

## Stack

- React + Vite client
- Express + MongoDB/Mongoose API
- FastAPI question-generation service
- Bloom RAG service in `ai/` (Chroma retrieval, LangGraph generation and advisory). Express exposes it at `/api/teacher/materials` and `/api/admin/ai/uploads`, and attaches a weakness advisory to completed quiz results when the service is up.

## Vercel deployment

The root [Vercel configuration](vercel.json) builds the Vite client and routes `/api/*` to the Node.js Express app as a Vercel Function. Set `MONGODB_URI` in Vercel project environment variables before deploying. Set `ADMIN_API_KEY` only if using the separate staff review workspace. MongoDB is required there because serverless function memory is not durable. The optional Python question generator is not hosted by this deployment; configure `GENERATOR_URL` to a separately hosted service if staff need generated candidates. Teacher-authored questions, posts, accounts, and sessions use the Node API and MongoDB directly.

## Run locally

### Run the full stack with Docker Compose

Install Docker Desktop, then optionally create a root `.env` file to configure staff access and the question-generation provider:

```powershell
Copy-Item .env.compose.example .env
```

Set `ADMIN_API_KEY` to a long random value before using staff endpoints. Set `LLM_API_KEY` and, if needed, `LLM_BASE_URL` and `LLM_MODEL` to enable generation. Set `SESSION_RETENTION_DAYS` only after the campus has approved a retention period; it accepts 1–3650 days. Then start the complete stack:

```powershell
docker compose up --build
```

Open <http://localhost:5173>. Vite forwards `/api` calls to Express; Express uses MongoDB for persistence and calls the FastAPI generator and the Bloom RAG service over the private Compose network. Generation stays unavailable until a provider key is configured. Set `GROQ_API_KEY` for the RAG service, or `LLM_PROVIDER=openai_compatible` with `LLM_API_KEY`. The RAG container reads `Corpus/` into Chroma on startup unless `ECOGYAAN_INGEST_CORPUS=0`. Stop the stack with `Ctrl+C`; run `docker compose down` to stop it later. MongoDB data remains in the named `mongo-data` volume. Use `docker compose down -v` only when you intend to erase that data.

### Run without Docker

On Windows, install JavaScript and Python dependencies with one command:

```powershell
.\scripts\setup.ps1
```

Then run all automated checks with:

```powershell
.\scripts\test-all.ps1
```

To install JavaScript dependencies manually on any platform:

```powershell
pnpm install
```

Run the backend checks with:

```powershell
pnpm --filter campus-green-quiz-api test
```

Run the FastAPI generator checks from `generator` with:

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

Start the client:

```powershell
pnpm dev
```

In a second terminal, start the Express API:

```powershell
pnpm --filter campus-green-quiz-api dev
```

In a third terminal, set up and start FastAPI:

```powershell
cd generator
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m uvicorn app.main:app --reload --port 8001 --env-file .env
```

MongoDB is optional for local exploration. Without `MONGODB_URI`, sessions and staff content stay in memory and reset when the API restarts. Copy `server/.env.example` to `server/.env` and set `MONGODB_URI`, optionally `MONGODB_DB_NAME`, and a long random `ADMIN_API_KEY` if using the separate staff review workspace. When MongoDB is configured, API requests wait for a working connection and return 503 if it is unavailable. Copy `generator/.env.example` to `generator/.env` to configure an OpenAI-compatible provider if using question generation. Restart the API after changing its environment. Staff calls use the `x-admin-key` header.

For a local demo, set `DEMO_STUDENT_EMAIL`, `DEMO_STUDENT_PASSWORD`, `DEMO_TEACHER_EMAIL`, and `DEMO_TEACHER_PASSWORD` in the ignored `server/.env`. The API creates missing demo accounts in MongoDB when configured, or in memory when MongoDB is absent. It leaves existing MongoDB accounts unchanged. Demo account seeding is disabled on Vercel and in production mode.

## Staff content workflow

1. Add a source draft with `title`, `url`, `owner`, `category` (`waste`, `water`, `energy`, `ewaste`, `plastics`, or `all`), `excerpt` (40–5000 characters), `effectiveDate`, and `reviewDate` as ISO dates.
2. A staff reviewer checks the URL and excerpt, then approves the source. The API rejects sources outside their effective and review dates.
3. Generate a candidate with `{ "category": "waste", "concept": "contamination", "difficulty": 1 }`. The API selects approved, in-date excerpts itself and saves the result as `pending_review`.
4. A reviewer checks the question, answer, explanation, and source references, then approves or rejects its `candidateId`.
5. Only approved questions with unchanged, live approved sources can be used for adaptive practice. Baseline and post-check items remain separate.

Candidate approval requires three recorded attestations: the claims are supported by the cited source excerpts, exactly one answer is defensible, and the wording/distractors are clear and appropriate. New generation requests include recent prompts for the same topic and concept; the generator rejects close repeats. When a source expires, is revoked, or changes version, dependent pending and approved candidates are moved to the stale queue and are no longer served.

Generation requests carry an `X-Request-ID` from Express through FastAPI. The ID is returned in response headers and generation responses, so staff can match a failure to server logs. Provider failures are logged with the request ID and error class only; prompts, source excerpts, and provider credentials are not logged.

Staff endpoints all require `x-admin-key: <ADMIN_API_KEY>`:

- `GET /api/admin/classroom` (published and archived assignments and announcements)
- `POST /api/admin/classroom` (publish an assignment or announcement)
- `POST /api/admin/classroom/:postId/archive` (remove a post from the student feed)

- `GET /api/admin/audit` (latest staff content and moderation actions; no student responses)
- `GET /api/admin/analytics/adaptation-replay` (policy replay aggregate; suppressed below the opted-in cohort minimum)
- `GET /api/admin/analytics/overview` (completed cohort metrics only; suppressed below 10 participants)
- `GET /api/admin/analytics/evaluation.csv` (item and adaptation aggregates; same cohort eligibility and suppression)
- `GET /api/admin/sources`
- `POST /api/admin/sources`
- `POST /api/admin/sources/:sourceId/approve`
- `POST /api/admin/sources/:sourceId/revoke`
- `POST /api/admin/candidates/generate`
- `GET /api/admin/candidates?status=pending_review`
- `POST /api/admin/candidates/:candidateId/approve`
- `POST /api/admin/candidates/:candidateId/reject`
- `GET /api/admin/reports?status=new|reviewed|quarantined`
- `POST /api/admin/reports/:questionId/review`
- `POST /api/admin/reports/:questionId/quarantine`
- `POST /api/admin/reports/:questionId/restore`

Open **Staff review** from the student landing page to manage source drafts and review candidates. Enter `ADMIN_API_KEY` when prompted; the browser keeps it in memory and clears it when you sign out. The generation endpoint also requires an LLM provider key and a current approved source for the selected topic.

The staff workspace also publishes assignments and announcements for students. Public `GET /api/classroom` returns published posts without exposing the staff key. With MongoDB, posts persist across API restarts; memory-only local posts reset when the API restarts. Student assignment completion uses `GET /api/student/completions` and `PUT /api/student/completions/:postId` and persists in MongoDB when configured.

Repeated invalid staff-key attempts are limited to 20 per client IP per 15 minutes. Successful source, candidate, and question moderation changes are recorded in a staff audit log. MongoDB-backed audit records expire after one year; memory-only demo records are capped at the latest 1,000 events and reset when the API restarts. Staff access still uses a shared key; use an institutional identity provider and per-role accounts before a live campus pilot.

## Current boundaries

- The built-in questions are demonstration content, not campus-approved guidance. Review and replace them before an institutional pilot.
- Baseline and post-check items are concept-aligned examples, not validated equivalent forms.
- Student and teacher accounts are configured, but teacher status is self-selected at signup and a formal evaluation study is not configured. Automatic session retention is configurable through `SESSION_RETENTION_DAYS` and remains disabled when unset; choose a value only after institution policy approves it. When enabled, expired sessions and student reports are excluded from reads and analytics and deleted from MongoDB by TTL and scheduled cleanup. Students can delete saved assignments themselves. Students can opt in to grouped campus analytics when starting an assignment; the staff overview includes only opted-in complete sessions and suppresses scores until the cohort reaches 10. Institution policy should confirm this threshold before a pilot.
- The app collects account names and email addresses. Complete campus consent, retention, security, and privacy decisions before connecting real student data.
- The evaluation CSV includes opted-in complete cohorts with baseline and post-check coverage in every topic. It aggregates item outcomes by topic and phase and counts adaptation decisions. It excludes session IDs, dates, and answer timings, suppresses cohorts below 10 eligible assessments, and omits individual item rows with fewer than 10 exposures. Treat exports as restricted research data under campus policy.

## API surface

- `GET /api/quiz/:sessionId/resume`
- `DELETE /api/quiz/:sessionId` (deletes session answers and question reports)
- `POST /api/auth/signup`, `POST /api/auth/signin`, `POST /api/auth/signout`, `GET /api/auth/me`
- `GET /api/teacher/workspace`, `POST /api/teacher/posts`, `POST /api/teacher/questions`, and teacher archive routes
- `GET /api/classroom`, `GET /api/student/completions`, `PUT /api/student/completions/:postId`

- `GET /api/health`
- `GET /api/ready` (MongoDB readiness and optional generator/provider capability status)
- `GET /api/quiz/meta`
- `POST /api/quiz/start`
- `POST /api/quiz/:sessionId/answer`
- `POST /api/quiz/:sessionId/report`
- FastAPI: `GET /health`, `POST /generate`
- FastAPI readiness: `GET /ready` (reports when the service is running without a configured generation provider)

Student results link relevant topics to the currently approved campus sources that were in date when results were prepared. If no reviewed source is available, the result asks the student to use the campus sustainability office's current guidance instead of inventing a resource.

The API lists saved assignments for the signed-in student, including completed results. Browser local storage keeps the latest session ID as an optional shortcut. Students can delete each saved session from the quiz, feedback, results, or dashboard. The API restores the next unanswered question and, when a practice answer was just submitted, restores its explanation before the student continues. With MongoDB configured, session state survives API restarts; memory-only demo sessions do not.

Answer submissions are retry-safe: repeating the same saved choice returns the current session state (or final results), while submitting a different choice for an already answered question returns a conflict.

Students may skip an item without it counting as incorrect. Optional confidence has three levels and informs which categories receive more adaptive sampling; the profile and aggregate scores use scored answers only. Campus aggregate reporting includes the overall skipped-response share, and skipped items do not satisfy the minimum scored coverage for a pre/post comparison.

Adaptive practice decisions are stored with the session as a versioned trace: selected category, target and selected difficulty, candidate-pool size, observed category answers and score, and a reason code. The question screen gives students a short explanation when an adaptive practice item is selected. Individual category scores include before/after samples and rough uncertainty ranges; these are exploratory signals from a short quiz, not validated mastery estimates. Misconception patterns appear only after the same tagged idea is missed at least twice.

The quiz taxonomy is served by `GET /api/quiz/meta` and defines three concepts, objectives, and allowed misconception labels for each sustainability category. Question bank items and generated candidates map each wrong answer option to an allowed misconception tag only when that specific distractor expresses the idea; otherwise the tag is null. This mapping is never sent with student question payloads because its null at the answer index would reveal the correct answer. Profiles show repeated tags with their human-readable label and concept. Skipped answers and distractors without a specific mapping do not create misconception diagnoses.

Each served question receives a stable content fingerprint, and each response records that item version plus the assessment policy version. Generated candidates also retain their model, prompt-template, and source snapshot versions. The evaluation CSV groups item outcomes by item version and includes the policy version, so later item edits do not silently merge results.

### Weak-area accuracy evaluation

The independent weak-area evaluator compares each result's `categories` (using `id`, `baselineMastery`, and `baselineAnswered`) with a separate, independently reviewed reference assessment. Supply de-identified paired cases in JSON; do not include names, emails, student numbers, or session IDs. Each reference topic needs at least three scored items.

```json
{
  "cases": [
    {
      "predictedCategories": [
        { "id": "waste", "baselineMastery": 67, "baselineAnswered": 3 },
        { "id": "water", "baselineMastery": 100, "baselineAnswered": 3 },
        { "id": "energy", "baselineMastery": 67, "baselineAnswered": 3 },
        { "id": "ewaste", "baselineMastery": 100, "baselineAnswered": 3 },
        { "id": "plastics", "baselineMastery": 67, "baselineAnswered": 3 }
      ],
      "referenceCategories": [
        { "id": "waste", "correct": 2, "total": 3 },
        { "id": "water", "correct": 3, "total": 3 },
        { "id": "energy", "correct": 2, "total": 3 },
        { "id": "ewaste", "correct": 3, "total": 3 },
        { "id": "plastics", "correct": 2, "total": 3 }
      ]
    }
  ]
}
```

Include all five categories for each case. The evaluator rejects extra fields, including participant and session identifiers. Run `node scripts/evaluate-weak-areas.js paired-assessments.json` from `server`. The output reports per-category precision/recall/F1 and confusion counts, macro averages, the unclassified rate, and Brier calibration score. A predicted area with fewer than three scored baseline answers is unclassified; reference categories must have at least three scored items. No independent pilot dataset is included, so the evaluator produces no campus accuracy claim until reviewed cases are supplied.
# ai-env-project
