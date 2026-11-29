const NotificationModel = require("../models/NotificationModel");
const { emitToUser } = require("../socket");
const AppError = require("../utils/AppError");

const FEED_LIMIT = 40;

/**
 * One write path for notifications.
 *
 * The row is created before it is pushed over the socket, so a missed event is
 * repaired by the next feed fetch instead of leaving the bell permanently
 * wrong. `emitToUser` is a no-op when socket.io is not running (tests,
 * scripts).
 */
const createNotification = async ({
  userId,
  type,
  message,
  actorId = null,
  link = null,
  data = {},
}) => {
  if (!userId || !type || !message) return null;

  const notification = await NotificationModel.create({
    userId,
    type,
    message,
    actorId,
    link,
    data,
    read: false,
  });

  try {
    emitToUser(userId, "notification:new", notification);
  } catch {
    // Realtime is an optimisation; the stored row is the source of truth.
  }

  return notification;
};

const getNotificationsForUser = async (userId, { limit = FEED_LIMIT } = {}) => {
  const notifications = await NotificationModel.find({ userId })
    .sort({ createdAt: -1 })
    .limit(Math.min(Math.max(Number(limit) || FEED_LIMIT, 1), 100))
    .populate("actorId", "fullname avatar")
    .lean();

  return notifications;
};

const getUnreadCount = async (userId) =>
  NotificationModel.countDocuments({ userId, read: false });

const getNotificationFeed = async (userId) => {
  const [notifications, unreadCount] = await Promise.all([
    getNotificationsForUser(userId),
    getUnreadCount(userId),
  ]);

  return { notifications, unreadCount };
};

const markAsRead = async (notificationId, userId) => {
  const notification = await NotificationModel.findOneAndUpdate(
    {
      _id: notificationId,
      userId,
    },
    {
      read: true,
    },
    {
      new: true,
    },
  );

  if (!notification) {
    throw new AppError("Notification not found", 404);
  }

  return notification;
};

const markAllAsRead = async (userId) => {
  const result = await NotificationModel.updateMany(
    { userId, read: false },
    { $set: { read: true } },
  );

  return { updated: result.modifiedCount || 0 };
};

module.exports = {
  createNotification,
  getNotificationsForUser,
  getUnreadCount,
  getNotificationFeed,
  markAsRead,
  markAllAsRead,
};
