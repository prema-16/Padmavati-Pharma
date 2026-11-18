# Stage 2.4 — Relationship Integrity Map & Cross-Tenant Validation

**Date:** November 18, 2026  
**Status:** COMPLETE (READ-ONLY AUDIT & PLANNING)  
**Target SaaS Architecture:** Padmavati Pharma Multi-Tenant B2B Wholesale SaaS  
**Base Commit:** `c22dacaea9a0f0c9be0d54a9cabd3182fe215ae4` (`main`)

---

## 1. Entity Relationship Graph & Tenant Boundary

In a multi-tenant pharmacy SaaS platform, foreign key relationships must never cross tenant boundaries. Every child entity referencing a parent entity must share the exact same `store` foreign key.

```
       [ Store ] (Root Tenant Boundary: storeId)
         |
         +---------------------------------------------------------------+
         |                  |                 |                          |
         v                  v                 v                          v
   [ Category ]       [ Product ]     [ CustomerAccount ]        [ StoreMembership ]
         ^                  |                 |                          |
         |                  |                 |                          v
         +-- (same store) --+                 |                    [ User (Global) ]
                            |                 |
                            v                 v
                       [ Cart ] <-------------+
                       [ Wishlist ] <---------+
                       [ Order ] <------------+
                       [ Review ] <-----------+
                       [ InventoryLog ] <-----+ (actor: User)
```

---

## 2. Foreign Key Cross-Tenant Integrity Audits

### 2.1 Product -> Category Integrity

- **Source Reference:** `Product.category` (`ObjectId`, ref: `'Category'`)
- **Vulnerability Identified in Existing Code:**
  In `productController.js` (`createProduct` and `updateProduct`), the controller accepts `req.body.category` and verifies existence via `Category.findById(category)`.
  **Vulnerability:** Without tenant scoping, an authenticated store admin for Store B can provide the `_id` of a category created by Store A. The product in Store B would then link to Store A's category. If Store A later updates or renames that category, Store B's product taxonomy is mutated or leaked across boundaries.
- **Write-Time Enforcement Rule:**
  Any category assignment must query:
  ```javascript
  const categoryExists = await Category.findOne({
    _id: req.body.category,
    store: req.storeId
  });
  if (!categoryExists) {
    return res.status(400).json({
      success: false,
      message: 'Category not found or does not belong to this store'
    });
  }
  ```
- **Populate Scoping:**
  When querying products with `.populate('category')`, MongoDB populate by default looks up by `_id`. To ensure defense-in-depth:
  ```javascript
  Product.find({ store: req.storeId })
    .populate({
      path: 'category',
      match: { store: req.storeId }
    });
  ```

---

### 2.2 Cart -> Product Integrity (Cart Injection Hazard)

- **Source Reference:** `Cart.items[].product` (`ObjectId`, ref: `'Product'`)
- **Vulnerability Identified in Existing Code:**
  In `cartController.js` (`addToCart`), the controller accepts `req.body.productId` and queries `Product.findById(productId)`.
  **Vulnerability (Cross-Tenant Cart Injection):** A malicious customer interacting with Tenant Store A could submit `productId` of an expensive or restricted medication belonging to Tenant Store B. If added, the cart references Store B's product. When the customer checks out in Store A:
  1. Store A's order records Store B's product.
  2. Stock reduction logic in `orderController.js` would deduct stock from Store B's inventory!
  3. Store A receives payment for goods held in Store B's warehouse.
- **Write-Time Enforcement Rule:**
  Product lookup prior to cart addition must enforce tenant ownership:
  ```javascript
  const product = await Product.findOne({
    _id: productId,
    store: req.storeId,
    status: 'active'
  });
  if (!product) {
    return res.status(404).json({
      success: false,
      message: 'Product not found in this store'
    });
  }
  ```
- **Cart Read Scoping:**
  ```javascript
  Cart.findOne({ store: req.storeId, user: customerId })
    .populate({
      path: 'items.product',
      match: { store: req.storeId }
    });
  ```

---

### 2.3 Order -> Product & InventoryLog Integrity (Stock Depletion Hazard)

- **Source Reference:** `Order.items[].product`, `InventoryLog.product`, `InventoryLog.order`
- **Vulnerability Identified in Existing Code:**
  In `orderController.js` (`createOrder`), the controller reads items from the user's cart or directly from `req.body.items`, loops over each item, fetches `Product.findById(item.product)`, checks stock, calculates subtotal, updates `product.stock`, and creates an `InventoryLog`.
  **Vulnerability:** If any item bypasses cart validation, an order placed on Store A can deplete inventory on Store B, and create an inventory log on Store B referencing Store A's order ID.
