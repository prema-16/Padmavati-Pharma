const mongoose = require("mongoose");

const ALLOWED_PERMISSIONS = [
  "catalog:read",
  "catalog:write",
  "orders:read",
  "orders:manage",
  "inventory:read",
  "inventory:adjust",
  "staff:manage",
  "settings:manage",
  "reports:view",
];

const storeMembershipSchema = new mongoose.Schema(
  {
    store: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Store",
      required: [true, "Store reference is required"],
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "User reference is required"],
    },
    role: {
      type: String,
      enum: {
        values: ["owner", "admin", "manager", "staff"],
        message: "Invalid role: {VALUE}",
      },
      required: [true, "Role is required"],
      default: "staff",
    },
    permissions: [
      {
        type: String,
        enum: {
          values: ALLOWED_PERMISSIONS,
          message: "Invalid permission: {VALUE}",
        },
      },
    ],
    status: {
      type: String,
      enum: ["active", "invited", "suspended"],
      default: "active",
    },
    invitedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  { timestamps: true }
);

// Unique compound index: a user may hold only one membership per store
storeMembershipSchema.index({ store: 1, user: 1 }, { unique: true });
storeMembershipSchema.index({ user: 1 });
storeMembershipSchema.index({ store: 1, role: 1 });

storeMembershipSchema.statics.ALLOWED_PERMISSIONS = [...ALLOWED_PERMISSIONS];

module.exports = mongoose.model("StoreMembership", storeMembershipSchema);
