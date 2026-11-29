const { z } = require("zod");

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid ID");

const createStudyRoomSchema = z.object({
  body: z.object({
    title: z
      .string()
      .trim()
      .min(3, "Title must be at least 3 characters")
      .max(80, "Title cannot exceed 80 characters"),
    topic: z.string().trim().max(200).optional().default(""),
    courseId: objectIdSchema.optional().nullable(),
  }),
});

const studyRoomIdParamsSchema = z.object({
  params: z.object({ id: objectIdSchema }),
});

const updateNoteSchema = z.object({
  params: z.object({ id: objectIdSchema }),
  body: z.object({
    note: z.string().max(20000, "The note cannot exceed 20000 characters"),
  }),
});

module.exports = {
  createStudyRoomSchema,
  studyRoomIdParamsSchema,
  updateNoteSchema,
};
