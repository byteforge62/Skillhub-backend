const { rankVectors, resolveMinScore } = require("../services/SemanticSearchService");
const { vectorize } = require("../utils/localEmbedding");

const entry = (id, text, kind = "course") => ({
  kind,
  docId: id,
  embedding: vectorize(text),
});

describe("vector ranking", () => {
  const query = vectorize("how to center a div with flexbox");

  it("orders by cosine similarity and respects the limit", () => {
    const ranked = rankVectors(
      query,
      [
        entry("a", "Marketing analytics for beginners"),
        entry("b", "Centering a div: flexbox alignment", "resource"),
        entry("c", "CSS grid layout basics"),
      ],
      { limit: 2, minScore: 0 },
    );

    expect(ranked).toHaveLength(2);
    expect(String(ranked[0].docId)).toBe("b");
    expect(ranked[0].kind).toBe("resource");
    expect(ranked[0].score).toBeGreaterThan(ranked[1].score);
  });

  it("drops results below the score floor", () => {
    const ranked = rankVectors(
      query,
      [entry("x", "Marketing analytics for beginners")],
      { limit: 5, minScore: 0.9 },
    );

    expect(ranked).toEqual([]);
  });

  it("ignores entries with a mismatched vector size", () => {
    const ranked = rankVectors(
      query,
      [{ kind: "course", docId: "m", embedding: [0.1, 0.2] }],
      { limit: 5, minScore: 0 },
    );

    expect(ranked).toEqual([]);
  });

  it("uses a provider-specific score floor", () => {
    delete process.env.SEARCH_MIN_SCORE;

    expect(resolveMinScore("local")).toBeCloseTo(0.12, 5);
    expect(resolveMinScore("remote")).toBeCloseTo(0.25, 5);

    process.env.SEARCH_MIN_SCORE = "0.4";
    expect(resolveMinScore("local")).toBe(0.4);
    delete process.env.SEARCH_MIN_SCORE;
  });
});
