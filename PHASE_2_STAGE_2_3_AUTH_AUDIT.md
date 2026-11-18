# Phase 2 — Stage 2.3: Tenant-Aware Authentication & Authorization Audit

**Document Version:** 1.0.0  
**Date:** November 17, 2026  
**Status:** PLANNING ONLY — Comprehensive Codebase Audit  
**Target Commit:** `bc0208198684a7869b07714ceb83414afee8aa6e` (`main`)  
**Security Classification:** Strict Tenant Isolation & Multi-Tenant Authorization Assessment  

---

## 1. Executive Summary & Audit Scope

This document provides a line-by-line, route-by-route audit of the authentication and authorization implementation in the Padmavati Wholesale Pharma codebase following the completion and merge of **Stage 2.1** (Core Models & Super Admin CLI) and **Stage 2.2** (Tenant Context Middleware & Resolution Engine).

### 1.1 Current Baseline State
- **Stage 2.1 Merged:** `Store`, `StoreMembership`, `CustomerAccount`, `PlatformLock` Mongoose models, indexes, and CLI provisioning tools (`provisionSuperAdmin.js`, `emergencyAdminRecovery.js`) are merged into `main`.
- **Stage 2.2 Merged:** `tenantContext.js` middleware, `tenantResolution.js` resolution engine, and unit/integration test suites are merged into `main`.
- **Global Mounting Status:** `requireTenantContext` is implemented and verified in isolation, but has **not yet been mounted globally** into `server/index.js`.
- **Application Logic Status:** All existing routes (`/api/auth`, `/api/admin`, `/api/orders`, `/api/cart`, `/api/products`, `/api/categories`, `/api/reviews`, `/api/wishlist`) still run legacy single-tenant authentication and authorization logic bound to the single `User` model.

---

## 2. Model & Identity Architecture Audit

### 2.1 The Legacy `User` Model (`server/models/User.js`)
```javascript
// Excerpt from server/models/User.js
const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true, minlength: 6, select: false },
  role: { type: String, enum: ["owner", "staff", "customer"], default: "customer" },
  isActive: { type: Boolean, default: true },
  isSuperAdmin: { type: Boolean, default: false },
  tokenVersion: { type: Number, default: 0 },
  passwordChangedAt: { type: Date },
});
```

#### Vulnerabilities & Structural Gaps:
1. **Single Collection for Customers and Staff:**
   - Both retail/wholesale buyers (`customer`) and internal staff (`owner`, `staff`) share the `User` collection.
   - Global unique index on `email`: A customer registered at Padmavati cannot register at another pharmacy on the platform using the same email address.
2. **Missing Store Scoping on User:**
   - `User` has no `store` field. It cannot represent store-specific employment or multitenancy natively without `StoreMembership`.
3. **Ambiguous `role` Field:**
   - A single string `role: "owner" | "staff" | "customer"` cannot represent a user who is a staff member at Store A and a customer at Store B.
4. **Token Generation Lacks Tenant Claims:**
   - `userSchema.methods.getSignedJwtToken()` issues:
     ```json
     { "id": "<User_ObjectId>", "role": "customer", "tokenVersion": 0 }
     ```
     The token contains **no `storeId`** and **no `type` discriminator**.

---

### 2.2 The Multi-Tenant Customer Model (`server/models/CustomerAccount.js`)
```javascript
// Excerpt from server/models/CustomerAccount.js (Stage 2.1)
const customerAccountSchema = new mongoose.Schema({
  store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", required: true, index: true },
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, lowercase: true, trim: true, set: normalizeEmail },
  password: { type: String, required: true, minlength: 6, select: false },
  isActive: { type: Boolean, default: true },
  tokenVersion: { type: Number, default: 0 },
});
customerAccountSchema.index({ store: 1, email: 1 }, { unique: true });
```

#### Audit Findings:
1. **Isolated Compound Index:** Correctly enforces unique email *per store*, allowing the same email across different pharmacies.
2. **Dedicated Customer Token Generator:**
   - `getSignedCustomerJwtToken()` properly pins `storeId` and `type: "customer"`:
     ```json
     { "id": "<CustomerAccount_ObjectId>", "storeId": "<Store_ObjectId>", "type": "customer", "tokenVersion": 0 }
     ```
3. **Current Utilization:** Zero runtime controllers currently query or write to `CustomerAccount`. All customer authentication in `/api/auth` still writes to `User`.

---

