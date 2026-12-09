import "dotenv/config.js";
import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import quizRouter from "./routes/quiz.js";
import adminContentRouter from "./routes/adminContent.js";
import classroomRouter from "./routes/classroom.js";
import teacherRouter from "./routes/teacher.js";
import { adminAiRouter, teacherAiRouter } from "./routes/aiGateway.js";
import studentRouter from "./routes/student.js";
import authRouter from "./routes/auth.js";
import { optionalUser } from "./middleware/auth.js";
import { noStore } from "./middleware/noStore.js";
import { configuredRetentionDays } from "./services/sessionRetention.js";
import { purgeExpiredSessions } from "./services/sessionRepository.js";
import { runtimeReadiness } from "./services/runtimeReadiness.js";
import { asyncHandler } from "./middleware/asyncHandler.js";
import { randomUUID } from "node:crypto";
import { createUser } from "./services/authRepository.js";
import { seedDemoProctoredExam } from "./services/demoExam.js";
import { User } from "./models/User.js";

const app = express();
const port = Number(process.env.PORT || 4000);
const sessionRetentionDays = configuredRetentionDays();
const demoAccounts = [
  ["student", "Demo Student", process.env.DEMO_STUDENT_EMAIL, process.env.DEMO_STUDENT_PASSWORD],
  ["teacher", "Demo Teacher", process.env.DEMO_TEACHER_EMAIL, process.env.DEMO_TEACHER_PASSWORD],
];

async function seedLocalDemoAccounts() {
  if (process.env.VERCEL || process.env.NODE_ENV === "production") return;
  for (const [role, name, email, password] of demoAccounts) {
    if (!email || !password) continue;
    const normalizedEmail = email.toLowerCase();
    if (mongoose.connection.readyState === 1 && await User.exists({ email: normalizedEmail })) continue;
    try { await createUser({ name, email: normalizedEmail, password, role }); }
    catch (error) { if (error.code !== 11000 && error.status !== 409) throw error; }
  }
  await seedDemoProctoredExam();
}

app.use(cors({ origin: process.env.CLIENT_ORIGIN?.split(",") || true }));
app.use((req, res, next) => {
  req.requestId = randomUUID();
  res.set("X-Request-ID", req.requestId);
  next();
});
const jsonParser = express.json({ limit: "256kb" });
const materialParser = express.json({ limit: "14mb" });
app.use((req, res, next) => (req.method === "POST" && req.path === "/api/teacher/materials" ? materialParser(req, res, next) : jsonParser(req, res, next)));
app.use("/api", noStore);
let mongoConnection;
function connectMongo() {
  if (!process.env.MONGODB_URI || mongoose.connection.readyState === 1) return Promise.resolve();
  if (!mongoConnection) {
    mongoConnection = mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.MONGODB_DB_NAME || undefined, serverSelectionTimeoutMS: 10000 })
      .then(async () => {
        await seedLocalDemoAccounts();
        if (!process.env.VERCEL) await purgeExpiredSessions().catch((error) => console.error("Initial session-retention cleanup failed:", error.message));
      })
      .catch((error) => { console.error("MongoDB unavailable:", error.message); throw error; })
      .finally(() => { mongoConnection = null; });
  }
  return mongoConnection;
}
if (process.env.MONGODB_URI && !process.env.VERCEL) connectMongo().catch(() => {});
app.use("/api", async (req, res, next) => {
  if (!process.env.MONGODB_URI) {
    if (process.env.VERCEL) return res.status(503).json({ error: "Persistent storage is not configured. Set MONGODB_URI for the Vercel deployment." });
    return next();
  }
  try { await connectMongo(); } catch { return res.status(503).json({ error: "Database connection unavailable. Try again shortly." }); }
  if (mongoose.connection.readyState !== 1) return res.status(503).json({ error: "Database connection unavailable. Try again shortly." });
  next();
});
app.use("/api", optionalUser);
app.get("/api/health", (_req, res) => res.json({ status: "ok", service: "quiz-api", persistence: mongoose.connection.readyState === 1 ? "mongodb" : "memory-demo", sessionRetentionDays }));
app.get("/api/ready", asyncHandler(async (_req, res) => {
  const result = await runtimeReadiness({
    mongoConfigured: Boolean(process.env.MONGODB_URI),
    mongoConnected: mongoose.connection.readyState === 1,
    generatorUrl: process.env.GENERATOR_URL || "http://127.0.0.1:8001",
    aiServiceUrl: process.env.AI_SERVICE_URL || "http://127.0.0.1:8002",
  });
  res.status(result.ready ? 200 : 503).json(result);
}));
app.use("/api/quiz", quizRouter);
app.use("/api/auth", authRouter);
app.use("/api/classroom", classroomRouter);
app.use("/api/teacher", teacherAiRouter);
app.use("/api/teacher", teacherRouter);
app.use("/api/admin", adminAiRouter);
app.use("/api/student", studentRouter);
app.use("/api/admin", adminContentRouter);
app.use((err, _req, res, _next) => {
  console.error("Request failed", err);
  res.status(500).json({ error: "The request could not be completed.", recovery: "Try again in a moment." });
});

if (sessionRetentionDays != null && !process.env.VERCEL) {
  const retentionSweep = setInterval(() => {
    purgeExpiredSessions().catch((error) => console.error("Session-retention cleanup failed:", error.message));
  }, 60 * 60 * 1000);
  retentionSweep.unref();
}

if (!process.env.VERCEL) {
  if (!process.env.MONGODB_URI && process.env.NODE_ENV !== "production") {
    await seedLocalDemoAccounts();
  }
  app.listen(port, () => console.log(`Quiz API listening on http://localhost:${port}`));
}

export default app;
