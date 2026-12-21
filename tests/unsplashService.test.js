jest.mock("../utils/safeFetch", () => jest.fn());

const safeFetch = require("../utils/safeFetch");
const {
  buildSearchUrl,
  coverUrlFromPhoto,
  findUnsplashCover,
  clearCoverCache,
} = require("../services/UnsplashService");

const PHOTO = {
  urls: {
    raw: "https://images.unsplash.com/photo-123?ixid=abc",
    regular: "https://images.unsplash.com/photo-123-regular",
  },
};

describe("Unsplash course covers", () => {
  const originalKey = process.env.UNSPLASH_ACCESS_KEY;

  beforeEach(() => {
    safeFetch.mockReset();
    clearCoverCache();
    process.env.UNSPLASH_ACCESS_KEY = "test-key";
  });

  afterAll(() => {
    if (originalKey === undefined) delete process.env.UNSPLASH_ACCESS_KEY;
    else process.env.UNSPLASH_ACCESS_KEY = originalKey;
  });

  it("searches by the course title", () => {
    const url = new URL(buildSearchUrl("React Basics & Hooks"));

    expect(url.origin + url.pathname).toBe(
      "https://api.unsplash.com/search/photos",
    );
    expect(url.searchParams.get("query")).toBe("React Basics & Hooks");
    expect(url.searchParams.get("per_page")).toBe("1");
    expect(url.searchParams.get("orientation")).toBe("landscape");
  });

  it("returns a cropped 800x450 cover from the first result", async () => {
    safeFetch.mockResolvedValue({
      status: 200,
      body: JSON.stringify({ results: [PHOTO] }),
    });

    const cover = await findUnsplashCover("React Basics");

    expect(cover).toBe(
      "https://images.unsplash.com/photo-123?ixid=abc&auto=format&fit=crop&w=800&h=450&q=80",
    );
    expect(safeFetch).toHaveBeenCalledWith(
      expect.stringContaining("query=React+Basics"),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Client-ID test-key",
        }),
      }),
    );
  });

  it("returns null and skips the request when no key is set", async () => {
    delete process.env.UNSPLASH_ACCESS_KEY;

    await expect(findUnsplashCover("React Basics")).resolves.toBeNull();
    expect(safeFetch).not.toHaveBeenCalled();
  });

  it("returns null on an error status or a network failure", async () => {
    safeFetch.mockResolvedValueOnce({ status: 403, body: "" });
    await expect(findUnsplashCover("Rate Limited")).resolves.toBeNull();

    safeFetch.mockRejectedValueOnce(new Error("timeout"));
    await expect(findUnsplashCover("Offline Title")).resolves.toBeNull();
  });

  it("returns null when there are no results", async () => {
    safeFetch.mockResolvedValue({
      status: 200,
      body: JSON.stringify({ results: [] }),
    });

    await expect(findUnsplashCover("Very Obscure Course")).resolves.toBeNull();
  });

  it("caches a hit so the same title is searched once", async () => {
    safeFetch.mockResolvedValue({
      status: 200,
      body: JSON.stringify({ results: [PHOTO] }),
    });

    const first = await findUnsplashCover("Node APIs");
    const second = await findUnsplashCover("node apis");

    expect(first).toBe(second);
    expect(safeFetch).toHaveBeenCalledTimes(1);
  });

  it("accepts only Unsplash image hosts", () => {
    expect(coverUrlFromPhoto({ urls: { raw: "https://example.com/a.jpg" } })).toBeNull();
    expect(coverUrlFromPhoto({ urls: { raw: "https://images.unsplash.com/a" } })).toContain(
      "auto=format",
    );
  });
});
