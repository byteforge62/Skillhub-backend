const route = require("express").Router();

const LessonSourceController = require("../controllers/LessonSourceController");
const authMiddleware = require("../middleware/authMiddleware");
const rateLimiter = require("../middleware/rateLimiter");
const validate = require("../middleware/validate");
const {
  searchSourcesSchema,
  readSourceSchema,
} = require("../validations/lessonSource.validation");

route.get(
  "/lesson-sources/search",
  authMiddleware.verifyToken,
  rateLimiter.contentLimiter,
  validate(searchSourcesSchema),
  LessonSourceController.SearchSources,
);

route.post(
  "/lesson-sources/read",
  authMiddleware.verifyToken,
  rateLimiter.linkMetadataLimiter,
  validate(readSourceSchema),
  LessonSourceController.ReadSource,
);

module.exports = route;
