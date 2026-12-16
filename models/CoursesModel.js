const mongoose = require("mongoose");

const { Schema } = mongoose;

const CourseSchema = new Schema(
  {
    title: {
      type: String,
      required: [true, "Course title is required"],
      trim: true,
      minlength: [3, "Course title must be at least 3 characters"],
      maxlength: [150, "Course title cannot exceed 150 characters"],
    },

    description: {
      type: String,
      required: [true, "Course description is required"],
      trim: true,
      minlength: [20, "Course description must be at least 20 characters"],
      maxlength: [2000, "Course description cannot exceed 2000 characters"],
    },

    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Course creator is required"],
      index: true,
    },

    category: {
      type: Schema.Types.ObjectId,
      ref: "Category",
      required: [true, "Course category is required"],
      index: true,
    },

    imageUrl: {
      type: String,
      trim: true,
      default: null,
    },

    price: {
      type: Number,
      min: [0, "Course price cannot be negative"],
      default: 0,
    },

    duration: {
      type: Number,
      required: [true, "Course duration is required"],
      min: [1, "Course duration must be greater than 0"],
    },

    level: {
      type: String,
      enum: {
        values: ["Beginner", "Intermediate", "Advanced"],
        message: "Invalid course level",
      },
      default: "Beginner",
    },

    language: {
      type: String,
      trim: true,
      maxlength: [50, "Language cannot exceed 50 characters"],
      default: "English",
    },

    tags: {
      type: [String],
      default: [],
      validate: {
        validator: (tags) => tags.length <= 10,
        message: "A course cannot have more than 10 tags",
      },
    },

    overview: {
      type: String,
      trim: true,
      maxlength: [3000, "Course overview cannot exceed 3000 characters"],
      default: null,
    },

    status: {
      type: String,
      enum: {
        values: ["draft", "published", "archived"],
        message: "Invalid course status",
      },
      default: "draft",
      index: true,
    },

    /**
     * Set the first time the course is published. Creator surfaces use it for
     * sorting and "published N days ago" labels; legacy rows simply leave it null.
     */
    publishedAt: {
      type: Date,
      default: null,
    },

    /**
     * Optional label for the workspace status pill (e.g. "Live cohort").
     * Self-paced tracks leave it empty and the UI falls back to the
     * enrollment status, so existing records need no migration.
     */
    cohortLabel: {
      type: String,
      trim: true,
      maxlength: [40, "Cohort label cannot exceed 40 characters"],
      default: null,
    },

    /**
     * External resources (links) the author attaches to the course so learners
     * can open them directly without building lessons. Each entry is a title
     * and an HTTP(S) URL.
     */
    externalResources: {
      type: [
        new Schema(
          {
            title: { type: String, trim: true, required: true, maxlength: 200 },
            url: { type: String, trim: true, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },

    /**
     * URL-friendly identifier. Optional so legacy rows keep working; the
     * service derives it from the title on create and backfills on read.
     */
    slug: {
      type: String,
      trim: true,
      lowercase: true,
      default: null,
      index: true,
    },

    /** Average learner rating shown on catalogue cards. */
    rating: {
      type: Number,
      min: [0, "Rating cannot be negative"],
      max: [5, "Rating cannot exceed 5"],
      default: 0,
    },

    /**
     * Editorial flag for the "New" badge, independent of createdAt.
     * Named `isNewCourse` because `isNew` is a reserved Mongoose document
     * property; the API still exposes it as `isNew`.
     */
    isNewCourse: {
      type: Boolean,
      default: false,
    },

    /** Cover alias used by the design-system cards. */
    thumbnail: {
      type: String,
      trim: true,
      default: null,
    },

    /**
     * Lightweight curriculum preview for the dashboard widgets. Full lesson
     * content still lives in CourseSection + Lesson documents.
     */
    modules: {
      type: [
        new Schema(
          {
            title: { type: String, trim: true, required: true },
            duration: { type: Number, min: 0, default: 0 },
            completed: { type: Boolean, default: false },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
  },
  {
    timestamps: true,
  },
);

CourseSchema.index({ createdBy: 1, status: 1 });
CourseSchema.index({ category: 1, status: 1 });
CourseSchema.index({
  title: "text",
  description: "text",
});

module.exports = mongoose.model("Course", CourseSchema);