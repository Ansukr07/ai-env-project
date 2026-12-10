import mongoose from "mongoose";
import { AsyncLocalStorage } from "node:async_hooks";
import { AdminAuditEvent } from "../models/AdminAuditEvent.js";

const auditContext = new AsyncLocalStorage();
export const withAuditActor = (req, _res, next) => auditContext.run(req.user?.userId || "system", next);
const memoryEvents = [];
const MAX_MEMORY_EVENTS = 1000;

export async function recordAdminAction(action, targetType, targetId = "") {
  const event = { action, targetType, ...(targetId ? { targetId: String(targetId) } : {}), actor: auditContext.getStore() || "system", createdAt: new Date() };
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
