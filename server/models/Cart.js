const mongoose = require("mongoose");
const {
  USER_MODEL_ENUM,
  resolveUserRefPath,
  registerUserModelFallbackVirtual,
} = require("../utils/userModelRef");

const archivedCartItemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: "Product" },
    quantity: { type: Number, default: 1 },
    archivedAt: { type: Date, default: Date.now },
    reason: {
      type: String,
      enum: ["PRODUCT_DELETED_PRE_MIGRATION", "PRODUCT_DISCONTINUED", "OUT_OF_STOCK"],
      required: true,
    },
  },
  { _id: false }
);

const cartSchema = new mongoose.Schema(
  {
    store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", index: true },
    user: { type: mongoose.Schema.Types.ObjectId, required: true, refPath: resolveUserRefPath },
    userModel: { type: String, enum: USER_MODEL_ENUM },
    items: [
      {
        product: { type: mongoose.Schema.Types.ObjectId, ref: "Product" },
        quantity: { type: Number, default: 1, min: 1 },
      },
    ],
    archivedItems: [archivedCartItemSchema],
  },
  { timestamps: true }
);

cartSchema.index({ store: 1, user: 1 }, { unique: true });

registerUserModelFallbackVirtual(cartSchema);

module.exports = mongoose.model("Cart", cartSchema);
