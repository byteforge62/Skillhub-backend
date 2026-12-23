const mongoose = require("mongoose");
const UserModel = require("../models/UserModel");

// Only the recent history is needed for the weekly dots and the streak count.
const MAX_STORED_MOMENTS = 60;

/**
 * Records a sign-in or lesson-complete moment for the learner. Tracking must
 * never block the action that triggered it, so callers fire and forget it.
 */
const recordActivityDay = async (userId, at = new Date()) => {
  if (!userId || !mongoose.isValidObjectId(userId)) return;

  await UserModel.updateOne(
    { _id: userId },
    { $push: { activityDays: { $each: [at], $slice: -MAX_STORED_MOMENTS } } },
  );
};

const dayKey = (date) => new Date(date).toISOString().slice(0, 10);

const shiftDay = (date, days) => {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
};

/**
 * Number of consecutive active days ending today (or yesterday while today
 * is still open). Returns 0 when the chain has already broken.
 */
const computeStreak = (moments = [], today = new Date()) => {
  const active = new Set(
    moments.map((moment) => dayKey(moment)).filter((key) => key !== "Invalid Date"),
  );

  let cursor = new Date(today);

  if (!active.has(dayKey(cursor))) {
    cursor = shiftDay(cursor, -1);
    if (!active.has(dayKey(cursor))) return 0;
  }

  let streak = 0;
  while (active.has(dayKey(cursor))) {
    streak += 1;
    cursor = shiftDay(cursor, -1);
  }

  return streak;
};

module.exports = { recordActivityDay, computeStreak, MAX_STORED_MOMENTS };
