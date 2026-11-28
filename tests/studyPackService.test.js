jest.mock("../utils/aiClient", () => ({
  isConfigured: jest.fn(() => true),
  createChatCompletion: jest.fn(),
  chatModel: jest.fn(() => "glm-4"),
  embeddingModel: jest.fn(() => "embedding-3"),
}));

jest.mock("../utils/safeFetch", () => jest.fn());

const aiClient = require("../utils/aiClient");
const safeFetch = require("../utils/safeFetch");
const {
  buildStudyPack,
  parsePayload,
} = require("../services/StudyPackService");

const validPack = {
  summary: [
    "Flexbox aligns items along a main axis.",
    "justify-content handles the main axis.",
    "align-items handles the cross axis.",
  ],
  flashcards: [
    { question: "Which axis does justify-content control?", answer: "The main axis." },
    { question: "Which axis does align-items control?", answer: "The cross axis." },
    { question: "What does display: flex do?", answer: "Creates a flex container." },
    { question: "What is the default flex-direction?", answer: "row." },
    { question: "How do you wrap flex items?", answer: "flex-wrap: wrap." },
  ],
};

const longArticle = `<html><head><style>.x{color:red}</style></head><body>
  <script>console.log("noise")</script>
  <p>${"Flexbox is a one-dimensional layout model that distributes space between items. ".repeat(8)}</p>
</body></html>`;

describe("study pack service", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    aiClient.isConfigured.mockReturnValue(true);
  });

  it("refuses to run without an AI key", async () => {
    aiClient.isConfigured.mockReturnValue(false);

    await expect(
      buildStudyPack({ text: "a".repeat(400) }),
    ).rejects.toMatchObject({ statusCode: 503 });

    expect(aiClient.createChatCompletion).not.toHaveBeenCalled();
  });

  it("rejects notes that are too short to summarise", async () => {
    await expect(buildStudyPack({ text: "too short" })).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("builds a summary and five flashcards from pasted notes", async () => {
    aiClient.createChatCompletion.mockResolvedValue({
      content: JSON.stringify(validPack),
      model: "glm-4",
    });

    const pack = await buildStudyPack({
      text: "Notes about flexbox. ".repeat(20),
      title: "Flexbox notes",
    });

    expect(pack.summary).toHaveLength(3);
    expect(pack.flashcards).toHaveLength(5);
    expect(pack.source.kind).toBe("text");
    expect(pack.model).toBe("glm-4");
    expect(aiClient.createChatCompletion).toHaveBeenCalledTimes(1);

    const [{ messages }] = aiClient.createChatCompletion.mock.calls[0];
    expect(messages[0].role).toBe("system");
    expect(messages[1].content).toContain("Flexbox notes");
  });

  it("reads a shared article URL through the guarded fetch", async () => {
    safeFetch.mockResolvedValue({
      status: 200,
      headers: {},
      body: longArticle,
      finalUrl: "https://example.com/flexbox",
    });
    aiClient.createChatCompletion.mockResolvedValue({
      content: JSON.stringify(validPack),
      model: "glm-4",
    });

    const pack = await buildStudyPack({ url: "https://example.com/flexbox" });

    expect(safeFetch).toHaveBeenCalledWith(
      "https://example.com/flexbox",
      expect.objectContaining({ maxBytes: expect.any(Number) }),
    );
    expect(pack.source).toMatchObject({
      kind: "url",
      url: "https://example.com/flexbox",
    });
    expect(pack.source.characters).toBeGreaterThan(200);

    const [{ messages }] = aiClient.createChatCompletion.mock.calls[0];
    expect(messages[1].content).not.toContain("<script>");
  });

  it("rejects a page with no readable text", async () => {
    safeFetch.mockResolvedValue({
      status: 200,
      headers: {},
      body: "<html><body><nav></nav></body></html>",
      finalUrl: "https://example.com/empty",
    });

    await expect(
      buildStudyPack({ url: "https://example.com/empty" }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(aiClient.createChatCompletion).not.toHaveBeenCalled();
  });

  it("accepts JSON wrapped in a code fence", () => {
    expect(
      parsePayload("```json\n" + JSON.stringify(validPack) + "\n```"),
    ).toEqual(validPack);
  });

  it("treats unusable model output as an upstream failure", async () => {
    aiClient.createChatCompletion.mockResolvedValue({
      content: "Sure! Here are some flashcards you can use.",
      model: "glm-4",
    });

    await expect(
      buildStudyPack({ text: "Notes about flexbox. ".repeat(20) }),
    ).rejects.toMatchObject({ statusCode: 502 });
  });

  it("rejects a pack with the wrong number of cards", async () => {
    aiClient.createChatCompletion.mockResolvedValue({
      content: JSON.stringify({
        summary: validPack.summary.slice(0, 2),
        flashcards: validPack.flashcards.slice(0, 4),
      }),
      model: "glm-4",
    });

    await expect(
      buildStudyPack({ text: "Notes about flexbox. ".repeat(20) }),
    ).rejects.toMatchObject({ statusCode: 502 });
  });
});
