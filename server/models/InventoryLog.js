const mongoose = require("mongoose");

const inventoryLogSchema = new mongoose.Schema({
  store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", index: true },
  product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order" },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  source: {
    type: String,
    enum: ["order_placed", "order_cancelled", "admin_adjustment", "product_deactivated", "stock_in"],
    required: true,
  },
  delta: { type: Number, required: true },
  stockBefore: { type: Number, required: true },
  stockAfter: { type: Number, required: true },
  notes: { type: String },
  createdAt: { type: Date, default: Date.now },
});

inventoryLogSchema.index({ product: 1, createdAt: -1 });
inventoryLogSchema.index({ orderId: 1 });
inventoryLogSchema.index({ store: 1, product: 1, createdAt: -1 });
inventoryLogSchema.index({ store: 1, orderId: 1 });

module.exports = mongoose.model("InventoryLog", inventoryLogSchema);
