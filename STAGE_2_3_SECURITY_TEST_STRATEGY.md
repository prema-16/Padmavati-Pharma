# Stage 2.3 Security Test Strategy & Negative Validation Matrix

**Document Version:** 2.0.0  
**Date:** November 17, 2026  
**Status:** ARCHITECTURALLY APPROVED (Planning Only — Implementation NOT Authorized)  
**Security Classification:** Adversarial Multi-Tenant Validation & Proof of Isolation  

---

## 1. Architectural Authorization & Status
The test strategies and adversarial scenarios in this document were **APPROVED** by the system operator on November 17, 2026.

> [!IMPORTANT]
> **Planning Approval vs. Implementation Approval:**  
> This specification documents the test criteria required for Stage 2.3. **Implementation is NOT authorized.** No test suites or source code files may be created or edited until explicit implementation authorization is granted.

---

## 2. Test Architecture & Isolation Philosophy

All automated tests for Stage 2.3 must run against a real multi-node MongoDB replica set via `MongoMemoryReplSet` (already configured in `server/tests/setupAfterEnv.js` with 30s launch timeouts). In-memory mock databases without replica-set transaction support are strictly prohibited because multi-tenant stock deduction, suspension detection, and idempotency depend on snapshot isolation.

> [!CAUTION]
> **Authentication Alone Does NOT Establish Isolation:**  
> A valid customer or staff token establishes *identity* and *tenant membership*, but **isolation is only established when database queries strictly enforce `{ store: req.storeId }`**. Tenant-facing business operations must not be enabled until schema migration, query scoping, and security tests are complete.

---

## 3. Approved Decision Validation Test Matrix

### 3.1 Decision 1: Legacy Padmavati Customer Token Transition Validation
| Test ID | Test Scenario | Mandatory Condition Tested | Expected Result |
| :---: | :--- | :--- | :---: |
| **D1-01** | Legacy token on Padmavati Tenant #1 within 14 days | Valid customer signature, within 14-day window, Padmavati domain | **`HTTP 200`** + Header `X-Session-Migration-Required: true` |
| **D1-02** | Legacy token replayed on Store B | Legacy token strictly rejected on non-Padmavati stores | **`HTTP 401`** (`LEGACY_TOKEN_REJECTED`) |
| **D1-03** | Legacy token with `role: "owner"` or `"staff"` | Legacy staff/admin tokens strictly prohibited from customer fallback | **`HTTP 401`** (`INVALID_TOKEN_TYPE`) |
| **D1-04** | Legacy token replayed after 14-day cutoff | Fixed 14-day deadline expired (`TRANSITION_DEADLINE < now`) | **`HTTP 401`** (`LEGACY_SESSION_EXPIRED`) |
| **D1-05** | Legacy token when migrated `CustomerAccount` is deactivated | Verify legacy user maps to active `CustomerAccount` | **`HTTP 401`** (`ACCOUNT_DEACTIVATED`) |
| **D1-06** | Rate limiting on legacy token transition | Rate limiting and Winston audit logging enforced | **`HTTP 429`** when threshold exceeded |

---

### 3.2 Decision 2: Global Staff JWT & Dynamic Store Validation
| Test ID | Test Scenario | Mandatory Condition Tested | Expected Result |
| :---: | :--- | :--- | :---: |
| **D2-01** | Staff token accessing Store A (Active Membership) | Active staff account, active store, active membership, required permission | **`HTTP 200`** |
| **D2-02** | Staff token accessing Store B (No Membership) | Store B membership missing | **`HTTP 403`** (`NO_STORE_MEMBERSHIP`) |
| **D2-03** | Staff token accessing Suspended Store A | Store A `status === "suspended"` | **`HTTP 403`** (`STORE_SUSPENDED`) |
| **D2-04** | Staff token accessing Store A with Suspended Membership | `StoreMembership.status === "suspended"` | **`HTTP 403`** (`MEMBERSHIP_SUSPENDED`) |
| **D2-05** | Staff token without required permission | Lacks `catalog:write` for product modification | **`HTTP 403`** (`INSUFFICIENT_PERMISSIONS`) |
| **D2-06** | Staff token attempting Super Admin platform route | Staff JWT strictly isolated from Super Admin boundary | **`HTTP 403`** (`SUPERADMIN_REQUIRED`) |

