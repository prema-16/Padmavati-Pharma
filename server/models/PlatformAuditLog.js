const mongoose = require("mongoose");
const scrubSecrets = require("../utils/scrubSecrets");

const AUDIT_ACTIONS = [
  "STORE_ONBOARDED",
  "STORE_ACTIVATED",
  "STORE_SUSPENDED",
  "STORE_REACTIVATED",
  "STORE_ARCHIVED",
  "STORE_STATUS_CHANGED",
  "STORE_DOMAIN_UPDATED",
  "OWNER_ACTIVATION_SENT",
  "OWNER_ACTIVATED",
];

const platformAuditLogSchema = new mongoose.Schema(
  {
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    actorRole: {
      type: String,
      default: "superadmin",
    },
    action: {
      type: String,
      enum: AUDIT_ACTIONS,
      required: true,
    },
    targetStore: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Store",
    },
    targetUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    requestId: {
      type: String,
      trim: true,
    },
    details: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
      set: (val) => scrubSecrets(val),
    },
  },
  { timestamps: true }
);

platformAuditLogSchema.index({ targetStore: 1, createdAt: -1 });
platformAuditLogSchema.index({ createdAt: -1 });

platformAuditLogSchema.statics.AUDIT_ACTIONS = AUDIT_ACTIONS;

module.exports = mongoose.model("PlatformAuditLog", platformAuditLogSchema);
