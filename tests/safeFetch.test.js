const { Readable } = require("stream");

jest.mock("axios", () => ({ request: jest.fn() }));

jest.mock("../utils/urlGuard", () => {
  const actual = jest.requireActual("../utils/urlGuard");
  const AppError = require("../utils/AppError");

  return {
    ...actual,
    assertPublicHttpUrl: jest.fn(async (url) => {
      const parsed = new URL(url);

      if (parsed.hostname === "127.0.0.1") {
        throw new AppError("That host resolves to a private address", 400);
      }

      return parsed;
    }),
  };
});

const axios = require("axios");
const safeFetch = require("../utils/safeFetch");

const streamOf = (content) => Readable.from([Buffer.from(content)]);

describe("safeFetch", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("caps the body at maxBytes", async () => {
    axios.request.mockResolvedValue({
      status: 200,
      headers: {},
      data: streamOf("a".repeat(5000)),
    });

    const response = await safeFetch("https://example.com", { maxBytes: 1024 });

    expect(response.status).toBe(200);
    expect(response.body).toHaveLength(1024);
    expect(response.truncated).toBe(true);
  });

  it("returns error statuses instead of throwing", async () => {
    axios.request.mockResolvedValue({
      status: 404,
      headers: {},
      data: streamOf("not found"),
    });

    const response = await safeFetch("https://example.com/gone");

    expect(response.status).toBe(404);
    expect(response.body).toBe("");
  });

  it("reads no body for a HEAD request", async () => {
    axios.request.mockResolvedValue({
      status: 200,
      headers: {},
      data: streamOf("ignored"),
    });

    const response = await safeFetch("https://example.com", { method: "HEAD" });

    expect(response.status).toBe(200);
    expect(response.body).toBe("");
  });

  it("re-validates a redirect target before following it", async () => {
    axios.request.mockResolvedValue({
      status: 302,
      headers: { location: "http://127.0.0.1:8000/health" },
      data: streamOf(""),
    });

    await expect(safeFetch("https://example.com")).rejects.toThrow(
      "private address",
    );
    expect(axios.request).toHaveBeenCalledTimes(1);
  });

  it("follows a public redirect", async () => {
    axios.request
      .mockResolvedValueOnce({
        status: 301,
        headers: { location: "https://example.com/final" },
        data: streamOf(""),
      })
      .mockResolvedValueOnce({
        status: 200,
        headers: {},
        data: streamOf("<title>Final</title>"),
      });

    const response = await safeFetch("https://example.com/start");

    expect(response.status).toBe(200);
    expect(response.finalUrl).toBe("https://example.com/final");
    expect(response.body).toContain("Final");
  });
});
