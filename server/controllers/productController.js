const Product = require("../models/Product");
const Category = require("../models/Category");
const InventoryLog = require("../models/InventoryLog");
const logger = require("../utils/logger");

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const ALLOWED_PRODUCT_SORTS = new Set([
  "-createdAt",
  "createdAt",
  "distributorPrice",
  "-distributorPrice",
  "name",
  "-name",
]);

function normalizeUploadedImage(file) {
  if (!file) return "";
  const rawPath = typeof file.path === "string" ? file.path : "";
  if (/^https?:\/\//i.test(rawPath)) return rawPath;
  if (file.filename) return `/uploads/${file.filename}`;
  return "";
}

// @GET /api/products
exports.getProducts = async (req, res, next) => {
  try {
    const {
      search,
      category,
      sort = "-createdAt",
      page = 1,
      limit = 12,
      includeInactive,
      isActive,
      inStock,
    } = req.query;

    const isAdmin = Boolean(req.user && req.membership);
    const query = { store: req.storeId };

    if ((includeInactive === "true" || isActive === "all") && isAdmin) {
      // Verified staff members of this pharmacy can inspect inactive SKUs
    } else {
      query.isActive = true;
    }

    if (search && String(search).trim()) {
      const rx = new RegExp(escapeRegex(String(search).trim()), "i");
      query.$or = [{ name: rx }, { manufacturer: rx }];
    }
    if (category) {
      query.category = category;
    }
    if (inStock === "true") {
      query.stock = { $gt: 0 };
    }

    const safeSort = ALLOWED_PRODUCT_SORTS.has(sort) ? sort : "-createdAt";
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10) || 12));
    const skip = (pageNum - 1) * limitNum;

    const [total, products] = await Promise.all([
      Product.countDocuments(query),
      Product.find(query)
        .populate("category", "name")
        .sort(safeSort)
        .skip(skip)
        .limit(limitNum),
    ]);

    res.json({
      success: true,
      count: products.length,
      total,
      totalPages: Math.ceil(total / limitNum),
      currentPage: pageNum,
      products,
    });
  } catch (err) {
    next(err);
  }
};

// @GET /api/products/featured
exports.getFeaturedProducts = async (req, res, next) => {
  try {
    const products = await Product.find({ store: req.storeId, isActive: true })
      .populate("category", "name")
      .sort("-createdAt")
      .limit(8);
    res.json({ success: true, products });
  } catch (err) {
    next(err);
  }
};

// @GET /api/products/:id
exports.getProduct = async (req, res, next) => {
  try {
    const product = await Product.findOne({
      _id: req.params.id,
      store: req.storeId,
    }).populate("category", "name");

    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    const isAdmin = Boolean(req.user && req.membership);
    if (!product.isActive && !isAdmin) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    res.json({ success: true, product });
  } catch (err) {
    next(err);
  }
};

// @POST /api/products  [staff with catalog:write]
exports.createProduct = async (req, res, next) => {
  try {
    const data = { ...req.body };
    delete data.store;

    const categoryDoc = await Category.findOne({
      _id: data.category,
      store: req.storeId,
      deletedAt: null,
    });
    if (!categoryDoc) {
      return res.status(404).json({
        success: false,
        message: "Category not found in this pharmacy store",
      });
    }

    if (req.file) {
      data.image = normalizeUploadedImage(req.file);
    }

    const product = await Product.create({ ...data, store: req.storeId });
    await Category.findOneAndUpdate(
      { _id: product.category, store: req.storeId },
      { $inc: { productCount: 1 } }
    );

    if (product.stock > 0) {
      await InventoryLog.create({
        store: req.storeId,
        product: product._id,
        userId: req.user._id,
        source: "admin_adjustment",
        delta: product.stock,
        stockBefore: 0,
        stockAfter: product.stock,
        notes: "Initial product stock",
      }).catch((logErr) => {
        logger.error("Failed to create initial inventory log", { error: logErr.message });
      });
    }

    res.status(201).json({ success: true, product });
  } catch (err) {
    next(err);
  }
};

// @PUT /api/products/:id  [staff with catalog:write]
exports.updateProduct = async (req, res, next) => {
  try {
    const data = { ...req.body };
    delete data.store;

    if (req.file) {
      data.image = normalizeUploadedImage(req.file);
    }

    const currentProduct = await Product.findOne({
      _id: req.params.id,
      store: req.storeId,
    });
    if (!currentProduct) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    if (data.category) {
      const cat = await Category.findOne({
        _id: data.category,
        store: req.storeId,
        deletedAt: null,
      });
      if (!cat) {
        return res.status(404).json({
          success: false,
          message: "Category not found in this pharmacy store",
        });
      }
    }

    const oldStock = currentProduct.stock;
    const product = await Product.findOneAndUpdate(
      { _id: req.params.id, store: req.storeId },
      data,
      { new: true, runValidators: true }
    );

    if (data.stock !== undefined && Number(data.stock) !== oldStock) {
      await InventoryLog.create({
        store: req.storeId,
        product: product._id,
        userId: req.user._id,
        source: "admin_adjustment",
        delta: product.stock - oldStock,
        stockBefore: oldStock,
        stockAfter: product.stock,
        notes: "Stock updated by admin",
      }).catch((logErr) => {
        logger.error("Failed to create inventory log for stock update", { error: logErr.message });
      });
    }

    res.json({ success: true, product });
  } catch (err) {
    next(err);
  }
};

// @DELETE /api/products/:id  [owner only] — Soft delete
exports.deleteProduct = async (req, res, next) => {
  try {
    const product = await Product.findOne({
      _id: req.params.id,
      store: req.storeId,
    });
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    if (!product.isActive) {
      return res.json({ success: true, message: "Product is already deleted" });
    }

    product.isActive = false;
    product.deletedAt = new Date();
    await product.save();

    await Category.findOneAndUpdate(
      { _id: product.category, store: req.storeId },
      { $inc: { productCount: -1 } }
    );

    await InventoryLog.create({
      store: req.storeId,
      product: product._id,
      userId: req.user._id,
      source: "product_deactivated",
      delta: 0,
      stockBefore: product.stock,
      stockAfter: product.stock,
      notes: "Product soft-deleted by owner",
    }).catch((logErr) => {
      logger.error("Failed to log product deactivation", { error: logErr.message });
    });

    res.json({ success: true, message: "Product deleted" });
  } catch (err) {
    next(err);
  }
};
