const AppError = require("../utils/AppError");

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_EMPTY_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX_ENTRIES = 250;
const REQUEST_TIMEOUT_MS = 4000;

const MAX_RESULTS = 4;
const SEARCH_OVERSCAN = 4;
const TIER_THRESHOLD = 3;
const MIN_RELEVANCE = 3;

const MIN_POPULAR_VIEWS = 10000;
const MIN_CLIP_SECONDS = 60;
// YouTube caps Shorts at 3 minutes. Tag-less Shorts appear in search, so length
// is the only dependable signal once contentDetails is loaded.
const SHORTS_MAX_SECONDS = 180;

const YOUTUBE_SEARCH_URL = "https://www.googleapis.com/youtube/v3/search";
const YOUTUBE_VIDEOS_URL = "https://www.googleapis.com/youtube/v3/videos";
const EMBED_ORIGIN = "https://www.youtube-nocookie.com";
const YOUTUBE_WATCH_ORIGIN = "https://www.youtube.com";

const PIPED_INSTANCES = [
  "https://pipedapi.kavin.rocks",
  "https://pipedapi.adminforge.de",
];
const INVIDIOUS_INSTANCES = ["https://inv.nadeko.net"];

const DURATION_BUCKETS = {
  short: [0, 4 * 60],
  medium: [4 * 60, 20 * 60],
  long: [20 * 60, Infinity],
};
const DURATION_FILTERS = new Set(["any", ...Object.keys(DURATION_BUCKETS)]);
const QUALITY_FILTERS = new Set(["any", "hd", "popular"]);

// Weights used to rank and gate search results against the lesson context.
const WEIGHT = { topic: 3, subject: 2, section: 1 };

const cache = new Map();

const clearVideoCache = () => cache.clear();

const normalizeText = (value) =>
  String(value || "")
    .trim()
    .replace(/\s+/g, " ");

const normalizeFilter = (value, allowed) => {
  const clean = String(value || "any").toLowerCase();
  return allowed.has(clean) ? clean : "any";
};

const normalizeDuration = (value) => normalizeFilter(value, DURATION_FILTERS);
const normalizeQuality = (value) => normalizeFilter(value, QUALITY_FILTERS);

const dedupe = (values) => [...new Set(values.filter(Boolean))];

// Common filler words stripped when extracting technical keywords.
const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "from",
  "has", "have", "how", "i", "in", "into", "is", "it", "its", "of", "on",
  "one", "or", "part", "reason", "that", "the", "this", "to", "trust",
  "what", "when", "where", "which", "who", "why", "with", "you", "your",
  "intro", "introduction", "basics", "lesson", "tutorial", "explained",
  "vs", "using", "use", "learn", "learning", "get", "getting", "make",
  "does", "do", "can", "should", "must", "my", "our", "we", "they",
]);

// Words that describe how a course is packaged rather than its subject, so
// "Testing JavaScript You Trust" searches for "testing javascript".
const COURSE_NOISE = new Set([
  "course", "complete", "guide", "masterclass", "bootcamp", "beginner",
  "beginners", "advanced", "fundamentals", "master", "full", "series",
  "crash", "zero", "scratch", "project", "projects", "hands", "practical",
  "modern", "ultimate", "essential", "essentials", "deep", "dive", "real",
  "world", "hour", "hours", "minutes", "2023", "2024", "2025", "2026",
]);

/**
 * Split arbitrary curriculum text into distinct, meaningful keywords.
 * Deterministic and cheap: lower-case, split on non-technical characters and
 * drop filler words.
 */
