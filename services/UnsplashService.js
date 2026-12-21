const safeFetch = require("../utils/safeFetch");

/**
 * Course covers from Unsplash.
 *
 * When `UNSPLASH_ACCESS_KEY` is set, a course without an uploaded cover asks
 * Unsplash for a landscape photo that matches its title. The photo URL is
 * hotlinked from images.unsplash.com with fixed crop parameters, so pages load
 * a small 800x450 image instead of a full-size photo.
 *
 * Every failure returns null: a missing key, a timeout, a rate limit or an
 * empty result set must never stop a course from being created. Callers fall
 * back to the generated SVG cover in that case.
 */

const SEARCH_ENDPOINT = "https://api.unsplash.com/search/photos";
const HIT_TTL_MS = 24 * 60 * 60 * 1000;
const MISS_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX_ENTRIES = 300;
const TIMEOUT_MS = 5000;
const COVER_PARAMS = "auto=format&fit=crop&w=800&h=450&q=80";

const cache = new Map();

const readCache = (key) => {
  const entry = cache.get(key);

  if (!entry) return null;

  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return null;
  }

  return { value: entry.value };
};

const writeCache = (key, value) => {
  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }

  const ttl = value ? HIT_TTL_MS : MISS_TTL_MS;
  cache.set(key, { value, expiresAt: Date.now() + ttl });
};

const clearCoverCache = () => cache.clear();

const cleanQuery = (title = "") =>
  String(title || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);

/** Search URL for a title. Exported so tests can check the parameters. */
const buildSearchUrl = (title) => {
  const query = cleanQuery(title);
  const url = new URL(SEARCH_ENDPOINT);
  url.searchParams.set("query", query);
  url.searchParams.set("per_page", "1");
  url.searchParams.set("orientation", "landscape");
  url.searchParams.set("content_filter", "high");
  return url.href;
};

/** 800x450 cropped cover URL for a photo in an Unsplash search response. */
const coverUrlFromPhoto = (photo) => {
  const base = photo?.urls?.raw || photo?.urls?.regular || "";
  if (!base || !/^https:\/\/(images|plus)\.unsplash\.com\//i.test(base)) {
    return null;
  }

  return `${base}${base.includes("?") ? "&" : "?"}${COVER_PARAMS}`;
};

const parseJson = (body) => {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
};

/**
 * Finds one Unsplash cover for a course title. Resolves to a URL string or
 * null. Never throws.
 */
const findUnsplashCover = async (title) => {
  const accessKey = String(process.env.UNSPLASH_ACCESS_KEY || "").trim();
  const query = cleanQuery(title);

  if (!accessKey || !query) return null;

  const cacheKey = query.toLowerCase();
  const cached = readCache(cacheKey);
  if (cached) return cached.value;

  let cover = null;

  try {
    const response = await safeFetch(buildSearchUrl(query), {
      headers: {
        Authorization: `Client-ID ${accessKey}`,
        "Accept-Version": "v1",
        Accept: "application/json",
      },
      timeoutMs: TIMEOUT_MS,
      maxBytes: 256 * 1024,
    });

    if (response.status < 400) {
      const data = parseJson(response.body);
      cover = coverUrlFromPhoto(data?.results?.[0]);
    }
  } catch {
    cover = null;
  }

  writeCache(cacheKey, cover);
  return cover;
};

module.exports = {
  buildSearchUrl,
  coverUrlFromPhoto,
  findUnsplashCover,
  clearCoverCache,
};
