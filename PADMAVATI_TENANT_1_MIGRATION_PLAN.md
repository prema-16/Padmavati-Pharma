# Padmavati Pharma Tenant #1 Data Migration Plan (Hardened)

**Document Version:** 4.0.0  
**Date:** November 17, 2026  
**Status:** Approved Migration Design Document (No Execution Authorized)  
**Target:** Safe, Non-Destructive In-Place Backfill to Tenant #1 (`slug: "padmavati"`)

---

## 1. Migration Overview & Core Guarantees

Existing deployment and database records must be preserved with **100% data fidelity**. Under no circumstances will existing collections be dropped or wiped.

### Core Guarantees
1. **Preserve All ObjectIds:** Every existing `_id` on Users, Products, Categories, Orders, Carts, Wishlists, Reviews, and InventoryLogs remains identical.
2. **Preserve Password Hashes:** Existing customer bcrypt password hashes (12 rounds) are transferred directly into `CustomerAccount`, meaning **customers do not need to reset passwords**.
3. **Staff vs Customer Separation:** Only users with `role: "customer"` migrate to `CustomerAccount`. Staff and owners remain exclusively in `User` and receive `StoreMembership`.
4. **Verified Source Model Fields:** Migration logic reads actual fields defined in `server/models/User.js` (`name`, `email`, `password`, `companyName`, `licenseNumber`, `phone`, `address`, `isEmailVerified`, `isActive`, `tokenVersion`, `createdAt`).
5. **No Tenant Data Deletion as Rollback:** Once tenant-specific writes or live orders occur, rolling back by deleting tenant fields is prohibited. Recovery relies on safe forward-repair or verified point-in-time snapshot restores.

---

## 2. Mandatory Preflight Verification Gates

Before executing the migration script on staging or production, the following preflight checks are strictly required:

### 2.1 Backup & Restoration Verification Drill
1. Trigger manual MongoDB Atlas backup snapshot: `pre-phase2-tenant1-migration-YYYYMMDD`.
2. Extract offline BSON dump via `mongodump --uri="<MONGO_URI>" --archive="padmavati_pre_migration.archive" --gzip`.
3. **Mandatory Restoration Verification:** Restore the archive to a temporary sandbox database (`test_restore_db`) and verify that all collection counts match 100%.

### 2.2 Normalized Duplicate Email & Orphan Diagnostic Queries
The preflight script normalizes customer emails (`trim().toLowerCase().normalize("NFKC")`) before running duplicate detection:

```javascript
// Preflight diagnostic script (DO NOT RUN YET)
const anomalies = {
  // 1. Normalized duplicate customer email detection in Padmavati records
  duplicateCustomerEmails: await User.aggregate([
    { $match: { role: "customer" } },
    {
      $project: {
        normalizedEmail: { $toLower: { $trim: { input: "$email" } } },
        name: 1,
      },
    },
    {
      $group: {
        _id: "$normalizedEmail",
        count: { $sum: 1 },
        ids: { $push: "$_id" },
      },
    },
    { $match: { count: { $gt: 1 } } },
  ]),

  // 2. Orphan detection across Orders (Order.user pointing to non-existent User)
  orphanedOrders: await Order.aggregate([
    { $lookup: { from: "users", localField: "user", foreignField: "_id", as: "userDoc" } },
    { $match: { userDoc: { $size: 0 } } },
  ]),

  // 3. Orphan detection across Carts (Cart.user pointing to non-existent User)
  orphanedCarts: await Cart.aggregate([
    { $lookup: { from: "users", localField: "user", foreignField: "_id", as: "userDoc" } },
    { $match: { userDoc: { $size: 0 } } },
  ]),

  // 4. Orphan detection across Wishlists (Wishlist.user pointing to non-existent User)
  orphanedWishlists: await Wishlist.aggregate([
    { $lookup: { from: "users", localField: "user", foreignField: "_id", as: "userDoc" } },
    { $match: { userDoc: { $size: 0 } } },
  ]),

  // 5. Orphan detection across Reviews (Review.user pointing to non-existent User)
  orphanedReviews: await Review.aggregate([
    { $lookup: { from: "users", localField: "user", foreignField: "_id", as: "userDoc" } },
    { $match: { userDoc: { $size: 0 } } },
  ]),

  // 6. Orphan detection across Products (Product.category pointing to non-existent Category)
  orphanedProducts: await Product.aggregate([
    { $lookup: { from: "categories", localField: "category", foreignField: "_id", as: "catDoc" } },
    { $match: { catDoc: { $size: 0 } } },
  ]),
};
```
*Gate Condition:* If `duplicateCustomerEmails` is non-empty, the migration script halts and outputs a resolution report before attempting index creation.

---

## 3. Detailed Field-by-Field CustomerAccount Migration

The migration maps actual fields defined in `server/models/User.js`:

