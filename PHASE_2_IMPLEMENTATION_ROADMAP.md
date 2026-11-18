# Phase 2 Implementation Roadmap & Staged Rollout Plan (Final Corrected)

**Document Version:** 3.0.0  
**Date:** November 17, 2026  
**Status:** Approved Staged Implementation Plan (Awaiting User Authorization Before Execution)  
**Execution Rule:** Small, reviewable, atomic steps. Test verification required after every stage.

---

## 1. Staged Execution Overview

Phase 2 implementation is strictly partitioned into **7 sequential, atomic sub-phases**:

```
┌─────────────────────────────────────────────────────────────┐
│ Stage 2.1: Core Models & Super Admin Provisioning (MERGED)  │
├─────────────────────────────────────────────────────────────┤
│ Stage 2.2: Tenant Context & Resolution Engine (MERGED)      │
├─────────────────────────────────────────────────────────────┤
│ Stage 2.3: Tenant-Aware Authentication & Authorization      │
│            (PLANNING APPROVED — IMPLEMENTATION PENDING)      │
├─────────────────────────────────────────────────────────────┤
│ Stage 2.4: Business Schema Scoping & Preflight Diagnostics  │
├─────────────────────────────────────────────────────────────┤
│ Stage 2.5: Padmavati Tenant #1 Migration & Cutover          │
├─────────────────────────────────────────────────────────────┤
│ Stage 2.6: Tenant Business Query Scoping & HTTP 404 Masking │
├─────────────────────────────────────────────────────────────┤
│ Stage 2.7: Independent Pharmacy Provisioning & Cutover      │
└─────────────────────────────────────────────────────────────┘
```

---

## 2. Stage Breakdown & Verification Gates

### Stage 2.1: Core Models & Hardened Super Admin Bootstrap (COMPLETED & MERGED)
* **Status:** Merged to `main` (`a684d128ebf9e9948b8fe78c7ba0e6c83147b574`).
* **Deliverables:**
  - Created `server/models/Store.js`, `server/models/StoreMembership.js`, `server/models/CustomerAccount.js`, `server/models/PlatformLock.js`.
  - Created hardened CLI bootstrap script `server/scripts/provisionSuperAdmin.js` using interactive masked password prompt, atomic `PlatformLock` concurrency guard, and auditable logging.
  - Unit tests in `server/tests/unit/models.stage2_1.test.js` and `provisionSuperAdmin.test.js`.

---

### Stage 2.2: Shared API Tenant Resolution & Reserved Slug Engine (COMPLETED & MERGED)
* **Status:** Merged to `main` (`bc0208198684a7869b07714ceb83414afee8aa6e`).
* **Deliverables:**
  - Created `server/middleware/tenantContext.js` and `server/utils/tenantResolution.js`.
  - Distinguishes shared API host (`padmavati-pharma.onrender.com`) from storefront domains.
  - Resolves tenant via `X-Store-Slug` / `X-Store-Id` header, `Origin` / `Referer` domain mapping, or path slug.
  - In-memory tenant caching (TTL: 30s) with defensive deep cloning.
  - Tests in `server/tests/unit/tenantResolution.test.js` and `server/tests/integration/tenantContext.test.js`.

---

### Stage 2.3: Tenant-Aware Authentication & Authorization (PLANNING APPROVED)
* **Status:** Planning Approved on November 17, 2026. Implementation pending separate explicit authorization.
* **Deliverables:**
  - Middleware: `protectCustomer`, `protectStaff`, `requirePermission`, `protectSuperAdmin` in `server/middleware/auth.js`.
  - Multi-tenant `loginThrottle.js` keyed by `${storeId}:${email}`.
  - Storefront customer auth: `server/controllers/customerAuthController.js` and `server/routes/customerAuth.js` (`/api/customer/auth/*`).
  - Staff auth: `server/controllers/staffAuthController.js` and `server/routes/staffAuth.js` (`/api/staff/auth/*`).
  - Store staff management: `server/controllers/storeStaffController.js` and `server/routes/storeStaff.js` (`/api/store-admin/*`).
  - Super Admin platform routes: `server/controllers/platformController.js` and `server/routes/platform.js` (`/api/platform/*`).
  - 14-day Padmavati dual-acceptance transition window.
  - 18 adversarial security tests (`server/tests/security/adversarialAuth.test.js`).
