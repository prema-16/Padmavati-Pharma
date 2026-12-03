const mongoose = require("mongoose");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const Store = require("../models/Store");
const StoreMembership = require("../models/StoreMembership");
const CustomerAccount = require("../models/CustomerAccount");
const Product = require("../models/Product");
const Category = require("../models/Category");
const Order = require("../models/Order");
const PlatformAuditLog = require("../models/PlatformAuditLog");
const loginThrottle = require("../middleware/loginThrottle");
const {
  invalidateTenantCache,
  getSharedBackendHosts,
  extractHostname,
} = require("../utils/tenantResolution");
const {
  OnboardingError,
  mintActivationToken,
  dispatchOwnerActivationEmail,
  onboardPharmacy,
} = require("../services/onboardingService");
const logger = require("../utils/logger");

// Helper: sign superadmin token
function signSuperAdminToken(user) {
  return jwt.sign(
    {
      id: user._id,
      type: "superadmin",
      isSuperAdmin: true,
      tokenVersion: user.tokenVersion || 0,
    },
    process.env.JWT_SECRET,
    { expiresIn: "8h" }
  );
}

// @POST /api/platform/auth/login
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
    const user = await User.findOne({
      email: normalizedEmail,
      isSuperAdmin: true,
    }).select("+password");

    if (!user || !(await user.matchPassword(password))) {
      loginThrottle.recordFailedAttempt(normalizedEmail, "superadmin");
      logger.warn("Super Admin login failed - invalid credentials", {
        requestId: req.id,
      });
      return res.status(401).json({
        success: false,
        message: "Invalid credentials",
        code: "INVALID_CREDENTIALS",
      });
    }

    if (!user.isActive) {
      loginThrottle.recordFailedAttempt(normalizedEmail, "superadmin");
      logger.warn("Super Admin login failed - account deactivated", {
        userId: user._id,
        requestId: req.id,
      });
      return res.status(401).json({
        success: false,
        message: "Super Admin account deactivated.",
        code: "ACCOUNT_DEACTIVATED",
      });
    }

    loginThrottle.clearAttempts(normalizedEmail, "superadmin");
    await User.findByIdAndUpdate(user._id, { lastLogin: new Date() });

    logger.info("Super Admin logged in successfully", {
      userId: user._id,
      requestId: req.id,
    });

    const token = signSuperAdminToken(user);

    res.json({
      success: true,
      token,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        isSuperAdmin: true,
      },
    });
  } catch (err) {
    next(err);
  }
};

// @POST /api/platform/stores
exports.createStore = async (req, res, next) => {
  try {
    const rawIdempotencyKey = req.headers["idempotency-key"] ?? req.body?.idempotencyKey;
    const idempotencyKey =
      typeof rawIdempotencyKey === "string" ? rawIdempotencyKey.trim() : "";

    const result = await onboardPharmacy({
      rawInput: req.body,
      actorUser: req.user,
      idempotencyKey,
      requestId: req.id,
    });

    if (result.replayed) {
      res.setHeader("X-Idempotency-Replayed", "true");
    }

    return res.status(result.statusCode).json(result.body);
  } catch (err) {
    if (err instanceof OnboardingError) {
      return res.status(err.statusCode).json({
        success: false,
        message: err.message,
        code: err.code,
      });
    }
    return next(err);
  }
};

// @GET /api/platform/stores
exports.listStores = async (req, res, next) => {
  try {
    const { page = 1, limit = 20, status, search } = req.query;
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));
    const query = {};
    if (status) query.status = status;
    if (search && typeof search === "string" && search.trim()) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.$or = [
        { name: { $regex: escaped, $options: "i" } },
        { slug: { $regex: escaped, $options: "i" } },
      ];
    }

    const skip = (pageNum - 1) * limitNum;
    const total = await Store.countDocuments(query);
    const stores = await Store.find(query)
      .populate("owner", "name email phone isEmailVerified isActive")
      .sort("-createdAt")
      .skip(skip)
      .limit(limitNum);

    res.json({
      success: true,
      total,
      page: pageNum,
      totalPages: Math.max(1, Math.ceil(total / limitNum)),
      stores,
    });
  } catch (err) {
    next(err);
  }
};

