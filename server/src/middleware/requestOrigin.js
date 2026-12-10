const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function requireTrustedOrigin(allowedOrigins = []) {
  const allowed = new Set(allowedOrigins);
  return (req, res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    const origin = req.get("origin");
    if (!origin) {
      if (req.get("sec-fetch-site") === "cross-site") return res.status(403).json({ error: "Cross-site requests are not allowed." });
      return next();
    }
    let parsed;
    try { parsed = new URL(origin); } catch { return res.status(403).json({ error: "Invalid request origin." }); }
    if (!["http:", "https:"].includes(parsed.protocol)) return res.status(403).json({ error: "Invalid request origin." });
    if (parsed.host === req.get("host") || allowed.has(parsed.origin)) return next();
    return res.status(403).json({ error: "Request origin is not allowed." });
  };
}
