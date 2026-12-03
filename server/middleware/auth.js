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
 * Legacy JIT and Tenant #1 token fallbacks are disabled under Stage 2.7 clean-tenant policy.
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

  const result = await authenticateCustomerForStore(decoded, req);
  if (result.error) {
    return res.status(result.error.status).json({
      success: false,
      message: result.error.message,
      code: result.error.code,
    });
  }

  req.customer = result.customer;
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

function hasMembershipPermission(membership, requiredPermission) {
  if (!membership || membership.status !== "active") return false;
  if (membership.role === "owner") return true;

  const perms = membership.permissions || [];
  if (perms.includes(requiredPermission)) return true;

  const adminDefaults = [
    "catalog:read",
    "catalog:write",
    "orders:read",
    "orders:manage",
    "inventory:read",
    "inventory:adjust",
    "reports:view",
  ];
  if (membership.role === "admin" && adminDefaults.includes(requiredPermission)) return true;

  const managerDefaults = [
    "catalog:read",
    "catalog:write",
    "orders:read",
    "orders:manage",
    "inventory:read",
  ];
  if (membership.role === "manager" && managerDefaults.includes(requiredPermission)) return true;

  return false;
}

exports.hasMembershipPermission = hasMembershipPermission;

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

    if (hasMembershipPermission(req.membership, requiredPermission)) {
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
  if (decoded.tokenVersion === undefined ? currentVersion > 0 : decoded.tokenVersion !== currentVersion) {
    return res.status(401).json({
      success: false,
      message: "Session revoked. Please log in again.",
      code: "SESSION_REVOKED",
    });
  }

  req.user = user;
  return next();
};

/**
 * Shared verifier for standard customer JWT bound to req.storeId.
 * Returns { error } or { customer }.
 */
async function authenticateCustomerForStore(decoded, req) {
  if (decoded.type !== "customer") {
    return { error: { status: 401, code: "INVALID_TOKEN_TYPE", message: "Invalid token type for customer endpoint." } };
  }
  if (!decoded.storeId || decoded.storeId.toString() !== req.storeId.toString()) {
    return { error: { status: 401, code: "TENANT_TOKEN_MISMATCH", message: "Session is not valid for this pharmacy." } };
  }

  const customer = await CustomerAccount.findOne({
    _id: decoded.id,
    store: req.storeId,
  });

  if (!customer) {
    return { error: { status: 401, code: "ACCOUNT_NOT_FOUND", message: "Customer account not found." } };
  }
  if (!customer.isActive) {
    return { error: { status: 401, code: "ACCOUNT_DEACTIVATED", message: "Customer account deactivated." } };
  }

  const currentVersion = customer.tokenVersion || 0;
  if (decoded.tokenVersion === undefined ? currentVersion > 0 : decoded.tokenVersion !== currentVersion) {
    return { error: { status: 401, code: "SESSION_REVOKED", message: "Session revoked. Please log in again." } };
  }

  return { customer };
}

/**
 * Shared verifier for global staff JWT + StoreMembership in req.storeId.
 * Returns { error } or { user, membership }.
 */
async function authenticateStaffForStore(decoded, req) {
  if (decoded.type !== "staff") {
    return { error: { status: 401, code: "INVALID_TOKEN_TYPE", message: "Invalid token type for staff endpoint." } };
  }

  const user = await User.findById(decoded.id).select("-password");
  if (!user) {
    return { error: { status: 401, code: "USER_NOT_FOUND", message: "User not found." } };
  }
  if (!user.isActive) {
    return { error: { status: 401, code: "ACCOUNT_DEACTIVATED", message: "Account deactivated." } };
  }

  const currentVersion = user.tokenVersion || 0;
  if (decoded.tokenVersion === undefined ? currentVersion > 0 : decoded.tokenVersion !== currentVersion) {
    return { error: { status: 401, code: "SESSION_REVOKED", message: "Session revoked. Please log in again." } };
  }

  if (req.store.status !== "active") {
    return { error: { status: 403, code: "STORE_SUSPENDED", message: "This pharmacy account is currently suspended." } };
  }

  const membership = await StoreMembership.findOne({
    store: req.storeId,
    user: user._id,
  });

  if (!membership) {
    return { error: { status: 403, code: "NO_STORE_MEMBERSHIP", message: "You do not have a staff membership at this pharmacy." } };
  }
  if (membership.status !== "active") {
    return { error: { status: 403, code: "MEMBERSHIP_SUSPENDED", message: `Staff membership is ${membership.status}.` } };
  }

  return { user, membership };
}

/**
 * Allows either a tenant-bound customer OR a verified staff member of req.storeId.
 */
exports.protectCustomerOrStaff = async (req, res, next) => {
  if (!req.store || !req.storeId) {
    return res.status(400).json({
      success: false,
      message: "Missing pharmacy tenant context.",
      code: "MISSING_TENANT_CONTEXT",
    });
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ success: false, message: "Not authorized. No token.", code: "NO_TOKEN" });
  }

  const token = authHeader.split(" ")[1];
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ success: false, message: "Token invalid or expired.", code: "TOKEN_INVALID" });
  }

  if (decoded.type === "customer") {
    const result = await authenticateCustomerForStore(decoded, req);
    if (result.error) {
      return res.status(result.error.status).json({ success: false, message: result.error.message, code: result.error.code });
    }
    req.customer = result.customer;
    req.actorRole = "customer";
    return next();
  }

  if (decoded.type === "staff") {
    const result = await authenticateStaffForStore(decoded, req);
    if (result.error) {
      return res.status(result.error.status).json({ success: false, message: result.error.message, code: result.error.code });
    }
    req.user = result.user;
    req.membership = result.membership;
    req.actorRole = "staff";
    return next();
  }

  return res.status(401).json({
    success: false,
    message: "Invalid token type.",
    code: "INVALID_TOKEN_TYPE",
  });
};

/**
 * Optionally resolves verified staff membership for the current store on public catalog GETs.
 * Never grants admin access to customers, invalid tokens, or staff from other stores.
 */
exports.optionalStaffContext = async (req, res, next) => {
  req.user = null;
  req.membership = null;

  if (!req.store || !req.storeId) return next();

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return next();

  try {
    const token = authHeader.split(" ")[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.type !== "staff") return next();

    const result = await authenticateStaffForStore(decoded, req);
    if (!result.error) {
      req.user = result.user;
      req.membership = result.membership;
    }
  } catch {
    // Public fallback on unauthenticated or expired optional token
  }
  return next();
};

/**
 * Restricts an action to the active Store Owner role on req.membership.
 */
exports.requireOwner = (req, res, next) => {
  if (!req.membership || req.membership.role !== "owner") {
    return res.status(403).json({
      success: false,
      message: "Only pharmacy store owners are authorized to perform this action.",
      code: "OWNER_REQUIRED",
    });
  }
  return next();
};
