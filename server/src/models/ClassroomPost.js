import mongoose from "mongoose";

const classroomPostSchema = new mongoose.Schema({
  postId: { type: String, required: true, unique: true, index: true },
  ownerId: { type: String, index: true },
  classId: { type: String, index: true },
  kind: { type: String, enum: ["assignment", "announcement", "resource"], required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  body: { type: String, required: true, trim: true, maxlength: 3000 },
  teacher: { type: String, required: true, trim: true, maxlength: 100 },
  topic: { type: String, enum: ["waste", "water", "energy", "ewaste", "plastics", "all"], default: "all" },
  url: { type: String, maxlength: 2048 },
  dueAt: Date,
  integrity: { type: mongoose.Schema.Types.Mixed },
  questions: [{
    _id: false,
    questionId: { type: String, required: true },
    category: { type: String, required: true },
    difficulty: { type: Number, required: true },
    prompt: { type: String, required: true },
    options: [{ type: String, required: true }],
    answer: { type: Number, required: true },
    explanation: { type: String, required: true },
    timeLimitSeconds: { type: Number, min: 10, max: 3600, default: 60 },
  }],
  status: { type: String, enum: ["published", "archived"], default: "published", index: true },
}, { timestamps: true });

export const ClassroomPost = mongoose.models.ClassroomPost || mongoose.model("ClassroomPost", classroomPostSchema);
