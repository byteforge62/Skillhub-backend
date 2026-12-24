const { z } = require("zod");

// Roadmap.sh slugs use only letters, digits and hyphens. Starter keys start
// with "starter:", so they never clash with a roadmap.sh slug.
const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(64, "Invalid roadmap name")
  .regex(
    /^(?:[a-z0-9][a-z0-9-]{1,63}|starter:[a-z0-9]+(?:-[a-z0-9]+)*)$/,
    "Invalid roadmap name",
  );

const getProgressSchema = z.object({
  params: z.object({
    slug: slugSchema,
  }),
});

const saveProgressSchema = z.object({
  params: z.object({
    slug: slugSchema,
  }),
  body: z.object({
    stepIds: z
      .array(z.string().trim().min(1).max(120))
      .max(600),
  }),
});

module.exports = {
  getProgressSchema,
  saveProgressSchema,
};
