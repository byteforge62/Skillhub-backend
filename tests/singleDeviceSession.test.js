const UserModel = require("../models/UserModel");
const RefreshTokenModel = require("../models/RefreshTokenModel");
const NotificationService = require("../services/NotificationService");
const { isUserOnline } = require("../socket");
const AuthService = require("../services/AuthService");

jest.mock("../models/UserModel", () => ({ findOne: jest.fn() }));
jest.mock("../models/UserSettingsModel", () => ({ create: jest.fn() }));
jest.mock("../models/RefreshTokenModel", () => ({
  find: jest.fn(),
  create: jest.fn(),
  updateMany: jest.fn(),
  deleteMany: jest.fn(),
}));
jest.mock("../services/RedisService", () => ({}));
jest.mock("../services/EmailService", () => ({
  sendVerificationOTP: jest.fn(),
  sendPasswordResetOTP: jest.fn(),
}));
jest.mock("../services/NotificationService", () => ({
  createNotification: jest.fn(),
}));
jest.mock("../socket", () => ({ isUserOnline: jest.fn() }));
jest.mock("../utils/password", () => ({
  comparePassword: jest.fn().mockResolvedValue(true),
  hashPassword: jest.fn().mockResolvedValue("hashed"),
}));

const EMAIL = "learner@example.com";
const BLOCKED_MESSAGE =
  "Another device is already logged in with this account. Kindly try again later.";

const makeUser = () => ({
  _id: "6b0008da81edb0f9fcc25fdc",
  email: EMAIL,
  fullname: "Learner",
  role: "user",
  tokenVersion: 0,
  isEmailVerified: true,
  password: "stored-hash",
  avatar: "",
});

const makeReq = () => ({
  headers: { "user-agent": "Mozilla/5.0 Test Browser" },
  ip: "127.0.0.1",
  socket: { remoteAddress: "127.0.0.1" },
});

const liveSession = (overrides = {}) => ({
  _id: "session-1",
  isRevoked: false,
  expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  lastUsedAt: new Date(),
  ...overrides,
});

const mockActiveSessions = (sessions) => {
  RefreshTokenModel.find.mockReturnValue({
    lean: jest.fn().mockResolvedValue(sessions),
  });
};

describe("single-device login guard", () => {
  beforeAll(() => {
    process.env.ACCESS_TOKEN_SECRET = "test-access-secret";
    process.env.REFRESH_TOKEN_SECRET = "test-refresh-secret";
    process.env.ACCESS_TOKEN_EXPIRES_IN = "15m";
    process.env.REFRESH_TOKEN_EXPIRES_IN = "7d";
  });

  beforeEach(() => {
    jest.clearAllMocks();
    UserModel.findOne.mockReturnValue({
      select: jest.fn().mockResolvedValue(makeUser()),
    });
    RefreshTokenModel.updateMany.mockResolvedValue({ modifiedCount: 1 });
    RefreshTokenModel.create.mockResolvedValue({});
    NotificationService.createNotification.mockResolvedValue({});
    isUserOnline.mockReturnValue(false);
  });

  it("blocks a second device and notifies the signed-in device", async () => {
    mockActiveSessions([liveSession()]);

    await expect(AuthService.login(EMAIL, "secret", makeReq())).rejects.toMatchObject({
      statusCode: 409,
      message: BLOCKED_MESSAGE,
    });

    expect(NotificationService.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "6b0008da81edb0f9fcc25fdc",
        type: "login_attempt",
      }),
    );
    expect(RefreshTokenModel.create).not.toHaveBeenCalled();
  });

  it("keeps an open socket session alive even after a long idle gap", async () => {
    isUserOnline.mockReturnValue(true);
    mockActiveSessions([
      liveSession({ lastUsedAt: new Date(Date.now() - 2 * 60 * 60 * 1000) }),
    ]);

    await expect(AuthService.login(EMAIL, "secret", makeReq())).rejects.toMatchObject({
      statusCode: 409,
      message: BLOCKED_MESSAGE,
    });
    expect(NotificationService.createNotification).toHaveBeenCalledTimes(1);
  });

  it("replaces an abandoned session when the old device is offline and idle", async () => {
    mockActiveSessions([
      liveSession({ lastUsedAt: new Date(Date.now() - 2 * 60 * 60 * 1000) }),
    ]);

    const result = await AuthService.login(EMAIL, "secret", makeReq());

    expect(result.accessToken).toBeTruthy();
    expect(NotificationService.createNotification).not.toHaveBeenCalled();
    expect(RefreshTokenModel.updateMany).toHaveBeenCalledWith(
      { userId: "6b0008da81edb0f9fcc25fdc", active: true },
      { $set: { active: false, isRevoked: true } },
    );
    expect(RefreshTokenModel.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "6b0008da81edb0f9fcc25fdc",
        active: true,
      }),
    );
  });

  it("blocks the loser of a simultaneous login race", async () => {
    mockActiveSessions([]);
    RefreshTokenModel.create.mockRejectedValue({ code: 11000 });

    await expect(AuthService.login(EMAIL, "secret", makeReq())).rejects.toMatchObject({
      statusCode: 409,
      message: BLOCKED_MESSAGE,
    });
    expect(NotificationService.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ type: "login_attempt" }),
    );
  });
});
