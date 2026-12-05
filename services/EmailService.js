const { Resend } = require("resend");

const AppError = require("../utils/AppError");
const {
  verificationEmail,
  passwordResetEmail,
} = require("../utils/emailTemplates");

// Built on first send so a missing RESEND_API_KEY is a clear request-time
// error instead of a crash while the app (or a test) is being imported.
let resendClient = null;
const getResend = () => {
  if (!resendClient) {
    if (!process.env.RESEND_API_KEY) {
      throw new AppError(
        "Email delivery is not configured. Set RESEND_API_KEY.",
        500,
      );
    }
    resendClient = new Resend(process.env.RESEND_API_KEY);
  }
  return resendClient;
};

const send = async (email, message, failureMessage) => {
  try {
    const result = await getResend().emails.send({
      from: process.env.EMAIL_FROM,
      to: email,
      subject: message.subject,
      html: message.html,
      text: message.text,
    });

    // Resend reports some failures in the response body instead of throwing.
    if (result && result.error) {
      throw new Error(result.error.message || "Resend rejected the email");
    }
  } catch (error) {
    console.error("RESEND ERROR:", error);
    throw new AppError(failureMessage, 500);
  }
};

const sendVerificationOTP = async (email, fullname, otp) => {
  await send(
    email,
    verificationEmail({ fullname, otp }),
    "Unable to send verification email. Please try again later.",
  );
};

const sendPasswordResetOTP = async (email, fullname, otp) => {
  await send(
    email,
    passwordResetEmail({ fullname, otp }),
    "Unable to send password reset email. Please try again later.",
  );
};

module.exports = {
  sendVerificationOTP,
  sendPasswordResetOTP,
};
