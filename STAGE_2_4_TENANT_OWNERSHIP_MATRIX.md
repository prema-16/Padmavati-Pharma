# Stage 2.4 — Tenant Ownership Matrix

**Date:** November 18, 2026  
**Status:** COMPLETE (READ-ONLY AUDIT & PLANNING)  
**Target SaaS Architecture:** Padmavati Pharma Multi-Tenant B2B Wholesale SaaS  
**Base Commit:** `c22dacaea9a0f0c9be0d54a9cabd3182fe215ae4` (`main`)

---

## 1. Ownership Taxonomy Definition

In the multi-tenant architecture, every Mongoose model is classified into one of four architectural ownership tiers. This taxonomy dictates how records are partitioned, indexed, queried, authorized, and cleaned up.

| Ownership Tier | Architectural Definition | Isolation Enforcement | Lifecycle / Cascade Behavior |
| :--- | :--- | :--- | :--- |
| **Tier 1: Store-Owned (Direct Tenant Partition)** | Entity belongs exclusively to a single tenant (`Store`). Cannot exist without a valid `store` foreign key. Must never be visible or queryable outside that store context. | Strict `store: req.storeId` filter applied to all queries and mutations. Compound indexes prefixed with `store: 1`. | Deletion or suspension of a store suspends or cascades to all Tier 1 records. |
| **Tier 2: Customer-Scoped within Store** | Entity is owned by a customer (`CustomerAccount` or legacy `User`) operating inside a specific tenant store. Dual-bound by tenant boundary and actor boundary. | Enforced by compound matching: `{ store: req.storeId, customer: req.customerAccount._id }`. | When a customer account is deactivated in a store, customer-scoped records remain intact for accounting/audit compliance. |
| **Tier 3: Platform-Global** | SaaS-wide entity operating at the root orchestration tier, above tenant boundaries. Visible only to Super Admins or used for global multi-tenant coordination. | Strictly prohibited from being queried directly by tenant-scoped customer or store staff controllers. | Managed exclusively by platform administration or background maintenance workers. |
| **Tier 4: Cross-Boundary / Join Mapping** | Associative mapping linking global identities (`User`) with tenant entities (`Store`), storing localized membership metadata, roles, and granular permissions. | Resolves tenant permissions at authentication time; strictly prevents users from accessing stores where no active membership exists. | Removing membership revokes store access immediately without destroying the underlying global `User` identity. |

---

## 2. Complete Model Ownership Matrix

The following table categorizes all 13 existing models in `server/models/` against the four-tier taxonomy, detailing current state, target tenant schema requirements, and isolation enforcement mechanics.

