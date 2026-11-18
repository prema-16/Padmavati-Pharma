# Tenant Authentication Architecture Specification

**Document Version:** 2.0.0  
**Date:** November 17, 2026  
**Status:** ARCHITECTURALLY APPROVED (Planning Only — Implementation NOT Authorized)  
**Security Classification:** Strict Multi-Tenant Authentication & Session Boundary  

---

## 1. Architectural Authorization & Status
The architectural decisions in this document were **APPROVED** by the system operator on November 17, 2026, subject to explicit mandatory security conditions recorded in Section 7.

> [!IMPORTANT]
> **Planning Approval vs. Implementation Approval:**  
> This document represents an approved architectural design. **Implementation is NOT authorized.** No application source code, middleware, routes, or frontend code may be modified until separate, explicit implementation authorization is granted.

---

## 2. Architectural Philosophy: The Three Security Surfaces

In a B2B multi-tenant pharmacy SaaS platform, identity cannot be treated as a monolithic concept. A buyer purchasing wholesale antibiotics from Padmavati Pharma has a completely different trust boundary, session lifecycle, and data scope from a pharmacy employee dispensing inventory, who in turn has a completely different trust boundary from a platform operator managing billing and infrastructure.

The architecture strictly segregates into **three isolated authentication surfaces**:

```mermaid
flowchart TD
    subgraph Client Requests
        CR["Storefront Customer Request\n(Browser / Mobile)"]
        SR["Pharmacy Staff Request\n(Store Admin Portal)"]
        PR["Platform Super Admin Request\n(Operations Console)"]
    end

    subgraph Tenant Resolution Layer
        TC["tenantContext.js\nrequireTenantContext()"]
        PR_EX["Platform Route Bypass\nisPlatformRoute() == true"]
    end

    subgraph Authentication Middleware
        PC["protectCustomer\nassert token.type == 'customer'\nassert token.storeId == req.storeId"]
        PS["protectStaff\nassert token.type == 'staff'\nquery StoreMembership(req.storeId)"]
        PSA["protectSuperAdmin\nassert req.user.isSuperAdmin == true"]
    end

    subgraph Identity Stores
        CA[("CustomerAccount Collection\n(Tenant-Scoped)")]
        SM[("StoreMembership Collection\n(Store-User Junction)")]
        U[("User Collection\n(Global Staff & Admins)")]
    end

    CR --> TC
    TC --> PC
    PC --> CA

    SR --> TC
    TC --> PS
    PS --> U
    PS --> SM

    PR --> PR_EX
    PR_EX --> PSA
    PSA --> U
```

---

## 3. Surface 1: Tenant-Scoped Customer Authentication

### 3.1 Identity Entity: `CustomerAccount`
- Customers exist exclusively in the context of a single pharmacy (`store: ObjectId`).
- The same email (e.g., `dr.rajesh@clinic.in`) can register independently at Pharmacy A and Pharmacy B with different passwords, addresses, order histories, and drug licenses.
- Schema normalization: `email` is strictly normalized with `val.trim().toLowerCase().normalize("NFKC")` before hashing or querying.

### 3.2 Customer JWT Specification
Customer tokens must contain the following cryptographic claims:

```json
{
  "id": "6739bb409d57a4128f77aa01",
  "storeId": "6739bb409d57a4128f77aa00",
  "type": "customer",
  "tokenVersion": 0,
  "iat": 1731844800,
  "exp": 1732449600
}
```

| Claim | Type | Description | Security Requirement |
| :--- | :--- | :--- | :--- |
| `id` | `String` (ObjectId) | `CustomerAccount._id` | Must exist in `CustomerAccount` collection. |
| `storeId` | `String` (ObjectId) | `Store._id` | **Mandatory.** Must match `req.storeId.toString()` on every request. |
| `type` | `String` | Constant: `"customer"` | Prevents token reuse on staff or administrative routes. |
| `tokenVersion` | `Number` | Monotonic counter | Validated against `CustomerAccount.tokenVersion` to enforce revocation. |

### 3.3 Storefront Authentication Endpoints (`/api/customer/auth/*`)

1. **`POST /api/customer/auth/register`**
   - **Prerequisites:** Must pass `requireTenantContext` (sets `req.storeId`).
   - **Input:** `{ name, email, password, companyName, licenseNumber, phone, address }`.
   - **Validation:** Normalizes email via NFKC; checks `CustomerAccount.findOne({ store: req.storeId, email })`.
   - **Action:** Creates `CustomerAccount` document with `store: req.storeId`.
   - **Response:** Issues customer JWT via `customer.getSignedCustomerJwtToken()`.
