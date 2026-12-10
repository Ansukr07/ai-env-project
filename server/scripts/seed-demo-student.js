import "dotenv/config.js";
import mongoose from "mongoose";
import { questionBank } from "../src/data/questionBank.js";
import { versionQuestion } from "../src/services/questionVersion.js";
import { misconceptionForAnswer } from "../src/services/distractorDiagnosis.js";
import { ADAPTATION_POLICY_VERSION } from "../src/services/adaptive.js";
import { configuredRetentionDays, sessionExpiryDate } from "../src/services/sessionRetention.js";
import { User } from "../src/models/User.js";
import { QuizSession } from "../src/models/QuizSession.js";
import { GradedExam } from "../src/models/GradedExam.js";
import { GradedAttempt } from "../src/models/GradedAttempt.js";

if (process.env.ENABLE_DEMO_ACCOUNTS !== "true" || !process.env.MONGODB_URI || !process.env.DEMO_STUDENT_EMAIL) {
  throw new Error("Demo accounts, MongoDB, and DEMO_STUDENT_EMAIL must be configured.");
}

const day = 86_400_000;
const now = Date.now();
const baseline = questionBank.filter((q) => q.assessmentRole !== "post" && q.assessmentRole !== "practice");
const practice = questionBank.filter((q) => q.assessmentRole === "practice" && q.id.endsWith("01"));
const post = questionBank.filter((q) => q.assessmentRole === "post");
const questions = [...baseline, ...practice, ...post].map(versionQuestion);
if (baseline.length !== 15 || practice.length !== 5 || post.length !== 15) throw new Error("Unexpected question bank shape.");

try {
  await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.MONGODB_DB_NAME || undefined });
  const student = await User.findOne({ email: process.env.DEMO_STUDENT_EMAIL.toLowerCase(), role: "student" }).lean();
  if (!student) throw new Error("Configured demo student account was not found.");

  let sessionsCreated = 0;
  for (let run = 1; run <= 12; run++) {
    const sessionId = `ec0a0000-0000-4000-8000-${String(run).padStart(12, "0")}`;
    if (await QuizSession.exists({ sessionId })) continue;
    const createdAt = new Date(now - (13 - run) * day);
    const responses = questions.map((question, index) => {
      const phase = index < 15 ? "baseline" : index < 20 ? "learning" : "post";
      const accuracy = phase === "baseline" ? 5 + Math.floor(run / 3) : phase === "learning" ? 7 + Math.floor(run / 3) : 8 + Math.floor(run / 3);
      const correct = ((index * 7 + run * 3) % 15) < Math.min(14, accuracy);
      const selected = correct ? question.answer : (question.answer + 1) % question.options.length;
      return {
        questionId: question.id, questionVersion: question.questionVersion, policyVersion: ADAPTATION_POLICY_VERSION,
        category: question.category, concept: question.concept, misconception: misconceptionForAnswer(question, selected),
        phase, selected, skipped: false, correct, sourceLabel: question.sourceLabel,
        confidence: correct ? 3 : 2, elapsedMs: 12_000 + ((index + run) % 8) * 1_500,
        createdAt: new Date(createdAt.getTime() + index * 25_000),
      };
    });
    const retentionDays = configuredRetentionDays();
    await QuizSession.create({
      sessionId, ownerId: student.userId, phase: "complete", responses, reports: [],
      questionOrder: questions.map((q) => q.id),
      questionSnapshots: Object.fromEntries(questions.map((q) => [q.id, q])),
      policyVersion: ADAPTATION_POLICY_VERSION, consented: false, createdAt,
      ...(retentionDays == null ? {} : { expiresAt: sessionExpiryDate(createdAt, retentionDays) }),
    });
    sessionsCreated++;
  }

  const exams = await GradedExam.find({
    rosterUserIds: student.userId,
    title: { $in: ["Proctored exam: Waste and recycling", "Proctored exam: Energy and water"] },
  });
  let marksCreated = 0;
  for (const [index, exam] of exams.entries()) {
    const existing = await GradedAttempt.findOne({ examId: exam.examId, userId: student.userId }).lean();
    if (existing && existing.status !== "active") continue;
    const completedAt = new Date(now - (4 - index) * day);
    const answers = exam.questions.map((question, questionIndex) => questionIndex === (index === 0 ? 3 : 1)
      ? (question.answer + 1) % question.options.length : question.answer);
    const score = exam.questions.reduce((sum, question, questionIndex) => sum + (answers[questionIndex] === question.answer ? question.marks : 0), 0);
    await GradedAttempt.findOneAndUpdate({ examId: exam.examId, userId: student.userId }, { $set: {
      examId: exam.examId, userId: student.userId, status: "submitted",
      startedAt: new Date(completedAt.getTime() - 9 * 60_000),
      deadlineAt: new Date(completedAt.getTime() + 6 * 60_000), completedAt,
      index: exam.questions.length - 1, answers, marked: exam.questions.map(() => false),
      visited: exam.questions.map(() => true), score,
      total: exam.questions.reduce((sum, question) => sum + question.marks, 0),
    } }, { upsert: true });
    if (!exam.releasedAt) await GradedExam.updateOne({ examId: exam.examId }, { $set: { releasedAt: completedAt } });
    marksCreated++;
  }
  console.log(`Demo student: ${sessionsCreated} quiz sessions and ${marksCreated} marked exams added.`);
} finally {
  await mongoose.disconnect();
}
