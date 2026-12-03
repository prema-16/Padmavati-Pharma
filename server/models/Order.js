const mongoose = require("mongoose");
const {
  USER_MODEL_ENUM,
  resolveUserRefPath,
  registerUserModelFallbackVirtual,
} = require("../utils/userModelRef");

const orderSchema = new mongoose.Schema(
  {
    store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", index: true },
    user: { type: mongoose.Schema.Types.ObjectId, required: true, refPath: resolveUserRefPath },
    userModel: { type: String, enum: USER_MODEL_ENUM },
    orderNumber: { type: String },
    items: [
      {
        product: { type: mongoose.Schema.Types.ObjectId, ref: "Product" },
        quantity: Number,
        price: Number,
        gst: Number,
        total: Number,
      },
    ],
    shippingAddress: {
      companyName: String, contactPerson: String, phone: String,
      street: String, city: String, state: String, zipCode: String, country: String,
    },
    paymentMethod: { type: String, enum: ["COD", "Bank Transfer", "Credit"], default: "COD" },
    paymentStatus: { type: String, enum: ["Pending", "Paid", "Failed"], default: "Pending" },
    subtotal: Number,
    gstAmount: Number,
    shippingCost: { type: Number, default: 0 },
    totalPrice: { type: Number, required: true },
    status: {
      type: String,
      enum: ["Pending", "Confirmed", "Packed", "Shipped", "Delivered", "Cancelled"],
      default: "Pending",
    },
    trackingNumber: String,
    notes: String,
    cancelReason: String,
    deliveredAt: Date,
    cancelledAt: { type: Date },
    idempotencyKey: { type: String },
    idempotencyPayloadHash: { type: String },
    statusHistory: [
      {
        status: String,
        updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        timestamp: { type: Date, default: Date.now },
        notes: String,
      },
    ],
  },
  { timestamps: true }
);

orderSchema.index(
  { store: 1, user: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: "string" } },
    name: "store_1_user_1_idempotencyKey_1_partial",
  }
);
orderSchema.index({ store: 1, orderNumber: 1 }, { unique: true });
orderSchema.index({ store: 1, user: 1, createdAt: -1 });
orderSchema.index({ store: 1, status: 1, createdAt: -1 });

registerUserModelFallbackVirtual(orderSchema);

module.exports = mongoose.model("Order", orderSchema);
