const { z } = require("zod");

const { httpUrlSchema } = require("./common.validation");

const studyPackSchema = z.object({
  body: z
    .object({
      text: z.string().trim().max(20000).optional(),
      url: httpUrlSchema.optional(),
      title: z.string().trim().max(200).optional(),
    })
    .refine((data) => Boolean(data.text) || Boolean(data.url), {
      message: "Provide note text or an article URL",
    }),
});

module.exports = {
  studyPackSchema,
};
