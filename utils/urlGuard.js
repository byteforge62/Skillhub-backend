const dns = require("dns").promises;
const net = require("net");

const AppError = require("./AppError");

/**
 * Both the link checker and the metadata scraper fetch URLs that users typed.
 * Without a guard, a user could point the server at its own loopback port, the
 * cloud metadata endpoint, or any host on the private network. Every outbound
 * request therefore goes through this module first.
 */

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "metadata.google.internal",
  "metadata",
  "instance-data",
]);

const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".localdomain"];

const isPrivateIpv4 = (address) => {
  const parts = address.split(".").map(Number);

  if (parts.length !== 4 || parts.some((part) => Number.isNaN(part))) {
    return false;
  }

  const [a, b] = parts;

  if (a === 0 || a === 10 || a === 127) return true;
  // 100.64.0.0/10 — carrier-grade NAT
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 169.254.0.0/16 — link local, includes cloud metadata services
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.168.0.0/16
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 — benchmarking
  if (a === 198 && (b === 18 || b === 19)) return true;
  // 224.0.0.0/4 multicast and 240.0.0.0/4 reserved
  if (a >= 224) return true;

  return false;
};

const isPrivateIpv6 = (address) => {
  const value = String(address).toLowerCase().replace(/^\[|\]$/g, "");

  if (value === "::" || value === "::1") return true;
  // fc00::/7 unique local
  if (value.startsWith("fc") || value.startsWith("fd")) return true;
  // fe80::/10 link local
  if (value.startsWith("fe80")) return true;
  // IPv4-mapped addresses
  if (value.startsWith("::ffff:")) return isPrivateIpv4(value.slice(7));

  return false;
};

const isPrivateAddress = (address) => {
  const family = net.isIP(address);

  if (family === 4) return isPrivateIpv4(address);
  if (family === 6) return isPrivateIpv6(address);

  return false;
};

const isBlockedHostname = (hostname) =>
  BLOCKED_HOSTNAMES.has(hostname) ||
  BLOCKED_SUFFIXES.some((suffix) => hostname.endsWith(suffix));

/**
 * Returns the parsed URL when it is a public HTTP(S) target, otherwise throws
 * a 400 AppError explaining what is wrong. DNS is resolved here so that a host
 * name pointing at a private address is rejected before any request is made.
 */
const assertPublicHttpUrl = async (rawUrl) => {
  let parsed;

  try {
    parsed = new URL(String(rawUrl ?? "").trim());
  } catch {
    throw new AppError("Enter a valid URL", 400);
  }

  if (!/^https?:$/.test(parsed.protocol)) {
    throw new AppError("Only HTTP and HTTPS links can be fetched", 400);
  }

  if (parsed.username || parsed.password) {
    throw new AppError("Links with embedded credentials are not allowed", 400);
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();

  if (!hostname) {
    throw new AppError("Enter a valid URL", 400);
  }

  if (isBlockedHostname(hostname)) {
    throw new AppError("That host cannot be reached from the server", 400);
  }

  const literalFamily = net.isIP(hostname);
  let addresses;

  if (literalFamily) {
    addresses = [{ address: hostname, family: literalFamily }];
  } else {
    try {
      addresses = await dns.lookup(hostname, { all: true, verbatim: true });
    } catch {
      throw new AppError("That domain could not be resolved", 400);
    }
  }

  if (!addresses || addresses.length === 0) {
    throw new AppError("That domain could not be resolved", 400);
  }

  if (addresses.some((entry) => isPrivateAddress(entry.address))) {
    throw new AppError("That host resolves to a private address", 400);
  }

  return parsed;
};

module.exports = {
  assertPublicHttpUrl,
  isPrivateAddress,
  isBlockedHostname,
};
