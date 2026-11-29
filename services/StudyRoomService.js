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
  // Load the version with the membership check: the write below increments it,
  // and every accepted edit must advance the number clients already hold.
  const room = await StudyRoomModel.findById(roomId).select(
    "members host title note noteVersion noteUpdatedBy noteUpdatedAt",
  );

  if (!room) {
    throw new AppError("Study room not found", 404);
  }

  if (!isMember(room, userId)) {
    throw new AppError("Join this study room first", 403);
  }

  return room;
};

/**
 * Writes the note only when the caller has seen the current version.
 *
 * The version is the compare-and-set token: the update filter includes it and
 * the increment happens in the same atomic write, so two clients that both
 * started from version N cannot both succeed. The loser gets the current note
 * back instead of silently replacing the other person's text.
 */
const updateNote = async ({ roomId, userId, note, expectedVersion }) => {
  if (typeof note !== "string") {
    throw new AppError("The note must be text", 400);
  }

  if (note.length > NOTE_LIMIT) {
    throw new AppError(
      `The shared note cannot exceed ${NOTE_LIMIT} characters`,
      400,
    );
  }

  if (!Number.isInteger(expectedVersion) || expectedVersion < 0) {
    throw new AppError(
      "Reload the room before saving so your edit starts from the latest note",
      409,
    );
  }

  // Rooms create with version 0, but rooms from before the field existed have
  // no stored value; both are version zero to the client.
  const versionFilter =
    expectedVersion === 0
      ? { $or: [{ noteVersion: 0 }, { noteVersion: { $exists: false } }] }
      : { noteVersion: expectedVersion };

  const now = new Date();
  const updated = await StudyRoomModel.findOneAndUpdate(
    { _id: roomId, "members.userId": userId, ...versionFilter },
    {
      $set: {
        note,
        noteUpdatedBy: userId,
        noteUpdatedAt: now,
        lastActiveAt: now,
      },
      $inc: { noteVersion: 1 },
    },
    { new: true },
  );

  if (updated) {
    return {
      note: updated.note,
      noteVersion: updated.noteVersion,
      noteUpdatedAt: updated.noteUpdatedAt,
      updatedBy: String(userId),
    };
  }

  // No write: either the caller is not a member, or someone else got there
  // first. assertMember raises the membership error; otherwise hand back the
  // current note so the client can offer reload or keep-mine.
  const current = await assertMember(roomId, userId);

  return {
    conflict: true,
    note: current.note || "",
    noteVersion: current.noteVersion ?? 0,
    noteUpdatedAt: current.noteUpdatedAt,
    updatedBy: current.noteUpdatedBy ? String(current.noteUpdatedBy) : null,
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
