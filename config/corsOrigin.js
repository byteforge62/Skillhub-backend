/**
 * One CORS policy for the HTTP API and the Socket.IO server.
 *
 * Credentials are required for the refresh cookie, so a wildcard origin is not
 * possible: the exact origin is echoed back when it is allowed.
 */

const DEFAULT_DEV_ORIGINS = ["http://localhost:5173", "http://localhost:3000"];

const LOOPBACK_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

// Comma-separated values let one deployment allow both the production domain
// and a Vercel preview URL. Trailing slashes never match a browser Origin.
const parseOrigins = (value) =>
  String(value || "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);

const configuredOrigins = () => [
  ...parseOrigins(process.env.FRONTEND_URL),
  // Kept so existing deployments that only set CLIENT_URL keep working.
  ...parseOrigins(process.env.CLIENT_URL),
  ...(process.env.NODE_ENV === "production" ? [] : DEFAULT_DEV_ORIGINS),
];

const isAllowedOrigin = (origin) => {
  if (!origin) return true; // server-to-server calls and curl send no Origin

  if (configuredOrigins().includes(origin)) return true;

  // Vite is served from either loopback spelling, and the preview panel uses
  // 127.0.0.1. Both are the same local origin, on any port.
  return process.env.NODE_ENV !== "production" && LOOPBACK_ORIGIN.test(origin);
};

/** Callback-style check shared by Express `cors` and Socket.IO. */
const corsOrigin = (origin, callback) => {
  if (isAllowedOrigin(origin)) {
    callback(null, true);
    return;
  }

  callback(new Error("Not allowed by CORS"));
};

module.exports = { corsOrigin };
