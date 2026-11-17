# Multi-Tenant Architecture Specification (Hardened)

**Document Version:** 4.0.0  
**Date:** November 17, 2026  
**Status:** Approved Architecture Plan (No Code Changes Permitted)  
**System:** Padmavati Pharma Multi-Tenant SaaS Engine (Modular Monolith)

---

## 1. High-Level Architecture & Separation of Concerns

The platform operates as a **modular monolith** on a shared MongoDB Atlas cluster, enforcing strict logical isolation through indexed `store` discriminators, dedicated customer accounts per pharmacy (`CustomerAccount`), and membership-based staff authorization (`StoreMembership`).

```
                              INCOMING HTTP TRAFFIC
                                        │
        ┌───────────────────────────────┼───────────────────────────────┐
        │                               │                               │
  Browser Storefront           Custom Domain Storefront         Mobile / API Caller
greenmeds.saasdomain.com          www.citychemists.in           (React Native / Expo)
   Origin / Referer              Origin: citychemists.in        Header: X-Store-Slug
  (Untrusted Hints)             (Untrusted Hints)              (Untrusted Selector)
        │                               │                               │
        └───────────────────────────────┼───────────────────────────────┘
                                        ▼
                  SHARED BACKEND API (padmavati-pharma.onrender.com)
                                        │
                         ┌──────────────┴──────────────┐
                         ▼                             ▼
                 PLATFORM ROUTE?               STOREFRONT / TENANT ROUTE
            (/api/health, /superadmin/*)                │
                         │                             ▼
                         │                   TENANT RESOLUTION
                         │                  (tenantContext.js)
                         │             [Context Selector ONLY —
                         │              Zero Authorization Granted]
                         │                             │
                         │                             ▼
                         │                 Resolves Store & Status
                         │                 Attaches req.store & storeId
                         │                             │
                         │                             ▼
                         │                 AUTHENTICATION PIPELINE
                         │                             │
                         │             ┌───────────────┴───────────────┐
                         │             ▼                               ▼
                         │     CUSTOMER REQUEST                  STAFF REQUEST
                         │     (Customer JWT)                    (Staff User JWT)
                         │     token.type === "customer"         token.type === "staff"
                         │     token.storeId === req.storeId     StoreMembership verified
                         │             │                               │
                         └─────────────┼───────────────────────────────┘
                                       ▼
                         CONTROLLERS & BUSINESS LOGIC
                          (Scoped by req.storeId)
                                       │
                                       ▼
                             SHARED MONGODB CLUSTER
```

---

## 2. API Hostname vs. Storefront Hostname vs. Tenant Identity

A critical security vulnerability in multi-tenant architectures is conflating the **backend API hostname** with a **tenant identity**. In our platform, **the backend API hostname is shared infrastructure, NOT a tenant identifier**.

### 2.1 The Three Host Concepts Defined

| Concept | Concrete Example | Function & Security Boundary |
|---|---|---|
| **1. Shared Backend API Hostname** | `padmavati-pharma.onrender.com` or `api.saasplatform.com` | Shared hosting domain where Node.js/Express runs. **Does NOT belong to any single pharmacy.** Hitting this hostname without tenant context must NEVER default to Padmavati Pharma. |
| **2. Pharmacy Storefront Hostname** | `padmavati.saasplatform.com`<br>`greenmeds.saasplatform.com`<br>`www.citychemists.in` | The client-facing domain where customers browse and shop. Passed to the API via `Origin` or `Referer` headers during CORS browser requests. |
| **3. Resolved Tenant Identity** | `Store._id` (`ObjectId`) & `Store.slug` (`"padmavati"`, `"greenmeds"`) | The verified database identity resolved by `tenantContext.js` and bound to `req.storeId`. |

---

### 2.2 Strict Security Boundary on Tenant Selectors & Hints

