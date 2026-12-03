const mongoose = require("mongoose");

const idempotencyKeySchema = new mongoose.Schema({
  store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", index: true },
  key: { type: String, required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  operation: { type: String, required: true },
  payloadHash: { type: String, required: true },
  status: {
    type: String,
    enum: ["processing", "completed", "failed"],
    default: "processing",
  },
  statusCode: { type: Number },
  responseBody: { type: mongoose.Schema.Types.Mixed },
  expiresAt: { type: Date, required: true },
  createdAt: { type: Date, default: Date.now },
});

idempotencyKeySchema.index({ store: 1, key: 1, userId: 1, operation: 1 }, { unique: true });
idempotencyKeySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("IdempotencyKey", idempotencyKeySchema);
