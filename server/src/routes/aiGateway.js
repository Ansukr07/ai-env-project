import { Router } from "express";
import { requireRole } from "../middleware/auth.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { aiRequest } from "../services/aiClient.js";
import { recordAdminAction } from "../services/adminAudit.js";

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
