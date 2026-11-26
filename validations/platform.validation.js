const { z } = require("zod");

const newsletterSchema = z.object({
  body: z.object({
    email: z
      .string({
        required_error: "Email is required",
      })
      .trim()
      .toLowerCase()
      .email("Enter a valid email address")
      .max(254, "Email is too long"),
    source: z.string().trim().max(40).optional(),
  }),
});

const toggleSprintTaskSchema = z.object({
  body: z.object({
    index: z.coerce
      .number()
      .int("Sprint task index must be a whole number")
      .min(0)
      .max(50),
  }),
});

module.exports = {
  newsletterSchema,
  toggleSprintTaskSchema,
};
