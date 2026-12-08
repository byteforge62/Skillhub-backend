const { z } = require("zod");

const videoQuerySchema = z.object({
  query: z.object({
    topic: z.string().trim().min(2, "Topic is required").max(200),
    course: z.string().trim().max(200).optional().default(""),
    section: z.string().trim().max(200).optional().default(""),
    category: z.string().trim().max(200).optional().default(""),
    duration: z
      .enum(["any", "short", "medium", "long"])
      .optional()
      .default("any"),
    quality: z.enum(["any", "hd", "popular"]).optional().default("any"),
  }),
});

module.exports = {
  videoQuerySchema,
};