| # | Model | File Path | Current Ownership State | Target Ownership Tier | Target `store` Field Requirement | Actor / Owner Field | Partitioning Strategy |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | `Product` | `server/models/Product.js` | Global unscoped | **Tier 1: Store-Owned** | `store: { type: ObjectId, ref: 'Store', required: true, index: true }` | N/A (Catalog Item) | Hard partition by `store`. Compound indexing on `{ store: 1, category: 1 }` and `{ store: 1, status: 1 }`. |
| **2** | `Category` | `server/models/Category.js` | Global unscoped (`name` globally unique) | **Tier 1: Store-Owned** | `store: { type: ObjectId, ref: 'Store', required: true, index: true }` | N/A (Taxonomy Node) | Tenant-isolated categories. Unique compound index `{ store: 1, name: 1 }` replacing `name_1`. |
| **3** | `Cart` | `server/models/Cart.js` | User-scoped globally (`user_1` unique) | **Tier 2: Customer-Scoped** | `store: { type: ObjectId, ref: 'Store', required: true, index: true }` | `user` / `customer` (ref: `CustomerAccount`) | Compound isolation `{ store: 1, user: 1 }`. Allows the same customer/user identity to maintain distinct carts across different pharmacy tenants. |
| **4** | `Wishlist` | `server/models/Wishlist.js` | User-scoped globally (`user_1` unique) | **Tier 2: Customer-Scoped** | `store: { type: ObjectId, ref: 'Store', required: true, index: true }` | `user` / `customer` (ref: `CustomerAccount`) | Compound isolation `{ store: 1, user: 1 }`. Eliminates cross-store wishlist collisions. |
| **5** | `Order` | `server/models/Order.js` | Global unscoped (`orderNumber_1` unique) | **Tier 2: Customer-Scoped / Tier 1 Audit** | `store: { type: ObjectId, ref: 'Store', required: true, index: true }` | `user` / `customer` (ref: `CustomerAccount`) | Strict tenant partition. Order sequences store-scoped `{ store: 1, orderNumber: 1 }`. Idempotency key scoped `{ store: 1, idempotencyKey: 1 }`. |
| **6** | `Review` | `server/models/Review.js` | Global product ref (`product_1_user_1` unique) | **Tier 2: Customer-Scoped** | `store: { type: ObjectId, ref: 'Store', required: true, index: true }` | `user` (ref: `CustomerAccount` / `User`) | Direct tenant partition. Ensures reviews only display on store-specific product listings. Index: `{ store: 1, product: 1, user: 1 }`. |
| **7** | `InventoryLog` | `server/models/InventoryLog.js` | Global unscoped | **Tier 1: Store-Owned** | `store: { type: ObjectId, ref: 'Store', required: true, index: true }` | `actor` (ref: `User`) | Immutable audit trail partitioned by store. Index `{ store: 1, product: 1, createdAt: -1 }`. |
| **8** | `IdempotencyKey` | `server/models/IdempotencyKey.js` | Global hash index (`key_1` unique) | **Tier 1: Store-Owned** (or compound) | `store: { type: ObjectId, ref: 'Store', index: true }` | N/A (Request Token) | Request deduplication scoped by tenant `{ store: 1, key: 1 }` with TTL index. |
| **9** | `User` | `server/models/User.js` | Global Staff / Legacy Auth | **Tier 3: Platform-Global** | N/A (Identity record) | Self | Global credential store for staff, store owners, and super admins. Tenant roles mediated via `StoreMembership`. |
| **10** | `CustomerAccount` | `server/models/CustomerAccount.js` | Store-scoped (`store_1_email_1` unique) | **Tier 2: Customer-Scoped** | `store: { type: ObjectId, ref: 'Store', required: true, index: true }` | Self | Tenant-partitioned customer directory. Already implemented in Stage 2.1 & Stage 2.3. |
| **11** | `Store` | `server/models/Store.js` | Platform Tenant Entity | **Tier 3: Platform-Global** | Self (`_id`) | `owner` (ref: `User`) | Root tenant definition record. Implemented in Stage 2.1. |
| **12** | `StoreMembership` | `server/models/StoreMembership.js` | Cross-boundary mapping | **Tier 4: Cross-Boundary** | `store: { type: ObjectId, ref: 'Store', required: true }` | `user: { type: ObjectId, ref: 'User', required: true }` | RBAC link between global `User` and tenant `Store`. Implemented in Stage 2.1 & Stage 2.3. |
| **13** | `PlatformLock` | `server/models/PlatformLock.js` | Global concurrency lock | **Tier 3: Platform-Global** | N/A (Global lock) | `heldBy` | SaaS-wide distributed mutex for critical operations. Implemented in Stage 2.1. |

---

## 3. Detailed Tenant Field Requirements by Model

### 3.1 Tier 1 Models: Store-Owned Catalog & Inventory

#### Product
- **Mongoose Schema Injection:**
  ```javascript
  store: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Store',
    required: true,
    index: true
  }
  ```
- **Referential Invariants:**
  - `store` must match `category.store`.
  - A product cannot be assigned to a category belonging to another tenant.
  - Slug or SKU uniqueness must be evaluated per store, not globally across the platform.

#### Category
- **Mongoose Schema Injection:**
  ```javascript
  store: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Store',
    required: true,
    index: true
  }
  ```
- **Referential Invariants:**
  - `name` is unique within `store` only.
  - Parent categories (if hierarchical categories are introduced in the future) must belong to the exact same `store`.

#### InventoryLog
- **Mongoose Schema Injection:**
  ```javascript
  store: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Store',
    required: true,
    index: true
  }
  ```
- **Referential Invariants:**
  - `product` must be a valid document in the `products` collection where `product.store == inventoryLog.store`.
  - `order` (if present) must be a valid document where `order.store == inventoryLog.store`.

---

### 3.2 Tier 2 Models: Customer Scoped Transactions

#### Cart
- **Mongoose Schema Injection:**
  ```javascript
  store: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Store',
    required: true,
    index: true
  }
  ```
