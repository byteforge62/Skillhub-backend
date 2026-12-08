const {
  buildQueryTiers,
  buildYouTubeSp,
  getRecommendedVideos,
  clearVideoCache,
} = require("../services/VideoRecommendationService");

const originalFetch = global.fetch;

const youtubeVideo = (videoId, title, channelTitle = "Systems School") => ({
  id: { videoId },
  snippet: {
    title,
    channelTitle,
    thumbnails: { high: { url: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` } },
    publishedAt: "2025-01-05T10:00:00Z",
  },
});

const youtubePayload = {
  items: [
    youtubeVideo("abc123def45", "The Node.js event loop explained"),
    youtubeVideo("short123xyz", "Event loop in 20s #shorts", "Clips"),
  ],
};

const jsonResponse = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

// Videos the old query produced for "Queries by role": popular but unrelated.
const noisePayload = {
  items: [
    youtubeVideo("interview01", "How to NOT Fail a Technical Interview", "Fireship"),
    youtubeVideo("authn101abc", "Authentication Explained: Basic, Bearer, OAuth2", "Hayk"),
    youtubeVideo("apikeys001", "API Authentication EXPLAINED", "SoftsWeb"),
  ],
};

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

  it("builds an instructional query from the lesson and subject keywords", () => {
    const tiers = buildQueryTiers({ course: "Node.js", topic: "Event loop" });

    expect(tiers[0]).toBe("event loop node.js tutorial");
  });

  it("strips course packaging words from the search query", () => {
    const tiers = buildQueryTiers({
      course: "Testing JavaScript You Trust",
      section: "Components and network",
      topic: "Queries by role",
    });

    expect(tiers[0]).toBe("queries role testing javascript tutorial");
    expect(tiers[0]).not.toContain("trust");
    expect(tiers[1]).toContain("components");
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
    expect(requestedUrl).toContain("videoEmbeddable=true");
    expect(requestedUrl).toContain("order=relevance");
  });

  it("drops videos that share no keywords with the lesson", async () => {
    process.env.YOUTUBE_API_KEY = "test-key";
    global.fetch.mockResolvedValue(jsonResponse(noisePayload));

    const result = await getRecommendedVideos({
      course: "Testing JavaScript You Trust",
      section: "Components and network",
      topic: "Queries by role",
    });

    expect(result.videos).toHaveLength(0);
    expect(result.videos.map((video) => video.title)).not.toContain(
      "Authentication Explained: Basic, Bearer, OAuth2",
    );
  });

  it("keeps videos that match the lesson keywords", async () => {
    process.env.YOUTUBE_API_KEY = "test-key";
    global.fetch.mockResolvedValue(
      jsonResponse({
        items: [
          youtubeVideo("queries001", "Testing JavaScript: Queries by role", "Kent C. Dodds"),
        ],
      }),
    );

    const result = await getRecommendedVideos({
      course: "Testing JavaScript You Trust",
      section: "Components and network",
      topic: "Queries by role",
    });

    expect(result.videos).toHaveLength(1);
    expect(result.videos[0].videoId).toBe("queries001");
  });

  it("filters by video length using real durations", async () => {
    process.env.YOUTUBE_API_KEY = "test-key";

    const searchPayload = {
      items: [
        youtubeVideo("promises10m", "JavaScript Promises tutorial"),
        youtubeVideo("promiseShort", "JavaScript Promises in 2 minutes"),
      ],
    };

    const detailsPayload = {
      items: [
        {
          id: "promises10m",
          contentDetails: { duration: "PT10M30S", definition: "hd" },
          statistics: { viewCount: "250000" },
        },
        {
          id: "promiseShort",
          contentDetails: { duration: "PT2M", definition: "sd" },
          statistics: { viewCount: "900000" },
        },
      ],
    };

    global.fetch.mockImplementation((url) =>
      Promise.resolve(
        String(url).includes("/youtube/v3/videos")
          ? jsonResponse(detailsPayload)
          : jsonResponse(searchPayload),
      ),
    );

    const result = await getRecommendedVideos({
      course: "JavaScript",
      topic: "Promises",
      duration: "medium",
    });

    expect(result.videos).toHaveLength(1);
    expect(result.videos[0].videoId).toBe("promises10m");
    expect(result.videos[0].durationSeconds).toBe(630);
    expect(global.fetch.mock.calls[0][0]).toContain("videoDuration=medium");
  });

  it("excludes tag-less Shorts by default using real durations", async () => {
    process.env.YOUTUBE_API_KEY = "test-key";

    const searchPayload = {
      items: [
        youtubeVideo("tagless45s", "JavaScript Promises tutorial"),
        youtubeVideo("realLesson10m", "JavaScript Promises explained"),
      ],
    };

    const detailsPayload = {
      items: [
        {
          id: "tagless45s",
          contentDetails: { duration: "PT45S", definition: "hd" },
          statistics: { viewCount: "1200000" },
        },
        {
          id: "realLesson10m",
          contentDetails: { duration: "PT10M", definition: "hd" },
          statistics: { viewCount: "80000" },
        },
      ],
    };

    global.fetch.mockImplementation((url) =>
      Promise.resolve(
        String(url).includes("/youtube/v3/videos")
          ? jsonResponse(detailsPayload)
          : jsonResponse(searchPayload),
      ),
    );

    const result = await getRecommendedVideos({
      course: "JavaScript",
      topic: "Promises",
    });

    expect(result.videos.map((video) => video.videoId)).toEqual(["realLesson10m"]);
  });

  it("keeps 1-4 minute tutorials in the short filter but drops sub-minute clips", async () => {
    process.env.YOUTUBE_API_KEY = "test-key";

    const searchPayload = {
      items: [
        youtubeVideo("promises2m", "JavaScript Promises in 2 minutes"),
        youtubeVideo("promises20s", "JavaScript Promises 20 second tip"),
      ],
    };

    const detailsPayload = {
      items: [
        {
          id: "promises2m",
          contentDetails: { duration: "PT2M", definition: "hd" },
          statistics: { viewCount: "40000" },
        },
        {
          id: "promises20s",
          contentDetails: { duration: "PT20S", definition: "hd" },
          statistics: { viewCount: "900000" },
        },
      ],
    };

    global.fetch.mockImplementation((url) =>
      Promise.resolve(
        String(url).includes("/youtube/v3/videos")
          ? jsonResponse(detailsPayload)
          : jsonResponse(searchPayload),
      ),
    );

    const result = await getRecommendedVideos({
      course: "JavaScript",
      topic: "Promises",
      duration: "short",
    });

    expect(result.videos.map((video) => video.videoId)).toEqual(["promises2m"]);
    expect(global.fetch.mock.calls[0][0]).toContain("videoDuration=short");
  });

  it("filters out low-view videos when asking for popular content", async () => {
    process.env.YOUTUBE_API_KEY = "test-key";

    const searchPayload = {
      items: [
        youtubeVideo("popularOne", "JavaScript Promises tutorial"),
        youtubeVideo("obscureOne", "JavaScript Promises lesson"),
      ],
    };

    const detailsPayload = {
      items: [
        {
          id: "popularOne",
          contentDetails: { duration: "PT12M", definition: "hd" },
          statistics: { viewCount: "250000" },
        },
        {
          id: "obscureOne",
          contentDetails: { duration: "PT11M", definition: "hd" },
          statistics: { viewCount: "300" },
        },
      ],
    };

    global.fetch.mockImplementation((url) =>
      Promise.resolve(
        String(url).includes("/youtube/v3/videos")
          ? jsonResponse(detailsPayload)
          : jsonResponse(searchPayload),
      ),
    );

    const result = await getRecommendedVideos({
      course: "JavaScript",
      topic: "Promises",
      quality: "popular",
    });

    expect(result.videos.map((video) => video.videoId)).toEqual(["popularOne"]);
    expect(global.fetch.mock.calls[0][0]).toContain("order=viewCount");
  });

  it("encodes active filters into the YouTube search URL", async () => {
    expect(Buffer.from(buildYouTubeSp({ duration: "short" }), "base64").toString("hex")).toBe(
      "12021801",
    );
    expect(Buffer.from(buildYouTubeSp({ quality: "hd" }), "base64").toString("hex")).toBe(
      "12027001",
    );
    expect(buildYouTubeSp({ duration: "any", quality: "any" })).toBe("");

    global.fetch.mockRejectedValue(new Error("offline"));

    const result = await getRecommendedVideos({
      course: "Node.js",
      topic: "Event loop",
      duration: "long",
      quality: "popular",
    });

    const params = new URL(result.searchUrl).searchParams;
    // Every tier failed upstream, so the link falls back to the broad course
    // query; the filter intent still has to be attached.
    expect(params.get("search_query")).toContain("node.js");
    expect(Buffer.from(params.get("sp"), "base64").toString("hex")).toBe(
      "080312021803",
    );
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
    // Two tiers (tier 2 duplicates tier 1 here), each a search + details call.
    expect(global.fetch).toHaveBeenCalledTimes(4);
  });

  it("caches each filter combination separately", async () => {
    process.env.YOUTUBE_API_KEY = "test-key";
    global.fetch.mockResolvedValue(jsonResponse(youtubePayload));

    await getRecommendedVideos({ course: "Node.js", topic: "Event loop" });
    const filtered = await getRecommendedVideos({
      course: "Node.js",
      topic: "Event loop",
      duration: "long",
    });

    expect(filtered.cached).toBe(false);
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
    // Each upstream call yields a single relevant video so Tier 1 alone
    // never reaches the 3-video threshold and Tier 2/3 must run.
    global.fetch.mockResolvedValue(
      jsonResponse({
        items: [
          youtubeVideo(
            "tierVideo01",
            "Testing JavaScript You Trust walkthrough",
            "Test Channel",
          ),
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
