# Legacy Authentication Migration & Transition Plan

**Document Version:** 2.0.0  
**Date:** November 17, 2026  
**Status:** ARCHITECTURALLY APPROVED (Planning Only — Implementation NOT Authorized)  
**Target Tenant:** Padmavati Wholesale Pharma (Tenant #1)  
**Security Classification:** Non-Destructive Credential Migration & Session Continuity  

---

## 1. Architectural Authorization & Status
The architectural decisions in this document were **APPROVED** by the system operator on November 17, 2026, subject to explicit mandatory security conditions recorded in Section 3.

> [!IMPORTANT]
> **Planning Approval vs. Implementation Approval:**  
> This migration plan represents an approved architectural design. **Implementation is NOT authorized.** No database modifications, migrations, or application code changes may occur until separate, explicit implementation authorization is granted.

---

## 2. Migration Challenge & Non-Negotiable Guarantees

The transition from a single-tenant architecture to a multi-tenant platform must safeguard real customers, active sessions, and historical transactions:

### Non-Negotiable Guarantees:
1. **Zero Credential Loss:** Every customer password hash (`bcrypt` 12 rounds) must be transferred bit-for-bit. No customer will be forced to reset their password.
2. **Exact `ObjectId` Preservation:** Every customer document in `CustomerAccount` will receive the exact same 24-character hexadecimal `_id` held in the legacy `User` collection.
3. **Historical Data Integrity:** All existing `Order`, `Cart`, `Wishlist`, `Review`, `IdempotencyKey`, and `InventoryLog` records referencing `user: ObjectId` remain valid because the customer's identifier does not change.
4. **Session Continuity (Zero Abrupt Logouts):** A graceful dual-acceptance transition window will allow customers with in-flight legacy JWTs to continue transacting on Padmavati Tenant #1 without being logged out.
5. **Idempotent & Reversible:** The migration script can be run multiple times safely. Rollback to the legacy authentication state can be executed in under 60 seconds.

---

## 3. Approved Decision 1: Dual-Acceptance Transition Window

The operator approved a **14-day dual-acceptance transition window** subject to the following eight mandatory security conditions:

```mermaid
flowchart TD
    Req["Incoming Request with Bearer Token"] --> V_SIG["1. Verify JWT Signature & Expiry"]
    V_SIG -->|Invalid| R401["HTTP 401 Unauthorized"]
    V_SIG -->|Valid| CHK_TYPE{"Has type: 'customer' claim?"}

    CHK_TYPE -->|Yes| MT_FLOW["Standard Multi-Tenant Flow\nAssert token.storeId == req.storeId"]
    CHK_TYPE -->|No (Legacy)| CHK_T1{"Is Store Padmavati Tenant #1?\n(req.store.isTenantOne == true)"}

    CHK_T1 -->|No| R_REJECT["HTTP 401: Legacy tokens strictly rejected on non-Padmavati stores"]
    CHK_T1 -->|Yes| CHK_ROLE{"token.role == 'customer'?"}

    CHK_ROLE -->|No (Staff/SuperAdmin)| R_STAFF["HTTP 401: Legacy staff/superadmin tokens NEVER accepted"]
    CHK_ROLE -->|Yes| CHK_EXP{"Is within 14-day cutoff?\n(now < TRANSITION_DEADLINE)"}

    CHK_EXP -->|No (Expired)| R_DEADLINE["HTTP 401: Transition window closed. Please log in."]
    CHK_EXP -->|Yes| VER_MAP["Verify legacy user maps to\nmigrated CustomerAccount"]

    VER_MAP -->|Found & Active| UPGRADE["Allow Request + Emit Header\nX-Session-Migration-Required: true"]
    VER_MAP -->|NotFound/Deactivated| R401
```

### Mandatory Approved Conditions:
1. **Padmavati Tenant #1 Only:** Legacy tokens are accepted **strictly** when `req.store.isTenantOne === true`. Any request to another pharmacy tenant with a legacy token is rejected immediately with HTTP 401.
2. **Strict Cryptographic Validation:** Verify JWT signature (`process.env.JWT_SECRET`), expiration date, `isActive === true`, and `tokenVersion` matching `User.tokenVersion`.
3. **Never Accept Legacy Staff/Admin Tokens:** Legacy tokens with `role: "owner"`, `role: "staff"`, or `role: "admin"` are **strictly forbidden** from using the legacy customer fallback. Staff and Super Admins must authenticate via the new multi-tenant staff/platform endpoints.
4. **Identity Mapping Verification:** Before issuing an upgraded token or granting access, the middleware must query `CustomerAccount.findOne({ _id: decoded.id, store: req.storeId })` to verify that the account was properly migrated and is active.
5. **Rate Limiting & Audit Logging:** Legacy token usage is rate-limited via `loginThrottle` and logged in Winston with `audit: "LEGACY_TOKEN_TRANSITION_USED"`.
6. **Fixed 14-Day Expiry:** The transition period has a hardcoded deadline timestamp (`TRANSITION_DEADLINE = CUTOVER_TIMESTAMP + 14 * 86400000`). It cannot be automatically extended.
7. **Hard Cutoff Enforcement:** Any legacy token received after the 14-day deadline is rejected with HTTP 401 `LEGACY_SESSION_EXPIRED`.
8. **Frontend Readiness Gate:** Frontend session migration support (Axios interceptor capturing `X-Session-Migration-Required: true` and storing `upgradedToken`) must be implemented and tested in staging before the cutover is triggered in production.

---

## 4. Customer Identity Migration Strategy

### 4.1 The Exact `_id` Mapping Principle
In MongoDB, `_id` is an immutable primary key assigned at document creation. Overriding default generation preserves exact document linkage:

```javascript
// Migration Record Creation Logic
const customerAccountData = {
  _id: legacyUser._id, // Exact ObjectId preserved!
  store: padmavatiStoreId, // Explicitly bound to Tenant #1
  name: legacyUser.name,
  email: legacyUser.email.trim().toLowerCase().normalize("NFKC"),
  password: legacyUser.password, // Raw bcrypt hash transferred unmodified
  companyName: legacyUser.companyName,
  licenseNumber: legacyUser.licenseNumber,
  phone: legacyUser.phone,
  addresses: legacyUser.address ? [
    {
      street: legacyUser.address.street || "Main Street",
      city: legacyUser.address.city || "Mumbai",
      state: legacyUser.address.state || "Maharashtra",
      zipCode: legacyUser.address.zipCode || "400001",
      country: legacyUser.address.country || "India",
      isDefault: true,
    }
  ] : [],
  isActive: legacyUser.isActive,
  isEmailVerified: legacyUser.isEmailVerified,
  tokenVersion: legacyUser.tokenVersion || 0,
  lastLogin: legacyUser.lastLogin,
  createdAt: legacyUser.createdAt,
  updatedAt: legacyUser.updatedAt,
};
```

Because `_id` remains identical, all historical foreign key references (`Order.user`, `Cart.user`, `Wishlist.user`, `Review.user`, `InventoryLog.userId`, `IdempotencyKey.userId`) remain completely intact.

---

## 5. Five-Stage Non-Destructive Migration Protocol

```mermaid
flowchart TD
    S1["Stage 1: Preflight Diagnostics & Data Sanity Check"]
    S2["Stage 2: Provision Store #1 & Store Memberships"]
    S3["Stage 3: Customer Credential Copy (User -> CustomerAccount)"]
    S4["Stage 4: Verification & Automated Reconciliation"]
    S5["Stage 5: Dual-Acceptance Middleware Cutover"]
    S6["Stage 6: Deprecation & Post-Migration Lockdown"]

    S1 -->|Diagnostics Clean| S2
    S2 --> S3
    S3 --> S4
    S4 -->|100% Match Verified| S5
    S5 -->|Fixed 14 Days| S6
```

### Stage 1: Preflight Diagnostics
- Checks for duplicate emails within Padmavati customer accounts.
- Identifies invalid or malformed email strings.
- Verifies that no existing customer holds `role: "owner"` or `role: "staff"`.
- Validates database connectivity, replica set health, and index status.
- **Fail Condition:** If any duplicate customer email or data corruption is detected, preflight aborts with a diagnostic report.

### Stage 2: Store #1 & Membership Provisioning
- Atomically provisions Padmavati Tenant #1 (`slug: "padmavati"`, `isTenantOne: true`).
- Locates existing `User` documents with `role: "owner"` and `role: "staff"`.
- Creates `StoreMembership` documents linking them to Store #1 with `role: "owner"` and all 9 permissions.

### Stage 3: Customer Credential Copy
- Runs a streaming cursor over `User.find({ role: "customer" })`.
- For each record, creates a corresponding `CustomerAccount` document using bulk operations (`bulkWrite` with `ordered: false`).
- Does **NOT** delete or modify the original `User` document.
- Preserves raw `password` hash without triggering Mongoose `pre("save")` re-hashing by using `CustomerAccount.collection.bulkWrite`.

### Stage 4: Verification & Reconciliation
- **Count Check:** `User.countDocuments({ role: "customer" }) === CustomerAccount.countDocuments({ store: storeOne._id })`.
- **Spot Check:** Random sampling of 50 accounts testing `customer.matchPassword(knownPassword)` against test fixtures.
- **Email Normalization Check:** Verifies that all migrated emails match NFKC lowercase format.

### Stage 5: Dual-Acceptance Cutover
- Enable `FEATURE_LEGACY_AUTH_FALLBACK=true` and set `TRANSITION_DEADLINE = Date.now() + 14 * 86400000`.
- Monitor login error rates and session upgrade header adoption in Winston logs.

### Stage 6: Post-Migration Lockdown (After 14 Days)
- After exactly 14 days, set `FEATURE_LEGACY_AUTH_FALLBACK=false`.
- Archive migrated customer `User` records by setting `User.updateMany({ role: "customer" }, { $set: { isArchived: true, isActive: false } })`.

---

## 6. Rollback Procedures & Triggers

### 6.1 Rollback Triggers
The migration will immediately abort and rollback if:
1. Customer login failure rate increases by $> 0.5\%$ within 30 minutes of cutover.
2. Preflight diagnostics find even a single unresolved data collision.
3. Order placement error rate increases on Tenant #1.

### 6.2 Rollback Execution (< 60 Seconds)
Because the migration is **strictly additive and non-destructive**:
1. Flip `FEATURE_MULTI_TENANT_AUTH=false` in environment config and restart Express.
2. The server instantly falls back to legacy `auth.js` and `User` authentication.
3. Because the original `User` collection was **never modified or deleted**, all legacy customer credentials and active sessions continue functioning immediately without data loss.
4. The newly created `CustomerAccount` documents can remain untouched or be cleaned up safely with `CustomerAccount.deleteMany({ store: storeOne._id })`.
