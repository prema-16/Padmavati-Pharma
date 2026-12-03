const mongoose = require("mongoose");

const collectionCheckpointSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ["pending", "in_progress", "completed", "failed"],
      default: "pending",
    },
    lastProcessedId: { type: mongoose.Schema.Types.ObjectId },
    processedCount: { type: Number, default: 0 },
    modifiedCount: { type: Number, default: 0 },
    archivedCount: { type: Number, default: 0 },
    batchesCompleted: { type: Number, default: 0 },
    totalBatches: { type: Number, default: 0 },
    expectedCount: { type: Number, default: 0 },
    updatedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const checksumRecordSchema = new mongoose.Schema(
  {
    collectionName: { type: String, required: true },
    documentId: { type: mongoose.Schema.Types.ObjectId, required: true },
    checksum: { type: String, required: true },
    updatedAtIso: { type: String },
    migratedUpdatedAtIso: { type: String },
    hadStoreBefore: { type: Boolean, default: false },
    hadUserModelBefore: { type: Boolean, default: false },
  },
  { _id: false }
);

const exceptionEntrySchema = new mongoose.Schema(
  {
    runId: { type: String, required: true },
    collectionName: { type: String, required: true },
    documentId: { type: mongoose.Schema.Types.Mixed },
    code: { type: String, required: true },
    severity: { type: String, enum: ["INFO", "WARN", "HIGH", "CRITICAL"], default: "HIGH" },
    reason: { type: String, required: true },
    details: { type: mongoose.Schema.Types.Mixed },
    resolved: { type: Boolean, default: false },
    recordedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const migrationStateSchema = new mongoose.Schema(
  {
    migrationId: { type: String, required: true, unique: true, trim: true },
    migrationVersion: { type: String, required: true, default: "2.5.0" },
    lastRunId: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: ["initialized", "in_progress", "completed", "completed_with_exceptions", "failed", "rolled_back"],
      default: "initialized",
    },
    tenantOneStoreId: { type: mongoose.Schema.Types.ObjectId, ref: "Store" },
    trafficResumed: { type: Boolean, default: false },
    legacyIndexesDropped: { type: Boolean, default: false },
    checkpoints: {
      type: Map,
      of: collectionCheckpointSchema,
      default: {},
    },
    collectionTotals: {
      type: Map,
      of: new mongoose.Schema(
        {
          baselineCount: { type: Number, default: 0 },
          postCount: { type: Number, default: 0 },
          collectionChecksum: { type: String },
          postCollectionChecksum: { type: String },
        },
        { _id: false }
      ),
      default: {},
    },
    documentBaselines: [checksumRecordSchema],
    exceptions: [exceptionEntrySchema],
    startedAt: { type: Date, default: Date.now },
    completedAt: { type: Date },
    rolledBackAt: { type: Date },
  },
  { timestamps: true }
);

module.exports = mongoose.model("MigrationState", migrationStateSchema);