- **Dual Boundary Rule:**
  - A cart document is uniquely owned by `(store, user)`.
  - Every item in `cart.items` has a `product` reference that MUST resolve to a `Product` where `product.store == cart.store`.
  - Attempting to add a product from Store B into a cart for Store A must be rejected at write time with `400 BAD REQUEST: INVALID_TENANT_PRODUCT`.

#### Wishlist
- **Mongoose Schema Injection:**
  ```javascript
  store: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Store',
    required: true,
    index: true
  }
  ```
- **Dual Boundary Rule:**
  - Wishlists are isolated per customer per store.
  - Every product in `wishlist.products` must have `product.store == wishlist.store`.

#### Order
- **Mongoose Schema Injection:**
  ```javascript
  store: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Store',
    required: true,
    index: true
  }
  ```
- **Dual Boundary Rule:**
  - An order represents an immutable financial commitment within a single tenant store.
  - `order.items[].product` must all belong to `order.store`.
  - `order.orderNumber` must be unique within the tenant store `{ store: 1, orderNumber: 1 }`.
  - `order.idempotencyKey` must be unique within the tenant store `{ store: 1, idempotencyKey: 1 }`.

#### Review
- **Mongoose Schema Injection:**
  ```javascript
  store: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Store',
    required: true,
    index: true
  }
  ```
- **Dual Boundary Rule:**
  - Reviews must be scoped to the store hosting the product.
  - Verified purchase status must check whether `user` has an order in `store` containing `product`.

---

### 3.3 Multi-Tenant Identity Model Relationship

The platform maintains two distinct identity pools designed during Stage 2.1 and Stage 2.3:

```
+---------------------------------------------------------------------------------------+
|                                    PLATFORM LEVEL                                     |
|                                                                                       |
|  +---------------------------+               +-------------------------------------+  |
|  |     User (Global)         |               |           Store (Tenant)            |  |
|  | - Staff, Admins, Owners   |               | - Padmavati Pharma (Tenant #1)      |  |
|  | - Super Admins            |               | - Pharmacy B (Tenant #2)            |  |
|  +-------------+-------------+               +------------------+------------------+  |
|                |                                                |                     |
|                |            +-------------------------+         |                     |
|                +----------->|     StoreMembership     |<--------+                     |
|                             | - user + store          |                               |
|                             | - role (owner/admin/...) |                               |
|                             | - permissions []        |                               |
|                             +-------------------------+                               |
+---------------------------------------------------------------------------------------+
|                                  TENANT ISOLATED                                      |
|                                                                                       |
|  +---------------------------+               +-------------------------------------+  |
|  |  CustomerAccount (Tenant) |               |         Business Entities           |  |
|  | - email + store           |-------------->| - Products (store: storeId)         |  |
|  | - drugLicenseNumber       |               | - Categories (store: storeId)       |  |
|  | - verificationStatus      |               | - Orders (store + customer)         |  |
|  +---------------------------+               | - Carts (store + customer)          |  |
|                                              | - Wishlists (store + customer)      |  |
|                                              +-------------------------------------+  |
+---------------------------------------------------------------------------------------+
```

1. **Global Staff & Admin Identity (`User`):** Staff members have a single global login authenticated via `/api/staff/auth/*`. Their capabilities within any specific tenant are dictated solely by their active `StoreMembership`.
2. **Tenant-Specific Customer Identity (`CustomerAccount`):** Wholesale buyers (retail pharmacies, clinics, hospitals) register per tenant store via `/api/customer/auth/*`. Their credentials, verification status (e.g. drug license), and transaction records are isolated to that specific store.

---

## 4. Tenant Field Immutability Policy

To prevent horizontal privilege escalation and data hijacking:
1. **Never Allow Tenant Mutations:** Once created, the `store` field on any Tier 1 or Tier 2 document (`Product`, `Category`, `Cart`, `Wishlist`, `Order`, `InventoryLog`, `Review`) is **strictly immutable**.
2. **Mongoose Immutability Guard:**
   ```javascript
   store: {
     type: mongoose.Schema.Types.ObjectId,
     ref: 'Store',
     required: true,
     immutable: true // Enforced by Mongoose at model level
   }
   ```
3. **Controller Level Protection:**
   Controllers must never accept `store` or `storeId` from `req.body`, `req.query`, or `req.params` to override query scoping. The `store` filter must always be derived from validated server context (`req.storeId` or `req.tenantStore._id`).
