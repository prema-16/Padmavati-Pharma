# Stage 2.4 — Audit Reconciliation & Completeness Addendum

**Date:** November 18, 2026  
**Document Status:** PERMANENT AUTHORITATIVE ADDENDUM  
**Review Type:** Architectural, Schema, Index, and Security Reconciliation  
**Target SaaS Transition:** Padmavati Pharma MERN to Multi-Tenant B2B Wholesale SaaS  
**Base Commit:** `c22dacaea9a0f0c9be0d54a9cabd3182fe215ae4` (`main` — Stage 2.3 Merge)

---

## 1. Purpose and Authority of this Addendum

This document serves as the **binding, authoritative reconciliation addendum** to the 9 original Stage 2.4 planning documents:
1. `STAGE_2_4_BUSINESS_SCHEMA_AUDIT.md`
2. `STAGE_2_4_TENANT_OWNERSHIP_MATRIX.md`
3. `STAGE_2_4_RELATIONSHIP_INTEGRITY_MAP.md`
4. `STAGE_2_4_DATA_MIGRATION_PREFLIGHT_PLAN.md`
5. `STAGE_2_4_INDEX_AND_QUERY_ANALYSIS.md`
6. `STAGE_2_4_CONTROLLER_TENANT_IMPACT_INVENTORY.md`
7. `STAGE_2_4_TENANT_THREAT_MODEL.md`
8. `STAGE_2_4_RISK_REGISTER.md`
9. `STAGE_2_4_IMPLEMENTATION_ROADMAP.md`

### Authority & Precedence
Where any discrepancy exists between the original 9 Stage 2.4 planning documents and this addendum regarding:
- Exact Mongoose model schema field names, types, and defaults,
- Actual declared indexes and their key order in the codebase,
- Controller handler function names, HTTP methods, and Express route paths,
- Role-based access control (RBAC) permissions enum values, or
- Database preflight diagnostic requirements,

**this Addendum takes absolute precedence**. It represents verified code facts inspected directly on commit `c22dacaea9a0f0c9be0d54a9cabd3182fe215ae4`.

All subsequent implementations in **Stage 2.5 (Schema & Data Migration)** and **Stage 2.6 (Business Controller Query Scoping)** must strictly adhere to the canonical definitions established in this document.

---

## 2. Exact 13-Model Inventory

The application codebase contains exactly **13 Mongoose models** located in `server/models/`. No models are omitted, dynamically registered elsewhere, or managed outside this directory.

| # | Model Name | Schema File Path | MongoDB Collection | Tenant Ownership Tier | Architectural Role |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **1** | `Product` | `server/models/Product.js` | `products` | **Tier 1: Store-Owned** | Tenant-partitioned catalog item |
| **2** | `Category` | `server/models/Category.js` | `categories` | **Tier 1: Store-Owned** | Tenant-partitioned taxonomy node |
| **3** | `Cart` | `server/models/Cart.js` | `carts` | **Tier 2: Customer-Scoped** | Tenant + customer shopping cart |
| **4** | `Wishlist` | `server/models/Wishlist.js` | `wishlists` | **Tier 2: Customer-Scoped** | Tenant + customer product bookmarks |
| **5** | `Order` | `server/models/Order.js` | `orders` | **Tier 2: Customer-Scoped / Tier 1 Audit** | Tenant financial & fulfillment record |
| **6** | `Review` | `server/models/Review.js` | `reviews` | **Tier 2: Customer-Scoped** | Tenant product review & rating |
| **7** | `InventoryLog` | `server/models/InventoryLog.js` | `inventorylogs` | **Tier 1: Store-Owned** | Immutable tenant stock audit ledger |
| **8** | `IdempotencyKey`| `server/models/IdempotencyKey.js`| `idempotencykeys`| **Tier 1: Store-Owned** | Ephemeral mutation replay cache (TTL) |
| **9** | `User` | `server/models/User.js` | `users` | **Tier 3: Platform-Global** | Global credential store for staff/owners |
| **10**| `CustomerAccount`| `server/models/CustomerAccount.js`| `customeraccounts`| **Tier 2: Customer-Scoped** | Tenant-partitioned wholesale buyer account |
| **11**| `Store` | `server/models/Store.js` | `stores` | **Tier 3: Platform-Global** | SaaS tenant root organization record |
| **12**| `StoreMembership`| `server/models/StoreMembership.js`| `storememberships`| **Tier 4: Cross-Boundary Join** | RBAC link between `User` and `Store` |
| **13**| `PlatformLock` | `server/models/PlatformLock.js` | `platformlocks` | **Tier 3: Platform-Global** | SaaS distributed synchronization mutex |

