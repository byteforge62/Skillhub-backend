const route = require("express").Router();
const { z } = require("zod");

const RoadmapController = require("../controllers/RoadmapController");
const RoadmapProgressController = require("../controllers/RoadmapProgressController");
const authMiddleware = require("../middleware/authMiddleware");
const rateLimiter = require("../middleware/rateLimiter");
const validate = require("../middleware/validate");
const {
  getProgressSchema,
  saveProgressSchema,
} = require("../validations/roadmapProgress.validation");

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid ID");

const resolveQuerySchema = z.object({
  query: z.object({
    q: z.string().trim().max(120).optional(),
    courseId: objectId.optional(),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9][a-z0-9-]{1,63}$/, "Invalid roadmap name")
      .optional(),
  }),
});

route.get(
  "/roadmaps/external",
  authMiddleware.verifyToken,
  rateLimiter.externalRoadmapLimiter,
  RoadmapController.ListExternalRoadmaps,
);

route.get(
  "/roadmaps/external/resolve",
  authMiddleware.verifyToken,
  rateLimiter.externalRoadmapLimiter,
  validate(resolveQuerySchema),
  RoadmapController.ResolveRoadmap,
);

route.get(
  "/roadmaps/external/progress/:slug",
  authMiddleware.verifyToken,
  validate(getProgressSchema),
  RoadmapProgressController.GetRoadmapProgress,
);

route.put(
  "/roadmaps/external/progress/:slug",
  authMiddleware.verifyToken,
  validate(saveProgressSchema),
  RoadmapProgressController.SaveRoadmapProgress,
);

module.exports = route;