> [!CAUTION]
> **Defensive Architecture Axiom:**
> 1. `X-Store-Slug` and `X-Store-Id` are **tenant selectors**, NOT authorization credentials.
> 2. `Origin` and `Referer` headers are **untrusted client hints**, NOT authentication mechanisms (they can be trivially spoofed by curl, Postman, mobile clients, or proxy tools).
> 3. **CORS is a browser policy to protect clients, NOT an authorization or tenant-isolation mechanism.**
> 4. Customer JWT `storeId` must strictly match the resolved tenant (`decoded.storeId === req.storeId.toString()`).
> 5. Staff `StoreMembership` and permissions must be verified independently on every protected operation.
> 6. Super Admin authorization must remain completely independent of tenant context.

#### Secure Tenant Resolution Hierarchy:
1. **Header Override (`X-Store-Slug` / `X-Store-Id`):**
   - High-priority selector for mobile applications (React Native + Expo) and API clients.
   - Example: `X-Store-Slug: padmavati` -> selects context for Store #1.
2. **Browser CORS `Origin` & `Referer` Matching:**
   - Web storefronts transmit `Origin: https://padmavati-pharma-...vercel.app` (selects Tenant #1), `Origin: https://greenmeds.saasplatform.com` (selects GreenMeds), or `Origin: https://www.citychemists.in` (selects verified custom domain).
3. **Path Slug Routing (`/api/stores/:storeSlug/*`):**
   - Supports development environments, preview environments, and webhooks.
4. **Strict Rejection Policy (Fail-Closed):**
   - Direct requests hitting `padmavati-pharma.onrender.com` without `Origin`, without `Referer`, without `X-Store-Slug`, and without a path slug are **rejected with HTTP 400 (Bad Request: "Missing or unresolvable pharmacy tenant identifier")**.
   - Under no circumstances will a shared API hostname automatically identify Padmavati Pharma.

---

## 3. Tenant Suspension Concurrency & MongoDB Snapshot Behavior

### 3.1 MongoDB Transaction Snapshot Isolation Behavior
MongoDB multi-document transactions execute with **Snapshot Isolation (`readConcern: "snapshot"`)**.
- A transaction reads data from a consistent point-in-time snapshot established at its first operation ($T_{\text{snapshot}}$).
- **The Concurrency Reality:** If a Super Admin suspends Store A at timestamp $T_1$, a concurrent order transaction that started at timestamp $T_0$ ($T_0 < T_1$) reads from snapshot $T_0$. Within that snapshot, `Store.status` is still `"active"`.
- Claims of an absolute "zero-second stale window" across distributed transactions without write-locking are physically inaccurate under snapshot semantics.

### 3.2 Concurrency-Safe Suspension Policy & Bounded Guarantees

To prevent in-flight transactions from committing after an account is suspended, the platform enforces the following concurrency model:

```
[ In-Flight Order Transaction ]                      [ Super Admin Suspends Store ]
             │                                                      │
 1. Starts MongoDB Session & Tx                                     │
    Snapshot established at T0                                      │
             │                                                      │
 2. Live Store Read:                                                │
    Store.findById(req.storeId)                                     │
    (reads snapshot state)                                          │
             │                                                      │
             │ ◄────────── T1: Super Admin Commits Suspension ──────┤
             │             Store.findOneAndUpdate(                  │
             │               { _id: storeId },                      │
             │               { $set: { status: "suspended" },       │
             │                 $inc: { version: 1 } }               │
             │             )                                        │
             │                                                      │
 3. Concurrency Lock: Order Tx executes                             │
    atomic conditional touch on Store:                              │
    Store.findOneAndUpdate(                                         │
      { _id: req.storeId, status: "active" },                       │
      { $inc: { orderCount: 1 } },                                  │
      { session }                                                   │
    )                                                               │
             │                                                      │
             ▼                                                      │
   [ Write Conflict / Null Match! ]                                 │
   MongoDB detects Store document was modified                      │
   at T1. Transaction aborts with WriteConflict                      │
   or conditional match failure.                                    │
   Order rolls back completely!                                     │
```

#### Precise Concurrency Guarantees:
1. **Mutating & Financial Operations (Checkout, Order Placement):**
   - Inside the transaction, the order flow executes an atomic conditional mutation on `Store`: `{ _id: req.storeId, status: "active" }`.
   - If a suspension commits concurrently, MongoDB detects a **WriteConflict** on the `Store` document or the conditional match returns null. The transaction **immediately aborts and rolls back**.
   - **Guarantee:** Any order transaction that has not committed prior to the suspension write commit will fail.
2. **Read-Only Catalog Browsing:**
   - Public product queries use the in-memory cache bounded by a **60-second maximum TTL**. Read-only queries have a bounded read-stale window of $\le 60\text{ seconds}$.
3. **Authentication Sessions:**
   - Customer and staff logins verify `Store.status === "active"` directly via database read prior to signing JWTs.

---

## 4. Super Admin Distributed Lock & Emergency Recovery

### 4.1 Distributed Lock Acquisition Strategy
Initial Super Admin provisioning via CLI (`server/scripts/provisionSuperAdmin.js`) uses an atomic distributed lock on the `PlatformLock` collection:

```javascript
// Exact Atomic Lock Acquisition
const lockIdentifier = `${os.hostname()}-${process.pid}-${crypto.randomUUID()}`;
const LEASE_DURATION_MS = 60000; // 60-second lease expiration

const acquiredLock = await PlatformLock.findOneAndUpdate(
  {
    name: "superadmin_bootstrap",
    $or: [
      { lockedAt: { $exists: false } },
      { expiresAt: { $lt: new Date() } }, // Expired lease auto-reclaim
    ],
  },
  {
    $set: {
      name: "superadmin_bootstrap",
      lockedBy: lockIdentifier,
      lockedAt: new Date(),
      expiresAt: new Date(Date.now() + LEASE_DURATION_MS),
    },
  },
  { upsert: true, new: true, rawResult: true }
);

if (!acquiredLock.lastErrorObject?.updatedExisting && !acquiredLock.value) {
  console.error("FATAL: Simultaneous bootstrap attempt rejected. Lock held by another process.");
  process.exit(1);
}
```

#### Safe Release by Lock Owner Only:
```javascript
// Safe Release: Only the process that acquired the lock can release it
await PlatformLock.deleteOne({
  name: "superadmin_bootstrap",
  lockedBy: lockIdentifier,
});
```

### 4.2 Emergency Super Admin Recovery Procedure (Console-Only)
If the primary Super Admin account is compromised, locked, or credentials are lost:
1. **Strict Prohibition:** There is **NO public HTTP endpoint** or API route for password reset or privilege escalation of Super Admin accounts.
2. **Console-Only Recovery Tool:** Recovery requires direct SSH/terminal access to the hosting infrastructure (Render shell or administrative deployment container):
   ```bash
   node server/scripts/emergencyAdminRecovery.js --email="superadmin@padmavatipharma.com"
   ```
3. **Recovery Verification:**
   - The tool verifies that the caller has direct local shell access.
   - Prompts interactively with masked input for a new 16+ character password.
   - Updates `User.password`, increments `tokenVersion` (immediately revoking all existing sessions across all devices), and outputs an immutable audit log to Winston with timestamp, host ID, and administrator email.

---

## 5. Mobile Application Readiness (React Native + Expo)

- Mobile app transmits `X-Store-Slug: <slug>` on every request as a **tenant selector**.
- Customer JWT signed for Store A contains `storeId: "<StoreA_ObjectId>"`.
- Backend asserts `decoded.storeId === req.storeId.toString()`.
- If a user attempts to spoof `X-Store-Slug: storeB` while presenting a Store A token, `protectCustomer` returns **HTTP 401 (Session invalid for this pharmacy)**.
