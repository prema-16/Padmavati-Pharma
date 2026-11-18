# Stage 2.3 Multi-Tenant Authentication Risk Register

**Document Version:** 1.0.0  
**Date:** November 17, 2026  
**Status:** Approved Security Risk Register (Planning Only)  
**Security Classification:** Threat Modeling & Mitigating Control Inventory  

---

## 1. Risk Matrix Overview

This register documents specific security, operational, and architectural risks associated with **Phase 2 — Stage 2.3: Tenant-Aware Authentication & Authorization**, along with defensive mitigations, monitoring controls, and contingency procedures.

```text
CRITICAL: High Impact + High Likelihood
HIGH:     High Impact + Medium Likelihood OR Medium Impact + High Likelihood
MEDIUM:   Medium Impact + Medium Likelihood OR Low Impact + High Likelihood
LOW:      Low Impact + Low Likelihood
```

---

## 2. Risk Inventory & Mitigating Controls

### RISK-01: Cross-Tenant Customer Token Replay
- **Threat Vector:** An attacker with a legitimate customer account at Pharmacy A captures their JWT and sends it in the `Authorization: Bearer <token>` header to Pharmacy B's storefront (`X-Store-Slug: pharmacy-b`).
- **Inherent Risk:** **CRITICAL** (Likelihood: High, Impact: Critical)
- **Mitigation Control:**
  1. `CustomerAccount.getSignedCustomerJwtToken()` embeds mandatory claim `storeId: this.store`.
  2. `protectCustomer` middleware performs a mandatory assertion:
     ```javascript
     if (decoded.storeId !== req.storeId.toString()) {
       return res.status(401).json({ success: false, message: "Session invalid for this pharmacy." });
     }
     ```
  3. Fails closed before any controller or database operation executes.
- **Residual Risk:** **LOW**
- **Detection Mechanism:** Log Winston warning with `alert: "CROSS_TENANT_TOKEN_REPLAY"`, capturing `tokenStoreId`, `requestStoreId`, `customerId`, and client IP.
- **Contingency:** Block client IP via rate limiter if repeat offenses occur.

---

### RISK-02: Token Type Confusion & Privilege Escalation
- **Threat Vector:** A customer token is presented to an administrative route (`/api/store-admin/*`), or a staff token is presented to customer checkout (`/api/customer/orders`).
- **Inherent Risk:** **HIGH** (Likelihood: High, Impact: High)
- **Mitigation Control:**
  1. Strict type claim enforcement: Customer tokens have `type: "customer"`; staff tokens have `type: "staff"`; Super Admin tokens have `type: "superadmin"`.
  2. `protectCustomer` explicitly checks `if (decoded.type !== "customer") return 401`.
  3. `protectStaff` explicitly checks `if (decoded.type !== "staff") return 401`.
  4. `protectSuperAdmin` explicitly checks `if (decoded.type !== "superadmin") return 403`.
- **Residual Risk:** **LOW**
- **Detection Mechanism:** Log Winston warning with `alert: "TOKEN_TYPE_MISMATCH"`.

---

### RISK-03: Cross-Tenant IDOR Resource Enumeration
- **Threat Vector:** An authenticated customer or staff member at Store A guesses or brute-forces an Order ID belonging to Store B (`GET /api/orders/:id`). If the server returns `403 Forbidden`, the attacker confirms that the order ID exists in another store.
- **Inherent Risk:** **HIGH** (Likelihood: High, Impact: Medium)
- **Mitigation Control:**
  1. **Anti-Enumeration Masking:** Controllers enforce `{ _id: id, store: req.storeId }`.
  2. If the document is not found within `req.storeId`, the server returns **`HTTP 404 (Not Found)`**, exactly identical to a non-existent ID.
  3. It **never** returns HTTP 403 for missing resources.
- **Residual Risk:** **LOW**
- **Detection Mechanism:** Winston access logging tracks 404 rates per IP.

---

