const route = require("express").Router();
const NotificationController = require("../controllers/NotificationController");
const authMiddleware = require("../middleware/authMiddleware");
const validate = require("../middleware/validate");
const {
  userIdParamsSchema,
  notificationIdParamsSchema,
} = require("../validations/notification.validation");

// The signed-in user's own feed. Declared before /:userId so a path such as
// read-all can never be parsed as a user id.
route.get(
  "/",
  authMiddleware.verifyToken,
  NotificationController.MyNotifications,
);

route.patch(
  "/read-all",
  authMiddleware.verifyToken,
  NotificationController.ReadAll,
);

route.patch(
  "/:id/read",
  authMiddleware.verifyToken,
  validate(notificationIdParamsSchema),
  NotificationController.ReadMessage,
);

route.get(
  "/:userId",
  authMiddleware.verifyToken,
  validate(userIdParamsSchema),
  NotificationController.AllNotificationForUser,
);

module.exports = route;
