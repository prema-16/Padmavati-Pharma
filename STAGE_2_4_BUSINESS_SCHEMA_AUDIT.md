# Stage 2.4 — Business Schema Tenant Preparation & Migration Preflight Audit

**Date:** November 18, 2026  
**Status:** AUDIT & PLANNING COMPLETE (READ-ONLY)  
**Target SaaS Transition:** Padmavati Pharma MERN to Multi-Tenant Wholesale SaaS  
**Base Commit:** `c22dacaea9a0f0c9be0d54a9cabd3182fe215ae4` (`main` - Stage 2.3 Merge)  

---

## 1. Executive Summary & Objective

Phase 2 Stage 2.4 is a strictly **READ-ONLY AUDIT, SCHEMA ANALYSIS, and MIGRATION PREFLIGHT PLANNING** stage. No application code, database collections, indexes, or production environments have been modified.

The objective of Stage 2.4 is to:
1. Inspect all existing Mongoose schemas across the Padmavati Pharma codebase.
2. Determine how each business model relates to pharmacy tenant isolation.
3. Uncover dangerous global unique indexes that will fail or cause cross-tenant collisions in a multi-tenant deployment.
4. Map referential integrity constraints between products, categories, carts, orders, reviews, and inventory logs.
5. Formulate a zero-downtime, staged, idempotent, and fully reversible migration strategy for Stage 2.5 (Schema & Data Migration).
6. Build an exhaustive impact inventory for Stage 2.6 (Business Controller Query Scoping).

---

## 2. Repository & Branch State Verification

- **Current Branch:** `main`
- **Head Commit Hash:** `c22dacaea9a0f0c9be0d54a9cabd3182fe215ae4`
- **Head Commit Title:** `merge: Phase 2 Stage 2.3 - Tenant-Aware Authentication & Authorization`
- **Commit History:**
  - `c22daca`: Phase 2 Stage 2.3 Merge (Tenant-Aware Authentication & Authorization)
  - `c791339`: Phase 2 Stage 2.3 Feature Commit
  - `bc02081`: Phase 2 Stage 2.2 Merge (Tenant Context & Resolution Middleware)
  - `ed9457e`: Phase 2 Stage 2.2 Feature Commit
  - `a684d12`: Phase 2 Stage 2.1 Feature Commit (Core Models & Super Admin CLI)
  - `db3ee06`: Phase 1 Security Hardening Merge
- **Working Tree:** Clean (`nothing to commit, working tree clean`).
- **Safety Compliance:** 0 code files modified; 0 database operations executed; 0 environment variables changed.

---

## 3. Inventory of All Business Models

A full scan of `server/models/` reveals exactly **13 Mongoose models**. Below is the comprehensive audit of every model:

### 3.1 Product (`server/models/Product.js`)
- **Collection Name:** `products`
- **Current Fields:**
  - `name`: String (required, trim)
  - `description`: String (required)
  - `category`: ObjectId (ref: "Category", required)
  - `manufacturer`: String (required)
  - `batchNumber`: String
  - `expiryDate`: Date (required)
  - `mrp`: Number (required, min: 0)
  - `distributorPrice`: Number (required, min: 0)
  - `stock`: Number (required, default: 0, min: 0)
  - `image`: String
  - `prescriptionRequired`: Boolean (default: false)
  - `gstPercentage`: Number (default: 12)
  - `medicalUsage`: String
  - `dosage`: String
  - `productType`: String
  - `minOrderQuantity`: Number (default: 1)
  - `discount`: Number (default: 0)
  - `isActive`: Boolean (default: true)
  - `averageRating`: Number (default: 0)
  - `numReviews`: Number (default: 0)
  - `deletedAt`: Date
  - `timestamps`: true (`createdAt`, `updatedAt`)
- **Existing Indexes:**
  - `_id_`: default
  - `{ name: "text", description: "text", manufacturer: "text" }`: text search index
- **Relationships:**
  - `category` → `Category`
- **Ownership Classification:** **Store-owned**
- **Tenant Requirement:** **Mandatory `store` ObjectId**
- **Risk Assessment:**
  - Currently unscoped. Products from all stores would intermingle in public catalog queries.
  - Text search index is global and will search across all stores unless filtered by `store`.
- **Recommendation:**
  - Add `store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", required: true, index: true }`.
  - Add compound indexes: `{ store: 1, isActive: 1 }`, `{ store: 1, category: 1 }`, `{ store: 1, stock: 1 }`.

---

### 3.2 Category (`server/models/Category.js`)
- **Collection Name:** `categories`
- **Current Fields:**
  - `name`: String (required, **unique: true**, trim)
  - `description`: String
  - `image`: String
  - `isActive`: Boolean (default: true)
  - `productCount`: Number (default: 0)
  - `deletedAt`: Date
  - `timestamps`: true (`createdAt`, `updatedAt`)
