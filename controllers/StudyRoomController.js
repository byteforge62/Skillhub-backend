const StudyRoomService = require("../services/StudyRoomService");
const catchAsync = require("../utils/catchAsync");
const ResponseHandler = require("../utils/ResponseHandler");

const GetStudyRooms = catchAsync(async (req, res) => {
  const rooms = await StudyRoomService.listStudyRooms(req.user.id);

  return ResponseHandler.success(res, "Study rooms fetched successfully", rooms);
});

const CreateStudyRoom = catchAsync(async (req, res) => {
  const room = await StudyRoomService.createStudyRoom(
    req.user.id,
    req.validated.body,
  );

  return ResponseHandler.success(
    res,
    "Study room created successfully",
    room,
    201,
  );
});

const GetStudyRoom = catchAsync(async (req, res) => {
  const room = await StudyRoomService.getStudyRoom(
    req.validated.params.id,
    req.user.id,
  );

  return ResponseHandler.success(res, "Study room fetched successfully", room);
});

const JoinStudyRoom = catchAsync(async (req, res) => {
  const room = await StudyRoomService.joinStudyRoom(
    req.validated.params.id,
    req.user.id,
  );

  return ResponseHandler.success(res, "Joined the study room", room);
});

module.exports = {
  GetStudyRooms,
  CreateStudyRoom,
  GetStudyRoom,
  JoinStudyRoom,
};
