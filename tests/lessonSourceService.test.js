jest.mock("../utils/safeFetch", () => jest.fn());

const safeFetch = require("../utils/safeFetch");
const {
  searchSources,
  readSource,
  cleanTitle,
  estimateMinutes,
} = require("../services/LessonSourceService");

const searchResponse = {
  items: [
    {
      title: "The event loop explained | MDN",
      link: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Event_loop",
      displayLink: "developer.mozilla.org",
      snippet: "JavaScript has a runtime model based on an event loop.",
      pagemap: { cse_thumbnail: [{ src: "https://cdn.example.com/thumb.png" }] },
    },
    { title: "No link here" },
  ],
};

const page = `<!doctype html>
<html><head>
  <title>Fallback</title>
  <meta property="og:title" content="The JavaScript event loop | Site" />
  <meta property="og:description" content="How tasks and microtasks are scheduled." />
  <meta property="og:site_name" content="Site" />
</head>
<body>
  <nav><a href="/">Home</a><a href="/about">About</a></nav>
  <article>
    <h1>The JavaScript event loop</h1>
    <p>${"JavaScript runs one task at a time on a single thread, and the event loop decides what runs next. ".repeat(
      6,
    )}</p>
    <p>Microtasks drain before the next macrotask, which is why promises resolve before timers.</p>
  </article>
  <footer>Copyright Site</footer>
</body></html>`;

describe("lesson sources", () => {
  const originalKey = process.env.GOOGLE_API_KEY;
  const originalCx = process.env.GOOGLE_CX_ID;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.GOOGLE_API_KEY = "test-key";
    process.env.GOOGLE_CX_ID = "test-cx";
  });

  afterAll(() => {
    if (originalKey === undefined) delete process.env.GOOGLE_API_KEY;
    else process.env.GOOGLE_API_KEY = originalKey;
    if (originalCx === undefined) delete process.env.GOOGLE_CX_ID;
    else process.env.GOOGLE_CX_ID = originalCx;
  });

  it("maps search hits into source candidates", async () => {
    safeFetch.mockResolvedValue({ status: 200, body: JSON.stringify(searchResponse) });

    const { provider, results } = await searchSources("event loop");

    expect(provider).toBe("google");
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Event_loop",
      siteName: "developer.mozilla.org",
      thumbnail: "https://cdn.example.com/thumb.png",
    });
    expect(results[0].title).toBe("The event loop explained");

    const [url, options] = safeFetch.mock.calls[0];
    expect(url).toContain("customsearch/v1");
    expect(url).toContain("q=event+loop");
    expect(options.timeoutMs).toBeGreaterThan(0);
  });

  it("falls back to Wikipedia when the server has no search credentials", async () => {
    delete process.env.GOOGLE_API_KEY;

    safeFetch.mockResolvedValue({
      status: 200,
      body: JSON.stringify({
        query: {
          search: [
            {
              title: "Event loop",
              snippet: 'The <span class="searchmatch">event loop</span> schedules tasks.',
            },
          ],
        },
      }),
    });

    const { provider, results } = await searchSources("event loop");

    expect(provider).toBe("wikipedia");
    expect(results[0]).toMatchObject({
      title: "Event loop",
      url: "https://en.wikipedia.org/wiki/Event_loop",
      siteName: "Wikipedia",
      snippet: "The event loop schedules tasks.",
    });

    expect(safeFetch.mock.calls[0][0]).toContain("en.wikipedia.org");
  });

  it("uses the keyless source when the search key is rejected", async () => {
    safeFetch
      .mockResolvedValueOnce({ status: 403, body: "" })
      .mockResolvedValueOnce({
        status: 200,
        body: JSON.stringify({
          query: { search: [{ title: "Event loop", snippet: "Scheduling." }] },
        }),
      });

    const { provider, results } = await searchSources("event loop");

    expect(provider).toBe("wikipedia");
    expect(results).toHaveLength(1);
    expect(safeFetch).toHaveBeenCalledTimes(2);
  });

  it("turns a page into an editable lesson draft", async () => {
    safeFetch.mockResolvedValue({
      status: 200,
      body: page,
      finalUrl: "https://example.com/event-loop",
    });

    const draft = await readSource("https://example.com/event-loop");

    expect(draft.title).toBe("The JavaScript event loop");
    expect(draft.description).toBe("How tasks and microtasks are scheduled.");
    expect(draft.durationMinutes).toBeGreaterThanOrEqual(1);
    expect(draft.content).toContain("Microtasks drain before the next macrotask");
    expect(draft.content).toContain(
      "Source: [The JavaScript event loop](https://example.com/event-loop)",
    );
    expect(draft.content).not.toContain("Home");
    expect(draft.content).not.toContain("Copyright Site");
    expect(draft.blocks).toEqual([
      { type: "text", order: 1, data: { content: draft.content } },
    ]);
    expect(draft.source).toMatchObject({
      url: "https://example.com/event-loop",
      siteName: "Site",
    });
  });

  it("reads a Wikipedia article from the API instead of scraping its chrome", async () => {
    const extract = `In software, an event loop dispatches control flow for events. ${'It hands each event to a handler. '.repeat(20)}`;

    safeFetch
      .mockResolvedValueOnce({
        status: 200,
        body: "<html><body><nav>Menu</nav></body></html>",
        finalUrl: "https://en.wikipedia.org/wiki/Event_loop",
      })
      .mockResolvedValueOnce({
        status: 200,
        body: JSON.stringify({ query: { pages: { "1": { extract } } } }),
      });

    const draft = await readSource("https://en.wikipedia.org/wiki/Event_loop");

    expect(draft.content.startsWith("In software, an event loop")).toBe(true);
    expect(draft.content).not.toContain("Menu");
    expect(draft.description.startsWith("In software, an event loop")).toBe(true);
    expect(safeFetch).toHaveBeenCalledTimes(2);
    expect(safeFetch.mock.calls[1][0]).toContain("action=query");
  });

  it("rejects a page with no readable content", async () => {
    safeFetch.mockResolvedValue({
      status: 200,
      body: "<html><body><div id='root'></div></body></html>",
      finalUrl: "https://example.com/empty",
    });

    await expect(readSource("https://example.com/empty")).rejects.toMatchObject({
      statusCode: 422,
    });
  });

  it("reports a source that answers with an error", async () => {
    safeFetch.mockResolvedValue({
      status: 404,
      body: "",
      finalUrl: "https://example.com/missing",
    });

    await expect(readSource("https://example.com/missing")).rejects.toMatchObject({
      statusCode: 502,
      message: expect.stringMatching(/404/),
    });
  });

  it("estimates reading time from the word count", () => {
    expect(estimateMinutes("")).toBe(1);
    expect(estimateMinutes("word ".repeat(400))).toBe(2);
    expect(estimateMinutes("word ".repeat(40000))).toBe(120);
  });

  it("drops a site suffix from a page title", () => {
    expect(cleanTitle("Event loop | MDN", "MDN")).toBe("Event loop");
    expect(cleanTitle("Event loop", "MDN")).toBe("Event loop");
  });
});