- **Existing Indexes:**
  - `_id_`: default
  - `name_1`: **UNIQUE INDEX**
- **Relationships:** Referenced by `Product.category`.
- **Ownership Classification:** **Store-owned**
- **Tenant Requirement:** **Mandatory `store` ObjectId**
- **Risk Assessment:**
  - **CRITICAL UNIQUE CONSTRAINT COLLISION:** `name` has a global unique index. In multi-tenant mode, Store A and Store B cannot both create a category named "Antibiotics", "Cardiology", or "Analgesics". Creating Store B's catalog will crash with duplicate key error `E11000`.
- **Recommendation:**
  - Add `store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", required: true, index: true }`.
  - **DROP** global unique index `name_1`.
  - **ADD** compound unique index `{ store: 1, name: 1 }, { unique: true }`.

---

### 3.3 Order (`server/models/Order.js`)
- **Collection Name:** `orders`
- **Current Fields:**
  - `user`: ObjectId (ref: "User", required)
  - `orderNumber`: String (**unique: true**)
  - `items`: Array of subdocuments:
    - `product`: ObjectId (ref: "Product")
    - `quantity`: Number
    - `price`: Number
    - `gst`: Number
    - `total`: Number
  - `shippingAddress`: Subdocument (`companyName`, `contactPerson`, `phone`, `street`, `city`, `state`, `zipCode`, `country`)
  - `paymentMethod`: String (enum: ["COD", "Bank Transfer", "Credit"], default: "COD")
  - `paymentStatus`: String (enum: ["Pending", "Paid", "Failed"], default: "Pending")
  - `subtotal`: Number
  - `gstAmount`: Number
  - `shippingCost`: Number (default: 0)
  - `totalPrice`: Number (required)
  - `status`: String (enum: ["Pending", "Confirmed", "Packed", "Shipped", "Delivered", "Cancelled"], default: "Pending")
  - `trackingNumber`: String
  - `notes`: String
  - `cancelReason`: String
  - `deliveredAt`: Date
  - `cancelledAt`: Date
  - `idempotencyKey`: String
  - `statusHistory`: Array (`status`, `updatedBy` ref User, `timestamp`, `notes`)
  - `timestamps`: true
- **Existing Indexes:**
  - `_id_`: default
  - `orderNumber_1`: **UNIQUE INDEX**
  - `{ idempotencyKey: 1 }`: **SPARSE UNIQUE INDEX**
- **Relationships:**
  - `user` → `User` (Must support `CustomerAccount`)
  - `items.product` → `Product`
  - `statusHistory.updatedBy` → `User`
- **Ownership Classification:** **Store-owned (Store commercial transaction)** & Customer context
- **Tenant Requirement:** **Mandatory `store` ObjectId**
- **Risk Assessment:**
  - `orderNumber` format (`generateOrderNumber.js`) uses random/sequential numbers. Global uniqueness across hundreds of stores will eventually collide or require store prefixes.
  - Sparse unique index on `idempotencyKey` is global.
  - `user` currently references `User` model, but multi-tenant storefront customers authenticate as `CustomerAccount`.
- **Recommendation:**
  - Add `store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", required: true, index: true }`.
  - Add `customer: { type: mongoose.Schema.Types.ObjectId, ref: "CustomerAccount" }` while preserving `user` for historical Padmavati orders.
  - Drop global `idempotencyKey_1` sparse index; create `{ store: 1, idempotencyKey: 1 }, { unique: true, sparse: true }`.
  - Scope `orderNumber` uniqueness to `{ store: 1, orderNumber: 1 }` or enforce prefixing with store slug (e.g. `PAD-ORD-10023`).

---

### 3.4 Cart (`server/models/Cart.js`)
- **Collection Name:** `carts`
- **Current Fields:**
  - `user`: ObjectId (ref: "User", required, **unique: true**)
  - `items`: Array of subdocuments:
    - `product`: ObjectId (ref: "Product")
    - `quantity`: Number (min: 1)
  - `timestamps`: true
- **Existing Indexes:**
  - `_id_`: default
  - `user_1`: **UNIQUE INDEX**
- **Relationships:**
  - `user` → `User`
  - `items.product` → `Product`
- **Ownership Classification:** **Customer-owned within a Store**
- **Tenant Requirement:** **Mandatory `store` ObjectId**
- **Risk Assessment:**
  - **CRITICAL DATA POLLUTION & INTEGRITY HAZARD:** Global `user_1` index restricts each user to exactly one cart in the entire database. If a buyer visits Pharmacy A and Pharmacy B, items from both stores would either merge into one corrupted cart or overwrite each other.
  - Items can currently reference products belonging to any store.
