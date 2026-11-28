const axios = require("axios");

const AppError = require("./AppError");
const logger = require("../config/logger");

/**
 * A thin OpenAI-compatible client. The recommended provider (Z.ai) speaks the
 * OpenAI API, and so do OpenAI, Azure-style gateways and most local servers, so
 * a base URL plus a key is all the configuration this needs.
 *
 * No key means no AI: callers get a 503 with the variable to set rather than
 * invented output.
 */

const DEFAULT_BASE_URL = "https://api.z.ai/api/paas/v4";
const REQUEST_TIMEOUT_MS = 30 * 1000;

const apiKey = () =>
  process.env.AI_API_KEY ||
  process.env.ZAI_API_KEY ||
  process.env.OPENAI_API_KEY ||
  "";

const baseUrl = () =>
  (
    process.env.AI_BASE_URL ||
    process.env.ZAI_API_BASE ||
    DEFAULT_BASE_URL
  ).replace(/\/+$/, "");

const chatModel = () => process.env.AI_CHAT_MODEL || "glm-4";
const embeddingModel = () => process.env.AI_EMBEDDING_MODEL || "embedding-3";

const isConfigured = () => Boolean(apiKey());

const post = async (path, body) => {
  if (!isConfigured()) {
    throw new AppError(
      "AI features are not configured. Set AI_API_KEY (or ZAI_API_KEY) on the server.",
      503,
    );
  }

  try {
    const response = await axios.post(`${baseUrl()}${path}`, body, {
      headers: {
        Authorization: `Bearer ${apiKey()}`,
        "Content-Type": "application/json",
      },
      timeout: REQUEST_TIMEOUT_MS,
      validateStatus: () => true,
    });

    if (response.status < 200 || response.status >= 300) {
      const detail =
        response.data?.error?.message ||
        response.data?.message ||
        `HTTP ${response.status}`;

      logger.warn(`AI provider rejected ${path}: ${detail}`);

      throw new AppError(`The AI provider rejected the request (${detail})`, 502);
    }

    return response.data;
  } catch (error) {
    if (error instanceof AppError) throw error;

    logger.warn(`AI provider request failed: ${error.message}`);

    throw new AppError("The AI provider could not be reached", 502);
  }
};

/** Returns one vector per input, in the same order. */
const createEmbeddings = async (inputs, { model = embeddingModel() } = {}) => {
  if (!Array.isArray(inputs) || inputs.length === 0) return [];

  const data = await post("/embeddings", { model, input: inputs });
  const rows = Array.isArray(data?.data) ? data.data : [];

  if (rows.length !== inputs.length) {
    throw new AppError("The embedding provider returned an incomplete batch", 502);
  }

  return rows
    .sort((left, right) => (left.index ?? 0) - (right.index ?? 0))
    .map((row) => {
      if (!Array.isArray(row.embedding) || row.embedding.length === 0) {
        throw new AppError("The embedding provider returned an empty vector", 502);
      }

      return row.embedding.map(Number);
    });
};

const createChatCompletion = async ({
  messages,
  model = chatModel(),
  responseFormat = { type: "json_object" },
  temperature = 0.2,
}) => {
  const data = await post("/chat/completions", {
    model,
    messages,
    temperature,
    ...(responseFormat ? { response_format: responseFormat } : {}),
  });

  const content = data?.choices?.[0]?.message?.content;

  if (typeof content !== "string" || content.trim() === "") {
    throw new AppError("The AI provider returned an empty answer", 502);
  }

  return { content, model: data?.model || model };
};

module.exports = {
  isConfigured,
  createEmbeddings,
  createChatCompletion,
  apiKey,
  baseUrl,
  chatModel,
  embeddingModel,
  DEFAULT_BASE_URL,
};
