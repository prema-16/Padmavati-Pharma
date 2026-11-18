const jwt = require("jsonwebtoken");
const User = require("../models/User");
const CustomerAccount = require("../models/CustomerAccount");
const StoreMembership = require("../models/StoreMembership");
const logger = require("../utils/logger");

// -----------------------------------------------------------------------------
// Legacy Single-Tenant Middleware (Retained for Backward Compatibility)
// -----------------------------------------------------------------------------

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

// -----------------------------------------------------------------------------
// Multi-Tenant Middleware (Phase 2 — Stage 2.3)
// -----------------------------------------------------------------------------

/**
 * Protect Customer Storefront Routes
 *
 * Verifies JWT signature, expiry, type: "customer", store binding,
 * active status in CustomerAccount, and tokenVersion revocation.
 * Handles the approved Padmavati Tenant #1 14-day transition window.
 */
exports.protectCustomer = async (req, res, next) => {
  if (!req.store || !req.storeId) {
    return res.status(400).json({
      success: false,
      message: "Missing pharmacy tenant context. Requests must provide X-Store-Slug, X-Store-Id, or a recognized storefront origin.",
      code: "MISSING_TENANT_CONTEXT",
    });
  }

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

  // Handle Dual-Acceptance Transition for Padmavati Tenant #1
  if (decoded.type !== "customer") {
    const isFallbackEnabled = process.env.FEATURE_LEGACY_AUTH_FALLBACK === "true";
    const isTenantOne = Boolean(req.store && req.store.isTenantOne);
    const isLegacyCustomerRole = decoded.role === "customer" && !decoded.type;

    if (isFallbackEnabled && isTenantOne && isLegacyCustomerRole) {
      // 1. Mandatory condition: Never accept legacy tokens with role owner/staff/admin
      if (decoded.role !== "customer") {
        return res.status(401).json({
          success: false,
          message: "Legacy tokens for staff or admin roles are strictly prohibited.",
          code: "LEGACY_ROLE_FORBIDDEN",
        });
      }

      // 2. Mandatory condition: Fixed 14-day expiry check (fails closed on missing, malformed, or expired deadline)
      const rawDeadline = process.env.LEGACY_TRANSITION_DEADLINE;
      if (!rawDeadline || typeof rawDeadline !== "string" || !rawDeadline.trim()) {
        logger.warn("Legacy Padmavati token rejected: transition deadline not configured", {
          requestId: req.id,
          storeId: req.storeId,
        });
        return res.status(401).json({
          success: false,
          message: "Legacy session format expired. Transition deadline not configured.",
          code: "LEGACY_SESSION_EXPIRED",
        });
      }

      const deadline = new Date(rawDeadline.trim()).getTime();
      if (!Number.isFinite(deadline) || Number.isNaN(deadline)) {
        logger.warn("Legacy Padmavati token rejected: malformed transition deadline", {
          rawDeadline,
          requestId: req.id,
          storeId: req.storeId,
        });
        return res.status(401).json({
          success: false,
          message: "Legacy session format expired. Invalid transition deadline.",
          code: "LEGACY_SESSION_EXPIRED",
        });
      }

      if (Date.now() > deadline) {
        return res.status(401).json({
          success: false,
          message: "Legacy session format expired. Please log in again.",
          code: "LEGACY_SESSION_EXPIRED",
        });
      }

      // 3. Mandatory condition: Verify identity maps to active CustomerAccount
      const customer = await CustomerAccount.findOne({
        _id: decoded.id,
        store: req.storeId,
      });

      if (!customer) {
        return res.status(401).json({
          success: false,
          message: "Customer account not found.",
          code: "ACCOUNT_NOT_FOUND",
        });
      }

      if (!customer.isActive) {
        return res.status(401).json({
          success: false,
          message: "Customer account deactivated.",
          code: "ACCOUNT_DEACTIVATED",
        });
      }

      // 4. Validate tokenVersion against User record
      const legacyUser = await User.findById(decoded.id).select("tokenVersion isActive");
      if (legacyUser) {
        if (!legacyUser.isActive) {
          return res.status(401).json({
            success: false,
            message: "Account deactivated.",
            code: "ACCOUNT_DEACTIVATED",
          });
        }
        const currentVersion = legacyUser.tokenVersion || 0;
        if (decoded.tokenVersion !== undefined && decoded.tokenVersion !== currentVersion) {
          return res.status(401).json({
            success: false,
            message: "Session revoked. Please log in again.",
            code: "SESSION_REVOKED",
          });
        }
        if (decoded.tokenVersion === undefined && currentVersion > 0) {
          return res.status(401).json({
            success: false,
            message: "Session revoked. Please log in again.",
            code: "SESSION_REVOKED",
          });
        }
      }

      logger.warn("Legacy Padmavati customer token processed during transition window", {
        customerId: customer._id,
        storeId: req.storeId,
        requestId: req.id,
      });

      res.setHeader("X-Session-Migration-Required", "true");
      req.customer = customer;
      req.isLegacyToken = true;
      return next();
    }

    return res.status(401).json({
      success: false,
      message: "Invalid token type for customer endpoint.",
      code: "INVALID_TOKEN_TYPE",
    });
  }

  // Standard Multi-Tenant Customer Flow
  if (!decoded.storeId || decoded.storeId.toString() !== req.storeId.toString()) {
    return res.status(401).json({
      success: false,
      message: "Session is not valid for this pharmacy.",
      code: "TENANT_TOKEN_MISMATCH",
    });
  }

  const customer = await CustomerAccount.findOne({
    _id: decoded.id,
    store: req.storeId,
  });

  if (!customer) {
    return res.status(401).json({
      success: false,
      message: "Customer account not found.",
      code: "ACCOUNT_NOT_FOUND",
    });
  }

  if (!customer.isActive) {
    return res.status(401).json({
      success: false,
      message: "Customer account deactivated.",
      code: "ACCOUNT_DEACTIVATED",
    });
  }

  const currentVersion = customer.tokenVersion || 0;
  if (decoded.tokenVersion === undefined) {
    if (currentVersion > 0) {
      return res.status(401).json({
        success: false,
        message: "Session revoked. Please log in again.",
        code: "SESSION_REVOKED",
      });
    }
  } else if (decoded.tokenVersion !== currentVersion) {
    return res.status(401).json({
      success: false,
      message: "Session revoked. Please log in again.",
      code: "SESSION_REVOKED",
    });
  }

  req.customer = customer;
  return next();
};

