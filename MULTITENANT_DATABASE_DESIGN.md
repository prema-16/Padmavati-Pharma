# Multi-Tenant Database Design & Schema Specifications (Final Corrected)

**Document Version:** 3.0.0  
**Date:** November 17, 2026  
**Status:** Approved Schema Design Plan (No Code Changes Permitted)  
**Database:** MongoDB 7.0+ (Shared Cluster with Indexed Discriminators)

---

## 1. Entity-Relationship Model & Collection Partitioning

```
       ┌────────────────────────┐                    ┌────────────────────────┐
       │         Store          │◄───────────────────┤    StoreMembership     │
       │   (Pharmacy Tenant)    │                    │ (user, store, role,    │
       └───────────┬────────────┘                    │  permissions, status)  │
                   │                                 └───────────▲────────────┘
                   │                                             │
      ┌────────────┼───────────────────────────┐                 │
      │ 1:N        │ 1:N                       │ 1:N             │ 1:N
      ▼            ▼                           ▼                 │
┌───────────┐┌───────────┐               ┌───────────┐     ┌─────┴────────────┐
│  Product  ││ Category  │               │   Order   │     │       User       │
└─────┬─────┘└───────────┘               └─────┬─────┘     │(Staff/Superadmin)│
      │ 1:N                                    │ 1:N       └──────────────────┘
      ▼                                        ▼                 
┌───────────┐                            ┌───────────┐     ┌──────────────────┐
│  Review   │                            │InventoryLog     │   PlatformLock   │
└─────┬─────┘                            └───────────┘     │(Bootstrap Lock)  │
      │                                                    └──────────────────┘
      │ 1:N                                                      
      ▼                                                          
┌───────────────────────────────┐                    ┌────────────────────────┐
│        CustomerAccount        │◄───────────────────┤    Cart / Wishlist     │
│  (Isolated per Pharmacy)      │                    │{customer: 1, store: 1} │
│   { store: 1, email: 1 }      │                    └────────────────────────┘
└───────────────────────────────┘                    
```

---

## 2. Dedicated Customer Account Schema (`CustomerAccount.js`)

Per confirmed architectural decision (Option A), customer accounts are strictly isolated per pharmacy. The schema enforces email normalization and compound uniqueness:

```javascript
const customerAccountSchema = new mongoose.Schema(
  {
    store: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Store",
      required: true,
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
      // Pre-save normalization: trim, lowercase, unicode NFKC
    },
    password: {
      type: String,
      required: [true, "Password is required"],
      minlength: 6,
      select: false, // Prevents accidental leakage in queries
    },
    phone: { type: String, trim: true },
    companyName: { type: String, trim: true },
    licenseNumber: { type: String, trim: true }, // Drug license for wholesale B2B
    addresses: [
      {
        street: { type: String, required: true },
        city: { type: String, required: true },
        state: { type: String, required: true },
        zipCode: { type: String, required: true },
        country: { type: String, default: "India" },
        isDefault: { type: Boolean, default: false },
      },
    ],
    isActive: { type: Boolean, default: true },
    isEmailVerified: { type: Boolean, default: false },
    tokenVersion: { type: Number, default: 0 },
    lastLogin: { type: Date },
  },
  { timestamps: true }
);

// CRITICAL COMPOUND UNIQUE INDEX:
// Same email allowed across multiple stores, but strictly unique within a single store
customerAccountSchema.index({ store: 1, email: 1 }, { unique: true });
customerAccountSchema.index({ store: 1, isActive: 1 });
customerAccountSchema.index({ store: 1, createdAt: -1 });
```

---

## 3. Platform & Staff Identity Schema (`User.js`)

The `User` collection is reserved exclusively for **Platform Super Admins** and **Pharmacy Staff/Owners**. Customers are never stored in this collection.

```javascript
const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: { type: String, required: true, minlength: 6, select: false },
    phone: { type: String, trim: true },
    isSuperAdmin: { type: Boolean, default: false, index: true }, // Super Admin flag
    isActive: { type: Boolean, default: true },
    tokenVersion: { type: Number, default: 0 },
    passwordChangedAt: { type: Date },
    lastLogin: { type: Date },
    
    // Retained for backward compatibility during Phase 2 transition window
    role: { type: String, enum: ["owner", "staff"], default: "staff" },
  },
  { timestamps: true }
);

userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ isSuperAdmin: 1 });
```

---

## 4. Platform Concurrency Lock Schema (`PlatformLock.js`)

Used to prevent simultaneous bootstrap processes or race conditions in system operations:

```javascript
const platformLockSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true },
    lockedAt: { type: Date, default: Date.now },
    lockedBy: { type: String, required: true },
  },
  { timestamps: true }
);

platformLockSchema.index({ name: 1 }, { unique: true });
```

---

## 5. Mongoose Reference Definitions Across All Collections

To ensure complete reference integrity between customer records and business entities, the following `ref` updates are specified:

### 5.1 `Order.js`
- **Customer Reference:** `customer: { type: mongoose.Schema.Types.ObjectId, ref: "CustomerAccount", required: true }`.
  - Replaces legacy field `user: { ref: "User" }`.
- **Staff Audit Reference:** `statusHistory.updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" }`.
  - Retains reference to `User` because status transitions (Packed, Shipped, Delivered) are performed by pharmacy staff or admin.
- **Tenant Scope:** `store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", required: true }`.
- **Compound Indexes:**
  - `{ store: 1, createdAt: -1 }`
  - `{ store: 1, customer: 1, createdAt: -1 }`
  - `{ store: 1, status: 1 }`
  - `{ store: 1, orderNumber: 1 }` (unique)
  - `{ store: 1, idempotencyKey: 1 }` (unique, sparse)

### 5.2 `Cart.js` & `Wishlist.js`
- **Customer Reference:** `customer: { type: mongoose.Schema.Types.ObjectId, ref: "CustomerAccount", required: true }`.
- **Tenant Scope:** `store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", required: true }`.
- **Compound Indexes:**
  - `cartSchema.index({ store: 1, customer: 1 }, { unique: true })`
  - `wishlistSchema.index({ store: 1, customer: 1 }, { unique: true })`

### 5.3 `Review.js`
- **Customer Reference:** `customer: { type: mongoose.Schema.Types.ObjectId, ref: "CustomerAccount", required: true }`.
- **Tenant Scope:** `store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", required: true }`.
- **Compound Index:** `{ store: 1, customer: 1, product: 1 }` (unique).

### 5.4 `InventoryLog.js`
- **Staff Audit Reference:** `userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }`.
- **Tenant Scope:** `store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", required: true }`.
- **Compound Index:** `{ store: 1, product: 1, createdAt: -1 }`.

---

## 6. Safe Replacement Sequencing of Legacy Indexes

To avoid database downtime or write locks on MongoDB Atlas during Phase 2:
1. **Backfill First:** Run the migration script to populate `store` and migrate customers to `CustomerAccount`.
2. **Build New Indexes in Background:**
   - Execute index creation with `{ background: true }` so existing reads and writes remain non-blocking.
   - Verify index builds complete via `db.collection.getIndexes()`.
3. **Cutover Application Queries:** Deploy backend code that references the new compound indexes.
4. **Drop Legacy Single-Field Indexes:** Once verified, issue `db.carts.dropIndex("user_1")` and `db.wishlists.dropIndex("user_1")`.
