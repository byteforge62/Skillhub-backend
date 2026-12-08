/**
 * Deterministic course cover art.
 *
 * A course without an uploaded cover still needs a picture in every list it
 * appears in, so one is derived from the title alone: the same title always
 * produces the same gradient and monogram. The result is a self-contained SVG
 * data URI, so it needs no bucket, no route and no client-side rendering.
 *
 * The palettes and the hash mirror `CourseThumbnail.jsx`, which keeps the
 * fallback identical if an image ever fails to load in the browser.
 */
const PALETTES = [
  ["#10352b", "#2a6a52", "#8fb49d"],
  ["#16302f", "#37605a", "#a6c3b6"],
  ["#232f22", "#4c6242", "#c3d2b8"],
  ["#1b2c2c", "#3d5850", "#9dbbb0"],
  ["#1f2d22", "#47603c", "#b7caa9"],
];

const FONT_STACK = "'Segoe UI', Inter, Helvetica, Arial, sans-serif";
const GENERATED_PREFIX = "data:image/svg+xml";

const hashOf = (value = "") =>
  [...String(value)].reduce(
    (total, character) => (total * 31 + character.charCodeAt(0)) % 9973,
    7,
  );

const initialsOf = (value = "") =>
  String(value)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase() || "SH";

const escapeXml = (value = "") =>
  String(value).replace(
    /[<>&"']/g,
    (character) =>
      ({
        "<": "&lt;",
        ">": "&gt;",
        "&": "&amp;",
        '"': "&quot;",
        "'": "&apos;",
      })[character],
  );

/** True when `value` is a cover we generated (rather than an uploaded image). */
const isGeneratedThumbnail = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .startsWith(GENERATED_PREFIX);

/**
 * Builds the data URI for a course cover from its title (and, optionally, the
 * category label shown in the corner).
 */
const buildCourseThumbnail = ({ title = "", categoryName = "" } = {}) => {
  const courseTitle = String(title || "").trim();
  const [from, mid, to] = PALETTES[hashOf(courseTitle) % PALETTES.length];
  const monogram = escapeXml(initialsOf(courseTitle));
  const label =
    escapeXml(
      String(categoryName || "")
        .trim()
        .toUpperCase()
        .slice(0, 28),
    ) || "SKILLHUB";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360" role="img" aria-label="${escapeXml(courseTitle)}">
  <defs>
    <linearGradient id="cover" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${from}"/>
      <stop offset="0.55" stop-color="${mid}"/>
      <stop offset="1" stop-color="${to}"/>
    </linearGradient>
  </defs>
  <rect width="640" height="360" fill="url(#cover)"/>
  <circle cx="556" cy="34" r="150" fill="#ffffff" fill-opacity="0.07"/>
  <circle cx="76" cy="338" r="110" fill="#ffffff" fill-opacity="0.05"/>
  <g>
    <rect x="40" y="40" width="56" height="56" rx="28" fill="#ffffff" fill-opacity="0.16"/>
    <rect x="55" y="57" width="12" height="23" rx="3" fill="#ffffff" fill-opacity="0.9"/>
    <rect x="70" y="57" width="12" height="23" rx="3" fill="#ffffff" fill-opacity="0.55"/>
  </g>
  <text x="40" y="250" font-family="${FONT_STACK}" font-size="17" font-weight="600" letter-spacing="2.6" fill="#ffffff" fill-opacity="0.72">${label}</text>
  <text x="40" y="326" font-family="${FONT_STACK}" font-size="60" font-weight="700" letter-spacing="-1" fill="#ffffff">${monogram}</text>
</svg>`;

  return `${GENERATED_PREFIX};base64,${Buffer.from(svg, "utf8").toString("base64")}`;
};

module.exports = {
  buildCourseThumbnail,
  isGeneratedThumbnail,
};
