const {
  normalizeUrlKey,
  resolveThreshold,
} = require("../services/DuplicateDetectionService");

describe("duplicate detection helpers", () => {
  it("ignores scheme, www, tracking parameters, case and trailing slashes", () => {
    const key = normalizeUrlKey(
      "https://www.Example.com/Articles/Flexbox/?utm_source=newsletter&ref=home#top",
    );

    expect(key).toBe("example.com/Articles/Flexbox");
    expect(
      normalizeUrlKey("http://example.com/Articles/Flexbox"),
    ).toBe(key);
  });

  it("keeps meaningful query parameters in a stable order", () => {
    expect(normalizeUrlKey("https://example.com/watch?v=abc&t=30")).toBe(
      normalizeUrlKey("https://example.com/watch?t=30&v=abc"),
    );
  });

  it("distinguishes different paths", () => {
    expect(normalizeUrlKey("https://example.com/a")).not.toBe(
      normalizeUrlKey("https://example.com/b"),
    );
  });

  it("returns null for non-HTTP values", () => {
    expect(normalizeUrlKey("javascript:alert(1)")).toBeNull();
    expect(normalizeUrlKey("not a url")).toBeNull();
    expect(normalizeUrlKey(null)).toBeNull();
  });

  it("uses a stricter threshold for provider vectors than for local ones", () => {
    delete process.env.DUPLICATE_THRESHOLD;

    expect(resolveThreshold("local")).toBeCloseTo(0.62, 5);
    expect(resolveThreshold("remote")).toBeCloseTo(0.82, 5);

    process.env.DUPLICATE_THRESHOLD = "0.5";
    expect(resolveThreshold("local")).toBe(0.5);
    delete process.env.DUPLICATE_THRESHOLD;
  });
});
