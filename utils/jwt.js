const jwt = require("jsonwebtoken");
const crypto = require("crypto");

// Access tokens carry the role so guards don't need a database round-trip on
// every request. tokenVersion is the escape hatch: bump it on the user and all
// tokens issued before that moment stop being honoured.
const generateAccessToken = (user, sessionId) => {
    return jwt.sign(
      {
        id:user._id,
        email:user.email,
        role:user.role,
        tokenVersion:user.tokenVersion,
        // Ties the token to one session row, so deleting that row ends the
        // token at once instead of waiting for it to expire.
        ...(sessionId ? { sessionId: String(sessionId) } : {}),
      },
      process.env.ACCESS_TOKEN_SECRET,
      {
        expiresIn: process.env.ACCESS_TOKEN_EXPIRES_IN,
      }
    )
}

const generateRefreshToken = ({userId,sessionId,tokenVersion}) => {
   return jwt.sign(
    {
      userId,
      sessionId,
      tokenVersion,
    },
    process.env.REFRESH_TOKEN_SECRET,
    {
      expiresIn: process.env.REFRESH_TOKEN_EXPIRES_IN,
    }
   )
}

const verifyAccessToken = (token) => {
    return jwt.verify(token, process.env.ACCESS_TOKEN_SECRET);
}

const verifyRefreshToken = (token) => {
    return jwt.verify(token, process.env.REFRESH_TOKEN_SECRET);
}

// Refresh tokens are stored as hashes. A database dump then contains session
// metadata but nothing an attacker can replay against /refresh-token.
const hashRefreshToken = (token) => {
     return crypto.createHash("sha256").update(token).digest("hex");
}

module.exports = {
  generateAccessToken,
  generateRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  hashRefreshToken,
}