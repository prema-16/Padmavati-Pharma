# Stage 2.4 — Controller Tenant Impact Inventory & Stage 2.6 Blueprint

**Date:** November 18, 2026  
**Status:** COMPLETE (READ-ONLY AUDIT & PLANNING)  
**Target SaaS Architecture:** Padmavati Pharma Multi-Tenant B2B Wholesale SaaS  
**Target Implementation Stage:** Phase 2 — Stage 2.6 (Business Controller Query Scoping)  
**Base Commit:** `c22dacaea9a0f0c9be0d54a9cabd3182fe215ae4` (`main`)

---

## 1. Controller Audit Overview

Phase 2 Stage 2.6 will update all business controllers to enforce multi-tenant isolation.
Every query, aggregate, mutation, and lookup must be strictly scoped to `req.storeId`.

This document inventories every business controller, its endpoints, current unpartitioned query logic, required Stage 2.6 changes, and applicable authentication/authorization middleware.

---

## 2. Business Controller Scoping Inventory

### 2.1 `productController.js` (`server/controllers/productController.js`)

| Handler Function | Method & Route | Current Unscoped Logic | Required Multi-Tenant Scoping (Stage 2.6) | Applicable Middleware |
| :--- | :--- | :--- | :--- | :--- |
| `getProducts` | `GET /api/products` | `Product.find(filter)` where filter only contains `category`, `price`, etc. Queries across all tenants globally. | Inject `{ store: req.storeId }` into `filter`. Ensure pagination and counts are scoped. | `requireTenantContext` |
| `getProductById` | `GET /api/products/:id` | `Product.findById(id)` | `Product.findOne({ _id: id, store: req.storeId })`. Return 404 if not found in current store. | `requireTenantContext` |
| `getProductBySlug` | `GET /api/products/slug/:slug`| `Product.findOne({ slug })` | `Product.findOne({ slug: slug, store: req.storeId })`. | `requireTenantContext` |
| `createProduct` | `POST /api/products` | Accepts `req.body.category`. Validates with `Category.findById(category)`. Saves product without `store`. | 1. Validate category: `Category.findOne({ _id: category, store: req.storeId })`<br>2. Set `productData.store = req.storeId`<br>3. Verify uniqueness of slug within store. | `requireTenantContext`<br>`authenticateStaff`<br>`checkPermission('products:create')` |
| `updateProduct` | `PUT /api/products/:id` | `Product.findByIdAndUpdate(id, ...)` | 1. Find product: `Product.findOne({ _id: id, store: req.storeId })`<br>2. If category changing, validate category in `req.storeId`<br>3. Update scoped product. Never mutate `store`. | `requireTenantContext`<br>`authenticateStaff`<br>`checkPermission('products:update')` |
| `deleteProduct` | `DELETE /api/products/:id` | `Product.findByIdAndDelete(id)` | 1. `Product.findOne({ _id: id, store: req.storeId })`<br>2. Check for active orders or inventory logs<br>3. Soft-delete (`status: 'inactive'`) or delete if no references. | `requireTenantContext`<br>`authenticateStaff`<br>`checkPermission('products:delete')` |
| `getFeaturedProducts`| `GET /api/products/featured` | `Product.find({ isFeatured: true })` | `Product.find({ store: req.storeId, isFeatured: true, status: 'active' })`. | `requireTenantContext` |

---

### 2.2 `categoryController.js` (`server/controllers/categoryController.js`)

| Handler Function | Method & Route | Current Unscoped Logic | Required Multi-Tenant Scoping (Stage 2.6) | Applicable Middleware |
| :--- | :--- | :--- | :--- | :--- |
| `getCategories` | `GET /api/categories` | `Category.find()` without filter. Exposes all platform categories. | `Category.find({ store: req.storeId })`. Only return categories for this store. | `requireTenantContext` |
| `getCategoryById`| `GET /api/categories/:id` | `Category.findById(id)` | `Category.findOne({ _id: id, store: req.storeId })`. | `requireTenantContext` |
| `createCategory` | `POST /api/categories` | `new Category({ name, description })`. Relies on global `name_1` index. | 1. Check duplicate: `Category.findOne({ store: req.storeId, name: req.body.name })`<br>2. Create with `store: req.storeId`. | `requireTenantContext`<br>`authenticateStaff`<br>`checkPermission('categories:manage')` |
| `updateCategory` | `PUT /api/categories/:id` | `Category.findByIdAndUpdate(id, ...)` | `Category.findOneAndUpdate({ _id: id, store: req.storeId }, ...)` | `requireTenantContext`<br>`authenticateStaff`<br>`checkPermission('categories:manage')` |
| `deleteCategory` | `DELETE /api/categories/:id`| `Category.findByIdAndDelete(id)` | 1. Verify category in store: `Category.findOne({ _id: id, store: req.storeId })`<br>2. Check active products in store referencing category<br>3. Delete only if product count is 0. | `requireTenantContext`<br>`authenticateStaff`<br>`checkPermission('categories:manage')` |

