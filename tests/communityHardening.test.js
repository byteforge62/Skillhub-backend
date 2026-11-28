jest.mock("../models/CommunityModel", () => ({
  create: jest.fn(),
  find: jest.fn(),
  findById: jest.fn(),
  findByIdAndDelete: jest.fn(),
  updateOne: jest.fn(),
}));

jest.mock("../models/PostModel", () => ({
  create: jest.fn(),
  find: jest.fn(),
  findById: jest.fn(),
  findOne: jest.fn(),
  findByIdAndDelete: jest.fn(),
  countDocuments: jest.fn(),
  aggregate: jest.fn(),
}));

const CommunityModel = require("../models/CommunityModel");
const PostModel = require("../models/PostModel");
const PostService = require("../services/PostService");
const CommunityService = require("../services/CommunityService");
const { emitToCommunity, communityRoom } = require("../socket");
const { createPostSchema } = require("../validations/post.validation");
const { createCommunitySchema } = require("../validations/community.validation");

const makeQuery = (result) => {
  const query = Promise.resolve(result);
  query.populate = jest.fn(() => query);
  query.select = jest.fn(() => query);
  query.skip = jest.fn(() => query);
  query.limit = jest.fn(() => query);
  query.sort = jest.fn(() => query);
  return query;
};

const createPost = (overrides = {}) => ({
  _id: "post-1",
  userId: "author-1",
  communityId: "community-1",
  content: "A post",
  media: [],
  likes: [],
  comments: [],
  save: jest.fn(async function save() {
    return this;
  }),
  populate: jest.fn(async function populate() {
    return this;
  }),
  ...overrides,
});

const memberCommunity = () =>
  makeQuery({ members: [{ userId: "member-1", role: "member" }] });

describe("community interaction hardening", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("rejects comments from people who have not joined the community", async () => {
    const post = createPost();
    PostModel.findById.mockResolvedValue(post);
    CommunityModel.findById.mockReturnValue(memberCommunity());

    await expect(
      PostService.addComment("post-1", "outsider", "hello", "user"),
    ).rejects.toMatchObject({ statusCode: 403 });

    expect(post.save).not.toHaveBeenCalled();
  });

  it("allows members and site admins to comment", async () => {
    const post = createPost();
    PostModel.findById.mockResolvedValue(post);
    CommunityModel.findById.mockReturnValue(memberCommunity());

    await PostService.addComment("post-1", "member-1", "hello", "user");
    expect(post.save).toHaveBeenCalledTimes(1);

    jest.clearAllMocks();
    const adminPost = createPost();
    PostModel.findById.mockResolvedValue(adminPost);

    await PostService.addComment("post-1", "moderator", "note", "admin");
    expect(CommunityModel.findById).not.toHaveBeenCalled();
    expect(adminPost.save).toHaveBeenCalledTimes(1);
  });

  it("rejects replies from non-members", async () => {
    const comment = { replies: [] };
    const post = createPost({
      comments: Object.assign([], { id: () => comment }),
    });
    PostModel.findById.mockResolvedValue(post);
    CommunityModel.findById.mockReturnValue(memberCommunity());

    await expect(
      PostService.addCommentReply("post-1", "comment-1", "outsider", "hi"),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(post.save).not.toHaveBeenCalled();
  });

  it("rejects likes from non-members", async () => {
    const post = createPost();
    PostModel.findById.mockResolvedValue(post);
    CommunityModel.findById.mockReturnValue(memberCommunity());

    await expect(
      PostService.toggleLike("post-1", "outsider", "user"),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(post.save).not.toHaveBeenCalled();
  });

  it("still allows interactions on posts outside a community", async () => {
    const post = createPost({ communityId: null });
    PostModel.findById.mockResolvedValue(post);

    await PostService.toggleLike("post-1", "anyone", "user");

    expect(CommunityModel.findById).not.toHaveBeenCalled();
    expect(post.save).toHaveBeenCalled();
  });
});

describe("community roster exposure", () => {
  const communityDoc = () => ({
    _id: "community-1",
    name: "Developers",
    description: "A room",
    createdBy: { _id: "admin-1", fullname: "Admin", avatar: null },
    members: [
      {
        userId: { _id: "admin-1", fullname: "Admin", avatar: null },
        role: "admin",
      },
      {
        userId: { _id: "member-1", fullname: "Member", avatar: null },
        role: "member",
      },
    ],
    pinnedPosts: [],
    toObject() {
      return {
        _id: this._id,
        name: this.name,
        description: this.description,
        createdBy: this.createdBy,
        members: this.members,
        pinnedPosts: this.pinnedPosts,
      };
    },
  });

  beforeEach(() => {
    jest.clearAllMocks();
    PostModel.aggregate.mockResolvedValue([
      { _id: "community-1", count: 3 },
    ]);
  });

  it("hides the member roster from anonymous visitors", async () => {
    CommunityModel.findById.mockReturnValue(makeQuery(communityDoc()));

    const community = await CommunityService.getCommunity("community-1", null);

    expect(community.members).toBeUndefined();
    expect(community.memberCount).toBe(2);
    expect(community.viewerIsMember).toBe(false);
    expect(community.viewerRole).toBeNull();
    expect(community.recentMembers).toHaveLength(2);
  });

  it("returns the roster and the viewer role to members", async () => {
    CommunityModel.findById.mockReturnValue(makeQuery(communityDoc()));

    const community = await CommunityService.getCommunity("community-1", {
      id: "member-1",
      role: "user",
    });

    expect(community.members).toHaveLength(2);
    expect(community.viewerIsMember).toBe(true);
    expect(community.viewerRole).toBe("member");
  });

  it("treats a site admin as a member", async () => {
    CommunityModel.findById.mockReturnValue(makeQuery(communityDoc()));

    const community = await CommunityService.getCommunity("community-1", {
      id: "moderator",
      role: "admin",
    });

    expect(community.viewerRole).toBe("admin");
    expect(community.viewerIsMember).toBe(true);
  });

  it("keeps rosters out of the public community list", async () => {
    CommunityModel.find.mockReturnValue(makeQuery([communityDoc()]));

    const [community] = await CommunityService.getCommunities();

    expect(community.members).toBeUndefined();
    expect(community.memberCount).toBe(2);
    expect(community.postCount).toBe(3);
  });
});

describe("community realtime helpers", () => {
  it("uses a server-derived room name", () => {
    expect(communityRoom("507f1f77bcf86cd799439011")).toBe(
      "community:507f1f77bcf86cd799439011",
    );
  });

  it("does nothing when socket.io is not initialised", () => {
    expect(() => emitToCommunity("community-1", "event", {})).not.toThrow();
    expect(() => emitToCommunity(null, "event", {})).not.toThrow();
  });
});

describe("community content validation", () => {
  it("rejects unsafe media links", () => {
    const result = createPostSchema.safeParse({
      body: { content: "Hello", media: ["javascript:alert(1)"] },
    });

    expect(result.success).toBe(false);
  });

  it("accepts HTTPS media and uploaded file paths", () => {
    const https = createPostSchema.safeParse({
      body: { content: "Hello", media: ["https://cdn.example.com/a.png"] },
    });
    const upload = createPostSchema.safeParse({
      body: { content: "Hello", media: ["/uploads/posts/a.png"] },
    });

    expect(https.success).toBe(true);
    expect(upload.success).toBe(true);
  });

  it("rejects an unsafe cover image", () => {
    const result = createCommunitySchema.safeParse({
      body: {
        name: "Group",
        description: "A group",
        coverImage: "javascript:alert(1)",
      },
    });

    expect(result.success).toBe(false);
  });
});
