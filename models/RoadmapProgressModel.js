const mongoose = require("mongoose");
const Schema = mongoose.Schema;

/**
 * Completed steps of one external roadmap for one user. stepIds holds the
 * roadmap.sh node ids that the learner marked as done.
 */
const RoadmapProgressSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    roadmapSlug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 64,
    },
    stepIds: {
      type: [String],
      default: [],
    },
  },
  {
    timestamps: true,
  },
);

RoadmapProgressSchema.index(
  { userId: 1, roadmapSlug: 1 },
  { unique: true },
);

module.exports = mongoose.model("RoadmapProgress", RoadmapProgressSchema);
