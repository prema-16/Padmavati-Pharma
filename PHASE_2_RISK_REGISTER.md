# Phase 2 Multi-Tenancy Risk Register & Mitigation Strategy (Hardened)

**Document Version:** 4.0.0  
**Date:** November 17, 2026  
**Status:** Approved Risk Assessment & Control Plan  
**Scope:** Multi-Tenancy Transition, Schema Migration & Customer Account Isolation

---

## 1. Revised Risk Matrix

| Risk ID | Risk Category | Probability | Impact | Severity | Primary Mitigation | Contingency / Rollback |
|---|---|:---:|:---:|:---:|---|---|
| **RSK-01** | Origin / Header Forgery | Medium | Critical | **HIGH** | Treat Origin/Referer/Headers as untrusted context selectors; strictly enforce Customer JWT `storeId` match and staff `StoreMembership` | Reject with 401 on storeId mismatch |
| **RSK-02** | Customer Account Migration Mismatch | Low | Critical | **HIGH** | Preserve exact `_id` (`_id: user._id`), bcrypt hash, and verify populate across Orders, Carts, Wishlists, Reviews | Point-in-time Atlas snapshot restore |
| **RSK-03** | Suspension Snapshot Concurrency | Medium | High | **MEDIUM** | In-flight transactions execute atomic conditional update on `Store` inside transaction to trigger WriteConflict on suspension | Order aborts; 0 stock deducted |
| **RSK-04** | Dual Active Customer Auth Paths | Medium | High | **MEDIUM** | Restrict `/api/auth/login` to staff; reject legacy customer JWTs; introduce `/api/customer/login` | Force re-login with explicit error message |
| **RSK-05** | Super Admin Provisioning Race | Low | High | **MEDIUM** | Atomic `PlatformLock` with unique index, 60s lease, and interactive masked password prompt | Abort process with code 1 if locked |
| **RSK-06** | Index Replacement Lockup | Low | High | **MEDIUM** | Build new compound indexes with `{ background: true }` before dropping legacy indexes | Cancel index build via Atlas console |
| **RSK-07** | IDOR via Direct Object Access | Medium | High | **HIGH** | Enforce `{ _id: id, store: req.storeId }` across 100% of routes; return 404 on mismatch | Automated negative security test suite |
| **RSK-08** | Regulatory / Prescription Risk | Low | Critical | **HIGH** | Prescription dispensing marked **BLOCKED**; strictly unmodifiable in Phase 2 | Dispensing restricted; audit logging enabled |

---

## 2. In-Depth Risk Analysis & Preventative Controls

### RSK-01: Origin / Referer / Header Forgery
* **Threat:** Attacker uses curl or Postman to forge `Origin: https://pharmacy-b.com` or `X-Store-Slug: pharmacy-b` while presenting a Pharmacy A customer JWT or staff JWT, attempting to read or manipulate Pharmacy B's data.
* **Preventive Mitigations:**
  1. Origin, Referer, and headers are treated strictly as **untrusted context selectors**. They grant zero authorization.
  2. `protectCustomer` middleware asserts `decoded.storeId === req.storeId.toString()`. A Pharmacy A token targeting Pharmacy B returns **HTTP 401 (Session invalid for this pharmacy)**.
  3. Staff routes require live verification in `StoreMembership` for `req.storeId`.
  4. CORS is recognized as a client-side browser defense only; all isolation guarantees are enforced at the database query layer.
* **Detective Controls:** Security test cases `FORGE-01` through `FORGE-05`.
* **Rollback Plan:** Immediate rejection of mismatched tokens.

---

### RSK-03: Tenant Suspension Concurrency & Snapshot Bounded Window
* **Threat:** A transaction started at $T_0$ under MongoDB `snapshot` read concern completes checkout after a Super Admin suspends the pharmacy at $T_1$.
* **Preventive Mitigations:**
  1. Inside the transaction, the order flow executes an atomic conditional mutation on `Store`: `{ _id: req.storeId, status: "active" }`.
  2. If a suspension commits concurrently at $T_1$, MongoDB detects a **WriteConflict** on the `Store` document or the conditional match returns null. The transaction **aborts and rolls back completely**.
  3. Bounded read-stale window for public catalog queries is capped at 60 seconds.
* **Detective Controls:** Concurrency test suite `SUSP-CONC-01` through `SUSP-CONC-04`.
* **Rollback Plan:** Fail-closed transaction rollback.

---

### RSK-05: Super Admin CLI Provisioning Race Condition & Plaintext Leaks
* **Threat:** Plaintext passwords passed via CLI arguments are captured in process tables or bash history, or multiple bootstrap processes run simultaneously.
* **Preventive Mitigations:**
  1. Passwords are never accepted via CLI arguments; the script uses an interactive masked prompt via Node.js `readline`.
  2. Atomic `PlatformLock` collection guarantees only one bootstrap process can execute.
  3. Script permanently locks out re-execution once a Super Admin exists.
  4. Separate console-only emergency recovery script (`emergencyAdminRecovery.js`) provides auditable recovery without public HTTP endpoints.
* **Detective Controls:** Unit tests `LOCK-01`, `LOCK-02`, and `LOCK-03`.
* **Rollback Plan:** Abort process; manually inspect `PlatformLock` document.
