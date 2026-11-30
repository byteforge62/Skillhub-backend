const UserModel = require("../models/UserModel");
const RedisService = require("../services/RedisService");
const AuthService = require("../services/AuthService");
const { hashOTP } = require("../utils/otp");

jest.mock("../models/UserModel", () => ({
  findOne: jest.fn(),
}));
jest.mock("../models/UserSettingsModel", () => ({
  create: jest.fn(),
}));
jest.mock("../models/RefreshTokenModel", () => ({
  create: jest.fn(),
  deleteMany: jest.fn(),
}));
jest.mock("../services/RedisService", () => ({
  getEmailVerificationOTP: jest.fn(),
  storeEmailVerificationOTP: jest.fn(),
  deleteEmailVerificationOTP: jest.fn(),
  incrementEmailVerificationAttempts: jest.fn(),
  clearEmailVerificationAttempts: jest.fn(),
}));
jest.mock("../services/EmailService", () => ({
  sendVerificationOTP: jest.fn(),
  sendPasswordResetOTP: jest.fn(),
}));

const EMAIL = "learner@example.com";
const CORRECT_OTP = "123456";
const WRONG_OTP = "654321";

const makeUser = () => ({
  _id: "user-1",
  email: EMAIL,
  fullname: "Learner",
  isEmailVerified: false,
  save: jest.fn().mockResolvedValue(undefined),
});

describe("email verification OTP attempt cap", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    UserModel.findOne.mockResolvedValue(makeUser());
    RedisService.deleteEmailVerificationOTP.mockResolvedValue(1);
    RedisService.clearEmailVerificationAttempts.mockResolvedValue(1);
  });

  it("counts a wrong guess without burning the code while under the cap", async () => {
    RedisService.getEmailVerificationOTP.mockResolvedValue(hashOTP(CORRECT_OTP));
    RedisService.incrementEmailVerificationAttempts.mockResolvedValue(1);

    await expect(
      AuthService.verifyEmail({ email: EMAIL, otp: WRONG_OTP }),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: "Invalid verification OTP.",
    });

    expect(RedisService.incrementEmailVerificationAttempts).toHaveBeenCalledWith(
      "user-1",
    );
    expect(RedisService.deleteEmailVerificationOTP).not.toHaveBeenCalled();
  });

  it("deletes the stored code and resets the counter at the attempt cap", async () => {
    RedisService.getEmailVerificationOTP.mockResolvedValue(hashOTP(CORRECT_OTP));
    RedisService.incrementEmailVerificationAttempts.mockResolvedValue(
      AuthService.MAX_EMAIL_VERIFICATION_ATTEMPTS,
    );

    await expect(
      AuthService.verifyEmail({ email: EMAIL, otp: WRONG_OTP }),
    ).rejects.toMatchObject({
      statusCode: 400,
      message:
        "Too many invalid verification attempts. Please request a new OTP.",
    });

    expect(RedisService.deleteEmailVerificationOTP).toHaveBeenCalledWith(
      "user-1",
    );
    expect(RedisService.clearEmailVerificationAttempts).toHaveBeenCalledWith(
      "user-1",
    );
  });

  it("still counts guesses past the cap so a burned code cannot be reused", async () => {
    RedisService.getEmailVerificationOTP.mockResolvedValue(hashOTP(CORRECT_OTP));
    RedisService.incrementEmailVerificationAttempts.mockResolvedValue(
      AuthService.MAX_EMAIL_VERIFICATION_ATTEMPTS + 1,
    );

    await expect(
      AuthService.verifyEmail({ email: EMAIL, otp: WRONG_OTP }),
    ).rejects.toMatchObject({ statusCode: 400 });

    expect(RedisService.deleteEmailVerificationOTP).toHaveBeenCalledWith(
      "user-1",
    );
  });

  it("clears the attempt counter when the correct code verifies", async () => {
    const user = makeUser();
    UserModel.findOne.mockResolvedValue(user);
    RedisService.getEmailVerificationOTP.mockResolvedValue(hashOTP(CORRECT_OTP));

    await expect(
      AuthService.verifyEmail({ email: EMAIL, otp: CORRECT_OTP }),
    ).resolves.toEqual({ email: EMAIL, isEmailVerified: true });

    expect(user.isEmailVerified).toBe(true);
    expect(user.save).toHaveBeenCalled();
    expect(RedisService.incrementEmailVerificationAttempts).not.toHaveBeenCalled();
    expect(RedisService.deleteEmailVerificationOTP).toHaveBeenCalledWith("user-1");
    expect(RedisService.clearEmailVerificationAttempts).toHaveBeenCalledWith(
      "user-1",
    );
  });

  it("does not count guesses when no code is stored", async () => {
    RedisService.getEmailVerificationOTP.mockResolvedValue(null);

    await expect(
      AuthService.verifyEmail({ email: EMAIL, otp: CORRECT_OTP }),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: "Verification OTP has expired. Please request a new OTP.",
    });

    expect(RedisService.incrementEmailVerificationAttempts).not.toHaveBeenCalled();
  });

  it("resets the attempt budget when a new code is issued", async () => {
    const user = makeUser();
    const query = Promise.resolve(user);
    query.select = jest.fn(() => query);
    UserModel.findOne.mockReturnValue(query);

    await AuthService.resendVerificationOTP({ email: EMAIL });

    expect(RedisService.storeEmailVerificationOTP).toHaveBeenCalledWith(
      "user-1",
      expect.any(String),
    );
    expect(RedisService.clearEmailVerificationAttempts).toHaveBeenCalledWith(
      "user-1",
    );
  });
});
