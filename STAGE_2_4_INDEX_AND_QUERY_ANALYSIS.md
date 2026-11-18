# Stage 2.4 — Index & Query Analysis

**Date:** November 18, 2026  
**Status:** COMPLETE (READ-ONLY AUDIT & PLANNING)  
**Target SaaS Architecture:** Padmavati Pharma Multi-Tenant B2B Wholesale SaaS  
**Base Commit:** `c22dacaea9a0f0c9be0d54a9cabd3182fe215ae4` (`main`)

---

## 1. Index Architecture & Tenant Scoping Principles

In a shared-database, shared-collection multi-tenant MongoDB architecture, indexes must satisfy three fundamental criteria:
1. **Tenant Uniqueness Partitioning:** Any field that is unique for a store (such as category name, order number, or cart ownership) must be made compound with the tenant identifier (`store`). Global unique indexes break multi-tenancy by blocking different tenants from using identical names or independent numbering schemes.
2. **ESR Rule Compliance (Equality, Sort, Range):** To optimize query performance across millions of documents across hundreds of tenants, query indexes must follow the ESR rule:
   - **Equality:** `store` must always be the first equality field.
   - **Sort:** Any sort order (e.g. `createdAt: -1`, `price: 1`) must follow equality fields.
   - **Range:** Range queries (e.g. `price: { $gte: min, $lte: max }`) must be placed last.
3. **Index-Covered Queries:** Wherever possible, frequently queried attributes should be contained within the index to avoid disk fetch penalties.

---

## 2. Dangerous Global Indexes Audit & Collision Analysis

The following indexes currently exist in the codebase and represent severe architectural hazards if left unmigrated:

