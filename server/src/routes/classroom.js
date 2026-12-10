import { Router } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { listClassroomPosts } from "../services/classroomRepository.js";
import { listStudentClasses } from "../services/classRepository.js";

const router = Router();

router.get("/", asyncHandler(async (req, res) => {
  const classIds = new Set(req.user?.role === "student" ? (await listStudentClasses(req.user.userId)).map((item) => item.classId) : []);
  const posts = (await listClassroomPosts()).filter((post) => !post.classId || classIds.has(post.classId)).map(({ questions, ...post }) => ({ ...post, questionCount: questions?.length || 0 }));
  res.set("Cache-Control", "no-store").json({ posts });
}));

export default router;