// @GET /api/platform/stores/:id
exports.getStore = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid store ID format",
        code: "INVALID_ID",
      });
    }

    const store = await Store.findById(req.params.id).populate(
      "owner",
      "name email phone isEmailVerified isActive lastLogin"
    );
    if (!store) {
      return res.status(404).json({
        success: false,
        message: "Store not found",
        code: "RESOURCE_NOT_FOUND",
      });
    }

    const [
      memberships,
      productCount,
      categoryCount,
      customerCount,
      orderCount,
      auditLogs,
    ] = await Promise.all([
      StoreMembership.find({ store: store._id })
        .populate("user", "name email isEmailVerified isActive lastLogin")
        .sort("-createdAt"),
      Product.countDocuments({ store: store._id }),
      Category.countDocuments({ store: store._id }),
      CustomerAccount.countDocuments({ store: store._id }),
      Order.countDocuments({ store: store._id }),
      PlatformAuditLog.find({ targetStore: store._id })
        .populate("actor", "name email")
        .sort("-createdAt")
        .limit(20),
    ]);

    const ownerMembership =
      memberships.find(
        (m) => m.user && store.owner && m.user._id.toString() === store.owner._id.toString()
      ) || null;

    res.json({
      success: true,
      store,
      ownerMembership,
      memberships,
      stats: {
        products: productCount,
        categories: categoryCount,
        customers: customerCount,
        orders: orderCount,
        staff: memberships.length,
      },
      auditLogs,
    });
  } catch (err) {
    next(err);
  }
};

