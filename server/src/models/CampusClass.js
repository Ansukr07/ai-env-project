import mongoose from "mongoose";

const campusClassSchema = new mongoose.Schema({
  classId: { type: String, required: true, unique: true, index: true },
  ownerId: { type: String, required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  joinCode: { type: String, required: true, unique: true, index: true },
}, { timestamps: true });

export const CampusClass = mongoose.models.CampusClass || mongoose.model("CampusClass", campusClassSchema);
