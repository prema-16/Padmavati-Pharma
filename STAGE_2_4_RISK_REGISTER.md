# Stage 2.4 — Multi-Tenant Migration Risk Register

**Date:** November 18, 2026  
**Status:** COMPLETE (READ-ONLY AUDIT & PLANNING)  
**Target SaaS Architecture:** Padmavati Pharma Multi-Tenant B2B Wholesale SaaS  
**Base Commit:** `c22dacaea9a0f0c9be0d54a9cabd3182fe215ae4` (`main`)

---

## 1. Risk Assessment Framework

Risks are evaluated using standard enterprise risk scoring:
- **Likelihood:** Low (1), Medium (2), High (3)
- **Impact:** Low (1), Medium (2), High (3)
- **Inherent Risk Score:** Likelihood × Impact (1–9). Scores ≥ 6 are classified as **HIGH/CRITICAL**.
- **Residual Risk:** Evaluated after preventive and detective mitigation controls are applied.

---

## 2. Comprehensive Risk Register

| Risk ID | Risk Description | Inherent Risk | Preventive Mitigation Controls | Detective Controls & Fallback Strategy | Residual Risk | Stage & Owner |
| :---: | :--- | :---: | :--- | :--- | :---: | :---: |
| **RISK-01** | **Data Corruption / Loss During Stage 2.5 Backfill:** Script incorrectly mutates or overwrites existing production records when assigning `store: padmavatiStoreId`. | **9 (H×H)** | 1. Mandatory Atlas snapshot before execution.<br>2. Migration queries strictly filter `{ store: { $exists: false } }`.<br>3. Script uses `$set: { store: id }` without touching any other fields. | Dry-run simulation script verifies affected count equals total count. Instant PITR restore if count disparity is detected. | **2 (L×M)** | Stage 2.5 (Migration Specialist) |
| **RISK-02** | **Unique Index Build Failure Due to Dirty Legacy Data:** Compound unique index fails to build due to existing duplicate category names, order numbers, or cart user records. | **6 (M×H)** | 1. Preflight diagnostic checks run dry-run detection before attempting index creation.<br>2. Automated deduplication / cleanup routines for legacy orphaned carts/wishlists. | Pre-index assertion queries check for duplicate keys. If duplicates exist, script halts before dropping old indexes. | **2 (L×M)** | Stage 2.5 (Database Architect) |
| **RISK-03** | **Production Latency Spike During Index Builds:** Building compound indexes on large collections (`products`, `orders`) locks collections or exhausts cluster RAM. | **6 (M×H)** | 1. Build all new indexes with `background: true`.<br>2. Build indexes during verified low-traffic maintenance window.<br>3. Stage index building sequentially across collections rather than simultaneously. | Real-time monitoring of Atlas CPU and memory metrics during index build. Abort index build if operation lag exceeds threshold. | **2 (L×M)** | Stage 2.5 (Infrastructure Engineer) |
| **RISK-04** | **Legacy Customer Disruption at JWT Cutoff:** Existing wholesale customers holding legacy JWTs are rejected when accessing the platform if cutoff occurs prematurely. | **6 (M×H)** | 1. Configurable cutoff deadline implemented in Stage 2.3 (`LEGACY_AUTH_CUTOFF_DATE`).<br>2. Legacy tokens valid for Padmavati Pharma (Tenant #1) until deadline.<br>3. Clear client error messaging prompting re-login. | Log monitoring for `LEGACY_CUSTOMER_CUTOFF_EXPIRED` warnings to assess customer migration rate before hard deadline. | **2 (L×M)** | Stage 2.3 & 2.6 (Auth Engineer) |
| **RISK-05** | **Cross-Tenant Data Leakage from Omitted Controller Scoping:** Developer misses adding `store: req.storeId` to a legacy endpoint or aggregation pipeline in Stage 2.6. | **9 (H×H)** | 1. Stage 2.4 Controller Impact Inventory lists every handler requiring scoping.<br>2. Mandatory adversarial test suite in Stage 2.6 asserting cross-tenant 404/403 for every endpoint.<br>3. Architectural rule prohibiting unscoped `findById` calls. | Automated regression test suite executing cross-tenant requests. Static AST linting rule checking queries for `store` filter. | **2 (L×M)** | Stage 2.6 (Backend Security Lead) |
| **RISK-06** | **Schema Validation Breakage on In-Flight Requests:** Setting `store: { required: true }` in Mongoose models before 100% of documents are backfilled breaks existing read/write operations. | **6 (M×H)** | 1. Two-phase schema release: Phase A adds optional `store` field.<br>2. Data backfill completes and verifies 0 unmigrated records.<br>3. Phase B promotes `store` to `required: true, immutable: true`. | Schema tests asserting validation behavior on partial vs complete documents. | **1 (L×L)** | Stage 2.5 (Mongoose Architect) |
| **RISK-07** | **Cloudinary Media Isolation Confusion:** Product images or drug license documents uploaded to Cloudinary do not reflect tenant directory structure, risking accidental overwrite or unauthorized URL exposure. | **4 (M×M)** | 1. Cloudinary upload utilities configured with tenant folder prefix: `pharma-wholesale/{storeId}/products/`.<br>2. Drug license documents stored with restricted access permissions. | File path assertion tests verifying Cloudinary folder naming conventions. | **2 (L×M)** | Stage 2.6 (Application Engineer) |
| **RISK-08** | **High Concurrency Stock Contention on Popular Items:** Multiple wholesale buyers attempting to order limited antibiotic batches simultaneously trigger transaction write conflicts. | **6 (M×H)** | 1. MongoDB atomic `$inc: { stock: -qty }` with condition `{ stock: { $gte: qty }, store: req.storeId }`.<br>2. Optimistic concurrency with exponential backoff retry logic. | Unit and load tests for race conditions under concurrent checkout requests. | **2 (L×M)** | Stage 2.6 (Backend Architect) |

---

## 3. Risk Mitigation Action Plan

To ensure all high-severity risks remain controlled:
1. **Pre-Migration Gate Verification:** Stage 2.5 cannot be executed until `STAGE_2_4_DATA_MIGRATION_PREFLIGHT_PLAN.md` prerequisites (Atlas PITR backup, Tenant #1 Store ID verification) are formally validated.
2. **Automated Preflight Execution:** Migration scripts must enforce dry-run mode by default, requiring an explicit `--commit` flag to execute live database writes.
3. **Comprehensive Adversarial Regression:** Stage 2.6 cannot be closed until all 10 adversarial security tests defined in `STAGE_2_4_TENANT_THREAT_MODEL.md` pass with 100% success.
