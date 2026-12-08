import mongoose from "mongoose";
import { CampusSource } from "../models/CampusSource.js";
import { QuestionCandidate } from "../models/QuestionCandidate.js";
import { categories, questionBank } from "../data/questionBank.js";

const memorySources = new Map();
const memoryCandidates = new Map();
const connected = () => mongoose.connection.readyState === 1;
const startOfDay = (value) => {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
};
const endOfDay = (value) => {
  const date = new Date(value);
  date.setHours(23, 59, 59, 999);
  return date;
};

export async function createSource(source) {
  const record = { ...source, status: "draft", version: 1, createdAt: new Date(), updatedAt: new Date() };
  if (connected()) return (await CampusSource.create(record)).toObject();
  memorySources.set(record.sourceId, record);
  return record;
}

export async function listSources() {
  if (connected()) return CampusSource.find().sort({ updatedAt: -1 }).lean();
  return [...memorySources.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function findSource(sourceId) {
  if (connected()) return CampusSource.findOne({ sourceId }).lean();
  return memorySources.get(sourceId) ?? null;
}

export async function updateSourceStatus(sourceId, status) {
  if (connected()) return CampusSource.findOneAndUpdate({ sourceId }, { $set: { status, ...(status === "approved" ? { approvedAt: new Date() } : {}) }, $inc: { version: 1 } }, { new: true }).lean();
  const source = memorySources.get(sourceId);
  if (!source) return null;
  source.status = status;
  source.approvedAt = status === "approved" ? new Date() : undefined;
  source.version += 1;
  source.updatedAt = new Date();
  memorySources.set(sourceId, source);
  return source;
}

export async function approvedSourcesFor(category) {
  const now = new Date();
  const all = await listSources();
  return all.filter((source) => source.status === "approved"
    && (source.category === category || source.category === "all")
    && startOfDay(source.effectiveDate) <= now
    && endOfDay(source.reviewDate) >= now);
}

export async function learningResourcesFor(categoryIds) {
  const uniqueIds = [...new Set(categoryIds)];
  const resources = await Promise.all(uniqueIds.map(async (categoryId) => {
    const source = (await approvedSourcesFor(categoryId))[0];
    const category = categories.find((item) => item.id === categoryId);
    if (!source || !category) return null;
    return { category: category.label, title: source.title, url: source.url, reviewDate: source.reviewDate };
  }));
  return resources.filter(Boolean);
}

export async function createCandidate(candidate) {
  const record = { ...candidate, status: "pending_review", createdAt: new Date(), updatedAt: new Date() };
  if (connected()) return (await QuestionCandidate.create(record)).toObject();
  memoryCandidates.set(record.candidateId, record);
  return record;
}

export async function listCandidates(status) {
  let candidates = connected()
    ? await QuestionCandidate.find().sort({ createdAt: -1 }).lean()
    : [...memoryCandidates.values()];
  const sources = await listSources();
  const now = new Date();
  const isStale = (candidate) => !Array.isArray(candidate.sourceSnapshots) || !candidate.sourceSnapshots.length
    || candidate.sourceSnapshots.some((snapshot) => {
      const source = sources.find((item) => item.sourceId === snapshot.sourceId);
      return !source || source.status !== "approved" || source.version !== snapshot.version
        || startOfDay(source.effectiveDate) > now || endOfDay(source.reviewDate) < now;
    });
  const staleIds = candidates.filter((candidate) => ["pending_review", "approved"].includes(candidate.status) && isStale(candidate)).map((candidate) => candidate.candidateId);
  if (staleIds.length) {
    if (connected()) await QuestionCandidate.updateMany({ candidateId: { $in: staleIds }, status: { $in: ["pending_review", "approved"] } }, { $set: { status: "stale", reviewedAt: now } });
    const stale = new Set(staleIds);
    candidates = candidates.map((candidate) => stale.has(candidate.candidateId) ? { ...candidate, status: "stale", reviewedAt: now } : candidate);
    for (const candidateId of staleIds) {
      const candidate = memoryCandidates.get(candidateId);
      if (candidate) memoryCandidates.set(candidateId, { ...candidate, status: "stale", reviewedAt: now, updatedAt: now });
    }
  }
  return candidates.filter((candidate) => !status || candidate.status === status).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

export async function updateCandidateStatus(candidateId, status, reviewChecklist = undefined) {
  if (connected()) return QuestionCandidate.findOneAndUpdate({ candidateId }, { status, reviewedAt: new Date(), ...(reviewChecklist ? { reviewChecklist } : {}) }, { new: true }).lean();
  const candidate = memoryCandidates.get(candidateId);
  if (!candidate) return null;
  candidate.status = status;
  candidate.reviewedAt = new Date();
  if (reviewChecklist) candidate.reviewChecklist = reviewChecklist;
  candidate.updatedAt = new Date();
  memoryCandidates.set(candidateId, candidate);
  return candidate;
}

export async function approvedGeneratedQuestions() {
  let candidates;
  if (connected()) {
    candidates = await QuestionCandidate.find({ status: "approved" }).lean();
    const now = new Date();
    const liveSources = await CampusSource.find({ status: "approved", reviewDate: { $gte: startOfDay(now) }, effectiveDate: { $lte: endOfDay(now) } }).lean();
    return candidates
      .filter((candidate) => candidate.sourceSnapshots.every((snapshot) => {
        const source = liveSources.find((item) => item.sourceId === snapshot.sourceId);
        return Boolean(source && source.version === snapshot.version);
      }))
      .map(asQuestion);
  }
  candidates = [...memoryCandidates.values()].filter((candidate) => candidate.status === "approved");
  const sources = await listSources();
  const now = new Date();
  return candidates.filter((candidate) => candidate.sourceSnapshots.every((snapshot) => {
    const source = sources.find((item) => item.sourceId === snapshot.sourceId);
    return Boolean(source && source.status === "approved" && source.version === snapshot.version
      && startOfDay(source.effectiveDate) <= now && endOfDay(source.reviewDate) >= now);
  })).map(asQuestion);
}

export async function findQuestionForReview(questionId) {
  const fixed = questionBank.find((question) => question.id === questionId);
  if (fixed) return fixed;
  const candidate = (await listCandidates()).find((item) => item.questionId === questionId);
  return candidate ? asQuestion(candidate) : null;
}

function asQuestion(candidate) {
  const sourceNames = candidate.sourceSnapshots.map((source) => source.title).join(", ");
  return {
    id: candidate.questionId,
    questionVersion: candidate.questionVersion ?? candidate.candidateId,
    category: candidate.category,
    concept: candidate.concept,
    difficulty: candidate.difficulty,
    prompt: candidate.prompt,
    options: candidate.options,
    answer: candidate.answer,
    explanation: candidate.explanation,
    sourceLabel: `Campus source${candidate.sourceSnapshots.length === 1 ? "" : "s"} · ${sourceNames}`,
    optionMisconceptions: candidate.optionMisconceptions ?? [],
    sourceSnapshots: candidate.sourceSnapshots,
    model: candidate.model,
    promptVersion: candidate.promptVersion,
  };
}
