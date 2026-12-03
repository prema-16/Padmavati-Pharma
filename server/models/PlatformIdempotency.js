const mongoose = require("mongoose");

const platformIdempotencySchema = new mongoose.Schema({
  key: { type: String, required: true, trim: true },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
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

platformIdempotencySchema.index(
  { key: 1, actorId: 1, operation: 1 },
  { unique: true }
);
platformIdempotencySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("PlatformIdempotency", platformIdempotencySchema);
