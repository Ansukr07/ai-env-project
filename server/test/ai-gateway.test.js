import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import { adminAiRouter, normalizeTeacherUpload, teacherAiRouter } from "../src/routes/aiGateway.js";
import { publicInsight, responsesForAssignment, responsesForWeakness, snapshotsForAssignment } from "../src/services/aiInsight.js";

function fetchRouting(previous, onAi) {
  return async (url, options) => {
    if (String(url).includes(":8002")) return onAi(url, options);
    return previous(url, options);
  };
}

test("teacher material uploads keep the signed-in teacher and reject a spoofed id", async (t) => {
  const previous = globalThis.fetch;
  let forwarded;
  globalThis.fetch = fetchRouting(previous, async (url, options) => {
    forwarded = { url, options };
    return { ok: true, json: async () => ({ upload_id: "up-1", status: "pending_review" }) };
  });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = { userId: "teacher-7", name: "Ada Green", role: "teacher" }; next(); });
  app.use("/api/teacher", teacherAiRouter);
  const server = app.listen(0);
  t.after(() => { server.close(); globalThis.fetch = previous; });
  await new Promise((resolve) => server.once("listening", resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/teacher/materials`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Teacher-Id": "someone-else" },
    body: JSON.stringify({ kind: "text", text: "A".repeat(40), topic: "waste" }),
  });
  assert.equal(response.status, 201);
  assert.equal(forwarded.options.headers["X-Teacher-Id"], "teacher-7");
  assert.equal(forwarded.options.headers["X-Teacher-Name"], "Ada Green");
  assert.equal(JSON.parse(forwarded.options.body).topic, "waste");
  assert.equal(String(forwarded.url).endsWith("/teacher/uploads"), true);
});

test("staff review of AI uploads requires staff sign-in and does not forward credentials", async (t) => {
  const previousFetch = globalThis.fetch;
  let forwarded;
  globalThis.fetch = fetchRouting(previousFetch, async (_url, options) => {
    forwarded = options;
    return { ok: true, json: async () => [{ upload_id: "up-2", status: "pending_review" }] };
  });
  const app = express();
  app.use((req, _res, next) => { if (req.get("x-test-role") === "staff") req.user = { userId: "staff-review", role: "staff" }; next(); });
  app.use("/api/admin", adminAiRouter);
  const server = app.listen(0);
  t.after(() => {
    server.close();
    globalThis.fetch = previousFetch;
  });
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/admin/ai/uploads`;
  assert.equal((await fetch(url)).status, 401);
  const response = await fetch(url, { headers: { "x-test-role": "staff" } });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).uploads[0].upload_id, "up-2");
  assert.equal(forwarded.headers["X-Staff-Id"], "staff-review");
  assert.equal(forwarded.headers["x-admin-key"], undefined);
});

test("material payloads stay inside the teacher upload contract", () => {
  assert.equal(normalizeTeacherUpload({ kind: "url", url: "http://example.edu" }), null);
  assert.equal(normalizeTeacherUpload({ kind: "text", text: "short", topic: "waste" }), null);
  const pdf = normalizeTeacherUpload({ kind: "pdf", filename: "../notes.pdf", content_base64: "YQ==", topic: "water" });
  assert.equal(pdf.filename, "notes.pdf");
  assert.equal(pdf.topic, "water");
});

