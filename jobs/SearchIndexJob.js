const logger = require("../config/logger");
const { indexPending } = require("../services/SearchIndexService");

/**
 * Backfills and refreshes the vector index.
 *
 * Creates and updates already index synchronously (best-effort); this worker
 * catches everything else — records that existed before the feature, text that
 * changed while the provider was down, and a provider or model switch that
 * invalidates every stored vector.
 *
 * Runs are idempotent upserts, so no lock is needed: two instances doing the
 * same batch write the same values.
 */

const intervalMs = () =>
  Number(process.env.SEARCH_INDEX_INTERVAL_MS) || 30 * 60 * 1000;

const batchSize = () =>
  Number(process.env.SEARCH_INDEX_BATCH_SIZE) || 25;

const startDelayMs = () =>
  Number(process.env.SEARCH_INDEX_START_DELAY_MS) || 45 * 1000;

let startTimer = null;
let intervalTimer = null;
let running = false;

const runOnce = async ({ limit, force = false } = {}) => {
  if (running) {
    logger.info("Search indexing already running; skipping this tick");
    return null;
  }

  running = true;

  try {
    const summary = await indexPending({
      limit: limit || batchSize(),
      force,
    });

    if (summary.indexed > 0) {
      logger.info(
        `Search index: ${summary.indexed} embedded (${summary.provider}/${summary.model}), ${summary.queued - summary.indexed} queued`,
      );
    }

    return summary;
  } catch (error) {
    logger.error(`Search indexing failed: ${error.message}`);
    return null;
  } finally {
    running = false;
  }
};

const tick = () => {
  runOnce().catch((error) => {
    logger.error(`Search index tick failed: ${error.message}`);
  });
};

const start = () => {
  if (intervalTimer || startTimer) return;

  if (process.env.SEARCH_INDEX_ENABLED === "false") {
    logger.info("Search indexing worker disabled by SEARCH_INDEX_ENABLED");
    return;
  }

  const every = intervalMs();

  startTimer = setTimeout(() => {
    startTimer = null;
    tick();
  }, startDelayMs());

  intervalTimer = setInterval(tick, every);

  logger.info(
    `Search indexing scheduled every ${Math.round(every / 60000)} min, batches of ${batchSize()}`,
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
};
