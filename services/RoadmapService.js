const safeFetch = require("../utils/safeFetch");
const AppError = require("../utils/AppError");
const CourseModel = require("../models/CoursesModel");
const ResourceModel = require("../models/ResourcesModel");
const LessonSourceService = require("./LessonSourceService");

/**
 * External roadmaps come from roadmap.sh, which publishes its official
 * roadmaps as public JSON. Nothing here needs a key. The catalogue and each
 * roadmap detail are cached in memory so repeated opens do not hammer the
 * source, and every answer carries the source link for attribution.
 *
 * A request can name a topic ("Docker") or a SkillHub course. The words are
 * matched against the roadmap.sh catalogue; when nothing fits, the learner
 * still gets a starter path built from SkillHub courses, shared resources and
 * an open web search for the topic.
 */

const SOURCE_NAME = "roadmap.sh";
const SOURCE_URL = "https://roadmap.sh";
const LIST_URL = `${SOURCE_URL}/api/v1-list-official-roadmaps`;
const detailUrl = (slug) =>
  `${SOURCE_URL}/api/v1-official-roadmap/${encodeURIComponent(slug)}`;

const FETCH_TIMEOUT_MS = 12000;
const CATALOGUE_MAX_BYTES = 400 * 1024;
const DETAIL_MAX_BYTES = 768 * 1024;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_DETAIL_CACHE = 40;
// Resolved answers include the web search fallback and course matches, so they
// get a shorter life than the roadmap itself.
const RESOLVE_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_RESOLVE_CACHE = 100;
const MIN_MATCH_SCORE = 30;
const MAX_MATCHES = 6;
const MAX_COURSES = 4;
const MAX_RESOURCES = 4;
const MAX_READING = 5;
const MAX_TEXT = 140;

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,63}$/;

const TYPE_LABELS = {
  role: "Role",
  skill: "Skill",
  "best-practice": "Best practice",
};

// Words that say nothing about the subject, so they never score a match.
const STOP_WORDS = new Set([
  "a", "an", "the", "and", "or", "for", "of", "to", "in", "on", "with", "from",
  "by", "your", "you", "learn", "learning", "course", "courses", "tutorial",
  "tutorials", "guide", "guides", "roadmap", "roadmaps", "path", "paths",
  "beginner", "beginners", "basic", "basics", "advanced", "modern", "complete",
  "full", "introduction", "intro", "master", "mastering", "using", "build",
  "building", "ship", "people", "who", "that", "this", "its", "how", "what",
  "why", "all", "about", "into", "without", "practical", "hands", "step",
  "steps", "interview", "questions", "free", "best", "top", "new", "can",
  "practice", "practices", "skillhub", "demo", "seed", "developer",
  "developers", "development", "engineer", "engineers", "engineering",
  "programming", "coding",
]);

// Two or three words that name one subject. Read from the raw word list, so
// "System Design" becomes the single token "system-design".
const PHRASES = [
  [["system", "design"], "system-design"],
  [["system", "architecture"], "software-architect"],
  [["software", "architecture"], "software-architect"],
  [["data", "structures", "and", "algorithms"], "datastructures-and-algorithms"],
  [["data", "structures", "algorithms"], "datastructures-and-algorithms"],
  [["data", "structures"], "datastructures-and-algorithms"],
  [["data", "structure"], "datastructures-and-algorithms"],
  [["python", "data", "analysis"], "python-data-analysis"],
  [["web", "development"], "frontend"],
  [["web", "developer"], "frontend"],
  [["web", "dev"], "frontend"],
  [["full", "stack"], "full-stack"],
  [["cyber", "security"], "cyber-security"],
  [["machine", "learning"], "machine-learning"],
  [["data", "science"], "ai-data-scientist"],
  [["data", "analyst"], "data-analyst"],
  [["data", "engineering"], "data-engineer"],
  [["data", "engineer"], "data-engineer"],
  [["power", "bi"], "power-bi"],
  [["business", "analyst"], "bi-analyst"],
  [["product", "management"], "product-manager"],
  [["product", "manager"], "product-manager"],
  [["prompt", "engineering"], "prompt-engineering"],
  [["ai", "agents"], "ai-agents"],
  [["ai", "agent"], "ai-agents"],
  [["react", "native"], "react-native"],
  [["react", "js"], "react"],
  [["node", "js"], "nodejs"],
  [["next", "js"], "nextjs"],
  [["vue", "js"], "vue"],
  [["angular", "js"], "angular"],
  [["api", "design"], "api-design"],
  [["design", "systems"], "design-system"],
  [["design", "system"], "design-system"],
  [["product", "design"], "product-design"],
  [["ux", "design"], "ux-design"],
];

