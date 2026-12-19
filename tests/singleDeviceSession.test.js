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
  ipAddress: "10.0.0.5",
  deviceInfo: "Mozilla/5.0 Test Browser",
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

  it("allows a second sign-in from the same IP and replaces the old session", async () => {
    mockActiveSessions([liveSession({ ipAddress: "127.0.0.1" })]);

    const result = await AuthService.login(EMAIL, "secret", makeReq());

    expect(result.accessToken).toBeTruthy();
    expect(NotificationService.createNotification).not.toHaveBeenCalled();
    expect(RefreshTokenModel.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "6b0008da81edb0f9fcc25fdc",
        active: true,
        ipAddress: "127.0.0.1",
      }),
    );
    expect(RefreshTokenModel.updateMany).toHaveBeenCalledWith(
      { userId: "6b0008da81edb0f9fcc25fdc", active: true },
      { $set: { active: false, isRevoked: true } },
    );
  });

  it("blocks a second device on the same IP when the user-agent differs", async () => {
    mockActiveSessions([
      liveSession({
        ipAddress: "127.0.0.1",
        deviceInfo: "Mozilla/5.0 Other Phone Browser",
      }),
    ]);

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

  it("allows the same computer after a browser update changes the user-agent version", async () => {
    mockActiveSessions([
      liveSession({
        ipAddress: "127.0.0.1",
        deviceInfo:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      }),
    ]);
    const req = {
      headers: {
        "user-agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36",
      },
      ip: "127.0.0.1",
      socket: { remoteAddress: "127.0.0.1" },
    };

    const result = await AuthService.login(EMAIL, "secret", req);

    expect(result.accessToken).toBeTruthy();
    expect(NotificationService.createNotification).not.toHaveBeenCalled();
    expect(RefreshTokenModel.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "6b0008da81edb0f9fcc25fdc",
        active: true,
        deviceInfo: req.headers["user-agent"],
      }),
    );
  });

  it("allows the same phone after a mobile browser update changes the user-agent version", async () => {
    mockActiveSessions([
      liveSession({
        ipAddress: "127.0.0.1",
        deviceInfo:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1",
      }),
    ]);
    const req = {
      headers: {
        "user-agent":
          "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1",
      },
      ip: "127.0.0.1",
      socket: { remoteAddress: "127.0.0.1" },
    };

    const result = await AuthService.login(EMAIL, "secret", req);

    expect(result.accessToken).toBeTruthy();
    expect(NotificationService.createNotification).not.toHaveBeenCalled();
  });

  it("blocks a different browser family on the same IP", async () => {
    mockActiveSessions([
      liveSession({
        ipAddress: "127.0.0.1",
        deviceInfo:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0",
      }),
    ]);
    const req = {
      headers: {
        "user-agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
      ip: "127.0.0.1",
      socket: { remoteAddress: "127.0.0.1" },
    };

    await expect(AuthService.login(EMAIL, "secret", req)).rejects.toMatchObject({
      statusCode: 409,
      message: BLOCKED_MESSAGE,
    });
  });

  it("blocks a device on the same IP when the stored session has no user-agent", async () => {
    mockActiveSessions([liveSession({ ipAddress: "127.0.0.1", deviceInfo: "" })]);
    const req = { headers: {}, ip: "127.0.0.1", socket: { remoteAddress: "127.0.0.1" } };

    await expect(AuthService.login(EMAIL, "secret", req)).rejects.toMatchObject({
      statusCode: 409,
      message: BLOCKED_MESSAGE,
    });
  });

  it("treats IPv4-mapped and localhost IPv6 forms as the same IP", async () => {
    mockActiveSessions([
      liveSession({ ipAddress: "::ffff:127.0.0.1" }),
    ]);

    const result = await AuthService.login(EMAIL, "secret", makeReq());

    expect(result.accessToken).toBeTruthy();
    expect(NotificationService.createNotification).not.toHaveBeenCalled();
  });

  it("uses the first proxy address when x-forwarded-for lists several IPs", async () => {
    mockActiveSessions([liveSession({ ipAddress: "203.0.113.9" })]);
    const req = {
      headers: {
        "user-agent": "Mozilla/5.0 Test Browser",
        "x-forwarded-for": "203.0.113.9, 10.0.0.1",
      },
      socket: { remoteAddress: "10.0.0.1" },
    };

    const result = await AuthService.login(EMAIL, "secret", req);

    expect(result.accessToken).toBeTruthy();
    expect(RefreshTokenModel.create).toHaveBeenCalledWith(
      expect.objectContaining({ ipAddress: "203.0.113.9" }),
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
