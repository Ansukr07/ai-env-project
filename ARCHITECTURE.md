# Technical architecture

For compact presentation diagrams, see [PPT-ready architecture views](ARCHITECTURE_SLIDES.md).

EcoGyaan is a React client backed by one public Express API and two private Python services. The core learning assessment is a 35-item session: 15 baseline questions, 5 adaptive practice questions, and 15 post-check questions.

```mermaid
flowchart LR
  Browser[React client] -->|/api| API[Express API]
  API --> DB[(MongoDB)]
  API -->|staff candidate generation| Generator[FastAPI generator]
  API -->|teacher materials and result advice| AI[FastAPI Bloom RAG service]
  Generator --> Provider[OpenAI-compatible model API]
  AI --> Chroma[(ChromaDB and JSON stores)]
  AI --> Provider2[Groq or OpenAI-compatible model API]
```

## Component responsibilities

| Component | Implementation | Responsibility |
| --- | --- | --- |
| Web client | React 18, Vite 6 | Student, teacher, and staff views; calls only the Express `/api` routes. |
| Public API | Node.js, Express 4 | Authentication, role checks, sessions, questions, scoring, adaptive selection, content review, and AI service gateways. |
| Persistent store | MongoDB 8 through Mongoose 8 | Accounts, session state, teacher content, candidates, moderation, and audit records. Local development can use ephemeral memory storage when `MONGODB_URI` is absent. |
| Candidate generator | Python, FastAPI | Generates one staff-requested multiple-choice candidate from approved source excerpts. Validates the model response and returns it for review. |
| Bloom RAG service | Python, FastAPI, LangGraph, ChromaDB | Ingests approved corpus and teacher materials, retrieves relevant chunks, generates grounded content, and supplies weakness advice. Chroma uses `all-MiniLM-L6-v2` embeddings and hybrid retrieval. |

## Main data flows

1. **Learning session:** Express serves fixed baseline and post-check forms from `server/src/data/questionBank.js`. It scores answers and selects five practice items with the deterministic policy in `server/src/services/adaptive.js`. Practice can draw from approved generated or teacher-authored questions. Answer keys and per-option misconception tags are removed from student question payloads.
2. **Staff generation:** A staff request reaches `POST /api/admin/candidates/generate`. Express chooses approved, current source excerpts and calls the generator. The generator validates the model's JSON; Express checks again and saves a `pending_review` candidate. Staff approval requires recorded content attestations before the item can enter practice.
3. **Teacher materials:** A signed-in teacher uploads material through Express at `/api/teacher/materials`. Express supplies the teacher identity to the AI service. Material enters retrieval only after staff approval through `/api/admin/ai/uploads`.
4. **Results advice:** After a quiz completes, Express sends response summaries to the AI service's `/weakness/analyze` and `/advise` endpoints. The public result retains summary and study guidance, excluding retrieved chunk text. If the AI service is unavailable, the quiz result still returns with `aiInsight: null`.

The fixed baseline weak-area labels and adaptive item choices are deterministic and replayable. The language models generate candidate content and advice; they do not score a student's answers or approve publication. Generated practice items stay out of the baseline/post-check comparison.

## Trust and deployment boundaries

- Express is the browser-facing gateway. It derives teacher identity from the signed-in session and handles staff authorization; the Python services are private dependencies in the Compose deployment.
- Uploaded source text and model responses are untrusted. Source approval, candidate validation, duplicate checks, and human review gate publication. The generator's provider key and source excerpts must not appear in logs or student payloads.
- Docker Compose runs `web` (port 5173), `api` (4000), `generator` (8001), `ai` (8002), and MongoDB. MongoDB and AI data use named volumes; `Corpus/` is mounted read-only for ingestion.
- The Vercel configuration builds the Vite client and routes `/api/*` to Express as a function. MongoDB is required there. The Python services must be hosted separately and configured with `GENERATOR_URL` and `AI_SERVICE_URL` when those features are needed.

See [AGENTS.md](AGENTS.md) for the assessment policy and content invariants, and [README.md](README.md) for setup and deployment commands.
