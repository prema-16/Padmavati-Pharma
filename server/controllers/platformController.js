const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const Store = require("../models/Store");
const StoreMembership = require("../models/StoreMembership");
const CustomerAccount = require("../models/CustomerAccount");
const loginThrottle = require("../middleware/loginThrottle");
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
    if (!email || !password) {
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
    const {
      name,
      slug,
      legalBusinessName,
      drugLicenseNumber,
      gstin,
      ownerEmail,
      contact,
      address,
      branding,
      settings,
    } = req.body;

    if (!name || !slug || !drugLicenseNumber || !ownerEmail) {
      return res.status(400).json({
        success: false,
        message: "Name, slug, drugLicenseNumber, and ownerEmail are required",
        code: "MISSING_FIELDS",
      });
    }

    const normalizedSlug = slug.trim().toLowerCase().normalize("NFKC");
    const existingStore = await Store.findOne({ slug: normalizedSlug });
    if (existingStore) {
      return res.status(400).json({
        success: false,
        message: `Pharmacy slug "${normalizedSlug}" is already in use`,
        code: "SLUG_EXISTS",
      });
    }

    // Locate or create owner user account
    const normalizedOwnerEmail = ownerEmail.trim().toLowerCase().normalize("NFKC");
    let ownerUser = await User.findOne({ email: normalizedOwnerEmail });
    if (!ownerUser) {
      // Cryptographically unguessable provisional credential (never a predictable shared default password)
      const provisionalPassword = crypto.randomBytes(32).toString("hex") + "!Aa1";
      // Secure single-use activation / password reset token (hashed in DB, short expiry)
      const rawSetupToken = crypto.randomBytes(32).toString("hex");
      const hashedSetupToken = crypto.createHash("sha256").update(rawSetupToken).digest("hex");

      ownerUser = await User.create({
        name: contact?.name || `${name} Owner`,
        email: normalizedOwnerEmail,
        password: provisionalPassword,
        role: "owner",
        isActive: true,
        resetPasswordToken: hashedSetupToken,
        resetPasswordExpire: new Date(Date.now() + 48 * 60 * 60 * 1000), // 48h expiry
      });

      logger.info("New pharmacy owner account provisioned with activation token", {
        ownerEmail: normalizedOwnerEmail,
        ownerId: ownerUser._id,
        storeSlug: normalizedSlug,
        requestId: req.id,
      });
    }

    const store = await Store.create({
      name,
      slug: normalizedSlug,
      legalBusinessName,
      drugLicenseNumber,
      gstin,
      owner: ownerUser._id,
      contact: contact || {
        email: normalizedOwnerEmail,
        phone: req.body.phone || "0000000000",
      },
      address: address || {
        street: "Main Street",
        city: "Mumbai",
        state: "Maharashtra",
        zipCode: "400001",
      },
      branding,
      settings,
      status: "active",
    });

    // Create owner membership
    await StoreMembership.create({
      store: store._id,
      user: ownerUser._id,
      role: "owner",
      status: "active",
    });

    logger.info("New pharmacy store created by Super Admin", {
      storeId: store._id,
      slug: store.slug,
      adminId: req.user._id,
      requestId: req.id,
    });

    res.status(201).json({
      success: true,
      store,
    });
  } catch (err) {
    next(err);
  }
};

// @GET /api/platform/stores
exports.listStores = async (req, res, next) => {
  try {
    const { page = 1, limit = 20, status, search } = req.query;
    const query = {};
    if (status) query.status = status;
    if (search) {
      query.$or = [
        { name: { $regex: search, $options: "i" } },
        { slug: { $regex: search, $options: "i" } },
      ];
    }

    const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    const total = await Store.countDocuments(query);
    const stores = await Store.find(query)
      .populate("owner", "name email phone")
      .sort("-createdAt")
      .skip(skip)
      .limit(parseInt(limit, 10));

    res.json({
      success: true,
      total,
      page: parseInt(page, 10),
      totalPages: Math.ceil(total / parseInt(limit, 10)),
      stores,
    });
  } catch (err) {
    next(err);
  }
};

// @GET /api/platform/stores/:id
exports.getStore = async (req, res, next) => {
  try {
    const store = await Store.findById(req.params.id).populate("owner", "name email phone");
    if (!store) {
      return res.status(404).json({
        success: false,
        message: "Store not found",
        code: "RESOURCE_NOT_FOUND",
      });
    }

    res.json({
      success: true,
      store,
    });
  } catch (err) {
    next(err);
  }
};

// @PUT /api/platform/stores/:id/status
exports.updateStoreStatus = async (req, res, next) => {
  try {
    const { status } = req.body;
    const validStatuses = ["active", "suspended", "pending_verification", "archived"];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status: ${status}`,
        code: "INVALID_STATUS",
      });
    }

    const store = await Store.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true, runValidators: true }
    );

    if (!store) {
      return res.status(404).json({
        success: false,
        message: "Store not found",
        code: "RESOURCE_NOT_FOUND",
      });
    }

    logger.info("Store status updated by Super Admin", {
      storeId: store._id,
      newStatus: status,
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

// @GET /api/platform/metrics
exports.getMetrics = async (req, res, next) => {
  try {
    const [totalStores, activeStores, suspendedStores, totalUsers, totalCustomers] =
      await Promise.all([
        Store.countDocuments(),
        Store.countDocuments({ status: "active" }),
        Store.countDocuments({ status: "suspended" }),
        User.countDocuments(),
        CustomerAccount.countDocuments(),
      ]);

    res.json({
      success: true,
      metrics: {
        totalStores,
        activeStores,
        suspendedStores,
        totalUsers,
        totalCustomers,
      },
    });
  } catch (err) {
    next(err);
  }
};
