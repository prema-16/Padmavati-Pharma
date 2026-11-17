# Phase 2 Implementation Roadmap & Staged Rollout Plan (Final Corrected)

**Document Version:** 3.0.0  
**Date:** November 17, 2026  
**Status:** Approved Staged Implementation Plan (Awaiting User Authorization Before Execution)  
**Execution Rule:** Small, reviewable, atomic steps. Test verification required after every stage.

---

## 1. Staged Execution Overview

Phase 2 implementation is strictly partitioned into **8 sequential, atomic sub-phases**.

```
┌─────────────────────────────────────────────────────────────┐
│ Stage 2.1: Models (Store, StoreMembership, CustomerAccount, │
│            PlatformLock) + Hardened Super Admin CLI Tool    │
└──────────────────────────────┬──────────────────────────────┘
                               ▼
┌─────────────────────────────────────────────────────────────┐
│ Stage 2.2: Shared API Tenant Resolution Middleware          │
│            (Origin/Referer/Slug/Header + Reserved Slugs)    │
└──────────────────────────────┬──────────────────────────────┘
                               ▼
┌─────────────────────────────────────────────────────────────┐
│ Stage 2.3: Schema Modifications & Safe Index Sequencing     │
│            (Build in background before dropping legacy)     │
└──────────────────────────────┬──────────────────────────────┘
                               ▼
┌─────────────────────────────────────────────────────────────┐
│ Stage 2.4: Preflight Checks & Padmavati Tenant #1 Migration │
│            (CustomerAccount migration with exact _id match) │
└──────────────────────────────┬──────────────────────────────┘
                               ▼
┌─────────────────────────────────────────────────────────────┐
│ Stage 2.5: Catalog & Inventory Scoping (Products/Categories)│
└──────────────────────────────┬──────────────────────────────┘
                               ▼
┌─────────────────────────────────────────────────────────────┐
│ Stage 2.6: Customer Auth Cutover & Shopping Scoping         │
│            (New Customer JWT, Legacy Token Rejection)       │
└──────────────────────────────┬──────────────────────────────┘
                               ▼
┌─────────────────────────────────────────────────────────────┐
│ Stage 2.7: Order, Checkout & Idempotency Scoping            │
│            (Zero-stale live store status check in tx)       │
└──────────────────────────────┬──────────────────────────────┘
                               ▼
┌─────────────────────────────────────────────────────────────┐
│ Stage 2.8: Pharmacy Admin Portal & Staff Management RBAC    │
└─────────────────────────────────────────────────────────────┘
```

---

## 2. Stage Breakdown & Verification Gates

### Stage 2.1: Core Models & Hardened Super Admin Bootstrap
* **Deliverables:**
  - Create `server/models/Store.js`, `server/models/StoreMembership.js`, `server/models/CustomerAccount.js`, `server/models/PlatformLock.js`.
  - Create hardened CLI bootstrap script `server/scripts/provisionSuperAdmin.js` using interactive masked password prompt, atomic `PlatformLock` concurrency guard, and auditable logging.
  - Unit tests in `server/tests/unit/models.test.js` and `provisionSuperAdmin.test.js`.
* **Exit Criteria:** Models compile, validation tests pass, simultaneous bootstrap race test passes, existing 43 Phase 1 tests pass.

---

### Stage 2.2: Shared API Tenant Resolution & Reserved Slug Engine
* **Deliverables:**
  - Create `server/middleware/tenantContext.js`:
    - Distinguishes shared API host (`padmavati-pharma.onrender.com`) from storefront domains.
    - Resolves tenant via `X-Store-Slug` / `X-Store-Id` header, `Origin` / `Referer` domain mapping, or path slug.
    - Rejects direct unmapped API requests with HTTP 400.
    - Resolves allowlisted legacy Padmavati Vercel domain to Store #1.
    - In-memory tenant caching (TTL: 60s) with live DB checks for mutating operations.
  - Create `server/utils/slugValidator.js` enforcing reserved slug blacklist (`padmavati`, `admin`, `api`, etc.) and NFKC normalization.
* **Exit Criteria:** Unmapped API requests return 400; allowlisted storefront returns Store #1; reserved slugs rejected.

---

