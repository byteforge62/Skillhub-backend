const UserService = require("../services/UserService");
const AuthService = require("../services/AuthService");
const catchAsync = require("../utils/catchAsync");
const ResponseHandler = require("../utils/ResponseHandler");
const AppError = require("../utils/AppError");

// The SPA (Vercel) and the API (Render) are different sites in production, so
// the refresh cookie must be SameSite=None there; browsers reject None unless
// Secure is also set. Locally both run on http://localhost, where None+Secure
// would be dropped, so development stays Lax. The path must match on clear.
const refreshCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
  path: "/",
});

const verifyEmail = catchAsync(async(req,res) => {
  const result = await AuthService.verifyEmail(req.body);
  return ResponseHandler.success(res,"Email verified successfully",result,200);
});

const resendVerificationOTP = catchAsync(async (req,res) => {
  const result = await AuthService.resendVerificationOTP(req.body);
  return ResponseHandler.success(res,"A new verification OTP has been sent to your email.",result,200);
});

const refreshAccessToken = catchAsync(async (req, res) => {
  const refreshToken = req.cookies.refreshToken;
  if (!refreshToken) {
    throw new AppError("Refresh token not found.", 401);
  }

  const result = await AuthService.refreshAccessToken(refreshToken);
  return ResponseHandler.success(res,"Access token refreshed successfully.",result);
});

const AddUser = catchAsync(async (req, res) => {
  const user = await AuthService.register(req.body);
  return ResponseHandler.success(res, "Registration successful,Please verify your email using the OTP sent to your inbox.", user, 201);
});

const GetAllUsers = catchAsync(async (req, res) => {
  const users = await UserService.getAllUsers();
  return ResponseHandler.success(res, "users fetched successfully", users);
});

const GetCurrentUser = catchAsync(async (req, res) => {
  const user = await UserService.getUserById(req.user.id);
  return ResponseHandler.success(res,"Current user fetched successfully",user);
});

const LoginUser = catchAsync(async (req, res) => {
  const { email, password } = req.body;

  const result = await AuthService.login(email, password, req);

  res.cookie("refreshToken", result.refreshToken, {
    ...refreshCookieOptions(),
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  const { refreshToken, ...responseData } = result;

  return ResponseHandler.success(
    res,
    "Logged In Successfully",
    responseData
  );
});

const UpdateUser = catchAsync(async (req, res) => {
  const updatedUser = await UserService.updateUser(
    req.validated.params.id,
    req.validated.body,
    req.user.id,
  );
  return ResponseHandler.success(res, "User updated successfully", updatedUser);
});

const UploadAvatar = catchAsync(async (req, res) => {
  const user = await UserService.uploadAvatar(req.user.id, req.file);
  return ResponseHandler.success(res, "Avatar uploaded successfully", user);
});

const SearchUser = catchAsync(async (req, res) => {
  const users = await UserService.searchUsers(req.validated.query.q);
  return ResponseHandler.success(res,"Users fetched successfully",users);
});

const GetUserById = catchAsync(async (req, res) => {
  const user = await UserService.getPublicProfile(
    req.validated.params.id,
    req.user.id,
    req.user.role,
  );
  return ResponseHandler.success(res, "User fetched successfully", user);
});

const DeleteUser = catchAsync(async (req, res) => {
  const deletedUser = await UserService.deleteUser(req.params.id);
  return ResponseHandler.success(res, "User deleted successfully", deletedUser);
});

const ChangePassword = catchAsync(async (req, res) => {
  await AuthService.changePassword(
    req.params.userId,
    req.user.id,
    req.body.currentPassword,
    req.body.newPassword,
  );

  return ResponseHandler.success(res, "Password changed successfully", {
    changedAt: new Date().toISOString(),
  });
});

const forgotPassword = catchAsync(async (req,res) => {
   const result = await AuthService.forgotPassword(req.body);

   return ResponseHandler.success(res,"Password reset OTP sent successfully.",result);
});

const verifyResetOTP = catchAsync(async (req,res) => {
  const result = await AuthService.verifyResetOTP(req.body);
  return ResponseHandler.success(res,"Password reset OTP verified successfully.",result);
});

const resetPassword = catchAsync(async (req,res) => {
  const result = await AuthService.resetPassword(req.body);
  return ResponseHandler.success(res,"Password has been reset successfully",result);
})

const logout = catchAsync(async (req, res) => {
  const refreshToken = req.cookies.refreshToken;
  if (refreshToken) {
    await AuthService.logout(refreshToken);
  }

  res.clearCookie("refreshToken", refreshCookieOptions());
  return ResponseHandler.success(res,"Logged out successfully.",null);
});

const LogoutOtherDevices = catchAsync(async (req, res) => {
  // The access token names this device's session, so this works even when the
  // browser sends no refresh cookie.
  const result = await AuthService.logoutOtherDevices({
    userId: req.user.id,
    sessionId: req.user.sessionId || null,
    refreshToken: req.cookies?.refreshToken || null,
  });

  const count = result?.revokedCount ?? 0;
  const message =
    count > 0
      ? `Signed out ${count} other session${count === 1 ? "" : "s"}. This device stays signed in.`
      : "No other devices were signed in. This device stays signed in.";

  return ResponseHandler.success(res, message, result);
});


module.exports = {
  verifyEmail,
  resendVerificationOTP,
  AddUser,
  GetAllUsers,
  LoginUser,
  GetUserById,
  UpdateUser,
  UploadAvatar,
  SearchUser,
  DeleteUser,
  ChangePassword,
  refreshAccessToken,
  logout,
  LogoutOtherDevices,
  forgotPassword,
  resetPassword,
  verifyResetOTP,
  GetCurrentUser
};
