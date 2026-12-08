const AppError = require("../utils/AppError");

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 250;
const REQUEST_TIMEOUT_MS = 4000;
const MAX_RESULTS = 4;
const TIER_THRESHOLD = 3;

const YOUTUBE_SEARCH_URL = "https://www.googleapis.com/youtube/v3/search";
const EMBED_ORIGIN = "https://www.youtube-nocookie.com";
const YOUTUBE_WATCH_ORIGIN = "https://www.youtube.com";

const PIPED_INSTANCES = [
  "https://pipedapi.kavin.rocks",
  "https://pipedapi.adminforge.de",
];
const INVIDIOUS_INSTANCES = ["https://inv.nadeko.net"];

const cache = new Map();

const clearVideoCache = () => cache.clear();

const normalizeText = (value) =>
  String(value || "")
    .trim()
    .replace(/\s+/g, " ");

const normalizeTags = (tags) => {
  if (Array.isArray(tags)) {
    return tags.map(normalizeText).filter(Boolean);
  }

  return String(tags || "")
    .split(",")
    .map(normalizeText)
    .filter(Boolean);
};

// Common filler/stop words stripped when extracting core technical keywords.
const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "from",
  "has", "have", "how", "i", "in", "into", "is", "it", "its", "of", "on",
  "one", "or", "part", "reason", "that", "the", "this", "to", "trust",
  "what", "when", "where", "which", "who", "why", "with", "you", "your",
  "intro", "introduction", "basics", "lesson", "tutorial", "explained",
]);

/**
 * Extract meaningful technical keywords from arbitrary curriculum text by
 * lower-casing, splitting on non-alphanumeric boundaries and dropping stop
 * words. Deterministic, zero-token.
 */
