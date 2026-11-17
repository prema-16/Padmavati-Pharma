# Phase 2 Multi-Tenancy Quality Assurance & Testing Strategy (Hardened)

**Document Version:** 4.0.0  
**Date:** November 17, 2026  
**Status:** Approved QA & Test Architecture Plan (No Execution Authorized)  
**Testing Framework:** Jest, Supertest, MongoDB Memory Server (Replica Set 7.0.14)

---

## 1. Quality Objectives & Test Boundaries

The Phase 2 testing framework is designed to verify **strict multi-tenant data isolation**, **independent per-pharmacy customer identities**, **safe API hostname resolution**, and **concurrency-safe suspension integrity**, while preventing regressions in existing Padmavati Pharma workflows.

---

## 2. Detailed Test Specifications

### 2.1 Adversarial Header & Origin Forgery Negative Tests (`tests/integration/tenant.forgery.test.js`)

| Test ID | Test Scenario | Attack Method | Expected Result |
|---|---|---|:---:|
| `FORGE-01` | Forged `X-Store-Slug: pharmacy-b` with Pharmacy A Customer JWT | Client transmits Store B slug with Store A token | **PASS (401)**: "Session invalid for this pharmacy" |
| `FORGE-02` | Forged `Origin: https://pharmacy-b.com` attempting to fetch Pharmacy A customer orders | Direct HTTP client spoofs Origin header | **PASS (401)**: Tenant context and token mismatch |
| `FORGE-03` | Forged `Referer` header spoofing another pharmacy's storefront | Client crafts Referer targeting foreign tenant | **PASS (401)**: Mismatched token rejected |
| `FORGE-04` | Attempting to access Pharmacy B customer profile with Pharmacy A Staff JWT | Staff member of Store A passes Store B customer ID | **PASS (404)**: "Customer not found" |
| `FORGE-05` | Direct API call to shared backend without Origin or Headers | Direct hit to `padmavati-pharma.onrender.com` | **PASS (400)**: "Missing or unresolvable tenant identifier" |

---

### 2.2 Tenant Suspension Concurrency Tests (`tests/integration/tenant.suspensionConcurrency.test.js`)

| Test ID | Test Scenario | Concurrency Condition | Expected Result |
|---|---|---|:---:|
| `SUSP-CONC-01`| Order Creation concurrent with Tenant Suspension | Customer starts checkout at $T_0$; Admin suspends store at $T_1$ | **PASS (403)**: Store mutation detects WriteConflict; order rolls back completely; 0 stock deducted |
| `SUSP-CONC-02`| Stock Deduction concurrent with Tenant Suspension | Product stock update inside order tx during suspension | **PASS (403)**: Transaction aborted; inventory intact |
| `SUSP-CONC-03`| Customer Login concurrent with Tenant Suspension | Customer submits credentials during suspension commit | **PASS (403)**: "This pharmacy account is currently suspended" |
| `SUSP-CONC-04`| Staff Admin Operation concurrent with Suspension | Staff updates order tracking while store is suspended | **PASS (403)**: Admin operation rejected |

---

### 2.3 Super Admin Distributed Lock Tests (`tests/unit/provisionSuperAdmin.test.js`)

| Test ID | Test Scenario | Expected Result |
|---|---|:---:|
| `LOCK-01` | Simultaneous bootstrap processes attempting to acquire lock | **PASS**: Exactly 1 process acquires lock; 2nd process aborts with Exit 1 |
| `LOCK-02` | Safe release: Process attempts to release a lock held by another process | **PASS**: Lock is NOT released (`lockedBy` mismatch) |
| `LOCK-03` | Expired lease auto-reclaim after crash | **PASS**: Stale lock with `expiresAt < now` is atomically reclaimed |

---

### 2.4 Customer Migration & 4-Collection Populate Tests (`tests/integration/migration.tenant1.test.js`)

| Test ID | Test Scenario | Expected Result |
|---|---|:---:|
| `MIG-01` | Preflight duplicate customer email detection after NFKC normalization | **PASS**: Detects casing/whitespace duplicates before index creation |
| `MIG-02` | Post-migration `Order.customer` populate verification | **PASS**: Populates customer `name` and `email` with exact same `_id` |
| `MIG-03` | Post-migration `Cart.customer` populate verification | **PASS**: Populates customer data cleanly |
| `MIG-04` | Post-migration `Wishlist.customer` populate verification | **PASS**: Populates customer data cleanly |
| `MIG-05` | Post-migration `Review.customer` populate verification | **PASS**: Populates customer `name` cleanly |
| `MIG-06` | Background index build verification before dropping legacy indexes | **PASS**: New compound indexes confirmed active via `getIndexes()` |

---

## 3. Test Execution Protocol

In accordance with **Rule 6**, every feature will be verified locally via in-memory replica set:

```bash
# Full Phase 2 test suite execution command
npm test -- --runInBand --testPathPattern="tenant"
```
