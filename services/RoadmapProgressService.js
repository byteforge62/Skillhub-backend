const mongoose = require("mongoose");
const RoadmapProgressModel = require("../models/RoadmapProgressModel");
const AppError = require("../utils/AppError");

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,63}$/;
// Starter keys start with "starter:". The colon is not allowed in roadmap.sh
// slugs, so a starter key can never clash with a roadmap key.
const STARTER_KEY_PATTERN = /^starter:[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_KEY_LENGTH = 64;
const MAX_STEP_IDS = 600;
const MAX_STEP_ID_LENGTH = 120;

const cleanSlug = (slug) => {
  const value = String(slug ?? "").trim().toLowerCase();

  if (value.length > MAX_KEY_LENGTH) {
    throw new AppError("Invalid roadmap name", 400);
  }

  if (!SLUG_PATTERN.test(value) && !STARTER_KEY_PATTERN.test(value)) {
    throw new AppError("Invalid roadmap name", 400);
  }

  return value;
};

const toObjectId = (value) => {
  if (!value || !mongoose.Types.ObjectId.isValid(value)) {
    throw new AppError("userId must be a valid ObjectId", 400);
  }

  return new mongoose.Types.ObjectId(value);
};

const cleanStepIds = (stepIds) => {
  if (!Array.isArray(stepIds)) {
    throw new AppError("stepIds must be a list", 400);
  }

  const unique = new Set();

  stepIds.forEach((value) => {
    const id = String(value ?? "").trim().slice(0, MAX_STEP_ID_LENGTH);
    if (id) unique.add(id);
  });

  if (unique.size > MAX_STEP_IDS) {
    throw new AppError("Too many roadmap steps", 400);
  }

  return [...unique];
};

const getProgress = async (userId, slug) => {
  const roadmapSlug = cleanSlug(slug);
  const row = await RoadmapProgressModel.findOne({
    userId: toObjectId(userId),
    roadmapSlug,
  });

  return {
    slug: roadmapSlug,
    stepIds: Array.isArray(row?.stepIds) ? row.stepIds : [],
  };
};

const saveProgress = async (userId, slug, stepIds) => {
  const roadmapSlug = cleanSlug(slug);
  const clean = cleanStepIds(stepIds);
  const row = await RoadmapProgressModel.findOneAndUpdate(
    { userId: toObjectId(userId), roadmapSlug },
    { $set: { stepIds: clean } },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  );

  return {
    slug: roadmapSlug,
    stepIds: Array.isArray(row?.stepIds) ? row.stepIds : clean,
  };
};

module.exports = {
  cleanSlug,
  cleanStepIds,
  getProgress,
  saveProgress,
};