- **Recommendation:**
  - Add `store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", required: true, index: true }`.
  - Drop global `user_1` index.
  - Create compound unique index: `{ store: 1, user: 1 }, { unique: true }`.

---

### 3.5 Wishlist (`server/models/Wishlist.js`)
- **Collection Name:** `wishlists`
- **Current Fields:**
  - `user`: ObjectId (ref: "User", required, **unique: true**)
  - `products`: Array of ObjectId (ref: "Product")
  - `timestamps`: true
- **Existing Indexes:**
  - `_id_`: default
  - `user_1`: **UNIQUE INDEX**
- **Relationships:**
  - `user` → `User`
  - `products` → `Product`
- **Ownership Classification:** **Customer-owned within a Store**
- **Tenant Requirement:** **Mandatory `store` ObjectId**
- **Risk Assessment:**
  - Global `user_1` index limits a customer to one global wishlist across all pharmacies.
- **Recommendation:**
  - Add `store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", required: true, index: true }`.
  - Drop global `user_1` index.
  - Create compound unique index: `{ store: 1, user: 1 }, { unique: true }`.

---

### 3.6 Review (`server/models/Review.js`)
- **Collection Name:** `reviews`
- **Current Fields:**
  - `user`: ObjectId (ref: "User", required)
  - `product`: ObjectId (ref: "Product", required)
  - `rating`: Number (required, min: 1, max: 5)
  - `comment`: String (required, minlength: 10)
  - `isApproved`: Boolean (default: false)
  - `helpfulCount`: Number (default: 0)
  - `timestamps`: true
- **Existing Indexes:**
  - `_id_`: default
  - `{ user: 1, product: 1 }`: **UNIQUE INDEX**
- **Relationships:**
  - `user` → `User`
  - `product` → `Product`
- **Ownership Classification:** **Store-owned asset (Storefront catalog review)**
- **Tenant Requirement:** **Mandatory `store` ObjectId**
- **Risk Assessment:**
  - Moderation endpoint `/api/admin/reviews` lists reviews globally without store filtering. A pharmacy admin can approve or delete reviews belonging to other stores.
- **Recommendation:**
  - Add `store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", required: true, index: true }`.
  - Maintain unique constraint `{ store: 1, user: 1, product: 1 }`.
  - Compound index: `{ store: 1, isApproved: 1, createdAt: -1 }`.

---

### 3.7 InventoryLog (`server/models/InventoryLog.js`)
- **Collection Name:** `inventorylogs`
- **Current Fields:**
  - `product`: ObjectId (ref: "Product", required)
  - `orderId`: ObjectId (ref: "Order")
  - `userId`: ObjectId (ref: "User", required)
  - `source`: String (enum: ["order_placed", "order_cancelled", "admin_adjustment", "product_deactivated", "stock_in"], required)
  - `delta`: Number (required)
  - `stockBefore`: Number (required)
  - `stockAfter`: Number (required)
  - `notes`: String
  - `createdAt`: Date (default: Date.now)
- **Existing Indexes:**
  - `_id_`: default
  - `{ product: 1, createdAt: -1 }`
  - `{ orderId: 1 }`
- **Relationships:**
  - `product` → `Product`
  - `orderId` → `Order`
  - `userId` → `User`
- **Ownership Classification:** **Store-owned immutable audit trail**
- **Tenant Requirement:** **Mandatory `store` ObjectId**
- **Risk Assessment:**
  - Logs lack a direct `store` field. Querying store audit logs or stock shrinkage reports requires slow, expensive population through `Product`.
- **Recommendation:**
  - Add `store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", required: true, index: true }`.
  - Compound index: `{ store: 1, product: 1, createdAt: -1 }`, `{ store: 1, createdAt: -1 }`.

---

### 3.8 IdempotencyKey (`server/models/IdempotencyKey.js`)
- **Collection Name:** `idempotencykeys`
- **Current Fields:**
  - `key`: String (required)
  - `userId`: ObjectId (ref: "User", required)
  - `operation`: String (required)
  - `payloadHash`: String (required)
  - `status`: String (enum: ["processing", "completed", "failed"], default: "processing")
  - `statusCode`: Number
  - `responseBody`: Mixed
  - `expiresAt`: Date (required)
  - `createdAt`: Date
- **Existing Indexes:**
  - `_id_`: default
  - `{ key: 1, userId: 1, operation: 1 }`: **UNIQUE INDEX**
  - `{ expiresAt: 1 }`: **TTL INDEX** (`expireAfterSeconds: 0`)
- **Relationships:** `userId` → `User`
- **Ownership Classification:** **Tenant transaction guard**
- **Tenant Requirement:** **Recommended `store` ObjectId**
- **Risk Assessment:**
  - Low risk due to `userId` scoping, but adding `store` ensures full tenant partitioning.
