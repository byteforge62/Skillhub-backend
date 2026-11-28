const {
  parseLinkPreview,
  parseIsoDuration,
  detectProvider,
  youtubeVideoId,
  githubRepo,
  decodeEntities,
} = require("../utils/linkPreview");

describe("link preview parsing", () => {
  it("prefers OpenGraph tags over the document title", () => {
    const html = `
      <html><head>
        <title>Fallback title</title>
        <meta property="og:title" content="OpenGraph title" />
        <meta property="og:description" content="A description" />
        <meta property="og:site_name" content="Example" />
        <meta property="og:image" content="https://cdn.example.com/cover.png" />
      </head></html>`;

    const preview = parseLinkPreview(html, "https://example.com/article");

    expect(preview.title).toBe("OpenGraph title");
    expect(preview.description).toBe("A description");
    expect(preview.siteName).toBe("Example");
    expect(preview.thumbnail).toBe("https://cdn.example.com/cover.png");
  });

  it("falls back to Twitter cards, the title tag and the meta description", () => {
    const html = `
      <html><head>
        <title>  Document &amp; title  </title>
        <meta name="twitter:title" content="Twitter title" />
        <meta name="description" content="Plain description" />
        <meta name="twitter:image" content="/relative.png" />
      </head></html>`;

    const preview = parseLinkPreview(html, "https://example.com/blog/post");

    expect(preview.title).toBe("Twitter title");
    expect(preview.description).toBe("Plain description");
    expect(preview.thumbnail).toBe("https://example.com/relative.png");
  });

  it("returns empty fields rather than inventing values", () => {
    const preview = parseLinkPreview("<html><body>No metadata</body></html>", "https://example.com");

    expect(preview.title).toBe("");
    expect(preview.description).toBe("");
    expect(preview.thumbnail).toBeNull();
    expect(preview.durationSeconds).toBeNull();
  });

  it("decodes entities in titles and descriptions", () => {
    expect(decodeEntities("Tom &amp; Jerry &#39;show&#39;")).toBe(
      "Tom & Jerry 'show'",
    );
  });

  it("reads duration from meta tags and JSON-LD", () => {
    const fromMeta = parseLinkPreview(
      '<meta property="og:video:duration" content="754" />',
      "https://example.com",
    );
    const fromJsonLd = parseLinkPreview(
      '<script type="application/ld+json">{"@type":"VideoObject","duration":"PT12M34S"}</script>',
      "https://example.com",
    );

    expect(fromMeta.durationSeconds).toBe(754);
    expect(fromJsonLd.durationSeconds).toBe(754);
  });

  it("parses ISO 8601 durations", () => {
    expect(parseIsoDuration("PT1H2M3S")).toBe(3723);
    expect(parseIsoDuration("PT45S")).toBe(45);
    expect(parseIsoDuration("P1DT2H")).toBe(93600);
    expect(parseIsoDuration("612")).toBe(612);
    expect(parseIsoDuration("not a duration")).toBeNull();
    expect(parseIsoDuration("PT0S")).toBeNull();
  });

  it("detects the provider from the URL", () => {
    expect(detectProvider("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe(
      "youtube",
    );
    expect(detectProvider("https://youtu.be/dQw4w9WgXcQ")).toBe("youtube");
    expect(detectProvider("https://vimeo.com/76979871")).toBe("vimeo");
    expect(detectProvider("https://github.com/facebook/react")).toBe("github");
    expect(detectProvider("https://medium.com/@someone/post")).toBe("web");
  });

  it("extracts YouTube ids from every URL shape it publishes", () => {
    expect(youtubeVideoId("https://www.youtube.com/watch?v=abc123def45")).toBe(
      "abc123def45",
    );
    expect(youtubeVideoId("https://youtu.be/abc123def45")).toBe("abc123def45");
    expect(youtubeVideoId("https://www.youtube.com/shorts/abc123def45")).toBe(
      "abc123def45",
    );
    expect(youtubeVideoId("https://example.com/watch?v=abc123def45")).toBeNull();
  });

  it("only treats repository URLs as GitHub repos", () => {
    expect(githubRepo("https://github.com/facebook/react")).toEqual({
      owner: "facebook",
      name: "react",
    });
    expect(githubRepo("https://github.com/facebook")).toBeNull();
    expect(githubRepo("https://gitlab.com/facebook/react")).toBeNull();
  });
});