2. **`POST /api/customer/auth/login`**
   - **Prerequisites:** Must pass `requireTenantContext`.
   - **Throttling:** Keyed by `${req.storeId}:${normalizedEmail}` in `loginThrottle.js`.
   - **Lookup:** Queries `CustomerAccount.findOne({ store: req.storeId, email: normalizedEmail }).select("+password")`.
   - **Validation:** Compares bcrypt hash with 12 rounds. Asserts `customer.isActive === true`.
   - **Response:** Issues customer JWT; clears failed login counter.
3. **`GET /api/customer/auth/me`**
   - **Prerequisites:** `requireTenantContext` -> `protectCustomer`.
   - **Response:** Returns sanitized customer profile (`req.customer`).
4. **`POST /api/customer/auth/logout`**
   - **Prerequisites:** `requireTenantContext` -> `protectCustomer`.
   - **Action:** `CustomerAccount.findByIdAndUpdate(req.customer._id, { $inc: { tokenVersion: 1 } })`.
   - **Effect:** Immediately invalidates all active tokens for this customer account across all devices.
5. **`PUT /api/customer/auth/changepassword`**
   - **Prerequisites:** `requireTenantContext` -> `protectCustomer`.
   - **Action:** Validates current password, updates to new bcrypt hash, increments `tokenVersion: +1`, sets `passwordChangedAt`.
6. **`POST /api/customer/auth/forgotpassword`**
   - **Prerequisites:** `requireTenantContext`.
   - **Action:** Generates SHA-256 reset token with 1-hour expiry scoped to `CustomerAccount`.
   - **Email:** Uses store-specific branding (`req.store.name`, `req.store.branding.primaryColor`).
7. **`PUT /api/customer/auth/resetpassword/:token`**
   - **Prerequisites:** `requireTenantContext`.
   - **Action:** Single-use consumption of token; updates password; increments `tokenVersion: +1`.

---

## 4. Surface 2: Multi-Tenant Staff Authentication & Authorization

### 4.1 Identity Entities: `User` + `StoreMembership`
- Staff members are human operators with platform-wide credentials in `User`.
- Access to any specific pharmacy tenant requires an active `StoreMembership` linking the `User` to the `Store`.
- A user can be an `owner` of Store A, a `manager` at Store B, and have no access to Store C.

### 4.2 Approved Staff JWT Specification (Decision 2)
Staff tokens represent the global user credential without a `storeId` claim:

```json
{
  "id": "6739bb409d57a4128f77aa55",
  "type": "staff",
  "tokenVersion": 0,
  "iat": 1731844800,
  "exp": 1732104000
}
```

| Claim | Type | Description | Security Requirement |
| :--- | :--- | :--- | :--- |
| `id` | `String` (ObjectId) | `User._id` | Must exist in `User` collection. |
| `type` | `String` | Constant: `"staff"` | Cannot be used on customer or superadmin endpoints. |
| `tokenVersion` | `Number` | Monotonic counter | Validated against `User.tokenVersion`. |

### 4.3 Mandatory Staff Verification Requirements
Because staff JWTs are global, every store-specific request must independently and dynamically verify:
1. **Active staff account:** `User.findById(decoded.id)` exists and `isActive === true`.
2. **Active store:** `req.store` exists and `req.store.status === "active"`.
3. **Active StoreMembership:** `StoreMembership.findOne({ store: req.storeId, user: user._id, status: "active" })` exists.
4. **Required permission:** The membership role (`owner`) or granular `permissions` array contains the specific permission required for the operation.
5. **Valid tokenVersion:** `decoded.tokenVersion === user.tokenVersion`.

> [!CAUTION]
> **Super Admin Isolation Boundary:** A staff JWT must **never** grant Super Admin privileges, and `User.isSuperAdmin` must never be inferred or derived from any store-level role.

---

## 5. Surface 3: Platform Super Admin Isolation

### 5.1 Strict Platform Boundary
- Super Admins are platform operators whose accounts are provisioned exclusively via the hardened out-of-band CLI tool (`server/scripts/provisionSuperAdmin.js`).
- Super Admin access is **never** granted via an HTTP registration endpoint.
- Super Admin privileges are asserted via `User.isSuperAdmin === true`.

### 5.2 Super Admin JWT Specification
```json
{
  "id": "6739bb409d57a4128f77aa99",
  "type": "superadmin",
  "isSuperAdmin": true,
  "tokenVersion": 0,
  "iat": 1731844800,
  "exp": 1731859200
}
```

