import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import { adminAiRouter, normalizeTeacherUpload, teacherAiRouter } from "../src/routes/aiGateway.js";
import { resetAdminFailures } from "../src/middleware/requireAdmin.js";
import { publicInsight, responsesForWeakness } from "../src/services/aiInsight.js";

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

test("staff review of AI uploads requires the staff key and does not forward it", async (t) => {
  const previousKey = process.env.ADMIN_API_KEY;
  const previousFetch = globalThis.fetch;
  process.env.ADMIN_API_KEY = "staff-secret";
  resetAdminFailures();
  let forwarded;
  globalThis.fetch = fetchRouting(previousFetch, async (_url, options) => {
    forwarded = options;
    return { ok: true, json: async () => [{ upload_id: "up-2", status: "pending_review" }] };
  });
  const app = express();
  app.use("/api/admin", adminAiRouter);
  const server = app.listen(0);
  t.after(() => {
    server.close();
    resetAdminFailures();
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.ADMIN_API_KEY; else process.env.ADMIN_API_KEY = previousKey;
  });
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/admin/ai/uploads`;
  assert.equal((await fetch(url)).status, 401);
  const response = await fetch(url, { headers: { "x-admin-key": "staff-secret" } });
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
