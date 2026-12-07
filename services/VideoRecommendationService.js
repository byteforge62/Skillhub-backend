const AppError = require("../utils/AppError");

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 250;
const REQUEST_TIMEOUT_MS = 4000;
const MAX_RESULTS = 4;

const YOUTUBE_SEARCH_URL = "https://www.googleapis.com/youtube/v3/search";
const EMBED_ORIGIN = "https://www.youtube-nocookie.com";
const YOUTUBE_WATCH_ORIGIN = "https://www.youtube.com";

// Public, key-less mirrors. Tried in order; a single 4s budget each. If every
// one fails the endpoint still returns curated links instead of throwing.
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

/**
 * Query used for every upstream source. `tutorial explained` keeps results
 * instructional (not music/clips), and the YouTube API call additionally asks
 * for medium-length videos so Shorts are excluded upstream.
 */
const buildSearchQuery = ({ course, topic, tags }) => {
  const parts = [normalizeText(topic), normalizeText(course), ...normalizeTags(tags), "tutorial explained"]
    .filter(Boolean)
    .slice(0, 6);

  return parts.join(" ").slice(0, 200);
};

const buildCacheKey = ({ course, topic, tags }) =>
  [normalizeText(course), normalizeText(topic), normalizeTags(tags).sort()]
    .map((part) => (Array.isArray(part) ? part.join("|") : part))
    .join("::")
    .toLowerCase();

const searchUrlFor = (query) =>
  `${YOUTUBE_WATCH_ORIGIN}/results?search_query=${encodeURIComponent(query)}`;

const thumbnailFor = (videoId) =>
  `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

// Only hashtag markers are treated as clip noise: a plain word like "short"
// appears in legitimate titles ("short-circuit evaluation").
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

/* ---------------------------------------------------------------
   Sources
   --------------------------------------------------------------- */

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

/* ---------------------------------------------------------------
   Curated fallback
   --------------------------------------------------------------- */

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
  // De-duplicate and drop Shorts/clip noise before the response is cached.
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

/* ---------------------------------------------------------------
   Public API
   --------------------------------------------------------------- */

/**
 * Resolve recommended videos for a lesson. Caching guarantees repeated student
 * views cost zero upstream quota; every upstream failure degrades to curated
 * links, so this function never throws for provider problems.
 */
const getRecommendedVideos = async ({ course, topic, tags } = {}) => {
  const cleanTopic = normalizeText(topic);

  if (cleanTopic.length < 2) {
    throw new AppError("A topic is required to find videos", 400);
  }

  const query = buildSearchQuery({ course, topic: cleanTopic, tags });
  const cacheKey = buildCacheKey({ course, topic: cleanTopic, tags });
  const cached = cache.get(cacheKey);

  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached, cached: true };
  }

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
      videos = await fetchFromPiped(query);
      if (videos) source = "piped";
    } catch {
      videos = null;
    }
  }

  if (!videos) {
    try {
      videos = await fetchFromInvidious(query);
      if (videos) source = "invidious";
    } catch {
      videos = null;
    }
  }

  const result = {
    query,
    videos: finalize(videos || []),
    source,
    cached: false,
    searchUrl: searchUrlFor(query),
    documentation: curatedResources(cleanTopic),
    fetchedAt: new Date().toISOString(),
  };

  // An empty fallback is cached briefly, not for 24h, so a recovered provider
  // is picked up again quickly.
  if (result.videos.length > 0) {
    remember(cacheKey, result);
  } else {
    remember(cacheKey, result, 10 * 60 * 1000);
  }

  return result;
};

module.exports = {
  buildSearchQuery,
  buildCacheKey,
  getRecommendedVideos,
  clearVideoCache,
};
