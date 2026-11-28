const { z } = require("zod");

const { httpUrlSchema } = require("./common.validation");

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid ID");

const duplicateCheckSchema = z.object({
  body: z
    .object({
      url: httpUrlSchema.optional(),
      title: z.string().trim().min(2).max(200).optional(),
      description: z.string().trim().max(2000).optional(),
      type: z.enum(["link", "document", "video", "repository"]).optional(),
      excludeId: objectIdSchema.optional(),
    })
    .refine((data) => Boolean(data.url) || Boolean(data.title), {
      message: "Provide a URL or a title to compare",
    }),
});

module.exports = {
  duplicateCheckSchema,
};
