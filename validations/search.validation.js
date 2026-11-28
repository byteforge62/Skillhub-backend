const { z } = require("zod");

const searchQuerySchema = z.object({
  query: z.object({
    q: z.string().trim().min(2, "Search for at least two characters").max(200),
    type: z.enum(["all", "course", "resource"]).default("all"),
    limit: z.coerce.number().int().min(1).max(25).default(10),
  }),
});

module.exports = {
  searchQuerySchema,
};
