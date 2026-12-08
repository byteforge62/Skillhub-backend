const { z } = require("zod");

const { httpUrlSchema } = require("./common.validation");

const searchSourcesSchema = z.object({
  query: z.object({
    q: z
      .string({ required_error: "Search for a topic" })
      .trim()
      .min(2, "Search for at least two characters")
      .max(200, "Keep the search under 200 characters"),
  }),
});

const readSourceSchema = z.object({
  body: z.object({
    url: httpUrlSchema,
  }),
});

module.exports = {
  searchSourcesSchema,
  readSourceSchema,
};
