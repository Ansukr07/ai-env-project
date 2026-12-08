import mongoose from "mongoose";

const adminAuditEventSchema = new mongoose.Schema({
  action: { type: String, required: true, maxlength: 100 },
  targetType: { type: String, required: true, maxlength: 80 },
  targetId: { type: String, maxlength: 200 },
  outcome: { type: String, enum: ["success", "failure"], default: "success" },
  actor: { type: String, default: "shared-key-staff", maxlength: 100 },
}, { timestamps: { createdAt: true, updatedAt: false } });

adminAuditEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 365 });

export const AdminAuditEvent = mongoose.models.AdminAuditEvent || mongoose.model("AdminAuditEvent", adminAuditEventSchema);
