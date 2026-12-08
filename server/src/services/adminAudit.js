import mongoose from "mongoose";
import { AdminAuditEvent } from "../models/AdminAuditEvent.js";

const memoryEvents = [];
const MAX_MEMORY_EVENTS = 1000;

export async function recordAdminAction(action, targetType, targetId = "") {
  const event = { action, targetType, ...(targetId ? { targetId: String(targetId) } : {}), actor: "shared-key-staff", createdAt: new Date() };
  memoryEvents.push(event);
  if (memoryEvents.length > MAX_MEMORY_EVENTS) memoryEvents.splice(0, memoryEvents.length - MAX_MEMORY_EVENTS);
  if (mongoose.connection.readyState === 1) await AdminAuditEvent.create(event);
}

export async function recentAdminActions(limit = 100) {
  if (mongoose.connection.readyState === 1) return AdminAuditEvent.find().sort({ createdAt: -1 }).limit(limit).lean();
  return memoryEvents.slice(-limit).reverse();
}

export function clearMemoryAdminActions() {
  memoryEvents.length = 0;
}
