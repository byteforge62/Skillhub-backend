const route = require("express").Router();
const { z } = require("zod");

const StudyRoomService = require("../services/StudyRoomService");
const authMiddleware = require("../middleware/authMiddleware");
const rateLimiter = require("../middleware/rateLimiter");
const validate = require("../middleware/validate");
const catchAsync = require("../utils/catchAsync");
const ResponseHandler = require("../utils/ResponseHandler");

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid ID");

const createStudyRoomSchema = z.object({
  body: z.object({
    title: z
      .string()
      .trim()
      .min(3, "Title must be at least 3 characters")
      .max(80, "Title cannot exceed 80 characters"),
    topic: z.string().trim().max(200).optional().default(""),
    courseId: objectId.optional().nullable(),
  }),
});

const studyRoomIdParamsSchema = z.object({
  params: z.object({ id: objectId }),
});

route.get(
  "/study-rooms",
  authMiddleware.verifyToken,
  catchAsync(async (req, res) =>
    ResponseHandler.success(
      res,
      "Study rooms fetched successfully",
      await StudyRoomService.listStudyRooms(req.user.id),
    ),
  ),
);

route.post(
  "/study-rooms",
  authMiddleware.verifyToken,
  rateLimiter.contentLimiter,
  validate(createStudyRoomSchema),
  catchAsync(async (req, res) =>
    ResponseHandler.success(
      res,
      "Study room created successfully",
      await StudyRoomService.createStudyRoom(req.user.id, req.validated.body),
      201,
    ),
  ),
);

route.get(
  "/study-rooms/:id",
  authMiddleware.verifyToken,
  validate(studyRoomIdParamsSchema),
  catchAsync(async (req, res) =>
    ResponseHandler.success(
      res,
      "Study room fetched successfully",
      await StudyRoomService.getStudyRoom(
        req.validated.params.id,
        req.user.id,
      ),
    ),
  ),
);

route.post(
  "/study-rooms/:id/join",
  authMiddleware.verifyToken,
  validate(studyRoomIdParamsSchema),
  catchAsync(async (req, res) =>
    ResponseHandler.success(
      res,
      "Joined the study room",
      await StudyRoomService.joinStudyRoom(
        req.validated.params.id,
        req.user.id,
      ),
    ),
  ),
);

module.exports = route;