### 5.3 Isolation from Pharmacy Tenant Endpoints
- A Super Admin token is **strictly prohibited** from acting as a customer or staff member on standard pharmacy storefronts.
- Calling `/api/customer/*` with a Super Admin token returns **HTTP 401: Invalid token type**.
- Super Admin routes are strictly confined to `/api/platform/*` and `/api/superadmin/*`.
- **Support Assumption Protocol:** If a Super Admin must inspect a tenant's state for customer support, they must generate an explicit, short-lived (15-minute) impersonation token with mandatory reason logging in Winston.

---

## 6. Middleware Pipeline Specifications

### 6.1 Customer Verification Middleware: `protectCustomer`
```javascript
async function protectCustomer(req, res, next) {
  // 1. Ensure tenant context was established
  if (!req.store || !req.storeId) {
    return res.status(400).json({
      success: false,
      message: "Tenant context missing. Cannot authenticate customer.",
      code: "MISSING_TENANT_CONTEXT",
    });
  }

  // 2. Extract Bearer token
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ success: false, message: "Not authorized. No token.", code: "NO_TOKEN" });
  }
  const token = authHeader.split(" ")[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // 3. Handle Dual-Acceptance Transition for Padmavati Tenant #1
    if (decoded.type !== "customer") {
      if (
        process.env.FEATURE_LEGACY_AUTH_FALLBACK === "true" &&
        req.store.isTenantOne === true &&
        decoded.role === "customer"
      ) {
        // Enforce all mandatory Decision 1 conditions
        return handleLegacyPadmavatiTransition(req, res, next, decoded);
      }
      return res.status(401).json({
        success: false,
        message: "Invalid token type for customer endpoint.",
        code: "INVALID_TOKEN_TYPE",
      });
    }

    // 4. Strict Tenant Assertion (Defense-in-Depth)
    if (!decoded.storeId || decoded.storeId !== req.storeId.toString()) {
      return res.status(401).json({
        success: false,
        message: "Session is not valid for this pharmacy.",
        code: "TENANT_TOKEN_MISMATCH",
      });
    }

    // 5. Query CustomerAccount
    const customer = await CustomerAccount.findOne({
      _id: decoded.id,
      store: req.storeId,
    });

    if (!customer) {
      return res.status(401).json({ success: false, message: "Customer account not found.", code: "ACCOUNT_NOT_FOUND" });
    }

    if (!customer.isActive) {
      return res.status(401).json({ success: false, message: "Customer account deactivated.", code: "ACCOUNT_DEACTIVATED" });
    }

    // 6. Token Revocation / Versioning Check
    const currentVersion = customer.tokenVersion || 0;
    if (decoded.tokenVersion === undefined) {
      if (currentVersion > 0) {
        return res.status(401).json({ success: false, message: "Session revoked. Please log in again.", code: "SESSION_REVOKED" });
      }
    } else if (decoded.tokenVersion !== currentVersion) {
      return res.status(401).json({ success: false, message: "Session revoked. Please log in again.", code: "SESSION_REVOKED" });
    }

    // 7. Bind customer to request
    req.customer = customer;
    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: "Token invalid or expired.", code: "TOKEN_INVALID" });
  }
}
```

---

### 6.2 Staff Verification Middleware: `protectStaff`
```javascript
async function protectStaff(req, res, next) {
  // 1. Ensure tenant context was established
  if (!req.store || !req.storeId) {
    return res.status(400).json({
      success: false,
      message: "Tenant context missing. Cannot authenticate staff.",
      code: "MISSING_TENANT_CONTEXT",
    });
  }

  // 2. Extract Bearer token
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ success: false, message: "Not authorized. No token.", code: "NO_TOKEN" });
  }
  const token = authHeader.split(" ")[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // 3. Strict Type Assertion
    if (decoded.type !== "staff") {
      return res.status(401).json({
        success: false,
        message: "Invalid token type for staff endpoint.",
        code: "INVALID_TOKEN_TYPE",
      });
    }

    // 4. Query global User
    const user = await User.findById(decoded.id).select("-password");
    if (!user) {
      return res.status(401).json({ success: false, message: "User not found.", code: "USER_NOT_FOUND" });
    }
    if (!user.isActive) {
      return res.status(401).json({ success: false, message: "User account deactivated.", code: "ACCOUNT_DEACTIVATED" });
    }

    // 5. Token Version Check
    const currentVersion = user.tokenVersion || 0;
    if (decoded.tokenVersion === undefined) {
      if (currentVersion > 0) {
        return res.status(401).json({ success: false, message: "Session revoked. Please log in again.", code: "SESSION_REVOKED" });
      }
    } else if (decoded.tokenVersion !== currentVersion) {
      return res.status(401).json({ success: false, message: "Session revoked. Please log in again.", code: "SESSION_REVOKED" });
    }

    // 6. Query Active StoreMembership for this specific store
    const membership = await StoreMembership.findOne({
      store: req.storeId,
      user: user._id,
      status: "active",
    });

    if (!membership) {
      return res.status(403).json({
        success: false,
        message: "You do not have an active staff membership at this pharmacy.",
        code: "NO_STORE_MEMBERSHIP",
      });
    }

    // 7. Bind user and membership to request
    req.user = user;
    req.membership = membership;
    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: "Token invalid or expired.", code: "TOKEN_INVALID" });
  }
}
```

