const route = require("express").Router();

const StudyPackController = require("../controllers/StudyPackController");
const authMiddleware = require("../middleware/authMiddleware");
const rateLimiter = require("../middleware/rateLimiter");
const validate = require("../middleware/validate");
const { studyPackSchema } = require("../validations/studyPack.validation");

route.post(
  "/study-pack",
  authMiddleware.verifyToken,
  rateLimiter.aiLimiter,
  validate(studyPackSchema),
  StudyPackController.CreateStudyPack,
);

module.exports = route;
