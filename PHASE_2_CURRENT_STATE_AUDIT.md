# Phase 2 Current State Audit: Single-Tenant Architecture Baseline (Revised)

**Document Version:** 2.0.0  
**Date:** November 17, 2026  
**Status:** Approved Architectural Inventory on `main`  
**Purpose:** Comprehensive baseline audit of the single-tenant Padmavati Pharma codebase, identifying all multi-tenant migration touchpoints, data ownership boundaries, and isolation leak vectors.

---

## 1. Verified Architecture Findings on `main`

An exhaustive line-by-line inspection of the merged Phase 1 codebase on `main` confirms the following verified architectural realities:

### 1.1 Hardened Foundation (Phase 1 Baseline)
- **Logging & Tracing:** Winston structured JSON logger writing strictly to `stdout`/`stderr` with recursive secret scrubbing (`scrubSecrets.js`) and `X-Request-Id` correlation (`requestId.js`).
- **Validation:** 100% of route inputs validated via centralized `express-validator` middleware returning uniform HTTP 422 errors (`validate.js`).
- **Order & Inventory Integrity:** `orderController.placeOrder` executes within MongoDB replica set transactions with atomic conditional stock deductions (`{ _id, stock: { $gte: quantity }, isActive: true }`), collision-resistant numbering (`generateOrderNumber.js`), append-only inventory auditing (`InventoryLog`), and dual-layer idempotency crash recovery (`idempotency.js`).
- **Session Revocation:** JWTs enforce `tokenVersion` verification against `User.tokenVersion`. Password changes, resets, logouts, and deactivations immediately revoke active sessions.
- **Automated Test Suite:** 9 passing test suites (43 passing tests) covering concurrency, crash recovery, inventory restoration, and auth revocation.

---

## 2. Single-Tenant Limitations & Gaps Audit

### 2.1 Entity Relationship & Schema Audit

| Collection | Model File | Current Key Constraints & Foreign Keys | Multi-Tenant Vulnerability & Gaps |
|---|---|---|---|
| `users` | `server/models/User.js` | `{ email: 1 }` (unique, lowercase)<br>`role`: `enum: ["owner", "staff", "customer"]` | **Global Identity Collision:** Storing `role` directly on `User` means a user has the same role globally. Enforces global uniqueness on email, preventing the confirmed architectural decision: **Separate Customer Accounts Per Pharmacy** (Customer C cannot register at Pharmacy A and Pharmacy B with the same email). |
| `products` | `server/models/Product.js` | `category`: `ref: "Category"`<br>`stock`, `mrp`, `distributorPrice` | **Zero Tenant Scoping:** Lacks `store`. All products share a single global catalog. Stock deductions and price updates affect all pharmacies. |
| `categories` | `server/models/Category.js` | `{ name: 1 }`<br>`productCount`: Number | **Global Namespace:** Categories are shared globally across all pharmacies. Deleting a category checks global active products. |
| `orders` | `server/models/Order.js` | `user`: `ref: "User"`<br>`orderNumber`: unique string<br>`idempotencyKey`: sparse unique | **Global Order Leakage:** Lacks `store`. Admin order endpoints return all orders from all stores. Idempotency keys are global. |
| `carts` | `server/models/Cart.js` | `user`: `ref: "User"`, `{ user: 1, unique: true }` | **Single Global Cart:** Strictly 1 cart per user. A customer adding items from Pharmacy A and Pharmacy B mixes products into a single cart, causing inventory and checkout corruption. |
| `wishlists` | `server/models/Wishlist.js` | `user`: `ref: "User"`, `{ user: 1, unique: true }` | **Single Global Wishlist:** Strictly 1 wishlist per user across all stores. |
| `reviews` | `server/models/Review.js` | `user`: `ref: "User"`, `product`: `ref: "Product"`<br>`{ user: 1, product: 1 }` (unique) | **Lacks Store Context:** Admin review moderation (`getAllReviews`) displays reviews across all stores globally. |
| `inventorylogs`| `server/models/InventoryLog.js` | `product`: `ref: "Product"`, `userId`: `ref: "User"` | **Lacks Store Attribution:** Auditing a store's stock requires joining against `Product`. |
| `idempotencykeys`| `server/models/IdempotencyKey.js`| `{ key: 1, userId: 1, operation: 1 }` (unique) | **Lacks Store Attribution:** Keys are not scoped per store. |

