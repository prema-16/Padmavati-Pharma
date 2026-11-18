# Stage 2.3 Implementation Roadmap & Stage Reconciliation

**Document Version:** 2.0.0  
**Date:** November 17, 2026  
**Status:** ARCHITECTURALLY APPROVED (Planning Only — Implementation NOT Authorized)  
**Security Classification:** Phased Engineering Plan for Multi-Tenant Auth & Access  

---

## 1. Architectural Authorization & Status
The implementation phases in this document were **APPROVED** by the system operator on November 17, 2026.

> [!IMPORTANT]
> **Planning Approval vs. Implementation Approval:**  
> This roadmap specifies the authorized execution structure for future implementation. **Implementation is NOT authorized.** No code, middleware, or routes may be modified until explicit implementation authorization is granted.

---

## 2. Reconciled Phase 2 Master Progression & Dependencies

To resolve earlier roadmap stage numbering discrepancies and establish an explicit dependency order:

```mermaid
flowchart TD
    S21["Stage 2.1 (MERGED)\nCore Models & Super Admin CLI"] --> S22["Stage 2.2 (MERGED)\nTenant Context & Resolution Engine"]
    S22 --> S23["Stage 2.3 (PLANNING APPROVED)\nTenant-Aware Auth & Authorization\n(protectCustomer, protectStaff, Namespaces)"]
    S23 --> S24["Stage 2.4 (DEPENDENCY)\nBusiness Schema Scoping, Safe Indexes\n& Preflight Diagnostics"]
    S24 --> S25["Stage 2.5 (DEPENDENCY)\nPadmavati Tenant #1 Non-Destructive Data Migration\n& 14-Day Dual-Acceptance Cutover"]
    S25 --> S26["Stage 2.6 (DEPENDENCY)\nTenant Business Query Scoping\n& Uniform HTTP 404 Masking"]
    S26 --> S27["Stage 2.7 (DEPENDENCY)\nIndependent Pharmacy Provisioning\n& Final Production Cutover"]
```

### Explicit Isolation Dependency Principle:
> [!CAUTION]
> **Authentication Alone Does NOT Establish Isolation:**  
> Stage 2.3 delivers tenant-aware *authentication* (issuing customer JWTs bound to `storeId`, validating staff via `StoreMembership`, and isolating Super Admin). However, **tenant-facing business operations (orders, products, cart) cannot be isolated until Stage 2.4 (schema scoping) and Stage 2.5 (data migration) are complete**.  
> Therefore, Stage 2.3 will implement and test the authentication and authorization middleware in isolation. Business query enforcement (`{ store: req.storeId }`) is explicitly sequenced in Stage 2.6 after schema references exist.

---

## 3. Stage 2.3 Detailed Work Breakdown Structure (WBS)

### Phase 1: Authentication Middleware Refactoring
- **Goal:** Build the isolated middleware functions specified in `TENANT_AUTHENTICATION_ARCHITECTURE.md`.
- **Files to Modify/Create:**
  - `server/middleware/auth.js`:
    - Add `protectCustomer`: Asserts `decoded.type === "customer"` and `decoded.storeId === req.storeId.toString()`; queries `CustomerAccount`. Implements Padmavati 14-day transition logic.
    - Add `protectStaff`: Asserts `decoded.type === "staff"`; queries `User` and `StoreMembership` for `req.storeId`.
    - Add `requirePermission(permission)`: Checks `membership.permissions` or `role === "owner"`.
    - Add `protectSuperAdmin`: Asserts `decoded.type === "superadmin"` and `user.isSuperAdmin === true`.
  - `server/middleware/loginThrottle.js`:
    - Update `checkThrottle`, `recordFailedAttempt`, and `clearAttempts` to accept tenantId parameter: `${tenantId}:${normalizedEmail}`.
- **Unit Tests:** `server/tests/unit/middleware.auth.stage2_3.test.js`.

---

### Phase 2: Customer Storefront Authentication API (`/api/customer/auth/*`)
- **Goal:** Implement dedicated customer authentication using `CustomerAccount`.
- **Files to Create:**
  - `server/controllers/customerAuthController.js`:
    - `register`: Validates input, checks unique `{ store: req.storeId, email }`, creates `CustomerAccount`.
    - `login`: Scoped to `req.storeId`, verifies bcrypt password, checks `isActive`, issues customer JWT.
    - `getMe`: Returns `req.customer`; issues `upgradedToken` during 14-day legacy transition.
    - `logout`: Increments `CustomerAccount.tokenVersion`.
    - `changePassword`: Updates password and increments `tokenVersion`.
    - `forgotPassword`: Store-branded email reset token.
    - `resetPassword`: Consumes token, updates password, increments `tokenVersion`.
  - `server/routes/customerAuth.js`: Mounts customer auth endpoints.
  - `server/middleware/validators/customerAuth.validators.js`: Schema validation for customer registration and login.