---

### 6.3 Granular Staff Permission Middleware: `requirePermission`
```javascript
function requirePermission(requiredPermission) {
  return (req, res, next) => {
    if (!req.membership) {
      return res.status(403).json({ success: false, message: "Staff membership required.", code: "FORBIDDEN" });
    }

    // Owners have implicit full access to their store
    if (req.membership.role === "owner") {
      return next();
    }

    // Check specific permission in StoreMembership
    if (req.membership.permissions && req.membership.permissions.includes(requiredPermission)) {
      return next();
    }

    return res.status(403).json({
      success: false,
      message: `Missing required permission: ${requiredPermission}`,
      code: "INSUFFICIENT_PERMISSIONS",
    });
  };
}
```

---

### 6.4 Super Admin Verification Middleware: `protectSuperAdmin`
```javascript
async function protectSuperAdmin(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ success: false, message: "Not authorized. No token.", code: "NO_TOKEN" });
  }
  const token = authHeader.split(" ")[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    if (decoded.type !== "superadmin" || !decoded.isSuperAdmin) {
      return res.status(403).json({
        success: false,
        message: "Super Admin privileges required.",
        code: "SUPERADMIN_REQUIRED",
      });
    }

    const user = await User.findById(decoded.id).select("-password");
    if (!user || !user.isSuperAdmin || !user.isActive) {
      return res.status(403).json({
        success: false,
        message: "Super Admin authorization revoked.",
        code: "FORBIDDEN",
      });
    }

    const currentVersion = user.tokenVersion || 0;
    if (decoded.tokenVersion !== currentVersion) {
      return res.status(401).json({ success: false, message: "Session revoked. Please log in again.", code: "SESSION_REVOKED" });
    }

    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: "Token invalid or expired.", code: "TOKEN_INVALID" });
  }
}
```

---

## 7. Mandatory Approved Conditions Record

| Decision | Operator Decision | Mandatory Conditions Imposed |
| :--- | :--- | :--- |
| **Decision 1: Legacy Padmavati Customer Token Transition** | **APPROVED** | 1. Legacy tokens accepted **ONLY** for explicitly allowlisted Padmavati Tenant #1 (`req.store.isTenantOne === true`).<br>2. Strictly validate signature, expiry, active status, and `tokenVersion`.<br>3. **NEVER** accept legacy tokens for staff or Super Admin authentication.<br>4. Verify the legacy identity maps to the correct migrated `CustomerAccount` before issuing an upgraded token.<br>5. Apply rate limiting and Winston audit logging.<br>6. Fixed 14-day expiry that **cannot** automatically extend.<br>7. Strictly reject legacy tokens after deadline.<br>8. Frontend session migration support must be implemented and verified before deployment. |
| **Decision 2: Global Staff JWT Structure** | **APPROVED** | 1. Staff JWTs represent global staff identity without `storeId` claim.<br>2. Every store request must independently verify: active staff account, active store, active `StoreMembership`, required permission, and valid `tokenVersion`.<br>3. Super Admin authorization remains completely separate; staff JWT **never** grants Super Admin privileges. |
| **Decision 3: Cross-Tenant HTTP 404** | **APPROVED** | 1. Missing/invalid auth returns **401 Unauthorized**.<br>2. Insufficient perms within authorized tenant returns **403 Forbidden**.<br>3. Missing or cross-tenant resources return **404 Not Found**.<br>4. Applied consistently across individual resources, listings, searches, counts, dashboard aggregates, reports, and exports. |
| **Decision 4: API Namespace Separation** | **APPROVED (Scoped)** | 1. Use proposed namespaces: `/api/customer/auth/*`, `/api/staff/auth/*`, `/api/store-admin/*`, `/api/platform/*`.<br>2. Do not unnecessarily rewrite existing business routes; preserve functionality with a controlled, tested migration strategy. |
