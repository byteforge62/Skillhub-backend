const StudyRoomModel = require("../models/StudyRoomModel");
const CourseModel = require("../models/CoursesModel");
const AppError = require("../utils/AppError");

/**
 * Live study rooms: two to five learners editing one note together.
 *
 * The note is the only persisted state. Cursors and presence live in
 * socket.js because they describe the current connection, not the room.
 */

const MAX_MEMBERS = 5;
const NOTE_LIMIT = 20000;

const idOf = (value) => String(value?._id ?? value);

const isMember = (room, userId) =>
  (room?.members || []).some((member) => idOf(member.userId) === String(userId));

const populateRoom = (query) =>
  query
    .populate("host", "fullname avatar")
    .populate("members.userId", "fullname avatar")
    .populate("courseId", "title");

/**
 * Feed/list shape. The note body is withheld from non-members: the room is
 * discoverable, its working notes are not.
 */
const shapeRoom = (room, viewerId) => {
  const plain = typeof room?.toObject === "function" ? room.toObject() : room;
  const member = isMember(plain, viewerId);

  return {
    ...plain,
    note: member ? plain.note : "",
    noteUpdatedBy: member ? plain.noteUpdatedBy : null,
    canRead: member,
    isMember: member,
    isHost: idOf(plain.host) === String(viewerId),
    memberCount: plain.members?.length || 0,
    capacity: MAX_MEMBERS,
    preview: String(plain.note || "").trim().slice(0, 120),
  };
};

const getRoomOrThrow = async (roomId) => {
  const room = await populateRoom(StudyRoomModel.findById(roomId));

  if (!room) {
    throw new AppError("Study room not found", 404);
  }

  return room;
};

const createStudyRoom = async (userId, { title, topic = "", courseId = null }) => {
  if (courseId) {
    const course = await CourseModel.findById(courseId).select("_id title");
    if (!course) {
      throw new AppError("Course not found", 404);
    }
  }

  const room = await StudyRoomModel.create({
    title: String(title).trim(),
    topic: String(topic || "").trim(),
    courseId: courseId || null,
    host: userId,
    members: [{ userId, joinedAt: new Date() }],
  });

  return shapeRoom(await getRoomOrThrow(room._id), userId);
};

const listStudyRooms = async (viewerId) => {
  const rooms = await populateRoom(
    StudyRoomModel.find().sort({ lastActiveAt: -1 }).limit(50),
  ).lean();

  return rooms.map((room) => shapeRoom(room, viewerId));
};

const getStudyRoom = async (roomId, userId) => {
  const room = await getRoomOrThrow(roomId);

  if (!isMember(room, userId)) {
    throw new AppError("Join this study room to read its shared note", 403);
  }

  return shapeRoom(room, userId);
};

const joinStudyRoom = async (roomId, userId) => {
  const room = await getRoomOrThrow(roomId);

  if (!isMember(room, userId)) {
    if (room.members.length >= MAX_MEMBERS) {
      throw new AppError(
        `This study room is full (${MAX_MEMBERS} learners)`,
        409,
      );
    }

    room.members.push({ userId, joinedAt: new Date() });
    room.lastActiveAt = new Date();
    await room.save();
  }

  return shapeRoom(await getRoomOrThrow(room._id), userId);
};

/** Socket gate: no membership, no room events. */
const assertMember = async (roomId, userId) => {
  // noteVersion must be loaded: a write bumps it, and a projection without it
  // would compute undefined + 1 (NaN) and fail model validation.
  const room = await StudyRoomModel.findById(roomId).select(
    "members host title note noteVersion",
  );

  if (!room) {
    throw new AppError("Study room not found", 404);
  }

  if (!isMember(room, userId)) {
    throw new AppError("Join this study room first", 403);
  }

  return room;
};

const updateNote = async ({ roomId, userId, note }) => {
  if (typeof note !== "string") {
    throw new AppError("The note must be text", 400);
  }

  if (note.length > NOTE_LIMIT) {
    throw new AppError(
      `The shared note cannot exceed ${NOTE_LIMIT} characters`,
      400,
    );
  }

  const room = await assertMember(roomId, userId);

  // Last write wins. The version is bumped server-side so every client can
  // tell a newer edit from a stale echo of its own.
  room.note = note;
  room.noteVersion += 1;
  room.noteUpdatedBy = userId;
  room.noteUpdatedAt = new Date();
  room.lastActiveAt = new Date();
  await room.save();

  return {
    note: room.note,
    noteVersion: room.noteVersion,
    noteUpdatedAt: room.noteUpdatedAt,
    updatedBy: String(userId),
  };
};

module.exports = {
  MAX_MEMBERS,
  NOTE_LIMIT,
  isMember,
  createStudyRoom,
  listStudyRooms,
  getStudyRoom,
  joinStudyRoom,
  assertMember,
  updateNote,
};
