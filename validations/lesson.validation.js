const { z } = require("zod");
const { httpUrlSchema } = require("./common.validation");

const objectIdSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, "Invalid ID");

const textBlockSchema = z.object({
  type: z.literal("text"),
  order: z.number().int().min(1),
  data: z.object({
    content: z.string().trim().min(1).max(20000),
  }),
});

const codeBlockSchema = z.object({
  type: z.literal("code"),
  order: z.number().int().min(1),
  data: z.object({
    language: z.string().trim().min(1).max(50),
    code: z.string().min(1).max(30000),
  }),
});

const imageBlockSchema = z.object({
  type: z.literal("image"),
  order: z.number().int().min(1),
  data: z.object({
    url: httpUrlSchema,
    alt: z.string().trim().max(200).optional().default(""),
    caption: z.string().trim().max(300).optional().default(""),
  }),
});

const videoBlockSchema = z.object({
  type: z.literal("video"),
  order: z.number().int().min(1),
  data: z
    .object({
      url: httpUrlSchema,
      provider: z.string().trim().min(1).max(50).optional(),
      // Optional metadata supplied by the author. Never generated here: an empty
      // value means "unknown", not a placeholder.
      title: z.string().trim().max(200).optional().default(""),
      thumbnail: z.string().trim().max(1000).optional().default(""),
      // Clip offsets in seconds. Absent means "the whole video", which is why
      // they are not defaulted to 0 here.
      startSeconds: z.number().int().min(0).max(360000).optional(),
      endSeconds: z.number().int().min(0).max(360000).optional(),
    })
    .refine(
      (data) => !(data.endSeconds !== undefined && data.startSeconds === undefined),
      { message: "A clip end requires a clip start" },
    )
    .refine(
      (data) =>
        data.startSeconds === undefined ||
        data.endSeconds === undefined ||
        data.endSeconds > data.startSeconds,
      { message: "A clip end must come after its start" },
    ),
});

const calloutBlockSchema = z.object({
  type: z.literal("callout"),
  order: z.number().int().min(1),
  data: z.object({
    variant: z.enum([
      "info",
      "tip",
      "warning",
      "important",
      "note",
      "key",
      "example",
      "summary",
    ]),
    title: z.string().trim().max(150).optional().default(""),
    content: z.string().trim().min(1).max(5000),
  }),
});

const resourceBlockSchema = z.object({
  type: z.literal("resource"),
  order: z.number().int().min(1),
  data: z.object({
    resourceId: objectIdSchema,
  }),
});

const quizBlockSchema = z.object({
  type: z.literal("quiz"),
  order: z.number().int().min(1),
  data: z.object({
    quizId: objectIdSchema,
  }),
});

const toolBlockSchema = z.object({
  type: z.literal("tool"),
  order: z.number().int().min(1),
  data: z.object({
    toolId: z
      .string()
      .trim()
      .min(1, "Tool ID is required")
      .max(100, "Tool ID is too long"),
  }),
});

const VISUAL_MODES = [
  "network-flow",
  "v8-runtime",
  "dom-tree",
  "database-lock",
  "docker-pipeline",
  "custom-diagram",
];

const VISUAL_NODE_CATEGORIES = [
  "client",
  "server",
  "database",
  "queue",
  "security",
  "container",
];

const visualNodeSchema = z.object({
  id: z.string().trim().min(1).max(80),
  label: z.string().trim().min(1).max(120),
  category: z.enum(VISUAL_NODE_CATEGORIES),
  x: z.number(),
  y: z.number(),
  hoverSummary: z.string().trim().min(1).max(280),
  deepDetail: z.string().trim().min(1).max(2000),
  codeSnippet: z.string().max(4000).optional().default(""),
});

const visualEdgeSchema = z.object({
  from: z.string().trim().min(1).max(80),
  to: z.string().trim().min(1).max(80),
  label: z.string().trim().max(120).optional().default(""),
  stepOrder: z.number().int().min(1).max(999),
});

/**
 * Optional lesson visual. An absent value and an explicit `null` both mean
 * "this lesson has no interactive visual", which keeps every legacy course
 * payload valid without a migration.
 */
const visualSceneSchema = z
  .object({
    visualMode: z.enum(VISUAL_MODES),
    title: z.string().trim().min(2).max(120),
    nodes: z.array(visualNodeSchema).min(1).max(30),
    edges: z.array(visualEdgeSchema).max(50).default([]),
  })
  .superRefine((scene, ctx) => {
    const ids = new Set();

    scene.nodes.forEach((node, index) => {
      if (ids.has(node.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["nodes", index, "id"],
          message: "Node ids must be unique",
        });
      }
      ids.add(node.id);
    });

    scene.edges.forEach((edge, index) => {
      if (edge.from === edge.to) {
        ctx.addIssue({
          code: "custom",
          path: ["edges", index],
          message: "A connection cannot start and end on the same node",
        });
        return;
      }

      if (!ids.has(edge.from) || !ids.has(edge.to)) {
        ctx.addIssue({
          code: "custom",
          path: ["edges", index],
          message: "A connection must reference nodes defined in this scene",
        });
      }
    });
  });

const visualBlockSchema = z.object({
  type: z.literal("visual"),
  order: z.number().int().min(1),
  data: visualSceneSchema,
});

const lessonBlockSchema = z.discriminatedUnion("type", [
  textBlockSchema,
  codeBlockSchema,
  imageBlockSchema,
  videoBlockSchema,
  calloutBlockSchema,
  resourceBlockSchema,
  quizBlockSchema,
  toolBlockSchema,
  visualBlockSchema,
]);

const createLessonSchema = z.object({
  body: z.object({
    title: z
      .string({ required_error: "Lesson title is required" })
      .trim()
      .min(2)
      .max(200),
    description: z
      .string()
      .trim()
      .max(1000)
      .optional()
      .default(""),
    blocks: z.array(lessonBlockSchema).max(100).default([]),
    duration: z
      .number()
      .int("Lesson duration must be a whole number")
      .min(0)
      .default(0),
    order: z
      .number({ required_error: "Lesson order is required" })
      .int("Lesson order must be a whole number")
      .min(1),
    isPreview: z.boolean().default(false),
    visualScene: visualSceneSchema.nullable().optional().default(null),
  }),
});

const updateLessonSchema = z.object({
  body: z
    .object({
      title: z.string().trim().min(2).max(200).optional(),
      description: z.string().trim().max(1000).optional(),
      blocks: z.array(lessonBlockSchema).max(100).optional(),
      duration: z.number().int().min(0).optional(),
      order: z.number().int().min(1).optional(),
      isPreview: z.boolean().optional(),
      visualScene: visualSceneSchema.nullable().optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: "At least one field is required to update the lesson",
    }),
});

module.exports = {
  lessonBlockSchema,
  visualSceneSchema,
  createLessonSchema,
  updateLessonSchema,
};