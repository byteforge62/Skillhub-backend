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
      .select("title description level duration price thumbnail imageUrl category")
      .populate("category", "name")
      .lean(),
    ResourceModel.find({ _id: { $in: resourceIds } })
      .select("title description type url thumbnail pricing estimatedMinutes category")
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

  const results = await hydrateResults(ranked);

  return {
    query,
    type,
    provider,
    model,
    candidates: rows.length,
    indexedNow,
    minScore: resolveMinScore(provider),
    results,
  };
};

module.exports = {
  search,
  rankVectors,
  hydrateResults,
  ensureIndexed,
  resolveMinScore,
  MAX_CANDIDATES,
};