---

### 2.3 `cartController.js` (`server/controllers/cartController.js`)

| Handler Function | Method & Route | Current Unscoped Logic | Required Multi-Tenant Scoping (Stage 2.6) | Applicable Middleware |
| :--- | :--- | :--- | :--- | :--- |
| `getCart` | `GET /api/cart` | `Cart.findOne({ user: req.user._id })`. | `Cart.findOne({ store: req.storeId, user: customerId })`. Populate items with `{ match: { store: req.storeId } }`. | `requireTenantContext`<br>`authenticateCustomer` |
| `addToCart` | `POST /api/cart` | Checks `Product.findById(productId)` globally. Appends to user's global cart. | 1. Verify product: `Product.findOne({ _id: productId, store: req.storeId, status: 'active' })`<br>2. Upsert cart with `{ store: req.storeId, user: customerId }`. | `requireTenantContext`<br>`authenticateCustomer` |
| `updateCartItem` | `PUT /api/cart/items/:id` | Mutates item in global cart. | Scope cart query by `{ store: req.storeId, user: customerId }`. Verify stock against product in `req.storeId`. | `requireTenantContext`<br>`authenticateCustomer` |
| `removeCartItem` | `DELETE /api/cart/items/:id` | Pulls item from global cart. | Scope cart query by `{ store: req.storeId, user: customerId }`. | `requireTenantContext`<br>`authenticateCustomer` |
| `clearCart` | `DELETE /api/cart` | Deletes or empties global cart. | Clear cart for `{ store: req.storeId, user: customerId }`. | `requireTenantContext`<br>`authenticateCustomer` |

---

### 2.4 `orderController.js` (`server/controllers/orderController.js`)

| Handler Function | Method & Route | Current Unscoped Logic | Required Multi-Tenant Scoping (Stage 2.6) | Applicable Middleware |
| :--- | :--- | :--- | :--- | :--- |
| `createOrder` | `POST /api/orders` | Deducts stock from products found by `Product.findById(id)` globally. Generates global order number. Creates `InventoryLog` without store. | 1. Execute within MongoDB transaction session<br>2. Verify all `items[].product` belong to `req.storeId`<br>3. Scope idempotency check `{ store: req.storeId, idempotencyKey }`<br>4. Generate order number unique to `req.storeId`<br>5. Set `order.store = req.storeId`<br>6. Record `InventoryLog` with `store: req.storeId`. | `requireTenantContext`<br>`authenticateCustomer` |
| `getMyOrders` | `GET /api/orders/my-orders` | `Order.find({ user: req.user._id })`. Exposes orders across all stores. | `Order.find({ store: req.storeId, user: customerId })`. | `requireTenantContext`<br>`authenticateCustomer` |
| `getOrderById` | `GET /api/orders/:id` | `Order.findById(id)`. Customer can view orders if `order.user == req.user._id`. | `Order.findOne({ _id: id, store: req.storeId, user: customerId })`. (Or staff with `orders:view` in `req.storeId`). | `requireTenantContext`<br>`authenticateCustomer` or `authenticateStaff` |
| `cancelOrder` | `POST /api/orders/:id/cancel`| Updates order globally and restores product stock. | Must scope order lookup to `store: req.storeId`. Restores stock and records inventory log with `store: req.storeId`. | `requireTenantContext`<br>`authenticateCustomer` |

---

### 2.5 `adminController.js` (`server/controllers/adminController.js`)

