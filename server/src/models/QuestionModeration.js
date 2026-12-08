import mongoose from "mongoose";

const questionModerationSchema = new mongoose.Schema({
  questionId: { type: String, required: true, unique: true, index: true },
  status: { type: String, enum: ["quarantined", "cleared"], default: "quarantined", required: true },
  reason: { type: String, enum: ["factual_error", "campus_policy", "ambiguous", "safety", "other"], required: true },
  note: { type: String, maxlength: 500, default: "" },
}, { timestamps: true });

export const QuestionModeration = mongoose.models.QuestionModeration || mongoose.model("QuestionModeration", questionModerationSchema);
