const { createResourceSchema } = require("../validations/resource.validation");
const { lessonBlockSchema } = require("../validations/lesson.validation");

describe("media URL validation", () => {
  it("accepts HTTP(S) lesson media URLs", () => {
    const result = lessonBlockSchema.safeParse({
      type: "video",
      order: 1,
      data: { url: "https://example.com/lesson.mp4" },
    });

    expect(result.success).toBe(true);
  });

  it.each(["javascript:alert(1)", "data:text/html,unsafe", "ftp://example.com/file"])(
    "rejects unsafe resource URLs: %s",
    (url) => {
      const result = createResourceSchema.safeParse({
        body: {
          title: "Test resource",
          type: "link",
          url,
        },
      });

      expect(result.success).toBe(false);
    }
  );

  it("accepts a video clip with a start and end", () => {
    const result = lessonBlockSchema.safeParse({
      type: "video",
      order: 1,
      data: {
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        startSeconds: 860,
        endSeconds: 1690,
      },
    });

    expect(result.success).toBe(true);
  });

  it("rejects clip offsets that would play nothing", () => {
    const backwards = lessonBlockSchema.safeParse({
      type: "video",
      order: 1,
      data: {
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        startSeconds: 300,
        endSeconds: 300,
      },
    });

    const endOnly = lessonBlockSchema.safeParse({
      type: "video",
      order: 1,
      data: {
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        endSeconds: 200,
      },
    });

    expect(backwards.success).toBe(false);
    expect(endOnly.success).toBe(false);
  });

  it("accepts declared pricing and reading time on a resource", () => {
    const result = createResourceSchema.safeParse({
      body: {
        title: "Binary trees notes",
        type: "document",
        url: "https://example.com/notes.pdf",
        pricing: "free",
        estimatedMinutes: 25,
      },
    });

    expect(result.success).toBe(true);
  });

  it("rejects an unknown pricing label", () => {
    const result = createResourceSchema.safeParse({
      body: {
        title: "Binary trees notes",
        type: "document",
        url: "https://example.com/notes.pdf",
        pricing: "cheap",
      },
    });

    expect(result.success).toBe(false);
  });

  it("rejects unsafe lesson image URLs", () => {
    const result = lessonBlockSchema.safeParse({
      type: "image",
      order: 1,
      data: { url: "javascript:alert(1)" },
    });

    expect(result.success).toBe(false);
  });
});