- **Recommendation:**
  - Add `store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", index: true }`.
  - Compound index: `{ store: 1, key: 1, userId: 1, operation: 1 }, { unique: true }`.

---

### 3.9 User (`server/models/User.js`)
- **Collection Name:** `users`
- **Current Fields:** `name`, `email` (unique), `password`, `role` ("owner", "staff", "customer"), `companyName`, `licenseNumber`, `phone`, `address`, `isEmailVerified`, `emailVerificationToken`, `resetPasswordToken`, `resetPasswordExpire`, `isActive`, `isSuperAdmin`, `lastLogin`, `tokenVersion`, `passwordChangedAt`, timestamps.
- **Ownership Classification:** **Platform-Global Identity**
- **Tenant Requirement:** **NOT APPLICABLE (Global)**
- **Risk Assessment:**
  - Must NOT have a mandatory `store` field. Store association is modeled via `StoreMembership`.
  - Legacy customer accounts in `users` will be mapped to `CustomerAccount` for Padmavati in Stage 2.5.

---

### 3.10 CustomerAccount (`server/models/CustomerAccount.js` — Stage 2.1)
- **Collection Name:** `customeraccounts`
- **Current Fields:** `store` (ref: Store, required), `name`, `email` (normalized), `password`, `phone`, `companyName`, `licenseNumber`, `addresses`, `isActive`, `isEmailVerified`, `tokenVersion`, `lastLogin`, timestamps.
- **Ownership Classification:** **Customer-owned within Store**
- **Tenant Requirement:** **ALREADY TENANT SCOPED** (Compound unique index `{ store: 1, email: 1 }`).

---

### 3.11 Store (`server/models/Store.js` — Stage 2.1)
- **Collection Name:** `stores`
- **Ownership Classification:** **Root Tenant Entity**
- **Tenant Requirement:** **N/A (Root)**

---

### 3.12 StoreMembership (`server/models/StoreMembership.js` — Stage 2.1)
- **Collection Name:** `storememberships`
- **Ownership Classification:** **Tenant Membership Join Model**
- **Tenant Requirement:** **ALREADY TENANT SCOPED** (`{ store: 1, user: 1 }`).

---

### 3.13 PlatformLock (`server/models/PlatformLock.js` — Stage 2.1)
- **Collection Name:** `platformlocks`
- **Ownership Classification:** **Platform-Global Coordination**
- **Tenant Requirement:** **N/A (Platform Global)**

---

## 4. Summary Model Inventory Matrix

| Model Name | Source File | Collection | Ownership | Tenant Req | Key Collision Risks | Action for Stage 2.5 |
|:---|:---|:---|:---:|:---:|:---|:---|
| **Product** | `server/models/Product.js` | `products` | Store-owned | Mandatory | Text search global | Add `store` ObjectId + compound indexes |
| **Category** | `server/models/Category.js` | `categories` | Store-owned | Mandatory | **`name_1` global unique** | Add `store`, drop `name_1`, add `{store, name}` unique |
| **Order** | `server/models/Order.js` | `orders` | Store-owned | Mandatory | `orderNumber_1` global unique | Add `store`, compound `{store, orderNumber}` unique |
| **Cart** | `server/models/Cart.js` | `carts` | Customer/Store | Mandatory | **`user_1` global unique** | Add `store`, drop `user_1`, add `{store, user}` unique |
| **Wishlist** | `server/models/Wishlist.js` | `wishlists` | Customer/Store | Mandatory | **`user_1` global unique** | Add `store`, drop `user_1`, add `{store, user}` unique |
| **Review** | `server/models/Review.js` | `reviews` | Store-owned | Mandatory | Unscoped moderation list | Add `store`, compound index `{store, product, isApproved}` |
| **InventoryLog**| `server/models/InventoryLog.js`| `inventorylogs` | Store-owned | Mandatory | Query via join | Add `store`, compound index `{store, createdAt}` |
| **IdempotencyKey**| `server/models/IdempotencyKey.js`| `idempotencykeys`| Store/Customer | Recommended | None (has userId) | Add optional `store`, compound index |
| **User** | `server/models/User.js` | `users` | Global | N/A | None | Keep global identity; migrate customer records |
| **CustomerAccount**| `server/models/CustomerAccount.js`| `customeraccounts`| Customer/Store| Already Scoped | None | Target model for Padmavati customer migration |
| **Store** | `server/models/Store.js` | `stores` | Root Tenant | N/A | None | Target tenant record (`isTenantOne: true`) |
| **StoreMembership**| `server/models/StoreMembership.js`| `storememberships`| Tenant Join | Already Scoped | None | Preserved |
| **PlatformLock**| `server/models/PlatformLock.js`| `platformlocks`| Platform Global| N/A | None | Preserved |
