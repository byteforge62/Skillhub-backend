const route = require("express").Router();

const StudyRoomController = require("../controllers/StudyRoomController");
const authMiddleware = require("../middleware/authMiddleware");
const rateLimiter = require("../middleware/rateLimiter");
const validate = require("../middleware/validate");
const {
  createStudyRoomSchema,
  studyRoomIdParamsSchema,
} = require("../validations/studyRoom.validation");

route.get("/study-rooms", authMiddleware.verifyToken, StudyRoomController.GetStudyRooms);

route.post(
  "/study-rooms",
  authMiddleware.verifyToken,
  rateLimiter.contentLimiter,
  validate(createStudyRoomSchema),
  StudyRoomController.CreateStudyRoom,
);

route.get(
  "/study-rooms/:id",
  authMiddleware.verifyToken,
  validate(studyRoomIdParamsSchema),
  StudyRoomController.GetStudyRoom,
);

route.post(
  "/study-rooms/:id/join",
  authMiddleware.verifyToken,
  validate(studyRoomIdParamsSchema),
  StudyRoomController.JoinStudyRoom,
);

module.exports = route;
