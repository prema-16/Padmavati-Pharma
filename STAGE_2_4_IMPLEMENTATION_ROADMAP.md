# Stage 2.4 — Implementation Roadmap (Stage 2.5 & Stage 2.6 Execution Blueprint)

**Date:** November 18, 2026  
**Status:** COMPLETE (READ-ONLY AUDIT & PLANNING)  
**Target SaaS Architecture:** Padmavati Pharma Multi-Tenant B2B Wholesale SaaS  
**Base Commit:** `c22dacaea9a0f0c9be0d54a9cabd3182fe215ae4` (`main`)

---

## 1. Executive Implementation Overview

This roadmap defines the sequential transition from **Stage 2.4** (Audit & Planning) through **Stage 2.5** (Schema & Data Migration Scripts) to **Stage 2.6** (Business Controller Query Scoping).

Adherence to this sequenced roadmap ensures zero data loss for Padmavati Pharma (Tenant #1), zero database corruption, zero downtime, and complete cryptographic and tenant boundary isolation.

```
+---------------------------------------------------------------------------------------+
|  Stage 2.4 (CURRENT)                                                                  |
|  - Complete 9 Planning & Audit Deliverables                                           |
|  - Strictly READ-ONLY (No code changes, no DB writes, no commits)                     |
|  - STATUS: AUDIT COMPLETE — AWAITING REVIEW                                           |
+---------------------------------------------------------------------------------------+
                                           |
                                           v [User Review & Authorization]
+---------------------------------------------------------------------------------------+
|  Stage 2.5: Schema & Data Migration Implementation                                   |
|  - Branch: `phase2-stage2.5-schema-migration`                                         |
|  - Step 1: Inject optional `store` field in models                                   |
|  - Step 2: Implement `migrateToMultiTenant.js` (dry-run, batch backfill, rollback)   |
|  - Step 3: Implement index migration (drop global unique, build compound tenant)     |
|  - Step 4: Write comprehensive unit/integration test suite using in-memory MongoDB   |
|  - Step 5: Verify zero unscoped documents, harden schema (`required: true`)          |
|  - Gate: 100% tests pass -> Post-Fix Review -> Merge to `main`                       |
+---------------------------------------------------------------------------------------+
                                           |
                                           v [User Authorization]
+---------------------------------------------------------------------------------------+
|  Stage 2.6: Business Controller Query Scoping                                         |
|  - Branch: `phase2-stage2.6-controller-scoping`                                       |
|  - Step 1: Mount `requireTenantContext` on all business routes                        |
|  - Step 2: Rewrite `productController` and `categoryController` queries              |
|  - Step 3: Rewrite `cartController` and `wishlistController` queries                 |
|  - Step 4: Rewrite `orderController` (atomic transaction, stock verification)        |
|  - Step 5: Rewrite `adminController` (dashboard, analytics, orders, customers)       |
|  - Step 6: Rewrite `reviewController`                                                |
|  - Step 7: Implement adversarial test suite (10 threat vectors from Threat Model)    |
|  - Gate: Full backend regression pass -> Frontend build pass -> Merge to `main`      |
+---------------------------------------------------------------------------------------+
```

---

## 2. Stage 2.5 Detailed Execution Plan: Schema & Data Migration

### Phase 2.5.1: Schema Field Updates
1. Update `server/models/Product.js`:
   - Add `store: { type: Schema.Types.ObjectId, ref: 'Store', required: false, index: true }`.
2. Update `server/models/Category.js`:
   - Add `store: { type: Schema.Types.ObjectId, ref: 'Store', required: false, index: true }`.
3. Update `server/models/Cart.js`:
   - Add `store: { type: Schema.Types.ObjectId, ref: 'Store', required: false, index: true }`.
4. Update `server/models/Wishlist.js`:
   - Add `store: { type: Schema.Types.ObjectId, ref: 'Store', required: false, index: true }`.
5. Update `server/models/Order.js`:
   - Add `store: { type: Schema.Types.ObjectId, ref: 'Store', required: false, index: true }`.
6. Update `server/models/Review.js`:
   - Add `store: { type: Schema.Types.ObjectId, ref: 'Store', required: false, index: true }`.
7. Update `server/models/InventoryLog.js`:
   - Add `store: { type: Schema.Types.ObjectId, ref: 'Store', required: false, index: true }`.
8. Update `server/models/IdempotencyKey.js`:
   - Add `store: { type: Schema.Types.ObjectId, ref: 'Store', required: false, index: true }`.

### Phase 2.5.2: Migration Script Architecture (`server/scripts/migrateToMultiTenant.js`)
The script must provide three operational modes:
- `--dry-run`: Runs all diagnostic queries, counts records needing migration, identifies orphans, tests index compatibility, and exits with 0 without modifying data.
- `--commit`: Executes Tenant #1 resolution, batch backfill, post-backfill validation, and index migrations inside a managed session.
- `--rollback`: Reverts compound indexes to legacy single-field indexes and unsets the `store` field if emergency rollback is mandated.

### Phase 2.5.3: Automated Migration Testing
Create a dedicated test suite `server/tests/migration/stage2.5_migration.test.js`:
- Simulates legacy single-tenant database state with products, categories, orders, carts, and wishlists lacking `store`.
- Executes `--dry-run` and asserts diagnostic counts.
- Executes `--commit` and asserts:
  - 100% of documents receive `padmavatiStoreId`.
  - Category `name_1` index is replaced with `{ store: 1, name: 1 }`.
  - Cart and Wishlist `user_1` indexes are replaced with `{ store: 1, user: 1 }`.
  - Order `orderNumber_1` index is replaced with `{ store: 1, orderNumber: 1 }`.
  - Another tenant (Tenant #2) can now create identical category names and independent order numbers without collision.
- Executes `--rollback` and asserts clean restoration.

---

## 3. Stage 2.6 Detailed Execution Plan: Controller Scoping

### Phase 2.6.1: Route Mount Scoping (`server/index.js` & route files)
Mount `requireTenantContext` at the root of all business routes:
- `/api/products` -> `requireTenantContext`, `productRoutes`
- `/api/categories` -> `requireTenantContext`, `categoryRoutes`
- `/api/cart` -> `requireTenantContext`, `cartRoutes`
- `/api/wishlist` -> `requireTenantContext`, `wishlistRoutes`
- `/api/orders` -> `requireTenantContext`, `orderRoutes`
- `/api/admin` -> `requireTenantContext`, `adminRoutes`
- `/api/reviews` -> `requireTenantContext`, `reviewRoutes`

### Phase 2.6.2: Controller Scoping Execution
- Refactor all 12 controllers per specifications in `STAGE_2_4_CONTROLLER_TENANT_IMPACT_INVENTORY.md`.
- Replace all unconstrained `Model.findById(id)` with `Model.findOne({ _id: id, store: req.storeId })`.
- Wrap order placement in an atomic transaction verifying product tenant consistency.
- Prepend `$match: { store: req.storeId }` to every aggregation pipeline in `adminController.js`.

### Phase 2.6.3: Adversarial Security Test Suite
Create `server/tests/security/stage2.6_adversarial_scoping.test.js` validating all 10 threat vectors:
1. `SEC-TM-01`: IDOR on orders across stores.
2. `SEC-TM-02`: Cart injection across stores.
3. `SEC-TM-03`: Cross-tenant stock deduction attempt.
4. `SEC-TM-04`: Admin analytics data isolation.
5. `SEC-TM-05`: Cross-store category assignment rejection.
6. `SEC-TM-06`: Customer directory privacy across stores.
7. `SEC-TM-07`: Fake verified review rejection across stores.
8. `SEC-TM-08`: Header override forgery resistance.
9. `SEC-TM-09`: Identical order numbers supported across distinct stores.
10. `SEC-TM-10`: Staff privilege escalation rejection across store contexts.

---

## 4. Definition of Done Checklist

### Stage 2.4 (Current Gate)
- [x] Full audit of all 13 Mongoose models completed.
- [x] 9 planning documents authored and saved to workspace root.
- [x] Zero application code, schemas, or configurations modified.
- [x] Zero database operations or migrations executed.
- [x] Git branch confirmed clean on `main` at commit `c22dacaea9a0f0c9be0d54a9cabd3182fe215ae4`.
- [x] Final Audit Report submitted with status: **AUDIT COMPLETE — AWAITING REVIEW**.

### Stage 2.5 (Upcoming Gate)
- [ ] Dedicated feature branch created: `phase2-stage2.5-schema-migration`.
- [ ] Schema models updated with tenant fields.
- [ ] Migration script with `--dry-run`, `--commit`, and `--rollback` implemented.
- [ ] Migration unit and integration tests passing 100%.
- [ ] Schema fields hardened to `required: true, immutable: true`.

### Stage 2.6 (Subsequent Gate)
- [ ] Dedicated feature branch created: `phase2-stage2.6-controller-scoping`.
- [ ] All 12 controllers scoped to `req.storeId`.
- [ ] All 10 adversarial security tests implemented and passing 100%.
- [ ] Full backend regression suite (all existing suites + new suites) passing 100%.
- [ ] Frontend production build passing.
