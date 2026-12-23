const mongoose = require("mongoose");
const Schema = mongoose.Schema;
const UserSchema = Schema(
  {
    fullname: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      enum: ["admin", "instructor", "user"],
      default: "user",
    },
    isEmailVerified: {
      type: Boolean,
      default: false,
    },
    avatar: {
      type: String,
      default: "",
    },
    bio: {
      type: String,
      default: "",
    },
    github: {
      type: String,
      default: "",
    },
    linkedin: {
      type: String,
      default: "",
    },
    twitter: {
      type: String,
      default: "",
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    tokenVersion: {
      type: Number,
      default:0,
    },
    points: {
      type: Number,
      default: 0,
    },

    /** Consecutive learning days, shown in the landing streak widget. */
    streakDays: {
      type: Number,
      min: 0,
      default: 1,
    },

    /**
     * Recent sign-in and lesson-complete moments. The dashboard turns these
     * timestamps into the week's active days and the current streak.
     */
    activityDays: {
      type: [Date],
      default: [],
    },

    /**
     * Snapshot of the track the learner is currently working through. The
     * dashboard derives a live value from Enrollment when this is empty, so
     * older accounts need no migration.
     */
    activeCourseProgress: {
      courseId: {
        type: Schema.Types.ObjectId,
        ref: "Course",
        default: null,
      },
      percentComplete: {
        type: Number,
        min: 0,
        max: 100,
        default: 0,
      },
      currentModuleIndex: {
        type: Number,
        min: 0,
        default: 0,
      },
      /** Minutes remaining in the active course. */
      timeRemaining: {
        type: Number,
        min: 0,
        default: 0,
      },
    },

    /** Short weekly checklist rendered in the hero sprint card. */
    sprintTasks: {
      type: [
        new Schema(
          {
            text: { type: String, trim: true, required: true },
            completed: { type: Boolean, default: false },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    achievements: [
      {
        type: Schema.Types.ObjectId,
        ref: "Achievement",
        default: [],
      },
    ],
  },
  {
    timestamps: true,
  },
);
module.exports = mongoose.model("User", UserSchema);
