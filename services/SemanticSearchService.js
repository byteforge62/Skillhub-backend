const CourseModel = require("../models/CoursesModel");
const ResourceModel = require("../models/ResourcesModel");
const SearchIndexModel = require("../models/SearchIndexModel");

const EmbeddingService = require("./EmbeddingService");
const SearchIndexService = require("./SearchIndexService");

/**
 * Cosine search over the vector index.
 *
 * MongoDB in this deployment has no vector index, so the comparison runs in
 * Node over a capped candidate set. That is exact and fine at catalogue scale;
 * the candidates cap documents the point at which an Atlas vector index should
 * replace it.
 */

const MAX_CANDIDATES = 2000;
const DEFAULT_LIMIT = 10;
const LAZY_INDEX_BATCH = 50;

const defaultMinScore = (provider) =>
  provider === EmbeddingService.LOCAL_PROVIDER ? 0.12 : 0.25;

const resolveMinScore = (provider) => {
  const configured = Number(process.env.SEARCH_MIN_SCORE);

  return Number.isFinite(configured) && configured >= 0
    ? configured
    : defaultMinScore(provider);
};

const rankVectors = (queryVector, entries, { limit = DEFAULT_LIMIT, minScore = 0 } = {}) =>
  entries
    // A vector of another size belongs to another model; comparing it would
    // silently score 0 and pollute the results.
    .filter(
      (entry) =>
        Array.isArray(entry.embedding) &&
        entry.embedding.length === queryVector.length,
    )
    .map((entry) => ({
      kind: entry.kind,
      docId: entry.docId,
      score: EmbeddingService.cosineSimilarity(queryVector, entry.embedding),
    }))
    .filter((entry) => Number.isFinite(entry.score) && entry.score >= minScore)
    .sort((left, right) => right.score - left.score)
    .slice(0, limit);

const categoryNameOf = (category) =>
  typeof category === "object" && category !== null ? category.name : category;

/** Loads the display records for the ranked ids, preserving rank order. */
const hydrateResults = async (ranked) => {
  if (ranked.length === 0) return [];

  const courseIds = ranked.filter((entry) => entry.kind === "course").map((entry) => entry.docId);
  const resourceIds = ranked.filter((entry) => entry.kind === "resource").map((entry) => entry.docId);

  const [courses, resources] = await Promise.all([
    CourseModel.find({ _id: { $in: courseIds }, status: "published" })
      .select("title description level duration price thumbnail imageUrl category tags")
      .populate("category", "name")
      .lean(),
    ResourceModel.find({ _id: { $in: resourceIds } })
      .select("title description type url thumbnail pricing estimatedMinutes category tags")
      .lean(),
  ]);

  const courseById = new Map(courses.map((course) => [String(course._id), course]));
  const resourceById = new Map(resources.map((resource) => [String(resource._id), resource]));

  return ranked
    .map((entry) => {
      const id = String(entry.docId);
      const doc =
        entry.kind === "course" ? courseById.get(id) : resourceById.get(id);

      if (!doc) return null;

      const base = {
        kind: entry.kind,
        id,
        title: doc.title,
        description: (doc.description || "").slice(0, 240),
        score: Number(entry.score.toFixed(4)),
        thumbnail: doc.thumbnail || doc.imageUrl || null,
        category: categoryNameOf(doc.category) || null,
        tags: Array.isArray(doc.tags) ? doc.tags.slice(0, 6) : [],
        url: null,
        meta: {},
      };

      if (entry.kind === "course") {
        base.meta = {
          level: doc.level || null,
          durationMinutes: doc.duration ?? null,
          price: doc.price ?? 0,
        };
      } else {
        base.url = doc.url || null;
        base.meta = {
          type: doc.type || null,
          pricing: doc.pricing ?? null,
          estimatedMinutes: doc.estimatedMinutes ?? null,
        };
      }

      return base;
    })
    .filter(Boolean);
};

const escapeRegex = (value) =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Splits the query into a few literal tokens for keyword matching. */
const queryTokens = (query) =>
  String(query || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6);

/**
 * Keyword filter over title, tags, description and overview. Each token must
 * appear somewhere, so "react hooks" matches a title "React hooks basics"
 * even when the embedding misses it.
 */
const keywordFilter = (query) => {
  const tokens = queryTokens(query);

  if (tokens.length === 0) return null;

  const clauses = tokens.map((token) => {
    const pattern = new RegExp(escapeRegex(token), "i");

    return {
      $or: [
        { title: pattern },
        { tags: pattern },
        { description: pattern },
        { overview: pattern },
      ],
    };
  });

  return { $and: clauses };
};

