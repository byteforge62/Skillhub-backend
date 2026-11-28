const AppError = require("../utils/AppError");
const safeFetch = require("../utils/safeFetch");
const {
  parseLinkPreview,
  detectProvider,
  youtubeVideoId,
  githubRepo,
} = require("../utils/linkPreview");

/**
 * Link metadata for whatever a member pastes: provider APIs where they exist
 * (YouTube oEmbed, Vimeo oEmbed, the GitHub REST API) and OpenGraph tags
 * everywhere else. Nothing is estimated — a field that cannot be read stays
 * null so the UI can omit it.
 */

const CACHE_TTL_MS = 30 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;
const DEFAULT_TIMEOUT_MS = 8000;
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
];

const cache = new Map();

const readCache = (key) => {
  const entry = cache.get(key);

  if (!entry) return null;

  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return null;
  }

  return entry.value;
};

const writeCache = (key, value) => {
  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }

  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
};

const clearMetadataCache = () => cache.clear();

const normalizeUrl = (rawUrl) => {
  let parsed;

  try {
    parsed = new URL(String(rawUrl ?? "").trim());
  } catch {
    throw new AppError("Enter a valid URL", 400);
  }

  parsed.hash = "";
  TRACKING_PARAMS.forEach((param) => parsed.searchParams.delete(param));

  return parsed.href;
};

const parseJson = (body) => {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
};

const hostLabel = (url) => new URL(url).hostname.replace(/^www\./i, "");

const fromOpenGraph = async (url, { timeoutMs }) => {
  const response = await safeFetch(url, {
    timeoutMs,
    maxBytes: 512 * 1024,
  });

  if (response.status >= 400) {
    throw new AppError(
      `The link answered with HTTP ${response.status}`,
      502,
    );
  }

  const preview = parseLinkPreview(response.body, response.finalUrl || url);

  return {
    title: preview.title || hostLabel(url),
    description: preview.description || "",
    thumbnail: preview.thumbnail,
    siteName: preview.siteName || hostLabel(url),
    durationSeconds: preview.durationSeconds,
    stars: null,
  };
};

/**
 * YouTube's oEmbed has no duration, so the watch page is read for it. The
 * player response sits around 900 KB into the document, which is why this read
 * gets a larger budget than a normal preview and a desktop user agent.
 */
const youTubeDuration = async (videoId, { timeoutMs }) => {
  try {
    const response = await safeFetch(
      `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=en`,
      {
        timeoutMs,
        maxBytes: 1200 * 1024,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
          "Accept-Language": "en",
        },
      },
    );

    if (response.status !== 200 || !response.body) return null;

    const match =
      response.body.match(/"lengthSeconds":"(\d+)"/) ||
      response.body.match(/"approxDurationMs":"(\d+)"/);

    if (!match) return null;

    if (match[0].includes("approxDurationMs")) {
      return Math.round(Number(match[1]) / 1000) || null;
    }

    const seconds = Number(match[1]);
    return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
  } catch {
    return null;
  }
};

const fromYouTube = async (url, { timeoutMs }) => {
  const videoId = youtubeVideoId(url);

  if (!videoId) return null;

  const oembedUrl = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(
    `https://www.youtube.com/watch?v=${videoId}`,
  )}`;
  const response = await safeFetch(oembedUrl, {
    headers: { Accept: "application/json" },
    timeoutMs,
    maxBytes: 64 * 1024,
  });

  if (response.status !== 200) return null;

  const data = parseJson(response.body);

  if (!data?.title) return null;

  return {
    title: data.title,
    description: data.author_name ? `By ${data.author_name}` : "",
    thumbnail: data.thumbnail_url || null,
    siteName: data.provider_name || "YouTube",
    durationSeconds: await youTubeDuration(videoId, { timeoutMs }),
    stars: null,
    extra: { videoId, author: data.author_name || null },
  };
};

const fromVimeo = async (url, { timeoutMs }) => {
  const oembedUrl = `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url)}`;
  const response = await safeFetch(oembedUrl, {
    headers: { Accept: "application/json" },
    timeoutMs,
    maxBytes: 64 * 1024,
  });

  if (response.status !== 200) return null;

  const data = parseJson(response.body);

  if (!data?.title) return null;

  const duration = Number(data.duration);

  return {
    title: data.title,
    description: data.author_name ? `By ${data.author_name}` : "",
    thumbnail: data.thumbnail_url || null,
    siteName: data.provider_name || "Vimeo",
    durationSeconds: Number.isFinite(duration) && duration > 0 ? duration : null,
    stars: null,
  };
};

const fromGitHub = async (url, { timeoutMs }) => {
  const repo = githubRepo(url);

  if (!repo) return null;

  const headers = { Accept: "application/vnd.github+json" };

  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  const response = await safeFetch(
    `https://api.github.com/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`,
    { headers, timeoutMs, maxBytes: 256 * 1024 },
  );

  // Rate limited or missing: the public page still carries OpenGraph tags.
  if (response.status !== 200) return null;

  const data = parseJson(response.body);

  if (!data?.full_name) return null;

  return {
    title: data.full_name,
    description: data.description || "",
    thumbnail: data.owner?.avatar_url || null,
    siteName: "GitHub",
    durationSeconds: null,
    stars:
      typeof data.stargazers_count === "number" ? data.stargazers_count : null,
    extra: {
      language: data.language || null,
      forks: typeof data.forks_count === "number" ? data.forks_count : null,
    },
  };
};

const PROVIDERS = {
  youtube: fromYouTube,
  vimeo: fromVimeo,
  github: fromGitHub,
};

const getLinkMetadata = async (rawUrl, { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) => {
  const key = normalizeUrl(rawUrl);
  const cached = readCache(key);

  if (cached) {
    return { ...cached, cached: true };
  }

  const provider = detectProvider(key);
  const providerFetch = PROVIDERS[provider];

  let metadata = providerFetch
    ? await providerFetch(key, { timeoutMs })
    : null;

  // A provider endpoint that is rate limited or unavailable is not a failure:
  // the page itself still carries OpenGraph tags.
  if (!metadata) {
    metadata = await fromOpenGraph(key, { timeoutMs });
  }

  const result = {
    url: key,
    provider,
    title: metadata.title,
    description: metadata.description,
    thumbnail: metadata.thumbnail,
    siteName: metadata.siteName,
    durationSeconds: metadata.durationSeconds ?? null,
    stars: metadata.stars ?? null,
    fetchedAt: new Date().toISOString(),
    cached: false,
  };

  writeCache(key, result);

  return result;
};

module.exports = {
  getLinkMetadata,
  clearMetadataCache,
  normalizeUrl,
  CACHE_TTL_MS,
};
