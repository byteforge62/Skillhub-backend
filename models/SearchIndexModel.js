const mongoose = require("mongoose");

const { Schema } = mongoose;

/**
 * One row per indexed course or resource. Vectors live here instead of on the
 * source documents so listing endpoints never carry an embedding, and a model
 * change can be re-indexed without touching course or resource records.
 */
const SearchIndexSchema = new Schema(
  {
    kind: {
      type: String,
      enum: ["course", "resource"],
      required: true,
    },

    docId: {
      type: Schema.Types.ObjectId,
      required: true,
    },

    /** The exact text that was embedded; kept for hashing and debugging. */
    text: {
      type: String,
      required: true,
      maxlength: 4000,
    },

    textHash: {
      type: String,
      required: true,
    },

    embedding: {
      type: [Number],
      required: true,
    },

    provider: {
      type: String,
      required: true,
    },

    model: {
      type: String,
      required: true,
    },
  },
  { timestamps: true },
);

SearchIndexSchema.index({ kind: 1, docId: 1 }, { unique: true });
SearchIndexSchema.index({ provider: 1, model: 1, kind: 1 });

module.exports = mongoose.model("SearchIndex", SearchIndexSchema);
