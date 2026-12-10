import { randomBytes, randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { CampusClass } from "../models/CampusClass.js";
import { ClassEnrollment } from "../models/ClassEnrollment.js";

const memoryClasses = new Map();
const memoryEnrollments = new Set();
const connected = () => mongoose.connection.readyState === 1;
const enrollmentKey = (classId, userId) => `${classId}:${userId}`;

export async function createCampusClass(ownerId, name) {
  const record = { classId: randomUUID(), ownerId, name: name.trim(), joinCode: randomBytes(6).toString("hex").toUpperCase(), createdAt: new Date() };
  if (connected()) return (await CampusClass.create(record)).toObject();
  memoryClasses.set(record.classId, record);
  return record;
}

export async function getCampusClass(classId) {
  return connected() ? CampusClass.findOne({ classId }).lean() : memoryClasses.get(classId) ?? null;
}

export async function listTeacherClasses(ownerId) {
  return connected() ? CampusClass.find({ ownerId }).sort({ createdAt: -1 }).lean() : [...memoryClasses.values()].filter((item) => item.ownerId === ownerId).sort((a, b) => b.createdAt - a.createdAt);
}

export async function listCampusClasses() {
  return connected() ? CampusClass.find({}).sort({ createdAt: -1 }).lean() : [...memoryClasses.values()].sort((a, b) => b.createdAt - a.createdAt);
}

export async function listStudentClasses(userId) {
  if (connected()) {
    const memberships = await ClassEnrollment.find({ userId }).lean();
    return CampusClass.find({ classId: { $in: memberships.map((item) => item.classId) } }).sort({ createdAt: -1 }).lean();
  }
  return [...memoryClasses.values()].filter((item) => memoryEnrollments.has(enrollmentKey(item.classId, userId))).sort((a, b) => b.createdAt - a.createdAt);
}

export async function studentHasClass(userId, classId) {
  if (!classId) return true;
  return connected() ? Boolean(await ClassEnrollment.exists({ classId, userId })) : memoryEnrollments.has(enrollmentKey(classId, userId));
}

export async function joinCampusClass(userId, joinCode) {
  const code = joinCode.trim().toUpperCase();
  const classroom = connected() ? await CampusClass.findOne({ joinCode: code }).lean() : [...memoryClasses.values()].find((item) => item.joinCode === code);
  if (!classroom) return null;
  if (connected()) await ClassEnrollment.updateOne({ classId: classroom.classId, userId }, { $setOnInsert: { classId: classroom.classId, userId } }, { upsert: true });
  else memoryEnrollments.add(enrollmentKey(classroom.classId, userId));
  return classroom;
}

export async function leaveCampusClass(userId, classId) {
  if (connected()) return (await ClassEnrollment.deleteOne({ classId, userId })).deletedCount > 0;
  return memoryEnrollments.delete(enrollmentKey(classId, userId));
}

export async function listClassMemberIds(classId) {
  if (connected()) return (await ClassEnrollment.find({ classId }).select({ userId: 1, _id: 0 }).lean()).map((item) => item.userId);
  return [...memoryEnrollments].filter((item) => item.startsWith(`${classId}:`)).map((item) => item.slice(classId.length + 1));
}

export async function removeClassMember(ownerId, classId, userId) {
  const classroom = await getCampusClass(classId);
  if (!classroom || classroom.ownerId !== ownerId) return null;
  return leaveCampusClass(userId, classId);
}

export async function rotateClassJoinCode(ownerId, classId) {
  const joinCode = randomBytes(6).toString("hex").toUpperCase();
  if (connected()) return CampusClass.findOneAndUpdate({ classId, ownerId }, { $set: { joinCode } }, { new: true }).lean();
  const classroom = memoryClasses.get(classId);
  if (!classroom || classroom.ownerId !== ownerId) return null;
  classroom.joinCode = joinCode;
  return classroom;
}
