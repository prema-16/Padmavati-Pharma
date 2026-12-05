const mongoose = require("mongoose");
const Product = require("../models/Product");
const Order = require("../models/Order");
const CustomerAccount = require("../models/CustomerAccount");
const StoreMembership = require("../models/StoreMembership");
const Store = require("../models/Store");
const InventoryLog = require("../models/InventoryLog");
const ContactInquiry = require("../models/ContactInquiry");
const { invalidateTenantCache } = require("../utils/tenantResolution");
const logger = require("../utils/logger");

// @GET /api/admin/dashboard
exports.getDashboard = async (req, res, next) => {
  try {
    const storeId =
      req.storeId instanceof mongoose.Types.ObjectId
        ? req.storeId
        : new mongoose.Types.ObjectId(req.storeId.toString());

    const [
      totalProducts,
      totalUsers,
      totalOrders,
      pendingOrders,
      cancelledOrders,
      deliveredOrders,
      orders,
      recentOrders,
      lowStock,
      expiringProducts,
      monthlySales,
      topProducts,
    ] = await Promise.all([
      Product.countDocuments({ store: storeId }),
      CustomerAccount.countDocuments({ store: storeId }),
      Order.countDocuments({ store: storeId }),
      Order.countDocuments({ store: storeId, status: "Pending" }),
      Order.countDocuments({ store: storeId, status: "Cancelled" }),
      Order.countDocuments({ store: storeId, status: "Delivered" }),
      Order.find({ store: storeId }, "totalPrice"),
      Order.find({ store: storeId })
        .populate("user", "name email companyName")
        .sort("-createdAt")
        .limit(8),
      Product.find({ store: storeId, stock: { $lt: 10 }, isActive: true })
        .select("name stock")
        .limit(10),
      Product.find({
        store: storeId,
        expiryDate: { $gte: new Date(), $lte: new Date(Date.now() + 30 * 86400000) },
        isActive: true,
      })
        .select("name expiryDate")
        .sort("expiryDate")
        .limit(10),
      Order.aggregate([
        {
          $match: {
            store: storeId,
            createdAt: { $gte: new Date(new Date().getFullYear(), 0, 1) },
          },
        },
        {
          $group: {
            _id: { $month: "$createdAt" },
            total: { $sum: "$totalPrice" },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Order.aggregate([
        { $match: { store: storeId } },
        { $unwind: "$items" },
        {
          $group: {
            _id: "$items.product",
            totalQuantity: { $sum: "$items.quantity" },
            totalRevenue: { $sum: "$items.total" },
          },
        },
        { $sort: { totalQuantity: -1 } },
        { $limit: 5 },
        {
          $lookup: {
            from: "products",
            localField: "_id",
            foreignField: "_id",
            as: "product",
          },
        },
        { $unwind: "$product" },
        {
          $project: {
            "product.name": 1,
            "product.image": 1,
            totalQuantity: 1,
            totalRevenue: 1,
          },
        },
      ]),
    ]);

    const revenue = orders.reduce((a, o) => a + (o.totalPrice || 0), 0);

    res.json({
      success: true,
      stats: {
        totalProducts,
        totalUsers,
        totalOrders,
        pendingOrders,
        cancelledOrders,
        deliveredOrders,
        revenue,
      },
      recentOrders,
      lowStock,
      expiringProducts,
      monthlySales,
      topProducts,
    });
  } catch (err) {
    next(err);
  }
};

// @GET /api/admin/users  — Tenant-scoped directory of CustomerAccounts and StoreMemberships
exports.getUsers = async (req, res, next) => {
  try {
    const { role, page = 1, limit = 20 } = req.query;
    const storeId = req.storeId;
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));

    const combined = [];

    if (!role || ["owner", "admin", "manager", "staff"].includes(role)) {
      const memQuery = { store: storeId };
      if (role) memQuery.role = role;
      const memberships = await StoreMembership.find(memQuery)
        .populate("user", "name email phone companyName isActive createdAt")
        .sort("-createdAt");

      memberships.forEach((m) => {
        if (!m.user) return;
        combined.push({
          _id: m._id,
          userId: m.user._id,
          accountType: "staff",
          name: m.user.name,
          email: m.user.email,
          phone: m.user.phone || "",
          companyName: m.user.companyName || "",
          role: m.role,
          isActive: m.status === "active" && m.user.isActive !== false,
          createdAt: m.createdAt,
        });
      });
    }

    if (!role || role === "customer") {
      const customers = await CustomerAccount.find({ store: storeId }).sort("-createdAt");
      customers.forEach((c) => {
        combined.push({
          _id: c._id,
          accountType: "customer",
          name: c.name,
          email: c.email,
          phone: c.phone || "",
          companyName: c.companyName || "",
          role: "customer",
          isActive: c.isActive,
          createdAt: c.createdAt,
        });
      });
    }

    combined.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const total = combined.length;
    const start = (pageNum - 1) * limitNum;
    const users = combined.slice(start, start + limitNum);

    res.json({
      success: true,
      users,
      total,
      totalPages: Math.ceil(total / limitNum),
    });
  } catch (err) {
    next(err);
  }
};

// @PUT /api/admin/users/:id/role  [owner only — updates StoreMembership within req.storeId]
exports.updateUserRole = async (req, res, next) => {
  try {
    const allowedRoles = ["owner", "admin", "manager", "staff"];
    if (!allowedRoles.includes(req.body.role)) {
      return res.status(422).json({
        success: false,
        message: "Invalid role specified",
      });
    }

    const membership = await StoreMembership.findOne({
      store: req.storeId,
      $or: [{ _id: req.params.id }, { user: req.params.id }],
    });

    if (!membership) {
      return res.status(404).json({ success: false, message: "Staff membership not found in this pharmacy" });
    }

    if (membership.role === "owner" && req.body.role !== "owner") {
      const activeOwners = await StoreMembership.countDocuments({
        store: req.storeId,
        role: "owner",
        status: "active",
      });
      if (activeOwners <= 1) {
        return res.status(400).json({
          success: false,
          message: "Cannot demote the last active store owner",
        });
      }
    }

    const previousRole = membership.role;
    membership.role = req.body.role;
    if (previousRole !== req.body.role && req.body.role !== "owner") {
      membership.permissions = [];
    }
    await membership.save();

    logger.info("Store owner updated staff membership role", {
      storeId: req.storeId,
      membershipId: membership._id,
      newRole: membership.role,
      adminId: req.user._id,
      requestId: req.id,
    });

    res.json({ success: true, user: membership });
  } catch (err) {
    next(err);
  }
};

// @PUT /api/admin/users/:id/toggle  [owner only — toggles CustomerAccount or StoreMembership within req.storeId]
exports.toggleUserStatus = async (req, res, next) => {
  try {
    const customer = await CustomerAccount.findOne({
      _id: req.params.id,
      store: req.storeId,
    });

    if (customer) {
      customer.isActive = !customer.isActive;
      if (!customer.isActive) {
        customer.tokenVersion = (customer.tokenVersion || 0) + 1;
      }
      await customer.save();

      logger.info("Store owner toggled customer account status", {
        storeId: req.storeId,
        customerId: customer._id,
        isActive: customer.isActive,
        adminId: req.user._id,
        requestId: req.id,
      });

      return res.json({ success: true, user: customer });
    }

    const membership = await StoreMembership.findOne({
      store: req.storeId,
      $or: [{ _id: req.params.id }, { user: req.params.id }],
    });

    if (!membership) {
      return res.status(404).json({ success: false, message: "Account not found in this pharmacy" });
    }

    if (membership.user.toString() === req.user._id.toString()) {
      return res.status(400).json({
        success: false,
        message: "You cannot deactivate your own active store membership",
      });
    }

    membership.status = membership.status === "active" ? "suspended" : "active";
    await membership.save();

    logger.info("Store owner toggled staff membership status", {
      storeId: req.storeId,
      membershipId: membership._id,
      status: membership.status,
      adminId: req.user._id,
      requestId: req.id,
    });

    return res.json({ success: true, user: membership });
  } catch (err) {
    next(err);
  }
};

// @GET /api/admin/reports/sales
exports.getSalesReport = async (req, res, next) => {
  try {
    const { startDate, endDate } = req.query;
    const query = { store: req.storeId };

    if (startDate || endDate) {
      const createdAt = {};
      if (startDate) {
        const start = new Date(startDate);
        if (Number.isNaN(start.getTime())) {
          return res.status(400).json({ success: false, message: "Invalid start date" });
        }
        createdAt.$gte = start;
      }
      if (endDate) {
        const end = new Date(endDate);
        if (Number.isNaN(end.getTime())) {
          return res.status(400).json({ success: false, message: "Invalid end date" });
        }
        // Treat date-only YYYY-MM-DD inputs from HTML date pickers as inclusive through end of day
        if (/^\d{4}-\d{2}-\d{2}$/.test(String(endDate).trim())) {
          end.setUTCHours(23, 59, 59, 999);
        }
        createdAt.$lte = end;
      }
      if (createdAt.$gte && createdAt.$lte && createdAt.$gte > createdAt.$lte) {
        return res.status(400).json({ success: false, message: "Start date cannot be after end date" });
      }
      query.createdAt = createdAt;
    }

    const orders = await Order.find(query)
      .populate("user", "name companyName")
      .sort("-createdAt");
    const totalRevenue = orders.reduce((a, o) => a + (o.totalPrice || 0), 0);
    res.json({ success: true, orders, totalRevenue, totalOrders: orders.length });
  } catch (err) {
    next(err);
  }
};

// @GET /api/admin/settings  — Retrieve resolved pharmacy store settings & branding
exports.getStoreSettings = async (req, res, next) => {
  try {
    const store = await Store.findById(req.storeId);
    if (!store) {
      return res.status(404).json({ success: false, message: "Store not found" });
    }

    res.json({
      success: true,
      store: {
        _id: store._id,
        name: store.name,
        slug: store.slug,
        status: store.status,
        legalBusinessName: store.legalBusinessName || "",
        drugLicenseNumber: store.drugLicenseNumber || "",
        gstin: store.gstin || "",
        contact: store.contact || {},
        address: store.address || {},
        branding: store.branding || {},
        settings: store.settings || {},
      },
    });
  } catch (err) {
    next(err);
  }
};

// @GET /api/admin/inquiries  [orders:read]
exports.getInquiries = async (req, res, next) => {
  try {
    const pageNum = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limitNum = Math.max(1, Math.min(50, parseInt(req.query.limit, 10) || 20));
    const query = { store: req.storeId };
    if (req.query.status && ["new", "reviewed", "resolved"].includes(req.query.status)) {
      query.status = req.query.status;
    }

    const [total, inquiries] = await Promise.all([
      ContactInquiry.countDocuments(query),
      ContactInquiry.find(query)
        .sort("-createdAt")
        .skip((pageNum - 1) * limitNum)
        .limit(limitNum),
    ]);

    res.json({
      success: true,
      inquiries,
      total,
      totalPages: Math.ceil(total / limitNum),
      currentPage: pageNum,
    });
  } catch (err) {
    next(err);
  }
};

// @PUT /api/admin/inquiries/:id/status  [orders:manage]
exports.updateInquiryStatus = async (req, res, next) => {
  try {
    const nextStatus = req.body?.status;
    if (!["new", "reviewed", "resolved"].includes(nextStatus)) {
      return res.status(400).json({ success: false, message: "Invalid inquiry status" });
    }
    const inquiry = await ContactInquiry.findOneAndUpdate(
      { _id: req.params.id, store: req.storeId },
      { status: nextStatus },
      { returnDocument: "after" }
    );
    if (!inquiry) {
      return res.status(404).json({ success: false, message: "Inquiry not found" });
    }
    res.json({ success: true, inquiry });
  } catch (err) {
    next(err);
  }
};

// @PUT /api/admin/settings  — Update pharmacy branding, contact & operational settings (settings:manage)
exports.updateStoreSettings = async (req, res, next) => {
  try {
    const store = await Store.findById(req.storeId);
    if (!store) {
      return res.status(404).json({ success: false, message: "Store not found" });
    }

    const { name, legalBusinessName, gstin, contact, address, branding, settings } = req.body;

    if (typeof name === "string" && name.trim()) {
      store.name = name.trim();
    }
    if (legalBusinessName !== undefined) {
      store.legalBusinessName = typeof legalBusinessName === "string" ? legalBusinessName.trim() : "";
    }
    if (gstin !== undefined) {
      store.gstin = typeof gstin === "string" ? gstin.trim().toUpperCase() : "";
    }
    if (contact && typeof contact === "object") {
      store.contact = {
        email: contact.email !== undefined ? String(contact.email).trim().toLowerCase() : store.contact?.email,
        phone: contact.phone !== undefined ? String(contact.phone).trim() : store.contact?.phone,
      };
    }
    if (address && typeof address === "object") {
      store.address = {
        street: address.street !== undefined ? String(address.street).trim() : store.address?.street,
        city: address.city !== undefined ? String(address.city).trim() : store.address?.city,
        state: address.state !== undefined ? String(address.state).trim() : store.address?.state,
        zipCode: address.zipCode !== undefined ? String(address.zipCode).trim() : store.address?.zipCode,
        country: address.country !== undefined ? String(address.country).trim() : store.address?.country || "India",
      };
    }
    if (branding && typeof branding === "object") {
      const currentBranding = store.branding ? (store.branding.toObject ? store.branding.toObject() : store.branding) : {};
      store.branding = {
        logo: branding.logo !== undefined ? String(branding.logo).trim() : currentBranding.logo,
        favicon: branding.favicon !== undefined ? String(branding.favicon).trim() : currentBranding.favicon,
        primaryColor: branding.primaryColor !== undefined ? String(branding.primaryColor).trim() : currentBranding.primaryColor,
        secondaryColor: branding.secondaryColor !== undefined ? String(branding.secondaryColor).trim() : currentBranding.secondaryColor,
        tagline: branding.tagline !== undefined ? String(branding.tagline).trim() : currentBranding.tagline,
      };
    }
    if (settings && typeof settings === "object") {
      const currentSettings = store.settings ? (store.settings.toObject ? store.settings.toObject() : store.settings) : {};
      store.settings = {
        currency: settings.currency !== undefined ? String(settings.currency).trim() : currentSettings.currency,
        minOrderAmount: settings.minOrderAmount !== undefined ? Number(settings.minOrderAmount) : currentSettings.minOrderAmount,
        orderNumberPrefix: settings.orderNumberPrefix !== undefined ? String(settings.orderNumberPrefix).trim().toUpperCase() : currentSettings.orderNumberPrefix,
      };
    }

    await store.save();

    invalidateTenantCache(store._id);
    invalidateTenantCache(store.slug);
    if (store.customDomain?.domain) {
      invalidateTenantCache(store.customDomain.domain);
    }

    logger.info("Store settings updated by pharmacy owner/staff", {
      storeId: store._id,
      slug: store.slug,
      actorId: req.user._id,
      requestId: req.id,
    });

    res.json({
      success: true,
      store: {
        _id: store._id,
        name: store.name,
        slug: store.slug,
        status: store.status,
        legalBusinessName: store.legalBusinessName || "",
        drugLicenseNumber: store.drugLicenseNumber || "",
        gstin: store.gstin || "",
        contact: store.contact || {},
        address: store.address || {},
        branding: store.branding || {},
        settings: store.settings || {},
      },
    });
  } catch (err) {
    next(err);
  }
};

// @GET /api/admin/inventory-logs  [inventory:read]
exports.getInventoryLogs = async (req, res, next) => {
  try {
    const pageNum = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limitNum = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 25));
    const query = { store: req.storeId };
    if (req.query.productId) {
      query.product = req.query.productId;
    }

    const [total, logs] = await Promise.all([
      InventoryLog.countDocuments(query),
      InventoryLog.find(query)
        .populate("product", "name batchNumber stock")
        .populate("userId", "name email")
        .sort("-createdAt")
        .skip((pageNum - 1) * limitNum)
        .limit(limitNum),
    ]);

    res.json({
      success: true,
      logs,
      total,
      totalPages: Math.ceil(total / limitNum),
      currentPage: pageNum,
    });
  } catch (err) {
    next(err);
  }
};