```javascript
// Migration core logic (Conceptual - DO NOT RUN YET)
const customers = await User.find({ role: "customer" });

for (const cust of customers) {
  // Normalize email according to standard NFKC normalization
  const normalizedEmail = cust.email.trim().toLowerCase().normalize("NFKC");
  
  await CustomerAccount.findOneAndUpdate(
    { _id: cust._id }, // Preserve exact ObjectId!
    {
      $setOnInsert: {
        _id: cust._id,
        store: tenantOne._id,
        name: cust.name,
        email: normalizedEmail,
        password: cust.password, // bcrypt hash preserved (12 rounds)
        phone: cust.phone || "",
        companyName: cust.companyName || "",
        licenseNumber: cust.licenseNumber || "",
        addresses: cust.address ? [{ ...cust.address.toObject(), isDefault: true }] : [],
        isActive: cust.isActive !== undefined ? cust.isActive : true,
        isEmailVerified: cust.isEmailVerified || false,
        tokenVersion: cust.tokenVersion || 0,
        createdAt: cust.createdAt || new Date(),
      },
    },
    { upsert: true, new: true }
  );

  // Mark legacy user document as migrated
  await User.findByIdAndUpdate(cust._id, {
    $set: { migratedToCustomerAccount: true, isActive: false },
  });
}
```

---

## 4. Foreign Key Updates Across 4 Collections & Populate Verification

Because `_id: cust._id` is preserved identically during the insert into `CustomerAccount`:

### 4.1 Field Updates
```javascript
// 1. Orders: Update user -> customer and set store
await Order.updateMany(
  { customer: { $exists: false }, user: { $exists: true } },
  [{ $set: { customer: "$user", store: tenantOne._id } }]
);

// 2. Carts: Update user -> customer and set store
await Cart.updateMany(
  { customer: { $exists: false }, user: { $exists: true } },
  [{ $set: { customer: "$user", store: tenantOne._id } }]
);

// 3. Wishlists: Update user -> customer and set store
await Wishlist.updateMany(
  { customer: { $exists: false }, user: { $exists: true } },
  [{ $set: { customer: "$user", store: tenantOne._id } }]
);

// 4. Reviews: Update user -> customer and set store
await Review.updateMany(
  { customer: { $exists: false }, user: { $exists: true } },
  [{ $set: { customer: "$user", store: tenantOne._id } }]
);
```

### 4.2 Post-Migration Populate Verification (All 4 Collections)
The script executes test populate operations to guarantee zero broken references:

```javascript
// Verify Order.customer populates cleanly
const testOrder = await Order.findOne({ store: tenantOne._id }).populate("customer", "name email");
if (testOrder && (!testOrder.customer || !testOrder.customer.email)) {
  throw new Error("POPULATE FAILURE: Order.customer did not populate!");
}

// Verify Cart.customer populates cleanly
const testCart = await Cart.findOne({ store: tenantOne._id }).populate("customer", "name email");
if (testCart && (!testCart.customer || !testCart.customer.email)) {
  throw new Error("POPULATE FAILURE: Cart.customer did not populate!");
}

// Verify Wishlist.customer populates cleanly
const testWishlist = await Wishlist.findOne({ store: tenantOne._id }).populate("customer", "name email");
if (testWishlist && (!testWishlist.customer || !testWishlist.customer.email)) {
  throw new Error("POPULATE FAILURE: Wishlist.customer did not populate!");
}

// Verify Review.customer populates cleanly
const testReview = await Review.findOne({ store: tenantOne._id }).populate("customer", "name");
if (testReview && (!testReview.customer || !testReview.customer.name)) {
  throw new Error("POPULATE FAILURE: Review.customer did not populate!");
}
```

---

## 5. Safe Backfill-Before-Constraint Sequencing

```
[ Step 1: Preflight Audit & Backup Verification ]
                        │
                        ▼
[ Step 2: Provision Store #1 (slug: "padmavati") ]
                        │
                        ▼
[ Step 3: Provision StoreMemberships for Owner & Staff ]
                        │
                        ▼
[ Step 4: Additive Backfill Categories & Products (store: storeOneId) ]
                        │
                        ▼
[ Step 5: Migrate Customers to CustomerAccount (exact _id match) ]
                        │
                        ▼
[ Step 6: Backfill Orders, Carts, Wishlists, Reviews (store & customer) ]
                        │
                        ▼
[ Step 7: Build New Compound Indexes with { background: true } ]
  - CustomerAccount: { store: 1, email: 1 } (unique)
  - Cart: { store: 1, customer: 1 } (unique)
  - Wishlist: { store: 1, customer: 1 } (unique)
  - Product: { store: 1, name: 1 }
  - Order: { store: 1, orderNumber: 1 } (unique)
                        │
                        ▼
[ Step 8: Verify New Indexes Active via db.collection.getIndexes() ]
                        │
                        ▼
[ Step 9: Drop Legacy Single-Field Indexes (user_1 on Carts/Wishlists) ]
                        │
                        ▼
[ Step 10: Run Post-Migration Reconciliation & Integrity Assertions ]
```

---

## 6. Rollback & Forward Recovery Strategy

### 6.1 Forward Recovery (Preferred Post-Cutover)
Once a migration is completed and live tenant operations begin, stripping `store` fields is strictly prohibited because new tenant-specific data exists. If a minor data anomaly occurs:
- Run targeted repair scripts to correct specific pointers.
- Hotfix application code to address schema edge cases.

### 6.2 Point-In-Time Disaster Recovery (Pre-Cutover Only)
If catastrophic failure occurs during the migration window prior to going live:
- Restore directly from the pre-migration MongoDB Atlas point-in-time snapshot.
- Atlas restoration restores cluster state in 5–10 minutes.