test("teacher Bloom PDF extraction forwards only the signed-in teacher and returns editable text", async (t) => {
  const previous = globalThis.fetch;
  let forwarded;
  globalThis.fetch = fetchRouting(previous, async (url, options) => {
    forwarded = { url: String(url), options };
    return { ok: true, json: async () => ({ text: "Waste sorting notes from a scanned PDF.", pages: 1, truncated: false }) };
  });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = { userId: "teacher-7", role: "teacher" }; next(); });
  app.use("/api/teacher", teacherAiRouter);
  const server = app.listen(0);
  t.after(() => { server.close(); globalThis.fetch = previous; });
  await new Promise((resolve) => server.once("listening", resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/teacher/quizzes/extract-pdf`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Teacher-Id": "spoofed" },
    body: JSON.stringify({ kind: "pdf", filename: "notes.pdf", content_base64: "YQ==" }),
  });
  assert.equal(response.status, 200);
  assert.equal(forwarded.url.endsWith("/teacher/extract-pdf"), true);
  assert.equal(forwarded.options.headers["X-Teacher-Id"], "teacher-7");
  assert.match((await response.json()).text, /Waste sorting/);
});

test("teacher Bloom quiz generation asks the AI service and keeps textbook chunks off the response", async (t) => {
  const previous = globalThis.fetch;
  let forwarded;
  globalThis.fetch = fetchRouting(previous, async (url, options) => {
    forwarded = { url: String(url), body: JSON.parse(options.body) };
    return { ok: true, json: async () => ({
      topic: "waste",
      questions: [
        { level: 1, status: "validated", question: { topic: "waste", bloom_level: 1, stem: "Which bin should clean cardboard go into on campus?", options: ["Paper recycling", "General waste", "Compost", "E-waste"], correct: 0, rationale: "Clean cardboard belongs in the paper recycling bin when the campus label says so.", supporting_quote: "Clean cardboard belongs in the paper recycling bin.", chunk_ids: ["corpus:1:4"] } },
        { level: 2, status: "rejected", error: "level mismatch" },
        { level: 3, status: "validated", question: { topic: "waste", bloom_level: 3, stem: "You notice sauce on a cardboard tray. What should you do next?", options: ["Scrape it first", "Hide it", "Leave it", "Rinse it into any drain"], correct: 0, rationale: "Food residue should be scraped off before cardboard goes into paper recycling.", supporting_quote: "secret corpus passage that must not be echoed as a chunk dump", chunk_ids: ["corpus:1:9"] } },
      ],
    }) };
  });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = { userId: "teacher-7", name: "Ada Green", role: "teacher" }; next(); });
  app.use("/api/teacher", teacherAiRouter);
  const server = app.listen(0);
  t.after(() => { server.close(); globalThis.fetch = previous; });
  await new Promise((resolve) => server.once("listening", resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/teacher/quizzes/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topic: "waste", notes: "Clean cardboard belongs in the paper recycling bin when it is free of food.", seedQuestions: [{ prompt: "Where does clean cardboard go?", notes: "Use the paper bin." }] }),
  });
  const body = await response.json();
  assert.equal(response.status, 201);
  assert.equal(forwarded.body.scope, "global");
  assert.equal(forwarded.body.owner_id, undefined);
  assert.equal(String(forwarded.url).endsWith("/generate-quiz"), true);
  assert.equal(body.questions.length, 2);
  assert.deepEqual(body.questions.map((item) => item.bloomLevel), [1, 3]);
  assert.equal(body.questions[0].answer, 0);
  assert.equal(JSON.stringify(body).includes("chunk_ids"), false);
  assert.equal(body.rejected.length, 1);
});

test("teacher quiz advice returns study lines and drops retrieved chunks", async (t) => {
  const previous = globalThis.fetch;
  globalThis.fetch = fetchRouting(previous, async (url) => {
    if (String(url).includes("/weakness/analyze")) {
      return { ok: true, json: async () => ({
        policy_version: "weakness-v1",
        overall: { answered: 2 },
        topics: [{ topic: "waste", label: "Waste & recycling" }],
        focus_order: ["waste"],
        weak_areas: [{ topic: "waste", label: "Waste & recycling", accuracy_percent: 0, stuck_level_label: "Apply" }],
        strengths: [],
      }) };
    }
    return { ok: true, json: async () => ({
      status: "validated",
      chunks: { waste: [{ text: "secret corpus passage" }] },
      advisory: {
        summary: "Focus on waste sorting before the next set of questions.",
        strengths: [],
        focus_order: ["Waste & recycling"],
        weak_areas: [{
          topic: "waste",
          bloom_level: 3,
          what_went_wrong: "Food-soiled cardboard was treated as ready for paper recycling.",
          misconception: null,
          what_to_study: [{ text: "Scrape food off cardboard before recycling it." }],
          next_step: "Practice one apply-level waste question about a messy tray.",
          source_links: ["https://campus.example.edu/bins"],
        }],
      },
    }) };
  });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = { userId: "teacher-7", role: "teacher" }; next(); });
  app.use("/api/teacher", teacherAiRouter);
  const server = app.listen(0);
  t.after(() => { server.close(); globalThis.fetch = previous; });
  await new Promise((resolve) => server.once("listening", resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/teacher/quizzes/advise`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topic: "waste", items: [{ bloomLevel: 1, correct: false }, { bloomLevel: 3, correct: false }] }),
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.match(body.insight.advisory.summary, /waste sorting/);
  assert.equal(body.insight.advisory.weakAreas[0].nextStep.includes("apply-level"), true);
  assert.equal(JSON.stringify(body).includes("secret corpus passage"), false);
});

test("assignment responses keep topic and Bloom level for the advisor", () => {
  const post = { questions: [{ questionId: "q1", category: "waste", difficulty: 2, answer: 0 }] };
  const record = { answers: [1] };
  assert.equal(responsesForAssignment(post, record)[0].correct, false);
  assert.equal(snapshotsForAssignment(post).q1.difficulty, 2);
});

test("student insight keeps study text and drops raw retrieval chunks", () => {
  const mapped = responsesForWeakness([
    { questionId: "q1", category: "waste", correct: false, skipped: false, difficulty: 9, misconception: "all-paper-items-are-recyclable", confidence: 3 },
  ], { q1: { difficulty: 2 } });
  assert.equal(mapped[0].level, 2);
  assert.equal(mapped[0].misconception, "all-paper-items-are-recyclable");
  const insight = publicInsight({
    policy_version: "weakness-v1",
    overall: { answered: 1 },
    topics: [{ topic: "waste", label: "Waste & recycling" }],
    focus_order: ["waste"],
    weak_areas: [{ topic: "waste", label: "Waste & recycling", accuracy_percent: 0, stuck_level_label: "Remember" }],
    strengths: [],
  }, {
    status: "validated",
    chunks: { waste: [{ text: "secret corpus passage" }] },
    advisory: {
      summary: "Review how clean cardboard is sorted before the next practice set.",
      strengths: [],
      focus_order: ["Waste & recycling"],
      weak_areas: [{
        topic: "waste",
        bloom_level: 1,
        what_went_wrong: "Food-soiled paper was treated as recyclable.",
        misconception: "all-paper-items-are-recyclable",
        what_to_study: [{ text: "Scrape food off cardboard before recycling it." }],
        next_step: "Try one remember-level waste question next.",
        source_links: ["https://campus.example.edu/bins", "http://insecure.example/bins"],
      }],
    },
  });
  assert.equal(insight.focusOrder[0], "Waste & recycling");
  assert.equal(insight.advisory.weakAreas[0].whatToStudy[0], "Scrape food off cardboard before recycling it.");
  assert.deepEqual(insight.advisory.weakAreas[0].sourceLinks, ["https://campus.example.edu/bins"]);
  assert.equal(JSON.stringify(insight).includes("secret corpus passage"), false);
});
