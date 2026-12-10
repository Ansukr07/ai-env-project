import mongoose from "mongoose";

const userSchema = new mongoose.Schema({
  userId: { type: String, required: true, unique: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  role: { type: String, enum: ["student", "teacher", "staff"], required: true },
  passwordHash: { type: String, required: true },
}, { timestamps: true });

export const User = mongoose.models.User || mongoose.model("User", userSchema);
