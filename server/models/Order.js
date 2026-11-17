const mongoose = require("mongoose");

const orderSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    orderNumber: { type: String, unique: true },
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

orderSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model("Order", orderSchema);