### 2.3 The Multi-Tenant Staff Membership Model (`server/models/StoreMembership.js`)
```javascript
// Excerpt from server/models/StoreMembership.js (Stage 2.1)
const storeMembershipSchema = new mongoose.Schema({
  store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  role: { type: String, enum: ["owner", "admin", "manager", "staff"], required: true, default: "staff" },
  permissions: [{ type: String, enum: ALLOWED_PERMISSIONS }],
  status: { type: String, enum: ["active", "invited", "suspended"], default: "active" },
});
storeMembershipSchema.index({ store: 1, user: 1 }, { unique: true });
```

#### Audit Findings:
1. **Decoupled Staff RBAC:** Decouples global authentication (`User`) from tenant authorization (`StoreMembership`).
2. **Granular Permissions:** Contains `ALLOWED_PERMISSIONS` (`catalog:read`, `catalog:write`, `orders:read`, `orders:manage`, etc.).
3. **Current Utilization:** No existing authentication middleware checks `StoreMembership`. All administrative routes rely solely on `User.role`.

---

## 3. Existing Middleware Audit (`server/middleware/auth.js`)

### 3.1 Token Verification (`protect`)
```javascript
// server/middleware/auth.js lines 5-43
exports.protect = async (req, res, next) => {
  let token;
  if (req.headers.authorization && req.headers.authorization.startsWith("Bearer")) {
    token = req.headers.authorization.split(" ")[1];
  }
  if (!token) return res.status(401).json({ success: false, message: "Not authorized. No token." });

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = await User.findById(decoded.id).select("-password");

    if (!req.user) return res.status(401).json({ success: false, message: "User not found." });
    if (!req.user.isActive) return res.status(401).json({ success: false, message: "Account deactivated." });

    const currentVersion = req.user.tokenVersion || 0;
    if (decoded.tokenVersion === undefined) {
      if (currentVersion > 0) return res.status(401).json({ success: false, message: "Session revoked. Please log in again." });
    } else if (decoded.tokenVersion !== currentVersion) {
      return res.status(401).json({ success: false, message: "Session revoked. Please log in again." });
    }

    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: "Token invalid or expired." });
  }
};
```

#### Vulnerabilities:
1. **Fails to Authenticate `CustomerAccount`:** If a customer submits a valid `CustomerAccount` JWT, `protect` queries `User.findById(decoded.id)`. Because the ID does not exist in `User`, it rejects with 401 `"User not found."`.
2. **Missing Tenant Binding:** Does not inspect `req.storeId` or compare `decoded.storeId`. A token issued for Store A can be replayed on Store B with complete impunity.
3. **No Staff Membership Check:** Does not query `StoreMembership`. Any user with `User.role === "staff"` is granted access across all administrative operations regardless of which store is being accessed.

---