---

## 3. Current API Route Vulnerability Assessment

A line-by-line audit of existing routes reveals severe data leakage vectors if multi-tenancy is introduced without tenant scoping:

### 3.1 Admin Surface (`/api/admin/*`, `/api/orders/admin/*`)
* `GET /api/admin/dashboard` ([adminController.js#L7-L64](file:///c:/Users/userp/OneDrive/Desktop/Projects/pharma-wholesale/server/controllers/adminController.js#L7-L64)):
  - Calls `Product.countDocuments()`, `User.countDocuments()`, `Order.find({}, "totalPrice")`.
  - **Leak:** Exposes total platform revenue, total customer count, and low-stock alerts across all pharmacies.
* `GET /api/admin/users` ([adminController.js#L67-L77](file:///c:/Users/userp/OneDrive/Desktop/Projects/pharma-wholesale/server/controllers/adminController.js#L67-L77)):
  - Calls `User.find(query).select("-password")`.
  - **Leak:** Pharmacy A staff can see customer and staff accounts belonging to Pharmacy B.
* `PUT /api/admin/users/:id/role` ([adminController.js#L81-L109](file:///c:/Users/userp/OneDrive/Desktop/Projects/pharma-wholesale/server/controllers/adminController.js#L81-L109)):
  - Mutates `user.role` globally.
  - **Flaw:** Pharmacy A owner could demote an owner of Pharmacy B or elevate a customer to global owner.
* `GET /api/admin/orders` & `/api/orders/admin/all` ([orderController.js#L354-L370](file:///c:/Users/userp/OneDrive/Desktop/Projects/pharma-wholesale/server/controllers/orderController.js#L354-L370)):
  - Calls `Order.find(query)`.
  - **Leak:** Shows all orders from all pharmacies to any logged-in staff member.
* `GET /api/admin/reports/sales` ([adminController.js#L138-L149](file:///c:/Users/userp/OneDrive/Desktop/Projects/pharma-wholesale/server/controllers/adminController.js#L138-L149)):
  - Aggregates orders globally.
  - **Leak:** Competitor revenue and sales volume exposed.

### 3.2 Catalog & Order Surfaces
* `GET /api/products` ([productController.js#L7-L42](file:///c:/Users/userp/OneDrive/Desktop/Projects/pharma-wholesale/server/controllers/productController.js#L7-L42)):
  - Returns `Product.find(query)`. Storefront displays products belonging to other pharmacies.
* `GET /api/orders/:id` ([orderController.js#L209-L233](file:///c:/Users/userp/OneDrive/Desktop/Projects/pharma-wholesale/server/controllers/orderController.js#L209-L233)):
  - Checks `if (order.user._id.toString() !== req.user._id.toString() && req.user.role === "customer") return res.status(403)`.
  - **IDOR Flaw:** Any staff member (`role !== "customer"`) can view any order in the entire database by ID.

---

## 4. Architectural Decisions to Enforce

Based on user confirmation:
1. **Tenant Fallback Restricted:** Only explicitly allowlisted legacy Padmavati domains (approved Vercel URL, approved Render URL) resolve to Tenant #1. Unknown or arbitrary hosts must be rejected with HTTP 404/400.
2. **Customer Identity Separated Per Pharmacy:** Customers registering at Pharmacy A and Pharmacy B maintain completely distinct accounts, with unique compound constraint `{ store: 1, email: 1 }`.
3. **Padmavati Slug Reserved:** `padmavati` and core system slugs (`admin`, `superadmin`, `api`, `app`, `billing`, `platform`) are permanently reserved against registration.
