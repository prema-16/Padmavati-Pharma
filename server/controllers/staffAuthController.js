const jwt = require("jsonwebtoken");
const User = require("../models/User");
const StoreMembership = require("../models/StoreMembership");
const loginThrottle = require("../middleware/loginThrottle");
const logger = require("../utils/logger");

// Helper: sign staff JWT (global identity without storeId claim)
function signStaffToken(user) {
  return jwt.sign(
    {
      id: user._id,
      type: "staff",
      tokenVersion: user.tokenVersion || 0,
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRE || "24h" }
  );
}

// @POST /api/staff/auth/login
exports.login = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Please provide email and password",
        code: "MISSING_CREDENTIALS",
      });
    }

    const normalizedEmail = email.trim().toLowerCase().normalize("NFKC");
    const user = await User.findOne({ email: normalizedEmail }).select("+password");

    if (!user || !(await user.matchPassword(password))) {
      loginThrottle.recordFailedAttempt(normalizedEmail, "staff");
      logger.warn("Staff login failed - invalid credentials", {
        requestId: req.id,
      });
      return res.status(401).json({
        success: false,
        message: "Invalid credentials",
        code: "INVALID_CREDENTIALS",
      });
    }

    if (!user.isActive) {
      loginThrottle.recordFailedAttempt(normalizedEmail, "staff");
      logger.warn("Staff login failed - account deactivated", {
        userId: user._id,
        requestId: req.id,
      });
      return res.status(401).json({
        success: false,
        message: "Account deactivated. Contact system administrator.",
        code: "ACCOUNT_DEACTIVATED",
      });
    }

    loginThrottle.clearAttempts(normalizedEmail, "staff");

    // Update last login
    await User.findByIdAndUpdate(user._id, { lastLogin: new Date() });

    const token = signStaffToken(user);

    // Retrieve active store memberships
    const memberships = await StoreMembership.find({
      user: user._id,
      status: "active",
    }).populate("store", "name slug legalBusinessName branding status isTenantOne");

    logger.info("Staff member logged in successfully", {
      userId: user._id,
      membershipCount: memberships.length,
      requestId: req.id,
    });

    res.json({
      success: true,
      token,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
      },
      stores: memberships.map((m) => ({
        store: m.store,
        role: m.role,
        permissions: m.permissions,
        membershipId: m._id,
      })),
    });
  } catch (err) {
    next(err);
  }
};

// @GET /api/staff/auth/stores
exports.getStores = async (req, res, next) => {
  try {
    let token;
    if (req.headers.authorization && req.headers.authorization.startsWith("Bearer ")) {
      token = req.headers.authorization.split(" ")[1];
    }
    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Not authorized. No token.",
        code: "NO_TOKEN",
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      return res.status(401).json({
        success: false,
        message: "Token invalid or expired.",
        code: "TOKEN_INVALID",
      });
    }

    if (decoded.type !== "staff") {
      return res.status(401).json({
        success: false,
        message: "Invalid token type for staff endpoint.",
        code: "INVALID_TOKEN_TYPE",
      });
    }

    const user = await User.findById(decoded.id).select("-password");
    if (!user || !user.isActive) {
      return res.status(401).json({
        success: false,
        message: "User not found or deactivated.",
        code: "ACCOUNT_DEACTIVATED",
      });
    }

    const currentVersion = user.tokenVersion || 0;
    if (decoded.tokenVersion !== undefined && decoded.tokenVersion !== currentVersion) {
      return res.status(401).json({
        success: false,
        message: "Session revoked. Please log in again.",
        code: "SESSION_REVOKED",
      });
    }

    const memberships = await StoreMembership.find({
      user: user._id,
      status: "active",
    }).populate("store", "name slug legalBusinessName branding status isTenantOne");

    res.json({
      success: true,
      stores: memberships.map((m) => ({
        store: m.store,
        role: m.role,
        permissions: m.permissions,
        membershipId: m._id,
      })),
    });
  } catch (err) {
    next(err);
  }
};

// @POST /api/staff/auth/logout
exports.logout = async (req, res, next) => {
  try {
    let token;
    if (req.headers.authorization && req.headers.authorization.startsWith("Bearer ")) {
      token = req.headers.authorization.split(" ")[1];
    }
    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Not authorized. No token.",
        code: "NO_TOKEN",
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.type !== "staff") {
      return res.status(401).json({
        success: false,
        message: "Invalid token type.",
        code: "INVALID_TOKEN_TYPE",
      });
    }

    await User.findByIdAndUpdate(decoded.id, {
      $inc: { tokenVersion: 1 },
    });

    res.json({
      success: true,
      message: "Logged out successfully",
    });
  } catch (err) {
    return res.status(401).json({
      success: false,
      message: "Token invalid or expired.",
      code: "TOKEN_INVALID",
    });
  }
};
