const mongoose = require("mongoose");

const { Schema } = mongoose;

const NewsletterSubscriptionSchema = new Schema(
  {
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      trim: true,
    },
    source: {
      type: String,
      trim: true,
      maxlength: 40,
      default: "footer",
    },
    subscribedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  },
);

module.exports = mongoose.model(
  "NewsletterSubscription",
  NewsletterSubscriptionSchema,
);