const extractKeywords = (text) =>
  dedupe(
    String(text || "")
      .toLowerCase()
      .split(/[^a-z0-9+#.]+/)
      .filter((token) => token.length >= 2 && !STOP_WORDS.has(token)),
  );

/** The subject a course is really about, without its packaging words. */
const subjectKeywords = (course, category) =>
  dedupe(
    [...extractKeywords(category), ...extractKeywords(course)].filter(
      (token) => !COURSE_NOISE.has(token),
    ),
  ).slice(0, 5);

/**
 * Cascading YouTube queries, specific to broad:
 *   1. lesson keywords + subject      "queries role testing javascript tutorial"
 *   2. lesson + section + subject     (helps abstract lesson titles)
 *   3. subject only                   (course-level fallback)
 * Duplicates are dropped, so a lesson without a section yields two tiers.
 */
const buildQueryTiers = ({ course, section, topic, category } = {}) => {
  const topicWords = extractKeywords(topic).slice(0, 5);
  const sectionWords = extractKeywords(section).slice(0, 4);
  const subjectWords = subjectKeywords(course, category);

  return dedupe(
    [
      [...topicWords, ...subjectWords],
      [...topicWords, ...sectionWords, ...subjectWords],
      subjectWords,
    ].map((words) => [...new Set(words), "tutorial"].join(" ")),
  );
};

const searchUrlFor = (query, filters = {}) => {
  const params = new URLSearchParams({ search_query: query });
  const sp = buildYouTubeSp(filters);
  if (sp) params.set("sp", sp);
  return `${YOUTUBE_WATCH_ORIGIN}/results?${params.toString()}`;
};

// YouTube encodes result filters in the base64 `sp` protobuf:
//   SearchFilter.sortBy (field 1) -> 0x08, filters message (field 2) -> 0x12
//   Filters.duration (field 3) -> 0x18 (1 short, 2 medium, 3 long)
//   Filters.hd (field 14) -> 0x70
// Sorting by view count is the closest "popular" signal the results page has.
const SP_DURATION = { short: 1, medium: 2, long: 3 };
const SP_SORT_VIEW_COUNT = 3;
const SP_HD_FIELD = 0x70;

function buildYouTubeSp({ duration, quality } = {}) {
  const filters = [];
  const durationValue = SP_DURATION[normalizeDuration(duration)];
  if (durationValue) filters.push(0x18, durationValue);
  if (normalizeQuality(quality) === "hd") filters.push(SP_HD_FIELD, 0x01);

  const bytes = [];
  if (normalizeQuality(quality) === "popular") bytes.push(0x08, SP_SORT_VIEW_COUNT);
  if (filters.length > 0) bytes.push(0x12, filters.length, ...filters);

  return bytes.length > 0 ? Buffer.from(bytes).toString("base64") : "";
}

const thumbnailFor = (videoId) =>
  `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

const isShortOrNoise = (title) =>
  /#shorts?\b|#(tiktok|reels?)\b/i.test(String(title || ""));

const parseIsoDuration = (value) => {
  const match = String(value || "").match(
    /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i,
  );
  if (!match) return null;

  const [, days, hours, minutes, seconds] = match;
  const total =
    (Number(days) || 0) * 86400 +
    (Number(hours) || 0) * 3600 +
    (Number(minutes) || 0) * 60 +
    (Number(seconds) || 0);

  return total > 0 ? total : null;
};

const toPositiveNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
};

const normalizeViewCount = (value) => {
  const count = Number(value);
  return Number.isFinite(count) && count >= 0 ? count : null;
};

const normalizeVideo = ({
  videoId,
  title,
  channelTitle,
  thumbnailUrl,
  publishedAt,
  durationSeconds,
  viewCount,
  hd,
}) => {
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(String(videoId || ""))) return null;

  return {
    videoId,
    title: normalizeText(title) || "Untitled video",
    channelTitle: normalizeText(channelTitle) || "YouTube",
    thumbnailUrl: thumbnailUrl || thumbnailFor(videoId),
    publishedAt: publishedAt || null,
    durationSeconds: toPositiveNumber(durationSeconds),
    viewCount: normalizeViewCount(viewCount),
    hd: typeof hd === "boolean" ? hd : null,
    embedUrl: `${EMBED_ORIGIN}/embed/${videoId}`,
    watchUrl: `${YOUTUBE_WATCH_ORIGIN}/watch?v=${videoId}`,
  };
};

const fetchJson = async (url) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });

    if (!response.ok) {
      const error = new Error(`Upstream responded ${response.status}`);
      error.status = response.status;
      throw error;
    }

    return await response.json();
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Search results carry no duration, so one details call supplies the lengths
 * and view counts that Shorts exclusion and the length/quality filters need.
 * A failure here only costs filters, never the list.
 */
const enrichWithVideoDetails = async (videos) => {
  if (videos.length === 0) return videos;

  const params = new URLSearchParams({
    key: process.env.YOUTUBE_API_KEY,
    part: "contentDetails,statistics",
    id: videos.map((video) => video.videoId).join(","),
  });

  try {
    const payload = await fetchJson(`${YOUTUBE_VIDEOS_URL}?${params.toString()}`);
    const byId = new Map((payload.items || []).map((item) => [item.id, item]));

    return videos.map((video) => {
      const item = byId.get(video.videoId);
      if (!item) return video;

      return {
        ...video,
        durationSeconds:
          parseIsoDuration(item?.contentDetails?.duration) || video.durationSeconds,
        viewCount: normalizeViewCount(item?.statistics?.viewCount),
        hd: item?.contentDetails?.definition
          ? item.contentDetails.definition === "hd"
          : video.hd,
      };
    });
  } catch {
    return videos;
  }
};

const fetchFromYouTubeApi = async (query, filters = {}) => {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) return null;

  const duration = normalizeDuration(filters.duration);
  const quality = normalizeQuality(filters.quality);

  const params = new URLSearchParams({
    key: apiKey,
    part: "snippet",
    type: "video",
    maxResults: String(MAX_RESULTS + SEARCH_OVERSCAN),
    q: query,
    videoEmbeddable: "true",
    safeSearch: "strict",
    relevanceLanguage: "en",
    order: quality === "popular" ? "viewCount" : "relevance",
  });

  if (duration !== "any") params.set("videoDuration", duration);
  if (quality === "hd") params.set("videoDefinition", "high");

  const payload = await fetchJson(`${YOUTUBE_SEARCH_URL}?${params.toString()}`);
  const videos = (payload.items || [])
    .map((item) =>
      normalizeVideo({
        videoId: item?.id?.videoId,
        title: item?.snippet?.title,
        channelTitle: item?.snippet?.channelTitle,
        thumbnailUrl: item?.snippet?.thumbnails?.high?.url,
        publishedAt: item?.snippet?.publishedAt,
      }),
    )
    .filter(Boolean);

  return enrichWithVideoDetails(videos);
};

const videoIdFromPath = (value) => {
  const match = String(value || "").match(/[?&]v=([A-Za-z0-9_-]{6,20})/);
  if (match) return match[1];

  const parts = String(value || "").split("/").filter(Boolean);
  return parts[parts.length - 1] || "";
};

/** Query each mirror in turn and return the first list that yields videos. */
const fetchFromMirrors = async (instances, buildUrl, mapItem) => {
  for (const instance of instances) {
    try {
      const payload = await fetchJson(buildUrl(instance));
      const items = Array.isArray(payload) ? payload : payload?.items || [];
      const videos = items.map(mapItem).filter(Boolean);
      if (videos.length > 0) return videos;
    } catch {
      // Try the next mirror.
    }
  }

  return null;
};

const fetchFromPiped = (query) =>
  fetchFromMirrors(
    PIPED_INSTANCES,
    (instance) => `${instance}/search?q=${encodeURIComponent(query)}&filter=videos`,
    (item) =>
      normalizeVideo({
        videoId: videoIdFromPath(item?.url),
        title: item?.title,
        channelTitle: item?.uploaderName,
        thumbnailUrl: item?.thumbnail,
        durationSeconds: item?.duration,
        viewCount: item?.views,
        hd: null,
      }),
  );

const fetchFromInvidious = (query) =>
  fetchFromMirrors(
    INVIDIOUS_INSTANCES,
    (instance) =>
      `${instance}/api/v1/search?q=${encodeURIComponent(query)}&type=video`,
    (item) =>
      normalizeVideo({
        videoId: item?.videoId,
        title: item?.title,
        channelTitle: item?.author,
        thumbnailUrl: item?.videoThumbnails?.[0]?.url,
        publishedAt: item?.published
          ? new Date(item.published * 1000).toISOString()
          : null,
        durationSeconds: item?.lengthSeconds,
        viewCount: item?.viewCount,
        hd: null,
      }),
  );

/** Source precedence: official API first, then the key-less mirrors. */
const SOURCES = [
  ["youtube", fetchFromYouTubeApi],
  ["piped", fetchFromPiped],
  ["invidious", fetchFromInvidious],
];

const fetchTier = async (query, filters) => {
  for (const [source, fetcher] of SOURCES) {
    try {
      const videos = await fetcher(query, filters);
      if (videos?.length) return { videos, source };
    } catch {
      // Quota, network or mirror failure: fall through to the next source.
    }
  }

  return { videos: [], source: "none" };
};

const curatedResources = (query, filters = {}) => [
  {
    title: "MDN Web Docs",
    url: `https://developer.mozilla.org/en-US/search?q=${encodeURIComponent(query)}`,
    kind: "documentation",
  },
  {
    title: "DevDocs API reference",
    url: `https://devdocs.io/#q=${encodeURIComponent(query)}`,
    kind: "documentation",
  },
  {
    title: `YouTube search: ${query}`,
    url: searchUrlFor(query, filters),
    kind: "search",
  },
];

