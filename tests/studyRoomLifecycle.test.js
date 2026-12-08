jest.mock("../models/StudyRoomModel", () => ({
  find: jest.fn(),
  findById: jest.fn(),
  create: jest.fn(),
  updateMany: jest.fn(),
  updateOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));

const StudyRoomModel = require("../models/StudyRoomModel");
const StudyRoomService = require("../services/StudyRoomService");

const roomId = "507f1f77bcf86cd799439011";
const userId = "507f1f77bcf86cd799439012";

const roomWith = (overrides = {}) => ({
  _id: roomId,
  title: "React revision",
  members: [{ userId }],
  note: "",
  noteVersion: 2,
  lastActiveAt: new Date(),
  expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  endedAt: null,
  ...overrides,
});

/** findById().populate().populate().populate() awaited. */
const populatedQuery = (room) => {
  const query = {
    populate: () => query,
    select: () => Promise.resolve(room),
    lean: () => Promise.resolve(room),
    then: (resolve, reject) => Promise.resolve(room).then(resolve, reject),
  };

  return query;
};

const idsQuery = (rooms) => ({
  select: () => ({ lean: () => Promise.resolve(rooms) }),
});

describe("StudyRoomService lifecycle", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    StudyRoomModel.updateMany.mockResolvedValue({ modifiedCount: 1 });
  });

  it("gives a new room a two-hour limit", async () => {
    StudyRoomModel.create.mockResolvedValue({ _id: roomId });
    StudyRoomModel.findById.mockReturnValue(populatedQuery(roomWith()));

    const before = Date.now();
    await StudyRoomService.createStudyRoom(userId, { title: "React revision" });

    const payload = StudyRoomModel.create.mock.calls[0][0];
    expect(payload.expiresAt).toBeInstanceOf(Date);
    expect(payload.expiresAt.getTime() - before).toBeGreaterThan(
      StudyRoomService.ROOM_LIFETIME_MS - 5000,
    );
    expect(payload.expiresAt.getTime() - before).toBeLessThanOrEqual(
      StudyRoomService.ROOM_LIFETIME_MS + 1000,
    );
  });

  it("rejects the socket gate once the room is past its limit", async () => {
    StudyRoomModel.findById.mockReturnValue(
      populatedQuery(
        roomWith({ expiresAt: new Date(Date.now() - 60 * 1000) }),
      ),
    );

    await expect(
      StudyRoomService.assertMember(roomId, userId),
    ).rejects.toMatchObject({
      statusCode: 410,
      message: expect.stringMatching(/ended/i),
    });
  });

  it("rejects the socket gate once the room has been ended", async () => {
    StudyRoomModel.findById.mockReturnValue(
      populatedQuery(roomWith({ endedAt: new Date() })),
    );

    await expect(
      StudyRoomService.assertMember(roomId, userId),
    ).rejects.toMatchObject({ statusCode: 410 });
  });

  it("ends every room past its limit", async () => {
    StudyRoomModel.find.mockReturnValue(idsQuery([{ _id: roomId }]));

    const ended = await StudyRoomService.endExpiredStudyRooms();

    expect(ended).toEqual([{ roomId, reason: "expired" }]);

    const [filter, update] = StudyRoomModel.updateMany.mock.calls.at(-1);
    expect(filter).toEqual({ _id: { $in: [roomId] }, endedAt: null });
    expect(update.$set).toMatchObject({ endedReason: "expired" });
    expect(update.$set.endedAt).toBeInstanceOf(Date);
  });

  it("never ends a room that still has a socket on this process", async () => {
    StudyRoomModel.find.mockReturnValue(idsQuery([]));

    await StudyRoomService.endIdleStudyRooms({
      activeRoomIds: [roomId],
      idleBefore: new Date(Date.now() - StudyRoomService.EMPTY_ROOM_GRACE_MS),
    });

    const [filter] = StudyRoomModel.find.mock.calls.at(-1);
    expect(filter._id).toEqual({ $nin: [roomId] });
    expect(filter.lastActiveAt).toEqual({
      $lte: expect.any(Date),
    });
  });

  it("stamps activity when a room empties so its grace starts there", async () => {
    await StudyRoomService.touchStudyRoom(roomId);

    const [filter, update] = StudyRoomModel.updateOne.mock.calls[0];
    expect(filter).toEqual({ _id: roomId, endedAt: null });
    expect(update.$set.lastActiveAt).toBeInstanceOf(Date);
  });
});
