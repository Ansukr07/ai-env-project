export function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Sign in to continue." });
  if (req.user.role !== "staff") return res.status(403).json({ error: "This workspace is for staff." });
  next();
}
