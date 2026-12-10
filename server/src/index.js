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
import gradedExamsRouter from "./routes/gradedExams.js";
import { optionalUser } from "./middleware/auth.js";
import { noStore } from "./middleware/noStore.js";
import { requireTrustedOrigin } from "./middleware/requestOrigin.js";
import { configuredRetentionDays } from "./services/sessionRetention.js";
import { purgeExpiredSessions } from "./services/sessionRepository.js";
import { runtimeReadiness } from "./services/runtimeReadiness.js";
import { asyncHandler } from "./middleware/asyncHandler.js";
import { randomUUID } from "node:crypto";
import { createUser } from "./services/authRepository.js";
import { seedDemoProctoredExam } from "./services/demoExam.js";
import { User } from "./models/User.js";
import { GradedExam } from "./models/GradedExam.js";
import { GradedAttempt } from "./models/GradedAttempt.js";
import { withAuditActor } from "./services/adminAudit.js";
import { campusIpAllowed, parseCampusCidrs } from "./middleware/campusNetwork.js";

const app = express();
const trustedProxyRanges = parseCampusCidrs(process.env.TRUSTED_PROXY_CIDRS);
if (trustedProxyRanges.length) app.set("trust proxy", (ip) => campusIpAllowed(ip, trustedProxyRanges));
const port = Number(process.env.PORT || 4000);
const sessionRetentionDays = configuredRetentionDays();
const demoAccounts = [
  ["student", "Demo Student", process.env.DEMO_STUDENT_EMAIL, process.env.DEMO_STUDENT_PASSWORD],
  ["teacher", "Demo Teacher", process.env.DEMO_TEACHER_EMAIL, process.env.DEMO_TEACHER_PASSWORD],
];

async function seedLocalDemoAccounts() {
  if (process.env.VERCEL || (process.env.NODE_ENV === "production" && process.env.ENABLE_DEMO_ACCOUNTS !== "true")) return;
  for (const [role, name, email, password] of demoAccounts) {
    if (!email || !password) continue;
    const normalizedEmail = email.toLowerCase();
    if (mongoose.connection.readyState === 1 && await User.exists({ email: normalizedEmail })) continue;
    try { await createUser({ name, email: normalizedEmail, password, role }); }
    catch (error) { if (error.code !== 11000 && error.status !== 409) throw error; }
  }
  await seedDemoProctoredExam();
}

async function seedLocalDemoExams() {
  if (process.env.ENABLE_DEMO_ACCOUNTS !== "true" || mongoose.connection.readyState !== 1) return;
  const student = await User.findOne({ email: process.env.DEMO_STUDENT_EMAIL?.toLowerCase() }).lean();
  const teacher = await User.findOne({ email: process.env.DEMO_TEACHER_EMAIL?.toLowerCase() }).lean();
  if (!student || !teacher) return;
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const retiredTitles = ["Demo exam: Campus sustainability basics", "Demo exam: Water and e-waste"];
  const retired = await GradedExam.find({ ownerId: teacher.userId, title: { $in: retiredTitles } }).select("examId").lean();
  if (retired.length) {
    await GradedAttempt.deleteMany({ examId: { $in: retired.map((exam) => exam.examId) } });
    await GradedExam.deleteMany({ ownerId: teacher.userId, title: { $in: retiredTitles } });
  }
  const samples = [
    {
      title: "Proctored exam: Waste and recycling",
      instructions: "Sample proctored exam for the local demo. It carries no course marks. Stay in the exam window, answer each question once, and use the local demo site through its approved Docker network.",
      opensAt: new Date(now - day), closesAt: new Date(now + 30 * day),
      questions: [
        { prompt: "Which campus guidance should you follow when sorting a used container?", options: ["The current label on the collection bin", "A label from another campus", "The container color alone", "A guess based on its weight"], answer: 0, marks: 2 },
        { prompt: "What is a useful first step before discarding a reusable item?", options: ["Check whether it can be repaired or donated", "Put it into general waste", "Hide it in a recycling bin", "Replace it immediately"], answer: 0, marks: 2 },
        { prompt: "Which choice reduces disposable cup waste during a campus event?", options: ["Offer refill stations and reusable cups", "Hand out two cups per person", "Use only individually wrapped drinks", "Discard unused cups after setup"], answer: 0, marks: 2 },
        { prompt: "What should you do if a recycling bin has no readable label?", options: ["Ask for the current collection guidance", "Assume every item is recyclable", "Leave waste beside the bin", "Use the nearest food bin"], answer: 0, marks: 2 },
        { prompt: "Which action helps prevent contamination of a paper collection bin?", options: ["Keep food-soiled packaging out when the posted rules require it", "Mix food scraps with clean paper", "Add liquids to flatten the paper", "Ignore the posted collection rules"], answer: 0, marks: 2 },
      ],
    },
    {
      title: "Proctored exam: Energy and water",
      instructions: "Sample proctored exam for the local demo. It carries no course marks. The timer continues if you leave; focus changes are recorded for teacher review. Use the local demo site through its approved Docker network.",
      opensAt: new Date(now - day), closesAt: new Date(now + 30 * day),
      questions: [
        { prompt: "What should you do when you notice a leaking tap on campus?", options: ["Report it to campus maintenance", "Leave it for the next person", "Cover it with paper", "Turn on another tap"], answer: 0, marks: 2 },
        { prompt: "Which action saves electricity after the last class leaves a room?", options: ["Switch off unused lights and fans", "Leave the projector warming up", "Keep every device charging", "Open the windows and leave fans on"], answer: 0, marks: 2 },
        { prompt: "Why should a campus report a persistent water leak promptly?", options: ["It prevents avoidable water loss", "It changes the color of the tap", "It increases the room temperature", "It makes bins easier to sort"], answer: 0, marks: 2 },
        { prompt: "Which daily habit can reduce water used at a washbasin?", options: ["Turn off the tap while applying soap", "Leave the tap running between uses", "Run water to cool the room", "Use the tap to rinse litter"], answer: 0, marks: 2 },
        { prompt: "What is the best way to reduce energy use from idle equipment?", options: ["Shut down equipment when approved and no longer needed", "Leave all screens on overnight", "Use standby mode for every device forever", "Run unused equipment at full power"], answer: 0, marks: 2 },
      ],
    },
  ];
  for (const sample of samples) {
    const exists = await GradedExam.exists({ ownerId: teacher.userId, title: sample.title });
    if (exists) {
      await GradedExam.updateOne({ ownerId: teacher.userId, title: sample.title },
        { $set: { campusNetworkRequired: true, instructions: sample.instructions } });
      continue;
    }
    await GradedExam.create({ examId: randomUUID(), ownerId: teacher.userId, rosterUserIds: [student.userId],
      title: sample.title, instructions: sample.instructions, opensAt: sample.opensAt, closesAt: sample.closesAt,
      durationSeconds: 15 * 60, campusNetworkRequired: true,
      questions: sample.questions.map((question) => ({ ...question, questionId: randomUUID() })) });
  }
}

