const http = require("http");
const express = require("express");
const jwt = require("jsonwebtoken");
const request = require("supertest");

jest.mock("../services/SemanticSearchService", () => ({
  search: jest.fn(),
}));

jest.mock("../services/StudyPackService", () => ({
  buildStudyPack: jest.fn(),
}));

jest.mock("../services/DuplicateDetectionService", () => ({
  findDuplicates: jest.fn(),
}));

const SemanticSearchService = require("../services/SemanticSearchService");
const StudyPackService = require("../services/StudyPackService");
const DuplicateDetectionService = require("../services/DuplicateDetectionService");

const searchRoutes = require("../routes/SearchRoutes");
const aiRoutes = require("../routes/AiRoutes");
const resourceRoutes = require("../routes/ResourceRoutes");
const errorHandler = require("../middleware/errorHandler");

const app = express();
app.use(express.json());
app.use(searchRoutes);
app.use(aiRoutes);
app.use(resourceRoutes);
app.use(errorHandler);

const tokenFor = (role = "user") =>
  jwt.sign({ id: "507f1f77bcf86cd799439011", role }, process.env.ACCESS_TOKEN_SECRET);

describe("search, study pack and duplicate routes", () => {
  let server;
  let baseUrl;

  beforeAll(async () => {
    process.env.ACCESS_TOKEN_SECRET = "test-search-secret";
    server = http.createServer(app);

    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });

    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("rejects a search query that is too short", async () => {
    const response = await request(baseUrl).get("/search?q=a");

    expect(response.status).toBe(400);
    expect(SemanticSearchService.search).not.toHaveBeenCalled();
  });

  it("passes the query through to the semantic search", async () => {
    SemanticSearchService.search.mockResolvedValue({
      query: "center a div",
      provider: "local",
      model: "hash-256-v1",
      results: [{ kind: "course", id: "c1", title: "Flexbox", score: 0.81 }],
    });

    const response = await request(baseUrl).get("/search?q=center%20a%20div");

    expect(response.status).toBe(200);
    expect(response.body.data.results[0].title).toBe("Flexbox");
    expect(SemanticSearchService.search).toHaveBeenCalledWith({
      query: "center a div",
      type: "all",
      limit: 10,
    });
  });

  it("bounds the result limit", async () => {
    const response = await request(baseUrl).get("/search?q=grid&limit=500");

    expect(response.status).toBe(400);
    expect(SemanticSearchService.search).not.toHaveBeenCalled();
  });

  it("requires authentication for a study pack", async () => {
    const response = await request(baseUrl)
      .post("/study-pack")
      .send({ text: "notes" });

    expect(response.status).toBe(401);
    expect(StudyPackService.buildStudyPack).not.toHaveBeenCalled();
  });

  it("rejects a study pack request with no source", async () => {
    const response = await request(baseUrl)
      .post("/study-pack")
      .set("Authorization", `Bearer ${tokenFor()}`)
      .send({});

    expect(response.status).toBe(400);
    expect(StudyPackService.buildStudyPack).not.toHaveBeenCalled();
  });

  it("returns a generated study pack", async () => {
    StudyPackService.buildStudyPack.mockResolvedValue({
      summary: ["one", "two", "three"],
      flashcards: [],
    });

    const response = await request(baseUrl)
      .post("/study-pack")
      .set("Authorization", `Bearer ${tokenFor()}`)
      .send({ text: "Long notes about CSS layout.", title: "Layout" });

    expect(response.status).toBe(200);
    expect(response.body.data.summary).toHaveLength(3);
    expect(StudyPackService.buildStudyPack).toHaveBeenCalledWith({
      text: "Long notes about CSS layout.",
      title: "Layout",
    });
  });

  it("requires authentication for the duplicate check", async () => {
    const response = await request(baseUrl)
      .post("/resources/duplicates")
      .send({ title: "Flexbox basics" });

    expect(response.status).toBe(401);
    expect(DuplicateDetectionService.findDuplicates).not.toHaveBeenCalled();
  });

  it("reports an existing URL as a duplicate", async () => {
    DuplicateDetectionService.findDuplicates.mockResolvedValue({
      exactUrlMatch: { id: "r1", title: "Existing", url: "https://example.com/a" },
      similar: [],
      isDuplicate: true,
    });

    const response = await request(baseUrl)
      .post("/resources/duplicates")
      .set("Authorization", `Bearer ${tokenFor()}`)
      .send({ url: "https://example.com/a" });

    expect(response.status).toBe(200);
    expect(response.body.data.isDuplicate).toBe(true);
    expect(response.body.data.exactUrlMatch.id).toBe("r1");
  });

  it("rejects a duplicate check with nothing to compare", async () => {
    const response = await request(baseUrl)
      .post("/resources/duplicates")
      .set("Authorization", `Bearer ${tokenFor()}`)
      .send({ type: "link" });

    expect(response.status).toBe(400);
    expect(DuplicateDetectionService.findDuplicates).not.toHaveBeenCalled();
  });
});
