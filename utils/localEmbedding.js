/**
 * Deterministic local embeddings.
 *
 * This is the fallback used when no embedding API key is configured. It is a
 * hashed lexical vectoriser, not a neural model: related spellings and a small
 * hand-written expansion table land near each other, but true paraphrase
 * matching ("how to center a div" -> "Flexbox alignment") needs the API
 * provider. Keeping it local means search, indexing and duplicate checks work
 * out of the box, and every test runs without a network call.
 */

const DIMENSIONS = 256;
const MODEL = "hash-256-v1";

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "of", "to", "in", "for", "on", "with", "how",
  "what", "why", "when", "where", "which", "is", "are", "was", "were", "be",
  "been", "being", "can", "could", "should", "would", "do", "does", "did", "i",
  "my", "me", "you", "your", "it", "its", "this", "that", "these", "those",
  "from", "by", "at", "as", "into", "about", "will", "we", "they", "them",
  "their", "not", "but", "if", "then", "than", "so", "up", "out", "use",
  "using", "used", "get", "got", "let", "make",
]);

/**
 * A deliberately small thesaurus for the subjects this platform teaches. It
 * only nudges the lexical fallback; the API provider replaces it entirely.
 */
const EXPANSIONS = {
  center: ["align", "centre", "middle", "layout"],
  centre: ["center", "align", "middle"],
  align: ["center", "centre", "layout"],
  alignment: ["align", "center", "layout"],
  div: ["element", "layout", "html"],
  flexbox: ["layout", "flex", "grid"],
  flex: ["flexbox", "layout"],
  grid: ["layout", "flexbox"],
  layout: ["flexbox", "grid", "position"],
  responsive: ["breakpoint", "media", "mobile"],
  dijkstra: ["shortest", "path", "graph"],
  bfs: ["breadth", "graph", "traversal"],
  dfs: ["depth", "graph", "traversal"],
  graph: ["node", "edge", "path", "traversal"],
  sql: ["database", "query", "join"],
  database: ["sql", "query", "schema"],
  mongo: ["database", "nosql", "document"],
  react: ["component", "jsx", "hook"],
  hook: ["react", "state", "effect"],
  javascript: ["js", "script"],
  typescript: ["ts", "types"],
  async: ["promise", "await", "concurrency"],
  git: ["commit", "branch", "merge"],
  api: ["rest", "endpoint", "http"],
  regex: ["pattern", "match"],
  recursion: ["recursive", "base"],
  array: ["list", "index", "slice"],
  object: ["property", "key"],
  css: ["style", "layout"],
  html: ["markup", "dom"],
};

const tokenize = (text) =>
  String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9+#.]+/g, " ")
    .split(/\s+/)
    .map((token) => token.replace(/^\.+|\.+$/g, ""))
    .filter((token) => token.length > 1 && !STOPWORDS.has(token));

/**
 * Conservative suffix stripping so "centering"/"centered"/"center" share a
 * feature. Only the plural and tense endings that are safe to fold are removed:
 * stripping "-er" would turn "center" into "cent" and split it from
 * "centering".
 */
const stem = (token) => {
  if (token.length <= 4) return token;
  if (token.endsWith("ies") && token.length > 5) return `${token.slice(0, -3)}y`;
  if (token.endsWith("ing") && token.length > 5) return token.slice(0, -3);
  if (token.endsWith("ed") && token.length > 4) return token.slice(0, -2);
  if (token.endsWith("es") && token.length > 4) return token.slice(0, -2);
  if (token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);

  return token;
};

/** FNV-1a, 32-bit. */
const hash = (value) => {
  let result = 2166136261;

  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }

  return result >>> 0;
};

const addFeature = (vector, feature, weight) => {
  const index = hash(feature) % DIMENSIONS;
  const sign = hash(`sign:${feature}`) % 2 === 0 ? 1 : -1;

  vector[index] += sign * weight;
};

const l2Normalize = (vector) => {
  const magnitude = Math.sqrt(
    vector.reduce((total, value) => total + value * value, 0),
  );

  if (magnitude === 0) return vector;

  return vector.map((value) => value / magnitude);
};

const vectorize = (text) => {
  const vector = new Array(DIMENSIONS).fill(0);
  const tokens = tokenize(text).map(stem);

  tokens.forEach((token, index) => {
    addFeature(vector, token, 1);

    // Bigrams keep word order meaningful ("div center" vs "center div").
    if (index > 0) {
      addFeature(vector, `${tokens[index - 1]}_${token}`, 0.6);
    }

    const expansions = EXPANSIONS[token];

    if (expansions) {
      expansions.forEach((related) => addFeature(vector, stem(related), 0.45));
    }
  });

  return l2Normalize(vector);
};

const cosineSimilarity = (left, right) => {
  if (!Array.isArray(left) || !Array.isArray(right)) return 0;
  if (left.length === 0 || left.length !== right.length) return 0;

  let dot = 0;
  let leftMagnitude = 0;
  let rightMagnitude = 0;

  for (let index = 0; index < left.length; index += 1) {
    dot += left[index] * right[index];
    leftMagnitude += left[index] * left[index];
    rightMagnitude += right[index] * right[index];
  }

  if (leftMagnitude === 0 || rightMagnitude === 0) return 0;

  return dot / (Math.sqrt(leftMagnitude) * Math.sqrt(rightMagnitude));
};

module.exports = {
  vectorize,
  tokenize,
  cosineSimilarity,
  l2Normalize,
  DIMENSIONS,
  MODEL,
};