---

### 3.3 Decision 3: Uniform Cross-Tenant HTTP 404 Masking
| Test ID | Test Scenario | Resource Type Tested | Expected Result |
| :---: | :--- | :--- | :---: |
| **D3-01** | Cross-tenant order lookup | `GET /api/orders/:foreign_order_id` | **`HTTP 404`** (Resource Masked) |
| **D3-02** | Cross-tenant product lookup | `GET /api/products/:foreign_product_id` | **`HTTP 404`** (Resource Masked) |
| **D3-03** | Cross-tenant staff order inspection | `GET /api/store-admin/orders/:foreign_order_id` | **`HTTP 404`** (Resource Masked) |
| **D3-04** | Cross-tenant product catalog listing | `GET /api/products` on Store A | Foreign products **omitted** (0 leaked) |
| **D3-05** | Cross-tenant product count | `Product.countDocuments` via API | Counts strictly scoped to `req.storeId` |
| **D3-06** | Cross-tenant admin dashboard metrics | `GET /api/store-admin/dashboard` | Aggregates revenue strictly within `req.storeId` |
| **D3-07** | Cross-tenant sales report export | `GET /api/store-admin/reports/sales` | Foreign sales records **omitted** |

---

## 4. Adversarial Security Penetration Matrix (SEC-01 through SEC-18)