| Handler Function | Method & Route | Current Dangerous Unscoped Logic | Required Multi-Tenant Scoping (Stage 2.6) | Applicable Middleware |
| :--- | :--- | :--- | :--- | :--- |
| `getDashboardStats` | `GET /api/admin/dashboard` | Aggregates `Order.aggregate([])`, `Product.countDocuments()`, `User.countDocuments()` **globally across entire database!** Complete data breach across tenants! | 1. Scope all queries & aggregations to `{ store: req.storeId }`<br>2. Customer count queries `CustomerAccount.countDocuments({ store: req.storeId })`<br>3. Revenue sums only orders where `store: req.storeId`. | `requireTenantContext`<br>`authenticateStaff`<br>`checkPermission('analytics:view')` |
| `getAllOrders` | `GET /api/admin/orders` | `Order.find()` across all tenants. Allows any store admin to inspect competitors' customer orders. | `Order.find({ store: req.storeId, ...filters })`. | `requireTenantContext`<br>`authenticateStaff`<br>`checkPermission('orders:view')` |
| `updateOrderStatus` | `PUT /api/admin/orders/:id` | `Order.findByIdAndUpdate(id, ...)` globally. | `Order.findOneAndUpdate({ _id: id, store: req.storeId }, ...)`. | `requireTenantContext`<br>`authenticateStaff`<br>`checkPermission('orders:update')` |
| `getSalesReport` | `GET /api/admin/reports/sales`| Unscoped aggregation summing revenue across all stores. | Add `$match: { store: req.storeId }` as initial aggregation pipeline stage. | `requireTenantContext`<br>`authenticateStaff`<br>`checkPermission('reports:view')` |
| `getAllCustomers` | `GET /api/admin/customers` | `User.find({ role: 'user' })` globally. Leaks all SaaS platform users. | `CustomerAccount.find({ store: req.storeId })`. Only returns customers registered with this store. | `requireTenantContext`<br>`authenticateStaff`<br>`checkPermission('customers:view')` |
| `getAllReviews` | `GET /api/admin/reviews` | `Review.find()` globally. | `Review.find({ store: req.storeId })`. | `requireTenantContext`<br>`authenticateStaff`<br>`checkPermission('reviews:manage')` |

---

### 2.6 `reviewController.js` & `wishlistController.js`

| Controller & Handler | Route | Current Unscoped Logic | Required Multi-Tenant Scoping (Stage 2.6) | Applicable Middleware |
| :--- | :--- | :--- | :--- | :--- |
| `reviewController.getProductReviews` | `GET /api/reviews/product/:productId` | `Review.find({ product: productId })` | `Review.find({ store: req.storeId, product: productId })`. | `requireTenantContext` |
| `reviewController.createReview` | `POST /api/reviews` | Validates product globally; checks order globally. | Validate product in `req.storeId`; check order in `req.storeId`; save with `store: req.storeId`. | `requireTenantContext`<br>`authenticateCustomer` |
| `wishlistController.getWishlist` | `GET /api/wishlist` | `Wishlist.findOne({ user: req.user._id })` | `Wishlist.findOne({ store: req.storeId, user: customerId })`. | `requireTenantContext`<br>`authenticateCustomer` |
| `wishlistController.addToWishlist` | `POST /api/wishlist` | `Product.findById(productId)` globally. | Validate product in `req.storeId`; upsert wishlist with `{ store: req.storeId, user: customerId }`. | `requireTenantContext`<br>`authenticateCustomer` |

---

## 3. Middleware Pipeline Standard for Stage 2.6

In Stage 2.6, all business route files will adopt the standard layered security pipeline:

```
[ Request Inbound ]
       |
       v
[ Step 1: requireTenantContext ]
  - Resolves req.tenantStore & req.storeId via Hostname / Subdomain / Header / Path
  - Rejects missing or inactive store with 400 or 403
       |
       +---------------------------------------+
       | (Customer Route)                      | (Staff / Admin Route)
       v                                       v
[ Step 2A: authenticateCustomer ]       [ Step 2B: authenticateStaff ]
  - Validates customer JWT                - Validates staff JWT
  - Enforces req.customerAccount.store    - Loads StoreMembership for req.storeId
    === req.storeId                       - Enforces active status
       |                                       |
       |                                       v
       |                                [ Step 3B: checkPermission(perm) ]
       |                                  - Enforces specific RBAC permission
       |                                  - Checks role & permissions[]
       v                                       v
[ Step 3: Controller Execution with Enforced `store: req.storeId` Scoping ]
```
