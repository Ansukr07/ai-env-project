import "dotenv/config.js";
import mongoose from "mongoose";
import { createUser } from "../src/services/authRepository.js";
import { User } from "../src/models/User.js";

const [name, email] = process.argv.slice(2);
const password = process.env.STAFF_INITIAL_PASSWORD;
if (!process.env.MONGODB_URI) throw new Error("Set MONGODB_URI before provisioning staff.");
if (!name?.trim() || !email?.includes("@") || !password || password.length < 12) throw new Error("Usage: set STAFF_INITIAL_PASSWORD (at least 12 characters), then run node scripts/provision-staff.js <name> <email>");
await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.MONGODB_DB_NAME || undefined });
try {
  const normalizedEmail = email.trim().toLowerCase();
  if (await User.exists({ email: normalizedEmail })) throw new Error("Account already exists; refusing to change its role.");
  const user = await createUser({ name: name.trim(), email: normalizedEmail, password, role: "staff" });
  console.log(`Provisioned staff account ${user.email}`);
} finally {
  await mongoose.disconnect();
}
