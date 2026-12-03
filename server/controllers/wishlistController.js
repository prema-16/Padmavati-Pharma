const Wishlist = require("../models/Wishlist");
const Product = require("../models/Product");

function getWishlistActor(req) {
  const actor = req.customer || req.user;
  const userModel = req.customer ? "CustomerAccount" : "User";
  return { actor, userModel };
}

exports.getWishlist = async (req, res, next) => {
  try {
    const { actor } = getWishlistActor(req);
    const wishlist = await Wishlist.findOne({ store: req.storeId, user: actor._id }).populate({
      path: "products",
      populate: { path: "category", select: "name" },
    });

    const targetStore = req.storeId.toString();
    const scopedProducts = wishlist
      ? wishlist.products.filter(
          (p) => p && p.store && p.store.toString() === targetStore && p.isActive
        )
      : [];

    res.json({ success: true, products: scopedProducts });
  } catch (err) {
    next(err);
  }
};

exports.addToWishlist = async (req, res, next) => {
  try {
    const { actor, userModel } = getWishlistActor(req);
    const { productId } = req.params;

    const product = await Product.findOne({
      _id: productId,
      store: req.storeId,
      isActive: true,
    });
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    let wishlist = await Wishlist.findOne({ store: req.storeId, user: actor._id });
    if (!wishlist) {
      wishlist = await Wishlist.create({
        store: req.storeId,
        user: actor._id,
        userModel,
        products: [],
      });
    }

    if (wishlist.products.some((p) => p.toString() === productId)) {
      return res.status(400).json({ success: false, message: "Already in wishlist" });
    }

    wishlist.products.push(productId);
    await wishlist.save();
    res.json({ success: true, message: "Added to wishlist" });
  } catch (err) {
    next(err);
  }
};

exports.removeFromWishlist = async (req, res, next) => {
  try {
    const { actor } = getWishlistActor(req);
    const wishlist = await Wishlist.findOne({ store: req.storeId, user: actor._id });
    if (wishlist) {
      wishlist.products = wishlist.products.filter((p) => p.toString() !== req.params.productId);
      await wishlist.save();
    }
    res.json({ success: true, message: "Removed from wishlist" });
  } catch (err) {
    next(err);
  }
};
