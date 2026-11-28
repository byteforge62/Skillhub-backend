const CourseModel = require("../models/CoursesModel");
const ResourceModel = require("../models/ResourcesModel");
const SearchIndexModel = require("../models/SearchIndexModel");

const EmbeddingService = require("./EmbeddingService");
const logger = require("../config/logger");

/**
 * Builds and refreshes the vector index for courses and resources.
 *
 * Indexing is best-effort: a create or update must succeed even when the
 * embedding provider is slow or down, because the background job will pick the
 * record up on its next pass.
 */

const MAX_TEXT_CHARS = 4000;
const SOURCE_LIMIT = 1000;
const DEFAULT_BATCH = 25;

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return "";
  }
};

const buildCourseText = (course) =>
  [
    course.title,
    course.description,
    course.overview,
    Array.isArray(course.tags) ? course.tags.join(" ") : "",
    course.level,
    course.language,
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, MAX_TEXT_CHARS);

const buildResourceText = (resource) =>
  [
    resource.title,
    resource.description,
    resource.type,
    Array.isArray(resource.tags) ? resource.tags.join(" ") : "",
    hostOf(resource.url),
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, MAX_TEXT_CHARS);

const upsertEntry = async ({ kind, docId, text }) => {
  const { vector, provider, model } = await EmbeddingService.embedText(text);
  const textHash = EmbeddingService.hashText(text);

  await SearchIndexModel.findOneAndUpdate(
    { kind, docId },
    { $set: { text, textHash, embedding: vector, provider, model } },
    { upsert: true, new: true },
  );

  return { provider, model };
};

const loadCourse = async (course) => {
  if (course && course.title) return course;
  return CourseModel.findById(course).select("title description overview tags level language").lean();
};

const loadResource = async (resource) => {
  if (resource && resource.title) return resource;
  return ResourceModel.findById(resource).select("title description type tags url").lean();
};

const indexCourse = async (course) => {
  const doc = await loadCourse(course);

  if (!doc?._id) return null;

  const text = buildCourseText(doc);

  return upsertEntry({ kind: "course", docId: doc._id, text });
};

const indexResource = async (resource) => {
  const doc = await loadResource(resource);

  if (!doc?._id) return null;

  const text = buildResourceText(doc);

  return upsertEntry({ kind: "resource", docId: doc._id, text });
};

/** Never lets indexing break the request that triggered it. */
const safeIndex = async (promise, label) => {
  try {
    return await promise;
  } catch (error) {
    logger.warn(`Search indexing skipped for ${label}: ${error.message}`);
    return null;
  }
};

/**
 * Walks the source collections and indexes anything missing, changed, or
 * embedded with a different provider/model. `force` re-embeds regardless of
 * the text hash, which is what a deliberate rebuild uses.
 */
const indexPending = async ({ limit = DEFAULT_BATCH, force = false } = {}) => {
  const { provider, model } = EmbeddingService.activeProvider();

  const [courses, resources] = await Promise.all([
    CourseModel.find({}).select("title description overview tags level language").limit(SOURCE_LIMIT).lean(),
    ResourceModel.find({}).select("title description type tags url").limit(SOURCE_LIMIT).lean(),
  ]);

  const existing = await SearchIndexModel.find({
    $or: [
      { kind: "course", docId: { $in: courses.map((course) => course._id) } },
      { kind: "resource", docId: { $in: resources.map((resource) => resource._id) } },
    ],
  })
    .select("kind docId textHash provider model")
    .lean();

  const indexByKey = new Map(
    existing.map((row) => [`${row.kind}:${String(row.docId)}`, row]),
  );

  const pending = [];

  const consider = (kind, doc, text) => {
    const row = indexByKey.get(`${kind}:${String(doc._id)}`);
    const textHash = EmbeddingService.hashText(text);

    const changed =
      force ||
      !row ||
      row.textHash !== textHash ||
      row.provider !== provider ||
      row.model !== model;

    if (changed) pending.push({ kind, docId: doc._id, text });
  };

  courses.forEach((course) => consider("course", course, buildCourseText(course)));
  resources.forEach((resource) =>
    consider("resource", resource, buildResourceText(resource)),
  );

  const batch = pending.slice(0, limit);
  const vectors = await EmbeddingService.embedMany(batch.map((item) => item.text));

  await Promise.all(
    batch.map((item, index) => {
      const { vector, provider: usedProvider, model: usedModel } = vectors[index];

      return SearchIndexModel.findOneAndUpdate(
        { kind: item.kind, docId: item.docId },
        {
          $set: {
            text: item.text,
            textHash: EmbeddingService.hashText(item.text),
            embedding: vector,
            provider: usedProvider,
            model: usedModel,
          },
        },
        { upsert: true },
      );
    }),
  );

  return {
    scanned: courses.length + resources.length,
    queued: pending.length,
    indexed: batch.length,
    provider,
    model,
  };
};

const removeEntry = async (kind, docId) => {
  await SearchIndexModel.deleteOne({ kind, docId });
};

module.exports = {
  buildCourseText,
  buildResourceText,
  indexCourse,
  indexResource,
  indexPending,
  safeIndex,
  removeEntry,
};
