import mongoose from "mongoose";

const authSessionSchema = new mongoose.Schema({
  tokenHash: { type: String, required: true, unique: true, index: true },
  userId: { type: String, required: true, index: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
}, { timestamps: true });

export const AuthSession = mongoose.models.AuthSession || mongoose.model("AuthSession", authSessionSchema);
