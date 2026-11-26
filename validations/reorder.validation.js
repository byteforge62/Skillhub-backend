const { z } = require("zod");

const objectIdSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, "Invalid ID");

/**
 * A reorder request must name every sibling exactly once. Ordering is the
 * array index, so no client-supplied positions are trusted.
 */
const reorderSchema = z.object({
  body: z.object({
    ids: z
      .array(objectIdSchema)
      .min(1, "At least one id is required")
      .max(500, "Too many items to reorder at once"),
  }),
});

module.exports = {
  reorderSchema,
};
