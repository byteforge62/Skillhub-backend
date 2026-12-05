// Branded transactional email templates. Output is table-based HTML with inline
// styles so it survives Gmail, Apple Mail and Outlook's Word renderer, plus a
// plain-text alternative for deliverability. Light palette only, matching
// DESIGN.md: emerald #16A880, forest #153F32, warm canvas #F5F3EC.
//
// `fullname` is user input, so it is escaped before interpolation.

const BRAND = {
  name: "SkillHub",
  tagline: "Learn · Build · Grow",
  emerald: "#16A880",
  emeraldStrong: "#0B6B52",
  onEmerald: "#04231A",
  forest: "#153F32",
  ink: "#10231B",
  slate: "#4E5D55",
  muted: "#6F7E75",
  canvas: "#F5F3EC",
  paper: "#FAF8F1",
  sage: "#EAF3ED",
  mint: "#C4E9DB",
  border: "#E3DED1",
};

const FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const MONO = "'JetBrains Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', monospace";

const escapeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const firstName = (fullname) => {
  const trimmed = String(fullname ?? "").trim();
  return trimmed ? trimmed.split(/\s+/)[0] : "there";
};

const assetBase = () =>
  (process.env.EMAIL_LOGO_URL || process.env.FRONTEND_URL || "").replace(
    /\/+$/,
    "",
  );

const logoUrl = () => {
  const base = assetBase();
  return base ? `${base}/email/skillhub-mark.png` : "";
};

const logoCell = (size = 44) => {
  const url = logoUrl();
  if (url) {
    return `<img src="${url}" width="${size}" height="${size}" alt="${BRAND.name}" style="display:block;width:${size}px;height:${size}px;border:0;border-radius:12px;background:${BRAND.emerald};" />`;
  }

  // No hosted mark configured: fall back to a flat emerald tile instead of a
  // broken image.
  return `<table role="presentation" border="0" cellpadding="0" cellspacing="0"><tr><td width="${size}" height="${size}" align="center" valign="middle" style="width:${size}px;height:${size}px;background:${BRAND.emerald};border-radius:12px;font-family:${FONT};font-size:${Math.round(
    size * 0.5,
  )}px;font-weight:700;color:${BRAND.onEmerald};">S</td></tr></table>`;
};

const header = () => `
  <tr>
    <td style="background:${BRAND.forest};padding:24px 32px;">
      <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0">
        <tr>
          <td align="left" valign="middle">
            <table role="presentation" border="0" cellpadding="0" cellspacing="0">
              <tr>
                <td valign="middle" style="padding-right:12px;">${logoCell(44)}</td>
                <td valign="middle" style="font-family:${FONT};font-size:22px;font-weight:700;letter-spacing:-0.5px;color:#FFFFFF;">
                  ${BRAND.name}
                </td>
              </tr>
            </table>
          </td>
          <td class="hide-sm" align="right" valign="middle" style="font-family:${FONT};font-size:11px;font-weight:600;letter-spacing:1.2px;text-transform:uppercase;color:#C4DBCD;white-space:nowrap;">
            ${BRAND.tagline}
          </td>
        </tr>
      </table>
    </td>
  </tr>
  <tr>
    <td height="3" style="height:3px;background:${BRAND.emerald};font-size:0;line-height:0;">&nbsp;</td>
  </tr>`;

const footer = () => `
  <tr>
    <td style="background:${BRAND.paper};border-top:1px solid ${BRAND.border};padding:24px 32px;">
      <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0">
        <tr>
          <td valign="top" style="font-family:${FONT};font-size:12px;line-height:20px;color:${BRAND.muted};">
            <span style="font-weight:700;color:${BRAND.ink};">${BRAND.name}</span>
            &nbsp;·&nbsp; ${BRAND.tagline}<br />
            This is a transactional email about your ${BRAND.name} account.
          </td>
          <td align="right" valign="top" style="font-family:${FONT};font-size:12px;line-height:20px;color:${BRAND.muted};white-space:nowrap;">
            &copy; ${new Date().getFullYear()} ${BRAND.name}
          </td>
        </tr>
      </table>
    </td>
  </tr>`;

