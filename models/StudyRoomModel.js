const mongoose = require("mongoose");

const { Schema } = mongoose;

/**
 * A study room is a small, shared note pad. The note is persisted so a
 * reconnect does not lose it; presence and cursors are live-only and never
 * stored, because they describe who is in the room right now.
 */
const StudyRoomMemberSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    joinedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false },
);

const StudyRoomSchema = new Schema(
  {
    title: {
      type: String,
      required: [true, "Study room title is required"],
      trim: true,
      minlength: [3, "Study room title must be at least 3 characters"],
      maxlength: [80, "Study room title cannot exceed 80 characters"],
    },

    topic: {
      type: String,
      trim: true,
      maxlength: [200, "Study room topic cannot exceed 200 characters"],
      default: "",
    },

    /** Optional link to the course module being studied. */
    courseId: {
      type: Schema.Types.ObjectId,
      ref: "Course",
      default: null,
    },

    host: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    members: {
      type: [StudyRoomMemberSchema],
      default: [],
    },

    note: {
      type: String,
      default: "",
      maxlength: [20000, "The shared note cannot exceed 20000 characters"],
    },

    /** Incremented by the server on every accepted write; clients display it. */
    noteVersion: {
      type: Number,
      default: 0,
    },

    noteUpdatedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    noteUpdatedAt: {
      type: Date,
      default: null,
    },

    lastActiveAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  { timestamps: true },
);

StudyRoomSchema.index({ "members.userId": 1, lastActiveAt: -1 });

module.exports = mongoose.model("StudyRoom", StudyRoomSchema);
