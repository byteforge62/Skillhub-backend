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

    /**
     * Hard limit for one room (creation + two hours). Set on create; rooms that
     * predate the field get it derived from `createdAt` the next time the list
     * or the reaper runs.
     */
    expiresAt: {
      type: Date,
      default: null,
      index: true,
    },

    /** Set once the room is over: by its limit, or because it emptied out. */
    endedAt: {
      type: Date,
      default: null,
      index: true,
    },

    endedReason: {
      type: String,
      enum: {
        values: [null, "expired", "empty"],
        message: "Invalid study room end reason",
      },
      default: null,
    },
  },
  { timestamps: true },
);

StudyRoomSchema.index({ "members.userId": 1, lastActiveAt: -1 });
StudyRoomSchema.index({ endedAt: 1, expiresAt: 1 });

module.exports = mongoose.model("StudyRoom", StudyRoomSchema);
