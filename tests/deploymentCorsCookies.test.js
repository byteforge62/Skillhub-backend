const request = require("supertest");
const express = require("express");
const cookieParser = require("cookie-parser");

const PRODUCTION_ORIGIN = "https://skillhub.vercel.app";
const PREVIEW_ORIGIN = "https://preview.skillhub.vercel.app";
const LEGACY_ORIGIN = "https://legacy.skillhub.app";

// app.js loads dotenv, which never overwrites values that already exist. Set
// the deployment allow-list before requiring the app so this suite does not
// depend on whatever .env happens to contain.
const ORIGINAL_ENV = {
  FRONTEND_URL: process.env.FRONTEND_URL,
  CLIENT_URL: process.env.CLIENT_URL,
  NODE_ENV: process.env.NODE_ENV,
};

// Deliberately messy: spaces, a trailing slash, and two origins. Real
// dashboards are pasted into, so parsing must tolerate all three.
process.env.FRONTEND_URL = ` ${PRODUCTION_ORIGIN} , ${PREVIEW_ORIGIN}/ `;
process.env.CLIENT_URL = LEGACY_ORIGIN;

const app = require("../app");

afterAll(() => {
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

const withOrigin = (origin) =>
  request(app).get("/health").set("Origin", origin);

describe("CORS allow-list", () => {
  beforeEach(() => {
    process.env.NODE_ENV = "test";
  });

  it("echoes the FRONTEND_URL origin with credentials enabled", async () => {
    const response = await withOrigin(PRODUCTION_ORIGIN);

    expect(response.status).toBe(200);
    expect(response.headers["access-control-allow-origin"]).toBe(
      PRODUCTION_ORIGIN,
    );
    expect(response.headers["access-control-allow-credentials"]).toBe("true");
  });

  it("accepts every comma-separated origin and ignores trailing slashes and spaces", async () => {
    const response = await withOrigin(PREVIEW_ORIGIN);

    expect(response.status).toBe(200);
    expect(response.headers["access-control-allow-origin"]).toBe(PREVIEW_ORIGIN);
  });

  it("still honours CLIENT_URL as an alias", async () => {
    const response = await withOrigin(LEGACY_ORIGIN);

    expect(response.status).toBe(200);
    expect(response.headers["access-control-allow-origin"]).toBe(LEGACY_ORIGIN);
  });

  it("allows loopback origins outside production", async () => {
    for (const origin of [
      "http://localhost:5173",
      "http://localhost:3000",
      "http://127.0.0.1:4173",
    ]) {
      const response = await withOrigin(origin);

      expect(response.status).toBe(200);
      expect(response.headers["access-control-allow-origin"]).toBe(origin);
    }
  });

  it("rejects loopback origins in production", async () => {
    process.env.NODE_ENV = "production";

    const response = await withOrigin("http://localhost:5173");

    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("keeps configured origins allowed in production", async () => {
    process.env.NODE_ENV = "production";

    const response = await withOrigin(PRODUCTION_ORIGIN);

    expect(response.headers["access-control-allow-origin"]).toBe(
      PRODUCTION_ORIGIN,
    );
  });

  it("rejects an origin that is not on the allow-list", async () => {
    const response = await withOrigin("https://evil.example.com");

    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("answers preflight with the supported methods and headers", async () => {
    const response = await request(app)
      .options("/posts/507f1f77bcf86cd799439011/comment")
      .set("Origin", PRODUCTION_ORIGIN)
      .set("Access-Control-Request-Method", "PATCH")
      .set("Access-Control-Request-Headers", "authorization,content-type");

    expect(response.status).toBe(204);
    expect(response.headers["access-control-allow-origin"]).toBe(
      PRODUCTION_ORIGIN,
    );

    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      expect(response.headers["access-control-allow-methods"]).toContain(method);
    }
    expect(response.headers["access-control-allow-headers"]).toContain(
      "Authorization",
    );
  });

  it("lets server-to-server requests without an Origin through", async () => {
    const response = await request(app).get("/health");

    expect(response.status).toBe(200);
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("refresh cookie flags", () => {
  const AuthService = require("../services/AuthService");
  const UserController = require("../controllers/UserController");

  const cookieApp = express();
  cookieApp.use(express.json());
  cookieApp.use(cookieParser());
  cookieApp.post("/loginuser", UserController.LoginUser);
  cookieApp.post("/logout", UserController.logout);

  let loginSpy;
  let logoutSpy;

  beforeEach(() => {
    loginSpy = jest.spyOn(AuthService, "login").mockResolvedValue({
      accessToken: "access-token",
      refreshToken: "refresh-token",
    });
    logoutSpy = jest.spyOn(AuthService, "logout").mockResolvedValue(null);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const login = () =>
    request(cookieApp)
      .post("/loginuser")
      .send({ email: "learner@example.com", password: "secret" });

  const setCookie = (response) => response.headers["set-cookie"][0];

  it("sets HttpOnly, Secure and SameSite=None in production", async () => {
    process.env.NODE_ENV = "production";

    const response = await login();
    const cookie = setCookie(response);

    expect(loginSpy).toHaveBeenCalledWith(
      "learner@example.com",
      "secret",
      expect.anything(),
    );
    expect(cookie).toContain("refreshToken=refresh-token");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=None");
    expect(cookie).not.toContain("SameSite=Lax");
  });

  it("keeps the cookie HttpOnly and SameSite=Lax in development", async () => {
    process.env.NODE_ENV = "development";

    const response = await login();
    const cookie = setCookie(response);

    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).not.toContain("SameSite=None");
    expect(cookie).not.toContain("Secure");
  });

  it("clears the cookie with matching cross-site attributes in production", async () => {
    process.env.NODE_ENV = "production";

    const response = await request(cookieApp)
      .post("/logout")
      .set("Cookie", "refreshToken=refresh-token");

    const cookie = setCookie(response);
    expect(logoutSpy).toHaveBeenCalledWith("refresh-token");
    expect(cookie).toMatch(/^refreshToken=;/);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=None");
  });

  it("clears the cookie with Lax attributes in development", async () => {
    process.env.NODE_ENV = "development";

    const response = await request(cookieApp)
      .post("/logout")
      .set("Cookie", "refreshToken=refresh-token");

    const cookie = setCookie(response);
    expect(cookie).toMatch(/^refreshToken=;/);
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).not.toContain("SameSite=None");
  });
});
