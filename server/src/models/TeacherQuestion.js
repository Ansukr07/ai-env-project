import mongoose from "mongoose";

const teacherQuestionSchema = new mongoose.Schema({
  questionId: { type: String, required: true, unique: true, index: true },
  ownerId: { type: String, required: true, index: true },
  classId: { type: String, index: true },
  teacher: { type: String, required: true, maxlength: 100 },
  category: { type: String, enum: ["waste", "water", "energy", "ewaste", "plastics"], required: true },
  difficulty: { type: Number, min: 1, max: 3, required: true },
  prompt: { type: String, required: true, maxlength: 600 },
  options: [{ type: String, required: true }],
  answer: { type: Number, required: true },
  explanation: { type: String, required: true, maxlength: 1200 },
  status: { type: String, enum: ["published", "archived"], default: "published", index: true },
}, { timestamps: true });

export const TeacherQuestion = mongoose.models.TeacherQuestion || mongoose.model("TeacherQuestion", teacherQuestionSchema);
