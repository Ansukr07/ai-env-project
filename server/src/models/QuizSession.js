import mongoose from "mongoose";

const responseSchema = new mongoose.Schema({
  questionId: { type: String, required: true },
  questionVersion: { type: String, default: "legacy-unversioned" },
  policyVersion: { type: String, default: "legacy-unversioned" },
  category: { type: String, required: true },
  concept: { type: String, maxlength: 100 },
  misconception: { type: String, maxlength: 120 },
  phase: { type: String, enum: ["baseline", "learning", "post"], required: true },
  selected: { type: Number, default: null },
  skipped: { type: Boolean, default: false },
  correct: { type: Boolean, required: true },
  sourceLabel: { type: String, maxlength: 500 },
  confidence: { type: Number, min: 1, max: 3 },
  elapsedMs: { type: Number, min: 0 },
}, { _id: false, timestamps: true });

const reportSchema = new mongoose.Schema({
  questionId: { type: String, required: true },
  reason: { type: String, enum: ["unclear"], default: "unclear" },
  createdAt: { type: Date, default: Date.now },
}, { _id: false });

const quizSessionSchema = new mongoose.Schema({
  sessionId: { type: String, required: true, unique: true, index: true },
  ownerId: { type: String, index: true },
  phase: { type: String, enum: ["baseline", "learning", "post", "complete"], default: "baseline" },
  responses: { type: [responseSchema], default: [] },
  reports: { type: [reportSchema], default: [] },
  questionOrder: { type: [String], default: [] },
  questionSnapshots: { type: mongoose.Schema.Types.Mixed, default: {} },
  adaptationTrace: { type: [mongoose.Schema.Types.Mixed], default: [] },
  qualityTrace: { type: [mongoose.Schema.Types.Mixed], default: [] },
  policyVersion: { type: String, default: "adaptive-v1" },
  consented: { type: Boolean, default: false },
  expiresAt: { type: Date, index: { expires: 0 } },
}, { timestamps: true });

export const QuizSession = mongoose.models.QuizSession || mongoose.model("QuizSession", quizSessionSchema);
