const route = require("express").Router();

const SkillTreeController = require("../controllers/SkillTreeController");
const authMiddleware = require("../middleware/authMiddleware");

route.get(
  "/skills/tree",
  authMiddleware.verifyToken,
  SkillTreeController.GetSkillTree,
);

module.exports = route;
