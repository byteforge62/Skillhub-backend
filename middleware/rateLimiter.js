const rateLimit = require("express-rate-limit");

const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: Number(process.env.AUTH_RATE_LIMIT_MAX) || 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many login attempts. Please try again after 15 minutes.",
    },
});

const registerLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: Number(process.env.AUTH_RATE_LIMIT_MAX) || 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many registration attempts. Please try again later.",
    },
});

const verifyOtpLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    max: Number(process.env.OTP_RATE_LIMIT_MAX) || 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many OTP verification attempts.",
    },
});

const resendOtpLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    max: Number(process.env.RESEND_OTP_RATE_LIMIT_MAX) || 3,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many OTP resend requests.",
    },
});

const forgotPasswordLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    max: Number(process.env.OTP_RATE_LIMIT_MAX) || 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many Forgot password attempts.",
    },
});

const resetPasswordLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    max: Number(process.env.OTP_RATE_LIMIT_MAX) || 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many Reset Password attempts.",
    },
});
// Link previews make the server fetch a URL somebody else chose, so the
// endpoint is capped well below the global limit.
const linkMetadataLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    max: Number(process.env.LINK_METADATA_RATE_LIMIT_MAX) || 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many link previews. Please try again later.",
    },
});

// Study packs spend provider credits on every call, so they are capped harder
// than the read endpoints.
const aiLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    max: Number(process.env.AI_RATE_LIMIT_MAX) || 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many AI requests. Please try again in a few minutes.",
    },
});

// Community posts, comments and likes are cheap to send and expensive to
// clean up, so they get their own budget on top of the global limiter.
const contentLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    max: Number(process.env.CONTENT_RATE_LIMIT_MAX) || 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many posts or comments. Please slow down and try again later.",
    },
});

// External roadmap lookups call roadmap.sh and may fall back to a web search,
// so each client gets a small budget per window.
const externalRoadmapLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    max: Number(process.env.ROADMAP_RATE_LIMIT_MAX) || 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many roadmap lookups. Please try again in a few minutes.",
    },
});

module.exports = {
    loginLimiter,
    registerLimiter,
    verifyOtpLimiter,
    resendOtpLimiter,
    forgotPasswordLimiter,
    resetPasswordLimiter,
    linkMetadataLimiter,
    aiLimiter,
    contentLimiter,
    externalRoadmapLimiter
};