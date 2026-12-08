import mongoose from "mongoose";
import { QuizSession } from "../models/QuizSession.js";
import { QuestionReport } from "../models/QuestionReport.js";
import { deleteSessionRecords } from "./sessionDeletion.js";
import { forgetQuestionReportsForSession } from "./questionQualityRepository.js";
import { configuredRetentionDays, retentionCutoff, sessionExpired, sessionExpiryDate } from "./sessionRetention.js";

const memorySessions = new Map();

function activeSessionFilter(now = new Date()) {
  const days = configuredRetentionDays();
  if (days == null) return {};
  const cutoff = retentionCutoff(now, days);
  return { $or: [
    { expiresAt: { $gt: now } },
    { expiresAt: { $exists: false }, createdAt: { $gt: cutoff } },
  ] };
}

function removeExpiredMemorySessions(now = new Date()) {
  const days = configuredRetentionDays();
  if (days == null) return;
  for (const [sessionId, session] of memorySessions) {
    if (sessionExpired(session, now, days)) {
      memorySessions.delete(sessionId);
      forgetQuestionReportsForSession(sessionId);
    }
  }
}

export async function getSession(sessionId) {
  removeExpiredMemorySessions();
  if (mongoose.connection.readyState === 1) {
    const persisted = await QuizSession.findOne({ sessionId, ...activeSessionFilter() }).lean();
    if (persisted) return persisted;
  }
  if (process.env.MONGODB_URI) return null;
  return memorySessions.get(sessionId) ?? null;
}

export async function listSessionsForUser(userId) {
  removeExpiredMemorySessions();
  const inMemory = [...memorySessions.values()].filter((session) => session.ownerId === userId);
  if (mongoose.connection.readyState !== 1) return inMemory.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 50);
  const persisted = await QuizSession.find({ ownerId: userId, ...activeSessionFilter() }).sort({ createdAt: -1 }).limit(50).lean();
  const byId = new Map(persisted.map((session) => [session.sessionId, session]));
  for (const session of inMemory) byId.set(session.sessionId, session);
  return [...byId.values()].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 50);
}

export async function saveSession(session) {
  const retentionDays = configuredRetentionDays();
  if (retentionDays == null) delete session.expiresAt;
  else session.expiresAt = sessionExpiryDate(session.createdAt ?? new Date(), retentionDays);
  if (process.env.MONGODB_URI) {
    if (mongoose.connection.readyState !== 1) throw new Error("Database connection unavailable.");
    await QuizSession.findOneAndUpdate({ sessionId: session.sessionId }, session, { upsert: true });
  } else memorySessions.set(session.sessionId, session);
}

export async function deleteSession(sessionId) {
  return deleteSessionRecords(sessionId, {
    mongoConfigured: Boolean(process.env.MONGODB_URI),
    mongoReady: mongoose.connection.readyState === 1,
    deletePersistedSession: (id) => QuizSession.deleteOne({ sessionId: id }),
    deletePersistedReports: (id) => QuestionReport.deleteMany({ sessionId: id }),
    deleteMemoryReports: forgetQuestionReportsForSession,
    memorySessions,
  });
}

export async function listCompletedSessions() {
  removeExpiredMemorySessions();
  const activeFilter = activeSessionFilter();
  const inMemory = [...memorySessions.values()].filter((session) => session.phase === "complete" && session.consented === true);
  if (mongoose.connection.readyState !== 1) return inMemory;
  const persisted = await QuizSession.find({ phase: "complete", consented: true, ...activeFilter }).lean();
  const byId = new Map(persisted.map((session) => [session.sessionId, session]));
  for (const session of inMemory) byId.set(session.sessionId, session);
  return [...byId.values()];
}

export async function purgeExpiredSessions(now = new Date(), batchSize = 500) {
  const retentionDays = configuredRetentionDays();
  if (retentionDays == null) return { sessions: 0, reports: 0 };
  removeExpiredMemorySessions(now);
  if (mongoose.connection.readyState !== 1) return { sessions: 0, reports: 0 };
  const cutoff = retentionCutoff(now, retentionDays);
  let sessionsRemoved = 0;
  let reportsRemoved = 0;
  while (true) {
    const expired = await QuizSession.find({ $or: [
      { expiresAt: { $lte: now } },
      { expiresAt: { $exists: false }, createdAt: { $lte: cutoff } },
    ] }).select({ sessionId: 1 }).limit(batchSize).lean();
    if (!expired.length) break;
    const sessionIds = expired.map((session) => session.sessionId);
    const sessionResult = await QuizSession.deleteMany({ sessionId: { $in: sessionIds } });
    const reportResult = await QuestionReport.deleteMany({ sessionId: { $in: sessionIds } });
    sessionsRemoved += sessionResult.deletedCount ?? 0;
    reportsRemoved += reportResult.deletedCount ?? 0;
  }
  return { sessions: sessionsRemoved, reports: reportsRemoved };
}