// @PUT /api/platform/stores/:id/status
exports.updateStoreStatus = async (req, res, next) => {
  try {
    const { status, reason } = req.body;
    const validStatuses = ["active", "suspended", "pending_verification", "archived"];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status: ${status}`,
        code: "INVALID_STATUS",
      });
    }

    const existing = await Store.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: "Store not found",
        code: "RESOURCE_NOT_FOUND",
      });
    }

    const previousStatus = existing.status;
    existing.status = status;
    if (status === "archived" && !existing.deletedAt) {
      existing.deletedAt = new Date();
    } else if (status === "active" && existing.deletedAt) {
      existing.deletedAt = undefined;
    }
    const store = await existing.save();

    invalidateTenantCache(store._id);
    invalidateTenantCache(store.slug);
    if (store.customDomain?.domain) {
      invalidateTenantCache(store.customDomain.domain);
    }

    let action = "STORE_STATUS_CHANGED";
    if (status === "suspended") action = "STORE_SUSPENDED";
    else if (status === "archived") action = "STORE_ARCHIVED";
    else if (status === "active") {
      action = previousStatus === "suspended" ? "STORE_REACTIVATED" : "STORE_ACTIVATED";
    }

    await PlatformAuditLog.create({
      actor: req.user._id,
      actorRole: "superadmin",
      action,
      targetStore: store._id,
      requestId: req.id,
      details: {
        slug: store.slug,
        previousStatus,
        newStatus: status,
        ...(reason ? { reason } : {}),
      },
    });

    logger.info("Store status updated by Super Admin", {
      storeId: store._id,
      previousStatus,
      newStatus: status,
      action,
      adminId: req.user._id,
      requestId: req.id,
    });

    res.json({
      success: true,
      store,
    });
  } catch (err) {
    next(err);
  }
};

// @PUT /api/platform/stores/:id/domain
exports.updateStoreDomain = async (req, res, next) => {
  try {
    const store = await Store.findById(req.params.id);
    if (!store) {
      return res.status(404).json({
        success: false,
        message: "Store not found",
        code: "RESOURCE_NOT_FOUND",
      });
    }

    const previousDomain = store.customDomain?.domain || "";
    const rawDomain = typeof req.body.domain === "string" ? req.body.domain.trim() : "";
    const cleanDomain = rawDomain ? extractHostname(rawDomain) : "";

    if (cleanDomain && getSharedBackendHosts().has(cleanDomain)) {
      return res.status(400).json({
        success: false,
        message: "Shared platform hosts cannot be assigned as a tenant custom domain",
        code: "INVALID_DOMAIN",
      });
    }

    if (cleanDomain) {
      const conflict = await Store.findOne({
        _id: { $ne: store._id },
        "customDomain.domain": cleanDomain,
      });
      if (conflict) {
        return res.status(409).json({
          success: false,
          message: `Domain '${cleanDomain}' is already assigned to another pharmacy`,
          code: "DOMAIN_IN_USE",
        });
      }

      const verified = Boolean(req.body.isVerified);
      store.customDomain = {
        domain: cleanDomain,
        isVerified: verified,
        verifiedAt: verified ? new Date() : undefined,
      };
    } else {
      store.customDomain = undefined;
    }

    await store.save();

    invalidateTenantCache(store._id);
    invalidateTenantCache(store.slug);
    if (previousDomain) invalidateTenantCache(previousDomain);
    if (cleanDomain) invalidateTenantCache(cleanDomain);

    await PlatformAuditLog.create({
      actor: req.user._id,
      actorRole: "superadmin",
      action: "STORE_DOMAIN_UPDATED",
      targetStore: store._id,
      requestId: req.id,
      details: {
        slug: store.slug,
        previousDomain: previousDomain || null,
        domain: cleanDomain || null,
        isVerified: Boolean(store.customDomain?.isVerified),
      },
    });

    res.json({
      success: true,
      store,
    });
  } catch (err) {
    next(err);
  }
};

// @POST /api/platform/stores/:id/resend-activation
exports.resendOwnerActivation = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid store ID format",
        code: "INVALID_ID",
      });
    }

    const store = await Store.findById(req.params.id);
    if (!store) {
      return res.status(404).json({
        success: false,
        message: "Store not found",
        code: "RESOURCE_NOT_FOUND",
      });
    }

    const owner = await User.findById(store.owner);
    if (!owner) {
      return res.status(404).json({
        success: false,
        message: "Pharmacy owner account not found",
        code: "OWNER_NOT_FOUND",
      });
    }

    if (owner.isEmailVerified) {
      return res.status(400).json({
        success: false,
        message: "Owner account is already activated",
        code: "ALREADY_ACTIVATED",
      });
    }

    const { rawToken, hashedToken, expiresAt } = mintActivationToken();
    owner.resetPasswordToken = hashedToken;
    owner.resetPasswordExpire = expiresAt;
    await owner.save();

    const emailSent = await dispatchOwnerActivationEmail({
      email: owner.email,
      ownerName: owner.name,
      storeName: store.name,
      storeSlug: store.slug,
      rawToken,
    });

    await PlatformAuditLog.create({
      actor: req.user._id,
      actorRole: "superadmin",
      action: "OWNER_ACTIVATION_SENT",
      targetStore: store._id,
      targetUser: owner._id,
      requestId: req.id,
      details: {
        slug: store.slug,
        ownerEmail: owner.email,
        activationEmailSent: emailSent,
      },
    });

    res.json({
      success: true,
      activationEmailSent: emailSent,
      activationExpiresAt: expiresAt.toISOString(),
      message: "Owner activation link re-issued.",
    });
  } catch (err) {
    next(err);
  }
};

// @GET /api/platform/audit-logs
exports.listAuditLogs = async (req, res, next) => {
  try {
    const { page = 1, limit = 30, storeId, action } = req.query;
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10) || 30));
    const query = {};
    if (storeId && mongoose.Types.ObjectId.isValid(storeId)) {
      query.targetStore = storeId;
    }
    if (action) query.action = action;

    const total = await PlatformAuditLog.countDocuments(query);
    const logs = await PlatformAuditLog.find(query)
      .populate("actor", "name email")
      .populate("targetStore", "name slug status")
      .sort("-createdAt")
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum);

    res.json({
      success: true,
      total,
      page: pageNum,
      totalPages: Math.max(1, Math.ceil(total / limitNum)),
      logs,
    });
  } catch (err) {
    next(err);
  }
};

// @GET /api/platform/metrics
exports.getMetrics = async (req, res, next) => {
  try {
    const [totalStores, activeStores, suspendedStores, pendingStores, totalUsers, totalCustomers] =
      await Promise.all([
        Store.countDocuments(),
        Store.countDocuments({ status: "active" }),
        Store.countDocuments({ status: "suspended" }),
        Store.countDocuments({ status: "pending_verification" }),
        User.countDocuments(),
        CustomerAccount.countDocuments(),
      ]);

    res.json({
      success: true,
      metrics: {
        totalStores,
        activeStores,
        suspendedStores,
        pendingStores,
        totalUsers,
        totalCustomers,
      },
    });
  } catch (err) {
    next(err);
  }
};
