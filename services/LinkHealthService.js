const ResourceModel = require("../models/ResourcesModel");

const AppError = require("../utils/AppError");
const safeFetch = require("../utils/safeFetch");
const NotificationService = require("./NotificationService");

/**
 * Link health for the resource library.
 *
 * Every resource points at a URL somebody else controls, so the only honest
 * source of truth is a periodic request. `probeUrl` answers what a single URL
 * is doing right now; `sweepResources` walks the records that are unchecked or
 * stale and writes the answer back.
 */

const LINK_STATUS = Object.freeze({
  UNCHECKED: "unchecked",
  OK: "ok",
  BROKEN: "broken",
  RESTRICTED: "restricted",
  UNREACHABLE: "unreachable",
});

const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_BATCH_SIZE = 50;
const DEFAULT_STALE_HOURS = 24;
const DEFAULT_CONCURRENCY = 3;

const classifyStatus = (statusCode) => {
  if (!statusCode || statusCode < 200) return LINK_STATUS.UNREACHABLE;
  // A 5xx is the host's problem and may clear up on the next sweep, so it is
  // reported as unreachable rather than broken.
  if (statusCode >= 500) return LINK_STATUS.UNREACHABLE;
  if ([401, 403, 429, 451].includes(statusCode)) return LINK_STATUS.RESTRICTED;
  if (statusCode >= 400) return LINK_STATUS.BROKEN;

  return LINK_STATUS.OK;
};

const describeStatus = (statusCode) => {
  if ([401, 403].includes(statusCode)) {
    return `The host refused the check (HTTP ${statusCode})`;
  }

  if (statusCode === 429) {
    return "The host rate limited the check (HTTP 429)";
  }

  if (statusCode === 451) {
    return "The host reports the page as unavailable (HTTP 451)";
  }

  if (statusCode >= 500) {
    return `The host returned a server error (HTTP ${statusCode})`;
  }

  return `The link answered with HTTP ${statusCode}`;
};

const describeError = (error) => {
  if (error instanceof AppError) {
    return error.message.slice(0, 200);
  }

  const code = error?.code || "";
  const message = String(error?.message || "");

  if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
    return "Domain could not be resolved";
  }

  if (code === "ECONNREFUSED") return "Connection refused";
  if (code === "ECONNRESET") return "Connection reset by the host";
  if (code === "ECONNABORTED" || code === "ETIMEDOUT" || code === "ERR_CANCELED") {
    return "Request timed out";
  }

  if (/too many redirects/i.test(message)) return "Too many redirects";
  if (/certificate|self signed|tls/i.test(message)) {
    return "The host's HTTPS certificate could not be verified";
  }

  return "The link could not be reached";
};

/**
 * One URL. HEAD first because it is cheap; some hosts answer HEAD with 403 or
 * 405 while serving GET normally, so a failed HEAD is retried as a ranged GET
 * before the link is called broken.
 */