const extractKeywords = (text) => {
  const tokens = String(text || "")
    .toLowerCase()
    .split(/[^a-z0-9+#.]+/i)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));

  // De-duplicate while preserving order.
  const seen = new Set();
  const result = [];
  for (const token of tokens) {
    if (!seen.has(token)) {
      seen.add(token);
      result.push(token);
    }
  }
  return result;
};

/**
 * Build the 3 cascading query tiers. Each tier is a concrete YouTube search
 * string. Tiers are run in order; the pipeline stops as soon as a tier (or
 * the accumulation) yields >= TIER_THRESHOLD embeddable videos.
 */
const buildQueryTiers = ({ course, section, topic }) => {
  const cleanCourse = normalizeText(course);
  const cleanSection = normalizeText(section);
  const cleanTopic = normalizeText(topic);

  const tier1 = [cleanCourse, cleanTopic, "tutorial"].filter(Boolean).join(" ");
  const tier2 = [cleanCourse, cleanSection, "tutorial"].filter(Boolean).join(" ");
  const tier3 = [cleanCourse, "full tutorial walkthrough"].filter(Boolean).join(" ");

  const tiers = [tier1];
  if (tier2 && tier2 !== tier1) tiers.push(tier2);
  if (tier3 && !tiers.includes(tier3)) tiers.push(tier3);

  // Guarantee at least one tier.
  if (tiers.length === 0) tiers.push("tutorial");
  return tiers;
};

/**
 * Backwards-compatible single query builder. Returns the Tier 1 query so
 * existing callers/tests keep working.
 */
const buildSearchQuery = ({ course, topic, tags, section } = {}) => {
  const tiers = buildQueryTiers({ course, section, topic });
  const base = tiers[0] || "";
  const tagParts = normalizeTags(tags).slice(0, 3);
  const combined = [base, ...tagParts].filter(Boolean).join(" ").slice(0, 200);
  return combined || base;
};

const buildCacheKey = ({ course, section, topic }) =>
  [normalizeText(course), normalizeText(section), normalizeText(topic)]
    .join(":")
    .toLowerCase();

const searchUrlFor = (query) =>
  `${YOUTUBE_WATCH_ORIGIN}/results?search_query=${encodeURIComponent(query)}`;

const thumbnailFor = (videoId) =>
  `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

const isShortOrNoise = (title) => {
  const value = String(title || "");
  return /#shorts?\b/i.test(value) || /#(tiktok|reels?)\b/i.test(value);
};

const normalizeVideo = ({ videoId, title, channelTitle, thumbnailUrl, publishedAt }) => {
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(String(videoId || ""))) return null;

  return {
    videoId,
    title: normalizeText(title) || "Untitled video",
    channelTitle: normalizeText(channelTitle) || "YouTube",
    thumbnailUrl: thumbnailUrl || thumbnailFor(videoId),
    publishedAt: publishedAt || null,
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

const fetchFromYouTubeApi = async (query) => {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) return null;

  const params = new URLSearchParams({
    key: apiKey,
    part: "snippet",
    type: "video",
    maxResults: String(MAX_RESULTS),
    q: query,
    videoEmbeddable: "true",
    videoDuration: "medium",
    safeSearch: "strict",
    relevanceLanguage: "en",
  });

  const payload = await fetchJson(`${YOUTUBE_SEARCH_URL}?${params.toString()}`);

  return (payload.items || [])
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
};

const videoIdFromPath = (value) => {
  const match = String(value || "").match(/[?&]v=([A-Za-z0-9_-]{6,20})/);
  if (match) return match[1];

  const parts = String(value || "").split("/").filter(Boolean);
  return parts[parts.length - 1] || "";
};

const fetchFromPiped = async (query) => {
  for (const instance of PIPED_INSTANCES) {
    try {
      const payload = await fetchJson(
        `${instance}/search?q=${encodeURIComponent(query)}&filter=videos`,
      );

      const videos = (payload.items || [])
        .map((item) =>
          normalizeVideo({
            videoId: videoIdFromPath(item?.url),
            title: item?.title,
            channelTitle: item?.uploaderName,
            thumbnailUrl: item?.thumbnail,
            publishedAt: null,
          }),
        )
        .filter(Boolean);

      if (videos.length > 0) return videos;
    } catch {
      // Try the next mirror.
    }
  }

  return null;
};

const fetchFromInvidious = async (query) => {
  for (const instance of INVIDIOUS_INSTANCES) {
    try {
      const payload = await fetchJson(
        `${instance}/api/v1/search?q=${encodeURIComponent(query)}&type=video`,
      );

      const videos = (Array.isArray(payload) ? payload : [])
        .map((item) =>
          normalizeVideo({
            videoId: item?.videoId,
            title: item?.title,
            channelTitle: item?.author,
            thumbnailUrl: item?.videoThumbnails?.[0]?.url,
            publishedAt: item?.published
              ? new Date(item.published * 1000).toISOString()
              : null,
          }),
        )
        .filter(Boolean);

      if (videos.length > 0) return videos;
    } catch {
      // Try the next mirror.
    }
  }

  return null;
};

const curatedResources = (query) => [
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
    url: searchUrlFor(query),
    kind: "search",
  },
];

const finalize = (videos) => {
  const seen = new Set();

  return videos
    .filter((video) => {
      if (!video || seen.has(video.videoId) || isShortOrNoise(video.title)) {
        return false;
      }
      seen.add(video.videoId);
      return true;
    })
    .slice(0, MAX_RESULTS);
};

const remember = (key, entry, ttlMs = CACHE_TTL_MS) => {
  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }

  cache.set(key, { ...entry, expiresAt: Date.now() + ttlMs });
};

/**
 * Run a single tier query across all upstream sources, returning the first
 * non-empty list (or null). Mirrors the original source precedence.
 */
const fetchTier = async (query) => {
  let videos = null;
  let source = "none";

  try {
    const fromApi = await fetchFromYouTubeApi(query);
    if (fromApi && fromApi.length > 0) {
      videos = fromApi;
      source = "youtube";
    }
  } catch {
    // Missing key, quota exhaustion or network failure: try the key-less path.
  }

  if (!videos) {
    try {
      const fromPiped = await fetchFromPiped(query);
      if (fromPiped) {
        videos = fromPiped;
        source = "piped";
      }
    } catch {
      videos = null;
    }
  }

  if (!videos) {
    try {
      const fromInvidious = await fetchFromInvidious(query);
      if (fromInvidious) {
        videos = fromInvidious;
        source = "invidious";
      }
    } catch {
      videos = null;
    }
  }

  return { videos: videos || [], source };
};

const getRecommendedVideos = async ({ course, section, topic, tags, category } = {}) => {
  const cleanTopic = normalizeText(topic);

  if (cleanTopic.length < 2) {
    throw new AppError("A topic is required to find videos", 400);
  }

  const cleanSection = normalizeText(section);
  const cleanCourse = normalizeText(course);

  const cacheKey = buildCacheKey({ course: cleanCourse, section: cleanSection, topic: cleanTopic });
  const cached = cache.get(cacheKey);

  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached, cached: true };
  }

  const tiers = buildQueryTiers({ course: cleanCourse, section: cleanSection, topic: cleanTopic });

  const accumulated = [];
  const seenIds = new Set();
  let source = "none";
  let resolvedQuery = tiers[0] || cleanTopic;
  let tierUsed = 0;

  for (let i = 0; i < tiers.length; i++) {
    const tierQuery = tiers[i];
    if (!tierQuery) continue;

    const { videos, source: tierSource } = await fetchTier(tierQuery);

    if (videos.length > 0) {
      source = tierSource;
      for (const video of videos) {
        if (video && !seenIds.has(video.videoId)) {
          seenIds.add(video.videoId);
          accumulated.push(video);
        }
      }
    }

    resolvedQuery = tierQuery;
    tierUsed = i + 1;

    const finalizedSoFar = finalize(accumulated);
    if (finalizedSoFar.length >= TIER_THRESHOLD) {
      break;
    }
  }

  const finalVideos = finalize(accumulated);

  // searchUrl: use the resolved tier query (or fall back to the broad course query)
  const searchQuery = resolvedQuery || buildSearchQuery({ course: cleanCourse, topic: cleanTopic });

  const result = {
    query: searchQuery,
    videos: finalVideos,
    source,
    cached: false,
    searchUrl: searchUrlFor(searchQuery),
    documentation: curatedResources(cleanTopic),
    fetchedAt: new Date().toISOString(),
    tier: tierUsed,
  };

  if (result.videos.length > 0) {
    remember(cacheKey, result);
  } else {
    remember(cacheKey, result, 10 * 60 * 1000);
  }

  return result;
};

module.exports = {
  buildSearchQuery,
  buildQueryTiers,
  extractKeywords,
  buildCacheKey,
  getRecommendedVideos,
  clearVideoCache,
  STOP_WORDS,
};
module.exports.STOP_WORDS = STOP_WORDS;
