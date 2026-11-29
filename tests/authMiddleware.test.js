const jwt = require("jsonwebtoken");

const { verifyToken } = require("../middleware/authMiddleware");

const makeResponse = () => {
  const res = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};

const callWithToken = (token) => {
  const req = token ? { headers: { authorization: `Bearer ${token}` } } : { headers: {} };
  const res = makeResponse();
  const next = jest.fn();

  verifyToken(req, res, next);

  return { req, res, next };
};

describe("verifyToken", () => {
  const secret = "test-access-token-secret";

  beforeAll(() => {
    process.env.ACCESS_TOKEN_SECRET = secret;
  });

  it("rejects an expired access token with 401, not 403", () => {
    const expired = jwt.sign({ id: "507f1f77bcf86cd799439011", role: "user" }, secret, {
      expiresIn: -1,
    });

    const { res, next } = callWithToken(expired);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.status).not.toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ message: "Invalid or expired token" });
    expect(next).not.toHaveBeenCalled();
  });

  it("rejects a malformed token with 401", () => {
    const { res, next } = callWithToken("not-a-jwt");

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("rejects a missing token with 401", () => {
    const { res, next } = callWithToken();

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("accepts a valid access token", () => {
    const valid = jwt.sign({ id: "507f1f77bcf86cd799439011", role: "user" }, secret, {
      expiresIn: "5m",
    });

    const { req, next } = callWithToken(valid);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.user.id).toBe("507f1f77bcf86cd799439011");
  });
});