---

## 3. Canonical Field Names and Schema Facts

The original audit documents contained informal field assumptions. Below are the verified, canonical schema declarations extracted directly from the codebase:

### 3.1 `Product` (`server/models/Product.js`)
- **Active Flag:** `isActive: { type: Boolean, default: true }` (*NOT* `status: 'active'`).
- **Manufacturer:** `manufacturer: { type: String, required: true }` (*NOT* `brand`).
- **Pricing:**
  - `mrp: { type: Number, required: true, min: 0 }`
  - `distributorPrice: { type: Number, required: true, min: 0 }` (*NOT* `price`).
- **Stock:** `stock: { type: Number, required: true, default: 0, min: 0 }`.
- **Soft Deletion:** `deletedAt: { type: Date }`.
- **Slug:** **NONE**. The `Product` schema does *not* contain a `slug` field. Lookups in code are by `_id`.

### 3.2 `Category` (`server/models/Category.js`)
- **Name:** `name: { type: String, required: true, unique: true, trim: true }`.
- **Active Flag:** `isActive: { type: Boolean, default: true }`.
- **Product Counter:** `productCount: { type: Number, default: 0 }`.
- **Soft Deletion:** `deletedAt: { type: Date }`.

### 3.3 `Order` (`server/models/Order.js`)
- **Status Enum (Capitalized):** `status: { type: String, enum: ["Pending", "Confirmed", "Packed", "Shipped", "Delivered", "Cancelled"], default: "Pending" }` (*NOT* lowercase `'delivered'`).
- **Order Number:** `orderNumber: { type: String, unique: true }`.
- **Idempotency Key:** `idempotencyKey: { type: String }` with index `{ idempotencyKey: 1 }` (`unique: true, sparse: true`).
- **Financial Total:** `totalPrice: { type: Number, required: true }` (*NOT* `totalAmount`).
- **User Reference:** `user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }`.

### 3.4 `InventoryLog` (`server/models/InventoryLog.js`)
- **Product:** `product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true }`.
- **Order:** `orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order" }` (*NOT* `order`).
- **Actor/User:** `userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }` (*NOT* `actor`).
- **Source Enum:** `source: { type: String, enum: ["order_placed", "order_cancelled", "admin_adjustment", "product_deactivated", "stock_in"], required: true }` (*NOT* `reason`).
- **Stock Delta:** `delta: { type: Number, required: true }` (*NOT* `change`).
- **Stock Audits:** `stockBefore: { type: Number, required: true }`, `stockAfter: { type: Number, required: true }`.

### 3.5 `CustomerAccount` (`server/models/CustomerAccount.js`)
- **Active Flag:** `isActive: { type: Boolean, default: true }` (*NOT* `status`).
- **Store Reference:** `store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", required: true, index: true }`.
- **Email:** `email: { type: String, required: true, lowercase: true, trim: true }`.
- **Drug License:** `drugLicenseNumber: { type: String, required: true, trim: true }`.

### 3.6 `Store` (`server/models/Store.js`)
- **Tenant #1 Marker:** `isTenantOne: { type: Boolean, default: false }` (*NOT* `isDefault`).
- **Custom Domain:** `customDomain: { domain: { type: String, trim: true, lowercase: true }, verified: Boolean, ... }`.
- **Order Sequence:** `orderSequence: { type: Number, default: 0 }`.

### 3.7 `PlatformLock` (`server/models/PlatformLock.js`)
- **Lock Identifier:** `name: { type: String, required: true, unique: true }`.
- **Owner Holder:** `lockedBy: { type: String, required: true }` (*NOT* `heldBy`).

