/**
 * Parsing helpers for the link metadata scraper. Kept free of network calls so
 * every rule here can be unit tested against a saved page.
 */

const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

const decodeEntities = (value) =>
  String(value)
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) =>
      String.fromCharCode(parseInt(code, 16)),
    )
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (whole, name) => {
      return Object.prototype.hasOwnProperty.call(ENTITIES, name)
        ? ENTITIES[name]
        : whole;
    });

const attribute = (tag, name) => {
  const match = tag.match(
    new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i"),
  );

  if (!match) return "";

  return match[2] ?? match[3] ?? match[4] ?? "";
};

/** All the meta/link tags of a page, keyed by property, name or itemprop. */
const readMeta = (html) => {
  const map = new Map();
  const tags = html.match(/<meta\b[^>]*>/gi) || [];

  tags.forEach((tag) => {
    const key = (
      attribute(tag, "property") ||
      attribute(tag, "name") ||
      attribute(tag, "itemprop")
    )
      .trim()
      .toLowerCase();
    const value = attribute(tag, "content").trim();

    if (!key || !value || map.has(key)) return;

    map.set(key, decodeEntities(value));
  });

  return map;
};

const firstOf = (map, keys) => {
  for (const key of keys) {
    const value = map.get(key);
    if (value) return value;
  }

  return "";
};

const absoluteUrl = (value, baseUrl) => {
  if (!value) return null;

  try {
    return new URL(value, baseUrl).href;
  } catch {
    return null;
  }
};

/** "PT1H2M3S" (ISO 8601) or a plain number of seconds. Null when unknown. */
const parseIsoDuration = (value) => {
  if (value === null || value === undefined || value === "") return null;

  const text = String(value).trim();

  if (/^\d+(\.\d+)?$/.test(text)) {
    const seconds = Math.round(Number(text));
    return Number.isFinite(seconds) ? seconds : null;
  }

  const match = text.match(
    /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i,
  );

  if (!match) return null;

  const [, days, hours, minutes, seconds] = match;
  const total =
    Number(days || 0) * 86400 +
    Number(hours || 0) * 3600 +
    Number(minutes || 0) * 60 +
    Math.round(Number(seconds || 0));

  return total > 0 ? total : null;
};

const readJsonLdDuration = (html) => {
  const scripts = html.match(
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  );

  if (!scripts) return null;

  for (const script of scripts) {
    const match = script.match(/"duration"\s*:\s*"([^"]+)"/i);

    if (match) {
      const seconds = parseIsoDuration(match[1]);
      if (seconds) return seconds;
    }
  }

  return null;
};

const readHtmlTitle = (html) => {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);

  if (!match) return "";

  return decodeEntities(match[1]).replace(/\s+/g, " ").trim();
};

/**
 * OpenGraph first, then Twitter cards, then the document's own title. Values
 * that are missing stay empty rather than being invented.
 */
const parseLinkPreview = (html, baseUrl) => {
  const page = typeof html === "string" ? html : "";
  const meta = readMeta(page);

  const title =
    firstOf(meta, ["og:title", "twitter:title"]) ||
    readHtmlTitle(page) ||
    firstOf(meta, ["headline"]);

  const description = firstOf(meta, [
    "og:description",
    "twitter:description",
    "description",
  ]);

  const thumbnail = absoluteUrl(
    firstOf(meta, [
      "og:image:secure_url",
      "og:image",
      "twitter:image",
      "twitter:image:src",
    ]),
    baseUrl,
  );

  const siteName = firstOf(meta, ["og:site_name", "twitter:site"]);

  const durationSeconds =
    parseIsoDuration(firstOf(meta, ["og:video:duration", "video:duration"])) ||
    readJsonLdDuration(page);

  return {
    title: title.trim().slice(0, 300),
    description: description.trim().slice(0, 600),
    thumbnail,
    siteName: siteName.trim().slice(0, 120),
    durationSeconds: durationSeconds || null,
  };
};

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "www.youtu.be",
]);

const youtubeVideoId = (url) => {
  const parsed = url instanceof URL ? url : new URL(url);
  const host = parsed.hostname.toLowerCase();

  if (host === "youtu.be") {
    const id = parsed.pathname.split("/").filter(Boolean)[0];
    return id || null;
  }

  if (!YOUTUBE_HOSTS.has(host)) return null;

  const fromQuery = parsed.searchParams.get("v");
  if (fromQuery) return fromQuery;

  const match = parsed.pathname.match(
    /^\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{6,})/,
  );

  return match ? match[1] : null;
};

const githubRepo = (url) => {
  const parsed = url instanceof URL ? url : new URL(url);

  if (!["github.com", "www.github.com"].includes(parsed.hostname.toLowerCase())) {
    return null;
  }

  const [owner, name] = parsed.pathname.split("/").filter(Boolean);

  if (!owner || !name) return null;

  return {
    owner,
    name: name.replace(/\.git$/i, ""),
  };
};

const detectProvider = (url) => {
  const parsed = url instanceof URL ? url : new URL(url);
  const host = parsed.hostname.toLowerCase();

  if (YOUTUBE_HOSTS.has(host) && youtubeVideoId(parsed)) return "youtube";
  if (["vimeo.com", "www.vimeo.com", "player.vimeo.com"].includes(host)) {
    return "vimeo";
  }
  if (githubRepo(parsed)) return "github";

  return "web";
};

module.exports = {
  parseLinkPreview,
  parseIsoDuration,
  detectProvider,
  youtubeVideoId,
  githubRepo,
  decodeEntities,
};