### 3.2 Role Authorization (`authorize`)
```javascript
// server/middleware/auth.js lines 46-56
exports.authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Role '${req.user ? req.user.role : "unknown"}' is not authorized to access this route.`,
      });
    }
    next();
  };
};
```

#### Vulnerabilities:
1. **Global Role Assumptions:** Checks `req.user.role` on the global `User` document. If an attacker attains `role: "owner"` on Store #1, they are treated as `"owner"` on all stores.
2. **Lack of Granular Permission Check:** Ignores the fine-grained permissions (`orders:manage`, `inventory:adjust`, etc.) defined in `StoreMembership`.

---

## 4. Route-by-Route Multi-Tenant Security Audit

| Route | HTTP Method | Existing Middleware | Target Entity | Existing Security Flaw in Multi-Tenant Context |
| :--- | :--- | :--- | :--- | :--- |
| `/api/auth/register` | `POST` | `validateRegister` | `User` | Writes to global `User` collection. Prevents multi-store registration with same email. Does not bind customer to `req.storeId`. |
| `/api/auth/login` | `POST` | `loginThrottle`, `validateLogin` | `User` | Authenticates against global `User`. Does not verify tenant context. Returns single-tenant JWT without `storeId`. |
| `/api/auth/logout` | `POST` | `protect` | `User` | Increments `User.tokenVersion`. Ineffective for `CustomerAccount`. |
| `/api/auth/me` | `GET` | `protect` | `User` | Returns global `User` document. Cannot return `CustomerAccount` or store-specific profile. |
| `/api/auth/updateprofile` | `PUT` | `protect` | `User` | Updates global `User` document. Does not touch `CustomerAccount`. |
| `/api/auth/changepassword` | `PUT` | `protect`, `validateChangePassword` | `User` | Updates password on `User`. Does not support `CustomerAccount`. |
| `/api/auth/forgotpassword` | `POST` | `validateForgotPassword` | `User` | Queries `User.findOne({ email })`. Cross-store ambiguity if multiple stores have the same customer email. Hardcoded Padmavati email branding. |
| `/api/auth/resetpassword/:token`| `PUT` | `validateResetPassword` | `User` | Resets password on `User`. Does not support `CustomerAccount`. |
| `/api/orders` | `POST` | `protect`, `idempotency`, `validatePlaceOrder` | `Order`, `Cart`, `Product` | Reads `Cart.findOne({ user: req.user._id })` without store scope. Atomically deducts stock from `Product` without checking `product.store == req.storeId`. Creates `Order` with `user: req.user._id` instead of `customer` reference. |
| `/api/orders` | `GET` | `protect` | `Order` | `Order.find({ user: req.user._id })`. Returns customer's orders across ALL stores if single-tenant ID was reused. |
| `/api/orders/:id` | `GET` | `protect` | `Order` | `Order.findById(req.params.id)`. Non-customers (`owner`, `staff`) can view ANY order in the entire database (cross-tenant IDOR). |
| `/api/orders/:id/cancel` | `PUT` | `protect` | `Order` | Cancels order without verifying `order.store == req.storeId`. |
| `/api/orders/admin/all` | `GET` | `protect`, `authorize("owner", "staff")` | `Order` | Returns all orders across all tenants in the platform. Massive cross-tenant data leak. |
| `/api/orders/admin/:id/status` | `PUT` | `protect`, `authorize("owner", "staff")`, `validateUpdateOrderStatus` | `Order` | Updates order status without verifying the order belongs to the staff member's store. |
| `/api/cart` | `GET` | `protect` | `Cart` | `Cart.findOne({ user: req.user._id })`. No store scoping. Customer shares cart across all pharmacy storefronts. |
| `/api/cart/add` | `POST` | `protect`, `validateAddToCart` | `Cart`, `Product` | Adds product to cart without validating that `product.store == req.storeId`. Enables cross-store mixed carts. |
| `/api/cart/update` | `PUT` | `protect`, `validateUpdateCart` | `Cart` | Updates cart item quantity without tenant verification. |
| `/api/cart/remove/:productId` | `DELETE` | `protect` | `Cart` | Removes item without tenant validation. |
| `/api/cart/clear` | `DELETE` | `protect` | `Cart` | Clears cart globally across stores. |
| `/api/wishlist` | `GET` | `protect` | `Wishlist` | Global wishlist shared across all stores. |
| `/api/wishlist/:productId` | `POST` | `protect` | `Wishlist` | Adds product to wishlist without checking product store ownership. |
| `/api/wishlist/:productId` | `DELETE` | `protect` | `Wishlist` | Removes product without store validation. |
| `/api/products` | `GET` | *Public* | `Product` | `Product.find(query)`. Returns products from ALL platform pharmacies in a single mixed catalog. |
| `/api/products/featured` | `GET` | *Public* | `Product` | Returns featured products from across all platform pharmacies. |
| `/api/products/:id` | `GET` | *Public* | `Product` | `Product.findById(req.params.id)`. Any visitor can read any pharmacy's product. |
| `/api/products` | `POST` | `protect`, `authorize("owner", "staff")`, `upload` | `Product` | Staff can create product without `store` field attached. |
| `/api/products/:id` | `PUT` | `protect`, `authorize("owner", "staff")`, `upload` | `Product` | Staff from Store A can update products belonging to Store B. |
| `/api/products/:id` | `DELETE` | `protect`, `authorize("owner")` | `Product` | Owner from Store A can soft-delete products belonging to Store B. |
| `/api/categories` | `GET` | *Public* | `Category` | Returns categories without tenant scoping. |
| `/api/categories/all` | `GET` | `protect`, `authorize("owner", "staff")` | `Category` | Returns all categories across platform. |
| `/api/categories` | `POST` | `protect`, `authorize("owner", "staff")` | `Category` | Creates category without store reference. |
| `/api/categories/:id` | `PUT` | `protect`, `authorize("owner", "staff")` | `Category` | Cross-tenant category mutation vulnerability. |
| `/api/categories/:id` | `DELETE` | `protect`, `authorize("owner")` | `Category` | Cross-tenant category deletion vulnerability. |
| `/api/reviews/:productId` | `GET` | *Public* | `Review` | Returns reviews without store filtering. |
| `/api/reviews` | `POST` | `protect`, `validateAddReview` | `Review`, `Order` | Checks `Order.findOne({ user: req.user._id, "items.product": productId })` without checking `order.store == req.storeId`. |
| `/api/reviews/:id` | `DELETE` | `protect` | `Review` | Deletes review based only on user match. |
| `/api/reviews/admin/all` | `GET` | `protect`, `authorize("owner", "staff")` | `Review` | Staff from Store A can view reviews across all pharmacies. |
| `/api/reviews/admin/:id/approve`| `PUT` | `protect`, `authorize("owner", "staff")` | `Review` | Staff from Store A can approve reviews for Store B. |
| `/api/reviews/admin/:id` | `DELETE` | `protect`, `authorize("owner", "staff")` | `Review` | Staff from Store A can delete reviews for Store B. |
| `/api/admin/dashboard` | `GET` | `protect`, `authorize("owner", "staff")` | `Product`, `User`, `Order` | Aggregates platform-wide product counts, user counts, order counts, and revenue. Catastrophic cross-tenant financial disclosure. |
| `/api/admin/users` | `GET` | `protect`, `authorize("owner", "staff")` | `User` | Returns all users across the entire platform. Severe privacy violation. |
| `/api/admin/users/:id/role` | `PUT` | `protect`, `authorize("owner")` | `User` | Store A owner can change roles of users across the platform, including other store owners. |
| `/api/admin/users/:id/toggle` | `PUT` | `protect`, `authorize("owner")` | `User` | Store A owner can deactivate users and owners of other pharmacies. |
| `/api/admin/reports/sales` | `GET` | `protect`, `authorize("owner", "staff")` | `Order` | Returns platform-wide sales report with aggregate financial data. |

---

## 5. Token Lifecycle & Revocation Audit

### 5.1 Token Issuance
- **Current Claims:** `{ id: user._id, role: user.role, tokenVersion: user.tokenVersion }`
- **Missing Required Claims:**
  - `type`: Must be `"customer"` | `"staff"` | `"superadmin"`.
  - `storeId`: Required for customer tokens (`CustomerAccount._id`).
- **Cryptographic Secret:** Single shared `JWT_SECRET`.
  - Customer tokens, staff tokens, and admin tokens all use the same secret. If a token lacks a strict type assertion in middleware, a customer token could masquerade as staff or vice-versa.

### 5.2 Token Revocation (`tokenVersion`)
- Phase 1 successfully implemented `tokenVersion` on `User.js`.
- Bumping `tokenVersion` on `User` revokes all active staff sessions.
- `CustomerAccount` also has `tokenVersion` in its schema (Stage 2.1).
- **Audit Finding:** The logout and password reset controllers only bump `User.tokenVersion`. They have no logic to locate and bump `CustomerAccount.tokenVersion`.

---

## 6. Audit Conclusion & Priorities for Stage 2.3

1. **Authentication Boundary Separation:**
   - Must bifurcate `/api/auth` into Storefront Customer Auth (`/api/customer/auth` or tenant-scoped `/api/auth`) and Staff Platform Auth (`/api/staff/auth`).
2. **Dedicated Middleware Stack:**
   - `protectCustomer`: Validates customer JWT, asserts `token.type === "customer"`, asserts `token.storeId === req.storeId.toString()`, verifies `CustomerAccount.isActive` and `tokenVersion`.
   - `protectStaff`: Validates staff JWT, asserts `token.type === "staff"`, checks `User.isActive` and `tokenVersion`.
   - `requireStoreRole` / `requirePermission`: Queries `StoreMembership` for `{ store: req.storeId, user: req.user._id, status: "active" }` and validates required role or specific permission.
   - `protectSuperAdmin`: Completely isolated from tenant context; asserts `req.user.isSuperAdmin === true` on platform administration routes.
3. **Tenant Context Enforcement:**
   - Every tenant-scoped route must execute `requireTenantContext` *before* authentication middleware.

---

## 7. Approved Decisions & Mandatory Isolation Principles

1. **Authentication Alone Does NOT Establish Isolation:**
   - While Stage 2.3 establishes cryptographic customer and staff boundaries, business queries (`Order`, `Product`, `Cart`) cannot achieve full multi-tenant isolation until schemas are updated with `store` references (Stage 2.4) and records are migrated (Stage 2.5).
   - Therefore, business query enforcement (`{ store: req.storeId }`) is explicitly sequenced in Stage 2.6.
2. **Approved Legacy Transition:**
   - Padmavati Tenant #1 customer sessions operate under a 14-day dual-acceptance transition window.
   - Legacy tokens are strictly forbidden on new stores and for staff/superadmin operations.
3. **Approved Global Staff Token:**
   - Staff JWTs represent global identity; store access and permissions are asserted dynamically against `StoreMembership` per request.
4. **Approved HTTP 404 Masking:**
   - All cross-tenant lookups and unauthorized tenant resource requests return HTTP 404 to prevent resource existence enumeration.
