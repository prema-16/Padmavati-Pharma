const crypto = require("crypto");

/**
 * Express middleware that assigns a unique UUID v4 to each request.
 * Sets req.id and the X-Request-Id response header.
 */
function requestIdMiddleware(req, res, next) {
  const reqId = req.headers["x-request-id"] || crypto.randomUUID();
  req.id = reqId;
  res.setHeader("X-Request-Id", reqId);
  next();
}

module.exports = requestIdMiddleware;