const allowedClientOrigins = (process.env.CLIENT_ORIGIN || "").split(",").map((origin) => origin.trim()).filter(Boolean);
// Same-origin requests do not need CORS headers. Cross-origin access is opt-in.
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedClientOrigins.includes(origin)) return callback(null, origin || false);
    return callback(null, false);
  },
  credentials: true,
}));
app.use((req, res, next) => {
  req.requestId = randomUUID();
  res.set("X-Request-ID", req.requestId);
  next();
});
const jsonParser = express.json({ limit: "256kb" });
const materialParser = express.json({ limit: "14mb" });
app.use((req, res, next) => (req.method === "POST" && req.path === "/api/teacher/materials" ? materialParser(req, res, next) : jsonParser(req, res, next)));
app.use("/api", noStore);
app.use("/api", requireTrustedOrigin(allowedClientOrigins));
let mongoConnection;
function connectMongo() {
  if (!process.env.MONGODB_URI || mongoose.connection.readyState === 1) return Promise.resolve();
  if (!mongoConnection) {
    mongoConnection = mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.MONGODB_DB_NAME || undefined, serverSelectionTimeoutMS: 10000 })
      .then(async () => {
        await seedLocalDemoAccounts();
        await seedLocalDemoExams();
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
app.use("/api", withAuditActor);
app.get("/api/health", (_req, res) => res.json({ status: "ok", service: "quiz-api", persistence: mongoose.connection.readyState === 1 ? "mongodb" : "memory-demo", sessionRetentionDays }));
app.get("/api/maintenance/retention", asyncHandler(async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.get("authorization") !== `Bearer ${secret}`) return res.status(401).json({ error: "Unauthorized." });
  if (sessionRetentionDays == null) return res.json({ status: "disabled", sessions: 0, reports: 0 });
  const result = await purgeExpiredSessions();
  res.set("Cache-Control", "no-store").json({ status: "complete", ...result });
}));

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
app.use("/api/graded-exams", gradedExamsRouter);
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
  if (process.env.ENABLE_DEMO_ACCOUNTS === "true") {
    await connectMongo();
    await seedLocalDemoAccounts();
  } else if (!process.env.MONGODB_URI && process.env.NODE_ENV !== "production") {
    await seedLocalDemoAccounts();
  }
  app.listen(port, () => console.log(`Quiz API listening on http://localhost:${port}`));
}

export default app;
