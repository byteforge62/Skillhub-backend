const AppError = require("../utils/AppError");
const safeFetch = require("../utils/safeFetch");
const htmlToText = require("../utils/htmlToText");
const { parseLinkPreview, detectProvider } = require("../utils/linkPreview");

/**
 * One place to pull lesson material from the web.
 *
 * `searchSources` finds candidates through Google Programmable Search (the keys
 * live in the server environment, never in the browser). `readSource` takes one
 * URL, reads the page and turns it into a lesson draft: a title, a one-line
 * summary, a duration estimate and one Markdown text block. Nothing is
 * invented — a field that cannot be read is left empty for the author to fill
 * in, and the draft is only a proposal until the author saves it.
 */

const MAX_RESULTS = 8;
const MAX_CONTENT_CHARS = 12000;
const MIN_CONTENT_CHARS = 240;
const WORDS_PER_MINUTE = 200;
const MAX_DURATION_MINUTES = 120;

const SOURCE_TIMEOUT_MS = 9000;
const SOURCE_MAX_BYTES = 1024 * 1024;

const TRACKING_SUFFIX = /\s+[|·–—-]\s+[^|·–—-]{2,40}$/;

const parseJson = (body) => {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
};

const hostLabel = (url) => new URL(url).hostname.replace(/^www\./i, "");

/** Google titles usually end with " | Site name"; drop it when it repeats. */
const cleanTitle = (title, siteName) => {
  const value = String(title || "").trim();

  if (!value) return "";

  const suffix = TRACKING_SUFFIX.exec(value);
  if (!suffix) return value;

  const tail = suffix[0].replace(TRACKING_SUFFIX, "").replace(/^[\s|·–—-]+/, "");
  const site = String(siteName || "").trim();

  if (tail && site && !tail.toLowerCase().includes(site.toLowerCase())) return value;

  return value.slice(0, suffix.index).trim() || value;
};

/**
 * The readable part of a page. An `<article>` or `<main>` region is preferred;
 * otherwise navigation, headers, footers, asides and forms are stripped first,
 * because a scraped menu is not lesson content.
 */
const readableHtml = (html) => {
  const source = typeof html === "string" ? html : "";
  const article = source.match(/<article[\s\S]*?<\/article>/i);
  if (article) return article[0];

  const main = source.match(/<main[\s\S]*?<\/main>/i);
  if (main) return main[0];

  return source.replace(
    /<(nav|header|footer|aside|form|script|style|noscript|template)[\s\S]*?<\/\1>/gi,
    " ",
  );
};

