const mongoose = require("mongoose");
const UserModel = require("../models/UserModel");
const {
  verifyRefreshToken,
  generateAccessToken,
  generateRefreshToken,
  hashRefreshToken,
} = require("../utils/jwt");
const UserSettings = require("../models/UserSettingsModel");
const RefreshTokenModel = require("../models/RefreshTokenModel");
const { hashPassword, comparePassword } = require("../utils/password");
const { verifyOTP, generateOTP, hashOTP } = require("../utils/otp");
const { sendVerificationOTP, sendPasswordResetOTP } = require("./EmailService");
const RedisService = require("../services/RedisService");
const bcrypt = require("bcrypt");
const AppError = require("../utils/AppError");
const logger = require("../config/logger");
const NotificationService = require("./NotificationService");
const { recordActivityDay } = require("./StreakService");
const { isUserOnline, disconnectOtherDeviceSockets } = require("../socket");

// Wrong guesses allowed against a single stored code before it is burned.
const MAX_EMAIL_VERIFICATION_ATTEMPTS = 5;

const SINGLE_DEVICE_BLOCKED_MESSAGE =
  "Another device is already logged in with this account. Kindly try again later.";
const SINGLE_DEVICE_IDLE_TIMEOUT_MS = 20 * 60 * 1000;
const LOGIN_BLOCKED_NOTIFICATION =
  "Someone tried to sign in to your account from another device. The login was blocked because you are already signed in on this device.";

// Keep the whole user-agent up to a safe limit. Cutting a long user-agent in
// the middle of its browser tokens would hide a browser change from the
// device check.
const deviceInfoFrom = (req) =>
  String(req?.headers?.["user-agent"] || "Unknown Device").slice(0, 200);

// One device is one IP address. Proxy chains add commas, IPv4-mapped IPv6
// addresses carry a `::ffff:` prefix, and localhost arrives as `::1`.
const normalizeIp = (value) => {
  const first = String(value || "").split(",")[0].trim();
  if (!first) return "";
  if (first === "::1") return "127.0.0.1";
  return first.startsWith("::ffff:") ? first.slice(7) : first;
};

const ipFrom = (req) =>
  normalizeIp(
    req?.ip ||
      req?.headers?.["x-forwarded-for"] ||
      req?.socket?.remoteAddress ||
      "",
  );

