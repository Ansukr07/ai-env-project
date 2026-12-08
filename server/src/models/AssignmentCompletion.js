import mongoose from "mongoose";

const assignmentCompletionSchema = new mongoose.Schema({
  userId: { type: String, required: true, index: true },
  postId: { type: String, required: true },
  completedAt: { type: Date, required: true, default: Date.now },
  answers: [Number],
  score: Number,
  total: Number,
}, { timestamps: true });
assignmentCompletionSchema.index({ userId: 1, postId: 1 }, { unique: true });

export const AssignmentCompletion = mongoose.models.AssignmentCompletion || mongoose.model("AssignmentCompletion", assignmentCompletionSchema);
