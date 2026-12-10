import { Router } from "express";
import { createAuthSession, createUser, authenticateUser, deleteAuthSession } from "../services/authRepository.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { clearSessionCookie, sessionToken, setSessionCookie } from "../middleware/auth.js";

const router = Router();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
router.get("/me", (req, res) => res.set("Cache-Control", "no-store").json({ user: req.user ?? null }));
router.post("/signup", asyncHandler(async (req, res) => {
  const { name, email, password, role } = req.body ?? {};
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (typeof name !== "string" || !name.trim() || name.trim().length > 100 || !emailPattern.test(normalizedEmail) || normalizedEmail.length > 254
    || typeof password !== "string" || password.length < 10 || password.length > 128 || !["student", "teacher"].includes(role)) {
    return res.status(400).json({ error: "Enter a name, valid email, password of at least 10 characters, and student or teacher role." });
  }
  if (role === "teacher" && (process.env.NODE_ENV === "production" || process.env.VERCEL)) {
    return res.status(403).json({ error: "Teacher accounts must be approved by the institution." });
  }
  let user;
  try { user = await createUser({ name: name.trim(), email: normalizedEmail, password, role }); }
  catch (error) { if (error.status === 409 || error.code === 11000) return res.status(409).json({ error: "An account with this email already exists." }); throw error; }
  setSessionCookie(res, await createAuthSession(user.userId));
  res.status(201).set("Cache-Control", "no-store").json({ user });
}));
router.post("/signin", asyncHandler(async (req, res) => {
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const password = req.body?.password;
  if (!emailPattern.test(email) || typeof password !== "string") return res.status(400).json({ error: "Enter your email and password." });
  const user = await authenticateUser(email, password);
  if (!user) return res.status(401).json({ error: "Email or password is incorrect." });
  setSessionCookie(res, await createAuthSession(user.userId));
  res.set("Cache-Control", "no-store").json({ user });
}));
router.post("/signout", asyncHandler(async (req, res) => {
  await deleteAuthSession(sessionToken(req));
  clearSessionCookie(res);
  res.status(204).end();
}));
export default router;