const probeUrl = async (rawUrl, { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) => {
  const checkedAt = new Date();

  try {
    let response = await safeFetch(rawUrl, {
      method: "HEAD",
      timeoutMs,
      maxBytes: 2048,
    });

    if (response.status >= 400) {
      response = await safeFetch(rawUrl, {
        method: "GET",
        headers: { Range: "bytes=0-2047" },
        timeoutMs,
        maxBytes: 4096,
      });
    }

    const status = classifyStatus(response.status);

    return {
      status,
      statusCode: response.status || null,
      error: status === LINK_STATUS.OK ? null : describeStatus(response.status),
      checkedAt,
    };
  } catch (error) {
    return {
      status: LINK_STATUS.UNREACHABLE,
      statusCode: null,
      error: describeError(error),
      checkedAt,
    };
  }
};

const checkResource = async (resource, options = {}) => {
  const previousStatus = resource.linkStatus;
  const result = await probeUrl(resource.url, options);

  await ResourceModel.updateOne(
    { _id: resource._id },
    {
      $set: {
        linkStatus: result.status,
        linkStatusCode: result.statusCode,
        linkCheckedAt: result.checkedAt,
        linkError: result.error,
      },
    },
  );

  // Tell the submitter when their link newly breaks, not on every sweep while
  // it stays broken.
  if (
    result.status === LINK_STATUS.BROKEN &&
    previousStatus !== LINK_STATUS.BROKEN &&
    resource.createdBy
  ) {
    try {
      await NotificationService.createNotification({
        userId: resource.createdBy,
        type: "resource_link_broken",
        message: `“${resource.title}” no longer opens (HTTP ${result.statusCode})`,
        link: "/resources",
        data: {
          resourceId: String(resource._id),
          url: resource.url,
          statusCode: result.statusCode,
        },
      });
    } catch (error) {
      console.error("Link health notification error:", error.message);
    }
  }

  return { ...result, resourceId: resource._id, url: resource.url };
};

/**
 * Targets the resources whose status is unknown or older than `staleAfterHours`.
 * Ordering by `linkCheckedAt` keeps the never-checked records first.
 */
const buildSweepFilter = ({ force = false, staleAfterHours = DEFAULT_STALE_HOURS } = {}) => {
  if (force) return {};

  const cutoff = new Date(Date.now() - staleAfterHours * 60 * 60 * 1000);

  return {
    $or: [
      { linkStatus: { $in: [null, LINK_STATUS.UNCHECKED] } },
      { linkCheckedAt: null },
      { linkCheckedAt: { $lt: cutoff } },
    ],
  };
};

const sweepResources = async ({
  limit = DEFAULT_BATCH_SIZE,
  concurrency = DEFAULT_CONCURRENCY,
  staleAfterHours = DEFAULT_STALE_HOURS,
  force = false,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) => {
  const resources = await ResourceModel.find(buildSweepFilter({ force, staleAfterHours }))
    .select("_id title url linkStatus createdBy")
    .sort({ linkCheckedAt: 1, createdAt: 1 })
    .limit(limit)
    .lean();

  const queue = resources.slice();
  const results = [];
  let cursor = 0;

  const worker = async () => {
    while (cursor < queue.length) {
      const resource = queue[cursor];
      cursor += 1;

      try {
        results.push(await checkResource(resource, { timeoutMs }));
      } catch (error) {
        results.push({
          resourceId: resource._id,
          url: resource.url,
          status: LINK_STATUS.UNREACHABLE,
          statusCode: null,
          error: describeError(error),
          checkedAt: new Date(),
        });
      }
    }
  };

  const workers = Array.from(
    { length: Math.max(1, Math.min(concurrency, queue.length)) },
    worker,
  );

  await Promise.all(workers);

  const byStatus = {
    ok: 0,
    broken: 0,
    restricted: 0,
    unreachable: 0,
  };

  results.forEach((entry) => {
    if (byStatus[entry.status] !== undefined) byStatus[entry.status] += 1;
  });

  return {
    checked: results.length,
    byStatus,
    brokenLinks: results
      .filter((entry) => entry.status === LINK_STATUS.BROKEN)
      .map((entry) => ({
        resourceId: entry.resourceId,
        url: entry.url,
        statusCode: entry.statusCode,
        error: entry.error,
      })),
    finishedAt: new Date(),
  };
};

const getLinkHealthSummary = async () => {
  const [total, grouped, broken, latest] = await Promise.all([
    ResourceModel.countDocuments({}),
    ResourceModel.aggregate([
      { $group: { _id: { $ifNull: ["$linkStatus", LINK_STATUS.UNCHECKED] }, count: { $sum: 1 } } },
    ]),
    ResourceModel.find({ linkStatus: LINK_STATUS.BROKEN })
      .select("title url linkStatusCode linkCheckedAt linkError")
      .sort({ linkCheckedAt: -1 })
      .limit(20)
      .lean(),
    ResourceModel.findOne({ linkCheckedAt: { $ne: null } })
      .select("linkCheckedAt")
      .sort({ linkCheckedAt: -1 })
      .lean(),
  ]);

  const byStatus = {
    unchecked: 0,
    ok: 0,
    broken: 0,
    restricted: 0,
    unreachable: 0,
  };

  grouped.forEach((row) => {
    byStatus[row._id] = row.count;
  });

  return {
    total,
    byStatus,
    broken,
    lastCheckedAt: latest?.linkCheckedAt || null,
  };
};

module.exports = {
  LINK_STATUS,
  probeUrl,
  checkResource,
  buildSweepFilter,
  sweepResources,
  getLinkHealthSummary,
  classifyStatus,
  describeError,
  DEFAULT_BATCH_SIZE,
  DEFAULT_STALE_HOURS,
};
