import { Router } from "express";
import { requireRole } from "../middleware/auth.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { aiRequest } from "../services/aiClient.js";
import { recordAdminAction } from "../services/adminAudit.js";
import { publicInsight } from "../services/aiInsight.js";

const topics = new Set(["waste", "water", "energy", "ewaste", "plastics"]);

function safeName(value, fallback) {
  const name = typeof value === "string" ? value.split(/[/\\]/).pop().trim() : "";
  return name ? name.slice(0, 240) : fallback;
}

export function normalizeTeacherUpload(body) {
  const topic = body?.topic || null;
  if (topic && !topics.has(topic)) return null;
  const withTopic = topic ? { topic } : {};
  if (body?.kind === "text") {
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (text.length < 40 || text.length > 200000) return null;
    return { kind: "text", filename: safeName(body.filename, "notes.txt"), text, ...withTopic };
  }
  if (body?.kind === "url") {
    if (typeof body.url !== "string" || !body.url.startsWith("https://") || body.url.length > 2048) return null;
    return { kind: "url", url: body.url, filename: safeName(body.filename, "link.txt"), ...withTopic };
  }
  if (body?.kind === "pdf") {
    if (typeof body.content_base64 !== "string" || !body.content_base64.trim() || body.content_base64.length > 14 * 1024 * 1024) return null;
    return { kind: "pdf", filename: safeName(body.filename, "upload.pdf"), mime_type: "application/pdf", content_base64: body.content_base64.trim(), ...withTopic };
  }
  return null;
}

function sendAiError(res, error) {
  const status = Number.isInteger(error.status) ? error.status : 502;
  res.status(status).json({ error: error.message || "The EcoGyaan AI service is unavailable." });
}

export const teacherAiRouter = Router();
teacherAiRouter.use(requireRole("teacher"));

teacherAiRouter.get("/materials", asyncHandler(async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  try {
    const uploads = await aiRequest(`/teacher/uploads${status ? `?status=${encodeURIComponent(status)}` : ""}`, {
      headers: { "X-Teacher-Id": req.user.userId },
    });
    res.json({ uploads: Array.isArray(uploads) ? uploads : [] });
  } catch (error) {
    sendAiError(res, error);
  }
}));

teacherAiRouter.post("/materials", asyncHandler(async (req, res) => {
  const upload = normalizeTeacherUpload(req.body);
  if (!upload) return res.status(400).json({ error: "Provide a text note, an HTTPS link, or a PDF, with an optional topic." });
  try {
    const record = await aiRequest("/teacher/uploads", {
      method: "POST",
      body: upload,
      headers: { "X-Teacher-Id": req.user.userId, "X-Teacher-Name": req.user.name },
      timeoutMs: 60000,
    });
    await recordAdminAction("teacher.material.upload", "ai-upload", record.upload_id);
    res.status(201).json({ upload: record });
  } catch (error) {
    sendAiError(res, error);
  }
}));

teacherAiRouter.post("/quizzes/extract-pdf", asyncHandler(async (req, res) => {
  const upload = normalizeTeacherUpload(req.body);
  if (upload?.kind !== "pdf") return res.status(400).json({ error: "Choose a PDF of 10 MB or smaller." });
  try {
    const extracted = await aiRequest("/teacher/extract-pdf", {
      method: "POST",
      body: upload,
      headers: { "X-Teacher-Id": req.user.userId },
      timeoutMs: 180000,
    });
    res.json({ text: extracted.text, pages: extracted.pages, truncated: Boolean(extracted.truncated) });
  } catch (error) {
    sendAiError(res, error);
  }
}));

teacherAiRouter.post("/materials/:uploadId/topic", asyncHandler(async (req, res) => {
  if (!topics.has(req.body?.topic)) return res.status(400).json({ error: "Choose one of the five campus topics." });
  try {
    const record = await aiRequest(`/teacher/uploads/${encodeURIComponent(req.params.uploadId)}/topic`, {
      method: "POST",
      body: { topic: req.body.topic },
      headers: { "X-Teacher-Id": req.user.userId },
    });
    res.json({ upload: record });
  } catch (error) {
    sendAiError(res, error);
  }
}));

const bloomLabels = ["", "Remember", "Understand", "Apply"];

function normalizeSeedQuestions(value) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 2) return null;
  const seeds = [];
  for (const item of value) {
    const prompt = typeof item?.prompt === "string" ? item.prompt.trim() : "";
    const notes = typeof item?.notes === "string" ? item.notes.trim() : "";
    if (!prompt && !notes) continue;
    if (prompt.length < 8 || prompt.length > 600 || notes.length > 2000) return null;
    seeds.push({ prompt, notes });
  }
  return seeds;
}