- **Integration Tests:** `server/tests/integration/customerAuth.test.js`.

---

### Phase 3: Staff Multi-Tenant Authentication API (`/api/staff/auth/*` & `/api/store-admin/*`)
- **Goal:** Implement global staff login and per-store membership authorization.
- **Files to Create:**
  - `server/controllers/staffAuthController.js`:
    - `login`: Global login verifying `User` credentials, returning global staff JWT and list of active store memberships.
    - `getStores`: Returns stores where `req.user` holds active membership.
    - `logout`: Increments `User.tokenVersion`.
  - `server/controllers/storeStaffController.js`:
    - `listStaff`: Scoped to `req.storeId`, returns members.
    - `inviteStaff`: Creates or links `User` and creates `StoreMembership`.
    - `updateRole`: Updates member role and permissions.
    - `removeStaff`: Suspends or deletes `StoreMembership`.
  - `server/routes/staffAuth.js`: Staff authentication routes.
  - `server/routes/storeStaff.js`: Store staff management routes (requires `staff:manage`).
- **Integration Tests:** `server/tests/integration/staffAuth.test.js`.

---

### Phase 4: Super Admin Platform API (`/api/platform/*`)
- **Goal:** Implement dedicated, isolated platform operations routes for Super Admins.
- **Files to Create:**
  - `server/controllers/platformController.js`:
    - `createStore`: Provisions new pharmacy tenant.
    - `listStores`: Global paginated store listing with health metrics.
    - `getStore`: Retrieves store details and subscription status.
    - `toggleStoreStatus`: Suspends or activates store.
    - `getPlatformMetrics`: Platform aggregate stats.
  - `server/routes/platform.js`: Mounted strictly at `/api/platform/*` (exempt from tenant resolution, protected by `protectSuperAdmin`).
- **Integration Tests:** `server/tests/integration/platform.test.js`.

---

### Phase 5: Adversarial Security Verification Suite
- **Goal:** Execute the 18 negative penetration tests defined in `STAGE_2_3_SECURITY_TEST_STRATEGY.md`.
- **Deliverables:**
  - `server/tests/security/adversarialAuth.test.js`: Proves token mismatch rejection, staff cross-store access denial, privilege escalation prevention, and anti-enumeration masking.
  - Full suite run: zero failures, zero regressions across 210+ tests.

---

## 4. Stage 2.3 File Manifest Summary

| Action | File Path | Purpose |
| :--- | :--- | :--- |
| **Create** | `server/controllers/customerAuthController.js` | Dedicated storefront customer authentication controller |
| **Create** | `server/routes/customerAuth.js` | Storefront customer authentication routes |
| **Create** | `server/controllers/staffAuthController.js` | Global staff login and store selector controller |
| **Create** | `server/routes/staffAuth.js` | Global staff authentication routes |
| **Create** | `server/controllers/storeStaffController.js` | Pharmacy staff membership management controller |
| **Create** | `server/routes/storeStaff.js` | Pharmacy staff management routes |
| **Create** | `server/controllers/platformController.js` | Super Admin platform management controller |
| **Create** | `server/routes/platform.js` | Super Admin platform operations routes |
| **Create** | `server/tests/unit/middleware.auth.stage2_3.test.js` | Unit tests for new auth middleware |
| **Create** | `server/tests/integration/customerAuth.test.js` | Integration tests for customer auth flow |
| **Create** | `server/tests/integration/staffAuth.test.js` | Integration tests for staff auth flow |
| **Create** | `server/tests/security/adversarialAuth.test.js` | Adversarial multi-tenant penetration tests |
| **Modify** | `server/middleware/auth.js` | Add `protectCustomer`, `protectStaff`, `requirePermission`, `protectSuperAdmin` |
| **Modify** | `server/middleware/loginThrottle.js` | Add tenant-scoped attempt tracking |
| **Modify** | `server/index.js` | Mount `/api/customer/auth`, `/api/staff/auth`, `/api/platform` |

---

## 5. Exit Criteria for Stage 2.3 Implementation

- All unit, integration, and security tests pass (`npm test`).
- All 18 adversarial penetration tests pass.
- Client production build succeeds cleanly (`npm run build`).
- Independent code review completed and approved before commit/merge.
