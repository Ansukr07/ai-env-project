import mongoose from "mongoose";

const assignmentAttemptSchema = new mongoose.Schema({
  userId: { type: String, required: true, index: true },
  postId: { type: String, required: true },
  index: { type: Number, required: true, default: 0 },
  answers: { type: [mongoose.Schema.Types.Mixed], default: [] },
  marked: { type: [Boolean], default: [] },
  visited: { type: [Boolean], default: [] },
  deadlineAt: { type: Date, required: true },
  status: { type: String, enum: ["active", "complete"], default: "active" },
  integrityEvents: { type: Array, default: [] },
  integritySummary: { type: mongoose.Schema.Types.Mixed },
  lastSeenAt: Date,
  finalizeReason: { type: String, default: null },
}, { timestamps: true });
assignmentAttemptSchema.index({ userId: 1, postId: 1 }, { unique: true });

export const AssignmentAttempt = mongoose.models.AssignmentAttempt || mongoose.model("AssignmentAttempt", assignmentAttemptSchema);
