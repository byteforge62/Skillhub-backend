const UserModel = require("../models/UserModel");
const UserSettings = require("../models/UserSettingsModel");
const RedisService = require("../services/RedisService");
const { sendVerificationOTP } = require("../services/EmailService");
const AuthService = require("../services/AuthService");

jest.mock("../models/UserModel", () => ({
  findOne: jest.fn(),
  create: jest.fn(),
  deleteOne: jest.fn(),
}));
jest.mock("../models/UserSettingsModel", () => ({
  create: jest.fn(),
  deleteOne: jest.fn(),
}));
jest.mock("../models/RefreshTokenModel", () => ({
  create: jest.fn(),
  deleteMany: jest.fn(),
  findById: jest.fn(),
}));
jest.mock("../services/RedisService", () => ({
  storeEmailVerificationOTP: jest.fn(),
  deleteEmailVerificationOTP: jest.fn(),
  clearEmailVerificationAttempts: jest.fn(),
  getEmailVerificationOTP: jest.fn(),
}));
jest.mock("../services/EmailService", () => ({
  sendVerificationOTP: jest.fn(),
  sendPasswordResetOTP: jest.fn(),
}));
jest.mock("../utils/password", () => ({
  hashPassword: jest.fn(async () => "hashed-password"),
  comparePassword: jest.fn(),
}));
jest.mock("bcrypt", () => ({ genSalt: jest.fn(async () => "salt") }));

const payload = {
  fullname: "Rollback Learner",
  email: "rollback@example.com",
  password: "Skillhub@2026",
};

const createdUser = {
  _id: "user-rollback-1",
  email: payload.email,
  fullname: payload.fullname,
  isEmailVerified: false,
};

describe("registration rollback", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    UserModel.findOne.mockResolvedValue(null);
    UserModel.create.mockResolvedValue(createdUser);
    UserModel.deleteOne.mockResolvedValue({ deletedCount: 1 });
    UserSettings.create.mockResolvedValue({ userId: createdUser._id });
    UserSettings.deleteOne.mockResolvedValue({ deletedCount: 1 });
    RedisService.storeEmailVerificationOTP.mockResolvedValue(undefined);
    RedisService.deleteEmailVerificationOTP.mockResolvedValue(1);
    RedisService.clearEmailVerificationAttempts.mockResolvedValue(1);
  });

  it("removes the half-created account when the verification email fails", async () => {
    const sendError = new Error(
      "Unable to send verification email. Please try again later.",
    );
    sendVerificationOTP.mockRejectedValue(sendError);

    await expect(AuthService.register(payload)).rejects.toBe(sendError);

    expect(UserSettings.deleteOne).toHaveBeenCalledWith({
      userId: createdUser._id,
    });
    expect(UserModel.deleteOne).toHaveBeenCalledWith({ _id: createdUser._id });
    expect(RedisService.deleteEmailVerificationOTP).toHaveBeenCalledWith(
      createdUser._id,
    );
    expect(RedisService.clearEmailVerificationAttempts).toHaveBeenCalledWith(
      createdUser._id,
    );
  });

  it("rolls back when the verification code cannot be stored", async () => {
    const redisError = new Error("Redis unavailable");
    RedisService.storeEmailVerificationOTP.mockRejectedValue(redisError);

    await expect(AuthService.register(payload)).rejects.toBe(redisError);

    expect(UserSettings.create).not.toHaveBeenCalled();
    expect(sendVerificationOTP).not.toHaveBeenCalled();
    expect(UserSettings.deleteOne).toHaveBeenCalledWith({
      userId: createdUser._id,
    });
    expect(UserModel.deleteOne).toHaveBeenCalledWith({ _id: createdUser._id });
  });

  it("keeps the account when the whole signup succeeds", async () => {
    sendVerificationOTP.mockResolvedValue(undefined);

    await expect(AuthService.register(payload)).resolves.toEqual({
      email: payload.email,
      isEmailVerified: false,
    });

    expect(UserModel.create).toHaveBeenCalledTimes(1);
    expect(UserSettings.create).toHaveBeenCalledWith({
      userId: createdUser._id,
    });
    expect(UserModel.deleteOne).not.toHaveBeenCalled();
    expect(UserSettings.deleteOne).not.toHaveBeenCalled();
  });

  it("still rejects a duplicate address without creating or deleting anything", async () => {
    UserModel.findOne.mockResolvedValue({ _id: "existing", email: payload.email });

    await expect(AuthService.register(payload)).rejects.toMatchObject({
      statusCode: 400,
      message: "Email already registered. Please login instead.",
    });

    expect(UserModel.create).not.toHaveBeenCalled();
    expect(UserModel.deleteOne).not.toHaveBeenCalled();
    expect(sendVerificationOTP).not.toHaveBeenCalled();
  });

  it("leaves no orphan when the email fails on a retried registration", async () => {
    sendVerificationOTP.mockRejectedValueOnce(new Error("provider down"));

    await expect(AuthService.register(payload)).rejects.toThrow("provider down");

    UserModel.findOne.mockResolvedValue(null);
    sendVerificationOTP.mockResolvedValue(undefined);

    await expect(AuthService.register(payload)).resolves.toEqual({
      email: payload.email,
      isEmailVerified: false,
    });

    expect(UserModel.deleteOne).toHaveBeenCalledTimes(1);
    expect(UserModel.create).toHaveBeenCalledTimes(2);
  });
});