const relevanceContext = ({ topic, section, course, category }) => ({
  topic: extractKeywords(topic).slice(0, 6),
  section: extractKeywords(section).slice(0, 6),
  subject: subjectKeywords(course, category),
});

const countHits = (haystack, words) =>
  words.reduce((hits, word) => hits + (haystack.includes(word) ? 1 : 0), 0);

const relevanceScore = (video, context) => {
  const haystack = `${video.title} ${video.channelTitle}`.toLowerCase();

  return (
    countHits(haystack, context.topic) * WEIGHT.topic +
    countHits(haystack, context.subject) * WEIGHT.subject +
    countHits(haystack, context.section) * WEIGHT.section
  );
};

const hasContext = (context) =>
  context.topic.length + context.section.length + context.subject.length > 0;

/**
 * Length, Shorts and quality rules in one place. Unknown durations are kept so
 * a failed details call degrades filters instead of emptying the list.
 */
const passesFilters = (video, { duration = "any", quality = "any" } = {}) => {
  const seconds = video.durationSeconds;

  if (Number.isFinite(seconds) && seconds > 0) {
    const shortsCeiling =
      duration === "short" ? MIN_CLIP_SECONDS : SHORTS_MAX_SECONDS;
    if (seconds <= shortsCeiling) return false;

    const [min, max] = DURATION_BUCKETS[duration] || [0, Infinity];
    if (seconds < min || seconds >= max) return false;
  }

  if (quality === "hd" && video.hd === false) return false;
  if (
    quality === "popular" &&
    Number.isFinite(video.viewCount) &&
    video.viewCount < MIN_POPULAR_VIEWS
  ) {
    return false;
  }

  return true;
};

