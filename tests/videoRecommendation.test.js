const {
  buildSearchQuery,
  getRecommendedVideos,
  clearVideoCache,
} = require("../services/VideoRecommendationService");

const originalFetch = global.fetch;

const youtubePayload = {
  items: [
    {
      id: { videoId: "abc123def45" },
      snippet: {
        title: "The Node.js event loop explained",
        channelTitle: "Systems School",
        thumbnails: { high: { url: "https://i.ytimg.com/vi/abc123def45/hqdefault.jpg" } },
        publishedAt: "2025-01-05T10:00:00Z",
      },
    },
    {
      id: { videoId: "short123xyz" },
      snippet: {
        title: "Event loop in 20s #shorts",
        channelTitle: "Clips",
        thumbnails: { high: { url: "https://i.ytimg.com/vi/short123xyz/hqdefault.jpg" } },
        publishedAt: "2025-02-05T10:00:00Z",
      },
    },
  ],
};

const jsonResponse = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

describe("video recommendations", () => {
  beforeEach(() => {
    clearVideoCache();
    delete process.env.YOUTUBE_API_KEY;
    global.fetch = jest.fn();
  });

  afterAll(() => {
    global.fetch = originalFetch;
    delete process.env.YOUTUBE_API_KEY;
  });

  it("builds an instructional query that excludes clip noise", () => {
    const query = buildSearchQuery({
      course: "Node.js",
      topic: "Event loop",
      tags: "async, runtime",
    });

    expect(query).toContain("Event loop");
    expect(query).toContain("Node.js");
    expect(query).toContain("tutorial");
    expect(query).toContain("async");
  });

  it("queries the YouTube Data API when a key is configured", async () => {
    process.env.YOUTUBE_API_KEY = "test-key";
    global.fetch.mockResolvedValueOnce(jsonResponse(youtubePayload));

    const result = await getRecommendedVideos({
      course: "Node.js",
      topic: "Event loop",
    });

    expect(result.source).toBe("youtube");
    expect(result.videos).toHaveLength(1);
    expect(result.videos[0]).toEqual(
      expect.objectContaining({
        videoId: "abc123def45",
        embedUrl: "https://www.youtube-nocookie.com/embed/abc123def45",
        channelTitle: "Systems School",
      }),
    );

    const requestedUrl = global.fetch.mock.calls[0][0];
    expect(requestedUrl).toContain("googleapis.com/youtube/v3/search");
    expect(requestedUrl).toContain("videoDuration=medium");
    expect(requestedUrl).toContain("videoEmbeddable=true");
  });

  it("serves repeat views from cache without spending quota", async () => {
    process.env.YOUTUBE_API_KEY = "test-key";
    global.fetch.mockResolvedValue(jsonResponse(youtubePayload));

    const first = await getRecommendedVideos({
      course: "Node.js",
      topic: "Event loop",
    });
    const second = await getRecommendedVideos({
      course: "Node.js",
      topic: "Event loop",
    });

    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
    expect(global.fetch).toHaveBeenCalledTimes(3);
  });

  it("falls back to Piped when the API rejects for quota", async () => {
    process.env.YOUTUBE_API_KEY = "test-key";

    global.fetch
      .mockResolvedValueOnce(jsonResponse({ error: { code: 403 } }, 403))
      .mockResolvedValueOnce(
        jsonResponse({
          items: [
            {
              url: "/watch?v=piped123abc",
              title: "Event loop deep dive",
              uploaderName: "Backend Weekly",
              thumbnail: "",
            },
          ],
        }),
      );

    const result = await getRecommendedVideos({
      course: "Node.js",
      topic: "Event loop",
    });

    expect(result.source).toBe("piped");
    expect(result.videos[0].videoId).toBe("piped123abc");
  });

  it("uses the key-less source when no API key is configured", async () => {
    global.fetch.mockResolvedValueOnce(
      jsonResponse({
        items: [
          {
            url: "/watch?v=keyless123",
            title: "No-key lesson",
            uploaderName: "Open Channel",
          },
        ],
      }),
    );

    const result = await getRecommendedVideos({ topic: "HTTP caching" });

    expect(result.source).toBe("piped");
    expect(global.fetch.mock.calls[0][0]).toContain("pipedapi");
  });

  it("never throws when every upstream fails", async () => {
    global.fetch.mockRejectedValue(new Error("network down"));

    const result = await getRecommendedVideos({
      course: "Node.js",
      topic: "Event loop",
    });

    expect(result.videos).toEqual([]);
    expect(result.searchUrl).toContain("youtube.com/results?search_query=");
    expect(result.documentation.length).toBeGreaterThan(0);
  });

  it("rejects a missing topic", async () => {
    await expect(getRecommendedVideos({ topic: "" })).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("cascades to Tier 2/3 for abstract lesson titles", async () => {
    process.env.YOUTUBE_API_KEY = "test-key";
    // Each upstream call yields a single non-short video so Tier 1 alone
    // never reaches the 3-video threshold and Tier 2/3 must run.
    global.fetch.mockResolvedValue(
      jsonResponse({
        items: [
          {
            id: { videoId: "tierVideo01" },
            snippet: {
              title: "Testing JavaScript You Trust walkthrough",
              channelTitle: "Test Channel",
              thumbnails: { high: { url: "https://i.ytimg.com/vi/tierVideo01/hqdefault.jpg" } },
              publishedAt: "2025-01-05T10:00:00Z",
            },
          },
        ],
      }),
    );

    const result = await getRecommendedVideos({
      course: "Testing JavaScript You Trust",
      section: "What to assert",
      topic: "One reason to fail",
    });

    expect(result.videos.length).toBeGreaterThan(0);
    expect(result.tier).toBeGreaterThanOrEqual(2);
    expect(result.searchUrl).toContain("youtube.com/results");
  });
});