// Everyday names for one subject, mapped to the word roadmap.sh uses.
const TOKEN_ALIASES = {
  js: "javascript",
  ts: "typescript",
  node: "nodejs",
  k8s: "kubernetes",
  ml: "machine-learning",
  dsa: "datastructures-and-algorithms",
  cpp: "cpp",
  "c#": "aspnet-core",
  go: "golang",
  golang: "golang",
  api: "api-design",
  apis: "api-design",
  rest: "api-design",
  restful: "api-design",
  security: "cyber-security",
  cyber: "cyber-security",
  testing: "qa",
  postgres: "postgresql-dba",
  postgresql: "postgresql-dba",
  mongo: "mongodb",
  mongodb: "mongodb",
  graphql: "graphql",
  ui: "product-design",
  ux: "ux-design",
  design: "product-design",
  git: "git-github",
  github: "git-github",
  cloud: "cloud-computing",
  devsecops: "devsecops",
  architecture: "software-architect",
  architect: "software-architect",
  database: "sql",
  databases: "sql",
};

const cache = {
  catalogue: null,
  catalogueAt: 0,
  details: new Map(),
  resolves: new Map(),
};

const clearRoadmapCache = () => {
  cache.catalogue = null;
  cache.catalogueAt = 0;
  cache.details.clear();
  cache.resolves.clear();
};

const resolveCacheKey = ({ topic, courseId, slug }) =>
  JSON.stringify([
    slug ? `slug:${slug}` : `topic:${String(topic || "").toLowerCase()}`,
    courseId ? `course:${String(courseId)}` : "",
  ]);

const readResolveCache = (key) => {
  const entry = cache.resolves.get(key);

  if (!entry) return null;
  if (Date.now() - entry.at >= RESOLVE_CACHE_TTL_MS) {
    cache.resolves.delete(key);
    return null;
  }

  return entry.value;
};

const writeResolveCache = (key, value) => {
  cache.resolves.set(key, { at: Date.now(), value });

  while (cache.resolves.size > MAX_RESOLVE_CACHE) {
    const oldest = cache.resolves.keys().next().value;
    cache.resolves.delete(oldest);
  }
};

const cleanTopicText = (value) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);

const cleanText = (value, limit = MAX_TEXT) =>
  String(value ?? "")
    .replace(/@currentYear@/gi, String(new Date().getFullYear()))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);

const titleCaseSlug = (slug) =>
  String(slug || "")
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

const normalizeText = (value) =>
  String(value ?? "")
    .toLowerCase()
    .replace(/@currentyear@/g, String(new Date().getFullYear()));