const layout = ({ preheader, title, heading, intro, content, note }) => `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light only" />
  <meta name="supported-color-schemes" content="light only" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root { color-scheme: light only; }
    body { margin:0 !important; padding:0 !important; width:100% !important; background:${BRAND.canvas}; }
    table { border-collapse:collapse; }
    img { -ms-interpolation-mode:bicubic; }
    @media only screen and (max-width:620px) {
      .shell { width:100% !important; }
      .pad { padding-left:24px !important; padding-right:24px !important; }
      .hide-sm { display:none !important; }
      .otp { font-size:30px !important; letter-spacing:8px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background:${BRAND.canvas};">
  <div style="display:none;font-size:1px;color:${BRAND.canvas};line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">
    ${escapeHtml(preheader)}
  </div>

  <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="background:${BRAND.canvas};">
    <tr>
      <td align="center" style="padding:32px 12px;">
        <table role="presentation" class="shell" width="600" border="0" cellpadding="0" cellspacing="0" style="width:600px;max-width:600px;background:#FFFFFF;border:1px solid ${BRAND.border};border-radius:20px;overflow:hidden;">
          ${header()}
          <tr>
            <td class="pad" style="padding:36px 36px 12px;">
              <h1 style="margin:0 0 14px;font-family:${FONT};font-size:24px;line-height:32px;font-weight:700;letter-spacing:-0.4px;color:${BRAND.ink};">
                ${heading}
              </h1>
              <p style="margin:0;font-family:${FONT};font-size:15px;line-height:26px;color:${BRAND.slate};">
                ${intro}
              </p>
              ${content}
              ${
                note
                  ? `<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="margin:28px 0 0;">
                      <tr>
                        <td style="background:${BRAND.paper};border-left:3px solid ${BRAND.emerald};padding:14px 16px;font-family:${FONT};font-size:13px;line-height:21px;color:${BRAND.slate};">
                          ${note}
                        </td>
                      </tr>
                    </table>`
                  : ""
              }
            </td>
          </tr>
          <tr>
            <td class="pad" style="padding:0 36px 36px;">
              <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="margin-top:28px;">
                <tr><td height="1" style="height:1px;background:${BRAND.border};font-size:0;line-height:0;">&nbsp;</td></tr>
              </table>
              <p style="margin:18px 0 0;font-family:${FONT};font-size:13px;line-height:22px;color:${BRAND.muted};">
                Thanks,<br />
                <span style="font-weight:600;color:${BRAND.ink};">The ${BRAND.name} team</span>
              </p>
            </td>
          </tr>
          ${footer()}
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

const otpBlock = (otp, label = "Your verification code") => `
  <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="margin:28px 0 0;">
    <tr>
      <td align="center" style="background:${BRAND.sage};border:1px solid ${BRAND.mint};border-radius:14px;padding:22px 16px;">
        <div style="font-family:${FONT};font-size:11px;font-weight:600;letter-spacing:1.5px;text-transform:uppercase;color:${BRAND.muted};padding-bottom:10px;">
          ${label}
        </div>
        <div class="otp" style="font-family:${MONO};font-size:36px;line-height:44px;font-weight:700;letter-spacing:12px;padding-left:12px;color:${BRAND.emeraldStrong};">
          ${escapeHtml(otp)}
        </div>
      </td>
    </tr>
    <tr>
      <td align="center" style="padding-top:14px;">
        <span style="display:inline-block;background:${BRAND.paper};border:1px solid ${BRAND.border};border-radius:9999px;padding:7px 14px;font-family:${FONT};font-size:12px;font-weight:600;color:${BRAND.slate};">
          Expires in 10 minutes &nbsp;·&nbsp; single use
        </span>
      </td>
    </tr>
  </table>`;

const verificationEmail = ({ fullname, otp }) => {
  const name = escapeHtml(firstName(fullname));
  const subject = "Your SkillHub verification code";

  return {
    subject,
    html: layout({
      preheader: "Your SkillHub verification code expires in 10 minutes.",
      title: subject,
      heading: "Verify your email address",
      intro: `Hi ${name}, welcome to ${BRAND.name}. Enter the code below to finish setting up your account.`,
      content: otpBlock(otp),
      note: `If you didn't create a ${BRAND.name} account, you can safely ignore this email. Never share this code with anyone — our team will never ask for it.`,
    }),
    text: [
      `Hi ${firstName(fullname)},`,
      "",
      `Welcome to ${BRAND.name}. Use this code to verify your email address:`,
      "",
      `  ${otp}`,
      "",
      "The code expires in 10 minutes and can only be used once.",
      `If you didn't create a ${BRAND.name} account, you can safely ignore this email.`,
      "Never share this code with anyone.",
      "",
      `— The ${BRAND.name} team`,
      BRAND.tagline,
    ].join("\n"),
  };
};

const passwordResetEmail = ({ fullname, otp }) => {
  const name = escapeHtml(firstName(fullname));
  const subject = "Reset your SkillHub password";

  return {
    subject,
    html: layout({
      preheader: "Use this code to choose a new SkillHub password.",
      title: subject,
      heading: "Reset your password",
      intro: `Hi ${name}, we received a request to reset the password for your ${BRAND.name} account. Enter the code below to continue.`,
      content: otpBlock(otp, "Your reset code"),
      note: `If you didn't request a password reset, no action is needed — your password will stay the same. For extra security, never share this code with anyone.`,
    }),
    text: [
      `Hi ${firstName(fullname)},`,
      "",
      `We received a request to reset the password for your ${BRAND.name} account.`,
      "Use this code to continue:",
      "",
      `  ${otp}`,
      "",
      "The code expires in 10 minutes and can only be used once.",
      "If you didn't request this, no action is needed — your password will stay the same.",
      "",
      `— The ${BRAND.name} team`,
      BRAND.tagline,
    ].join("\n"),
  };
};

module.exports = {
  verificationEmail,
  passwordResetEmail,
};
