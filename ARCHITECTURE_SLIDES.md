# EcoGyaan architecture for PowerPoint

Four 16:9 slides: two for the application and two for agent and ML behavior. Put each diagram in the main area and its three numbered points in a footer or speaker notes.

## Slide 1 — System architecture

```mermaid
flowchart LR
  UI[React 18 + Vite 6<br/>student · teacher · staff] -->|HTTPS /api, cookie| API[Express 4 API<br/>auth · roles · quiz]
  API --> Core[Assessment services<br/>scoring · adaptive-v4 · review]
  Core --> DB[(MongoDB 8 / Mongoose 8<br/>users · sessions · content · audit)]
  API -->|staff generation| GEN[FastAPI generator<br/>candidate questions]
  API -->|teacher uploads, results| AI[FastAPI Bloom RAG<br/>materials · advice]
  AI --> STORE[(ChromaDB + JSON<br/>chunks · cache · uploads)]
  GEN --> LLM[OpenAI-compatible API]
  AI --> LLM2[Groq / compatible API]
```

1. **Public boundary:** The browser calls only Express. Express checks roles and owns scoring, item selection, and publication decisions.
2. **Persistence:** MongoDB stores application records. ChromaDB and JSON files store AI retrieval chunks, uploads, and cache data.
3. **Deployment:** Compose runs web 5173, API 4000, generator 8001, AI 8002, and MongoDB. Vercel hosts the web build and Express function; MongoDB and Python services are external there.

## Slide 2 — Assessment request and data flow

```mermaid
flowchart LR
  Start[Student starts] --> Base[15 baseline items<br/>3 per topic]
  Base --> Score[Express scores answers<br/>skips excluded]
  Score --> Pick[adaptive-v4 ranks<br/>topic + difficulty]
  Pool[(Approved practice pool<br/>fixed · teacher · generated)] --> Pick
  Pick --> Practice[5 practice items<br/>feedback]
  Practice --> Post[15 separate post items<br/>3 per topic]
  Post --> Result[Results + optional advice]
  Score --> Labels[Baseline-only<br/>weak-area labels] --> Result
  Pick --> DB[(Session snapshots<br/>+ decision trace)]
  Post --> DB
```

1. **Selection:** Low mastery, limited evidence, and low confidence affect topic ranking. The policy version, reason, and target difficulty are saved for replay.
2. **Separation:** Baseline labels use baseline answers only. Practice feedback cannot change the prediction; generated items stay out of baseline/post-check comparison.
3. **Student payload:** Express strips answer keys, option misconception tags, source snapshots, model metadata, and prompt versions from served questions.

## Slide 3 — Agent and RAG content architecture

```mermaid
flowchart LR
  Staff[Staff topic request] --> Source[Approved current<br/>source excerpts]
  Source --> Gen[FastAPI generator<br/>strict JSON prompt]
  Gen --> Model[LLM]
  Model --> Guard[Schema · citations · tags<br/>duplicate checks]
  Guard --> Pending[Pending candidate<br/>versioned snapshot]
  Pending --> Review[Staff attestations<br/>+ approval] --> Pool[Practice pool]
  Teacher[Teacher text / URL / PDF] --> Upload[Staff upload review]
  Upload -->|approved| Index[Chunk + embed<br/>Chroma / MiniLM]
  Corpus[Corpus PDFs] --> Index
  Index --> Retrieve[Dense + BM25 retrieval]
  Retrieve --> Graph[LangGraph<br/>generation / advice]
  Graph --> Model2[LLM]
  Model2 --> Validate[Grounding validation<br/>retry / fallback]
```

1. **Generator path:** One staff request produces one candidate using up to five approved excerpts. Express revalidates it; model output cannot approve itself.
2. **RAG path:** The separate AI service retrieves only approved material. LangGraph coordinates grounded generation and advisory workflows.
3. **Trust gates:** Source text is untrusted data. Candidate publication requires human review; expired or revoked sources make dependent candidates stale.

## Slide 4 — ML versus deterministic decisions

```mermaid
flowchart LR
  Answers[Student answers] --> Rules[Deterministic code<br/>score + weak labels]
  Rules --> Decision[Adaptive decision<br/>topic · level · reason] --> Next[Next approved item]
  Answers --> Analysis[AI service<br/>weakness analysis]
  Analysis --> Evidence[Approved chunks<br/>hybrid retrieval]
  Evidence --> Advice[LangGraph + LLM<br/>study advice]
  Advice --> Check[Validate or use<br/>template fallback]
  Check --> Public[Summary + study lines]
  Rules --> Public
```

1. **ML-backed:** LLMs write candidate wording and grounded advice. `all-MiniLM-L6-v2` provides retrieval embeddings; no trained learner-scoring model is used.
2. **Rule-based:** Percent correct, repeated misconceptions, category ranking, difficulty targets, and weak-area evaluation are deterministic. Uncertainty is a small-sample signal.
3. **Resilience:** Results and approved-bank practice continue if AI fails. Advice becomes `null` if the service is unavailable; unvalidated items are never served.

See [ARCHITECTURE.md](ARCHITECTURE.md) and [AGENTS.md](AGENTS.md) for source-level details.
