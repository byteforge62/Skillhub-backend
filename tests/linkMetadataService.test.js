jest.mock("../utils/safeFetch", () => jest.fn());

jest.mock("../utils/urlGuard", () => ({
  assertPublicHttpUrl: jest.fn(async (url) => new URL(url)),
}));

const safeFetch = require("../utils/safeFetch");
const {
  getLinkMetadata,
  clearMetadataCache,
  normalizeUrl,
} = require("../services/LinkMetadataService");

const jsonResponse = (body, status = 200) => ({
  status,
  headers: {},
  body: JSON.stringify(body),
  finalUrl: "",
});

describe("link metadata service", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearMetadataCache();
  });

  it("reads a YouTube title, thumbnail and duration", async () => {
    safeFetch.mockImplementation(async (url) => {
      if (url.includes("/oembed")) {
        return jsonResponse({
          title: "Learn JavaScript in one sitting",
          author_name: "Some Channel",
          thumbnail_url: "https://i.ytimg.com/vi/abc123/hq.jpg",
          provider_name: "YouTube",
        });
      }

      return {
        status: 200,
        headers: {},
        body: '<script>var ytInitialPlayerResponse = {"lengthSeconds":"754"};</script>',
        finalUrl: url,
      };
    });

    const metadata = await getLinkMetadata(
      "https://www.youtube.com/watch?v=abc123def45&t=30s",
    );

    expect(metadata.provider).toBe("youtube");
    expect(metadata.title).toBe("Learn JavaScript in one sitting");
    expect(metadata.thumbnail).toBe("https://i.ytimg.com/vi/abc123/hq.jpg");
    expect(metadata.durationSeconds).toBe(754);
    expect(metadata.stars).toBeNull();
    expect(metadata.cached).toBe(false);
  });

  it("takes Vimeo duration straight from oEmbed", async () => {
    safeFetch.mockResolvedValue(
      jsonResponse({
        title: "A short film",
        author_name: "Studio",
        duration: 612,
        thumbnail_url: "https://i.vimeocdn.com/thumb.jpg",
        provider_name: "Vimeo",
      }),
    );

    const metadata = await getLinkMetadata("https://vimeo.com/76979871");

    expect(metadata.provider).toBe("vimeo");
    expect(metadata.durationSeconds).toBe(612);
    expect(metadata.title).toBe("A short film");
  });

  it("reads GitHub stars from the REST API", async () => {
    safeFetch.mockResolvedValue(
      jsonResponse({
        full_name: "facebook/react",
        description: "The library for web UIs",
        owner: { avatar_url: "https://avatars.githubusercontent.com/u/69631" },
        stargazers_count: 231000,
      }),
    );

    const metadata = await getLinkMetadata("https://github.com/facebook/react");

    expect(metadata.provider).toBe("github");
    expect(metadata.title).toBe("facebook/react");
    expect(metadata.stars).toBe(231000);
    expect(metadata.thumbnail).toContain("avatars.githubusercontent.com");
  });

  it("falls back to OpenGraph when the GitHub API is rate limited", async () => {
    safeFetch
      .mockResolvedValueOnce(jsonResponse({ message: "rate limited" }, 403))
      .mockResolvedValueOnce({
        status: 200,
        headers: {},
        body: `
          <meta property="og:title" content="facebook/react" />
          <meta property="og:description" content="The library for web UIs" />
          <meta property="og:image" content="https://opengraph.githubassets.com/x.png" />`,
        finalUrl: "https://github.com/facebook/react",
      });

    const metadata = await getLinkMetadata("https://github.com/facebook/react");

    expect(metadata.title).toBe("facebook/react");
    expect(metadata.stars).toBeNull();
    expect(metadata.thumbnail).toBe("https://opengraph.githubassets.com/x.png");
  });

  it("scrapes OpenGraph from a generic article", async () => {
    safeFetch.mockResolvedValue({
      status: 200,
      headers: {},
      body: `
        <html><head>
          <title>Untitled</title>
          <meta property="og:title" content="Binary trees, explained" />
          <meta property="og:description" content="A walk through recursion." />
          <meta property="og:image" content="/images/trees.png" />
          <meta property="og:site_name" content="Field Notes" />
        </head></html>`,
      finalUrl: "https://medium.com/@writer/binary-trees",
    });

    const metadata = await getLinkMetadata(
      "https://medium.com/@writer/binary-trees?utm_source=newsletter",
    );

    expect(metadata.provider).toBe("web");
    expect(metadata.title).toBe("Binary trees, explained");
    expect(metadata.thumbnail).toBe("https://medium.com/images/trees.png");
    expect(metadata.siteName).toBe("Field Notes");
    expect(metadata.durationSeconds).toBeNull();
  });

  it("serves a repeated URL from the cache", async () => {
    safeFetch.mockResolvedValue({
      status: 200,
      headers: {},
      body: '<meta property="og:title" content="Cached page" />',
      finalUrl: "https://example.com/page",
    });

    const first = await getLinkMetadata("https://example.com/page");
    const second = await getLinkMetadata("https://example.com/page#section");

    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
    expect(second.title).toBe("Cached page");
    expect(safeFetch).toHaveBeenCalledTimes(1);
  });

  it("strips tracking parameters before fetching", () => {
    expect(
      normalizeUrl("https://example.com/post?utm_source=x&fbclid=y&id=7#top"),
    ).toBe("https://example.com/post?id=7");
  });
});
