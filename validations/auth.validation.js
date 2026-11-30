const { z } = require("zod");

const passwordRule = z
  .string({
    required_error: "Password is required",
  })
  .min(8, "Password must be at least 8 characters")
  .max(64, "Password cannot exceed 64 characters")
  .regex(
    /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&]).+$/,
    "Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character.",
  );

const otpRule = z
  .string({
    required_error: "OTP is required",
  })
  .trim()
  .length(6, "OTP must be exactly 6 digits")
  .regex(/^\d+$/, "OTP must contain only numbers");

const emailRule = z
  .string({
    required_error: "Email is required",
  })
  .trim()
  .email("Please provide a valid email address")
  .toLowerCase();

const registerSchema = z.object({
  body: z.object({
    fullname: z
      .string({
        required_error: "Full name is required",
      })
      .trim()
      .min(3, "Full name must be at least 3 characters")
      .max(100, "Full name cannot exceed 100 characters"),
    email: emailRule,
    password: passwordRule,
  }),
});

const loginSchema = z.object({
  body: z.object({
    email: emailRule,
    password: z
      .string({
        required_error: "Password is required",
      })
      .min(8, "Password must be at least 8 characters"),
  }),
});

const verifyEmailSchema = z.object({
  body: z.object({
    email: emailRule,
    otp: otpRule,
  }),
  params: z.object({}),
  query: z.object({}),
});

const resendVerificationSchema = z.object({
  body: z.object({
    email: emailRule,
  }),
  params: z.object({}),
  query: z.object({}),
});

const forgotPasswordSchema = z.object({
  body: z.object({
    email: emailRule,
  }),
});

const verifyResetOtpSchema = z.object({
  body: z.object({
    email: emailRule,
    otp: otpRule,
  }),
});

const resetPasswordSchema = z.object({
  body: z.object({
    email: emailRule,
    otp: otpRule,
    newPassword: passwordRule,
  }),
});

module.exports = {
  registerSchema,
  loginSchema,
  verifyEmailSchema,
  resendVerificationSchema,
  forgotPasswordSchema,
  verifyResetOtpSchema,
  resetPasswordSchema,
};
