const ResourceModel = require("../models/ResourcesModel");
const SearchIndexModel = require("../models/SearchIndexModel");

const EmbeddingService = require("./EmbeddingService");
const SemanticSearchService = require("./SemanticSearchService");

/**
 * The check an author runs before publishing: is this exact URL already in the
 * library, and is the topic already covered?
 *
 * The URL answer is exact after normalisation (scheme, host case, `www.`,
 * trailing slash, fragment and tracking parameters are ignored). The topic
 * answer is cosine similarity against the same vector index search uses.
 */

const MAX_COMPARISONS = 2000;
const MAX_RESULTS = 8;
const TRACKING_PARAMS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "fbclid",
  "gclid",
  "mc_cid",
  "mc_eid",
  "ref",
  "source",
];

/** Scheme-less key so an http and an https copy of a page compare equal. */
const normalizeUrlKey = (rawUrl) => {
  try {
    const url = new URL(String(rawUrl || "").trim());

    if (!/^https?:$/.test(url.protocol)) return null;

    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const port =
      (url.protocol === "http:" && url.port === "80") ||
      (url.protocol === "https:" && url.port === "443")
        ? ""
        : url.port;

    TRACKING_PARAMS.forEach((param) => url.searchParams.delete(param));

    const params = [...url.searchParams.entries()].sort(([left], [right]) =>
      left.localeCompare(right),
    );
    const search = new URLSearchParams(params).toString();
    const path = url.pathname.replace(/\/+$/, "");

    return `${host}${port ? `:${port}` : ""}${path}${search ? `?${search}` : ""}`;
  } catch {
    return null;
  }
};

const resolveThreshold = (provider) => {
  const configured = Number(process.env.DUPLICATE_THRESHOLD);

  if (Number.isFinite(configured) && configured > 0) return configured;

  return provider === EmbeddingService.LOCAL_PROVIDER ? 0.62 : 0.82;
};

const findExactUrlMatch = async (url, excludeId) => {
  const key = normalizeUrlKey(url);

  if (!key) return null;

  const resources = await ResourceModel.find({})
    .select("title url createdAt")
    .limit(5000)
    .lean();

  const match = resources.find((resource) => {
    if (excludeId && String(resource._id) === String(excludeId)) return false;
    return normalizeUrlKey(resource.url) === key;
  });

  if (!match) return null;

  return {
    id: String(match._id),
    title: match.title,
    url: match.url,
    createdAt: match.createdAt || null,
  };
};

const findDuplicates = async ({
  url,
  title,
  description,
  type,
  excludeId,
} = {}) => {
  const exactUrlMatch = url ? await findExactUrlMatch(url, excludeId) : null;

  const queryText = [title, description, type].filter(Boolean).join("\n").trim();

  let similar = [];
  let provider = null;
  let threshold = null;

  if (queryText.length >= 3) {
    const embedding = await EmbeddingService.embedText(queryText);
    provider = embedding.provider;
    threshold = resolveThreshold(provider);

    await SemanticSearchService.ensureIndexed(provider, embedding.model, null);

    const rows = await SearchIndexModel.find({
      provider,
      model: embedding.model,
    })
      .select("kind docId embedding")
      .limit(MAX_COMPARISONS)
      .lean();

    const candidates = excludeId
      ? rows.filter((row) => String(row.docId) !== String(excludeId))
      : rows;

    const ranked = SemanticSearchService.rankVectors(embedding.vector, candidates, {
      limit: MAX_RESULTS,
      minScore: threshold,
    });

    similar = await SemanticSearchService.hydrateResults(ranked);
  }

  return {
    exactUrlMatch,
    similar,
    provider,
    threshold,
    isDuplicate: Boolean(exactUrlMatch) || similar.length > 0,
  };
};

module.exports = {
  findDuplicates,
  normalizeUrlKey,
  resolveThreshold,
};
