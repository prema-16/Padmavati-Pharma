# Multi-Tenant Authorization Matrix & Route Security Specification

**Document Version:** 2.0.0  
**Date:** November 17, 2026  
**Status:** ARCHITECTURALLY APPROVED (Planning Only — Implementation NOT Authorized)  
**Security Classification:** Strict Tenant RBAC & Access Boundary  

---

## 1. Architectural Authorization & Status
The architectural decisions in this document were **APPROVED** by the system operator on November 17, 2026, subject to explicit mandatory conditions.

> [!IMPORTANT]
> **Planning Approval vs. Implementation Approval:**  
> This matrix specifies authorized security boundaries for future implementation. **Implementation is NOT authorized.** No code, middleware, or routes may be modified until explicit implementation authorization is granted.

---

## 2. Global Status Code & Error Masking Policy (Approved Decision 3)

The application enforces a uniform, three-tiered status code policy across all API endpoints:

```text
┌────────────────────────────────────────────────────────────────────────┐
│ HTTP 401 Unauthorized: Missing or invalid authentication token         │
├────────────────────────────────────────────────────────────────────────┤
│ HTTP 403 Forbidden:    Insufficient permissions within authorized store│
├────────────────────────────────────────────────────────────────────────┤
│ HTTP 404 Not Found:    Missing resource OR cross-tenant resource lookup│
└────────────────────────────────────────────────────────────────────────┘
```

### Consistent Application of HTTP 404 Masking:
1. **Single Resource Lookups:** Querying `/api/orders/:id`, `/api/products/:id`, `/api/categories/:id`, or `/api/store-admin/orders/:id` for an ID that belongs to another tenant returns **`HTTP 404 (Not Found)`** with `{"success": false, "message": "Resource not found"}`.
2. **Listings & Searches:** Queries for products, orders, reviews, or customers filter strictly by `{ store: req.storeId }`. Foreign tenant records are omitted completely (never returned or acknowledged).
3. **Counts & Aggregates:** Document counts (`Product.countDocuments`, `Order.countDocuments`) strictly filter by `{ store: req.storeId }`. Foreign tenant records never contribute to counts.
4. **Dashboard & Metrics:** `/api/store-admin/dashboard` metrics (revenue, low-stock, pending orders) aggregate strictly within `req.storeId`.
5. **Reports & Exports:** Sales reports (`/api/store-admin/reports/sales`) aggregate strictly within `req.storeId`.

> [!CAUTION]
> **Authentication Alone Does NOT Establish Isolation:**  
> A valid customer or staff token establishes *identity* and *tenant membership*, but **isolation is only established when database queries strictly enforce `{ store: req.storeId }`**. Tenant-facing business operations must not be enabled until schema migration, query scoping, and security tests are complete.

---

## 3. Permission Model & Role Hierarchy

Staff operations inside a pharmacy are governed by `StoreMembership.permissions` and `StoreMembership.role`. The 9 standardized granular permissions and their default mappings are:

| Permission Key | Description | Owner | Admin | Manager | Staff (Default) |
| :--- | :--- | :---: | :---: | :---: | :---: |
| `catalog:read` | View internal stock, cost prices, suppliers | ✅ | ✅ | ✅ | ✅ |
| `catalog:write` | Create, edit, soft-delete products & categories | ✅ | ✅ | ✅ | ❌ |
| `orders:read` | View customer orders for this store | ✅ | ✅ | ✅ | ✅ |
| `orders:manage` | Update order status (Confirm, Pack, Ship, Cancel) | ✅ | ✅ | ✅ | ❌ |
| `inventory:read` | View inventory movement logs and stock history | ✅ | ✅ | ✅ | ✅ |
| `inventory:adjust` | Perform manual stock corrections and reconciliations | ✅ | ✅ | ❌ | ❌ |
| `staff:manage` | Invite, modify roles, or deactivate staff members | ✅ | ❌ | ❌ | ❌ |
| `settings:manage` | Update store branding, contact info, order prefix | ✅ | ❌ | ❌ | ❌ |
| `reports:view` | View store revenue, top products, sales summaries | ✅ | ✅ | ❌ | ❌ |

