# Tenant Isolation & Multi-Tenant Security Plan (Hardened)

**Document Version:** 4.0.0  
**Date:** November 17, 2026  
**Status:** Approved Security Architecture Plan (No Code Changes Permitted)  
**Security Classification:** Strict Tenant Isolation / Zero Trust Multi-Tenancy

---

## 1. Zero Trust Multi-Tenancy & Authorization Boundaries

1. **Selectors vs. Credentials:** `X-Store-Slug`, `X-Store-Id`, `Origin`, and `Referer` are **untrusted client inputs and tenant context selectors**. They grant **zero authorization**. An attacker can forge these headers trivially.
2. **CORS is NOT an Isolation Mechanism:** CORS is purely a browser-side policy to prevent unauthorized cross-origin reads by untrusted web scripts. It provides **zero protection** against direct HTTP clients (curl, Postman, mobile apps, or malicious scripts). Multi-tenant isolation must be enforced exclusively at the database query and authorization layer.
3. **Dual Authentication Surfaces (Strictly Segregated):**
   - **Customer Auth:** Authenticates against `CustomerAccount` for `req.storeId`. JWT must contain:
     ```json
     { "id": "<Customer_ObjectId>", "storeId": "<Store_ObjectId>", "type": "customer", "tokenVersion": 0 }
     ```
     `middleware/auth.js:protectCustomer` strictly asserts: `decoded.type === "customer" && decoded.storeId === req.storeId.toString()`.
   - **Staff Auth:** Authenticates against `User` and validates active `StoreMembership` for `req.storeId`. JWT contains:
     ```json
     { "id": "<User_ObjectId>", "type": "staff", "tokenVersion": 0 }
     ```
     `middleware/auth.js:requireStoreRole` verifies active membership and role in `StoreMembership` for `req.storeId`.
4. **Super Admin Authorization:** Completely decoupled from tenant context. Super Admin access requires `User.isSuperAdmin: true` and is restricted to `/api/superadmin/*` or `/api/platform/*`. A Super Admin calling a pharmacy storefront endpoint is treated like any other user unless explicitly assuming a support session with immutable audit logging.
5. **No Bare ID Queries:** Prohibit `Model.findById(id)` or bare `_id` mutations on tenant-owned collections. All queries must enforce `{ _id: id, store: req.storeId }`.
6. **Masking Error Codes:** When an ID from another tenant is requested, return **HTTP 404 (Not Found)** rather than HTTP 403 (Forbidden) to prevent resource existence enumeration.

---

## 2. Distributed Lock Strategy & Concurrency Protection

### 2.1 Atomic Lock Acquisition on `PlatformLock`
To prevent concurrent race conditions during initial Super Admin provisioning:

```javascript
// Schema Definition: PlatformLock.js
const platformLockSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true },
  lockedBy: { type: String, required: true },
  lockedAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true }, // Lease expiration
});
platformLockSchema.index({ name: 1 }, { unique: true });
```

### 2.2 Acquisition & Release Protocol
1. **Atomic Conditional Acquisition:**
   - Target lock: `{ name: "superadmin_bootstrap" }`.
   - Condition: Lock document does not exist OR `expiresAt < new Date()` (crash recovery lease expiration).
   - Generates unique ownership tag: `lockedBy = `${hostname}-${pid}-${randomUUID()}`.
   - Sets 60-second lease: `expiresAt = new Date(Date.now() + 60000)`.
2. **Safe Release by Lock Owner Only:**
   - `PlatformLock.deleteOne({ name: "superadmin_bootstrap", lockedBy: lockIdentifier })`.
   - A process cannot delete or release a lock acquired by another process.
3. **Crash Recovery:**
   - If the provisioning script terminates unexpectedly (SIGKILL/OOM), the lease expires after 60 seconds, allowing safe re-execution without manual database cleanup.

### 2.3 Emergency Super Admin Account Recovery
- If the only Super Admin account credentials are lost or compromised:
- **Strict Guard:** No public HTTP password-reset or recovery endpoints exist for Super Admin accounts.
- **Local Shell Recovery Tool:** Recovery requires authenticated direct shell access to the host:
  ```bash
  node server/scripts/emergencyAdminRecovery.js --email="superadmin@padmavatipharma.com"
  ```
- Tool requires interactive masked terminal input, updates password, increments `tokenVersion` (revoking all existing active sessions immediately), and logs an auditable entry to Winston.

---

## 3. Concurrency-Safe Tenant Suspension & Snapshot Guarantees

### 3.1 MongoDB Snapshot Isolation Reality
Under MongoDB's `readConcern: "snapshot"`, a transaction reads from a point-in-time snapshot established at its start. If Store A is suspended at $T_1$, an order transaction started at $T_0$ ($T_0 < T_1$) will observe Store A as active in its snapshot unless an explicit write conflict occurs.

### 3.2 Defensive Concurrency Policy for Sensitive Operations
To guarantee in-flight transactions do not commit after a suspension write commits:
1. **Atomic Write Touch inside Order Transaction:**
   - Inside `session.withTransaction(async () => { ... })`, the order placement flow executes:
     ```javascript
     const storeCheck = await Store.findOneAndUpdate(
       { _id: req.storeId, status: "active" },
       { $inc: { orderSequence: 1 } },
       { session, new: true }
     );
     if (!storeCheck) {
       const error = new Error("This pharmacy account is currently suspended.");
       error.statusCode = 403;
       throw error;
     }
     ```
   - If a Super Admin commits a suspension concurrently, MongoDB's concurrency controller detects a **WriteConflict** on the `Store` document or the conditional match returns null. The transaction **aborts and rolls back completely**.
2. **Staff Role Changes & Deactivations:**
   - Staff operations increment `User.tokenVersion` or `StoreMembership.status`, which is checked live on protected staff requests.
3. **Read-Only Operations:**
   - Catalog queries utilize local memory cache with a maximum bound of 60 seconds.

---

## 4. Adversarial Attack Scenarios & Negative Security Proofs

| Attack Scenario | Attacker Payload / Method | Defensive Boundary | Expected Result |
|---|---|---|:---:|
| **Header Spoofing** | Attacker sends `X-Store-Slug: pharmacy-b` with a valid Pharmacy A customer JWT | `protectCustomer` middleware verifies `token.storeId === req.storeId.toString()` | **HTTP 401**: Session invalid for this pharmacy |
| **Origin Spoofing via curl** | Attacker sends `Origin: https://pharmacy-b.com` while requesting `/api/customer/orders` with Pharmacy A token | Context resolves to Pharmacy B; token claims mismatch | **HTTP 401**: Unauthorized |
| **Cross-Tenant IDOR Order Lookup** | Pharmacy A staff calls `GET /api/orders/<PharmacyB_OrderId>` | Query enforces `{ _id: id, store: req.storeId }` | **HTTP 404**: Order not found (Resource masked) |
| **Cross-Tenant Customer Inspection** | Pharmacy A owner calls `GET /api/admin/users/<PharmacyB_CustomerId>` | Query enforces `CustomerAccount.findOne({ _id, store: req.storeId })` | **HTTP 404**: Customer not found |
| **Simultaneous Bootstrap Race** | 2 processes execute `provisionSuperAdmin.js` concurrently | Atomic `PlatformLock` with unique index and conditional lease | Exactly 1 acquires lock; 2nd process aborts with Exit 1 |
| **Order Placement on Suspended Store** | Customer clicks checkout at the exact millisecond Super Admin clicks suspend | Atomic conditional `$inc` on `Store` inside transaction detects WriteConflict | Transaction aborts; 0 stock deducted; HTTP 403 returned |
