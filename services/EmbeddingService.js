const crypto = require("crypto");

const aiClient = require("../utils/aiClient");
const local = require("../utils/localEmbedding");
const logger = require("../config/logger");

/**
 * One embedding interface for the whole app.
 *
 * When an AI key is present the embeddings come from the provider; otherwise a
 * deterministic local vectoriser is used so indexing and search keep working.
 * Every vector is stored with the provider and model that produced it, and
 * search only compares vectors from the same pair — otherwise scores would mix
 * two incompatible spaces.
 */

const LOCAL_PROVIDER = "local";
const REMOTE_PROVIDER = "remote";
const MAX_INPUT_CHARS = 8000;
const BATCH_SIZE = 32;

const activeProvider = () => {
  if (process.env.EMBEDDING_PROVIDER === "local") {
    return { provider: LOCAL_PROVIDER, model: local.MODEL };
  }

  if (aiClient.isConfigured()) {
    return { provider: REMOTE_PROVIDER, model: aiClient.embeddingModel() };
  }

  return { provider: LOCAL_PROVIDER, model: local.MODEL };
};

const prepare = (text) => String(text || "").slice(0, MAX_INPUT_CHARS);

const embedText = async (text) => {
  const input = prepare(text);
  const info = activeProvider();

  if (info.provider === REMOTE_PROVIDER) {
    try {
      const [vector] = await aiClient.createEmbeddings([input]);

      return { vector: local.l2Normalize(vector), ...info };
    } catch (error) {
      logger.warn(`Embedding provider failed, using local vectors: ${error.message}`);
    }
  }

  return {
    vector: local.vectorize(input),
    provider: LOCAL_PROVIDER,
    model: local.MODEL,
  };
};

/** Batched form used by the indexing worker. */
const embedMany = async (texts) => {
  const inputs = texts.map(prepare);
  const info = activeProvider();

  if (info.provider === REMOTE_PROVIDER) {
    try {
      const vectors = [];

      for (let index = 0; index < inputs.length; index += BATCH_SIZE) {
        const batch = inputs.slice(index, index + BATCH_SIZE);
        const batchVectors = await aiClient.createEmbeddings(batch);

        vectors.push(...batchVectors.map((vector) => local.l2Normalize(vector)));
      }

      if (vectors.length === inputs.length) {
        return vectors.map((vector) => ({ vector, ...info }));
      }
    } catch (error) {
      logger.warn(`Embedding batch failed, using local vectors: ${error.message}`);
    }
  }

  return inputs.map((input) => ({
    vector: local.vectorize(input),
    provider: LOCAL_PROVIDER,
    model: local.MODEL,
  }));
};

const hashText = (text) =>
  crypto.createHash("sha1").update(String(text || "")).digest("hex");

module.exports = {
  embedText,
  embedMany,
  activeProvider,
  hashText,
  cosineSimilarity: local.cosineSimilarity,
  LOCAL_PROVIDER,
  REMOTE_PROVIDER,
};