---

## 4. Correct Current Indexes and Proposed Tenant-Scoped Indexes

| Model | Current Verified Index in Codebase | Proposed Replacement / New Tenant Index | Index Options & Semantics | Critical Notes & Unknowns |
| :--- | :--- | :--- | :--- | :--- |
| **`Category`** | `name_1` (unique) | `{ store: 1, name: 1 }` | `unique: true`<br>`partialFilterExpression: { deletedAt: null }` | **MANDATORY SAFEGUARD:** Schema has `deletedAt`. Without `partialFilterExpression`, soft-deleted categories with duplicate names will collide on `E11000`. |
| **`Cart`** | `user_1` (unique) | `{ store: 1, user: 1 }` | `unique: true` | Allows one active cart per user/customer per store. |
| **`Wishlist`** | `user_1` (unique) | `{ store: 1, user: 1 }` | `unique: true` | Allows one wishlist per user/customer per store. |
| **`Order`** | `orderNumber_1` (unique) | `{ store: 1, orderNumber: 1 }` | `unique: true` | Scopes order numbers to tenant. |
| **`Order`** | `idempotencyKey_1` (unique, sparse) | `{ store: 1, idempotencyKey: 1 }` | `unique: true, sparse: true` | **MANDATORY SAFEGUARD:** Must retain `sparse: true`. Missing idempotency keys would otherwise collide on `null`. |
| **`Review`** | `{ user: 1, product: 1 }` (unique) | `{ store: 1, user: 1, product: 1 }` | `unique: true` | Actual key order in code is `user: 1, product: 1`. Adding `store: 1` enables covered index scans. |
| **`IdempotencyKey`**| `{ key: 1, userId: 1, operation: 1 }` (unique)<br>`{ expiresAt: 1 }` (TTL) | `{ store: 1, key: 1, userId: 1, operation: 1 }` (unique)<br>`{ expiresAt: 1 }` (TTL) | `unique: true`<br>`expireAfterSeconds: 0` | **MANDATORY SAFEGUARD:** Code already has compound index `{ key: 1, userId: 1, operation: 1 }`. Prepend `store: 1` without dropping `userId` or `operation`. |
| **`Product`** | `name_text_description_text_manufacturer_text` | `{ store: 1, name: "text", description: "text", manufacturer: "text" }` | Compound Text Index | Scalar prefix `store: 1` scopes text searches to the tenant partition. Field is `manufacturer`, not `brand`. |
| **`Product`** | `_id_` | `{ store: 1, category: 1, isActive: 1, distributorPrice: 1 }`<br>`{ store: 1, createdAt: -1 }` | Query optimization (ESR) | ESR compliance for product catalog listing, filtering, and sorting. |
| **`InventoryLog`**| `{ product: 1, createdAt: -1 }`<br>`{ orderId: 1 }` | `{ store: 1, product: 1, createdAt: -1 }`<br>`{ store: 1, orderId: 1 }` | Standard compound | Scopes stock audit trails and order tracing to tenant. |
| **`CustomerAccount`**| `{ store: 1, email: 1 }` (unique)<br>`{ store: 1, isActive: 1 }`<br>`{ store: 1, createdAt: -1 }` | *(Retained)* | `unique: true` on email | Already correctly partitioned in Stage 2.1. |
| **`Store`** | `slug_1` (unique)<br>`{"customDomain.domain": 1}` (sparse unique)<br>`status_1`<br>`isTenantOne_1` | *(Retained)* | Platform-global indexes | Verified path is `"customDomain.domain"`. |
| **`StoreMembership`**| `{ store: 1, user: 1 }` (unique)<br>`user_1`<br>`{ store: 1, role: 1 }` | *(Retained)* | `unique: true` on store+user | Already correctly declared in Stage 2.1. |

---

## 5. Two-Layer Idempotency Architecture

The application implements a robust, two-layer idempotency mechanism that must be preserved and correctly tenant-scoped:

