const mongoose = require("mongoose");

const storeSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Pharmacy name is required"],
      trim: true,
      maxlength: [100, "Pharmacy name cannot exceed 100 characters"],
    },
    slug: {
      type: String,
      required: [true, "Pharmacy slug is required"],
      unique: true,
      lowercase: true,
      trim: true,
      minlength: [3, "Slug must be at least 3 characters"],
      maxlength: [50, "Slug cannot exceed 50 characters"],
      match: [
        /^[a-z0-9]+(-[a-z0-9]+)*$/,
        "Slug may only contain lowercase letters, numbers, and non-consecutive hyphens",
      ],
    },
    legalBusinessName: { type: String, trim: true },
    drugLicenseNumber: {
      type: String,
      required: [true, "Drug license number is required"],
      trim: true,
    },
    gstin: {
      type: String,
      trim: true,
      uppercase: true,
      match: [
        /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$|^$/,
        "Please provide a valid Indian GSTIN or leave blank",
      ],
    },
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Pharmacy owner reference is required"],
    },
    contact: {
      email: {
        type: String,
        required: [true, "Contact email is required"],
        lowercase: true,
        trim: true,
        match: [/^\S+@\S+\.\S+$/, "Please provide a valid email address"],
      },
      phone: {
        type: String,
        required: [true, "Contact phone is required"],
        trim: true,
      },
    },
    address: {
      street: { type: String, required: [true, "Street address is required"] },
      city: { type: String, required: [true, "City is required"] },
      state: { type: String, required: [true, "State is required"] },
      zipCode: { type: String, required: [true, "ZIP / postal code is required"] },
      country: { type: String, default: "India" },
    },
    branding: {
      logo: { type: String },
      favicon: { type: String },
      primaryColor: { type: String, default: "#1d4ed8" },
      secondaryColor: { type: String, default: "#059669" },
      tagline: { type: String, maxlength: 150 },
    },
    customDomain: {
      domain: { type: String, lowercase: true, trim: true },
      isVerified: { type: Boolean, default: false },
      verifiedAt: { type: Date },
    },
    settings: {
      currency: { type: String, default: "INR" },
      minOrderAmount: { type: Number, default: 0, min: 0 },
      orderNumberPrefix: {
        type: String,
        default: "ORD",
        uppercase: true,
        maxlength: 6,
      },
    },
    subscription: {
      plan: {
        type: String,
        enum: ["trial", "starter", "professional", "enterprise"],
        default: "trial",
      },
      status: {
        type: String,
        enum: ["active", "past_due", "suspended", "cancelled"],
        default: "active",
      },
      validUntil: { type: Date },
      maxProducts: { type: Number, default: 500 },
      maxStaffMembers: { type: Number, default: 3 },
    },
    status: {
      type: String,
      enum: ["active", "suspended", "pending_verification", "archived"],
      default: "active",
    },
    // @deprecated Stage 2.7 Clean Platform: unused at runtime; field and index retained only for schema compatibility.
    isTenantOne: { type: Boolean, default: false },
    version: { type: Number, default: 1 },
    orderSequence: { type: Number, default: 0 },
    deletedAt: { type: Date },
  },
  { timestamps: true }
);

// Indexes
storeSchema.index({ "customDomain.domain": 1 }, { unique: true, sparse: true });
storeSchema.index({ status: 1 });
storeSchema.index({ isTenantOne: 1 });

module.exports = mongoose.model("Store", storeSchema);
