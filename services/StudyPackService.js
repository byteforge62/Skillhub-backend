const { z } = require("zod");

const aiClient = require("../utils/aiClient");
const safeFetch = require("../utils/safeFetch");
const htmlToText = require("../utils/htmlToText");
const AppError = require("../utils/AppError");

/**
 * Three-bullet TL;DR plus five revision flashcards from pasted notes or an
 * article URL.
 *
 * The model is asked for strict JSON and the answer is validated before it is
 * returned: a malformed or invented-shape reply becomes a 502, never a
 * half-filled study pack.
 */

const MIN_SOURCE_CHARS = 200;
const MAX_SOURCE_CHARS = 15000;
const FETCH_MAX_BYTES = 1500 * 1024;

const payloadSchema = z.object({
  summary: z.array(z.string().trim().min(10).max(320)).length(3),
  flashcards: z
    .array(
      z.object({
        question: z.string().trim().min(5).max(300),
        answer: z.string().trim().min(1).max(600),
      }),
    )
    .length(5),
});

const SYSTEM_PROMPT = `You write revision material for a software-learning platform.
Reply with JSON only — no prose, no markdown fences.
Shape: {"summary": ["...", "...", "..."], "flashcards": [{"question": "...", "answer": "..."}]}
Rules:
- exactly 3 summary bullets, each a full sentence under 160 characters
- exactly 5 flashcards, each question answerable from the source alone
- answers under 220 characters
- use only facts stated in the source; never add outside knowledge`;

const stripFences = (content) =>
  String(content)
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```$/i, "")
    .trim();

const parsePayload = (content) => {
  const cleaned = stripFences(content);
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");

  if (start === -1 || end === -1 || end <= start) return null;

  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
};

const resolveSource = async ({ text, url, title } = {}) => {
  const pasted = typeof text === "string" ? text.trim() : "";

  if (pasted.length >= MIN_SOURCE_CHARS) {
    return {
      kind: "text",
      url: null,
      title: title?.trim() || null,
      text: pasted.slice(0, MAX_SOURCE_CHARS),
    };
  }

  if (pasted.length > 0 && !url) {
    throw new AppError(
      `Add at least ${MIN_SOURCE_CHARS} characters so there is something to summarise`,
      400,
    );
  }

  if (!url) {
    throw new AppError("Provide note text or an article URL", 400);
  }

  const response = await safeFetch(url, { maxBytes: FETCH_MAX_BYTES });

  if (response.status >= 400) {
    throw new AppError(`That link answered with HTTP ${response.status}`, 502);
  }

  const extracted = htmlToText(response.body, { maxChars: MAX_SOURCE_CHARS });

  if (extracted.length < MIN_SOURCE_CHARS) {
    throw new AppError(
      "That page did not contain enough readable text to summarise",
      400,
    );
  }

  return {
    kind: "url",
    url: response.finalUrl || url,
    title: title?.trim() || null,
    text: extracted,
  };
};

const buildStudyPack = async ({ text, url, title } = {}) => {
  if (!aiClient.isConfigured()) {
    throw new AppError(
      "Study packs are not configured. Set AI_API_KEY (or ZAI_API_KEY) on the server.",
      503,
    );
  }

  const source = await resolveSource({ text, url, title });

  const { content, model } = await aiClient.createChatCompletion({
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: [
          source.title ? `Title: ${source.title}` : null,
          "Source:",
          source.text,
        ]
          .filter(Boolean)
          .join("\n"),
      },
    ],
  });

  const parsed = payloadSchema.safeParse(parsePayload(content));

  if (!parsed.success) {
    throw new AppError(
      "The model returned an unusable study pack. Try again, or shorten the notes.",
      502,
    );
  }

  return {
    summary: parsed.data.summary,
    flashcards: parsed.data.flashcards,
    source: {
      kind: source.kind,
      url: source.url,
      title: source.title,
      characters: source.text.length,
    },
    model,
    generatedAt: new Date().toISOString(),
  };
};

module.exports = {
  buildStudyPack,
  resolveSource,
  parsePayload,
  payloadSchema,
  MIN_SOURCE_CHARS,
};
