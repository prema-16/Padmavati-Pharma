# Stage 2.4 — Multi-Tenant SaaS Threat Model

**Date:** November 18, 2026  
**Status:** COMPLETE (READ-ONLY AUDIT & PLANNING)  
**Target SaaS Architecture:** Padmavati Pharma Multi-Tenant B2B Wholesale SaaS  
**Base Commit:** `c22dacaea9a0f0c9be0d54a9cabd3182fe215ae4` (`main`)

---

## 1. Threat Modeling Methodology

This threat model uses an adversarial approach tailored to B2B multi-tenant SaaS environments handling regulated pharmaceutical products. It systematically analyzes potential attack vectors that could allow a tenant, a malicious customer, or an attacker to breach tenant isolation, access unauthorized healthcare data, manipulate inventory, or execute financial fraud across tenant boundaries.

Each threat vector is categorized with:
- **STRIDE Category:** Spoofing, Tampering, Repudiation, Information Disclosure, Denial of Service, Elevation of Privilege.
- **Severity Rating:** Critical, High, Medium.
- **Attack Scenario:** Concrete exploitation sequence.
- **Mitigation Control:** Code, query, and architectural enforcement.
- **Adversarial Test Specification:** Test case required in Stage 2.6 test suite.

---

## 2. Exhaustive Multi-Tenant Threat Inventory

---

### Threat Vector 1: Horizontal Insecure Direct Object Reference (IDOR) via `findById`
- **STRIDE:** Information Disclosure / Tampering
- **Severity:** CRITICAL
- **Attack Scenario:**
  A malicious tenant admin or customer discovers the MongoDB `_id` of an order, customer record, or invoice belonging to another pharmacy store (e.g., through predictable sequences or leaked IDs). They issue a `GET /api/orders/:id` or `PUT /api/orders/:id` request using their own valid JWT. If the backend invokes `Order.findById(id)` without asserting `store: req.storeId`, the server returns or modifies the competitor's order.
- **Mitigation:**
  - Absolute prohibition of unconstrained `findById`, `findByIdAndUpdate`, and `findByIdAndDelete` in business controllers.
  - Mandatory use of compound lookups: `Model.findOne({ _id: id, store: req.storeId })`.
- **Adversarial Test (SEC-TM-01):**
  Authenticated customer of Store A requests `GET /api/orders/:storeBOrderId`. Assert response is `404 NOT FOUND` (never `200` or `403` to prevent ID enumeration).

---

### Threat Vector 2: Cross-Tenant Cart Injection
- **STRIDE:** Tampering / Financial Fraud
- **Severity:** CRITICAL
- **Attack Scenario:**
  An attacker browsing Store A discovers an expensive chemotherapy drug listed on Store B at an underpriced or wholesale tier. The attacker sends `POST /api/cart` to Store A with `{ productId: "<StoreB_Product_Id>", quantity: 10 }`. If the cart controller only checks `Product.findById(productId)` without verifying `product.store == req.storeId`, the product is placed in Store A's cart.
- **Mitigation:**
  - Write-time validation in `cartController.addToCart`: `Product.findOne({ _id: productId, store: req.storeId, status: 'active' })`.
  - Rejection with `400 BAD REQUEST: INVALID_TENANT_PRODUCT`.
- **Adversarial Test (SEC-TM-02):**
  Customer sends `POST /api/cart` on Store A with a product `_id` belonging to Store B. Assert `404` or `400` error; verify Cart document remains empty.

---

### Threat Vector 3: Cross-Tenant Stock Depletion & Revenue Hijacking
- **STRIDE:** Tampering / Denial of Service
- **Severity:** CRITICAL
- **Attack Scenario:**
  Following Cart Injection (Threat 2) or by submitting a forged payload to `POST /api/orders`, an order is finalized on Store A containing products from Store B. Store A collects the payment, while Store B's warehouse inventory is automatically decremented by the order processing transaction. Store B suffers stock denial-of-service and financial loss.
- **Mitigation:**
  - Inside the atomic checkout transaction in `orderController.createOrder`, re-verify every item in `items` against `{ _id: item.product, store: req.storeId }`.
  - Abort the transaction immediately if any product belongs to another store.
  - Require that `InventoryLog` records include `store: req.storeId`.
- **Adversarial Test (SEC-TM-03):**
  Attempt order placement on Store A with an item array referencing Store B's product. Verify transaction aborts; verify Store B's product stock is unchanged.

---

### Threat Vector 4: Global Aggregation Leakage in Admin Analytics & Reports
- **STRIDE:** Information Disclosure
- **Severity:** CRITICAL
- **Attack Scenario:**
  A store manager for a small rural pharmacy logs into `/api/admin/dashboard` or `/api/admin/reports/sales`. The backend executes an unconstrained aggregation pipeline `Order.aggregate([{ $group: { _id: null, totalRevenue: { $sum: '$totalAmount' } } }])`. The response displays the aggregated revenue, order count, and customer volume of all pharmacies across the entire SaaS platform.
- **Mitigation:**
  - Mandatory `$match: { store: req.storeId }` as the very first stage in all MongoDB aggregation pipelines.
  - Query review linters to detect pipeline stages lacking tenant matching.
- **Adversarial Test (SEC-TM-04):**
  Create 5 orders in Store A totaling ₹500,000 and 2 orders in Store B totaling ₹50,000. Store B staff queries `/api/admin/dashboard`. Assert returned revenue is strictly ₹50,000.

