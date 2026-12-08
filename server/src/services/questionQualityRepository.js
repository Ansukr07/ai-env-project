import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { QuestionModeration } from "../models/QuestionModeration.js";
import { QuestionReport } from "../models/QuestionReport.js";
import { QuizSession } from "../models/QuizSession.js";
import { configuredRetentionDays, retentionCutoff } from "./sessionRetention.js";

const memoryReports = new Map();
const memoryModeration = new Map();
const reportKey = (sessionId, questionId) => `${sessionId}\u001f${questionId}`;

export async function recordQuestionReport(input) {
  const key = reportKey(input.sessionId, input.questionId);
  const existing = memoryReports.get(key);
  if (existing) {
    if (mongoose.connection.readyState === 1) {
      const persisted = await QuestionReport.findOneAndUpdate({ sessionId: input.sessionId, questionId: input.questionId }, { $setOnInsert: existing }, { upsert: true, new: true, setDefaultsOnInsert: true }).lean();
      memoryReports.set(key, persisted);
      return persisted;
    }
    return existing;
  }
  const report = { ...input, reportId: randomUUID(), status: "new", createdAt: new Date() };
  memoryReports.set(key, report);
  if (mongoose.connection.readyState === 1) {
    const persisted = await QuestionReport.findOneAndUpdate(
      { sessionId: input.sessionId, questionId: input.questionId },
      { $setOnInsert: report },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    ).lean();
    memoryReports.set(key, persisted);
    return persisted;
  }
  return report;
}

export async function listQuestionReports(status) {
  let persisted = [];
  if (mongoose.connection.readyState === 1) {
    const retentionDays = configuredRetentionDays();
    if (retentionDays == null) {
      persisted = await QuestionReport.find(status ? { status } : {}).sort({ createdAt: -1 }).lean();
    } else {
      const now = new Date();
      const cutoff = retentionCutoff(now, retentionDays);
      const sessionExpiryMatch = { $or: [
        { "session.expiresAt": { $gt: now } },
        { "session.expiresAt": { $exists: false }, "session.createdAt": { $gt: cutoff } },
      ] };
      const reportMatch = status ? { status } : {};
      persisted = await QuestionReport.aggregate([
        { $match: reportMatch },
        { $lookup: { from: QuizSession.collection.name, localField: "sessionId", foreignField: "sessionId", as: "session" } },
        { $match: { "session.0": { $exists: true }, ...sessionExpiryMatch } },
        { $unset: "session" },
        { $sort: { createdAt: -1 } },
      ]);
    }
  }
  const byKey = new Map(persisted.map((report) => [reportKey(report.sessionId, report.questionId), report]));
  const retentionDays = configuredRetentionDays();
  for (const [key, report] of memoryReports) {
    const expiry = report.expiresAt ?? (retentionDays == null ? null : new Date(new Date(report.createdAt).getTime() + retentionDays * 24 * 60 * 60 * 1000));
    if (expiry && new Date(expiry) <= new Date()) { byKey.delete(key); memoryReports.delete(key); continue; }
    if (!status || report.status === status) byKey.set(key, report);
    else byKey.delete(key);
  }
  return [...byKey.values()].filter((report) => !status || report.status === status).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

export async function setQuestionReportsStatus(questionId, status) {
  if (mongoose.connection.readyState === 1) await QuestionReport.updateMany({ questionId }, { $set: { status } });
  for (const [key, report] of memoryReports) {
    if (report.questionId === questionId) memoryReports.set(key, { ...report, status, updatedAt: new Date() });
  }
}

export async function setQuestionModeration(questionId, status, reason, note = "") {
  const moderation = { questionId, status, reason, note, updatedAt: new Date() };
  if (mongoose.connection.readyState === 1) {
    return QuestionModeration.findOneAndUpdate({ questionId }, { $set: moderation }, { upsert: true, new: true, setDefaultsOnInsert: true }).lean();
  }
  memoryModeration.set(questionId, moderation);
  return moderation;
}

export async function listQuestionModeration() {
  const persisted = mongoose.connection.readyState === 1 ? await QuestionModeration.find().lean() : [];
  const byId = new Map(persisted.map((item) => [item.questionId, item]));
  for (const [questionId, item] of memoryModeration) byId.set(questionId, item);
  return [...byId.values()];
}

export async function quarantinedQuestionIds() {
  return new Set((await listQuestionModeration()).filter((item) => item.status === "quarantined").map((item) => item.questionId));
}

export async function isQuestionQuarantined(questionId) {
  if (mongoose.connection.readyState === 1) {
    const persisted = await QuestionModeration.findOne({ questionId, status: "quarantined" }).lean();
    if (persisted) return true;
  }
  return memoryModeration.get(questionId)?.status === "quarantined";
}

export async function deleteQuestionReportsForSession(sessionId) {
  if (mongoose.connection.readyState === 1) await QuestionReport.deleteMany({ sessionId });
  forgetQuestionReportsForSession(sessionId);
}

export function forgetQuestionReportsForSession(sessionId) {
  for (const [key, report] of memoryReports) if (report.sessionId === sessionId) memoryReports.delete(key);
}
