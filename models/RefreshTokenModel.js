const mongoose = require("mongoose");

const RefreshTokenSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    
    tokenVersion:{
      type: Number,
      default: 0,
    },
    
    tokenHash: {
      type: String,
      required: true,
      select: false,
    },

    expiresAt: {
      type: Date,
      required: true,
    },

    deviceInfo: {
      type: String,
      default: "Unknown Device",
    },

    ipAddress: {
      type: String,
      default: "",
    },

    lastUsedAt: {
      type: Date,
      default: Date.now,
    },

    isRevoked: {
      type: Boolean,
      default: false,
    },

    // At most one live session per account. A partial unique index on this
    // flag stops two devices from logging in at the same moment.
    active: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  },
);

RefreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
RefreshTokenSchema.index(
  { userId: 1 },
  { unique: true, partialFilterExpression: { active: true } },
);

module.exports = mongoose.model("RefreshToken", RefreshTokenSchema);
