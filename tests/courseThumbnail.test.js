const {
  buildCourseThumbnail,
  isGeneratedThumbnail,
} = require("../utils/courseThumbnail");

const decode = (dataUri) =>
  Buffer.from(dataUri.split(",")[1], "base64").toString("utf8");

describe("course thumbnail generation", () => {
  it("derives a stable SVG data URI from the title", () => {
    const first = buildCourseThumbnail({ title: "Testing JavaScript You Trust" });
    const second = buildCourseThumbnail({ title: "Testing JavaScript You Trust" });

    expect(first).toBe(second);
    expect(first.startsWith("data:image/svg+xml;base64,")).toBe(true);
    expect(decode(first)).toContain("<svg");
  });

  it("uses the title monogram and the category label", () => {
    const svg = decode(
      buildCourseThumbnail({
        title: "testing javascript",
        categoryName: "Testing",
      }),
    );

    expect(svg).toContain(">TJ</text>");
    expect(svg).toContain(">TESTING</text>");
  });

  it("spreads titles across the palette", () => {
    const gradientOf = (title) =>
      decode(buildCourseThumbnail({ title })).match(/stop-color="(#[0-9a-f]{6})"/)[1];

    const gradients = new Set(
      ["React Basics", "Testing JavaScript", "CSS Layouts", "Node APIs"].map(
        gradientOf,
      ),
    );

    expect(gradients.size).toBeGreaterThan(1);
  });

  it("escapes markup in the title and category", () => {
    const svg = decode(
      buildCourseThumbnail({
        title: 'C++ & "Rust" <basics>',
        categoryName: "Systems & Tools",
      }),
    );

    expect(svg).toContain("SYSTEMS &amp; TOOLS");
    expect(svg).not.toContain("<basics>");
  });

  it("recognises only generated covers", () => {
    expect(
      isGeneratedThumbnail(buildCourseThumbnail({ title: "Anything" })),
    ).toBe(true);
    expect(isGeneratedThumbnail("/uploads/course-thumbnails/1.jpg")).toBe(false);
    expect(isGeneratedThumbnail("https://cdn.example.com/cover.png")).toBe(false);
    expect(isGeneratedThumbnail(null)).toBe(false);
  });
});