### Stage 2.3: Schema Modifications & Safe Index Replacement
* **Deliverables:**
  - Add optional `store` ObjectId reference to `Product`, `Category`, `Order`, `Cart`, `Wishlist`, `Review`, `InventoryLog`, `IdempotencyKey`.
  - Update `Order.customer`, `Cart.customer`, `Wishlist.customer`, `Review.customer` references to point to `CustomerAccount`.
  - Add compound indexes with `{ background: true }`:
    - `CustomerAccount`: `{ store: 1, email: 1 }` (unique)
    - `Cart`: `{ store: 1, customer: 1 }` (unique)
    - `Wishlist`: `{ store: 1, customer: 1 }` (unique)
    - `Product`: `{ store: 1, isActive: 1 }`, `{ store: 1, category: 1 }`
    - `Order`: `{ store: 1, createdAt: -1 }`, `{ store: 1, orderNumber: 1 }`
* **Exit Criteria:** All models load without index collisions; zero regressions on existing test suite.

---

### Stage 2.4: Preflight Diagnostics & Padmavati Tenant #1 Migration
* **Deliverables:**
  - Implement preflight diagnostics (detect duplicate customer emails, orphaned orders/products).
  - Create non-destructive migration script `server/scripts/migrateTenantOne.js`:
    - Provisions Store #1 (`slug: "padmavati"`, `isTenantOne: true`).
    - Provisions `StoreMembership` for existing owner and staff accounts.
    - Migrates customer `User` records to `CustomerAccount`, preserving exact `_id`, email, and bcrypt hash.
    - Backfills `store: tenantOne._id` across all unassociated records.
    - Verifies new background indexes active before dropping legacy single-field indexes.
  - Implement automated migration integration test `server/tests/integration/migration.tenant1.test.js`.
* **Exit Criteria:** 100% of Padmavati records mapped to Store #1; `Order.customer` populates cleanly; zero orphaned records.

---

### Stage 2.5: Catalog & Inventory Scoping
* **Deliverables:**
  - Update `productController.js` and `categoryController.js` to strictly enforce `{ store: req.storeId }`.
  - Update request validators (`product.validators.js`, `category.validators.js`).
  - Implement cross-tenant catalog isolation tests in `server/tests/integration/tenant.catalog.test.js`.
* **Exit Criteria:** Store A cannot read or mutate Store B products or categories.

---

### Stage 2.6: Customer Auth Cutover & Shopping Experience Scoping
* **Deliverables:**
  - Create `server/controllers/customerAuthController.js` and `server/routes/customerAuth.js` (`POST /api/customer/register`, `POST /api/customer/login`, `POST /api/customer/logout`).
  - Enforce rejection of legacy customer JWTs lacking `storeId` or `type: "customer"` with HTTP 401.
  - Restrict `POST /api/auth/login` to staff and superadmin accounts.
  - Update `cartController.js` and `wishlistController.js` to scope to `{ customer: req.customer._id, store: req.storeId }`.
  - Update `reviewController.js` to scope reviews to `req.storeId`.
* **Exit Criteria:** Multi-store customer registration and isolated carts pass 100%; legacy customer tokens rejected.

---

### Stage 2.7: Order, Checkout & Idempotency Scoping
* **Deliverables:**
  - Update `orderController.js:placeOrder`:
    - Asserts all cart items belong to `req.storeId`.
    - **Live Store Status Check:** Step 1 of transaction queries `Store.findById(req.storeId).session(session)` to guarantee zero-stale suspension checks.
    - Creates order with `store: req.storeId` and `customer: req.customer._id`.
    - Records `InventoryLog` with `store: req.storeId`.
    - Scopes `idempotencyKey` check to `store: req.storeId`.
  - Update customer cancellation and admin status updates to enforce `{ store: req.storeId }`.
* **Exit Criteria:** Atomic transaction tests pass with tenant isolation; suspended stores cannot place orders; 0s stale window verified.

---

### Stage 2.8: Pharmacy Admin Portal & Staff Management RBAC
* **Deliverables:**
  - Update `adminController.js`:
    - `getDashboard`: Aggregates metrics strictly for `store: req.storeId`.
    - `getUsers`: Returns customer accounts strictly for `CustomerAccount.find({ store: req.storeId })`.
    - `getSalesReport`: Sums revenue strictly for `req.storeId`.
  - Implement `server/routes/staff.js` for store owners to invite and manage staff memberships.
  - Update `middleware/auth.js` to introduce `requireStoreRole("owner", "admin", "staff")`.
* **Exit Criteria:** Admin metrics are 100% tenant-isolated; staff permissions enforced; negative tests pass.
