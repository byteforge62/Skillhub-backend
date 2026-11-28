const { decodeEntities } = require("./linkPreview");

/**
 * Readable text from an article page: drops scripts, styles and inline SVG,
 * turns block endings into line breaks, and collapses the whitespace left
 * behind. The result is what gets summarised — never raw HTML.
 */
const htmlToText = (html, { maxChars = 15000 } = {}) => {
  const source = typeof html === "string" ? html : "";

  const text = source
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<template[\s\S]*?<\/template>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/(p|div|section|article|main|header|footer|li|h[1-6]|tr|blockquote)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  return decodeEntities(text)
    .replace(/[ \t\f\v\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, maxChars);
};

module.exports = htmlToText;