> **Security Rule:** A store `owner` holds implicit authorization for all 9 permissions within their own store. Non-owner roles (`admin`, `manager`, `staff`) have their permissions validated explicitly against `StoreMembership.permissions`.

---

## 4. Route-by-Route Multi-Tenant Authorization Matrix

### 4.1 Customer Storefront Routes (`/api/customer/auth/*` & Storefront API)

| HTTP Method | Route | Middleware Pipeline | Allowed Actor | Required Permission | Query Filter Enforced | Failure Code on Cross-Tenant |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/customer/auth/register` | `[requireTenantContext, validateRegister, validate]` | Visitor | None | N/A (writes `store: req.storeId`) | `400 Bad Request` |
| `POST` | `/api/customer/auth/login` | `[requireTenantContext, loginThrottle, validateLogin, validate]` | Visitor | None | `{ store: req.storeId, email }` | `401 Unauthorized` |
| `GET` | `/api/customer/auth/me` | `[requireTenantContext, protectCustomer]` | Customer | None | `{ _id: req.customer._id, store: req.storeId }` | `401 Unauthorized` |
| `POST` | `/api/customer/auth/logout` | `[requireTenantContext, protectCustomer]` | Customer | None | `{ _id: req.customer._id, store: req.storeId }` | `401 Unauthorized` |
| `PUT` | `/api/customer/auth/updateprofile` | `[requireTenantContext, protectCustomer, validate]` | Customer | None | `{ _id: req.customer._id, store: req.storeId }` | `401 Unauthorized` |
| `PUT` | `/api/customer/auth/changepassword` | `[requireTenantContext, protectCustomer, validate]` | Customer | None | `{ _id: req.customer._id, store: req.storeId }` | `401 Unauthorized` |
| `POST` | `/api/customer/auth/forgotpassword` | `[requireTenantContext, validate]` | Visitor | None | `{ store: req.storeId, email }` | **`404 Not Found` (Masked)** |
| `PUT` | `/api/customer/auth/resetpassword/:token`| `[requireTenantContext, validate]` | Visitor | None | `{ store: req.storeId, resetPasswordToken }` | `400 Bad Request` |
| `GET` | `/api/products` | `[requireTenantContext]` | Public | None | `{ store: req.storeId, isActive: true }` | `400 Bad Request` |
| `GET` | `/api/products/:id` | `[requireTenantContext]` | Public | None | `{ _id: id, store: req.storeId, isActive: true }` | **`404 Not Found` (Masked)** |
| `GET` | `/api/categories` | `[requireTenantContext]` | Public | None | `{ store: req.storeId, isActive: true }` | `400 Bad Request` |
| `GET` | `/api/cart` | `[requireTenantContext, protectCustomer]` | Customer | None | `{ store: req.storeId, customer: req.customer._id }` | `401 Unauthorized` |
| `POST` | `/api/cart/add` | `[requireTenantContext, protectCustomer, validate]` | Customer | None | Validates `product.store == req.storeId` | **`404 Not Found` (Masked)** |
| `PUT` | `/api/cart/update` | `[requireTenantContext, protectCustomer, validate]` | Customer | None | `{ store: req.storeId, customer: req.customer._id }` | `401 Unauthorized` |
| `DELETE` | `/api/cart/remove/:productId` | `[requireTenantContext, protectCustomer]` | Customer | None | `{ store: req.storeId, customer: req.customer._id }` | `401 Unauthorized` |
| `DELETE` | `/api/cart/clear` | `[requireTenantContext, protectCustomer]` | Customer | None | `{ store: req.storeId, customer: req.customer._id }` | `401 Unauthorized` |
| `POST` | `/api/orders` | `[requireTenantContext, protectCustomer, idempotency, validate]` | Customer | None | Scopes cart, products, inventory to `req.storeId` | **`404 Not Found` (Masked)** |
| `GET` | `/api/orders` | `[requireTenantContext, protectCustomer]` | Customer | None | `{ store: req.storeId, customer: req.customer._id }` | `401 Unauthorized` |
| `GET` | `/api/orders/:id` | `[requireTenantContext, protectCustomer]` | Customer | None | `{ _id: id, store: req.storeId, customer: req.customer._id }` | **`404 Not Found` (Masked)** |
| `PUT` | `/api/orders/:id/cancel` | `[requireTenantContext, protectCustomer]` | Customer | None | `{ _id: id, store: req.storeId, customer: req.customer._id }` | **`404 Not Found` (Masked)** |
| `GET` | `/api/wishlist` | `[requireTenantContext, protectCustomer]` | Customer | None | `{ store: req.storeId, customer: req.customer._id }` | `401 Unauthorized` |
| `POST` | `/api/wishlist/:productId` | `[requireTenantContext, protectCustomer]` | Customer | None | Validates `product.store == req.storeId` | **`404 Not Found` (Masked)** |
| `DELETE` | `/api/wishlist/:productId` | `[requireTenantContext, protectCustomer]` | Customer | None | `{ store: req.storeId, customer: req.customer._id }` | `401 Unauthorized` |
| `POST` | `/api/reviews` | `[requireTenantContext, protectCustomer, validate]` | Customer | None | Validates order & product in `req.storeId` | **`404 Not Found` (Masked)** |
| `DELETE` | `/api/reviews/:id` | `[requireTenantContext, protectCustomer]` | Customer | None | `{ _id: id, store: req.storeId, customer: req.customer._id }` | **`404 Not Found` (Masked)** |

---

### 4.2 Store Staff Management Routes (`/api/store-admin/*`)

| HTTP Method | Route | Middleware Pipeline | Allowed Actor | Required Permission | Query Filter Enforced | Failure Code on Cross-Tenant |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/store-admin/dashboard` | `[requireTenantContext, protectStaff, requirePermission("reports:view")]` | Staff | `reports:view` | All aggregations scoped to `{ store: req.storeId }` | `403 Forbidden` |
| `GET` | `/api/store-admin/orders` | `[requireTenantContext, protectStaff, requirePermission("orders:read")]` | Staff | `orders:read` | `{ store: req.storeId }` | `403 Forbidden` |
| `GET` | `/api/store-admin/orders/:id` | `[requireTenantContext, protectStaff, requirePermission("orders:read")]` | Staff | `orders:read` | `{ _id: id, store: req.storeId }` | **`404 Not Found` (Masked)** |
| `PUT` | `/api/store-admin/orders/:id/status`| `[requireTenantContext, protectStaff, requirePermission("orders:manage")]` | Staff | `orders:manage` | `{ _id: id, store: req.storeId }` | **`404 Not Found` (Masked)** |
| `POST` | `/api/store-admin/products` | `[requireTenantContext, protectStaff, requirePermission("catalog:write"), upload]` | Staff | `catalog:write` | Creates with `store: req.storeId` | `403 Forbidden` |
| `PUT` | `/api/store-admin/products/:id` | `[requireTenantContext, protectStaff, requirePermission("catalog:write"), upload]` | Staff | `catalog:write` | `{ _id: id, store: req.storeId }` | **`404 Not Found` (Masked)** |
| `DELETE` | `/api/store-admin/products/:id` | `[requireTenantContext, protectStaff, requirePermission("catalog:write")]` | Staff | `catalog:write` | `{ _id: id, store: req.storeId }` | **`404 Not Found` (Masked)** |
| `POST` | `/api/store-admin/categories` | `[requireTenantContext, protectStaff, requirePermission("catalog:write")]` | Staff | `catalog:write` | Creates with `store: req.storeId` | `403 Forbidden` |
| `PUT` | `/api/store-admin/categories/:id`| `[requireTenantContext, protectStaff, requirePermission("catalog:write")]` | Staff | `catalog:write` | `{ _id: id, store: req.storeId }` | **`404 Not Found` (Masked)** |
| `DELETE` | `/api/store-admin/categories/:id`| `[requireTenantContext, protectStaff, requirePermission("catalog:write")]` | Staff | `catalog:write` | `{ _id: id, store: req.storeId }` | **`404 Not Found` (Masked)** |
| `GET` | `/api/store-admin/inventory/logs`| `[requireTenantContext, protectStaff, requirePermission("inventory:read")]` | Staff | `inventory:read` | `{ store: req.storeId }` | `403 Forbidden` |
| `POST` | `/api/store-admin/inventory/adjust`| `[requireTenantContext, protectStaff, requirePermission("inventory:adjust")]` | Staff | `inventory:adjust`| `{ product: id, store: req.storeId }` | **`404 Not Found` (Masked)** |
| `GET` | `/api/store-admin/customers` | `[requireTenantContext, protectStaff, requirePermission("orders:read")]` | Staff | `orders:read` | `CustomerAccount.find({ store: req.storeId })` | `403 Forbidden` |
| `GET` | `/api/store-admin/staff` | `[requireTenantContext, protectStaff, requirePermission("staff:manage")]` | Owner | `staff:manage` | `StoreMembership.find({ store: req.storeId })` | `403 Forbidden` |
| `POST` | `/api/store-admin/staff/invite` | `[requireTenantContext, protectStaff, requirePermission("staff:manage")]` | Owner | `staff:manage` | Scoped to `{ store: req.storeId }` | `403 Forbidden` |
| `PUT` | `/api/store-admin/staff/:id/role`| `[requireTenantContext, protectStaff, requirePermission("staff:manage")]` | Owner | `staff:manage` | `{ _id: id, store: req.storeId }` | **`404 Not Found` (Masked)** |
| `DELETE` | `/api/store-admin/staff/:id` | `[requireTenantContext, protectStaff, requirePermission("staff:manage")]` | Owner | `staff:manage` | `{ _id: id, store: req.storeId }` | **`404 Not Found` (Masked)** |
| `GET` | `/api/store-admin/reports/sales`| `[requireTenantContext, protectStaff, requirePermission("reports:view")]` | Staff | `reports:view` | Scoped to `{ store: req.storeId }` | `403 Forbidden` |

---

### 4.3 Platform Super Admin Operations (`/api/platform/*`)

| HTTP Method | Route | Middleware Pipeline | Allowed Actor | Required Permission | Query Filter Enforced |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/platform/stores` | `[protectSuperAdmin, validate]` | Super Admin | `isSuperAdmin: true` | Creates new pharmacy tenant (`Store`) |
| `GET` | `/api/platform/stores` | `[protectSuperAdmin]` | Super Admin | `isSuperAdmin: true` | Global list of all platform stores |
| `GET` | `/api/platform/stores/:id` | `[protectSuperAdmin]` | Super Admin | `isSuperAdmin: true` | Reads any `Store` by `_id` |
| `PUT` | `/api/platform/stores/:id/status`| `[protectSuperAdmin, validate]` | Super Admin | `isSuperAdmin: true` | Suspends / activates store |
| `GET` | `/api/platform/metrics` | `[protectSuperAdmin]` | Super Admin | `isSuperAdmin: true` | Platform-wide aggregate metrics |
| `GET` | `/api/platform/audit-logs` | `[protectSuperAdmin]` | Super Admin | `isSuperAdmin: true` | Platform security and recovery logs |

---

## 5. Controlled Namespace Scope Limits (Approved Decision 4)

To prevent breaking existing customer and frontend integrations:
1. **Existing Business Endpoints:** Routes like `/api/products`, `/api/categories`, `/api/orders`, `/api/cart`, `/api/wishlist`, and `/api/reviews` will retain their URL structure and have `requireTenantContext` attached.
2. **Dedicated Auth Namespaces:** Auth routes are cleanly isolated:
   - `/api/customer/auth/*`: Replaces customer auth in `/api/auth`.
   - `/api/staff/auth/*`: Replaces staff/admin login in `/api/auth`.
   - `/api/store-admin/*`: Replaces `/api/admin/*` for pharmacy staff.
   - `/api/platform/*`: Isolated platform routes for Super Admin.
3. **Legacy Backward Compatibility:** `/api/auth/*` routes will operate during the transition period with dual-acceptance for Padmavati Tenant #1 only, issuing upgrade warnings until phased out.
