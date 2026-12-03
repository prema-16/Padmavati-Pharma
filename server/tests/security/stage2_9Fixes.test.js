const crypto = require("crypto");
const request = require("supertest");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const app = require("../../index");
const User = require("../../models/User");
const Store = require("../../models/Store");
const StoreMembership = require("../../models/StoreMembership");
const CustomerAccount = require("../../models/CustomerAccount");
const Category = require("../../models/Category");
const Product = require("../../models/Product");
const Cart = require("../../models/Cart");
const Order = require("../../models/Order");
const loginThrottle = require("../../middleware/loginThrottle");
const logger = require("../../utils/logger");
const { clearTenantCache } = require("../../utils/tenantResolution");

describe("Stage 2.9 — Consolidated Security & Critical Bug Regression Suite", () => {
  beforeEach(() => {
    loginThrottle.resetAll();
    clearTenantCache();
  });

  it("Morgan HTTP logger uses logger.morganStream.stream with writable .write method", () => {
    expect(typeof logger.stream).toBe("function");
    expect(logger.stream.write).toBeUndefined();
    expect(logger.morganStream).toBeDefined();
    expect(logger.morganStream.stream).toBeDefined();
    expect(typeof logger.morganStream.stream.write).toBe("function");
  });

  it("NoSQL body sanitization strips $-prefixed operators inside parsed JSON request bodies", async () => {
    const res = await request(app)
      .post("/api/staff/auth/login")
      .send({
        email: { $ne: "" },
        password: { $gt: "" },
      });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("MISSING_CREDENTIALS");
  });

  it("Cached tenant resolution preserves ObjectId storeId so Admin Dashboard aggregations return analytics on cache hits", async () => {
    const owner = await User.create({
      name: "Dash Owner",
      email: "dash.owner@veyora.test",
      password: "Password123!",
      role: "owner",
      isEmailVerified: true,
      isActive: true,
    });
    const store = await Store.create({
      name: "Dash Pharmacy",
      slug: "dash-pharmacy",
      drugLicenseNumber: "DL-DASH-01",
      owner: owner._id,
      contact: { email: "dash@veyora.test", phone: "9000012345" },
      address: { street: "1 St", city: "Pune", state: "MH", zipCode: "411001" },
      status: "active",
    });
    await StoreMembership.create({
      store: store._id,
      user: owner._id,
      role: "owner",
      permissions: [...StoreMembership.ALLOWED_PERMISSIONS],
      status: "active",
    });
    const cat = await Category.create({ store: store._id, name: "Tablets", isActive: true });
    const prod = await Product.create({
      store: store._id,
      name: "Zero GST Tablet",
      description: "Test product",
      category: cat._id,
      manufacturer: "Veyora Labs",
      expiryDate: new Date(Date.now() + 86400000 * 180),
      mrp: 100,
      distributorPrice: 80,
      gstPercentage: 0,
      stock: 20,
      isActive: true,
    });
    const customer = await CustomerAccount.create({
      store: store._id,
      name: "Dash Buyer",
      email: "buyer@dash.test",
      password: "Password123!",
      isActive: true,
    });
    await Order.create({
      store: store._id,
      user: customer._id,
      userModel: "CustomerAccount",
      orderNumber: "ORD-DASH-001",
      items: [{ product: prod._id, quantity: 2, price: 80, gst: 0, total: 160 }],
      subtotal: 160,
      gstAmount: 0,
      totalPrice: 160,
      status: "Pending",
    });

    const ownerToken = jwt.sign(
      { id: owner._id, type: "staff", tokenVersion: 0 },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    // 1st call populates tenant cache; 2nd call serves from cache
    const res1 = await request(app)
      .get("/api/admin/dashboard")
      .set("X-Store-Slug", "dash-pharmacy")
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(res1.status).toBe(200);
    expect(res1.body.monthlySales).toHaveLength(1);
    expect(res1.body.topProducts).toHaveLength(1);

    const res2 = await request(app)
      .get("/api/admin/dashboard")
      .set("X-Store-Slug", "dash-pharmacy")
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(res2.status).toBe(200);
    expect(res2.body.monthlySales).toHaveLength(1);
    expect(res2.body.topProducts).toHaveLength(1);
  });

  it("Blocks non-owner self-permission escalation, cross-tenant Super Admin/customer staff attachment, and retained owner permissions after demotion", async () => {
    const superAdmin = await User.create({
      name: "Root Admin",
      email: "root@veyora.test",
      password: "SuperPassword123!",
      role: "owner",
      isSuperAdmin: true,
      isActive: true,
    });
    const owner = await User.create({
      name: "Store Owner",
      email: "owner.priv@veyora.test",
      password: "Password123!",
      role: "owner",
      isEmailVerified: true,
      isActive: true,
    });
    const manager = await User.create({
      name: "Store Manager",
      email: "manager.priv@veyora.test",
      password: "Password123!",
      role: "staff",
      isEmailVerified: true,
      isActive: true,
    });
    const store = await Store.create({
      name: "Priv Pharmacy",
      slug: "priv-pharmacy",
      drugLicenseNumber: "DL-PRIV-01",
      owner: owner._id,
      contact: { email: "priv@veyora.test", phone: "9000011111" },
      address: { street: "1 St", city: "Pune", state: "MH", zipCode: "411001" },
      status: "active",
    });
    const ownerMem = await StoreMembership.create({
      store: store._id,
      user: owner._id,
      role: "owner",
      permissions: [...StoreMembership.ALLOWED_PERMISSIONS],
      status: "active",
    });
    const coOwnerUser = await User.create({
      name: "Co-Owner",
      email: "coowner@veyora.test",
      password: "Password123!",
      role: "owner",
      isActive: true,
    });
    const coOwnerMem = await StoreMembership.create({
      store: store._id,
      user: coOwnerUser._id,
      role: "owner",
      permissions: [...StoreMembership.ALLOWED_PERMISSIONS],
      status: "active",
    });
    const managerMem = await StoreMembership.create({
      store: store._id,
      user: manager._id,
      role: "manager",
      permissions: ["staff:manage"],
      status: "active",
    });

    const ownerToken = jwt.sign({ id: owner._id, type: "staff", tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: "1h" });
    const managerToken = jwt.sign({ id: manager._id, type: "staff", tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: "1h" });

    // 1. Self-permission escalation blocked
    const selfPermEsc = await request(app)
      .put(`/api/store-admin/staff/${managerMem._id}/role`)
      .set("X-Store-Slug", "priv-pharmacy")
      .set("Authorization", `Bearer ${managerToken}`)
      .send({ permissions: ["settings:manage", "inventory:adjust", "staff:manage"] });
    expect(selfPermEsc.status).toBe(403);
    expect(selfPermEsc.body.code).toBe("SELF_ROLE_CHANGE_FORBIDDEN");

    // 2. Super Admin cannot be attached via invite
    const attachSA = await request(app)
      .post("/api/store-admin/staff/invite")
      .set("X-Store-Slug", "priv-pharmacy")
      .set("Authorization", `Bearer ${managerToken}`)
      .send({ name: superAdmin.name, email: superAdmin.email, role: "staff" });
    expect(attachSA.status).toBe(409);
    expect(attachSA.body.code).toBe("USER_INELIGIBLE");

    // 3. Demoting co-owner to staff clears owner permissions array
    const demote = await request(app)
      .put(`/api/store-admin/staff/${coOwnerMem._id}/role`)
      .set("X-Store-Slug", "priv-pharmacy")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ role: "staff" });
    expect(demote.status).toBe(200);
    expect(demote.body.membership.permissions).toEqual([]);
  });

  it("Blocks legacy /api/auth password reset on Super Admins and pending unactivated owners", async () => {
    const sa = await User.create({
      name: "Platform SA",
      email: "sa.reset@veyora.test",
      password: "SuperPassword123!",
      role: "owner",
      isSuperAdmin: true,
      isActive: true,
    });
    const activationRaw = crypto.randomBytes(32).toString("hex");
    const activationHash = crypto.createHash("sha256").update(activationRaw).digest("hex");
    await User.create({
      name: "Pending Owner",
      email: "pending.owner@veyora.test",
      password: "ProvisionalPassword123!",
      role: "owner",
      isEmailVerified: false,
      isActive: true,
      resetPasswordToken: activationHash,
      resetPasswordExpire: new Date(Date.now() + 3600000),
    });

    const saForgot = await request(app).post("/api/auth/forgotpassword").send({ email: sa.email });
    expect(saForgot.status).toBe(403);

    const ownerForgot = await request(app).post("/api/auth/forgotpassword").send({ email: "pending.owner@veyora.test" });
    expect(ownerForgot.status).toBe(403);

    // Unactivated owner activation token cannot be redeemed via legacy resetpassword
    const legacyReset = await request(app)
      .put(`/api/auth/resetpassword/${activationRaw}`)
      .send({ password: "WeakPassword123" });
    expect(legacyReset.status).toBe(400);

    // Owner activation link still works properly on /api/staff/auth/activate/:token
    const validActivate = await request(app)
      .put(`/api/staff/auth/activate/${activationRaw}`)
      .send({ password: "ProperOwnerPass123" });
    expect(validActivate.status).toBe(200);
    expect(validActivate.body.user.isEmailVerified).toBe(true);
  });

  it("Enforces orders:read on GET /api/orders/:id for staff, rejects unversioned SuperAdmin/staff tokens after revocation, and preserves 0% GST", async () => {
    const owner = await User.create({
      name: "Order Guard Owner",
      email: "guard.owner@veyora.test",
      password: "Password123!",
      role: "owner",
      isEmailVerified: true,
      isActive: true,
    });
    const catalogOnlyStaff = await User.create({
      name: "Catalog Only",
      email: "cat.only@veyora.test",
      password: "Password123!",
      role: "staff",
      isEmailVerified: true,
      isActive: true,
      tokenVersion: 1,
    });
    const sa = await User.create({
      name: "Revoked SA",
      email: "revoked.sa@veyora.test",
      password: "SuperPassword123!",
      role: "owner",
      isSuperAdmin: true,
      isActive: true,
      tokenVersion: 2,
    });
    const store = await Store.create({
      name: "Order Guard Store",
      slug: "order-guard-store",
      drugLicenseNumber: "DL-GUARD-01",
      owner: owner._id,
      contact: { email: "guard@veyora.test", phone: "9000033333" },
      address: { street: "1 St", city: "Pune", state: "MH", zipCode: "411001" },
      status: "active",
    });
    await StoreMembership.create({
      store: store._id,
      user: catalogOnlyStaff._id,
      role: "staff",
      permissions: ["catalog:read"],
      status: "active",
    });
    const cat = await Category.create({ store: store._id, name: "Zero Tax", isActive: true });
    const zeroTaxProd = await Product.create({
      store: store._id,
      name: "Exempt Med",
      description: "0% GST item",
      category: cat._id,
      manufacturer: "Exempt Pharma",
      expiryDate: new Date(Date.now() + 86400000 * 365),
      mrp: 120,
      distributorPrice: 100,
      gstPercentage: 0,
      stock: 15,
      isActive: true,
    });
    const customer = await CustomerAccount.create({
      store: store._id,
      name: "Guard Customer",
      email: "guard.buyer@veyora.test",
      password: "Password123!",
      isActive: true,
    });
    const custToken = customer.getSignedCustomerJwtToken();
    await Cart.create({
      store: store._id,
      user: customer._id,
      userModel: "CustomerAccount",
      items: [{ product: zeroTaxProd._id, quantity: 2 }],
    });

    const placeRes = await request(app)
      .post("/api/orders")
      .set("X-Store-Slug", "order-guard-store")
      .set("Authorization", `Bearer ${custToken}`)
      .send({
        shippingAddress: {
          street: "1 Med Rd",
          city: "Pune",
          state: "MH",
          zipCode: "411001",
        },
      });
    expect(placeRes.status).toBe(201);
    expect(placeRes.body.order.gstAmount).toBe(0);
    expect(placeRes.body.order.totalPrice).toBe(200);

    // Staff without orders:read denied on GET /api/orders/:id
    const staffToken = jwt.sign(
      { id: catalogOnlyStaff._id, type: "staff", tokenVersion: 1 },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );
    const forbiddenOrderView = await request(app)
      .get(`/api/orders/${placeRes.body.order._id}`)
      .set("X-Store-Slug", "order-guard-store")
      .set("Authorization", `Bearer ${staffToken}`);
    expect(forbiddenOrderView.status).toBe(403);
    expect(forbiddenOrderView.body.code).toBe("INSUFFICIENT_PERMISSIONS");

    // Unversioned SA token rejected once tokenVersion > 0
    const unversionedSaToken = jwt.sign(
      { id: sa._id, type: "superadmin", isSuperAdmin: true },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );
    const saRes = await request(app)
      .get("/api/platform/metrics")
      .set("Authorization", `Bearer ${unversionedSaToken}`);
    expect(saRes.status).toBe(401);
    expect(saRes.body.code).toBe("SESSION_REVOKED");

    // Revoked staff token cannot bump tokenVersion via /logout
    const staleStaffToken = jwt.sign(
      { id: catalogOnlyStaff._id, type: "staff", tokenVersion: 0 },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );
    const staleLogout = await request(app)
      .post("/api/staff/auth/logout")
      .set("Authorization", `Bearer ${staleStaffToken}`);
    expect(staleLogout.status).toBe(401);
    expect(staleLogout.body.code).toBe("SESSION_REVOKED");
  });

  it("Scopes brute-force throttling to superadmin & staff namespaces and blocks deactivated customer password resets", async () => {
    await request(app)
      .post("/api/platform/auth/login")
      .send({ email: "nobody@veyora.test", password: "wrong" });
    expect(loginThrottle.getAttempts("nobody@veyora.test", "superadmin")).toBe(1);

    await request(app)
      .post("/api/staff/auth/login")
      .send({ email: "nobody.staff@veyora.test", password: "wrong" });
    expect(loginThrottle.getAttempts("nobody.staff@veyora.test", "staff")).toBe(1);

    const owner = await User.create({
      name: "Cust Reset Owner",
      email: "cr.owner@veyora.test",
      password: "Password123!",
      role: "owner",
    });
    const store = await Store.create({
      name: "Cust Reset Store",
      slug: "cust-reset-store",
      drugLicenseNumber: "DL-CR-01",
      owner: owner._id,
      contact: { email: "cr@veyora.test", phone: "9000044444" },
      address: { street: "1 St", city: "Pune", state: "MH", zipCode: "411001" },
      status: "active",
    });
    const resetRaw = crypto.randomBytes(32).toString("hex");
    await CustomerAccount.create({
      store: store._id,
      name: "Deactivated Buyer",
      email: "deactivated@buyer.test",
      password: "Password123!",
      isActive: false,
      resetPasswordToken: crypto.createHash("sha256").update(resetRaw).digest("hex"),
      resetPasswordExpire: new Date(Date.now() + 3600000),
    });

    const resetAttempt = await request(app)
      .put(`/api/customer/auth/resetpassword/${resetRaw}`)
      .set("X-Store-Slug", "cust-reset-store")
      .send({ password: "NewPassword123" });
    expect(resetAttempt.status).toBe(400);
    expect(resetAttempt.body.code).toBe("INVALID_RESET_TOKEN");
  });
});
