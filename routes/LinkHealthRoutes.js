const route = require("express").Router();

const LinkHealthController = require("../controllers/LinkHealthController");
const authMiddleware = require("../middleware/authMiddleware");
const validate = require("../middleware/validate");
const {
  linkHealthRunSchema,
} = require("../validations/linkHealth.validation");

route.get(
  "/link-health/summary",
  authMiddleware.verifyToken,
  authMiddleware.isAdmin,
  LinkHealthController.GetLinkHealth,
);

route.post(
  "/link-health/run",
  authMiddleware.verifyToken,
  authMiddleware.isAdmin,
  validate(linkHealthRunSchema),
  LinkHealthController.RunLinkHealthSweep,
);

module.exports = route;
