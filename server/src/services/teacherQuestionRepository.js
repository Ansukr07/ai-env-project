import mongoose from "mongoose";
import { TeacherQuestion } from "../models/TeacherQuestion.js";

const memoryQuestions = new Map();
const connected = () => mongoose.connection.readyState === 1;

export async function listTeacherQuestions(includeArchived = false, ownerId = null) {
  if (connected()) return TeacherQuestion.find({ ...(includeArchived ? {} : { status: "published" }), ...(ownerId ? { ownerId } : {}) }).sort({ createdAt: -1 }).lean();
  return [...memoryQuestions.values()].filter((item) => (includeArchived || item.status === "published") && (!ownerId || item.ownerId === ownerId)).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

export async function createTeacherQuestions(questions) {
  const now = new Date();
  const records = questions.map((question) => ({ ...question, status: "published", createdAt: now, updatedAt: now }));
  if (connected()) return TeacherQuestion.insertMany(records);
  for (const record of records) memoryQuestions.set(record.questionId, record);
  return records;
}

export async function archiveTeacherQuestion(questionId, ownerId = null) {
  if (connected()) return TeacherQuestion.findOneAndUpdate({ questionId, ...(ownerId ? { ownerId } : {}) }, { $set: { status: "archived" } }, { new: true }).lean();
  const record = memoryQuestions.get(questionId);
  if (!record || (ownerId && record.ownerId !== ownerId)) return null;
  record.status = "archived";
  record.updatedAt = new Date();
  return record;
}

export async function teacherQuestionsForPractice(classIds = []) {
  const allowed = new Set(classIds);
  return (await listTeacherQuestions()).filter((question) => question.classId && allowed.has(question.classId)).map((question) => ({
    id: question.questionId,
    questionVersion: question.questionId,
    category: question.category,
    concept: "teacher-authored",
    difficulty: question.difficulty,
    prompt: question.prompt,
    options: question.options,
    answer: question.answer,
    explanation: question.explanation,
    optionMisconceptions: question.options.map(() => null),
    sourceLabel: `Teacher question · ${question.teacher}`,
    assessmentRole: "learning",
  }));
}
