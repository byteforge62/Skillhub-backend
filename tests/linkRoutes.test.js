const http = require("http");
const express = require("express");
const jwt = require("jsonwebtoken");
const request = require("supertest");

const LinkMetadataService = require("../services/LinkMetadataService");
const LinkHealthService = require("../services/LinkHealthService");
const linkMetadataRoutes = require("../routes/LinkMetadataRoutes");
const linkHealthRoutes = require("../routes/LinkHealthRoutes");
const errorHandler = require("../middleware/errorHandler");

jest.mock("../services/LinkMetadataService", () => ({
  getLinkMetadata: jest.fn(),
}));

jest.mock("../services/LinkHealthService", () => ({
  getLinkHealthSummary: jest.fn(),
  sweepResources: jest.fn(),
}));

const app = express();
app.use(express.json());
app.use(linkMetadataRoutes);
app.use(linkHealthRoutes);
app.use(errorHandler);

const tokenFor = (role = "user") =>
  jwt.sign({ id: "507f1f77bcf86cd799439011", role }, process.env.ACCESS_TOKEN_SECRET);

describe("link metadata and link health routes", () => {
  // supertest's implicit app.listen(0) does not report an address on this
  // Node version, so the server is started explicitly and addressed by URL.
  let server;
  let baseUrl;

  beforeAll(async () => {
    process.env.ACCESS_TOKEN_SECRET = "test-link-secret";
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

  it("requires authentication for link previews", async () => {
    const response = await request(baseUrl)
      .post("/links/metadata")
      .send({ url: "https://example.com" });

    expect(response.status).toBe(401);
    expect(LinkMetadataService.getLinkMetadata).not.toHaveBeenCalled();
  });

  it("rejects non-HTTP URLs before any fetch happens", async () => {
    const response = await request(baseUrl)
      .post("/links/metadata")
      .set("Authorization", `Bearer ${tokenFor()}`)
      .send({ url: "javascript:alert(1)" });

    expect(response.status).toBe(400);
    expect(LinkMetadataService.getLinkMetadata).not.toHaveBeenCalled();
  });

  it("returns the metadata for a valid URL", async () => {
    LinkMetadataService.getLinkMetadata.mockResolvedValue({
      url: "https://github.com/facebook/react",
      provider: "github",
      title: "facebook/react",
      stars: 231000,
    });

    const response = await request(baseUrl)
      .post("/links/metadata")
      .set("Authorization", `Bearer ${tokenFor()}`)
      .send({ url: "https://github.com/facebook/react" });

    expect(response.status).toBe(200);
    expect(response.body.data.stars).toBe(231000);
    expect(LinkMetadataService.getLinkMetadata).toHaveBeenCalledWith(
      "https://github.com/facebook/react",
    );
  });

  it("keeps the link health summary admin only", async () => {
    const asUser = await request(baseUrl)
      .get("/link-health/summary")
      .set("Authorization", `Bearer ${tokenFor("user")}`);
    LinkHealthService.getLinkHealthSummary.mockResolvedValue({
      total: 4,
      byStatus: { unchecked: 0, ok: 3, broken: 1, restricted: 0, unreachable: 0 },
    });
    const asAdmin = await request(baseUrl)
      .get("/link-health/summary")
      .set("Authorization", `Bearer ${tokenFor("admin")}`);

    expect(asUser.status).toBe(403);
    expect(asAdmin.status).toBe(200);
    expect(asAdmin.body.data.byStatus.broken).toBe(1);
  });

  it("runs a manual sweep with a bounded batch", async () => {
    LinkHealthService.sweepResources.mockResolvedValue({
      checked: 25,
      byStatus: { ok: 25, broken: 0, restricted: 0, unreachable: 0 },
      brokenLinks: [],
    });

    const response = await request(baseUrl)
      .post("/link-health/run")
      .set("Authorization", `Bearer ${tokenFor("admin")}`)
      .send({ limit: 25 });

    expect(response.status).toBe(200);
    expect(LinkHealthService.sweepResources).toHaveBeenCalledWith({
      limit: 25,
      force: undefined,
    });
  });

  it("refuses a sweep larger than the batch ceiling", async () => {
    const response = await request(baseUrl)
      .post("/link-health/run")
      .set("Authorization", `Bearer ${tokenFor("admin")}`)
      .send({ limit: 5000 });

    expect(response.status).toBe(400);
    expect(LinkHealthService.sweepResources).not.toHaveBeenCalled();
  });
});
