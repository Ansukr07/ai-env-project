import mongoose from "mongoose";
import { ClassroomPost } from "../models/ClassroomPost.js";

const memoryPosts = new Map();
const connected = () => mongoose.connection.readyState === 1;

export async function listClassroomPosts(includeArchived = false) {
  if (connected()) return ClassroomPost.find(includeArchived ? {} : { status: "published" }).sort({ createdAt: -1 }).lean();
  return [...memoryPosts.values()].filter((post) => includeArchived || post.status === "published").sort((a, b) => b.createdAt - a.createdAt);
}

export async function publishedAssignmentExists(postId) {
  if (connected()) return Boolean(await ClassroomPost.exists({ postId, kind: "assignment", status: "published" }));
  const post = memoryPosts.get(postId);
  return post?.kind === "assignment" && post.status === "published";
}

export async function getClassroomPostForOwner(postId, ownerId) {
  if (connected()) return ClassroomPost.findOne({ postId, ownerId }).lean();
  const post = memoryPosts.get(postId);
  return post?.ownerId === ownerId ? post : null;
}

export async function getPublishedAssignment(postId) {
  if (connected()) return ClassroomPost.findOne({ postId, kind: "assignment", status: "published" }).lean();
  const post = memoryPosts.get(postId);
  return post?.kind === "assignment" && post.status === "published" ? post : null;
}

export async function getAssignment(postId) {
  if (connected()) return ClassroomPost.findOne({ postId, kind: "assignment" }).lean();
  const post = memoryPosts.get(postId);
  return post?.kind === "assignment" ? post : null;
}

export async function createClassroomPost(post) {
  const record = { ...post, status: "published", createdAt: new Date(), updatedAt: new Date() };
  if (connected()) return (await ClassroomPost.create(record)).toObject();
  memoryPosts.set(record.postId, record);
  return record;
}

export async function archiveClassroomPost(postId, ownerId = null) {
  if (connected()) return ClassroomPost.findOneAndUpdate({ postId, ...(ownerId ? { ownerId } : {}) }, { $set: { status: "archived" } }, { new: true }).lean();
  const record = memoryPosts.get(postId);
  if (!record || (ownerId && record.ownerId !== ownerId)) return null;
  record.status = "archived";
  record.updatedAt = new Date();
  return record;
}

export async function restoreClassroomPost(postId, ownerId) {
  if (connected()) return ClassroomPost.findOneAndUpdate({ postId, ownerId, status: "archived" }, { $set: { status: "published" } }, { new: true }).lean();
  const record = memoryPosts.get(postId);
  if (!record || record.ownerId !== ownerId || record.status !== "archived") return null;
  record.status = "published";
  record.updatedAt = new Date();
  return record;
}
