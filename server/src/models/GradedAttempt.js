import mongoose from "mongoose";

const gradedAttemptSchema = new mongoose.Schema({
  examId: { type: String, required: true, index: true },
  userId: { type: String, required: true, index: true },
  status: { type: String, enum: ["active", "submitted", "expired"], required: true, default: "active" },
  startedAt: { type: Date, required: true },
  deadlineAt: { type: Date, required: true },
  completedAt: Date,
  index: { type: Number, required: true, default: 0 },
  answers: [{ type: Number, default: null }],
  marked: [{ type: Boolean }],
  visited: [{ type: Boolean }],
  score: Number,
  total: Number,
  incidents: [{
    _id: false,
    incidentId: { type: String, required: true },
    kind: { type: String, enum: ["visibility-hidden", "focus-lost", "fullscreen-exit", "copy-attempt", "paste-attempt", "context-menu", "reconnect", "camera-covered", "screenshot-attempt", "screen-capture-attempt", "print-attempt"], required: true },
    receivedAt: { type: Date, required: true },
    decision: { type: String, enum: ["cleared", "concern"] },
    reviewReason: String,
    reviewedAt: Date,
    reviewerId: String,
  }],
}, { timestamps: true });
gradedAttemptSchema.index({ examId: 1, userId: 1 }, { unique: true });

export const GradedAttempt = mongoose.models.GradedAttempt || mongoose.model("GradedAttempt", gradedAttemptSchema);
