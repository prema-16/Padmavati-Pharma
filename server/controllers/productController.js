const Product = require("../models/Product");
const Category = require("../models/Category");
const InventoryLog = require("../models/InventoryLog");
const logger = require("../utils/logger");

// @GET /api/products
exports.getProducts = async (req, res, next) => {
  try {
    const { search, category, sort = "-createdAt", page = 1, limit = 12, includeInactive } = req.query;

    const isAdmin = req.user && ["owner", "staff"].includes(req.user.role);
    const query = {};

    if (includeInactive === "true" && isAdmin) {
      // Admins can view soft-deleted / inactive products when requested
    } else {
      query.isActive = true;
    }

    if (search) query.name = { $regex: search, $options: "i" };
    if (category) query.category = category;

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const total = await Product.countDocuments(query);
    const products = await Product.find(query)
      .populate("category", "name")
      .sort(sort)
      .skip(skip)
      .limit(parseInt(limit));

    res.json({
      success: true,
      count: products.length,
      total,
      totalPages: Math.ceil(total / parseInt(limit)),
      currentPage: parseInt(page),
      products,
    });
  } catch (err) {
    next(err);
  }
};

// @GET /api/products/featured
exports.getFeaturedProducts = async (req, res, next) => {
  try {
    const products = await Product.find({ isActive: true })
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
    const product = await Product.findById(req.params.id).populate("category", "name");
    if (!product) return res.status(404).json({ success: false, message: "Product not found" });

    const isAdmin = req.user && ["owner", "staff"].includes(req.user.role);
    if (!product.isActive && !isAdmin) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    res.json({ success: true, product });
  } catch (err) {
    next(err);
  }
};

// @POST /api/products  [owner/staff]
exports.createProduct = async (req, res, next) => {
  try {
    const data = { ...req.body };
    if (req.file) {
      data.image = req.file.path || req.file.filename;
    }
    const product = await Product.create(data);
    await Category.findByIdAndUpdate(product.category, { $inc: { productCount: 1 } });

    if (product.stock > 0) {
      await InventoryLog.create({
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

// @PUT /api/products/:id  [owner/staff]
exports.updateProduct = async (req, res, next) => {
  try {
    const data = { ...req.body };
    if (req.file) {
      data.image = req.file.path || req.file.filename;
    }

    const currentProduct = await Product.findById(req.params.id);
    if (!currentProduct) return res.status(404).json({ success: false, message: "Product not found" });

    const oldStock = currentProduct.stock;
    const product = await Product.findByIdAndUpdate(req.params.id, data, { new: true, runValidators: true });

    if (data.stock !== undefined && data.stock !== oldStock) {
      await InventoryLog.create({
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
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ success: false, message: "Product not found" });

    if (!product.isActive) {
      return res.json({ success: true, message: "Product is already deleted" });
    }

    product.isActive = false;
    product.deletedAt = new Date();
    await product.save();

    await Category.findByIdAndUpdate(product.category, { $inc: { productCount: -1 } });

    await InventoryLog.create({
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