```
[ Inbound Request (e.g. POST /api/orders) ]
                    |
                    v
[ Layer 1: Middleware (server/middleware/idempotency.js) ]
  - Collection: idempotencykeys
  - State: processing -> completed / failed
  - Index: { store: 1, key: 1, userId: 1, operation: 1 } (unique) + expiresAt (TTL 24h)
  - Purpose: Ephemeral distributed lock & cached HTTP response
  - Crash Recovery Check: Queries Layer 2 if state is 'processing'
                    |
                    v (if new operation)
[ Layer 2: Business Authority (server/models/Order.js & orderController.js) ]
  - Collection: orders
  - Field: idempotencyKey (String)
  - Index: { store: 1, idempotencyKey: 1 } (unique, sparse)
  - Purpose: Permanent transaction ledger & database crash recovery
```

### Architectural Directives:
1. **Layer 1 (`IdempotencyKey`):**
   - In Stage 2.5, add `store: { type: ObjectId, ref: 'Store', required: false, index: true }`.
   - Update `server/middleware/idempotency.js` to accept `req.storeId` and include it in creation and lookups.
   - Compound index must be `{ store: 1, key: 1, userId: 1, operation: 1 }` (unique).
2. **Layer 2 (`Order.idempotencyKey`):**
   - In Stage 2.5, replace index `idempotencyKey_1` with `{ store: 1, idempotencyKey: 1 }` with `{ unique: true, sparse: true }`.
   - In `orderController.placeOrder`, crash recovery query must be:
     `Order.findOne({ store: req.storeId, idempotencyKey, user: customerId })`.

---

## 6. CustomerAccount vs. User Identity & Reference Mismatch

### Problem Identification
- **Existing Schemas:** In `Cart.js`, `Order.js`, `Wishlist.js`, and `Review.js`, the owner reference is declared as:
  `user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }`.
- **Stage 2.3 Authentication Reality:** Customers authenticate via `/api/customer/auth/*` as `CustomerAccount` records (collection `customeraccounts`), having `_id` values distinct from the `users` collection.
- **Critical Failure Mode:** If a `CustomerAccount._id` is stored in `cart.user` or `order.user`, any controller call executing `.populate("user")` will query the `users` collection in MongoDB Atlas and return `null`!

### Authoritative Strategy for Stage 2.5 / Stage 2.6
Before executing data backfill in Stage 2.5, one of two architectural patterns must be finalized:

- **Option A (Dynamic `refPath` — Recommended for Backward Compatibility):**
  Update `Order`, `Cart`, `Wishlist`, and `Review` schemas to support dynamic population:
  ```javascript
  user: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    refPath: "userModel"
  },
  userModel: {
    type: String,
    required: true,
    enum: ["User", "CustomerAccount"],
    default: "CustomerAccount"
  }
  ```
  - Legacy Padmavati orders retain `userModel: "User"`.
  - New tenant customer transactions use `userModel: "CustomerAccount"`.
  - `.populate("user")` seamlessly resolves both legacy users and new customer accounts.

- **Option B (Dual Fields):**
  Add `customer: { type: ObjectId, ref: "CustomerAccount" }` while retaining legacy `user: { type: ObjectId, ref: "User" }`.

*Directive:* Option A (Dynamic `refPath`) is strongly recommended to preserve legacy order history while enabling full `CustomerAccount` multi-tenancy.

---

## 7. Tenant Ownership and Relationship Validation Requirements

Adding a `store` field to a Mongoose schema is insufficient on its own. The following relationships must have write-time and read-time guards:

### 7.1 `Product` $\to$ `Category`
- **Write Guard:** When creating or updating a product, `productController` must verify:
  ```javascript
  const category = await Category.findOne({ _id: categoryId, store: req.storeId, isActive: true });
  if (!category) return res.status(400).json({ success: false, message: "Category not found in this store" });
  ```
- **Counter Integrity:** `Category.findByIdAndUpdate(category, { $inc: { productCount: 1 } })` must be scoped to `store: req.storeId`.

### 7.2 `Cart` $\to$ `Product`
- **Write Guard:** In `cartController.addToCart`:
  ```javascript
  const product = await Product.findOne({ _id: productId, store: req.storeId, isActive: true });
  if (!product) return res.status(404).json({ success: false, message: "Product not found in this store" });
  ```

