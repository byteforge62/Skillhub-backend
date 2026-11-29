const mongoose = require("mongoose");

const Schema = mongoose.Schema;

const NotificationSchema = new Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: true,
  },
  type: {
    type: String,
    required: true,
  }, // like, comment, reply, link_broken, COURSE_ENROLLMENT, POST_CREATED
  message: {
    type: String,
    required: true,
    maxlength: 300,
  },
  /** Who caused the notification; the recipient may be the content owner. */
  actorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
  /** In-app destination, e.g. /communities/abc. Null means not navigable. */
  link: {
    type: String,
    trim: true,
    maxlength: 500,
    default: null,
  },
  /** Event-specific payload (postId, resourceId, comment excerpt...). */
  data: {
    type: Schema.Types.Mixed,
    default: {},
  },
  read: {
    type: Boolean,
    default: false,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

NotificationSchema.index({ userId: 1, read: 1, createdAt: -1 });

module.exports = mongoose.model("Notification", NotificationSchema);