// A browser update changes only the version numbers in the user-agent, so the
// device part of a user-agent is the text with all numbers removed. A new
// Chrome version on the same computer keeps the same device part, while a
// phone and a laptop on one Wi-Fi still have different parts.
const deviceSignature = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/[0-9._-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// A session counts as the same device only when the IP address and the
// device part of the user-agent both match. Two devices on one Wi-Fi share an
// IP, so the user-agent check keeps the single-device rule working on shared
// networks, and a browser update does not lock the owner out.
const isSameDevice = (session, ipAddress, deviceInfo) => {
  const sessionIp = normalizeIp(session?.ipAddress);
  const ipMatches = Boolean(ipAddress) && Boolean(sessionIp) && sessionIp === ipAddress;
  const currentDevice = deviceSignature(deviceInfo);
  const deviceMatches =
    Boolean(currentDevice) && deviceSignature(session?.deviceInfo) === currentDevice;
  return ipMatches && deviceMatches;
};

const idleTimeoutMs = () => {
  const value = Number(process.env.SINGLE_DEVICE_IDLE_TIMEOUT_MS);
  return Number.isFinite(value) && value > 0
    ? value
    : SINGLE_DEVICE_IDLE_TIMEOUT_MS;
};

// A session counts as live while it is not revoked or expired and either the
// account has an open socket or the session was used recently. This keeps a
// closed browser from locking the owner out forever.
const isSessionLive = (session, online, now) => {
  if (!session || session.isRevoked) return false;
  if (session.expiresAt && new Date(session.expiresAt).getTime() <= now.getTime()) {
    return false;
  }
  if (online) return true;

  const lastUsed = new Date(
    session.lastUsedAt || session.updatedAt || session.createdAt || 0,
  ).getTime();
  return lastUsed >= now.getTime() - idleTimeoutMs();
};

const login = async (email, password, req) => {
  const normalizedEmail = email.trim().toLowerCase();
  // Find user
  const foundUser = await UserModel.findOne({
    email: normalizedEmail,
  }).select("+password");

  if (!foundUser) {
    throw new AppError("User not found", 404);
  }

  if (!foundUser.isEmailVerified) {
    throw new AppError("Please verify your email before logging in.", 403);
  }
  // Compare password
  const isMatch = await comparePassword(password, foundUser.password);
  if (!isMatch) {
    throw new AppError("Invalid Email or Password", 400);
  }
  const now = new Date();
  const deviceInfo = deviceInfoFrom(req);
  const ipAddress = ipFrom(req);

  // One account, one live device. Verify the password first, so a stranger
  // cannot spam the owner with login-attempt notifications.
  const activeSessions = await RefreshTokenModel.find({
    userId: foundUser._id,
    active: true,
  }).lean();
  const online = isUserOnline(foundUser._id);

  const blockLogin = async () => {
    try {
      await NotificationService.createNotification({
        userId: foundUser._id,
        type: "login_attempt",
        message: LOGIN_BLOCKED_NOTIFICATION,
        data: { deviceInfo, ipAddress },
      });
    } catch (error) {
      logger.error(
        `Login-attempt notification failed for user ${foundUser._id}: ${error.message}`,
      );
    }

    throw new AppError(SINGLE_DEVICE_BLOCKED_MESSAGE, 409);
  };

  const liveOtherDevice = activeSessions.some(
    (session) =>
      isSessionLive(session, online, now) &&
      !isSameDevice(session, ipAddress, deviceInfo),
  );

  if (liveOtherDevice) {
    return blockLogin();
  }

  // Release abandoned session flags before the new session is written.
  await RefreshTokenModel.updateMany(
    { userId: foundUser._id, active: true },
    { $set: { active: false, isRevoked: true } },
  );

  // A login creates a session row and a refresh token bound to it. The refresh
  // token is hashed before storage; the plain value only ever lives in the
  // httpOnly cookie.
  // Generate Session ID
  const sessionId = new mongoose.Types.ObjectId();
  const accessToken = generateAccessToken(foundUser, sessionId);

  // Generate Refresh Token
  const refreshToken = generateRefreshToken({
    userId: foundUser._id,
    sessionId,
    tokenVersion: foundUser.tokenVersion,
  });

  // Hash Refresh Token
  const hashedRefreshToken = hashRefreshToken(refreshToken);

  // Create Session
  try {
    await RefreshTokenModel.create({
      _id: sessionId,
      userId: foundUser._id,
      tokenHash: hashedRefreshToken,
      active: true,
      lastUsedAt: now,
      expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
      deviceInfo,
      ipAddress,
    });
  } catch (error) {
    // The partial unique index rejected a second device that raced this one.
    if (error?.code === 11000) {
      return blockLogin();
    }
    throw error;
  }

  // Older sessions from before this rule (or any other leftover) stop working.
  await RefreshTokenModel.updateMany(
    { userId: foundUser._id, _id: { $ne: sessionId } },
    { $set: { isRevoked: true, active: false } },
  );

  // The sign-in day feeds the dashboard streak dots. A tracking failure must
  // never block a valid login.
  try {
    await recordActivityDay(foundUser._id, now);
  } catch (error) {
    logger.error(
      `Streak tracking failed for user ${foundUser._id}: ${error.message}`,
    );
  }

  return {
    accessToken,
    refreshToken,
    user: {
      id: foundUser._id,
      fullname: foundUser.fullname,
      email: foundUser.email,
      role: foundUser.role,
      avatar: foundUser.avatar,
    },
  };
};

const logout = async (refreshToken) => {
  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch (error) {
    throw new AppError("Invalid refresh token", 401);
  }

  const session = await RefreshTokenModel.findById(payload.sessionId);
  if (!session) {
    throw new AppError("Session not found", 404);
  }

  await session.deleteOne();
  return;
};

const register = async (userData) => {
  const email = userData.email.trim().toLowerCase();

  const existingUser = await UserModel.findOne({ email });
  if (existingUser) {
    throw new AppError("Email already registered. Please login instead.", 400);
  }

  const salt = await bcrypt.genSalt(10);
  const hashedPassword = await hashPassword(userData.password, salt);

  const otp = generateOTP();
  const hashedOTP = hashOTP(otp);

  const newUser = await UserModel.create({
    ...userData,
    email,
    password: hashedPassword,
    isEmailVerified: false,
  });

  // The account only exists if the whole signup completes. If storing the code
  // or sending the mail fails, undo the user and its settings so the address is
  // not left blocked by an unusable, unverified account.
  try {
    await RedisService.storeEmailVerificationOTP(
      newUser._id.toString(),
      hashedOTP,
    );
    await UserSettings.create({
      userId: newUser._id,
    });
    await sendVerificationOTP(newUser.email, newUser.fullname, otp);
  } catch (error) {
    const cleanup = await Promise.allSettled([
      UserSettings.deleteOne({ userId: newUser._id }),
      UserModel.deleteOne({ _id: newUser._id }),
      RedisService.deleteEmailVerificationOTP(newUser._id.toString()),
      RedisService.clearEmailVerificationAttempts(newUser._id.toString()),
    ]);

    const failed = cleanup.filter((result) => result.status === "rejected");
    if (failed.length > 0) {
      logger.error(
        `Registration rollback incomplete for user ${newUser._id}: ${failed
          .map((result) => result.reason?.message ?? String(result.reason))
          .join("; ")}`,
      );
    }

    throw error;
  }

  return {
    email: newUser.email,
    isEmailVerified: newUser.isEmailVerified,
  };
};

const verifyEmail = async ({ email, otp }) => {
  const normalizedEmail = email.trim().toLowerCase();

  const user = await UserModel.findOne({ email: normalizedEmail });
  if (!user) {
    throw new AppError("User not found", 404);
  }

  if (user.isEmailVerified) {
    throw new AppError("Email is already verified", 400);
  }

  const storedOTP = await RedisService.getEmailVerificationOTP(
    user._id.toString(),
  );
  if (!storedOTP) {
    throw new AppError(
      "Verification OTP has expired. Please request a new OTP.",
      400,
    );
  }

  const isValidOTP = verifyOTP(otp, storedOTP);
  if (!isValidOTP) {
    const attempts = await RedisService.incrementEmailVerificationAttempts(
      user._id.toString(),
    );

    // Burn the code at the cap so the remaining digits cannot be guessed, and
    // force a fresh code instead of letting the same one stay attackable.
    if (attempts >= MAX_EMAIL_VERIFICATION_ATTEMPTS) {
      await RedisService.deleteEmailVerificationOTP(user._id.toString());
      await RedisService.clearEmailVerificationAttempts(user._id.toString());

      throw new AppError(
        "Too many invalid verification attempts. Please request a new OTP.",
        400,
      );
    }

    throw new AppError("Invalid verification OTP.", 400);
  }

  user.isEmailVerified = true;
  await user.save();
  await RedisService.deleteEmailVerificationOTP(user._id.toString());
  await RedisService.clearEmailVerificationAttempts(user._id.toString());

  return {
    email: user.email,
    isEmailVerified: true,
  };
};

const resendVerificationOTP = async ({ email }) => {
  const normalizedEmail = email.trim().toLowerCase();

  const user = await UserModel.findOne({
    email: normalizedEmail,
  }).select("+emailVerificationOtp +emailVerificationExpires");
  if (!user) {
    throw new AppError("User not found.", 404);
  }

  if (user.isEmailVerified) {
    throw new AppError("Email is already verified.", 400);
  }

  const otp = generateOTP();
  const hashedOTP = hashOTP(otp);

  await RedisService.storeEmailVerificationOTP(user._id.toString(), hashedOTP);
  // A new code starts with a clean attempt budget.
  await RedisService.clearEmailVerificationAttempts(user._id.toString());
  await sendVerificationOTP(user.email, user.fullname, otp);

  return {
    email: user.email,
  };
};

const forgotPassword = async ({ email }) => {
  const normalizedEmail = email.trim().toLowerCase();

  const user = await UserModel.findOne({
    email: normalizedEmail,
  });
  if (!user) {
    throw new AppError("User not found.", 404);
  }
  if (!user.isEmailVerified) {
    throw new AppError("Please verify your email first.", 400);
  }

  const otp = generateOTP();
  const hashedOTP = hashOTP(otp);

  await RedisService.storePasswordResetOTP(user._id.toString(), hashedOTP);
  await sendPasswordResetOTP(user.email, user.fullname, otp);
  return {
    email: user.email,
  };
};

const verifyResetOTP = async ({ email, otp }) => {
  const normalizedEmail = email.trim().toLowerCase();

  const user = await UserModel.findOne({
    email: normalizedEmail,
  });

  if (!user) {
    throw new AppError("User not found", 404);
  }

  const storedOTP = await RedisService.getPasswordResetOTP(user._id.toString());
  if (!storedOTP) {
    throw new AppError(
      "Password reset OTP has expired. Please request a new OTP.",
      400,
    );
  }

  const isValidOTP = verifyOTP(otp, storedOTP);
  if (!isValidOTP) {
    throw new AppError("Invalid password reset OTP.", 400);
  }

  return {
    email: user.email,
    verified: true,
  };
};

const resetPassword = async ({ email, otp, newPassword }) => {
  const normalizedEmail = email.trim().toLowerCase();

  const user = await UserModel.findOne({
    email: normalizedEmail,
  }).select("+password");

  if (!user) {
    throw new AppError("User not found.", 404);
  }

  const storedOTP = await RedisService.getPasswordResetOTP(user._id.toString());

  if (!storedOTP) {
    throw new AppError(
      "Password reset OTP has expired. Please request a new OTP.",
      400,
    );
  }

  const isValidOTP = verifyOTP(otp, storedOTP);

  if (!isValidOTP) {
    throw new AppError("Invalid password reset OTP.", 400);
  }

  const isSamePassword = await comparePassword(newPassword, user.password);

  if (isSamePassword) {
    throw new AppError(
      "New password must be different from the current password.",
      400,
    );
  }

  user.password = await hashPassword(newPassword);
  // Bump the version and drop every session. Either alone would log the user
  // out everywhere; doing both covers a refresh token that is already in flight.
  user.tokenVersion++;

  await user.save();

  await RefreshTokenModel.deleteMany({
    userId: user._id,
  });

  await RedisService.deletePasswordResetOTP(user._id.toString());

  return {
    changedAt: new Date().toISOString(),
  };
};

const refreshAccessToken = async (refreshToken) => {
  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch (error) {
    throw new AppError("Invalid or expired refresh token.", 401);
  }

  // Find Session
  const session = await RefreshTokenModel.findById(payload.sessionId).select(
    "+tokenHash",
  );
  if (!session) {
    throw new AppError("Session not found.", 401);
  }
  if (session.isRevoked) {
    throw new AppError("Session has been revoked.", 401);
  }
  if (session.expiresAt < new Date()) {
    throw new AppError("Refresh token expired.", 401);
  }

  // Compare Hash
  // Rejecting a hash mismatch is what makes a stolen-but-revoked token useless.
  const hashedIncomingToken = hashRefreshToken(refreshToken);
  if (hashedIncomingToken !== session.tokenHash) {
    throw new AppError("Invalid refresh token.", 401);
  }

  // Find User
  const user = await UserModel.findById(payload.userId);
  if (!user) {
    throw new AppError("User not found.", 404);
  }

  if (payload.tokenVersion !== user.tokenVersion) {
    throw new AppError("Your session has expired, Please login again.", 401);
  }

  // Update Session Activity
  session.lastUsedAt = new Date();
  await session.save();
  // Generate New Access Token
  const accessToken = generateAccessToken(user, session._id);

  return {
    accessToken,
  };
};

const changePassword = async (
  userId,
  authenticatedUserId,
  currentPassword,
  newPassword,
) => {
  // User can only change their own password
  if (userId !== authenticatedUserId) {
    throw new AppError(
      "Unauthorized: You can only change your own password",
      403,
    );
  }

  if (!currentPassword || !newPassword) {
    throw new AppError("Current password and new password are required", 400);
  }

  if (newPassword.length < 8) {
    throw new AppError("New password must be at least 8 characters long", 400);
  }

  const user = await UserModel.findById(userId).select("+password");
  if (!user) {
    throw new AppError("User not found", 404);
  }

  const isMatch = await comparePassword(currentPassword, user.password);
  if (!isMatch) {
    throw new AppError("Current password is incorrect", 400);
  }

  const isSamePassword = await comparePassword(newPassword, user.password);
  if (isSamePassword) {
    throw new AppError(
      "New password must be different from the current password",
      400,
    );
  }

  user.password = await hashPassword(newPassword);
  user.tokenVersion++;

  await user.save();

  await RefreshTokenModel.deleteMany({ userId: user._id });
  return {
    changedAt: new Date().toISOString(),
  };
};

// The verified access token names this device's session. The refresh cookie is
// only a fallback for older access tokens that carry no session id.
const resolveCurrentSessionId = (sessionId, refreshToken) => {
  if (sessionId) return String(sessionId);
  if (!refreshToken) return null;

  try {
    const payload = verifyRefreshToken(refreshToken);
    return payload.sessionId ? String(payload.sessionId) : null;
  } catch (error) {
    return null;
  }
};

const logoutOtherDevices = async ({ userId, sessionId, refreshToken } = {}) => {
  const currentSessionId = resolveCurrentSessionId(sessionId, refreshToken);

  if (!currentSessionId || !mongoose.Types.ObjectId.isValid(currentSessionId)) {
    throw new AppError(
      "Could not find your session. Sign in again, then try once more.",
      400,
    );
  }

  const currentSession = await RefreshTokenModel.findById(currentSessionId).select(
    "userId active isRevoked",
  );
  if (!currentSession) {
    throw new AppError("Session not found", 404);
  }
  if (currentSession.isRevoked) {
    throw new AppError("Session has been revoked", 401);
  }
  if (String(currentSession.userId) !== String(userId)) {
    throw new AppError("Unauthorized", 403);
  }

  // Remove every session except this one. This device keeps its access token,
  // its refresh cookie and its socket.
  const result = await RefreshTokenModel.deleteMany({
    userId: currentSession.userId,
    _id: { $ne: currentSession._id },
  });

  // This device is now the only session, so it holds the active slot and a new
  // device can sign in as soon as this device ends its session.
  if (!currentSession.active) {
    await RefreshTokenModel.updateOne(
      { _id: currentSession._id },
      { $set: { active: true } },
    );
  }

  // End the other devices' open sockets now, before they retry. The current
  // device keeps its socket because its session was not deleted.
  disconnectOtherDeviceSockets?.(currentSession.userId, currentSession._id);

  return {
    revokedCount: result?.deletedCount ?? 0,
  };
};

module.exports = {
  MAX_EMAIL_VERIFICATION_ATTEMPTS,
  login,
  register,
  changePassword,
  verifyEmail,
  resendVerificationOTP,
  refreshAccessToken,
  logout,
  logoutOtherDevices,
  forgotPassword,
  verifyResetOTP,
  resetPassword,
};