// @POST /api/admin/inventory/:productId/adjust  [inventory:adjust]
exports.adjustInventoryStock = async (req, res, next) => {
  try {
    const delta = Number(req.body?.delta);
    const notes = typeof req.body?.notes === "string" ? req.body.notes.trim().slice(0, 300) : "";

    if (!Number.isInteger(delta) || delta === 0) {
      return res.status(400).json({
        success: false,
        message: "Stock adjustment delta must be a non-zero integer",
      });
    }

    const filter = { _id: req.params.productId, store: req.storeId };
    if (delta < 0) {
      filter.stock = { $gte: Math.abs(delta) };
    }

    const updated = await Product.findOneAndUpdate(
      filter,
      { $inc: { stock: delta } },
      { returnDocument: "after" }
    ).populate("category", "name");

    if (!updated) {
      const exists = await Product.exists({ _id: req.params.productId, store: req.storeId });
      if (!exists) {
        return res.status(404).json({ success: false, message: "Product not found" });
      }
      return res.status(400).json({
        success: false,
        message: "Cannot reduce stock below zero",
      });
    }

    const log = await InventoryLog.create({
      store: req.storeId,
      product: updated._id,
      userId: req.user._id,
      source: delta > 0 ? "stock_in" : "admin_adjustment",
      delta,
      stockBefore: updated.stock - delta,
      stockAfter: updated.stock,
      notes: notes || (delta > 0 ? "Stock replenished by store staff" : "Stock adjusted by store staff"),
    });

    res.json({
      success: true,
      product: updated,
      log,
    });
  } catch (err) {
    next(err);
  }
};
