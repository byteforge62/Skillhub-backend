const RefreshTokenModel = require("../models/RefreshTokenModel");
const { disconnectOtherDeviceSockets } = require("../socket");
const { generateRefreshToken } = require("../utils/jwt");
const AuthService = require("../services/AuthService");

jest.mock("../models/UserModel", () => ({}));
jest.mock("../models/UserSettingsModel", () => ({ create: jest.fn() }));
jest.mock("../models/RefreshTokenModel", () => ({
  findById: jest.fn(),
  deleteMany: jest.fn(),
  updateOne: jest.fn(),
}));
jest.mock("../services/RedisService", () => ({}));
jest.mock("../services/EmailService", () => ({
  sendVerificationOTP: jest.fn(),
  sendPasswordResetOTP: jest.fn(),
}));
jest.mock("../services/NotificationService", () => ({
  createNotification: jest.fn(),
}));
jest.mock("../services/StreakService", () => ({
  recordActivityDay: jest.fn(),
}));
jest.mock("../socket", () => ({
  isUserOnline: jest.fn(),
  disconnectOtherDeviceSockets: jest.fn(),
}));
jest.mock("../utils/password", () => ({
  comparePassword: jest.fn(),
  hashPassword: jest.fn(),
}));

const USER_ID = "64b7f0c2a1b2c3d4e5f60718";
const OTHER_USER_ID = "64b7f0c2a1b2c3d4e5f60719";
const CURRENT_SESSION_ID = "64b7f0c2a1b2c3d4e5f6071a";

const makeSession = (overrides = {}) => ({
  _id: CURRENT_SESSION_ID,
  userId: USER_ID,
  active: true,
  isRevoked: false,
  ...overrides,
});

const mockCurrentSession = (session) => {
  RefreshTokenModel.findById.mockReturnValue({
    select: jest.fn().mockResolvedValue(session),
  });
};

describe("logoutOtherDevices", () => {
  beforeAll(() => {
    process.env.ACCESS_TOKEN_SECRET = "test-access-secret";
    process.env.REFRESH_TOKEN_SECRET = "test-refresh-secret";
    process.env.ACCESS_TOKEN_EXPIRES_IN = "15m";
    process.env.REFRESH_TOKEN_EXPIRES_IN = "7d";
  });

  beforeEach(() => {
    jest.clearAllMocks();
    RefreshTokenModel.deleteMany.mockResolvedValue({ deletedCount: 2 });
    RefreshTokenModel.updateOne.mockResolvedValue({ modifiedCount: 1 });
    disconnectOtherDeviceSockets.mockReturnValue(1);
  });

  it("keeps the current session and removes every other session of the account", async () => {
    mockCurrentSession(makeSession());

    await expect(
      AuthService.logoutOtherDevices({
        userId: USER_ID,
        sessionId: CURRENT_SESSION_ID,
        refreshToken: "cookie-token",
      }),
    ).resolves.toEqual({ revokedCount: 2 });

    expect(RefreshTokenModel.findById).toHaveBeenCalledWith(CURRENT_SESSION_ID);
    expect(RefreshTokenModel.deleteMany).toHaveBeenCalledWith({
      userId: USER_ID,
      _id: { $ne: CURRENT_SESSION_ID },
    });
    expect(RefreshTokenModel.updateOne).not.toHaveBeenCalled();
    expect(disconnectOtherDeviceSockets).toHaveBeenCalledWith(
      USER_ID,
      CURRENT_SESSION_ID,
    );
  });

  it("works when the browser sends no refresh cookie", async () => {
    mockCurrentSession(makeSession());

    await expect(
      AuthService.logoutOtherDevices({
        userId: USER_ID,
        sessionId: CURRENT_SESSION_ID,
      }),
    ).resolves.toEqual({ revokedCount: 2 });

    expect(RefreshTokenModel.deleteMany).toHaveBeenCalledWith({
      userId: USER_ID,
      _id: { $ne: CURRENT_SESSION_ID },
    });
  });

  it("falls back to the refresh cookie when the access token has no session id", async () => {
    const refreshToken = generateRefreshToken({
      userId: USER_ID,
      sessionId: CURRENT_SESSION_ID,
      tokenVersion: 0,
    });
    mockCurrentSession(makeSession());

    await expect(
      AuthService.logoutOtherDevices({
        userId: USER_ID,
        sessionId: null,
        refreshToken,
      }),
    ).resolves.toEqual({ revokedCount: 2 });

    expect(RefreshTokenModel.findById).toHaveBeenCalledWith(CURRENT_SESSION_ID);
  });

  it("claims the active slot when the current session was not active", async () => {
    mockCurrentSession(makeSession({ active: false }));

    await AuthService.logoutOtherDevices({
      userId: USER_ID,
      sessionId: CURRENT_SESSION_ID,
    });

    expect(RefreshTokenModel.deleteMany).toHaveBeenCalledWith({
      userId: USER_ID,
      _id: { $ne: CURRENT_SESSION_ID },
    });
    expect(RefreshTokenModel.updateOne).toHaveBeenCalledWith(
      { _id: CURRENT_SESSION_ID },
      { $set: { active: true } },
    );
  });

  it("rejects when it cannot tell which session is current", async () => {
    await expect(
      AuthService.logoutOtherDevices({ userId: USER_ID }),
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      AuthService.logoutOtherDevices({
        userId: USER_ID,
        sessionId: null,
        refreshToken: "not-a-token",
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      AuthService.logoutOtherDevices({ userId: USER_ID, sessionId: "session-1" }),
    ).rejects.toMatchObject({ statusCode: 400 });

    expect(RefreshTokenModel.deleteMany).not.toHaveBeenCalled();
    expect(disconnectOtherDeviceSockets).not.toHaveBeenCalled();
  });

  it("rejects a session that belongs to another account", async () => {
    mockCurrentSession(makeSession({ userId: OTHER_USER_ID }));

    await expect(
      AuthService.logoutOtherDevices({
        userId: USER_ID,
        sessionId: CURRENT_SESSION_ID,
      }),
    ).rejects.toMatchObject({ statusCode: 403 });

    expect(RefreshTokenModel.deleteMany).not.toHaveBeenCalled();
    expect(disconnectOtherDeviceSockets).not.toHaveBeenCalled();
  });

  it("rejects a missing or revoked current session", async () => {
    mockCurrentSession(null);

    await expect(
      AuthService.logoutOtherDevices({
        userId: USER_ID,
        sessionId: CURRENT_SESSION_ID,
      }),
    ).rejects.toMatchObject({ statusCode: 404 });

    mockCurrentSession(makeSession({ isRevoked: true }));

    await expect(
      AuthService.logoutOtherDevices({
        userId: USER_ID,
        sessionId: CURRENT_SESSION_ID,
      }),
    ).rejects.toMatchObject({ statusCode: 401 });

    expect(RefreshTokenModel.deleteMany).not.toHaveBeenCalled();
  });
});
