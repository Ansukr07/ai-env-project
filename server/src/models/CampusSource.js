import mongoose from "mongoose";

const campusSourceSchema = new mongoose.Schema({
  sourceId: { type: String, required: true, unique: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 240 },
  url: { type: String, required: true, trim: true, maxlength: 1000 },
  owner: { type: String, required: true, trim: true, maxlength: 160 },
  category: { type: String, enum: ["waste", "water", "energy", "ewaste", "plastics", "all"], required: true },
  excerpt: { type: String, required: true, minlength: 40, maxlength: 5000 },
  effectiveDate: { type: Date, required: true },
  reviewDate: { type: Date, required: true },
  status: { type: String, enum: ["draft", "approved", "expired"], default: "draft", index: true },
  version: { type: Number, default: 1 },
  approvedAt: Date,
}, { timestamps: true });

export const CampusSource = mongoose.models.CampusSource || mongoose.model("CampusSource", campusSourceSchema);
