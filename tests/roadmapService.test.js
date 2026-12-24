jest.mock("../utils/safeFetch", () => jest.fn());
jest.mock("../models/CoursesModel", () => ({
  find: jest.fn(),
  findById: jest.fn(),
}));
jest.mock("../models/ResourcesModel", () => ({ find: jest.fn() }));
jest.mock("../services/LessonSourceService", () => ({
  searchSources: jest.fn(),
}));

const safeFetch = require("../utils/safeFetch");
const CourseModel = require("../models/CoursesModel");
const ResourceModel = require("../models/ResourcesModel");
const LessonSourceService = require("../services/LessonSourceService");
const RoadmapService = require("../services/RoadmapService");

const COURSE_ID = "507f1f77bcf86cd799439011";

const leanChain = (value) => {
  const chain = {
    select: () => chain,
    populate: () => chain,
    limit: () => chain,
    lean: () => Promise.resolve(value),
  };

  return chain;
};

const ok = (body) => ({ status: 200, body: JSON.stringify(body) });

const CATALOGUE = [
  {
    slug: "react",
    title: { card: "React", page: "React Developer" },
    description: "Step by step guide to becoming a React developer in @currentYear@",
    status: "published",
    type: "skill",
  },
  {
    slug: "react-native",
    title: { card: "React Native", page: "React Native Developer" },
    description: "Build mobile apps with React Native.",
    status: "published",
    type: "skill",
  },
  {
    slug: "typescript",
    title: { card: "TypeScript", page: "TypeScript" },
    description: "Learn TypeScript types.",
    status: "published",
    type: "skill",
  },
  {
    slug: "docker",
    title: { card: "Docker", page: "Docker" },
    description: "Container basics.",
    status: "published",
    type: "skill",
  },
  {
    slug: "kubernetes",
    title: { card: "Kubernetes", page: "Kubernetes" },
    description: "Run containers at scale.",
    status: "published",
    type: "skill",
  },
  {
    slug: "system-design",
    title: { card: "System Design", page: "System Design" },
    description: "Design large systems.",
    status: "published",
    type: "skill",
  },
  {
    slug: "product-design",
    title: { card: "Product Design", page: "Product Designer" },
    description: "Design products people can use.",
    status: "published",
    type: "skill",
  },
  {
    slug: "api-design",
    title: { card: "API Design", page: "API Design" },
    description: "Design APIs that last.",
    status: "published",
    type: "skill",
  },
  {
    slug: "design-system",
    title: { card: "Design System", page: "Design System" },
    description: "Reusable components and tokens.",
    status: "published",
    type: "skill",
  },
  {
    slug: "javascript",
    title: { card: "JavaScript", page: "JavaScript" },
    description: "The language of the web.",
    status: "published",
    type: "skill",
  },
  {
    slug: "draft-roadmap",
    title: { card: "Draft", page: "Draft" },
    description: "Not published.",
    status: "draft",
    type: "skill",
  },
];

const REACT_DETAIL = {
  slug: "react",
  title: { card: "React", page: "React Developer" },
  description: "Step by step guide to becoming a React developer in @currentYear@",
  type: "skill",
  updatedAt: "2026-01-05T10:00:00.000Z",
  relatedRoadmaps: ["javascript", "not-a-real-slug!"],
  nodes: [
    { id: "n-vite", type: "subtopic", position: { x: 296, y: 114 }, data: { label: "Vite", legend: { label: "Personal Recommendation" } } },
    { id: "n-cli", type: "topic", position: { x: -93, y: 115 }, data: { label: "CLI Tools" } },
    { id: "n-components", type: "topic", position: { x: -93, y: 265 }, data: { label: "Components" } },
    { id: "n-jsx", type: "subtopic", position: { x: -498, y: 268 }, data: { label: "JSX" } },
    { id: "n-props", type: "subtopic", position: { x: -498, y: 321 }, data: { label: "Props vs State" } },
    { id: "n-label", type: "label", position: { x: -459, y: 481 }, data: { label: "Component Basics" } },
    { id: "n-state", type: "subtopic", position: { x: 285, y: 604 }, data: { label: "useState", legend: { label: "Personal Recommendation" } } },
    { id: "n-edge", type: "vertical", position: { x: 0, y: 0 }, data: { label: "vertical node" } },
    { id: "n-empty", type: "topic", position: { x: 0, y: 900 }, data: { label: "   " } },
    {
      id: "n-section",
      type: "section",
      position: { x: -520, y: 230 },
      width: 900,
      height: 160,
      data: { style: {} },
    },
  ],
  edges: [
    { id: "e-cli-vite", source: "n-cli", target: "n-vite" },
    { id: "e-components-jsx", source: "n-components", target: "n-jsx" },
  ],
};