- **Write-Time Enforcement Rule:**
  During order creation inside a MongoDB transaction:
  1. Every product in `items` MUST be queried with `{ _id: item.product, store: req.storeId }`.
  2. If any single product is missing or belongs to a different store, the entire transaction is aborted with `400 BAD REQUEST: CROSS_TENANT_ITEM_DETECTED`.
  3. Every `InventoryLog` entry created during the order transaction must explicitly record:
     ```javascript
     await InventoryLog.create([{
       store: req.storeId,
       product: item.product,
       order: order._id,
       change: -item.quantity,
       reason: 'order_placed',
       actor: customerId
     }], { session });
     ```

---

### 2.4 Wishlist -> Product Integrity

- **Source Reference:** `Wishlist.products[]` (`ObjectId`, ref: `'Product'`)
- **Write-Time Enforcement Rule:**
  In `wishlistController.js` (`addToWishlist`):
  ```javascript
  const product = await Product.findOne({
    _id: productId,
    store: req.storeId
  });
  if (!product) {
    return res.status(404).json({
      success: false,
      message: 'Product not found in this store'
    });
  }
  ```

---

### 2.5 Review -> Product Integrity

- **Source Reference:** `Review.product` (`ObjectId`, ref: `'Product'`)
- **Vulnerability Identified in Existing Code:**
  In `reviewController.js` (`createReview`), the review validates product existence with `Product.findById(productId)` and checks if the user has an order containing that product with `Order.findOne({ user: req.user._id, 'items.product': productId })`.
  **Vulnerability:** Without store context, an order from Store A could qualify a user to review a product listed in Store B if the user purchased a product with the same ID or if IDs collide.
- **Write-Time Enforcement Rule:**
  ```javascript
  const product = await Product.findOne({
    _id: productId,
    store: req.storeId
  });
  if (!product) {
    return res.status(404).json({
      success: false,
      message: 'Product not found in this store'
    });
  }

  // Verify verified purchase within the exact same store
  const orderExists = await Order.findOne({
    store: req.storeId,
    user: customerId,
    'items.product': productId,
    orderStatus: 'delivered'
  });
  ```

---

## 3. Referential Integrity Matrix Summary

| Entity Pair | Relationship Field | Cardinality | Cross-Tenant Vulnerability | Write-Time Guard Mechanism | Read-Time Guard Mechanism |
| :--- | :--- | :---: | :--- | :--- | :--- |
| **Product -> Category** | `Product.category` | N : 1 | Product assigned to Category of different store | Query `{ _id: categoryId, store: req.storeId }` prior to save | Populate with `{ match: { store: req.storeId } }` |
| **Cart -> Product** | `Cart.items[].product` | N : M | Cart contains products from other stores | Validate each product matches `req.storeId` before appending | Filter out orphaned/mismatched populated items |
| **Order -> Product** | `Order.items[].product` | N : M | Cross-tenant stock deduction & revenue leakage | Strict atomic transaction verifying all items match `req.storeId` | Scoped find `{ _id: orderId, store: req.storeId }` |
| **Wishlist -> Product** | `Wishlist.products[]` | N : M | Wishlist stores products from foreign stores | Validate product matches `req.storeId` | Populate with `{ match: { store: req.storeId } }` |
| **Review -> Product** | `Review.product` | N : 1 | Reviewing products across stores | Validate product matches `req.storeId` | Scoped query `{ store: req.storeId, product: productId }` |
| **InventoryLog -> Product** | `InventoryLog.product` | N : 1 | Inventory audit trail pollution | Record `store: req.storeId` matching product store | Scoped query `{ store: req.storeId }` |
| **StoreMembership -> Store** | `StoreMembership.store` | N : 1 | Staff privilege escalation into unauthorized stores | Auth middleware validates active membership in `req.storeId` | Read-only during session verification |

---

## 4. Cascading & Orphan Prevention Policy

1. **Category Deletion:**
   - A category cannot be deleted if active products exist in the store referencing that category:
     ```javascript
     const productCount = await Product.countDocuments({
       store: req.storeId,
       category: categoryId
     });
     if (productCount > 0) {
       return res.status(400).json({
         success: false,
         message: `Cannot delete category: ${productCount} active products are assigned to it.`
       });
     }
     ```
2. **Product Deactivation / Soft-Delete:**
   - Products should use soft-deletion (`status: 'inactive'` or `status: 'archived'`) to preserve integrity for historical orders, inventory logs, and customer receipts.
   - Hard deletion of products with existing `Order` or `InventoryLog` records is strictly forbidden.
3. **Store Suspension / Deactivation:**
   - When a tenant store is suspended (`Store.status = 'suspended'`), the tenant resolution middleware halts all incoming requests with `403 STORE_SUSPENDED`.
   - Child records remain intact in the database for legal, tax, and audit compliance.
