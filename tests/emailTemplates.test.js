const {
  verificationEmail,
  passwordResetEmail,
} = require("../utils/emailTemplates");

const ORIGINAL_ENV = {
  FRONTEND_URL: process.env.FRONTEND_URL,
  EMAIL_LOGO_URL: process.env.EMAIL_LOGO_URL,
};

beforeEach(() => {
  process.env.FRONTEND_URL = "https://app.skillhub.example";
  delete process.env.EMAIL_LOGO_URL;
});

afterAll(() => {
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("verification email", () => {
  it("renders the brand, code, expiry and hosted mark", () => {
    const mail = verificationEmail({ fullname: "Ada Lovelace", otp: "482913" });

    expect(mail.subject).toBe("Your SkillHub verification code");
    expect(mail.html).toContain("Verify your email address");
    expect(mail.html).toContain("Hi Ada,");
    expect(mail.html).toContain("482913");
    expect(mail.html).toContain("Expires in 10 minutes");
    expect(mail.html).toContain(
      "https://app.skillhub.example/email/skillhub-mark.png",
    );
    expect(mail.html).toContain("#16A880");
    expect(mail.text).toContain("482913");
    expect(mail.text).not.toContain("<");
  });

  it("escapes the recipient name before interpolating it", () => {
    const mail = verificationEmail({
      fullname: '<script>alert("x")</script>',
      otp: "111111",
    });

    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&lt;script&gt;");
  });
});

describe("password reset email", () => {
  it("renders reset copy and the code", () => {
    const mail = passwordResetEmail({ fullname: "Grace Hopper", otp: "907431" });

    expect(mail.subject).toBe("Reset your SkillHub password");
    expect(mail.html).toContain("Reset your password");
    expect(mail.html).toContain("Hi Grace,");
    expect(mail.html).toContain("907431");
    expect(mail.text).toContain("907431");
    expect(mail.text).toContain("password");
  });
});

describe("email asset base", () => {
  it("prefers EMAIL_LOGO_URL and strips its trailing slash", () => {
    process.env.EMAIL_LOGO_URL = "https://cdn.skillhub.example/";

    const mail = verificationEmail({ fullname: "Ada", otp: "123456" });

    expect(mail.html).toContain(
      "https://cdn.skillhub.example/email/skillhub-mark.png",
    );
    expect(mail.html).not.toContain("cdn.skillhub.example//");
  });

  it("falls back to a flat tile when no asset origin is configured", () => {
    delete process.env.FRONTEND_URL;

    const mail = verificationEmail({ fullname: "Ada", otp: "123456" });

    expect(mail.html).not.toContain("<img");
    expect(mail.html).toContain("background:#16A880");
  });
});
