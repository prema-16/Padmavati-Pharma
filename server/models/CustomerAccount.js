const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

function normalizeEmail(val) {
  if (typeof val !== "string") return val;
  return val.trim().toLowerCase().normalize("NFKC");
}

const addressSchema = new mongoose.Schema(
  {
    street: { type: String, required: [true, "Street address is required"], trim: true },
    city: { type: String, required: [true, "City is required"], trim: true },
    state: { type: String, required: [true, "State is required"], trim: true },
    zipCode: { type: String, required: [true, "ZIP code is required"], trim: true },
    country: { type: String, default: "India", trim: true },
    isDefault: { type: Boolean, default: false },
  },
  { _id: true }
);

const customerAccountSchema = new mongoose.Schema(
  {
    store: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Store",
      required: [true, "Store reference is required"],
      index: true,
    },
    name: {
      type: String,
      required: [true, "Customer name is required"],
      trim: true,
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      lowercase: true,
      trim: true,
      set: normalizeEmail,
      match: [/^\S+@\S+\.\S+$/, "Please provide a valid email address"],
    },
    password: {
      type: String,
      required: [true, "Password is required"],
      minlength: [6, "Password must be at least 6 characters"],
      select: false,
    },
    phone: { type: String, trim: true },
    companyName: { type: String, trim: true },
    licenseNumber: { type: String, trim: true }, // Drug license number for wholesale B2B
    addresses: [addressSchema],
    isActive: { type: Boolean, default: true },
    isEmailVerified: { type: Boolean, default: false },
    resetPasswordToken: { type: String, select: false },
    resetPasswordExpire: { type: Date, select: false },
    tokenVersion: { type: Number, default: 0 },
    lastLogin: { type: Date },
    // @deprecated Stage 2.7 Clean Platform: JIT legacy bridging disabled; field & partial index preserved for schema safety.
    legacyUserId: {
      type: String,
      trim: true,
      set: (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    },
  },
  { timestamps: true }
);

// Compound Unique Index: Allows same email across different stores, strictly unique within one store
customerAccountSchema.index({ store: 1, email: 1 }, { unique: true });
customerAccountSchema.index({ store: 1, isActive: 1 });
customerAccountSchema.index({ store: 1, createdAt: -1 });
customerAccountSchema.index(
  { store: 1, legacyUserId: 1 },
  {
    unique: true,
    partialFilterExpression: { legacyUserId: { $type: "string" } },
    name: "store_1_legacyUserId_1_partial",
  }
);

// Hash password before save
const BCRYPT_HASH_RE = /^\$2[aby]\$\d{2}\$.{53}$/;

customerAccountSchema.pre("save", async function () {
  // Normalize email (NFKC + trim + lowercase)
  if (this.email) {
    this.email = this.email.trim().toLowerCase().normalize("NFKC");
  }
  if (!this.isModified("password")) return;
  if (
    this.$locals &&
    this.$locals.preservePrehashedPassword === true &&
    BCRYPT_HASH_RE.test(this.password)
  ) {
    return;
  }
  this.password = await bcrypt.hash(this.password, 12);
});

// Match password
customerAccountSchema.methods.matchPassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

// Generate customer JWT (pinned to storeId and type: "customer")
customerAccountSchema.methods.getSignedCustomerJwtToken = function () {
  return jwt.sign(
    {
      id: this._id,
      storeId: this.store,
      type: "customer",
      tokenVersion: this.tokenVersion,
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRE || "7d" }
  );
};

customerAccountSchema.statics.normalizeEmail = normalizeEmail;

module.exports = mongoose.model("CustomerAccount", customerAccountSchema);
