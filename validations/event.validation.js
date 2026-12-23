const { z } = require("zod");
const { httpUrlSchema } = require("./common.validation");
const { EVENT_CATEGORIES } = require("../utils/eventCategories");

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid ID");
const isoDateTimeSchema = z.string().datetime({ offset: true });

const eventFields = {
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().min(1).max(5000),
  date: isoDateTimeSchema,
  location: z.string().trim().min(2).max(300),
  banner: httpUrlSchema,
};

const categorySchema = z.enum(EVENT_CATEGORIES);

const createEventSchema = z.object({
  body: z.object({
    ...eventFields,
    category: categorySchema.optional(),
    duration: z.coerce.number().int().min(0).max(600).optional(),
    capacity: z.coerce.number().int().min(1).max(100000).optional(),
  }),
});

const eventIdParamsSchema = z.object({
  params: z.object({
    eventId: objectIdSchema,
  }),
});

const updateEventSchema = z.object({
  params: z.object({
    eventId: objectIdSchema,
  }),
  body: z
    .object({
      title: eventFields.title.optional(),
      description: eventFields.description.optional(),
      date: eventFields.date.optional(),
      location: eventFields.location.optional(),
      banner: eventFields.banner.optional(),
      category: categorySchema.optional(),
      duration: z.coerce.number().int().min(0).max(600).optional(),
      capacity: z.coerce.number().int().min(1).max(100000).optional(),
      status: z.literal("published").optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: "At least one field is required to update the event",
    }),
});

const eventQuerySchema = z.object({
  query: z
    .object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(10),
      q: z.string().trim().max(100).optional(),
      category: categorySchema.optional(),
      from: isoDateTimeSchema.optional(),
      to: isoDateTimeSchema.optional(),
    })
    .refine(
      (query) =>
        !query.from || !query.to || new Date(query.from) <= new Date(query.to),
      {
        path: ["to"],
        message: "The end date must be on or after the start date",
      },
    ),
});

module.exports = {
  createEventSchema,
  eventIdParamsSchema,
  eventQuerySchema,
  updateEventSchema,
};
