import { Router } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { listClassroomPosts } from "../services/classroomRepository.js";

const router = Router();

router.get("/", asyncHandler(async (_req, res) => {
  const posts = (await listClassroomPosts()).map(({ questions, ...post }) => ({
    ...post,
    questionCount: questions?.length || 0,
    hasQuestions: Boolean(questions?.length),
    integrity: { mode: post.integrity?.mode || "learning" },
    proctored: post.integrity?.mode === "secure" || post.integrity?.mode === "secure_strict",
    demo: post.postId === "demo-proctored-exam",
  }));
  res.set("Cache-Control", "no-store").json({ posts });
}));

export default router;
