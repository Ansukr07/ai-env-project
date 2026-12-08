export async function deleteSessionRecords(sessionId, {
  mongoConfigured,
  mongoReady,
  deletePersistedSession,
  deletePersistedReports,
  deleteMemoryReports,
  memorySessions,
}) {
  if (mongoConfigured && !mongoReady) {
    const error = new Error("Session storage is unavailable; retry deletion when the connection is restored.");
    error.code = "SESSION_STORAGE_UNAVAILABLE";
    throw error;
  }
  if (mongoReady) {
    await deletePersistedSession(sessionId);
    await deletePersistedReports(sessionId);
  }
  deleteMemoryReports(sessionId);
  memorySessions.delete(sessionId);
}
