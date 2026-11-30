const Redis = require("ioredis");

/**
 * Redis client.
 *
 * Managed providers (Render Key Value, Upstash, Heroku) hand out a single
 * connection string instead of separate host/port/password fields, so a URL is
 * preferred when present and the discrete variables used locally are the
 * fallback. `rediss://` enables TLS automatically; REDIS_TLS=true forces it for
 * a url-less external endpoint.
 */
const connectionString =
  process.env.REDIS_URL ||
  process.env.REDIS_ENDPOINT ||
  process.env.RENDER_REDIS_URL ||
  "";

const useTlsFromUrl = /^rediss:\/\//i.test(connectionString);
const forceTls =
  !useTlsFromUrl && String(process.env.REDIS_TLS || "").toLowerCase() === "true";

const connectionTarget = (() => {
  if (!connectionString) {
    return `${process.env.REDIS_HOST || "127.0.0.1"}:${Number(process.env.REDIS_PORT) || 6379}`;
  }

  try {
    const url = new URL(connectionString);
    return `${url.hostname}:${url.port || 6379}`;
  } catch {
    return "configured url";
  }
})();

const sharedOptions = {
  // A failed command should surface as an error instead of holding the request
  // open until the connection comes back.
  maxRetriesPerRequest: 3,
  connectTimeout: 10_000,
  enableReadyCheck: true,
  retryStrategy: (times) => Math.min(times * 200, 3_000),
  ...(forceTls ? { tls: {} } : {}),
};

if (!connectionString && !process.env.REDIS_HOST) {
  console.warn(
    "⚠️  Redis is not configured (set REDIS_URL or REDIS_HOST); OTP and login-throttle storage will fail.",
  );
}

const redis = connectionString
  ? new Redis(connectionString, sharedOptions)
  : new Redis({
      host: process.env.REDIS_HOST,
      port: Number(process.env.REDIS_PORT) || 6379,
      password: process.env.REDIS_PASSWORD || undefined,
      ...sharedOptions,
    });

redis.on("connect", () => {
  console.log(
    `✅ Redis Connected (${connectionTarget}, tls=${useTlsFromUrl || forceTls})`,
  );
});

redis.on("ready", () => {
  console.log("🚀 Redis Ready");
});

redis.on("error", (err) => {
  console.error("❌ Redis Error:", err.message);
});

module.exports = redis;
