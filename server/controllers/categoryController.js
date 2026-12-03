const Category = require("../models/Category");
const Product = require("../models/Product");

exports.getCategories = async (req, res, next) => {
  try {
    const categories = await Category.find({
      store: req.storeId,
      isActive: true,
      deletedAt: null,
    }).sort("name");
    res.json({ success: true, categories });
  } catch (err) {
    next(err);
  }
};

exports.getAllCategories = async (req, res, next) => {
  try {
    const categories = await Category.find({
      store: req.storeId,
      deletedAt: null,
    }).sort("name");
    res.json({ success: true, categories });
  } catch (err) {
    next(err);
  }
};

exports.createCategory = async (req, res, next) => {
  try {
    const data = { ...req.body };
    delete data.store;
    const category = await Category.create({ ...data, store: req.storeId });
    res.status(201).json({ success: true, category });
  } catch (err) {
    next(err);
  }
};

exports.updateCategory = async (req, res, next) => {
  try {
    const data = { ...req.body };
    delete data.store;
    const category = await Category.findOneAndUpdate(
      { _id: req.params.id, store: req.storeId, deletedAt: null },
      data,
      { new: true, runValidators: true }
    );
    if (!category) return res.status(404).json({ success: false, message: "Category not found" });
    res.json({ success: true, category });
  } catch (err) {
    next(err);
  }
};

exports.deleteCategory = async (req, res, next) => {
  try {
    const category = await Category.findOne({
      _id: req.params.id,
      store: req.storeId,
      deletedAt: null,
    });
    if (!category) return res.status(404).json({ success: false, message: "Category not found" });

    // Guard: check if active products are associated with this category inside this pharmacy store
    const activeProductsCount = await Product.countDocuments({
      store: req.storeId,
      category: req.params.id,
      isActive: true,
    });

    if (activeProductsCount > 0) {
      return res.status(400).json({
        success: false,
        message: "Cannot delete category with active products",
      });
    }

    category.isActive = false;
    category.deletedAt = new Date();
    await category.save();

    res.json({ success: true, message: "Category deleted" });
  } catch (err) {
    next(err);
  }
};
