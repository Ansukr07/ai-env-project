import mongoose from "mongoose";

const classEnrollmentSchema = new mongoose.Schema({
  classId: { type: String, required: true, index: true },
  userId: { type: String, required: true, index: true },
}, { timestamps: true });
classEnrollmentSchema.index({ classId: 1, userId: 1 }, { unique: true });

export const ClassEnrollment = mongoose.models.ClassEnrollment || mongoose.model("ClassEnrollment", classEnrollmentSchema);
