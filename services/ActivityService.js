const Activity = require("../models/ActivityLogModel");
const UserSettingsModel = require("../models/UserSettingsModel");
const AppError = require("../utils/AppError");

/**
 * Activity is profile data, so the owner's privacy choices decide access —
 * hiding the UI is not enough. Owners and admins always see it; everyone else
 * needs a public profile with activity sharing turned on.
 */
const getActivitiesByUserId = async (userId, viewerId, viewerRole) => {
  const isOwner =
    viewerId !== undefined &&
    String(userId).toLowerCase() === String(viewerId).toLowerCase();

  if (!isOwner && viewerRole !== "admin") {
    const settings = await UserSettingsModel.findOne({ userId }).select(
      "profilePublic showActivity",
    );

    if (!settings?.profilePublic || settings.showActivity === false) {
      throw new AppError("This activity is private", 403);
    }
  }

  const activities = await Activity.find({ userId }).sort({ createdAt: -1 });
  return activities;
};

/**
 * The platform activity feed: what happened recently across the site.
 * Entries whose author keeps their profile private are left out, so the feed
 * never widens the visibility an author chose.
 */
const getActivityFeed = async ({ limit = 30 } = {}) => {
  const cappedLimit = Math.min(Math.max(Number(limit) || 30, 1), 50);

  const privateSettings = await UserSettingsModel.find({
    $or: [{ profilePublic: false }, { showActivity: false }],
  })
    .select("userId")
    .lean();
  const hiddenUserIds = privateSettings.map((row) => row.userId);

  const filter = hiddenUserIds.length ? { userId: { $nin: hiddenUserIds } } : {};

  const activities = await Activity.find(filter)
    .sort({ createdAt: -1 })
    .limit(cappedLimit)
    .populate("userId", "fullname avatar")
    .lean();

  return activities;
};

module.exports = { getActivitiesByUserId, getActivityFeed };
