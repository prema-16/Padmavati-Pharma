const jwt = require("jsonwebtoken");
const User = require("../models/User");

// Protect routes - verify JWT
exports.protect = async (req, res, next) => {
  let token;

  if (req.headers.authorization && req.headers.authorization.startsWith("Bearer")) {
    token = req.headers.authorization.split(" ")[1];
  }

  if (!token) {
    return res.status(401).json({ success: false, message: "Not authorized. No token." });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = await User.findById(decoded.id).select("-password");

    if (!req.user) {
      return res.status(401).json({ success: false, message: "User not found." });
    }

    if (!req.user.isActive) {
      return res.status(401).json({ success: false, message: "Account deactivated." });
    }

    // Token version validation & revocation check
    const currentVersion = req.user.tokenVersion || 0;
    if (decoded.tokenVersion === undefined) {
      // Legacy token during transition period: accepted only if user hasn't incremented version
      if (currentVersion > 0) {
        return res.status(401).json({ success: false, message: "Session revoked. Please log in again." });
      }
    } else if (decoded.tokenVersion !== currentVersion) {
      return res.status(401).json({ success: false, message: "Session revoked. Please log in again." });
    }

    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: "Token invalid or expired." });
  }
};

// Authorize roles
exports.authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Role '${req.user ? req.user.role : "unknown"}' is not authorized to access this route.`,
      });
    }
    next();
  };
};