* **Security Boundary Principle:**
  > Authentication alone does not establish tenant isolation. Stage 2.3 establishes identity, token claims, and auth middleware. Business queries remain gated until Stage 2.4 schema updates and Stage 2.5 data migration are complete.

---

### Stage 2.4: Business Schema Scoping, Safe Index Replacement & Preflight Diagnostics
* **Prerequisites:** Stage 2.3 merged.
* **Deliverables:**
  - Add optional `store` ObjectId reference to `Product`, `Category`, `Order`, `Cart`, `Wishlist`, `Review`, `InventoryLog`, `IdempotencyKey`.
  - Update `Order.customer`, `Cart.customer`, `Wishlist.customer`, `Review.customer` references to point to `CustomerAccount`.
  - Add compound indexes with `{ background: true }`:
    - `CustomerAccount`: `{ store: 1, email: 1 }` (unique)
    - `Cart`: `{ store: 1, customer: 1 }` (unique)
    - `Wishlist`: `{ store: 1, customer: 1 }` (unique)
    - `Product`: `{ store: 1, isActive: 1 }`, `{ store: 1, category: 1 }`
    - `Order`: `{ store: 1, createdAt: -1 }`, `{ store: 1, orderNumber: 1 }`
  - Implement read-only preflight diagnostics script `server/scripts/preflightDiagnostics.js` (detect duplicate emails, orphaned records).
* **Exit Criteria:** All models load without index collisions; zero regressions on existing test suite.

---

### Stage 2.5: Padmavati Tenant #1 Data Migration & 14-Day Dual-Acceptance Cutover
* **Prerequisites:** Stage 2.4 merged.
* **Deliverables:**
  - Create non-destructive migration script `server/scripts/migrateTenantOne.js`:
    - Provisions Store #1 (`slug: "padmavati"`, `isTenantOne: true`).
    - Provisions `StoreMembership` for existing owner and staff accounts.
    - Migrates customer `User` records to `CustomerAccount`, preserving exact `_id`, email, and bcrypt hash.
    - Backfills `store: tenantOne._id` across all unassociated records.
  - Activate 14-day Padmavati dual-acceptance transition window.
  - Automated migration test `server/tests/integration/migration.tenant1.test.js`.
* **Exit Criteria:** 100% of Padmavati records mapped to Store #1; `Order.customer` populates cleanly; zero orphaned records.

---

### Stage 2.6: Tenant Business Query Scoping & Uniform HTTP 404 Masking
* **Prerequisites:** Stage 2.5 data migration verified.
* **Deliverables:**
  - Enforce `{ store: req.storeId }` across `orderController.js`, `cartController.js`, `productController.js`, `categoryController.js`, `wishlistController.js`, `reviewController.js`, and `adminController.js`.
  - Implement uniform HTTP 404 masking for all cross-tenant resource queries, single lookups, listings, counts, and reports.
  - Mount `requireTenantContext` globally in `server/index.js` for all tenant routes.
  - Implement cross-tenant query isolation test suite.
* **Exit Criteria:** Zero cross-tenant data leakage across all business endpoints; HTTP 404 returned for all foreign IDs.

---

### Stage 2.7: Independent Pharmacy Provisioning & Production Cutover
* **Prerequisites:** Stage 2.6 verified.
* **Deliverables:**
  - Enable self-service or platform-managed provisioning of Pharmacy #2, #3, etc.
  - Custom domain verification and DNS SSL routing.
  - Post-migration cleanup of legacy `User.role === "customer"` records after 14-day transition window expires.
