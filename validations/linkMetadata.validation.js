const { z } = require("zod");

const { httpUrlSchema } = require("./common.validation");

const linkMetadataSchema = z.object({
  body: z.object({
    url: httpUrlSchema,
  }),
});

module.exports = {
  linkMetadataSchema,
};