### 7.3 `Order` $\to$ `Product` & `InventoryLog`
- **Write Guard:** In `orderController.placeOrder` transaction, iterate all items:
  ```javascript
  const product = await Product.findOne({ _id: item.product, store: req.storeId }).session(session);
  if (!product) throw new Error("CROSS_TENANT_ITEM_DETECTED");
  ```
- **InventoryLog Guard:** Every `InventoryLog` created during checkout or admin adjustments must explicitly set `store: req.storeId`.

### 7.4 `Review` $\to$ `Product`
- **Write Guard:** Verified purchase validation in `reviewController.addReview` must query:
  ```javascript
  const verifiedOrder = await Order.findOne({
    store: req.storeId,
    user: customerId,
    "items.product": productId,
    status: "Delivered"
  });
  ```

---

## 8. Canonical StoreMembership Permission Enum

In `server/models/StoreMembership.js`, permissions are strictly constrained to the `ALLOWED_PERMISSIONS` enum:

1. `catalog:read` — View store products, inventory levels, and categories.
2. `catalog:write` — Create, update, soft-delete products and categories.
3. `orders:read` — View store customer orders.
4. `orders:manage` — Update order status, process dispatch, handle cancellations.
5. `inventory:read` — View stock levels and inventory audit logs.
6. `inventory:adjust` — Manual stock adjustments and reconciliations.
7. `staff:manage` — Invite, update, or remove store staff members.
8. `settings:manage` — Configure store profile, branding, and billing details.
9. `reports:view` — View sales reports and business analytics dashboards.

*Directive for Stage 2.6:* Controllers must **ONLY** use these 9 canonical permission strings with `checkPermission(permission)`. Do not use fabricated permission strings.

---

## 9. Correct Controller Names, Routes, Methods, and Endpoints

Below is the verified routing inventory matching the actual Express configuration in `server/routes/` and controllers in `server/controllers/`:

### 9.1 `productController.js` (`server/routes/products.js`)
- `GET /api/products` $\to$ `ctrl.getProducts` (public/tenant)
- `GET /api/products/featured` $\to$ `ctrl.getFeaturedProducts` (public/tenant)
- `GET /api/products/:id` $\to$ `ctrl.getProduct` (*NOT* `getProductById`)
- `POST /api/products` $\to$ `ctrl.createProduct` (staff, permission: `catalog:write`)
- `PUT /api/products/:id` $\to$ `ctrl.updateProduct` (staff, permission: `catalog:write`)
- `DELETE /api/products/:id` $\to$ `ctrl.deleteProduct` (owner only, soft-delete)

### 9.2 `categoryController.js` (`server/routes/categories.js`)
- `GET /api/categories` $\to$ `ctrl.getCategories` (public/tenant, active only)
- `GET /api/categories/all` $\to$ `ctrl.getAllCategories` (staff, permission: `catalog:read`)
- `POST /api/categories` $\to$ `ctrl.createCategory` (staff, permission: `catalog:write`)
- `PUT /api/categories/:id` $\to$ `ctrl.updateCategory` (staff, permission: `catalog:write`)
- `DELETE /api/categories/:id` $\to$ `ctrl.deleteCategory` (owner only)
- *(Note: `GET /api/categories/:id` does NOT exist in routes).*

### 9.3 `cartController.js` (`server/routes/cart.js`)
- `GET /api/cart` $\to$ `ctrl.getCart` (customer)
- `POST /api/cart/add` $\to$ `ctrl.addToCart` (*NOT* `POST /api/cart`)
- `PUT /api/cart/update` $\to$ `ctrl.updateCart` (*NOT* `PUT /api/cart/items/:id`)
- `DELETE /api/cart/remove/:productId` $\to$ `ctrl.removeFromCart` (*NOT* `DELETE /api/cart/items/:id`)
- `DELETE /api/cart/clear` $\to$ `ctrl.clearCart` (*NOT* `DELETE /api/cart`)

