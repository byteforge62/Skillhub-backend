jest.mock("../models/StudyRoomModel", () => ({
  findById: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));

const StudyRoomModel = require("../models/StudyRoomModel");
const StudyRoomService = require("../services/StudyRoomService");

const roomId = "507f1f77bcf86cd799439011";
const userId = "507f1f77bcf86cd799439012";

const roomWith = (overrides = {}) => ({
  _id: roomId,
  note: "Text from a study partner",
  noteVersion: 5,
  noteUpdatedBy: "507f1f77bcf86cd799439013",
  noteUpdatedAt: new Date("2026-01-01T10:00:00.000Z"),
  members: [{ userId }],
  ...overrides,
});

const findByIdResult = (room) => ({
  select: jest.fn().mockResolvedValue(room),
});

describe("StudyRoomService.updateNote version precondition", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("accepts a write based on the current version and increments it", async () => {
    const updatedAt = new Date("2026-01-01T11:00:00.000Z");

    StudyRoomModel.findOneAndUpdate.mockResolvedValue({
      note: "Edited text",
      noteVersion: 4,
      noteUpdatedAt: updatedAt,
    });

    const result = await StudyRoomService.updateNote({
      roomId,
      userId,
      note: "Edited text",
      expectedVersion: 3,
    });

    expect(result).toEqual({
      note: "Edited text",
      noteVersion: 4,
      noteUpdatedAt: updatedAt,
      updatedBy: userId,
    });

    const [filter, update, options] = StudyRoomModel.findOneAndUpdate.mock.calls[0];
    expect(filter).toMatchObject({
      _id: roomId,
      "members.userId": userId,
      noteVersion: 3,
    });
    expect(update.$inc).toEqual({ noteVersion: 1 });
    expect(options).toEqual({ new: true });
  });

  it("treats version 0 as matching rooms created before the field existed", async () => {
    StudyRoomModel.findOneAndUpdate.mockResolvedValue({
      note: "First edit",
      noteVersion: 1,
      noteUpdatedAt: new Date(),
    });

    await StudyRoomService.updateNote({
      roomId,
      userId,
      note: "First edit",
      expectedVersion: 0,
    });

    const [filter] = StudyRoomModel.findOneAndUpdate.mock.calls[0];
    expect(filter.$or).toEqual([
      { noteVersion: 0 },
      { noteVersion: { $exists: false } },
    ]);
    expect(filter.noteVersion).toBeUndefined();
  });

  it("returns the current note instead of overwriting on a stale version", async () => {
    StudyRoomModel.findOneAndUpdate.mockResolvedValue(null);
    StudyRoomModel.findById.mockReturnValue(findByIdResult(roomWith()));

    const result = await StudyRoomService.updateNote({
      roomId,
      userId,
      note: "My stale text",
      expectedVersion: 3,
    });

    expect(result.conflict).toBe(true);
    expect(result.note).toBe("Text from a study partner");
    expect(result.noteVersion).toBe(5);
    expect(StudyRoomModel.findOneAndUpdate).toHaveBeenCalledTimes(1);
  });

  it("rejects a missing or non-numeric version without touching the database", async () => {
    await expect(
      StudyRoomService.updateNote({ roomId, userId, note: "Text" }),
    ).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringMatching(/reload/i),
    });

    await expect(
      StudyRoomService.updateNote({
        roomId,
        userId,
        note: "Text",
        expectedVersion: "3",
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    expect(StudyRoomModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("still rejects non-members when no write happens", async () => {
    StudyRoomModel.findOneAndUpdate.mockResolvedValue(null);
    StudyRoomModel.findById.mockReturnValue(
      findByIdResult(roomWith({ members: [] })),
    );

    await expect(
      StudyRoomService.updateNote({
        roomId,
        userId,
        note: "Text",
        expectedVersion: 5,
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});
