const {
  createLessonSchema,
  updateLessonSchema,
  visualSceneSchema,
} = require("../validations/lesson.validation");
const { createCourseSchema } = require("../validations/course.validation");

const validScene = {
  visualMode: "network-flow",
  title: "How a request reaches the database",
  nodes: [
    {
      id: "node-1",
      label: "Client browser",
      category: "client",
      x: 90,
      y: 140,
      hoverSummary: "The learner's browser sends an HTTPS request.",
      deepDetail: "The browser resolves DNS, opens a TLS session and sends the request.",
      codeSnippet: "GET /api/courses",
    },
    {
      id: "node-2",
      label: "API server",
      category: "server",
      x: 360,
      y: 140,
      hoverSummary: "The API validates the session and queries the database.",
      deepDetail: "Express routes the request through authentication and the service layer.",
    },
  ],
  edges: [
    {
      from: "node-1",
      to: "node-2",
      label: "HTTPS request",
      stepOrder: 1,
    },
  ],
};

const createBody = (overrides = {}) => ({
  body: {
    title: "Reading a visual architecture",
    order: 1,
    ...overrides,
  },
});

describe("lesson visualScene schema", () => {
  it("keeps legacy lesson payloads valid without a visualScene", () => {
    const result = createLessonSchema.safeParse(createBody());

    expect(result.success).toBe(true);
    expect(result.data.body.visualScene).toBeNull();
  });

  it("accepts an explicit null when a creator removes a visual", () => {
    const result = createLessonSchema.safeParse(
      createBody({ visualScene: null }),
    );

    expect(result.success).toBe(true);
    expect(result.data.body.visualScene).toBeNull();
  });

  it("accepts a complete visual scene", () => {
    const result = createLessonSchema.safeParse(
      createBody({ visualScene: validScene }),
    );

    expect(result.success).toBe(true);
    expect(result.data.body.visualScene.nodes).toHaveLength(2);
    expect(result.data.body.visualScene.edges[0].stepOrder).toBe(1);
  });

  it("defaults the optional code snippet on a node", () => {
    const scene = {
      ...validScene,
      nodes: validScene.nodes.map((node) => ({ ...node, codeSnippet: undefined })),
    };

    const result = visualSceneSchema.safeParse(scene);

    expect(result.success).toBe(true);
    expect(result.data.nodes[0].codeSnippet).toBe("");
  });

  it("rejects an unknown node category", () => {
    const scene = {
      ...validScene,
      nodes: [{ ...validScene.nodes[0], category: "mainframe" }],
      edges: [],
    };

    expect(visualSceneSchema.safeParse(scene).success).toBe(false);
  });

  it("rejects a connection that points at a missing node", () => {
    const scene = {
      ...validScene,
      edges: [{ from: "node-1", to: "node-9", stepOrder: 1 }],
    };

    expect(visualSceneSchema.safeParse(scene).success).toBe(false);
  });

  it("rejects duplicate node ids", () => {
    const scene = {
      ...validScene,
      nodes: [validScene.nodes[0], { ...validScene.nodes[1], id: "node-1" }],
      edges: [],
    };

    expect(visualSceneSchema.safeParse(scene).success).toBe(false);
  });

  it("requires both the hover summary and the deep detail", () => {
    const withoutHover = {
      ...validScene,
      nodes: [{ ...validScene.nodes[0], hoverSummary: "" }],
      edges: [],
    };
    const withoutDetail = {
      ...validScene,
      nodes: [{ ...validScene.nodes[0], deepDetail: "" }],
      edges: [],
    };

    expect(visualSceneSchema.safeParse(withoutHover).success).toBe(false);
    expect(visualSceneSchema.safeParse(withoutDetail).success).toBe(false);
  });

  it("allows a lesson update that only changes the visual", () => {
    const result = updateLessonSchema.safeParse({
      body: { visualScene: validScene },
    });

    expect(result.success).toBe(true);
  });

  it("still rejects an empty lesson update", () => {
    expect(updateLessonSchema.safeParse({ body: {} }).success).toBe(false);
  });

  it("rejects a scene with more than 30 nodes", () => {
    const nodes = Array.from({ length: 31 }, (_, index) => ({
      ...validScene.nodes[0],
      id: `node-${index + 1}`,
    }));

    expect(
      visualSceneSchema.safeParse({ ...validScene, nodes, edges: [] }).success,
    ).toBe(false);
  });

  it("rejects a scene with more than 50 connections", () => {
    const edges = Array.from({ length: 51 }, (_, index) => ({
      from: "node-1",
      to: "node-2",
      label: `Step ${index + 1}`,
      stepOrder: index + 1,
    }));

    expect(visualSceneSchema.safeParse({ ...validScene, edges }).success).toBe(
      false,
    );
  });

  it("keeps course creation valid with no visual fields", () => {
    const result = createCourseSchema.safeParse({
      body: {
        title: "Production systems",
        description:
          "A practical course about debugging and operating production services.",
        category: "64b7f0c2a1b2c3d4e5f60718",
        duration: 90,
      },
    });

    expect(result.success).toBe(true);
  });
});
