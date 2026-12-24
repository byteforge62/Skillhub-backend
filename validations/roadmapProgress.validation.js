const { z } = require("zod");

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{1,63}$/, "Invalid roadmap name");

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