const routeFetch = (url) => {
  if (url.endsWith("/api/v1-list-official-roadmaps")) {
    return Promise.resolve(ok(CATALOGUE));
  }

  if (url.endsWith("/api/v1-official-roadmap/react")) {
    return Promise.resolve(ok(REACT_DETAIL));
  }

  return Promise.resolve({ status: 404, body: "{}" });
};

describe("RoadmapService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    RoadmapService.clearRoadmapCache();
    safeFetch.mockImplementation(routeFetch);
    CourseModel.find.mockReturnValue(leanChain([]));
    CourseModel.findById.mockReturnValue(leanChain(null));
    ResourceModel.find.mockReturnValue(leanChain([]));
    LessonSourceService.searchSources.mockResolvedValue({
      query: "x",
      provider: "wikipedia",
      results: [],
    });
  });

  it("lists the roadmap.sh catalogue and caches it", async () => {
    const first = await RoadmapService.listExternalRoadmaps();
    await RoadmapService.listExternalRoadmaps();

    expect(safeFetch).toHaveBeenCalledTimes(1);
    expect(first).toMatchObject({
      source: "roadmap.sh",
      sourceUrl: "https://roadmap.sh",
    });
    expect(first.count).toBe(CATALOGUE.length - 1);
    expect(first.roadmaps.some((entry) => entry.slug === "draft-roadmap")).toBe(
      false,
    );

    const react = first.roadmaps.find((entry) => entry.slug === "react");
    expect(react).toMatchObject({
      title: "React Developer",
      shortTitle: "React",
      type: "skill",
      typeLabel: "Skill",
      url: "https://roadmap.sh/react",
    });
    expect(react).not.toHaveProperty("thumbnailUrl");
    expect(react.description).toContain(String(new Date().getFullYear()));
    expect(react.description).not.toContain("@currentYear@");
  });

  it("orders roadmap steps by row with topics before subtopics", async () => {
    const roadmap = await RoadmapService.getExternalRoadmap("react");

    expect(roadmap.steps.map((step) => step.label)).toEqual([
      "CLI Tools",
      "Vite",
      "Components",
      "JSX",
      "Props vs State",
      "Component Basics",
      "useState",
    ]);
    expect(roadmap.steps.map((step) => step.kind)).toEqual([
      "topic",
      "subtopic",
      "topic",
      "subtopic",
      "subtopic",
      "stage",
      "subtopic",
    ]);
    expect(roadmap.steps[1].legend).toBe("Personal Recommendation");
    expect(roadmap.steps[0].legend).toBeNull();
    expect(roadmap.steps[0].order).toBe(1);

    // A direct edge links Vite to CLI Tools. The section box holds only
    // Components, so it links Props vs State to Components. useState has no
    // clear link and must not join the last topic.
    const parentOf = (label) =>
      roadmap.steps.find((step) => step.label === label).parentId;
    expect(parentOf("Vite")).toBe("n-cli");
    expect(parentOf("JSX")).toBe("n-components");
    expect(parentOf("Props vs State")).toBe("n-components");
    expect(parentOf("useState")).toBeNull();
    expect(parentOf("Components")).toBeNull();
    expect(roadmap.topics).toEqual(["CLI Tools", "Components"]);
    expect(roadmap).toMatchObject({
      source: "roadmap.sh",
      sourceUrl: "https://roadmap.sh/react",
      title: "React Developer",
      typeLabel: "Skill",
      stepCount: 7,
      updatedAt: "2026-01-05T10:00:00.000Z",
    });
    expect(roadmap.related).toEqual([
      {
        slug: "javascript",
        title: "JavaScript",
        url: "https://roadmap.sh/javascript",
      },
    ]);
  });

  it("keeps the roadmap.sh graph layout with node positions and edges", async () => {
    const roadmap = await RoadmapService.getExternalRoadmap("react");

    const node = (label) =>
      roadmap.graph.nodes.find((entry) => entry.label === label);

    expect(roadmap.graph.nodes.map((entry) => entry.label)).toEqual([
      "Vite",
      "CLI Tools",
      "Components",
      "JSX",
      "Props vs State",
      "Component Basics",
      "useState",
      "vertical node",
      "",
    ]);
    expect(node("CLI Tools")).toMatchObject({
      id: "n-cli",
      kind: "topic",
      x: -93,
      y: 115,
      width: 180,
      height: 49,
    });
    expect(node("Vite").legend).toBe("Personal Recommendation");
    expect(roadmap.graph.nodes.some((entry) => entry.id === "n-empty")).toBe(
      false,
    );
    expect(node("vertical node")).toMatchObject({
      kind: "vertical",
      x: 0,
      y: 0,
    });
    expect(roadmap.graph.edges).toEqual([
      {
        id: "e-cli-vite",
        source: "n-cli",
        target: "n-vite",
        sourceHandle: null,
        targetHandle: null,
        dashed: false,
      },
      {
        id: "e-components-jsx",
        source: "n-components",
        target: "n-jsx",
        sourceHandle: null,
        targetHandle: null,
        dashed: false,
      },
    ]);
  });

  it("caches a roadmap detail after the first fetch", async () => {
    await RoadmapService.getExternalRoadmap("react");
    await RoadmapService.getExternalRoadmap("react");

    const detailCalls = safeFetch.mock.calls.filter(([url]) =>
      url.includes("/api/v1-official-roadmap/react"),
    );
    expect(detailCalls).toHaveLength(1);
  });

  it("reports a missing roadmap as 404 and a broken source as 502", async () => {
    await expect(
      RoadmapService.getExternalRoadmap("missing-roadmap"),
    ).rejects.toMatchObject({ statusCode: 404 });

    safeFetch.mockResolvedValueOnce({ status: 500, body: "" });
    await expect(
      RoadmapService.getExternalRoadmap("react"),
    ).rejects.toMatchObject({ statusCode: 502 });

    safeFetch.mockResolvedValueOnce({ status: 200, body: "not json" });
    await expect(
      RoadmapService.getExternalRoadmap("react"),
    ).rejects.toMatchObject({ statusCode: 502 });

    safeFetch.mockRejectedValueOnce(new Error("timeout"));
    await expect(
      RoadmapService.getExternalRoadmap("react"),
    ).rejects.toMatchObject({ statusCode: 502 });
  });

  it("rejects a roadmap name that is not a slug", async () => {
    await expect(
      RoadmapService.getExternalRoadmap("Bad Name!"),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      RoadmapService.resolveRoadmap({ slug: "Bad Name!" }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(safeFetch).not.toHaveBeenCalled();
  });

  it("matches topics and aliases to the right roadmap", () => {
    const best = (text, weight = 1) =>
      RoadmapService.rankRoadmaps(
        CATALOGUE.filter((entry) => entry.status !== "draft").map((entry) => ({
          slug: entry.slug,
          title: entry.title.page,
          shortTitle: entry.title.card,
          description: entry.description,
          type: entry.type,
          typeLabel: "Skill",
          url: `https://roadmap.sh/${entry.slug}`,
        })),
        RoadmapService.keywordWeights([{ text, weight }]),
      )[0];

    expect(best("React").slug).toBe("react");
    expect(best("Docker").slug).toBe("docker");
    expect(best("k8s").slug).toBe("kubernetes");
    expect(best("System design").slug).toBe("system-design");
    expect(best("UI design").slug).toBe("product-design");
    expect(best("Cooking")).toBeUndefined();
  });

  it("ranks a course title above its tags", () => {
    const catalogue = CATALOGUE.filter((entry) => entry.status !== "draft").map(
      (entry) => ({
        slug: entry.slug,
        title: entry.title.page,
        shortTitle: entry.title.card,
        description: entry.description,
        type: entry.type,
        typeLabel: "Skill",
        url: `https://roadmap.sh/${entry.slug}`,
      }),
    );

    const course = (title, tags) =>
      RoadmapService.rankRoadmaps(
        catalogue,
        RoadmapService.keywordWeights([
          { text: title, weight: 2 },
          { text: tags.join(" "), weight: 1 },
        ]),
      )[0]?.slug;

    expect(course("TypeScript for People Who Ship", ["typescript", "react"])).toBe(
      "typescript",
    );
    expect(
      course("React State, Without the Guesswork", [
        "skillhub-demo",
        "react",
        "state",
      ]),
    ).toBe("react");
    expect(
      course("Designing REST APIs That Age Well", ["api", "rest", "express"]),
    ).toBe("api-design");
  });

  it("resolves a course to a roadmap with related SkillHub content", async () => {
    CourseModel.findById.mockReturnValue(
      leanChain({
        _id: COURSE_ID,
        title: "React State, Without the Guesswork",
        level: "Intermediate",
        tags: ["skillhub-demo", "react", "state", "hooks"],
      }),
    );
    CourseModel.find.mockReturnValue(
      leanChain([
        { _id: "c1", title: "React State, Without the Guesswork", level: "Intermediate", tags: ["react", "state"] },
        { _id: "c2", title: "SQL for Application Developers", level: "Beginner", tags: ["sql", "postgres"] },
      ]),
    );
    ResourceModel.find.mockReturnValue(
      leanChain([
        { _id: "r1", title: "React docs: Managing State", url: "https://react.dev/learn/managing-state", type: "link", tags: ["react", "state"], description: "" },
        { _id: "r2", title: "Git and GitHub for beginners", url: "https://git-scm.com/docs", type: "document", tags: ["git"], description: "" },
      ]),
    );

    const result = await RoadmapService.resolveRoadmap({ courseId: COURSE_ID });

    expect(result.kind).toBe("course");
    expect(result.query).toBe("React State, Without the Guesswork");
    expect(result.course).toMatchObject({
      _id: COURSE_ID,
      title: "React State, Without the Guesswork",
      url: `/courses/${COURSE_ID}`,
    });
    expect(result.roadmap.slug).toBe("react");
    expect(result.matches.map((entry) => entry.slug)).toContain("react");
    expect(result.matches[0]).not.toHaveProperty("score");
    expect(result.courses.map((entry) => entry.title)).toEqual([
      "React State, Without the Guesswork",
    ]);
    expect(result.resources.map((entry) => entry.title)).toEqual([
      "React docs: Managing State",
    ]);
    expect(result.starter).toBeNull();
    expect(LessonSourceService.searchSources).not.toHaveBeenCalled();
  });

  it("builds a starter path from web reading when no roadmap matches", async () => {
    LessonSourceService.searchSources.mockResolvedValue({
      query: "Guitar",
      provider: "wikipedia",
      results: [
        {
          title: "Guitar",
          url: "https://en.wikipedia.org/wiki/Guitar",
          siteName: "Wikipedia",
          snippet: "The guitar is a stringed musical instrument.",
        },
        {
          title: "Acoustic guitar",
          url: "https://en.wikipedia.org/wiki/Acoustic_guitar",
          siteName: "Wikipedia",
          snippet: "An acoustic guitar has a hollow body.",
        },
      ],
    });

    const result = await RoadmapService.resolveRoadmap({ topic: "Guitar" });

    expect(result.roadmap).toBeNull();
    expect(result.matches).toEqual([]);
    expect(result.kind).toBe("topic");
    expect(LessonSourceService.searchSources).toHaveBeenCalledWith("Guitar", {
      limit: 5,
    });
    expect(result.starter).toMatchObject({
      label: "Starter path for Guitar",
      steps: [
        {
          order: 1,
          title: "Guitar",
          url: "https://en.wikipedia.org/wiki/Guitar",
          siteName: "Wikipedia",
        },
        {
          order: 2,
          title: "Acoustic guitar",
          url: "https://en.wikipedia.org/wiki/Acoustic_guitar",
        },
      ],
    });
  });

  it("caches a resolved topic so roadmap.sh and the web search run once", async () => {
    LessonSourceService.searchSources.mockResolvedValue({
      query: "Guitar",
      provider: "wikipedia",
      results: [
        {
          title: "Guitar",
          url: "https://en.wikipedia.org/wiki/Guitar",
          siteName: "Wikipedia",
          snippet: "The guitar is a stringed musical instrument.",
        },
      ],
    });

    const first = await RoadmapService.resolveRoadmap({ topic: "Guitar" });
    const second = await RoadmapService.resolveRoadmap({ topic: "Guitar" });

    const roadmapCalls = safeFetch.mock.calls.filter(([url]) =>
      url.includes("roadmap.sh"),
    );
    expect(roadmapCalls).toHaveLength(1);
    expect(LessonSourceService.searchSources).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
  });

  it("returns a roadmap directly when a slug is given", async () => {
    const result = await RoadmapService.resolveRoadmap({ slug: "react" });

    expect(result.roadmap.slug).toBe("react");
    expect(result.matches).toEqual([]);
    expect(result.query).toBe("React Developer");
    expect(result.starter).toBeNull();
  });

  it("needs a topic, a course or a roadmap name", async () => {
    await expect(RoadmapService.resolveRoadmap({})).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(
      RoadmapService.resolveRoadmap({ topic: "   " }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("reports a missing course as 404", async () => {
    await expect(
      RoadmapService.resolveRoadmap({ courseId: COURSE_ID }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});
