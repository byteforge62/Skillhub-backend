const route = require("express").Router();

const PlatformController = require("../controllers/PlatformController");
const authMiddleware = require("../middleware/authMiddleware");
const validate = require("../middleware/validate");
const {
  newsletterSchema,
  toggleSprintTaskSchema,
} = require("../validations/platform.validation");

route.get("/platform/stats", PlatformController.GetStats);

route.get("/tools", PlatformController.GetTools);
route.get("/tools/:toolId", PlatformController.GetTool);

route.get(
  "/platform/learner",
  authMiddleware.verifyToken,
  PlatformController.GetLearnerSummary,
);

route.patch(
  "/platform/learner/sprint-tasks",
  authMiddleware.verifyToken,
  validate(toggleSprintTaskSchema),
  PlatformController.ToggleSprintTask,
);

route.post(
  "/platform/newsletter",
  validate(newsletterSchema),
  PlatformController.SubscribeNewsletter,
);

module.exports = route;
