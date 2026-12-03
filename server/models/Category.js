const mongoose = require("mongoose");

const categorySchema = new mongoose.Schema(
  {
    store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", index: true },
    name: { type: String, required: true, trim: true },
    description: String,
    image: String,
    isActive: { type: Boolean, default: true },
    productCount: { type: Number, default: 0 },
    deletedAt: { type: Date },
  },
  { timestamps: true }
);

categorySchema.index(
  { store: 1, name: 1 },
  {
    unique: true,
    partialFilterExpression: { deletedAt: null },
    name: "store_1_name_1_partial",
  }
);

module.exports = mongoose.model("Category", categorySchema);
