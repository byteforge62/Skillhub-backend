const { createSocketRateLimiter } = require("../utils/socketRateLimiter");

const clock = (start = 0) => {
  let current = start;
  return {
    now: () => current,
    advance: (ms) => {
      current += ms;
    },
  };
};

describe("createSocketRateLimiter", () => {
  it("allows up to the limit inside a window, then rejects with a retry hint", () => {
    const time = clock();
    const limiter = createSocketRateLimiter({
      windowMs: 1000,
      max: 3,
      now: time.now,
    });

    expect(limiter.consume("user-1").allowed).toBe(true);
    expect(limiter.consume("user-1").allowed).toBe(true);
    expect(limiter.consume("user-1").allowed).toBe(true);

    const rejected = limiter.consume("user-1");
    expect(rejected.allowed).toBe(false);
    expect(rejected.retryAfterMs).toBe(1000);

    time.advance(400);
    expect(limiter.consume("user-1").retryAfterMs).toBe(600);
  });

  it("resets once the window has elapsed", () => {
    const time = clock();
    const limiter = createSocketRateLimiter({ windowMs: 1000, max: 1, now: time.now });

    expect(limiter.consume("user-1").allowed).toBe(true);
    expect(limiter.consume("user-1").allowed).toBe(false);

    time.advance(1000);
    expect(limiter.consume("user-1").allowed).toBe(true);
  });

  it("counts each user separately, so extra sockets share one budget per user", () => {
    const time = clock();
    const limiter = createSocketRateLimiter({ windowMs: 1000, max: 1, now: time.now });

    expect(limiter.consume("user-1").allowed).toBe(true);
    expect(limiter.consume("user-2").allowed).toBe(true);
    expect(limiter.consume("user-1").allowed).toBe(false);
    expect(limiter.consume("user-2").allowed).toBe(false);
  });

  it("prunes expired buckets once the map grows", () => {
    const time = clock();
    const limiter = createSocketRateLimiter({ windowMs: 1000, max: 5, now: time.now });

    for (let index = 0; index < 1000; index += 1) {
      limiter.consume(`user-${index}`);
    }

    expect(limiter.size()).toBe(1000);

    time.advance(1500);
    limiter.consume("new-user");

    expect(limiter.size()).toBe(1);
  });

  it("rejects an unusable window or maximum", () => {
    expect(() => createSocketRateLimiter({ windowMs: 0, max: 10 })).toThrow(
      /windowMs/,
    );
    expect(() => createSocketRateLimiter({ windowMs: 1000, max: 0 })).toThrow(
      /max/,
    );
  });
});