### 2.1 Category Name Collision (`name_1`)
- **Current Definition:** `name: { type: String, required: true, unique: true, trim: true }` in `server/models/Category.js`.
- **Generated Index:** `name_1` (unique).
- **Collision Failure Scenario:**
  Padmavati Pharma (Tenant #1) has a category named `"Antibiotics"`. When Pharmacy B (Tenant #2) registers and attempts to create an `"Antibiotics"` category in their store catalog, MongoDB throws `E11000 duplicate key error collection: pharma.categories index: name_1 dup key: { name: "Antibiotics" }`.
- **Architectural Fix:**
  - Drop index `name_1`.
  - Create compound unique index: `{ store: 1, name: 1 }` with collation `{ locale: 'en', strength: 2 }` (case-insensitive).

### 2.2 Cart User Collision (`user_1`)
- **Current Definition:** `user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true }` in `server/models/Cart.js`.
- **Generated Index:** `user_1` (unique).
- **Collision Failure Scenario:**
  A wholesale customer or retailer purchases inventory from Padmavati Pharma, establishing an active cart. If the same user identity shops at another tenant pharmacy on the SaaS platform, attempting to create or fetch their cart in the second store fails or overwrites/merges their shopping cart across both pharmacies.
- **Architectural Fix:**
  - Drop index `user_1`.
  - Create compound unique index: `{ store: 1, user: 1 }`.

### 2.3 Wishlist User Collision (`user_1`)
- **Current Definition:** `user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true }` in `server/models/Wishlist.js`.
- **Generated Index:** `user_1` (unique).
- **Collision Failure Scenario:**
  Identical to the cart collision. A buyer cannot maintain separate wishlists across multiple independent tenant pharmacies.
- **Architectural Fix:**
  - Drop index `user_1`.
  - Create compound unique index: `{ store: 1, user: 1 }`.

### 2.4 Order Number Collision (`orderNumber_1`)
- **Current Definition:** `orderNumber: { type: String, unique: true }` in `server/models/Order.js`.
- **Generated Index:** `orderNumber_1` (unique).
- **Collision Failure Scenario:**
  Both Store A and Store B generate human-readable order numbers (e.g. `ORD-2026-0001` or counter-based sequences). If the index is global, sequence numbers collide across stores.
- **Architectural Fix:**
  - Drop index `orderNumber_1`.
  - Create compound unique index: `{ store: 1, orderNumber: 1 }`.

### 2.5 Order Idempotency Key Collision (`idempotencyKey_1`)
- **Current Definition:** `idempotencyKey: { type: String, sparse: true, unique: true }` in `server/models/Order.js`.
- **Generated Index:** `idempotencyKey_1` (sparse unique).
- **Collision Failure Scenario:**
  If client devices generate simple or timestamp-based idempotency keys, keys can collide across tenants.
- **Architectural Fix:**
  - Drop index `idempotencyKey_1`.
  - Create compound sparse unique index: `{ store: 1, idempotencyKey: 1 }`.

### 2.6 Review Duplicate Key (`product_1_user_1`)
- **Current Definition:** `reviewSchema.index({ product: 1, user: 1 }, { unique: true })` in `server/models/Review.js`.
- **Analysis:**
  Because `product` is unique to a store, `product_1_user_1` technically prevents duplicate reviews on the same product. However, for efficient store-wide review querying and admin moderation, adding `store` enables covered index scans.
- **Architectural Fix:**
  - Replace with: `{ store: 1, product: 1, user: 1 }` (unique).
  - Add query index: `{ store: 1, createdAt: -1 }`.

---

## 3. Comprehensive Model Index Inventory: Current vs. Target

| Model | Current Indexes | Target Multi-Tenant Indexes | Index Purpose | Unique? |
| :--- | :--- | :--- | :--- | :---: |
| **`Category`** | `_id_`<br>`name_1` | `_id_`<br>`{ store: 1, name: 1 }` | Tenant-isolated category uniqueness | YES |
| **`Product`** | `_id_`<br>`name_text_description_text_brand_text` | `_id_`<br>`{ store: 1, category: 1, status: 1 }`<br>`{ store: 1, status: 1, price: 1 }`<br>`{ store: 1, createdAt: -1 }`<br>`{ store: 1, name: 'text', description: 'text', brand: 'text' }` | Store catalog filtering, price range sorting, text search within store | Compound Text |
| **`Cart`** | `_id_`<br>`user_1` | `_id_`<br>`{ store: 1, user: 1 }` | Single cart per customer per store | YES |
| **`Wishlist`** | `_id_`<br>`user_1` | `_id_`<br>`{ store: 1, user: 1 }` | Single wishlist per customer per store | YES |
| **`Order`** | `_id_`<br>`orderNumber_1`<br>`idempotencyKey_1` | `_id_`<br>`{ store: 1, orderNumber: 1 }`<br>`{ store: 1, idempotencyKey: 1 }`<br>`{ store: 1, user: 1, createdAt: -1 }`<br>`{ store: 1, orderStatus: 1, createdAt: -1 }` | Store order sequence, idempotency, customer order history, admin dispatch filtering | YES (orderNumber)<br>SPARSE (idempotency) |
| **`Review`** | `_id_`<br>`product_1_user_1` | `_id_`<br>`{ store: 1, product: 1, user: 1 }`<br>`{ store: 1, rating: 1 }`<br>`{ store: 1, createdAt: -1 }` | Review uniqueness per store item, store rating rollups, admin review moderation | YES |
| **`InventoryLog`** | `_id_` | `_id_`<br>`{ store: 1, product: 1, createdAt: -1 }`<br>`{ store: 1, order: 1 }`<br>`{ store: 1, createdAt: -1 }` | Store audit trails, stock reconciliation, order-level inventory tracing | NO |
| **`IdempotencyKey`**| `_id_`<br>`key_1` (unique)<br>`expiresAt_1` (TTL) | `_id_`<br>`{ store: 1, key: 1 }` (unique)<br>`expiresAt_1` (TTL) | Tenant-partitioned mutation replay prevention | YES |
| **`CustomerAccount`**| `_id_`<br>`{ store: 1, email: 1 }` | `_id_`<br>`{ store: 1, email: 1 }` (unique)<br>`{ store: 1, status: 1 }` | Store customer directory (Already active from Stage 2.1) | YES |
| **`Store`** | `_id_`<br>`slug_1`<br>`customDomain_1` | `_id_`<br>`slug_1` (unique)<br>`customDomain_1` (sparse unique) | Tenant domain resolution (Already active from Stage 2.1) | YES |
| **`StoreMembership`**| `_id_`<br>`{ user: 1, store: 1 }` | `_id_`<br>`{ user: 1, store: 1 }` (unique)<br>`{ store: 1, role: 1 }` | Staff RBAC resolution (Already active from Stage 2.1) | YES |

---

## 4. Query Analysis & Compound ESR Optimizations

### 4.1 Product Catalog Queries (`productController.js`)
- **Query Pattern 1: Store Product Listing with Filters & Pagination**
  ```javascript
  Product.find({
    store: req.storeId,
    status: 'active',
    category: categoryId,
    price: { $gte: minPrice, $lte: maxPrice }
  })
  .sort({ price: 1 })
  .skip(skip)
  .limit(limit);
  ```
  - **Index Applied:** `{ store: 1, category: 1, status: 1, price: 1 }`
  - **ESR Analysis:**
    - Equality: `store`, `category`, `status`
    - Sort / Range: `price`
    - Execution Plan: `IXSCAN` -> Covered fetch -> 0 in-memory sorting.

### 4.2 Compound Text Search Index on Products
MongoDB allows a compound text index where the **prefix keys must be scalar equality fields**:
```javascript
productSchema.index(
  {
    store: 1,
    name: 'text',
    description: 'text',
    brand: 'text'
  },
  {
    weights: { name: 10, brand: 5, description: 1 },
    name: 'store_product_text_search'
  }
);
```
- **Query Formulation:**
  ```javascript
  Product.find({
    store: req.storeId,
    status: 'active',
    $text: { $search: searchQuery }
  });
  ```
- **Performance Impact:** MongoDB restricts the text search scope to the specific `store` partition, preventing full-index traversals across the entire multi-tenant collection.

### 4.3 Order History & Admin Aggregation Queries (`orderController.js`, `adminController.js`)
- **Query Pattern 2: Customer Order History**
  ```javascript
  Order.find({
    store: req.storeId,
    user: customerId
  })
  .sort({ createdAt: -1 });
  ```
  - **Index Applied:** `{ store: 1, user: 1, createdAt: -1 }`
  - **ESR Analysis:** Equality on `store` and `user`, pre-sorted index order on `createdAt: -1`. Zero in-memory sorting overhead.

- **Query Pattern 3: Store Admin Sales Reporting Aggregations**
  ```javascript
  Order.aggregate([
    {
      $match: {
        store: req.storeId,
        orderStatus: { $ne: 'cancelled' },
        createdAt: { $gte: startDate, $lte: endDate }
      }
    },
    {
      $group: {
        _id: null,
        totalRevenue: { $sum: '$totalAmount' },
        orderCount: { $sum: 1 }
      }
    }
  ]);
  ```
  - **Index Applied:** `{ store: 1, orderStatus: 1, createdAt: 1, totalAmount: 1 }`
  - **Performance Impact:** Complete pipeline execution within index scan (`IXSCAN`), avoiding full document loads from disk.
