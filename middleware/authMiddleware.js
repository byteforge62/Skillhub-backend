const { verifyAccessToken } = require("../utils/jwt");
const RefreshTokenModel = require("../models/RefreshTokenModel");

const verifyToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    return res.status(401).json({
      message: "No token provided",
    });
  }

  const [scheme, token] = authHeader.split(" ");

  if (scheme !== "Bearer" || !token) {
    return res.status(401).json({
      message: "Invalid token format",
    });
  }

  let decoded;
  try {
    decoded = verifyAccessToken(token);
  } catch (error) {
    // 401, not 403: the credentials expired rather than the account lacking
    // permission. The SPA only refreshes the session on 401, so returning 403
    // here left every control failing until a manual reload.
    return res.status(401).json({
      message: "Invalid or expired token",
    });
  }

  // Tokens carry the session that issued them. If that session is gone or
  // revoked, the token is dead at once, even before it expires. Older tokens
  // without a session id keep working until they expire.
  if (decoded?.sessionId) {
    try {
      const session = await RefreshTokenModel.findById(decoded.sessionId).lean();
      const expired =
        session?.expiresAt && new Date(session.expiresAt) <= new Date();

      if (
        !session ||
        session.isRevoked ||
        expired ||
        String(session.userId) !== String(decoded.id)
      ) {
        return res.status(401).json({
          message: "Session has been revoked",
        });
      }
    } catch (error) {
      return res.status(401).json({
        message: "Session has been revoked",
      });
    }
  }

  req.user = decoded;
  next();
};

/**
 * Public endpoints that can personalise their response when a token happens to
 * be present (e.g. RSVP state on the public event list). Invalid tokens are
 * treated as anonymous rather than rejected, so browsing never breaks.
 */
const optionalAuth = (req, _res, next) => {
  const authHeader = req.headers.authorization;

  if (authHeader) {
    const [scheme, token] = authHeader.split(" ");

    if (scheme === "Bearer" && token) {
      try {
        req.user = verifyAccessToken(token);
      } catch (error) {
        req.user = undefined;
      }
    }
  }

  next();
};

const isAdmin = (req, res, next) => {
  if (req.user.role !== "admin") {
    return res.status(403).json({
      message: "Access Denied, Admins Only",
    });
  }

  next();
};

module.exports = {
  verifyToken,
  optionalAuth,
  isAdmin,
};
