const { z } = require("zod");

const linkHealthRunSchema = z.object({
  body: z
    .object({
      limit: z.coerce.number().int().min(1).max(200).optional(),
      force: z.boolean().optional(),
    })
    .default({}),
});

module.exports = {
  linkHealthRunSchema,
};
