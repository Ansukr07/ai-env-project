import mongoose from "mongoose";

const questionReportSchema = new mongoose.Schema({
  reportId: { type: String, index: true },
  sessionId: { type: String, required: true, index: true },
  questionId: { type: String, required: true, index: true },
  reason: { type: String, enum: ["unclear"], default: "unclear" },
  status: { type: String, enum: ["new", "reviewed", "quarantined"], default: "new" },
  expiresAt: { type: Date },
}, { timestamps: true });

questionReportSchema.index({ sessionId: 1, questionId: 1 }, { unique: true });
questionReportSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const QuestionReport = mongoose.models.QuestionReport || mongoose.model("QuestionReport", questionReportSchema);
