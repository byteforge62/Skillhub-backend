const RoadmapProgressModel = require("../models/RoadmapProgressModel");
const RoadmapProgressService = require("../services/RoadmapProgressService");

jest.mock("../models/RoadmapProgressModel", () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));

const USER_ID = "507f1f77bcf86cd799439011";

describe("RoadmapProgressService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("saves unique step ids for the signed-in user", async () => {
    RoadmapProgressModel.findOneAndUpdate.mockResolvedValue({
      stepIds: ["step-1", "step-2"],
    });

    const result = await RoadmapProgressService.saveProgress(
      USER_ID,
      "React",
      [" step-1 ", "step-2", "step-1", ""],
    );

    expect(result).toEqual({ slug: "react", stepIds: ["step-1", "step-2"] });
    expect(RoadmapProgressModel.findOneAndUpdate).toHaveBeenCalledWith(
      { userId: expect.anything(), roadmapSlug: "react" },
      { $set: { stepIds: ["step-1", "step-2"] } },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    );
    expect(
      RoadmapProgressModel.findOneAndUpdate.mock.calls[0][0].userId.toString(),
    ).toBe(USER_ID);
  });

  it("returns an empty list when the user has no saved progress", async () => {
    RoadmapProgressModel.findOne.mockResolvedValue(null);

    const result = await RoadmapProgressService.getProgress(USER_ID, "react");

    expect(result).toEqual({ slug: "react", stepIds: [] });
  });

  it("returns saved step ids when present", async () => {
    RoadmapProgressModel.findOne.mockResolvedValue({
      stepIds: ["n-jsx"],
    });

    const result = await RoadmapProgressService.getProgress(USER_ID, "react");

    expect(result).toEqual({ slug: "react", stepIds: ["n-jsx"] });
  });

  it("keeps starter path marks under a starter: key", async () => {
    RoadmapProgressModel.findOneAndUpdate.mockResolvedValue({
      stepIds: ["https://example.com/a"],
    });

    const saved = await RoadmapProgressService.saveProgress(
      USER_ID,
      "starter:machine-learning",
      ["https://example.com/a"],
    );

    expect(saved).toEqual({
      slug: "starter:machine-learning",
      stepIds: ["https://example.com/a"],
    });
    expect(RoadmapProgressModel.findOneAndUpdate).toHaveBeenCalledWith(
      { userId: expect.anything(), roadmapSlug: "starter:machine-learning" },
      { $set: { stepIds: ["https://example.com/a"] } },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    );

    RoadmapProgressModel.findOne.mockResolvedValue({
      stepIds: ["https://example.com/a"],
    });

    await expect(
      RoadmapProgressService.getProgress(USER_ID, "starter:machine-learning"),
    ).resolves.toEqual({
      slug: "starter:machine-learning",
      stepIds: ["https://example.com/a"],
    });
  });

  it("rejects a bad slug, a bad starter key and a non-list step payload", async () => {
    await expect(
      RoadmapProgressService.getProgress(USER_ID, "Bad Name!"),
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      RoadmapProgressService.getProgress(USER_ID, "starter:"),
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      RoadmapProgressService.getProgress(USER_ID, "starter:Bad Key!"),
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      RoadmapProgressService.saveProgress(USER_ID, "react", "n-jsx"),
    ).rejects.toMatchObject({ statusCode: 400 });

    expect(RoadmapProgressModel.findOne).not.toHaveBeenCalled();
    expect(RoadmapProgressModel.findOneAndUpdate).not.toHaveBeenCalled();
  });
});
