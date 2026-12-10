import mongoose from "mongoose";
import { randomUUID, randomBytes, createHash, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { User } from "../models/User.js";
import { AuthSession } from "../models/AuthSession.js";

const scrypt = promisify(scryptCallback);
const users = new Map();
const sessions = new Map();
const connected = () => mongoose.connection.readyState === 1;
const tokenHash = (token) => createHash("sha256").update(token).digest("hex");
const safeUser = ({ userId, name, email, role }) => ({ userId, name, email, role });

export async function createUser({ name, email, role, password }) {
  const salt = randomBytes(16).toString("hex");
  const hash = (await scrypt(password, salt, 64)).toString("hex");
  const user = { userId: randomUUID(), name, email, role, passwordHash: `${salt}:${hash}`, createdAt: new Date() };
  if (connected()) return safeUser((await User.create(user)).toObject());
  if (users.has(email)) { const error = new Error("An account with this email already exists."); error.status = 409; throw error; }
  users.set(email, user);
  return safeUser(user);
}

export async function userByEmail(email) {
  const user = connected() ? await User.findOne({ email }).lean() : users.get(email);
  return user ? safeUser(user) : null;
}

export async function listUsersByRole(role) {
  const records = connected() ? await User.find({ role }).sort({ name: 1 }).lean() : [...users.values()].filter((user) => user.role === role);
  return records.map(safeUser);
}

export async function authenticateUser(email, password) {
  const user = connected() ? await User.findOne({ email }).lean() : users.get(email);
  if (!user) return null;
  const [salt, expected] = user.passwordHash.split(":");
  const actual = await scrypt(password, salt, 64);
  const expectedBytes = Buffer.from(expected, "hex");
  return actual.length === expectedBytes.length && timingSafeEqual(actual, expectedBytes) ? safeUser(user) : null;
}

export async function createAuthSession(userId) {
  const token = randomBytes(32).toString("base64url");
  const record = { tokenHash: tokenHash(token), userId, expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) };
  if (connected()) await AuthSession.create(record);
  else sessions.set(record.tokenHash, record);
  return token;
}

export async function userForToken(token) {
  if (!token) return null;
  const hash = tokenHash(token);
  const session = connected() ? await AuthSession.findOne({ tokenHash: hash, expiresAt: { $gt: new Date() } }).lean() : sessions.get(hash);
  if (!session || new Date(session.expiresAt) <= new Date()) return null;
  const user = connected() ? await User.findOne({ userId: session.userId }).lean() : [...users.values()].find((item) => item.userId === session.userId);
  return user ? safeUser(user) : null;
}

export async function usersByIds(userIds) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return new Map();
  if (connected()) {
    const found = await User.find({ userId: { $in: ids } }).lean();
    return new Map(found.map((user) => [user.userId, safeUser(user)]));
  }
  const map = new Map();
  for (const user of users.values()) if (ids.includes(user.userId)) map.set(user.userId, safeUser(user));
  return map;
}

export async function deleteAuthSession(token) {
  if (!token) return;
  const hash = tokenHash(token);
  if (connected()) await AuthSession.deleteOne({ tokenHash: hash });
  else sessions.delete(hash);
}

export async function studentNamesByIds(userIds) {
  if (!userIds.length) return [];
  const records = connected()
    ? await User.find({ userId: { $in: userIds }, role: "student" }).select({ userId: 1, name: 1, _id: 0 }).lean()
    : [...users.values()].filter((item) => item.role === "student" && userIds.includes(item.userId));
  return records.map(({ userId, name }) => ({ userId, name }));
}