/** Deduplicate, apply filters, drop unrelated videos, then rank. */
const finalize = (videos, context, filters) => {
  const seen = new Set();

  return videos
    .filter((video) => {
      if (
        !video ||
        seen.has(video.videoId) ||
        isShortOrNoise(video.title) ||
        !passesFilters(video, filters)
      ) {
        return false;
      }

      seen.add(video.videoId);
      return true;
    })
    .map((video) => ({ video, score: relevanceScore(video, context) }))
    .filter((entry) => !hasContext(context) || entry.score >= MIN_RELEVANCE)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_RESULTS)
    .map((entry) => entry.video);
};

const remember = (key, entry, ttlMs = CACHE_TTL_MS) => {
  if (cache.size >= CACHE_MAX_ENTRIES) {
    cache.delete(cache.keys().next().value);
  }

  cache.set(key, { ...entry, expiresAt: Date.now() + ttlMs });
};

const getRecommendedVideos = async ({
  course,
  section,
  topic,
  category,
  duration,
  quality,
} = {}) => {
  const cleanTopic = normalizeText(topic);

  if (cleanTopic.length < 2) {
    throw new AppError("A topic is required to find videos", 400);
  }

  const cleanCourse = normalizeText(course);
  const cleanSection = normalizeText(section);
  const filters = {
    duration: normalizeDuration(duration),
    quality: normalizeQuality(quality),
  };

  const cacheKey = [cleanCourse, cleanSection, cleanTopic, filters.duration, filters.quality]
    .join(":")
    .toLowerCase();
  const cached = cache.get(cacheKey);

  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached, cached: true };
  }

  const context = relevanceContext({
    topic: cleanTopic,
    section: cleanSection,
    course: cleanCourse,
    category,
  });
  const tiers = buildQueryTiers({
    course: cleanCourse,
    section: cleanSection,
    topic: cleanTopic,
    category,
  });

  const collected = new Map();
  let source = "none";
  let resolvedQuery = tiers[0];
  let tier = 0;

  for (const [index, tierQuery] of tiers.entries()) {
    const response = await fetchTier(tierQuery, filters);

    if (response.videos.length > 0) source = response.source;
    for (const video of response.videos) {
      if (!collected.has(video.videoId)) collected.set(video.videoId, video);
    }

    resolvedQuery = tierQuery;
    tier = index + 1;

    const found = finalize([...collected.values()], context, filters);
    if (found.length >= TIER_THRESHOLD) break;
  }

  const videos = finalize([...collected.values()], context, filters);

  const result = {
    query: resolvedQuery,
    videos,
    source,
    cached: false,
    searchUrl: searchUrlFor(resolvedQuery, filters),
    documentation: curatedResources(cleanTopic, filters),
    fetchedAt: new Date().toISOString(),
    tier,
    filters,
  };

  remember(cacheKey, result, videos.length > 0 ? CACHE_TTL_MS : CACHE_EMPTY_TTL_MS);

  return result;
};

module.exports = {
  buildQueryTiers,
  buildYouTubeSp,
  getRecommendedVideos,
  clearVideoCache,
};