### RISK-04: Cross-Store Login Throttling Denial of Service
- **Threat Vector:** A customer uses the same email (`dr.sharma@gmail.com`) at Store A and Store B. An attacker intentionally fails login 10 times at Store B. In single-tenant mode, this would lock the customer out of Store A as well.
- **Inherent Risk:** **HIGH** (Likelihood: Medium, Impact: High)
- **Mitigation Control:**
  1. `loginThrottle.js` generates composite cache keys: `${req.storeId.toString()}:${normalizedEmail}`.
  2. Failed login counts at Store B have zero effect on Store A's throttle bucket.
- **Residual Risk:** **LOW**
- **Detection Mechanism:** Monitor `loginThrottle` lockouts per store.

---

### RISK-05: Abrupt Session Termination upon Stage 2.3 Deployment
- **Threat Vector:** Deploying multi-tenant authentication immediately invalidates in-flight legacy JWTs that lack `storeId` and `type: "customer"`, logging out all active Padmavati customers simultaneously.
- **Inherent Risk:** **HIGH** (Likelihood: High, Impact: High)
- **Mitigation Control:**
  1. Implement **Approved 14-Day Dual-Acceptance Transition Window** in `protectCustomer`:
     - Legacy tokens accepted **ONLY** for explicitly allowlisted Padmavati Tenant #1 (`req.store.isTenantOne === true`).
     - Strictly validate signature, expiry, active status, and `tokenVersion`.
     - **NEVER** accept legacy tokens for staff or Super Admin authentication.
     - Verify the legacy identity maps to the correct migrated `CustomerAccount` before issuing an upgraded token.
     - Response includes header `X-Session-Migration-Required: true`.
     - Client silently refreshes token on next call to `/api/customer/auth/me`.
     - Fixed 14-day expiry (`TRANSITION_DEADLINE`) with hard cutoff rejecting tokens after the deadline.
     - Frontend session migration support must be implemented and tested before deployment.
- **Residual Risk:** **LOW**
- **Detection Mechanism:** Monitor count of legacy tokens processed in Winston logs with `audit: "LEGACY_TOKEN_TRANSITION_USED"` until count decays to zero.

---

### RISK-06: Unicode Homoglyph & Normalization Injection Attacks
- **Threat Vector:** An attacker registers with visual homoglyphs or full-width characters (e.g. `Ａｄｍｉｎ＠ｐｈａｒｍａ．ｃｏｍ` or Unicode ligature characters) to bypass uniqueness constraints or impersonate other users.
- **Inherent Risk:** **MEDIUM** (Likelihood: Medium, Impact: High)
- **Mitigation Control:**
  1. Strict NFKC normalization in `CustomerAccount.js` schema setter and static helper:
     ```javascript
     function normalizeEmail(val) {
       if (typeof val !== "string") return val;
       return val.trim().toLowerCase().normalize("NFKC");
     }
     ```
  2. Validated against Unicode test cases in Stage 2.1 review remediation.
- **Residual Risk:** **LOW**
- **Detection Mechanism:** Log normalization changes if raw email differs from normalized email.

---

### RISK-07: In-Flight Order Race Condition on Tenant Suspension
- **Threat Vector:** A Super Admin suspends Store A due to non-payment or compliance breach while a customer transaction is in progress. The order could commit after the suspension is recorded.
- **Inherent Risk:** **HIGH** (Likelihood: Low, Impact: High)
- **Mitigation Control:**
  1. Order placement transaction executes an atomic conditional update on the `Store` document:
     ```javascript
     const storeCheck = await Store.findOneAndUpdate(
       { _id: req.storeId, status: "active" },
       { $inc: { orderSequence: 1 } },
       { session, new: true }
     );
     if (!storeCheck) throw new Error("Store is suspended.");
     ```
  2. If the store is suspended concurrently, MongoDB's concurrency controller triggers a WriteConflict or the update returns null, rolling back the transaction completely.
