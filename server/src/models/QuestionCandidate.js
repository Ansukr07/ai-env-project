import mongoose from "mongoose";

const questionCandidateSchema = new mongoose.Schema({
  candidateId: { type: String, required: true, unique: true, index: true },
  questionId: { type: String, required: true, unique: true },
  questionVersion: { type: String, required: true },
  promptVersion: { type: String, default: "campus-question-v1" },
  category: { type: String, enum: ["waste", "water", "energy", "ewaste", "plastics"], required: true },
  concept: { type: String, required: true },
  difficulty: { type: Number, min: 1, max: 3, required: true },
  prompt: { type: String, required: true },
  options: [{ type: String, required: true }],
  answer: { type: Number, min: 0, required: true },
  explanation: { type: String, required: true },
  misconception: { type: String, required: true },
  optionMisconceptions: { type: [mongoose.Schema.Types.Mixed], default: [] },
  sourceIds: [{ type: String, required: true }],
  sourceSnapshots: [{ sourceId: String, version: Number, title: String, url: String, excerpt: String }],
  model: { type: String, required: true },
  reviewChecklist: { type: mongoose.Schema.Types.Mixed, default: null },
  status: { type: String, enum: ["pending_review", "approved", "rejected", "stale"], default: "pending_review", index: true },
  reviewedAt: Date,
}, { timestamps: true });

export const QuestionCandidate = mongoose.models.QuestionCandidate || mongoose.model("QuestionCandidate", questionCandidateSchema);