const isWikipedia = (url) => {
  try {
    return /(^|\.)wikipedia\.org$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
};

/**
 * Wikipedia's rendered page is mostly interface chrome, so the article body is
 * read from the API as plain text instead of scraped from the HTML.
 */
const wikipediaArticleText = async (url) => {
  const parsed = new URL(url);
  const title = decodeURIComponent(
    parsed.pathname.replace(/^\/wiki\//, "").replace(/_/g, " "),
  ).trim();

  if (!title) return null;

  const api = new URL("/w/api.php", parsed.origin);
  api.searchParams.set("action", "query");
  api.searchParams.set("prop", "extracts");
  api.searchParams.set("explaintext", "1");
  api.searchParams.set("redirects", "1");
  api.searchParams.set("titles", title);
  api.searchParams.set("format", "json");

  const response = await safeFetch(api.href, {
    headers: { Accept: "application/json" },
    timeoutMs: SOURCE_TIMEOUT_MS,
    maxBytes: SOURCE_MAX_BYTES,
  });

  if (response.status !== 200) return null;

  const pages = parseJson(response.body)?.query?.pages;
  const extract = String(Object.values(pages || {})[0]?.extract || "").trim();

  return extract.length >= MIN_CONTENT_CHARS ? extract : null;
};

/** The first real sentence of the body: headings and captions are skipped. */
const firstParagraph = (text) =>
  String(text || "")
    .split(/\n+/)
    .map((line) => line.trim())
    .find((line) => line.length >= 80) || "";

const summarize = (text, limit = 280) => {
  const value = String(text || "").replace(/\s+/g, " ").trim();
  if (value.length <= limit) return value;

  const cut = value.slice(0, limit);
  const lastSpace = cut.lastIndexOf(" ");

  return `${cut.slice(0, lastSpace > 120 ? lastSpace : limit).trim()}…`;
};

const estimateMinutes = (text) => {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean).length;

  return Math.min(
    MAX_DURATION_MINUTES,
    Math.max(1, Math.round(words / WORDS_PER_MINUTE)),
  );
};

const isConfigured = () =>
  Boolean(process.env.GOOGLE_API_KEY && process.env.GOOGLE_CX_ID);

const SEARCH_TIMEOUT_MS = 8000;
const SEARCH_MAX_BYTES = 512 * 1024;

const googleSearch = async (query, limit) => {
  const url = new URL("https://www.googleapis.com/customsearch/v1");
  url.searchParams.set("key", process.env.GOOGLE_API_KEY);
  url.searchParams.set("cx", process.env.GOOGLE_CX_ID);
  url.searchParams.set("q", query);
  url.searchParams.set("num", String(Math.min(Math.max(limit, 1), 10)));
  url.searchParams.set("safe", "active");

  const response = await safeFetch(url.href, {
    headers: { Accept: "application/json" },
    timeoutMs: SEARCH_TIMEOUT_MS,
    maxBytes: 256 * 1024,
  });

  if (response.status !== 200) {
    throw new AppError(
      `Web search failed with HTTP ${response.status}`,
      503,
    );
  }

  const data = parseJson(response.body);

  if (!data) {
    throw new AppError("Web search returned an unreadable response", 502);
  }

  return (Array.isArray(data.items) ? data.items : [])
    .filter((item) => item && typeof item.link === "string")
    .map((item) => ({
      title: cleanTitle(item.title, item.displayLink),
      url: item.link,
      siteName: item.displayLink || hostLabel(item.link),
      snippet: summarize(item.snippet, 220),
      thumbnail: item.pagemap?.cse_thumbnail?.[0]?.src || null,
    }));
};

/**
 * Keyless fallback. The encyclopaedia covers the theory behind most lessons and
 * needs no account, so the import flow still works when the programmable
 * search is unconfigured, restricted or out of quota.
 */
const wikipediaSearch = async (query, limit) => {
  const url = new URL("https://en.wikipedia.org/w/api.php");
  url.searchParams.set("action", "query");
  url.searchParams.set("list", "search");
  url.searchParams.set("srsearch", query);
  url.searchParams.set("srlimit", String(Math.min(Math.max(limit, 1), 10)));
  url.searchParams.set("format", "json");

  const response = await safeFetch(url.href, {
    headers: { Accept: "application/json" },
    timeoutMs: SEARCH_TIMEOUT_MS,
    maxBytes: SEARCH_MAX_BYTES,
  });

  if (response.status !== 200) return [];

  const data = parseJson(response.body);
  const items = Array.isArray(data?.query?.search) ? data.query.search : [];

  return items.map((item) => ({
    title: String(item.title || "Untitled"),
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(
      String(item.title || "").replace(/\s+/g, "_"),
    )}`,
    siteName: "Wikipedia",
    snippet: summarize(htmlToText(item.snippet || "", { maxChars: 400 }), 220),
    thumbnail: null,
  }));
};

const searchSources = async (query, { limit = MAX_RESULTS } = {}) => {
  let googleError = null;
  let results = [];

  if (isConfigured()) {
    try {
      results = await googleSearch(query, limit);
    } catch (error) {
      // A restricted key or an exhausted quota is not the author's problem:
      // fall through to the keyless source instead of failing the search.
      googleError = error;
    }
  }

  if (results.length > 0) {
    return { query, provider: "google", results };
  }

  const fallback = await wikipediaSearch(query, limit);

  if (fallback.length > 0) {
    return { query, provider: "wikipedia", results: fallback };
  }

  if (googleError) throw googleError;

  return { query, provider: "none", results: [] };
};

const readSource = async (rawUrl) => {
  const url = String(rawUrl || "").trim();

  if (!url) {
    throw new AppError("Enter a link to read", 400);
  }

  const response = await safeFetch(url, {
    timeoutMs: SOURCE_TIMEOUT_MS,
    maxBytes: SOURCE_MAX_BYTES,
  });

  if (response.status >= 400) {
    throw new AppError(
      `That page answered with HTTP ${response.status}`,
      502,
    );
  }

  const finalUrl = response.finalUrl || url;
  const preview = parseLinkPreview(response.body, finalUrl);
  const siteName = preview.siteName || hostLabel(finalUrl);
  const title = cleanTitle(preview.title, siteName) || siteName;

  const article = isWikipedia(finalUrl)
    ? await wikipediaArticleText(finalUrl)
    : null;

  const text = (
    article || htmlToText(readableHtml(response.body), { maxChars: MAX_CONTENT_CHARS })
  ).slice(0, MAX_CONTENT_CHARS);

  if (text.length < MIN_CONTENT_CHARS) {
    throw new AppError(
      "This page did not expose enough readable text to make a lesson. Try a different source.",
      422,
    );
  }

  // The source stays attached to the content it came from, so a learner can
  // follow the attribution and the author can replace or remove it.
  const content = `${text}\n\n---\n\nSource: [${title}](${finalUrl})`;

  return {
    title: title.slice(0, 200),
    description: summarize(preview.description || firstParagraph(text), 240),
    durationMinutes: estimateMinutes(text),
    content,
    blocks: [{ type: "text", order: 1, data: { content } }],
    source: {
      url: finalUrl,
      siteName,
      provider: detectProvider(finalUrl),
      thumbnail: preview.thumbnail || null,
    },
  };
};

module.exports = {
  searchSources,
  readSource,
  cleanTitle,
  estimateMinutes,
  isConfigured,
};
