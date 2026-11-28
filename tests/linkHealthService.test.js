jest.mock("../utils/safeFetch", () => jest.fn());

jest.mock("../utils/urlGuard", () => {
  const actual = jest.requireActual("../utils/urlGuard");

  return {
    ...actual,
    assertPublicHttpUrl: jest.fn(async (url) => new URL(url)),
  };
});

const safeFetch = require("../utils/safeFetch");
const {
  probeUrl,
  classifyStatus,
  buildSweepFilter,
  describeError,
  LINK_STATUS,
} = require("../services/LinkHealthService");

describe("link health probe", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("treats a successful HEAD as a healthy link", async () => {
    safeFetch.mockResolvedValue({ status: 200, headers: {}, body: "" });

    const result = await probeUrl("https://example.com/docs");

    expect(result.status).toBe(LINK_STATUS.OK);
    expect(result.statusCode).toBe(200);
    expect(result.error).toBeNull();
    expect(safeFetch).toHaveBeenCalledTimes(1);
    expect(safeFetch.mock.calls[0][1].method).toBe("HEAD");
  });

  it("retries with a ranged GET when the host refuses HEAD", async () => {
    safeFetch
      .mockResolvedValueOnce({ status: 405, headers: {}, body: "" })
      .mockResolvedValueOnce({ status: 200, headers: {}, body: "" });

    const result = await probeUrl("https://example.com/docs");

    expect(result.status).toBe(LINK_STATUS.OK);
    expect(safeFetch).toHaveBeenCalledTimes(2);
    expect(safeFetch.mock.calls[1][1].method).toBe("GET");
  });

  it("flags a 404 as broken", async () => {
    safeFetch.mockResolvedValue({ status: 404, headers: {}, body: "" });

    const result = await probeUrl("https://example.com/gone");

    expect(result.status).toBe(LINK_STATUS.BROKEN);
    expect(result.statusCode).toBe(404);
    expect(result.error).toContain("404");
  });

  it("separates a paywalled or rate limited page from a broken one", async () => {
    safeFetch.mockResolvedValue({ status: 403, headers: {}, body: "" });

    const result = await probeUrl("https://example.com/private");

    expect(result.status).toBe(LINK_STATUS.RESTRICTED);
    expect(result.error).toContain("403");
  });

  it("reports an unreachable host without throwing", async () => {
    safeFetch.mockRejectedValue(Object.assign(new Error("nope"), { code: "ENOTFOUND" }));

    const result = await probeUrl("https://missing.example");

    expect(result.status).toBe(LINK_STATUS.UNREACHABLE);
    expect(result.statusCode).toBeNull();
    expect(result.error).toBe("Domain could not be resolved");
  });

  it("treats a 5xx as unreachable rather than broken", async () => {
    expect(classifyStatus(503)).toBe(LINK_STATUS.UNREACHABLE);
    expect(classifyStatus(500)).toBe(LINK_STATUS.UNREACHABLE);
    expect(classifyStatus(410)).toBe(LINK_STATUS.BROKEN);
    expect(classifyStatus(200)).toBe(LINK_STATUS.OK);
  });

  it("keeps internal errors out of the stored message", () => {
    expect(describeError(new Error("connect ECONNREFUSED 10.0.0.5:80"))).toBe(
      "The link could not be reached",
    );
    expect(
      describeError(Object.assign(new Error("timeout"), { code: "ECONNABORTED" })),
    ).toBe("Request timed out");
  });

  it("selects unchecked and stale records, or everything when forced", () => {
    const stale = buildSweepFilter({ staleAfterHours: 24 });
    const forced = buildSweepFilter({ force: true });

    expect(Array.isArray(stale.$or)).toBe(true);
    expect(stale.$or).toHaveLength(3);
    expect(forced).toEqual({});
  });
});

describe("URL guard", () => {
  const { isPrivateAddress, isBlockedHostname } = jest.requireActual(
    "../utils/urlGuard",
  );

  it.each(["127.0.0.1", "10.1.2.3", "192.168.0.10", "172.20.0.1", "169.254.169.254", "::1", "fd00::1"])(
    "blocks private address %s",
    (address) => {
      expect(isPrivateAddress(address)).toBe(true);
    },
  );

  it.each(["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"])(
    "allows public address %s",
    (address) => {
      expect(isPrivateAddress(address)).toBe(false);
    },
  );

  it("blocks loopback and internal host names", () => {
    expect(isBlockedHostname("localhost")).toBe(true);
    expect(isBlockedHostname("api.localhost")).toBe(true);
    expect(isBlockedHostname("metadata.google.internal")).toBe(true);
    expect(isBlockedHostname("example.com")).toBe(false);
  });
});
