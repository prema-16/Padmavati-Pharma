const Review = require("../models/Review");
const Product = require("../models/Product");
const Order = require("../models/Order");

const updateProductRating = async (productId, storeId) => {
  const reviews = await Review.find({
    store: storeId,
    product: productId,
    isApproved: true,
  });
  const numReviews = reviews.length;
  const averageRating =
    numReviews > 0 ? reviews.reduce((a, r) => a + r.rating, 0) / numReviews : 0;
  await Product.findOneAndUpdate(
    { _id: productId, store: storeId },
    { averageRating: parseFloat(averageRating.toFixed(1)), numReviews }
  );
};

// @POST /api/reviews
exports.addReview = async (req, res, next) => {
  try {
    const actor = req.customer || req.user;
    const userModel = req.customer ? "CustomerAccount" : "User";
    const { productId, rating, comment } = req.body;

    const product = await Product.findOne({
      _id: productId,
      store: req.storeId,
      isActive: true,
    });
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    const order = await Order.findOne({
      store: req.storeId,
      user: actor._id,
      "items.product": productId,
      status: "Delivered",
    });
    if (!order) {
      return res.status(400).json({
        success: false,
        message: "You can only review products you have purchased and received",
      });
    }

    const existing = await Review.findOne({
      store: req.storeId,
      user: actor._id,
      product: productId,
    });
    if (existing) {
      return res.status(400).json({
        success: false,
        message: "You have already reviewed this product",
      });
    }

    const review = await Review.create({
      store: req.storeId,
      user: actor._id,
      userModel,
      product: productId,
      rating,
      comment,
    });

    res.status(201).json({
      success: true,
      review,
      message: "Review submitted. It will be visible after approval.",
    });
  } catch (err) {
    next(err);
  }
};

// @GET /api/reviews/:productId
exports.getProductReviews = async (req, res, next) => {
  try {
    const product = await Product.findOne({
      _id: req.params.productId,
      store: req.storeId,
    }).select("_id");
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    const reviews = await Review.find({
      store: req.storeId,
      product: req.params.productId,
      isApproved: true,
    })
      .populate("user", "name")
      .sort("-createdAt");

    res.json({ success: true, reviews });
  } catch (err) {
    next(err);
  }
};

// @DELETE /api/reviews/:id
exports.deleteReview = async (req, res, next) => {
  try {
    const actor = req.customer || req.user;
    const review = await Review.findOneAndDelete({
      _id: req.params.id,
      store: req.storeId,
      user: actor._id,
    });
    if (!review) return res.status(404).json({ success: false, message: "Review not found" });
    await updateProductRating(review.product, req.storeId);
    res.json({ success: true, message: "Review deleted" });
  } catch (err) {
    next(err);
  }
};

// @GET /api/admin/reviews
exports.getAllReviews = async (req, res, next) => {
  try {
    const { status = "pending" } = req.query;
    const query = { store: req.storeId };
    if (status === "pending") query.isApproved = false;
    else if (status === "approved") query.isApproved = true;

    const reviews = await Review.find(query)
      .populate("user", "name email")
      .populate("product", "name image")
      .sort("-createdAt");
    res.json({ success: true, reviews });
  } catch (err) {
    next(err);
  }
};

// @PUT /api/admin/reviews/:id/approve
exports.approveReview = async (req, res, next) => {
  try {
    const review = await Review.findOneAndUpdate(
      { _id: req.params.id, store: req.storeId },
      { isApproved: true },
      { new: true }
    );
    if (!review) return res.status(404).json({ success: false, message: "Review not found" });
    await updateProductRating(review.product, req.storeId);
    res.json({ success: true, review });
  } catch (err) {
    next(err);
  }
};

// @DELETE /api/admin/reviews/:id
exports.adminDeleteReview = async (req, res, next) => {
  try {
    const review = await Review.findOneAndDelete({
      _id: req.params.id,
      store: req.storeId,
    });
    if (!review) return res.status(404).json({ success: false, message: "Review not found" });
    await updateProductRating(review.product, req.storeId);
    res.json({ success: true, message: "Review deleted" });
  } catch (err) {
    next(err);
  }
};
