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

const positiveNumber = (value, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
};

/**
 * A room closes once this long after it was created, whatever it holds.
 * The default is two hours; STUDY_ROOM_LIFETIME_MS changes the limit.
 */
const ROOM_LIFETIME_MS = positiveNumber(
  process.env.STUDY_ROOM_LIFETIME_MS,
  2 * 60 * 60 * 1000,
);
/**
 * A room that stays empty this long after the last learner leaves is closed.
 * The default is two minutes; STUDY_ROOM_EMPTY_GRACE_MS changes the grace.
 */
const EMPTY_ROOM_GRACE_MS = positiveNumber(
  process.env.STUDY_ROOM_EMPTY_GRACE_MS,
  2 * 60 * 1000,
);

const idOf = (value) => String(value?._id ?? value);

const isMember = (room, userId) =>
  (room?.members || []).some((member) => idOf(member.userId) === String(userId));

/**
 * A room is over once it was closed or reached its two-hour limit. Legacy rooms
 * created before `expiresAt` existed are handled by `adoptLegacyExpiries`.
 */
const isRoomOver = (room) => {
  if (!room) return true;
  if (room.endedAt) return true;
  if (!room.expiresAt) return false;

  return new Date(room.expiresAt).getTime() <= Date.now();
};

const assertRoomOpen = (room) => {
  if (!isRoomOver(room)) return room;

  throw new AppError(
    "This study room has ended. Start a new room to keep studying.",
    410,
  );
};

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

  const note = member ? plain.note || "" : "";

  return {
    ...plain,
    note,
    noteUpdatedBy: member ? plain.noteUpdatedBy : null,
    isMember: member,
    memberCount: plain.members?.length || 0,
    capacity: MAX_MEMBERS,
    preview: note.trim().slice(0, 120),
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

  const now = Date.now();

  const room = await StudyRoomModel.create({
    title: String(title).trim(),
    topic: String(topic || "").trim(),
    courseId: courseId || null,
    host: userId,
    members: [{ userId, joinedAt: new Date() }],
    lastActiveAt: new Date(now),
    expiresAt: new Date(now + ROOM_LIFETIME_MS),
  });

  return shapeRoom(await getRoomOrThrow(room._id), userId);
};

/**
 * Rooms created before the two-hour limit existed get one derived from their
 * createdAt, so the list and the reaper treat old and new rooms alike.
 */
const adoptLegacyExpiries = () =>
  StudyRoomModel.updateMany(
    { endedAt: null, $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }] },
    [
      {
        $set: {
          expiresAt: {
            $add: [{ $ifNull: ["$createdAt", "$$NOW"] }, ROOM_LIFETIME_MS],
          },
        },
      },
    ],
  );

/** Marks every room matching `filter` as ended and reports the ids. */
const endRoomsWhere = async (filter, reason) => {
  const rooms = await StudyRoomModel.find(filter).select("_id").lean();

  if (rooms.length === 0) return [];

  const roomIds = rooms.map((room) => String(room._id));

  await StudyRoomModel.updateMany(
    { _id: { $in: roomIds }, endedAt: null },
    { $set: { endedAt: new Date(), endedReason: reason } },
  );

  return roomIds.map((roomId) => ({ roomId, reason }));
};

/** Ends rooms past their two-hour limit. */
const endExpiredStudyRooms = async () => {
  await adoptLegacyExpiries();

  return endRoomsWhere(
    { endedAt: null, expiresAt: { $lte: new Date() } },
    "expired",
  );
};

/**
 * Ends rooms nobody is connected to. `activeRoomIds` are rooms that still have
 * a socket on this process, so they are never closed underneath a learner.
 */
const endIdleStudyRooms = async ({ activeRoomIds = [], idleBefore = new Date() } = {}) => {
  await adoptLegacyExpiries();

  const filter = {
    endedAt: null,
    expiresAt: { $gt: new Date() },
    lastActiveAt: { $lte: idleBefore },
  };

  if (activeRoomIds.length > 0) {
    filter._id = { $nin: activeRoomIds };
  }

  return endRoomsWhere(filter, "empty");
};

/**
 * Records that a room still has someone reading in it. Called when a learner
 * leaves, so the empty-room grace period starts at the moment the room emptied
 * rather than at the last keystroke.
 */
const touchStudyRoom = async (roomId) => {
  await StudyRoomModel.updateOne(
    { _id: roomId, endedAt: null },
    { $set: { lastActiveAt: new Date() } },
  );
};

const listStudyRooms = async (viewerId) => {
  // Close what the clock already closed before showing the list, so an expired
  // room never appears as open just because the minute sweep has not run yet.
  await endExpiredStudyRooms();

  const rooms = await populateRoom(
    StudyRoomModel.find({ endedAt: null, expiresAt: { $gt: new Date() } })
      .sort({ lastActiveAt: -1 })
      .limit(50),
  ).lean();

  return rooms.map((room) => shapeRoom(room, viewerId));
};

const getStudyRoom = async (roomId, userId) => {
  const room = await getRoomOrThrow(roomId);

  assertRoomOpen(room);

  if (!isMember(room, userId)) {
    throw new AppError("Join this study room to read its shared note", 403);
  }

  return shapeRoom(room, userId);
};

const joinStudyRoom = async (roomId, userId) => {
  const room = await getRoomOrThrow(roomId);

  assertRoomOpen(room);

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
    "members note noteVersion noteUpdatedBy noteUpdatedAt endedAt expiresAt",
  );

  if (!room) {
    throw new AppError("Study room not found", 404);
  }

  assertRoomOpen(room);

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
    {
      _id: roomId,
      "members.userId": userId,
      endedAt: null,
      ...versionFilter,
    },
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
  ROOM_LIFETIME_MS,
  EMPTY_ROOM_GRACE_MS,
  createStudyRoom,
  listStudyRooms,
  getStudyRoom,
  joinStudyRoom,
  assertMember,
  updateNote,
  endExpiredStudyRooms,
  endIdleStudyRooms,
  touchStudyRoom,
};
