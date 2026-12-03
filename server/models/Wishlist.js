const mongoose = require("mongoose");
const {
  USER_MODEL_ENUM,
  resolveUserRefPath,
  registerUserModelFallbackVirtual,
} = require("../utils/userModelRef");

const wishlistSchema = new mongoose.Schema(
  {
    store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", index: true },
    user: { type: mongoose.Schema.Types.ObjectId, required: true, refPath: resolveUserRefPath },
    userModel: { type: String, enum: USER_MODEL_ENUM },
    products: [{ type: mongoose.Schema.Types.ObjectId, ref: "Product" }],
  },
  { timestamps: true }
);

wishlistSchema.index({ store: 1, user: 1 }, { unique: true });

registerUserModelFallbackVirtual(wishlistSchema);

module.exports = mongoose.model("Wishlist", wishlistSchema);