### 9.4 `orderController.js` (`server/routes/orders.js`)
- `POST /api/orders` $\to$ `ctrl.placeOrder` (*NOT* `createOrder`)
- `GET /api/orders` $\to$ `ctrl.getMyOrders` (*NOT* `/my-orders`)
- `GET /api/orders/:id` $\to$ `ctrl.getOrder` (*NOT* `getOrderById`)
- `PUT /api/orders/:id/cancel` $\to$ `ctrl.cancelOrder` (*NOT* `POST /:id/cancel`)
- `GET /api/orders/admin/all` $\to$ `ctrl.getAllOrders` (staff, permission: `orders:read`)
- `PUT /api/orders/admin/:id/status` $\to$ `ctrl.updateOrderStatus` (staff, permission: `orders:manage`)

### 9.5 `adminController.js` (`server/routes/admin.js`)
- `GET /api/admin/dashboard` $\to$ `ctrl.getDashboard` (*NOT* `getDashboardStats`)
- `GET /api/admin/users` $\to$ `ctrl.getUsers` (*NOT* `/customers`)
- `PUT /api/admin/users/:id/role` $\to$ `ctrl.updateUserRole` (owner only)
- `PUT /api/admin/users/:id/toggle` $\to$ `ctrl.toggleUserStatus` (owner only)
- `GET /api/admin/reports/sales` $\to$ `ctrl.getSalesReport` (staff, permission: `reports:view`)
- `GET /api/admin/orders` $\to$ delegates to `orderController.getAllOrders`
- `PUT /api/admin/orders/:id/status` $\to$ delegates to `orderController.updateOrderStatus`
- `GET /api/admin/reviews` $\to$ delegates to `reviewController.getAllReviews`
- `PUT /api/admin/reviews/:id/approve` $\to$ delegates to `reviewController.approveReview`
- `DELETE /api/admin/reviews/:id` $\to$ delegates to `reviewController.adminDeleteReview`

### 9.6 `reviewController.js` (`server/routes/reviews.js`)
- `GET /api/reviews/:productId` $\to$ `ctrl.getProductReviews` (*NOT* `/product/:productId`)
- `POST /api/reviews` $\to$ `ctrl.addReview` (*NOT* `createReview`)
- `DELETE /api/reviews/:id` $\to$ `ctrl.deleteReview` (customer own review)
- `GET /api/reviews/admin/all` $\to$ `ctrl.getAllReviews` (staff)
- `PUT /api/reviews/admin/:id/approve` $\to$ `ctrl.approveReview` (staff)
- `DELETE /api/reviews/admin/:id` $\to$ `ctrl.adminDeleteReview` (staff)
- *(Note: `updateReview` does NOT exist in routes or controller).*

### 9.7 `wishlistController.js` (`server/routes/wishlist.js`)
- `GET /api/wishlist` $\to$ `ctrl.getWishlist`
- `POST /api/wishlist/:productId` $\to$ `ctrl.addToWishlist` (*NOT* body `{productId}`)
- `DELETE /api/wishlist/:productId` $\to$ `ctrl.removeFromWishlist`

---

## 10. Migration Hazards and Safeguards

### Hazard 1: Tenant #1 Identification in Migration Script
- **Vulnerability:** Querying `{ isDefault: true }` fails because `Store.js` does not have `isDefault`.
- **Safeguard:** Query strictly by:
  ```javascript
  const tenantOne = await Store.findOne({
    $or: [{ isTenantOne: true }, { slug: "padmavati" }, { name: /Padmavati/i }]
  });
  ```

### Hazard 2: Soft-Deleted Category Unique Index Collision
- **Vulnerability:** `Category.js` contains `deletedAt: Date`. If legacy data has soft-deleted categories with identical names, creating `{ store: 1, name: 1 }` fails with `E11000`.
- **Safeguard:** Index must use a partial filter expression:
  ```javascript
  categorySchema.index(
    { store: 1, name: 1 },
    { unique: true, partialFilterExpression: { deletedAt: null } }
  );
  ```

