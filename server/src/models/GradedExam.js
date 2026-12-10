import mongoose from "mongoose";

const gradedQuestionSchema = new mongoose.Schema({
  questionId: { type: String, required: true },
  prompt: { type: String, required: true },
  options: [{ type: String, required: true }],
  answer: { type: Number, required: true },
  marks: { type: Number, required: true, min: 1 },
}, { _id: false });

const gradedExamSchema = new mongoose.Schema({
  examId: { type: String, required: true, unique: true, index: true },
  ownerId: { type: String, required: true, index: true },
  title: { type: String, required: true, maxlength: 160 },
  instructions: { type: String, required: true, maxlength: 3000 },
  rosterUserIds: [{ type: String, required: true }],
  opensAt: { type: Date, required: true },
  closesAt: { type: Date, required: true },
  durationSeconds: { type: Number, required: true, min: 60, max: 14400 },
  campusNetworkRequired: { type: Boolean, required: true, default: true },
  questions: { type: [gradedQuestionSchema], required: true },
  status: { type: String, enum: ["published", "archived"], default: "published" },
  releasedAt: Date,
}, { timestamps: true });

export const GradedExam = mongoose.models.GradedExam || mongoose.model("GradedExam", gradedExamSchema);