function publicBloomQuestion(item) {
  const question = item?.question;
  if (item?.status !== "validated" || !question) return null;
  const prompt = typeof question.stem === "string" ? question.stem.trim() : "";
  const options = Array.isArray(question.options) ? question.options.map((option) => (typeof option === "string" ? option.trim() : "")) : [];
  const explanation = typeof question.rationale === "string" ? question.rationale.trim().slice(0, 1200) : "";
  const bloomLevel = Number(question.bloom_level);
  if (![1, 2, 3].includes(bloomLevel) || prompt.length < 12 || prompt.length > 700 || options.length !== 4
    || options.some((option) => option.length < 1 || option.length > 260)
    || new Set(options.map((option) => option.toLowerCase())).size !== 4
    || !Number.isInteger(question.correct) || question.correct < 0 || question.correct > 3
    || explanation.length < 12 || !topics.has(question.topic)) return null;
  return {
    bloomLevel,
    bloomLabel: bloomLabels[bloomLevel],
    category: question.topic,
    difficulty: bloomLevel,
    prompt,
    options,
    answer: question.correct,
    explanation,
    supportingQuote: typeof question.supporting_quote === "string" ? question.supporting_quote.slice(0, 400) : "",
  };
}

teacherAiRouter.post("/quizzes/generate", asyncHandler(async (req, res) => {
  const topic = req.body?.topic;
  const notes = typeof req.body?.notes === "string" ? req.body.notes.trim() : "";
  const seedQuestions = normalizeSeedQuestions(req.body?.seedQuestions);
  const combined = [notes, ...(seedQuestions || []).flatMap((item) => [item.prompt, item.notes])].filter(Boolean).join("\n");
  if (!topics.has(topic) || !seedQuestions || combined.length < 40 || combined.length > 200000) {
    return res.status(400).json({ error: "Choose a topic and add notes, or up to two example questions with notes. Use between 40 and 200,000 characters." });
  }
  try {
    const generated = await aiRequest("/generate-quiz", {
      method: "POST",
      body: { topic, notes, seed_questions: seedQuestions, scope: "global", k: 2 },
      timeoutMs: 180000,
    });
    const questions = [];
    const rejected = [];
    for (const item of Array.isArray(generated?.questions) ? generated.questions : []) {
      const mapped = publicBloomQuestion(item);
      if (mapped) questions.push(mapped);
      else rejected.push({ level: item?.level ?? null, error: typeof item?.error === "string" ? item.error.slice(0, 240) : "This Bloom level was not validated." });
    }
    if (!questions.length) return res.status(502).json({ error: "The Bloom service could not validate a question from these notes and the approved textbook corpus." });
    res.status(201).json({ topic, corpus: "approved-textbooks", questions, rejected });
  } catch (error) {
    sendAiError(res, error);
  }
}));

teacherAiRouter.post("/quizzes/advise", asyncHandler(async (req, res) => {
  const topic = req.body?.topic;
  const items = req.body?.items;
  if (!topics.has(topic) || !Array.isArray(items) || items.length < 1 || items.length > 3) {
    return res.status(400).json({ error: "Provide the topic and one to three checked Bloom answers." });
  }
  const responses = items.map((item, index) => {
    const level = Number(item?.bloomLevel);
    if (![1, 2, 3].includes(level) || typeof item?.correct !== "boolean") return null;
    return { question_id: `preview-${index + 1}`, topic, level, correct: item.correct, skipped: false, misconception: null, confidence: null };
  });
  if (responses.some((item) => !item)) return res.status(400).json({ error: "Each checked answer needs a Bloom level from 1 to 3 and a correct flag." });
  try {
    const analysis = await aiRequest("/weakness/analyze", { method: "POST", body: { responses }, timeoutMs: 8000 });
    let advice = null;
    try {
      advice = await aiRequest("/advise", { method: "POST", body: { analysis, scope: "global", k: 3 }, timeoutMs: 20000 });
    } catch {
      advice = null;
    }
    res.json({ insight: publicInsight(analysis, advice) });
  } catch (error) {
    sendAiError(res, error);
  }
}));

teacherAiRouter.post("/materials/:uploadId/archive", asyncHandler(async (req, res) => {
  try {
    const record = await aiRequest(`/teacher/uploads/${encodeURIComponent(req.params.uploadId)}/archive`, {
      method: "POST",
      body: {},
      headers: { "X-Teacher-Id": req.user.userId },
    });
    await recordAdminAction("teacher.material.archive", "ai-upload", req.params.uploadId);
    res.json({ upload: record });
  } catch (error) {
    sendAiError(res, error);
  }
}));

export const adminAiRouter = Router();
adminAiRouter.use(requireAdmin);

adminAiRouter.get("/ai/uploads", asyncHandler(async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  try {
    const uploads = await aiRequest(`/admin/uploads${status ? `?status=${encodeURIComponent(status)}` : ""}`, {
      headers: { "X-Staff-Id": "staff-review" },
    });
    res.json({ uploads: Array.isArray(uploads) ? uploads : [] });
  } catch (error) {
    sendAiError(res, error);
  }
}));

for (const action of ["approve", "reject", "revoke"]) {
  adminAiRouter.post(`/ai/uploads/:uploadId/${action}`, asyncHandler(async (req, res) => {
    const note = typeof req.body?.note === "string" ? req.body.note.slice(0, 500) : undefined;
    try {
      const record = await aiRequest(`/admin/uploads/${encodeURIComponent(req.params.uploadId)}/${action}`, {
        method: "POST",
        body: note ? { note } : {},
        headers: { "X-Staff-Id": "staff-review" },
      });
      await recordAdminAction(`ai.upload.${action}`, "ai-upload", req.params.uploadId);
      res.json({ upload: record });
    } catch (error) {
      sendAiError(res, error);
    }
  }));
}