| Test ID | Test Scenario | Attacker Payload / Setup | Target Endpoint | Defensive Guard | Expected Result |
| :---: | :--- | :--- | :--- | :--- | :---: |
| **SEC-01** | **Cross-Tenant Customer Token Replay** | Attacker obtains valid customer JWT for Store A; replays it with `X-Store-Slug: store-b` | `GET /api/customer/orders` | `protectCustomer`: `decoded.storeId !== req.storeId.toString()` | **`HTTP 401`** (`TENANT_TOKEN_MISMATCH`) |
| **SEC-02** | **Header Spoofing with Origin Mismatch** | Attacker browses Store A storefront; manually sets header `X-Store-Id: <StoreB_Id>` with Store A token | `GET /api/customer/auth/me` | `tenantResolution`: detects conflict between Origin and Header; fails closed | **`HTTP 400`** (`TENANT_CONFLICT`) |
| **SEC-03** | **Customer Token on Staff Admin Route** | Customer submits valid customer JWT to staff administration route | `GET /api/store-admin/orders` | `protectStaff`: `decoded.type !== "staff"` | **`HTTP 401`** (`INVALID_TOKEN_TYPE`) |
| **SEC-04** | **Staff Token on Customer Route** | Staff operator submits valid staff JWT to customer cart route | `GET /api/customer/cart` | `protectCustomer`: `decoded.type !== "customer"` | **`HTTP 401`** (`INVALID_TOKEN_TYPE`) |
| **SEC-05** | **Super Admin Token on Customer Route** | Super Admin submits platform JWT to customer checkout | `POST /api/customer/orders` | `protectCustomer`: `decoded.type !== "customer"` | **`HTTP 401`** (`INVALID_TOKEN_TYPE`) |
| **SEC-06** | **Staff Cross-Store Access Denial** | Staff member of Store A calls order status update for Store B with `X-Store-Slug: store-b` | `PUT /api/store-admin/orders/:id/status` | `protectStaff`: queries `StoreMembership({ store: StoreB, user: req.user._id })`; finds no membership | **`HTTP 403`** (`NO_STORE_MEMBERSHIP`) |
| **SEC-07** | **Suspended Staff Membership Denial** | Store A owner sets staff member's `StoreMembership.status = "suspended"`; staff member replays token | `GET /api/store-admin/orders` | `protectStaff`: asserts `membership.status === "active"` | **`HTTP 403`** (`MEMBERSHIP_SUSPENDED`) |
| **SEC-08** | **Insufficient Permission Privilege Escalation** | Staff member with only `orders:read` permission attempts product price modification | `PUT /api/store-admin/products/:id` | `requirePermission("catalog:write")`: asserts permission exists in `membership.permissions` | **`HTTP 403`** (`INSUFFICIENT_PERMISSIONS`) |
| **SEC-09** | **Cross-Tenant IDOR Order Lookup Masking** | Customer of Store A calls `GET /api/orders/<StoreB_Order_Id>` | `GET /api/orders/:id` | Query enforces `{ _id: id, store: req.storeId, customer: req.customer._id }`; resource not found | **`HTTP 404`** (Resource Masked) |
| **SEC-10** | **Cross-Tenant Staff IDOR Order Lookup** | Staff of Store A with `orders:read` calls `GET /api/store-admin/orders/<StoreB_Order_Id>` | `GET /api/store-admin/orders/:id` | Query enforces `{ _id: id, store: req.storeId }`; resource not found | **`HTTP 404`** (Resource Masked) |
| **SEC-11** | **Revoked Customer Session Replay** | Customer changes password; replays previously issued customer JWT | `GET /api/customer/auth/me` | `protectCustomer`: `decoded.tokenVersion < customer.tokenVersion` | **`HTTP 401`** (`SESSION_REVOKED`) |
| **SEC-12** | **Revoked Staff Session Replay** | Store owner toggles staff status; replays old staff JWT | `GET /api/store-admin/dashboard` | `protectStaff`: `decoded.tokenVersion < user.tokenVersion` | **`HTTP 401`** (`SESSION_REVOKED`) |
| **SEC-13** | **Order Placement on Suspended Tenant** | Customer clicks place order while Super Admin commits `Store.status = "suspended"` | `POST /api/orders` | `requireTenantContext` or conditional order transaction touch | **`HTTP 403`** (`STORE_SUSPENDED`) |
| **SEC-14** | **Cross-Tenant Cart Injection Attack** | Customer of Store A attempts to add product from Store B (`productId: StoreB_Product`) | `POST /api/cart/add` | Controller verifies `Product.findOne({ _id: productId, store: req.storeId, isActive: true })` | **`HTTP 404`** (Resource Masked) |
| **SEC-15** | **Cross-Tenant Wishlist Injection Attack** | Customer of Store A attempts to add product from Store B to wishlist | `POST /api/wishlist/:productId`| Controller verifies `Product.findOne({ _id: productId, store: req.storeId, isActive: true })` | **`HTTP 404`** (Resource Masked) |
| **SEC-16** | **Cross-Store Login Throttling Isolation** | Attacker generates 10 failed logins for `user@domain.com` on Store B; legitimate customer logs in on Store A | `POST /api/customer/auth/login` | `loginThrottle`: key is `${storeId}:${email}`; Store A counter remains 0 | **`HTTP 200`** (Login Allowed on Store A) |
| **SEC-17** | **Unicode NFKC Homoglyph Attack** | Attacker registers with full-width characters `ｒａｊｅｓｈ＠ｇｍａｉｌ．ｃｏｍ` on Store A | `POST /api/customer/auth/register`| `CustomerAccount.normalizeEmail`: converts to ASCII `rajesh@gmail.com`; detects duplicate | **`HTTP 400`** (`EMAIL_ALREADY_REGISTERED`) |
| **SEC-18** | **Unauthenticated Route Bypass on Root Sub-Path**| Attacker crafts request `GET /api/orders/` or `/api/store-admin/` expecting `/` exemption | `GET /api/store-admin/` | `isPlatformRoute`: checks `req.originalUrl`; exact prefix boundary prevents sub-router bypass | **`HTTP 400`** / **`HTTP 401`** |

---

## 5. Exit Criteria for Stage 2.3 Implementation

Stage 2.3 implementation will be considered complete and eligible for code review only when:
1. **100% of the Decision Validation Tests (D1-01 through D3-07) pass.**
2. **100% of the 18 Adversarial Security Tests (SEC-01 through SEC-18) pass.**
3. **All existing Phase 1 (43 tests), Stage 2.1 (30 tests), and Stage 2.2 (54 tests) pass with zero regressions.**
4. **Total test count exceeds 210 tests.**
5. **Zero production database modifications or schema migrations have occurred.**
