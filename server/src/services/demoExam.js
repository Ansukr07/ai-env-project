import { questionBank } from "../data/questionBank.js";
import { userByEmail } from "./authRepository.js";
import { createClassroomPost, getPublishedAssignment } from "./classroomRepository.js";

export const DEMO_EXAM_ID = "demo-proctored-exam";

const proctoredIntegrity = {
  mode: "secure",
  requireFullscreen: false,
  blockCopyPaste: true,
  trackFocusLoss: true,
  maxFocusLossWarnings: 3,
  autoSubmitOnMaxViolations: false,
  revealAnswers: "after_submit",
  shuffleOptions: false,
  watermark: true,
};

export async function seedDemoProctoredExam() {
  if (process.env.VERCEL || process.env.NODE_ENV === "production") return null;
  if (await getPublishedAssignment(DEMO_EXAM_ID)) return null;
  const teacher = process.env.DEMO_TEACHER_EMAIL ? await userByEmail(process.env.DEMO_TEACHER_EMAIL.toLowerCase()) : null;
  const picks = ["waste-01", "water-01", "energy-01", "ewaste-01", "plastics-01"].map((id) => questionBank.find((item) => item.id === id)).filter(Boolean);
  if (!picks.length) return null;
  return createClassroomPost({
    postId: DEMO_EXAM_ID,
    ownerId: teacher?.userId || "demo-teacher",
    kind: "assignment",
    title: "Proctored campus awareness exam",
    body: "Camera and microphone presence checks run on this device. Browser focus and visibility changes may be recorded as review signals. These do not establish misconduct.",
    teacher: teacher?.name || "Demo Teacher",
    topic: "all",
    questions: picks.map((item) => ({
      questionId: item.id,
      category: item.category,
      difficulty: item.difficulty,
      prompt: item.prompt,
      options: item.options,
      answer: item.answer,
      explanation: item.explanation,
      timeLimitSeconds: 90,
    })),
    integrity: proctoredIntegrity,
  });
}