### Hazard 3: Sparse Order Idempotency Index Requirement
- **Vulnerability:** Creating `{ store: 1, idempotencyKey: 1 }` without `sparse: true` causes unique constraint violations for all orders where `idempotencyKey` is undefined or omitted.
- **Safeguard:** Always declare `{ unique: true, sparse: true }`.

### Hazard 4: Preserving Ephemeral IdempotencyKey Compound Index
- **Vulnerability:** Dropping the existing `{ key: 1, userId: 1, operation: 1 }` index on `IdempotencyKey` breaks request-level concurrency control.
- **Safeguard:** Migrate to compound index `{ store: 1, key: 1, userId: 1, operation: 1 }` (unique).

### Hazard 5: Schema Validation Breakage on In-Flight Requests
- **Vulnerability:** Setting `store: { required: true }` in models before 100% of documents are backfilled breaks live operations.
- **Safeguard:** Use a staged schema rollout:
  1. Add `store` as optional in Stage 2.5 Phase 1.
  2. Execute idempotent backfill in Stage 2.5 Phase 2.
  3. Validate 0 unpartitioned records in Stage 2.5 Phase 3.
  4. Build compound indexes in Stage 2.5 Phase 4.
  5. Harden schema with `required: true, immutable: true` in Stage 2.5 Phase 5.

---

## 11. Critical & High Risk Register (Reconciled)

| Risk ID | Severity | Description | Verified Mitigation Control | Stage Owner |
| :---: | :---: | :--- | :--- | :---: |
| **RISK-REC-01** | **CRITICAL** | **`CustomerAccount` vs `User` Population Breakdown:** Storing customer IDs in `Order.user` or `Cart.user` causes `.populate("user")` to return `null` because schemas ref `User`. | Implement dynamic `refPath: 'userModel'` in schemas supporting both `User` and `CustomerAccount`. | Stage 2.5 |
| **RISK-REC-02** | **CRITICAL** | **Cross-Tenant Cart Injection & Stock Depletion:** Adding foreign products to cart depletes another store's inventory on checkout. | Atomic transaction in `orderController.placeOrder` asserting all items match `req.storeId`. | Stage 2.6 |
| **RISK-REC-03** | **CRITICAL** | **Unscoped Admin Aggregation Leakage:** Dashboard stats aggregate revenue and orders across the entire database. | Mandatory `$match: { store: req.storeId }` as initial aggregation pipeline stage in `adminController`. | Stage 2.6 |
| **RISK-REC-04** | **HIGH** | **Soft-Deleted Category Unique Index Failure:** Unique index build throws `E11000` on soft-deleted duplicate categories. | Enforce `{ partialFilterExpression: { deletedAt: null } }` on `{ store: 1, name: 1 }`. | Stage 2.5 |
| **RISK-REC-05** | **HIGH** | **Order Idempotency Sparse Index Violation:** Non-sparse index blocks multiple orders without idempotency keys. | Enforce `{ unique: true, sparse: true }` on `{ store: 1, idempotencyKey: 1 }`. | Stage 2.5 |
| **RISK-REC-06** | **HIGH** | **Store Admin Privilege Escalation Across Contexts:** Staff member in Store A accesses Store B admin endpoints. | `authenticateStaff` dynamically resolves `StoreMembership` for `req.storeId` on every request. | Stage 2.3 / 2.6 |

---

## 12. Unresolved Database Preflight Requirements

Because Stage 2.4 was conducted in **strictly read-only inspection mode without connecting to live databases**, the following data characteristics remain **UNKNOWN** and must be resolved by dry-run diagnostics prior to write operations in Stage 2.5:

1. **Category Duplicate Check:**
   - *Diagnostic Query:* Group `categories` by `name` where `deletedAt: null`. Assert max count == 1.
2. **Missing Order Numbers:**
   - *Diagnostic Query:* Count `orders` where `orderNumber` is null or missing. If any exist, generate order numbers prior to unique index creation.
3. **Orphaned Cart & Wishlist Records:**
   - *Diagnostic Query:* Identify `carts` or `wishlists` referencing product IDs that no longer exist in `products`.
4. **Padmavati Pharma Store Record Verification:**
   - *Diagnostic Query:* Verify that an active store document exists with `isTenantOne: true`.
