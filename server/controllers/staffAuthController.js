const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const StoreMembership = require("../models/StoreMembership");
const PlatformAuditLog = require("../models/PlatformAuditLog");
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
    if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
      return res.status(400).json({
        success: false,
        message: "Please provide email and password",
        code: "MISSING_CREDENTIALS",
      });
    }

    const normalizedEmail = email.trim().toLowerCase().normalize("NFKC");
    const user = await User.findOne({ email: normalizedEmail }).select("+password +resetPasswordToken");

    if (user && user.role !== "customer" && !user.isEmailVerified && user.resetPasswordToken) {
      return res.status(403).json({
        success: false,
        message: "Please activate your owner account using the activation link sent to your email before signing in.",
        code: "OWNER_ACTIVATION_REQUIRED",
      });
    }

    if (!user || user.role === "customer" || !(await user.matchPassword(password))) {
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
    }).populate("store", "name slug legalBusinessName branding status");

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
    if (decoded.tokenVersion === undefined ? currentVersion > 0 : decoded.tokenVersion !== currentVersion) {
      return res.status(401).json({
        success: false,
        message: "Session revoked. Please log in again.",
        code: "SESSION_REVOKED",
      });
    }

    const memberships = await StoreMembership.find({
      user: user._id,
      status: "active",
    }).populate("store", "name slug legalBusinessName branding status");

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

    const user = await User.findById(decoded.id);
    if (!user || !user.isActive) {
      return res.status(401).json({
        success: false,
        message: "Token invalid or expired.",
        code: "TOKEN_INVALID",
      });
    }

    const currentVersion = user.tokenVersion || 0;
    if (decoded.tokenVersion === undefined ? currentVersion > 0 : decoded.tokenVersion !== currentVersion) {
      return res.status(401).json({
        success: false,
        message: "Session revoked. Please log in again.",
        code: "SESSION_REVOKED",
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

function hashActivationToken(rawToken) {
  if (!rawToken || typeof rawToken !== "string") return "";
  return crypto.createHash("sha256").update(rawToken.trim()).digest("hex");
}

// @GET /api/staff/auth/activate/:token
exports.verifyActivationToken = async (req, res, next) => {
  try {
    const rawToken = req.params.token;
    const hashedToken = hashActivationToken(rawToken);
    if (!hashedToken) {
      return res.status(400).json({
        success: false,
        message: "Activation token is required",
        code: "INVALID_OR_EXPIRED_ACTIVATION_TOKEN",
      });
    }

    const user = await User.findOne({
      resetPasswordToken: hashedToken,
      resetPasswordExpire: { $gt: new Date() },
      role: { $in: ["owner", "staff"] },
      isSuperAdmin: { $ne: true },
    });

    if (!user || !user.isActive) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired activation link.",
        code: "INVALID_OR_EXPIRED_ACTIVATION_TOKEN",
      });
    }

    const memberships = await StoreMembership.find({
      user: user._id,
      status: "active",
    }).populate("store", "name slug status");

    return res.json({
      success: true,
      valid: true,
      owner: {
        name: user.name,
        email: user.email,
      },
      stores: memberships.map((m) => ({
        name: m.store?.name,
        slug: m.store?.slug,
        status: m.store?.status,
        role: m.role,
      })),
    });
  } catch (err) {
    return next(err);
  }
};

// Shared handler for POST /api/staff/auth/activate & PUT /api/staff/auth/activate/:token
exports.activateAccount = async (req, res, next) => {
  try {
    const rawToken = req.params.token || req.body?.token;
    const password = req.body?.password;

    if (!rawToken || typeof rawToken !== "string" || !rawToken.trim()) {
      return res.status(400).json({
        success: false,
        message: "Activation token is required.",
        code: "INVALID_OR_EXPIRED_ACTIVATION_TOKEN",
      });
    }

    const hashedToken = hashActivationToken(rawToken);
    const hashedPassword = await bcrypt.hash(password, 12);

    // Atomically consume the single-use token so concurrent replays cannot double-activate
    const activatedUser = await User.findOneAndUpdate(
      {
        resetPasswordToken: hashedToken,
        resetPasswordExpire: { $gt: new Date() },
        role: { $in: ["owner", "staff"] },
        isSuperAdmin: { $ne: true },
        isActive: true,
      },
      {
        $set: {
          password: hashedPassword,
          isEmailVerified: true,
          isActive: true,
          passwordChangedAt: new Date(),
        },
        $unset: {
          resetPasswordToken: 1,
          resetPasswordExpire: 1,
        },
        $inc: { tokenVersion: 1 },
      },
      { returnDocument: "after" }
    );

    if (!activatedUser) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired activation link.",
        code: "INVALID_OR_EXPIRED_ACTIVATION_TOKEN",
      });
    }

    loginThrottle.clearAttempts(activatedUser.email, "staff");

    const memberships = await StoreMembership.find({
      user: activatedUser._id,
      status: "active",
    }).populate("store", "name slug status");

    const primaryStoreId = memberships[0]?.store?._id || undefined;
    await PlatformAuditLog.create({
      actor: activatedUser._id,
      actorRole: activatedUser.role,
      action: "OWNER_ACTIVATED",
      targetStore: primaryStoreId,
      targetUser: activatedUser._id,
      requestId: req.id,
      details: {
        email: activatedUser.email,
        storeCount: memberships.length,
      },
    });

    logger.info("Pharmacy owner account activated via single-use token", {
      userId: activatedUser._id,
      requestId: req.id,
    });

    return res.json({
      success: true,
      message: "Owner account activated successfully. You can now sign in.",
      user: {
        _id: activatedUser._id,
        name: activatedUser.name,
        email: activatedUser.email,
        role: activatedUser.role,
        isEmailVerified: true,
      },
      stores: memberships.map((m) => ({
        name: m.store?.name,
        slug: m.store?.slug,
        status: m.store?.status,
        role: m.role,
      })),
    });
  } catch (err) {
    return next(err);
  }
};