---

### Threat Vector 5: Category Hijacking & Cross-Store Taxonomy Contamination
- **STRIDE:** Tampering
- **Severity:** HIGH
- **Attack Scenario:**
  A store admin on Store A creates a product and supplies `category: "<StoreB_Category_Id>"`. If the category controller or product controller does not enforce that `Category.store === req.storeId`, Store A's products become linked to Store B's category tree. When Store B modifies or deletes its category, Store A's catalog corrupts.
- **Mitigation:**
  - In `productController.createProduct` and `updateProduct`, validate that the referenced category belongs to `req.storeId`.
- **Adversarial Test (SEC-TM-05):**
  Store A staff attempts to assign Store B's category to a Store A product. Assert `400 BAD REQUEST: CATEGORY_NOT_FOUND_IN_TENANT`.

---

### Threat Vector 6: Customer Directory Harvesting Across Stores
- **STRIDE:** Information Disclosure (Privacy / HIPAA / Compliance)
- **Severity:** HIGH
- **Attack Scenario:**
  Store A staff visits `/api/admin/customers`. If the controller runs `User.find({ role: 'user' })` without filtering by `CustomerAccount.store == req.storeId`, Store A gains access to wholesale buyer lists, drug license numbers, contact details, and tax IDs of competing pharmacies' customers.
- **Mitigation:**
  - Admin customer listing must query `CustomerAccount.find({ store: req.storeId })`.
  - Never query the platform-global `User` collection for tenant customer listings.
- **Adversarial Test (SEC-TM-06):**
  Register 10 customers in Store A and 5 in Store B. Store B staff calls `/api/admin/customers`. Assert exactly 5 customer records returned; 0 records from Store A.

---

### Threat Vector 7: Cross-Store Review Manipulation & Fake Verified Purchases
- **STRIDE:** Tampering / Repudiation
- **Severity:** MEDIUM
- **Attack Scenario:**
  A competitor purchases a cheap item on Store A, receiving a valid order ID. They then post a negative review on Store B's competing product by passing Store B's `productId` and their Store A `orderId`. If verified purchase logic does not assert `order.store == req.storeId`, Store B receives an unearned verified negative review.
- **Mitigation:**
  - In `reviewController.createReview`, verified purchase query must match:
    `{ store: req.storeId, user: customerId, 'items.product': productId, orderStatus: 'delivered' }`.
- **Adversarial Test (SEC-TM-07):**
  Customer with delivered order on Store A attempts to review identical product on Store B with verified badge. Assert verified badge is false or review rejected.

---

### Threat Vector 8: Store Identity Spoofing via Header Forgery
- **STRIDE:** Spoofing / Elevation of Privilege
- **Severity:** CRITICAL
- **Attack Scenario:**
  An attacker accesses Store A through its public custom domain `store-a.pharmawholesale.com`. The attacker sends an HTTP request with `x-store-id: <StoreB_Id>` or `x-tenant-slug: store-b` header, attempting to coerce the backend tenant resolution middleware into scoping data to Store B.
- **Mitigation:**
  - Implemented in Stage 2.2: Header overrides (`x-store-id`) are strictly disabled in production or permitted only when explicit trusted gateway authentication is present.
  - Custom domain and subdomain resolution take immutable precedence over client headers.
- **Adversarial Test (SEC-TM-08):**
  Send request to Store A hostname with header `x-store-id: <StoreB_Id>`. Assert `req.storeId` resolves to Store A; verify Store B data cannot be retrieved.

---

### Threat Vector 9: Order Number Sequence Replay & Collision Attacks
- **STRIDE:** Tampering / Denial of Service
- **Severity:** HIGH
- **Attack Scenario:**
  If order numbers are generated using a global auto-incrementing integer or predictable string format without store prefixing or compound unique index, Store B can intentionally consume or guess order numbers to cause collisions and block Store A customers from completing checkouts.
- **Mitigation:**
  - Compound unique index `{ store: 1, orderNumber: 1 }`.
  - Prefix order numbers with tenant code or use cryptographically secure random suffixes (e.g. `ORD-STOREA-8F92A-2026`).
- **Adversarial Test (SEC-TM-09):**
  Insert order in Store A with number `ORD-1001`. Attempt to insert order in Store B with identical number `ORD-1001`. Assert both insert successfully without unique collision errors.

---

### Threat Vector 10: Staff Privilege Escalation via Store Context Switching
- **STRIDE:** Elevation of Privilege
- **Severity:** CRITICAL
- **Attack Scenario:**
  A staff member has `admin` role in Store A, but only `viewer` role in Store B. The staff member logs in once, receives a staff JWT, and then attempts to send requests to Store B admin endpoints using their Store A JWT or tries to pass `storeId: <StoreB>` to execute administrative actions in Store B.
- **Mitigation:**
  - Implemented in Stage 2.3: `authenticateStaff` dynamically resolves the user's `StoreMembership` for `req.storeId` on every request.
  - Permissions and roles are loaded directly from the database membership document corresponding to `req.storeId`.
  - Actions are rejected with `403 FORBIDDEN: INSUFFICIENT_STORE_PERMISSIONS` if the user lacks the required permission in that specific store.
- **Adversarial Test (SEC-TM-10):**
  User with admin membership in Store A and viewer in Store B calls `POST /api/products` on Store B. Assert `403 FORBIDDEN`.
