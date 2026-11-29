/**
 * Fixed-window rate limiter for Socket.IO handlers.
 *
 * express-rate-limit only guards HTTP routes, so socket writes need the same
 * policy in a transport-neutral shape: a window and a maximum per key. Keys are
 * user ids, not socket ids, so opening extra sockets does not reset the budget.
 */
const createSocketRateLimiter = ({ windowMs, max, now = Date.now }) => {
  if (!Number.isFinite(windowMs) || windowMs <= 0) {
    throw new Error("windowMs must be a positive number");
  }

  if (!Number.isFinite(max) || max <= 0) {
    throw new Error("max must be a positive number");
  }

  const buckets = new Map();

  const prune = (current) => {
    if (buckets.size < 1000) return;

    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= current) buckets.delete(key);
    }
  };

  const consume = (key) => {
    const current = now();
    prune(current);

    let bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= current) {
      bucket = { count: 0, resetAt: current + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;

    if (bucket.count > max) {
      return {
        allowed: false,
        retryAfterMs: Math.max(0, bucket.resetAt - current),
      };
    }

    return { allowed: true, remaining: max - bucket.count };
  };

  const reset = (key) => buckets.delete(key);

  return { consume, reset, size: () => buckets.size };
};

module.exports = { createSocketRateLimiter };
