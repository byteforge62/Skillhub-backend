const logger = require("../config/logger");
const redis = require("../config/redis");
const {
  sweepResources,
  DEFAULT_BATCH_SIZE,
} = require("../services/LinkHealthService");

/**
 * The link health worker.
 *
 * Runs a sweep of the resource library on an interval, in the API process that
 * already owns the database connection. A short Redis lock means a second API
 * instance does not run the same sweep twice; when Redis is not connected the
 * process still sweeps, guarded only by its own in-memory flag.
 */

const LOCK_KEY = "skillhub:link-health:sweep";
const LOCK_TTL_MS = 30 * 60 * 1000;

const intervalMs = () =>
  Number(process.env.LINK_HEALTH_INTERVAL_MS) || 6 * 60 * 60 * 1000;

const batchSize = () =>
  Number(process.env.LINK_HEALTH_BATCH_SIZE) || DEFAULT_BATCH_SIZE;

const startDelayMs = () =>
  Number(process.env.LINK_HEALTH_START_DELAY_MS) || 30 * 1000;

let startTimer = null;
let intervalTimer = null;
let running = false;

const acquireLock = async () => {
  if (redis.status !== "ready") {
    return { local: true };
  }

  const token = `${process.pid}-${Date.now()}`;

  try {
    const result = await redis.set(LOCK_KEY, token, "PX", LOCK_TTL_MS, "NX");

    return result === "OK" ? { local: false, token } : null;
  } catch (error) {
    logger.warn(`Link health lock unavailable: ${error.message}`);
    return { local: true };
  }
};

const releaseLock = async (lock) => {
  if (!lock || lock.local) return;

  try {
    await redis.eval(
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
      1,
      LOCK_KEY,
      lock.token,
    );
  } catch (error) {
    logger.warn(`Link health lock release failed: ${error.message}`);
  }
};

const runOnce = async ({ force = false, limit } = {}) => {
  if (running) {
    logger.info("Link health sweep already running; skipping this tick");
    return null;
  }

  running = true;
  const lock = await acquireLock();

  if (!lock) {
    running = false;
    logger.info("Link health sweep is owned by another instance");
    return null;
  }

  try {
    const summary = await sweepResources({
      force,
      limit: limit || batchSize(),
    });

    logger.info(
      `Link health sweep: ${summary.checked} checked, ${summary.byStatus.ok} ok, ${summary.byStatus.broken} broken, ${summary.byStatus.restricted} restricted, ${summary.byStatus.unreachable} unreachable`,
    );

    return summary;
  } catch (error) {
    logger.error(`Link health sweep failed: ${error.message}`);
    return null;
  } finally {
    await releaseLock(lock);
    running = false;
  }
};

const tick = () => {
  runOnce().catch((error) => {
    logger.error(`Link health tick failed: ${error.message}`);
  });
};

const start = () => {
  if (intervalTimer || startTimer) return;

  if (process.env.LINK_HEALTH_ENABLED === "false") {
    logger.info("Link health worker disabled by LINK_HEALTH_ENABLED");
    return;
  }

  const every = intervalMs();

  startTimer = setTimeout(() => {
    startTimer = null;
    tick();
  }, startDelayMs());

  intervalTimer = setInterval(tick, every);

  logger.info(
    `Link health worker scheduled every ${Math.round(every / 60000)} min, batches of ${batchSize()}`,
  );
};

const stop = () => {
  if (startTimer) {
    clearTimeout(startTimer);
    startTimer = null;
  }

  if (intervalTimer) {
    clearInterval(intervalTimer);
    intervalTimer = null;
  }
};

module.exports = {
  start,
  stop,
  runOnce,
  LOCK_KEY,
};
