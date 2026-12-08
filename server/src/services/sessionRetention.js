const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RETENTION_DAYS = 3650;

export function configuredRetentionDays(value = process.env.SESSION_RETENTION_DAYS) {
  if (value == null || String(value).trim() === "") return null;
  const days = Number(value);
  if (!Number.isInteger(days) || days < 1 || days > MAX_RETENTION_DAYS) {
    throw new RangeError(`SESSION_RETENTION_DAYS must be an integer from 1 to ${MAX_RETENTION_DAYS}, or unset.`);
  }
  return days;
}

export function sessionExpiryDate(createdAt, retentionDays = configuredRetentionDays()) {
  if (retentionDays == null) return null;
  const start = new Date(createdAt);
  if (!Number.isFinite(start.getTime())) throw new TypeError("A valid session creation date is required to calculate expiry.");
  return new Date(start.getTime() + retentionDays * DAY_MS);
}

export function sessionExpired(session, now = new Date(), retentionDays = configuredRetentionDays()) {
  if (retentionDays == null) return false;
  const expiry = session.expiresAt ? new Date(session.expiresAt) : sessionExpiryDate(session.createdAt ?? session.updatedAt, retentionDays);
  return expiry <= now;
}

export function retentionCutoff(now = new Date(), retentionDays = configuredRetentionDays()) {
  return retentionDays == null ? null : new Date(now.getTime() - retentionDays * DAY_MS);
}
