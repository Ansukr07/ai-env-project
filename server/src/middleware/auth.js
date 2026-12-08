import { asyncHandler } from "./asyncHandler.js";
import { userForToken } from "../services/authRepository.js";

const cookieName = "field_notes_session";
export function sessionToken(req) {
  const value = req.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${cookieName}=`));
  return value ? value.slice(cookieName.length + 1) : null;
}
export function setSessionCookie(res, token) {
  res.cookie(cookieName, token, { httpOnly: true, secure: Boolean(process.env.VERCEL || process.env.NODE_ENV === "production"), sameSite: "lax", path: "/", maxAge: 7 * 24 * 60 * 60 * 1000 });
}
export function clearSessionCookie(res) {
  res.clearCookie(cookieName, { httpOnly: true, secure: Boolean(process.env.VERCEL || process.env.NODE_ENV === "production"), sameSite: "lax", path: "/" });
}
export const optionalUser = asyncHandler(async (req, _res, next) => { req.user = await userForToken(sessionToken(req)); next(); });
export function requireRole(role) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: "Sign in to continue." });
    if (req.user.role !== role) return res.status(403).json({ error: `This page is for ${role}s.` });
    next();
  };
}
