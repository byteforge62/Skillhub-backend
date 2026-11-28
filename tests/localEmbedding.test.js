const {
  vectorize,
  cosineSimilarity,
  tokenize,
  DIMENSIONS,
} = require("../utils/localEmbedding");

describe("local embeddings", () => {
  it("produces a fixed-size, normalised vector", () => {
    const vector = vectorize("Centering a div with flexbox");

    expect(vector).toHaveLength(DIMENSIONS);

    const magnitude = Math.sqrt(
      vector.reduce((total, value) => total + value * value, 0),
    );

    expect(magnitude).toBeCloseTo(1, 5);
  });

  it("is deterministic for the same text", () => {
    expect(vectorize("graph shortest path")).toEqual(
      vectorize("graph shortest path"),
    );
  });

  it("scores identical text at 1 and unrelated text near 0", () => {
    const base = vectorize("Binary search trees and recursion");

    expect(cosineSimilarity(base, vectorize("Binary search trees and recursion"))).toBeCloseTo(1, 5);
    expect(
      cosineSimilarity(base, vectorize("Marketing copy for landing pages")),
    ).toBeLessThan(0.35);
  });

  it("links a question to the vocabulary it means", () => {
    const query = vectorize("how to center a div");
    const answer = vectorize("Flexbox alignment: centring items in a layout");
    const unrelated = vectorize("SQL joins and database indexes");

    expect(cosineSimilarity(query, answer)).toBeGreaterThan(
      cosineSimilarity(query, unrelated),
    );
  });

  it("stems plurals and gerunds", () => {
    expect(tokenize("Centering the classes")).toContain("centering");
    expect(cosineSimilarity(vectorize("centering"), vectorize("center"))).toBeGreaterThan(0.6);
  });

  it("returns a zero vector for stopwords only", () => {
    const vector = vectorize("the and of to a");

    expect(vector.every((value) => value === 0)).toBe(true);
    expect(cosineSimilarity(vector, vectorize("anything"))).toBe(0);
  });
});