/**
 * Protect Pharmacy Staff Routes
 *
 * Verifies global staff JWT, asserts active User, active Store,
 * active StoreMembership for req.storeId, and tokenVersion.
 */
exports.protectStaff = async (req, res, next) => {
  if (!req.store || !req.storeId) {
    return res.status(400).json({
      success: false,
      message: "Missing pharmacy tenant context. Staff operations require store context.",
      code: "MISSING_TENANT_CONTEXT",
    });
  }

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
  if (!user) {
    return res.status(401).json({
      success: false,
      message: "User not found.",
      code: "USER_NOT_FOUND",
    });
  }

  if (!user.isActive) {
    return res.status(401).json({
      success: false,
      message: "Account deactivated.",
      code: "ACCOUNT_DEACTIVATED",
    });
  }

  const currentVersion = user.tokenVersion || 0;
  if (decoded.tokenVersion === undefined) {
    if (currentVersion > 0) {
      return res.status(401).json({
        success: false,
        message: "Session revoked. Please log in again.",
        code: "SESSION_REVOKED",
      });
    }
  } else if (decoded.tokenVersion !== currentVersion) {
    return res.status(401).json({
      success: false,
      message: "Session revoked. Please log in again.",
      code: "SESSION_REVOKED",
    });
  }

  if (req.store.status !== "active") {
    return res.status(403).json({
      success: false,
      message: "This pharmacy account is currently suspended.",
      code: "STORE_SUSPENDED",
    });
  }

  const membership = await StoreMembership.findOne({
    store: req.storeId,
    user: user._id,
  });

  if (!membership) {
    return res.status(403).json({
      success: false,
      message: "You do not have a staff membership at this pharmacy.",
      code: "NO_STORE_MEMBERSHIP",
    });
  }

  if (membership.status !== "active") {
    return res.status(403).json({
      success: false,
      message: `Staff membership is ${membership.status}.`,
      code: "MEMBERSHIP_SUSPENDED",
    });
  }

  req.user = user;
  req.membership = membership;
  return next();
};

/**
 * Validate Granular Staff Permission
 *
 * Checks active StoreMembership for the specified permission.
 * Store owner has implicit access to all operations.
 */
exports.requirePermission = (requiredPermission) => {
  return (req, res, next) => {
    if (!req.membership) {
      return res.status(403).json({
        success: false,
        message: "Staff membership required.",
        code: "NO_STORE_MEMBERSHIP",
      });
    }

    // Store owner has implicit full permissions within their own store
    if (req.membership.role === "owner") {
      return next();
    }

    const perms = req.membership.permissions || [];
    if (perms.includes(requiredPermission)) {
      return next();
    }

    // Role-based defaults
    const adminDefaults = [
      "catalog:read",
      "catalog:write",
      "orders:read",
      "orders:manage",
      "inventory:read",
      "inventory:adjust",
      "reports:view",
    ];
    if (req.membership.role === "admin" && adminDefaults.includes(requiredPermission)) {
      return next();
    }

    const managerDefaults = [
      "catalog:read",
      "catalog:write",
      "orders:read",
      "orders:manage",
      "inventory:read",
    ];
    if (req.membership.role === "manager" && managerDefaults.includes(requiredPermission)) {
      return next();
    }

    return res.status(403).json({
      success: false,
      message: `Missing required permission: ${requiredPermission}`,
      code: "INSUFFICIENT_PERMISSIONS",
    });
  };
};

/**
 * Protect Super Admin Platform Routes
 *
 * Verifies JWT type: "superadmin", isSuperAdmin: true, User.isSuperAdmin,
 * and tokenVersion. Completely isolated from tenant context.
 */
exports.protectSuperAdmin = async (req, res, next) => {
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

  if (decoded.type !== "superadmin" || !decoded.isSuperAdmin) {
    return res.status(403).json({
      success: false,
      message: "Super Admin privileges required.",
      code: "SUPERADMIN_REQUIRED",
    });
  }

  const user = await User.findById(decoded.id).select("-password");
  if (!user || !user.isSuperAdmin || !user.isActive) {
    return res.status(403).json({
      success: false,
      message: "Super Admin authorization revoked.",
      code: "FORBIDDEN",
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

  req.user = user;
  return next();
};