5. **Atlas Point-in-Time Restore (PITR) Snapshot:**
   - *Diagnostic Action:* Take a verified cluster snapshot immediately before live Stage 2.5 execution.

---

## 13. Explicit Stage 2.5 Requirements (Schema & Data Migration)

When authorized, Stage 2.5 must execute on dedicated branch `phase2-stage2.5-schema-migration`:

1. **Schema Updates:**
   - Add `store: { type: ObjectId, ref: 'Store', required: false, index: true }` to: `Product`, `Category`, `Cart`, `Wishlist`, `Order`, `Review`, `InventoryLog`, `IdempotencyKey`.
   - Update `Order`, `Cart`, `Wishlist`, `Review` to support dynamic `refPath: 'userModel'`.
2. **Migration Script (`server/scripts/migrateToMultiTenant.js`):**
   - Provide `--dry-run`, `--commit`, and `--rollback` flags.
   - Resolve Tenant #1 via `{ isTenantOne: true }` (or `{ slug: 'padmavati' }`).
   - Idempotently backfill `{ store: tenantOneId }` for all documents missing `store`.
   - Execute in batches of 500 documents.
3. **Index Transitions:**
   - Drop `Category.name_1`; build `{ store: 1, name: 1 }` with `partialFilterExpression: { deletedAt: null }`.
   - Drop `Cart.user_1`; build `{ store: 1, user: 1 }` (unique).
   - Drop `Wishlist.user_1`; build `{ store: 1, user: 1 }` (unique).
   - Drop `Order.orderNumber_1`; build `{ store: 1, orderNumber: 1 }` (unique).
   - Drop `Order.idempotencyKey_1`; build `{ store: 1, idempotencyKey: 1 }` (unique, sparse).
   - Drop `Review.user_1_product_1`; build `{ store: 1, user: 1, product: 1 }` (unique).
   - Update `IdempotencyKey` index to `{ store: 1, key: 1, userId: 1, operation: 1 }` (unique).
   - Update `Product` text index to `{ store: 1, name: "text", description: "text", manufacturer: "text" }`.
4. **Automated Migration Tests:**
   - In-memory MongoDB tests verifying dry-run, commit, rollback, and cross-tenant uniqueness.

---

## 14. Explicit Stage 2.6 Requirements (Controller Query Scoping)

When authorized, Stage 2.6 must execute on dedicated branch `phase2-stage2.6-controller-scoping`:

1. **Route Middleware Mounting:**
   - Mount `requireTenantContext` on all business routes in `server/index.js`.
2. **Controller Query Scoping:**
   - Scope 100% of queries and mutations using `req.storeId` derived from server context.
   - Prohibit unconstrained `findById`, `findByIdAndUpdate`, and `findByIdAndDelete`.
   - Replace with `findOne({ _id: id, store: req.storeId })`.
3. **Cross-Tenant Validation Guards:**
   - Verify category in `req.storeId` before saving product.
   - Verify product in `req.storeId` before adding to cart.
   - Verify all products in `req.storeId` within atomic order placement transaction.
4. **Admin Aggregation Scoping:**
   - Prepend `$match: { store: req.storeId }` to every aggregation pipeline in `adminController.js` and `orderController.js`.
5. **Adversarial Security Test Suite:**
   - Implement automated tests for all 10 threat vectors defined in `STAGE_2_4_TENANT_THREAT_MODEL.md`.

---

## 15. Scope and Authorization Boundaries

1. **Strictly Read-Only Boundary:** This addendum is an analytical and architectural specification. No source code, database collections, indexes, or environments were modified during its creation.
2. **Client Header Trust Boundary:** The backend must **NEVER** trust client-supplied headers (such as `x-store-id`) or query parameters to authorize tenant access. All tenant context must resolve via authenticated domain, subdomain, or cryptographic session tokens verified by `requireTenantContext`.
3. **Gate Authorization:** Proceeding to Stage 2.5 or Stage 2.6 requires explicit user authorization and creation of dedicated feature branches.

---
*End of Authoritative Stage 2.4 Addendum.*
