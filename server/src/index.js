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
  ["staff", "Demo Admin", process.env.DEMO_STAFF_EMAIL, process.env.DEMO_STAFF_PASSWORD],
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
  const retiredTitles = ["Demo exam: Campus sustainability basics", "Demo exam: Water and e-waste", "Proctored exam: Waste and recycling", "Proctored exam: Energy and water", "Proctored exam: E-waste and repair", "Proctored exam: Single-use plastics", "Proctored exam: Campus resource choices"];
  const retired = await GradedExam.find({ ownerId: teacher.userId, title: { $in: retiredTitles } }).select("examId").lean();
  if (retired.length) {
    await GradedAttempt.deleteMany({ examId: { $in: retired.map((exam) => exam.examId) } });
    await GradedExam.deleteMany({ ownerId: teacher.userId, title: { $in: retiredTitles } });
  }
  const samples = [
    {
      title: "Demo exam: Waste and recycling",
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
      title: "Demo exam: Energy and water",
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
    {
      title: "Demo exam: E-waste and repair",
      instructions: "Sample proctored exam for the local demo. It carries no course marks. Use the approved campus network, keep your camera and microphone on, and follow the exam instructions.",
      opensAt: new Date(now - day), closesAt: new Date(now + 30 * day),
      questions: [
        { prompt: "Before donating a working laptop, what should you do with its stored personal files?", options: ["Leave them for the next owner", "Back them up and securely erase the device", "Delete only the desktop icons", "Remove the battery without checking the data"], answer: 1, marks: 2 },
        { prompt: "A campus printer stops working because one replaceable part has failed. What is a sensible first step?", options: ["Discard the whole printer immediately", "Hide it in a general waste bin", "Ask whether the part can be repaired or replaced", "Keep printing until it overheats"], answer: 2, marks: 2 },
        { prompt: "Where should a damaged rechargeable battery go?", options: ["Into a regular paper bin", "Into a drain", "Into an ordinary food-waste bin", "To the campus collection point or approved handler"], answer: 3, marks: 2 },
        { prompt: "Why is a campus collection program useful for unwanted electronics?", options: ["It can route devices to reuse or approved recycling", "It guarantees every device is safe to throw away", "It makes data removal unnecessary", "It turns all plastics into food waste"], answer: 0, marks: 2 },
        { prompt: "What should you check before buying a replacement device for a minor fault?", options: ["Whether a newer color is available", "Whether repair or reuse can meet the need", "Whether it has more packaging", "Whether the old device can be left outdoors"], answer: 1, marks: 2 },
      ],
    },
    {
      title: "Demo exam: Single-use plastics",
      instructions: "Sample proctored exam for the local demo. It carries no course marks. Use the approved campus network, keep your camera and microphone on, and follow the exam instructions.",
      opensAt: new Date(now - day), closesAt: new Date(now + 30 * day),
      questions: [
        { prompt: "Which change can reduce single-use bottle waste at a campus event?", options: ["Offer only small disposable bottles", "Give everyone two bottles", "Provide safe refill stations and reusable bottles", "Place more empty bottles on tables"], answer: 2, marks: 2 },
        { prompt: "A reusable container is available for your takeaway meal. What is the most useful question to ask?", options: ["Does it have the brightest label?", "Can it be cleaned and reused safely?", "Will it be discarded after one use?", "Is it wrapped in extra plastic?"], answer: 1, marks: 2 },
        { prompt: "Why should a student check local collection rules before placing plastic packaging in recycling?", options: ["Every plastic is accepted everywhere", "The packaging color gives a complete answer", "Plastic items never need sorting", "Accepted materials differ by collection system"], answer: 3, marks: 2 },
        { prompt: "Which purchase usually avoids unnecessary disposable cutlery?", options: ["Declining cutlery when you already have reusable utensils", "Taking extra cutlery for later disposal", "Choosing individually wrapped utensils", "Requesting a second set automatically"], answer: 0, marks: 2 },
        { prompt: "What is a reasonable first step for reducing plastic film waste in a campus shop?", options: ["Ban every product without consulting anyone", "Move the film to paper recycling", "Identify common uses and test suitable reusable alternatives", "Assume all film is accepted by local bins"], answer: 2, marks: 2 },
      ],
    },
    {
      title: "Demo exam: Campus resource choices",
      instructions: "Sample proctored exam for the local demo. It carries no course marks. Use the approved campus network, keep your camera and microphone on, and follow the exam instructions.",
      opensAt: new Date(now - day), closesAt: new Date(now + 30 * day),
      questions: [
        { prompt: "A classroom is empty but the lights and projector are still on. What should an authorized person do?", options: ["Leave them on until tomorrow", "Switch off equipment that is no longer needed", "Open the door to cool the lights", "Turn on additional fans"], answer: 1, marks: 2 },
        { prompt: "Which observation is most useful when reporting a persistent tap leak?", options: ["The exact location and when it was noticed", "The nearest poster color", "The number of recycling bins nearby", "The brand of a nearby chair"], answer: 0, marks: 2 },
        { prompt: "How can a campus reduce paper use for routine notices?", options: ["Print multiple copies for every student", "Replace all notices with disposable signs", "Use accessible digital notices when appropriate", "Discard unused paper before sharing it"], answer: 2, marks: 2 },
        { prompt: "What should you do with a still-usable campus item that your group no longer needs?", options: ["Put it in landfill immediately", "Leave it outside in the rain", "Break it so it fits a bin", "Offer it for approved reuse or sharing"], answer: 3, marks: 2 },
        { prompt: "When comparing two ways to reduce resource use, what evidence helps most?", options: ["A guess based on packaging color", "Measured use before and after the change", "The number of posters advertising it", "Whether the change sounds fashionable"], answer: 1, marks: 2 },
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
const quizNotesParser = express.json({ limit: "1mb" });
app.use((req, res, next) => (req.method === "POST" && ["/api/teacher/materials", "/api/teacher/quizzes/extract-pdf"].includes(req.path) ? materialParser(req, res, next) : req.method === "POST" && req.path === "/api/teacher/quizzes/generate" ? quizNotesParser(req, res, next) : jsonParser(req, res, next)));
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
  if (err?.type === "entity.too.large") return res.status(413).json({ error: "Choose a PDF of 10 MB or smaller." });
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
