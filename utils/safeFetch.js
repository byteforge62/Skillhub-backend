const axios = require("axios");

const { assertPublicHttpUrl } = require("./urlGuard");

/**
 * A small HTTP client for URLs that came from users. Unlike a plain axios call
 * it re-validates every redirect hop, reads at most `maxBytes` of the body, and
 * never throws on a non-2xx status — callers decide what a 404 or a 403 means.
 *
 * Bodies are read as streams rather than with `maxContentLength` so a large
 * page (a YouTube watch page is ~1.5 MB) keeps its status instead of failing
 * the whole check.
 */

const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_MAX_BYTES = 512 * 1024;
const MAX_REDIRECTS = 3;

const DEFAULT_HEADERS = {
  "User-Agent":
    "SkillHubLinkBot/1.0 (+https://skillhub.app; checking learning resources)",
  Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
  "Accept-Language": "en",
};

const readCapped = (stream, limit, timeoutMs) =>
  new Promise((resolve, reject) => {
    let body = "";
    let settled = false;
    let timer;

    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      if (typeof stream.destroy === "function") stream.destroy();

      if (error) reject(error);
      else resolve({ body: body.slice(0, limit), truncated: body.length >= limit });
    };

    timer = setTimeout(() => finish(), timeoutMs);

    stream.setEncoding?.("utf8");
    stream.on("data", (chunk) => {
      body += chunk;
      if (body.length >= limit) finish();
    });
    stream.on("end", () => finish());
    stream.on("error", (error) => finish(error));
  });

const requestOnce = async (target, { method, headers, timeoutMs, maxBytes }) => {
  const response = await axios.request({
    url: target.href,
    method,
    headers: { ...DEFAULT_HEADERS, ...headers },
    timeout: timeoutMs,
    maxRedirects: 0,
    responseType: "stream",
    validateStatus: () => true,
  });

  const responseHeaders = response.headers || {};
  const base = { status: response.status, headers: responseHeaders };

  // HEAD, redirects, errors and empty responses have no body worth reading.
  if (method === "HEAD" || response.status < 200 || response.status >= 300) {
    if (typeof response.data?.destroy === "function") response.data.destroy();

    return { ...base, body: "", truncated: false, finalUrl: target.href };
  }

  const { body, truncated } = await readCapped(response.data, maxBytes, timeoutMs);

  return { ...base, body, truncated, finalUrl: target.href };
};

const safeFetch = async (rawUrl, options = {}) => {
  const {
    method = "GET",
    headers = {},
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxBytes = DEFAULT_MAX_BYTES,
    maxRedirects = MAX_REDIRECTS,
  } = options;

  let target = await assertPublicHttpUrl(rawUrl);

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const result = await requestOnce(target, {
      method,
      headers,
      timeoutMs,
      maxBytes,
    });

    const location = result.headers?.location;
    const isRedirect = result.status >= 300 && result.status < 400;

    if (isRedirect && location && hop < maxRedirects) {
      // Every hop is validated again: a public URL may redirect to a private
      // address on purpose.
      target = await assertPublicHttpUrl(new URL(location, target).href);
      continue;
    }

    return result;
  }

  throw new Error("Too many redirects");
};

module.exports = safeFetch;