const rawWords = (value) =>
  normalizeText(value)
    .split(/[^a-z0-9+#]+/)
    .filter(Boolean);

/** Words of a text as roadmap.sh names them, in order. */
const tokenize = (value) => {
  const words = rawWords(value);
  const tokens = [];
  let index = 0;

  while (index < words.length) {
    const phrase = PHRASES.find(([parts]) =>
      parts.every((part, offset) => words[index + offset] === part),
    );

    if (phrase) {
      tokens.push(phrase[1]);
      index += phrase[0].length;
      continue;
    }

    const word = words[index];
    index += 1;

    if (word.length < 2 || STOP_WORDS.has(word)) continue;

    tokens.push(TOKEN_ALIASES[word] || word);
  }

  return tokens;
};

/**
 * Token weights for a query. A course title counts double, so a course named
 * "TypeScript for People Who Ship" picks TypeScript over a React tag.
 */
const keywordWeights = (parts) => {
  const weights = new Map();

  parts
    .filter((part) => part && part.text && (part.weight ?? 1) > 0)
    .forEach(({ text, weight = 1 }) => {
      tokenize(text).forEach((token) => {
        weights.set(token, Math.max(weights.get(token) || 0, weight));
      });
    });

  return weights;
};

const fetchJson = async (url, maxBytes) => {
  let response;

  try {
    response = await safeFetch(url, {
      headers: { Accept: "application/json" },
      timeoutMs: FETCH_TIMEOUT_MS,
      maxBytes,
    });
  } catch {
    throw new AppError(
      "roadmap.sh could not be reached. Try again in a moment.",
      502,
    );
  }

  if (response.status === 404) {
    throw new AppError("That roadmap was not found on roadmap.sh", 404);
  }

  if (response.status !== 200) {
    throw new AppError(
      `roadmap.sh answered with HTTP ${response.status}`,
      502,
    );
  }

  try {
    return JSON.parse(response.body);
  } catch {
    throw new AppError("roadmap.sh returned an unreadable response", 502);
  }
};

const shapeSummary = (entry) => {
  const slug = String(entry.slug).toLowerCase();
  const type = TYPE_LABELS[entry.type] ? entry.type : "skill";
  const card = cleanText(entry.title?.card, 80);
  const page = cleanText(entry.title?.page, 100);

  return {
    slug,
    title: page || card || titleCaseSlug(slug),
    shortTitle: card || page || titleCaseSlug(slug),
    description: cleanText(entry.description || entry.seo?.description || "", 300),
    type,
    typeLabel: TYPE_LABELS[type],
    url: `${SOURCE_URL}/${slug}`,
  };
};

/** The full roadmap.sh catalogue, cached for six hours. */
const getCatalogue = async () => {
  if (cache.catalogue && Date.now() - cache.catalogueAt < CACHE_TTL_MS) {
    return cache.catalogue;
  }

  const raw = await fetchJson(LIST_URL, CATALOGUE_MAX_BYTES);

  if (!Array.isArray(raw)) {
    throw new AppError("roadmap.sh returned an unreadable catalogue", 502);
  }

  const roadmaps = raw
    .filter(
      (entry) =>
        entry &&
        typeof entry.slug === "string" &&
        SLUG_PATTERN.test(entry.slug.toLowerCase()) &&
        entry.status !== "draft",
    )
    .map(shapeSummary)
    .sort((left, right) => left.title.localeCompare(right.title));

  cache.catalogue = roadmaps;
  cache.catalogueAt = Date.now();

  return roadmaps;
};

const listExternalRoadmaps = async () => {
  const roadmaps = await getCatalogue();

  return {
    source: SOURCE_NAME,
    sourceUrl: SOURCE_URL,
    count: roadmaps.length,
    roadmaps,
  };
};

/** Scores one catalogue entry against weighted keywords. */
const scoreEntry = (entry, weights) => {
  if (!(weights instanceof Map) || weights.size === 0) return 0;

  const slug = entry.slug;
  const slugWords = slug.split("-");
  const title = normalizeText(`${entry.title} ${entry.shortTitle}`);
  const titleWords = new Set(title.split(/[^a-z0-9+#]+/).filter(Boolean));
  const description = normalizeText(entry.description);

  let score = 0;

  weights.forEach((weight, token) => {
    let base = 0;

    if (slug === token) base += 55;
    else if (slugWords.includes(token)) base += 45;
    else if (token.length >= 4 && slug.includes(token)) base += 30;

    if (titleWords.has(token)) base += 22;
    else if (token.length >= 4 && title.includes(token)) base += 10;

    if (token.length >= 4 && description.includes(token)) base += 6;

    score += base * weight;
  });

  return score;
};

const rankRoadmaps = (catalogue, weights) =>
  catalogue
    .map((entry) => ({ ...entry, score: scoreEntry(entry, weights) }))
    .filter((entry) => entry.score > 0)
    .sort(
      (left, right) =>
        right.score - left.score || left.title.localeCompare(right.title),
    );

const STEP_KINDS = { stage: 0, topic: 1, subtopic: 2 };
const SECTION_MARGIN = 30;

/** Box in the same coordinate space the roadmap.sh canvas uses. */
const nodeBox = (node) => {
  const x = Number(node?.positionAbsolute?.x ?? node?.position?.x);
  const y = Number(node?.positionAbsolute?.y ?? node?.position?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;

  const width = Number(node?.width ?? node?.style?.width ?? 0);
  const height = Number(node?.height ?? node?.style?.height ?? 0);

  return {
    x,
    y,
    width: Number.isFinite(width) ? width : 0,
    height: Number.isFinite(height) ? height : 0,
  };
};

const boxContains = (box, point, margin) =>
  box &&
  point &&
  point.x >= box.x - margin &&
  point.x <= box.x + box.width + margin &&
  point.y >= box.y - margin &&
  point.y <= box.y + box.height + margin;

/**
 * The roadmap.sh graph stores layout positions rather than a numbered list.
 * Topics, subtopics and stage labels are read top-to-bottom in rows, so the
 * ordered steps follow how the roadmap is drawn. Nodes in the same row put
 * the stage label first, then the topic, then its subtopics left to right.
 *
 * Subtopics get a parentId only when the drawing links them clearly: a direct
 * edge from a topic, or a section box that holds exactly one topic. Position
 * alone is not trusted, because a subtopic row can sit above its topic.
 */
const shapeSteps = (raw) => {
  const nodes = Array.isArray(raw?.nodes) ? raw.nodes : [];
  const edges = Array.isArray(raw?.edges) ? raw.edges : [];
  const items = [];
  const topicIds = new Set();
  const topicBoxes = [];
  const subtopicBoxes = new Map();
  const sectionBoxes = [];

  nodes.forEach((node) => {
    const type = node?.type;
    if (type !== "topic" && type !== "subtopic" && type !== "label") return;

    const label = cleanText(node?.data?.label);
    if (!label) return;

    const y = Number(node?.position?.y);
    const x = Number(node?.position?.x);
    const id = String(node.id || `${type}-${items.length}`);
    const box = nodeBox(node);

    items.push({
      id,
      kind: type === "label" ? "stage" : type,
      label,
      legend: cleanText(node?.data?.legend?.label, 60) || null,
      y: Number.isFinite(y) ? y : 0,
      x: Number.isFinite(x) ? x : 0,
    });

    if (type === "topic") {
      topicIds.add(id);
      if (box) topicBoxes.push({ id, box });
    } else if (type === "subtopic" && box) {
      subtopicBoxes.set(id, box);
    }
  });

  nodes.forEach((node) => {
    if (node?.type !== "section") return;
    const box = nodeBox(node);
    if (box) sectionBoxes.push(box);
  });

  // Clear links a subtopic to its topic. Conflicting links count as unclear.
  const parentOptions = new Map();
  const addParent = (subtopicId, topicId) => {
    if (!topicIds.has(topicId)) return;
    if (!parentOptions.has(subtopicId)) parentOptions.set(subtopicId, new Set());
    parentOptions.get(subtopicId).add(topicId);
  };

  edges.forEach((edge) => {
    if (!edge || !topicIds.has(String(edge.source))) return;
    const target = String(edge.target);
    if (!subtopicBoxes.has(target)) return;
    addParent(target, String(edge.source));
  });

  subtopicBoxes.forEach((box, subtopicId) => {
    sectionBoxes.forEach((section) => {
      if (!boxContains(section, box, SECTION_MARGIN)) return;
      const inside = topicBoxes.filter(({ box: topicBox }) =>
        boxContains(section, topicBox, SECTION_MARGIN),
      );
      if (inside.length === 1) addParent(subtopicId, inside[0].id);
    });
  });

  const parentOf = (subtopicId) => {
    const options = parentOptions.get(subtopicId);
    if (!options || options.size !== 1) return null;
    return [...options][0];
  };

  items.sort((left, right) => {
    const rowLeft = Math.round(left.y / 30);
    const rowRight = Math.round(right.y / 30);

    return (
      rowLeft - rowRight ||
      STEP_KINDS[left.kind] - STEP_KINDS[right.kind] ||
      left.x - right.x ||
      left.y - right.y
    );
  });

  return items.map((item, index) => ({
    id: item.id,
    order: index + 1,
    kind: item.kind,
    label: item.label,
    legend: item.legend,
    parentId: item.kind === "subtopic" ? parentOf(item.id) : null,
  }));
};

/** Node types the graph view draws. Decorative title, legend and button
 * nodes are skipped because the page shows that content in its own header. */
const GRAPH_NODE_TYPES = new Set([
  "topic",
  "subtopic",
  "label",
  "section",
  "horizontal",
  "vertical",
  "paragraph",
]);

const GRAPH_DEFAULT_SIZE = {
  topic: { width: 180, height: 49 },
  subtopic: { width: 140, height: 44 },
  label: { width: 130, height: 32 },
  section: { width: 300, height: 180 },
  paragraph: { width: 300, height: 60 },
  horizontal: { width: 120, height: 20 },
  vertical: { width: 20, height: 60 },
};

const finiteOrNull = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

/**
 * Draw-ready layout of a roadmap.sh graph: nodes keep their canvas positions
 * and sizes, and edges keep the handle sides that show where lines attach.
 * This lets the page draw the roadmap like roadmap.sh does, not as a list.
 */
const shapeGraph = (raw) => {
  const rawNodes = Array.isArray(raw?.nodes) ? raw.nodes : [];
  const rawEdges = Array.isArray(raw?.edges) ? raw.edges : [];
  const nodes = [];

  rawNodes.forEach((node) => {
    const type = node?.type;
    if (!GRAPH_NODE_TYPES.has(type)) return;

    const label = cleanText(node?.data?.label);
    const needsLabel = type !== "section" && type !== "horizontal" && type !== "vertical";
    if (needsLabel && !label) return;

    const point = node?.positionAbsolute || node?.position || {};
    const x = finiteOrNull(point.x);
    const y = finiteOrNull(point.y);
    if (x === null || y === null) return;

    const fallback = GRAPH_DEFAULT_SIZE[type];
    const width =
      finiteOrNull(node?.measured?.width) ??
      finiteOrNull(node?.width) ??
      finiteOrNull(node?.style?.width) ??
      fallback.width;
    const height =
      finiteOrNull(node?.measured?.height) ??
      finiteOrNull(node?.height) ??
      finiteOrNull(node?.style?.height) ??
      fallback.height;

    nodes.push({
      id: String(node.id || `${type}-${nodes.length}`),
      kind: type,
      label,
      legend: cleanText(node?.data?.legend?.label, 60) || null,
      x,
      y,
      width,
      height,
    });
  });

  const ids = new Set(nodes.map((node) => node.id));
  const edges = rawEdges
    .filter(
      (edge) =>
        edge && ids.has(String(edge.source)) && ids.has(String(edge.target)),
    )
    .map((edge, index) => ({
      id: String(edge.id || `edge-${index}`),
      source: String(edge.source),
      target: String(edge.target),
      sourceHandle: edge.sourceHandle ? String(edge.sourceHandle) : null,
      targetHandle: edge.targetHandle ? String(edge.targetHandle) : null,
      dashed:
        edge.data?.edgeStyle === "dashed" ||
        (Boolean(edge.style?.strokeDasharray) &&
          String(edge.style.strokeDasharray) !== "0"),
    }));

  return { nodes, edges };
};

const rememberDetail = (slug, value) => {
  cache.details.set(slug, { at: Date.now(), value });

  while (cache.details.size > MAX_DETAIL_CACHE) {
    const oldest = cache.details.keys().next().value;
    cache.details.delete(oldest);
  }
};

/** One roadmap.sh roadmap with its steps in learning order. */
const getExternalRoadmap = async (rawSlug, { catalogue } = {}) => {
  const slug = String(rawSlug || "").trim().toLowerCase();

  if (!SLUG_PATTERN.test(slug)) {
    throw new AppError("Invalid roadmap name", 400);
  }

  const cached = cache.details.get(slug);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;

  const raw = await fetchJson(detailUrl(slug), DETAIL_MAX_BYTES);

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new AppError("roadmap.sh returned an unreadable roadmap", 502);
  }

  const steps = shapeSteps(raw);

  if (steps.length === 0) {
    throw new AppError("That roadmap has no topics to show yet", 404);
  }

  let known = catalogue;

  if (!known) {
    known = await getCatalogue().catch(() => []);
  }

  const bySlug = new Map(known.map((entry) => [entry.slug, entry]));
  const title =
    cleanText(raw.title?.page, 100) ||
    cleanText(raw.title?.card, 100) ||
    titleCaseSlug(slug);
  const type = TYPE_LABELS[raw.type] ? raw.type : "skill";

  const related = (Array.isArray(raw.relatedRoadmaps) ? raw.relatedRoadmaps : [])
    .map((value) => String(value).toLowerCase())
    .filter((value) => SLUG_PATTERN.test(value))
    .slice(0, 8)
    .map((relatedSlug) => ({
      slug: relatedSlug,
      title: bySlug.get(relatedSlug)?.title || titleCaseSlug(relatedSlug),
      url: `${SOURCE_URL}/${relatedSlug}`,
    }));

  const roadmap = {
    source: SOURCE_NAME,
    sourceUrl: `${SOURCE_URL}/${slug}`,
    slug,
    title,
    shortTitle: cleanText(raw.title?.card, 100) || title,
    description:
      cleanText(raw.description, 300) ||
      `The ${title} roadmap from roadmap.sh.`,
    type,
    typeLabel: TYPE_LABELS[type],
    updatedAt: raw.updatedAt || null,
    stepCount: steps.length,
    topics: steps
      .filter((step) => step.kind === "topic")
      .map((step) => step.label),
    steps,
    graph: shapeGraph(raw),
    related,
  };

  rememberDetail(slug, roadmap);

  return roadmap;
};

const overlap = (tokens, text) => {
  const haystack = normalizeText(text);
  return tokens.reduce(
    (total, token) => (haystack.includes(token) ? total + 1 : total),
    0,
  );
};

/** Published SkillHub courses that cover the same ground as the roadmap. */
const matchCourses = async (tokens) => {
  if (tokens.length === 0) return [];

  const courses = await CourseModel.find({ status: "published" })
    .select("title level tags")
    .limit(200)
    .lean();

  return (Array.isArray(courses) ? courses : [])
    .map((course) => ({
      course,
      score:
        overlap(tokens, course.title) * 3 +
        overlap(tokens, (course.tags || []).join(" ")) * 2,
    }))
    .filter((item) => item.score > 0)
    .sort(
      (left, right) =>
        right.score - left.score ||
        String(left.course.title).localeCompare(String(right.course.title)),
    )
    .slice(0, MAX_COURSES)
    .map(({ course }) => ({
      _id: String(course._id),
      title: course.title,
      level: course.level || "Beginner",
      tags: (course.tags || []).slice(0, 3),
      url: `/courses/${course._id}`,
    }));
};

/** Shared resources that cover the same ground as the roadmap. */
const matchResources = async (tokens) => {
  if (tokens.length === 0) return [];

  const resources = await ResourceModel.find({ linkStatus: { $ne: "broken" } })
    .select("title url type tags description")
    .limit(200)
    .lean();

  return (Array.isArray(resources) ? resources : [])
    .map((resource) => ({
      resource,
      score:
        overlap(tokens, resource.title) * 3 +
        overlap(tokens, (resource.tags || []).join(" ")) * 2 +
        overlap(tokens, resource.description || ""),
    }))
    .filter((item) => item.score > 0)
    .sort(
      (left, right) =>
        right.score - left.score ||
        String(left.resource.title).localeCompare(String(right.resource.title)),
    )
    .slice(0, MAX_RESOURCES)
    .map(({ resource }) => ({
      _id: String(resource._id),
      title: resource.title,
      url: resource.url,
      type: resource.type,
      tags: (resource.tags || []).slice(0, 3),
    }));
};

/**
 * Reading links from an open web search. The shared search helper falls back
 * to Wikipedia when the programmable search is missing or out of quota, so
 * this works without any paid key.
 */
const searchReading = async (query) => {
  try {
    const found = await LessonSourceService.searchSources(query, {
      limit: MAX_READING,
    });

    return (Array.isArray(found?.results) ? found.results : [])
      .filter((item) => item && typeof item.url === "string")
      .slice(0, MAX_READING)
      .map((item) => ({
        title: cleanText(item.title, 160) || "Untitled",
        url: item.url,
        siteName: cleanText(item.siteName, 60) || null,
        snippet: cleanText(item.snippet, 220) || null,
      }));
  } catch {
    return [];
  }
};

/**
 * Finds the best roadmap for a topic or a course. If roadmap.sh has no match,
 * the answer still holds a starter path from external reading, SkillHub
 * courses and shared resources, so any course or topic returns something.
 */
const resolveRoadmap = async ({ topic, courseId, slug } = {}) => {
  const cleanTopic = typeof topic === "string" ? cleanTopicText(topic) : "";
  const cleanSlug = typeof slug === "string" ? slug.trim().toLowerCase() : "";

  if (!cleanTopic && !courseId && !cleanSlug) {
    throw new AppError("Type a topic or pick a course to find a roadmap", 400);
  }

  const cacheKey = resolveCacheKey({
    topic: cleanTopic,
    courseId,
    slug: cleanSlug,
  });
  const cached = readResolveCache(cacheKey);

  if (cached) return cached;

  let course = null;
  let queryText = cleanTopic;
  let queryLabel = cleanTopic;
  let weights = keywordWeights([{ text: cleanTopic, weight: 1 }]);

  if (courseId) {
    const found = await CourseModel.findById(courseId)
      .select("title level tags")
      .lean();

    if (!found) {
      throw new AppError("Course not found", 404);
    }

    const tags = (found.tags || []).slice(0, 6);

    course = {
      _id: String(found._id),
      title: found.title,
      level: found.level || "Beginner",
      tags: tags.slice(0, 4),
      url: `/courses/${found._id}`,
    };
    queryText = [found.title, ...tags, cleanTopic].filter(Boolean).join(" ");
    queryLabel = found.title;
    weights = keywordWeights([
      { text: found.title, weight: 2 },
      { text: tags.join(" "), weight: 1 },
      { text: cleanTopic, weight: 1 },
    ]);
  }

  let roadmap = null;
  let matches = [];

  if (cleanSlug) {
    roadmap = await getExternalRoadmap(cleanSlug);
  } else {
    const catalogue = await getCatalogue();
    const ranked = rankRoadmaps(catalogue, weights)
      .filter((entry) => entry.score >= MIN_MATCH_SCORE)
      .slice(0, MAX_MATCHES);

    matches = ranked.map(({ score, ...entry }) => entry);

    if (ranked.length > 0) {
      roadmap = await getExternalRoadmap(ranked[0].slug, { catalogue });
    }
  }

  const enrichTokens = [
    ...new Set([
      ...weights.keys(),
      ...tokenize(
        [roadmap?.title, roadmap?.shortTitle, cleanSlug.replace(/-/g, " ")]
          .filter(Boolean)
          .join(" "),
      ),
    ]),
  ];

  const [courses, resources, starterSteps] = await Promise.all([
    matchCourses(enrichTokens).catch(() => []),
    matchResources(enrichTokens).catch(() => []),
    roadmap || !queryLabel ? Promise.resolve([]) : searchReading(queryLabel),
  ]);

  const result = {
    kind: course ? "course" : "topic",
    query: queryLabel || roadmap?.title || titleCaseSlug(cleanSlug),
    course,
    roadmap,
    matches,
    courses,
    resources,
    starter: roadmap
      ? null
      : {
          label: `Starter path for ${queryLabel || "this topic"}`,
          steps: starterSteps.map((item, index) => ({
            order: index + 1,
            ...item,
          })),
        },
  };

  writeResolveCache(cacheKey, result);

  return result;
};

module.exports = {
  SOURCE_NAME,
  SOURCE_URL,
  MIN_MATCH_SCORE,
  listExternalRoadmaps,
  getExternalRoadmap,
  rankRoadmaps,
  scoreEntry,
  resolveRoadmap,
  clearRoadmapCache,
  tokenize,
  keywordWeights,
};