- **Residual Risk:** **LOW**
- **Detection Mechanism:** Transaction abort logged in Winston with `error: "STORE_SUSPENDED_DURING_CHECKOUT"`.

---

### RISK-08: Stale Staff Permissions & Deactivation Bypass
- **Threat Vector:** A pharmacy owner deactivates a rogue staff member's `StoreMembership`, but the staff member uses an unexpired JWT (valid for 1 hour) to continue exporting customer orders.
- **Inherent Risk:** **CRITICAL** (Likelihood: Medium, Impact: Critical)
- **Mitigation Control:**
  1. `protectStaff` performs a live query on `StoreMembership.findOne({ store: req.storeId, user: user._id, status: "active" })` on every authenticated request.
  2. Modifying membership status takes effect **immediately**, blocking access without waiting for JWT expiration.
  3. Deactivating the user globally increments `User.tokenVersion`, revoking all tokens across all stores.
- **Residual Risk:** **LOW**
- **Detection Mechanism:** Log Winston warning when deactivated member attempts request.

---

### RISK-09: Performance Degradation from Per-Request DB Lookups
- **Threat Vector:** Live `StoreMembership` and `CustomerAccount` lookups on every request add database latency under high concurrency.
- **Inherent Risk:** **MEDIUM** (Likelihood: Medium, Impact: Low)
- **Mitigation Control:**
  1. Compound indexed queries:
     - `CustomerAccount`: `{ _id: 1, store: 1 }` (hits primary `_id` and indexed `store`).
     - `StoreMembership`: `{ store: 1, user: 1 }` (covered by unique compound index).
  2. MongoDB wiredTiger engine resolves these indexed lookups in $< 1\text{ms}$.
  3. Optional Redis caching for membership status can be introduced in Phase 3 if platform volume exceeds 10,000 req/sec.
- **Residual Risk:** **LOW**
- **Detection Mechanism:** Express request duration tracked in Morgan / Winston.

---

### RISK-10: Accidental Global Route Exemption in `isPlatformRoute`
- **Threat Vector:** A developer introduces a route like `/api/platform-reports` or sub-router base `/api/store-admin/` which accidentally matches an un-delimited prefix in `isPlatformRoute` and bypasses tenant resolution.
- **Inherent Risk:** **HIGH** (Likelihood: Low, Impact: Critical)
- **Mitigation Control:**
  1. Remediation applied in Stage 2.2: `isPlatformRoute` inspects `req.originalUrl` (normalized without query strings or trailing slashes) and enforces strict slash boundaries:
     ```javascript
     const exemptPrefixes = ["/api/health", "/api/platform", "/api/superadmin"];
     return exemptPrefixes.some(p => pathname === p || pathname.startsWith(`${p}/`));
     ```
  2. Sub-router base paths (where `req.path === "/"`) evaluate to their full original URL (e.g. `/api/store-admin`), preventing accidental exemption.
- **Residual Risk:** **LOW**
- **Detection Mechanism:** Automated integration tests in `tenantContext.test.js` verify negative boundary matches (`/api/platform_fake`, `/api/platforms`).

---

### RISK-11: Premature Business Operation Exposure Before Schema Scoping
- **Threat Vector:** Operating or exposing multi-tenant business routes (orders, products, cart) immediately after authentication is implemented, before underlying schemas have `store` references and collections are migrated.
- **Inherent Risk:** **CRITICAL** (Likelihood: High, Impact: Critical)
- **Mitigation Control:**
  1. Strict Staged Sequencing: Stage 2.3 delivers and tests authentication in isolation.
  2. Tenant-facing business endpoints remain uncoupled from multi-tenant claims until Stage 2.4 (schema scoping) and Stage 2.5 (data migration) are complete.
  3. All business query enforcement (`{ store: req.storeId }`) and uniform HTTP 404 masking is delivered in Stage 2.6.
- **Residual Risk:** **LOW**
- **Detection Mechanism:** Preflight diagnostics and integration gate tests verify schema references exist before business routes mount.