/** Higher score for a title hit, then tags, then description. */
const keywordScore = (doc, query) => {
  const phrase = String(query || "").trim().toLowerCase();
  const tokens = queryTokens(phrase);
  const title = String(doc.title || "").toLowerCase();
  const tags = (Array.isArray(doc.tags) ? doc.tags : []).map((tag) =>
    String(tag).toLowerCase(),
  );
  const description = `${doc.description || ""} ${doc.overview || ""}`.toLowerCase();

  if (phrase && title.includes(phrase)) return 1;
  if (phrase && tags.some((tag) => tag.includes(phrase))) return 0.95;

  const titleHits = tokens.filter((token) => title.includes(token)).length;
  if (titleHits > 0) return Math.min(0.92, 0.75 + titleHits * 0.08);

  if (tags.some((tag) => tokens.some((token) => tag.includes(token)))) return 0.88;
  if (phrase && description.includes(phrase)) return 0.82;

  return 0.7;
};

/** Direct keyword matches from the source collections. */
const keywordSearch = async ({ query, type = "all", limit = DEFAULT_LIMIT }) => {
  const filter = keywordFilter(query);

  if (!filter) return [];

  const lookups = [];

  if (type === "all" || type === "course") {
    lookups.push(
      CourseModel.find({ status: "published", ...filter })
        .select("_id title tags description overview")
        .limit(limit * 2)
        .lean()
        .then((rows) =>
          rows.map((row) => ({
            kind: "course",
            docId: row._id,
            score: keywordScore(row, query),
          })),
        ),
    );
  }

  if (type === "all" || type === "resource") {
    lookups.push(
      ResourceModel.find(filter)
        .select("_id title tags description")
        .limit(limit * 2)
        .lean()
        .then((rows) =>
          rows.map((row) => ({
            kind: "resource",
            docId: row._id,
            score: keywordScore(row, query),
          })),
        ),
    );
  }

  const groups = await Promise.all(lookups);

  return groups.flat();
};

/** Merges vector matches and keyword matches, keeping the best score per doc. */
const mergeRanked = (semanticRanked, keywordRanked, limit) => {
  const merged = new Map();

  const add = (entry) => {
    const key = `${entry.kind}:${String(entry.docId)}`;
    const existing = merged.get(key);

    merged.set(key, {
      kind: entry.kind,
      docId: entry.docId,
      score: existing ? Math.max(existing.score, entry.score) : entry.score,
    });
  };

  semanticRanked.forEach(add);
  keywordRanked.forEach(add);

  return [...merged.values()]
    .sort((left, right) => right.score - left.score)
    .slice(0, limit);
};

/** First search after a cold start indexes a slice so results are not empty. */
const ensureIndexed = async (provider, model, kind) => {
  const count = await SearchIndexModel.countDocuments({
    provider,
    model,
    ...(kind ? { kind } : {}),
  });

  if (count > 0) return false;

  await SearchIndexService.indexPending({ limit: LAZY_INDEX_BATCH });

  return true;
};

const search = async ({ query, type = "all", limit = DEFAULT_LIMIT } = {}) => {
  let semantic = null;

  try {
    const { vector, provider, model } = await EmbeddingService.embedText(query);

    const indexedNow = await ensureIndexed(
      provider,
      model,
      type === "all" ? null : type,
    );

    const rows = await SearchIndexModel.find({
      provider,
      model,
      ...(type === "all" ? {} : { kind: type }),
    })
      .select("kind docId embedding")
      .limit(MAX_CANDIDATES)
      .lean();

    const ranked = rankVectors(vector, rows, {
      limit,
      minScore: resolveMinScore(provider),
    });

    semantic = {
      ranked,
      provider,
      model,
      candidates: rows.length,
      indexedNow,
      minScore: resolveMinScore(provider),
    };
  } catch {
    semantic = null;
  }

  let keywordRanked = [];

  try {
    keywordRanked = await keywordSearch({ query, type, limit });
  } catch {
    keywordRanked = [];
  }

  const ranked = mergeRanked(semantic?.ranked ?? [], keywordRanked, limit);
  const results = await hydrateResults(ranked);

  return {
    query,
    type,
    provider: semantic?.provider ?? "keyword",
    model: semantic?.model ?? null,
    candidates: semantic?.candidates ?? 0,
    indexedNow: semantic?.indexedNow ?? false,
    minScore: semantic?.minScore ?? null,
    keywordMatches: keywordRanked.length,
    results,
  };
};

module.exports = {
  search,
  rankVectors,
  hydrateResults,
  ensureIndexed,
  resolveMinScore,
  keywordSearch,
  mergeRanked,
};
