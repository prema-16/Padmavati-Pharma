const mongoose = require("mongoose");
const {
  USER_MODEL_ENUM,
  resolveUserRefPath,
  registerUserModelFallbackVirtual,
} = require("../utils/userModelRef");

const reviewSchema = new mongoose.Schema(
  {
    store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", index: true },
    user: { type: mongoose.Schema.Types.ObjectId, required: true, refPath: resolveUserRefPath },
    userModel: { type: String, enum: USER_MODEL_ENUM },
    product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, required: true, minlength: 10 },
    isApproved: { type: Boolean, default: false },
    helpfulCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

reviewSchema.index({ store: 1, user: 1, product: 1 }, { unique: true });
reviewSchema.index({ store: 1, product: 1, createdAt: -1 });

registerUserModelFallbackVirtual(reviewSchema);

module.exports = mongoose.model("Review", reviewSchema);
