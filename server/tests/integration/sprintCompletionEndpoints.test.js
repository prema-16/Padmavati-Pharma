const request = require("supertest");
const app = require("../../index");
const Store = require("../../models/Store");
const User = require("../../models/User");
const StoreMembership = require("../../models/StoreMembership");
const Category = require("../../models/Category");
const Product = require("../../models/Product");
const Order = require("../../models/Order");
const CustomerAccount = require("../../models/CustomerAccount");
const ContactInquiry = require("../../models/ContactInquiry");
const loginThrottle = require("../../middleware/loginThrottle");
const { clearTenantCache } = require("../../utils/tenantResolution");

describe("Completion Sprint — End-to-End Storefront, Inventory, Inquiries & Staff Lifecycle APIs", () => {
  let ownerAlpha;
  let staffAlpha;
  let ownerBeta;
  let ownerAlphaToken;
  let staffAlphaToken;
  let storeAlpha;
  let storeBeta;
  let storeSuspended;
  let productAlpha;

  beforeEach(async () => {
    loginThrottle.resetAll();
    clearTenantCache();

    ownerAlpha = await User.create({
      name: "Alpha Owner",
      email: "owner.alpha@veyora.test",
      password: "Password123!",
      role: "owner",
      isEmailVerified: true,
    });

    staffAlpha = await User.create({
      name: "Alpha Warehouse Staff",
      email: "warehouse@veyora.test",
      password: "Password123!",
      role: "staff",
      isEmailVerified: true,
    });

    ownerBeta = await User.create({
      name: "Beta Owner",
      email: "owner.beta@veyora.test",
      password: "Password123!",
      role: "owner",
      isEmailVerified: true,
    });

    storeAlpha = await Store.create({
      name: "Alpha Pharma Hub",
      slug: "alpha-hub",
      drugLicenseNumber: "DL-A-101",
      owner: ownerAlpha._id,
      contact: { email: "alpha@veyora.test", phone: "9000011111" },
      address: { street: "1 Alpha Rd", city: "Pune", state: "Maharashtra", zipCode: "411001" },
      branding: { primaryColor: "#1D4ED8", secondaryColor: "#10B981", tagline: "Fast Cold Chain" },
      status: "active",
    });

    storeBeta = await Store.create({
      name: "Beta Chemist Store",
      slug: "beta-chemist",
      drugLicenseNumber: "DL-B-202",
      owner: ownerBeta._id,
      contact: { email: "beta@veyora.test", phone: "9000022222" },
      address: { street: "2 Beta Rd", city: "Mumbai", state: "Maharashtra", zipCode: "400001" },
      status: "active",
    });

    storeSuspended = await Store.create({
      name: "Suspended Chemists",
      slug: "suspended-chem",
      drugLicenseNumber: "DL-S-303",
      owner: ownerAlpha._id,
      contact: { email: "susp@veyora.test", phone: "9000033333" },
      address: { street: "3 Susp Rd", city: "Delhi", state: "Delhi", zipCode: "110001" },
      status: "suspended",
    });

    await StoreMembership.create({
      store: storeAlpha._id,
      user: ownerAlpha._id,
      role: "owner",
      status: "active",
    });

    await StoreMembership.create({
      store: storeAlpha._id,
      user: staffAlpha._id,
      role: "staff",
      permissions: ["inventory:read", "inventory:adjust"],
      status: "active",
    });

    await StoreMembership.create({
      store: storeBeta._id,
      user: ownerBeta._id,
      role: "owner",
      status: "active",
    });

    const catAlpha = await Category.create({
      store: storeAlpha._id,
      name: "Antibiotics",
      slug: "antibiotics",
    });

    productAlpha = await Product.create({
      store: storeAlpha._id,
      name: "Amoxicillin 500mg",
      description: "Broad spectrum capsule",
      category: catAlpha._id,
      manufacturer: "Cipla",
      expiryDate: new Date(Date.now() + 180 * 86400000),
      mrp: 150,
      distributorPrice: 110,
      stock: 25,
    });

    await Product.create({
      store: storeAlpha._id,
      name: "Out of Stock Syrup",
      description: "Zero stock SKU",
      category: catAlpha._id,
      manufacturer: "Sun Pharma",
      expiryDate: new Date(Date.now() + 180 * 86400000),
      mrp: 90,
      distributorPrice: 70,
      stock: 0,
    });

    const ownerLogin = await request(app)
      .post("/api/staff/auth/login")
      .send({ email: "owner.alpha@veyora.test", password: "Password123!" });
    ownerAlphaToken = ownerLogin.body.token;

    const staffLogin = await request(app)
      .post("/api/staff/auth/login")
      .send({ email: "warehouse@veyora.test", password: "Password123!" });
    staffAlphaToken = staffLogin.body.token;
  });

  it("GET /api/storefront/stores lists active non-sensitive stores only", async () => {
    const res = await request(app).get("/api/storefront/stores");
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const slugs = res.body.stores.map((s) => s.slug);
    expect(slugs).toContain("alpha-hub");
    expect(slugs).toContain("beta-chemist");
    expect(slugs).not.toContain("suspended-chem");

    const alphaItem = res.body.stores.find((s) => s.slug === "alpha-hub");
    expect(alphaItem.drugLicenseNumber).toBeUndefined();
    expect(alphaItem.contact).toBeUndefined();
    expect(alphaItem.owner).toBeUndefined();
    expect(alphaItem.branding.primaryColor).toBe("#1D4ED8");
  });

  it("GET /api/products?inStock=true excludes zero-stock products", async () => {
    const res = await request(app)
      .get("/api/products?inStock=true")
      .set("X-Store-Slug", "alpha-hub");
    expect(res.status).toBe(200);
    expect(res.body.products).toHaveLength(1);
    expect(res.body.products[0].name).toBe("Amoxicillin 500mg");
  });

  it("POST /api/storefront/inquiries persists platform and store-scoped inquiries with tenant isolation", async () => {
    const platRes = await request(app).post("/api/storefront/inquiries").send({
      name: "Partner Lead",
      email: "lead@partner.test",
      subject: "Partnership / Registration",
      message: "Interested in onboarding 3 branches.",
    });
    expect(platRes.status).toBe(201);

    const storeRes = await request(app)
      .post("/api/storefront/inquiries")
      .set("X-Store-Slug", "alpha-hub")
      .send({
        name: "Dr. Buyer",
        email: "buyer@clinic.test",
        subject: "Product Enquiry",
        message: "Need quote for 500 boxes of Amoxicillin.",
      });
    expect(storeRes.status).toBe(201);

    const alphaList = await request(app)
      .get("/api/admin/inquiries")
      .set("X-Store-Slug", "alpha-hub")
      .set("Authorization", `Bearer ${ownerAlphaToken}`);
    expect(alphaList.status).toBe(200);
    expect(alphaList.body.inquiries).toHaveLength(1);
    expect(alphaList.body.inquiries[0].email).toBe("buyer@clinic.test");

    const updRes = await request(app)
      .put(`/api/admin/inquiries/${alphaList.body.inquiries[0]._id}/status`)
      .set("X-Store-Slug", "alpha-hub")
      .set("Authorization", `Bearer ${ownerAlphaToken}`)
      .send({ status: "resolved" });
    expect(updRes.status).toBe(200);
    expect(updRes.body.inquiry.status).toBe("resolved");

    const platCount = await ContactInquiry.countDocuments({ store: null });
    expect(platCount).toBe(1);
  });

  it("adjusts inventory stock and records InventoryLog with permission and floor guards", async () => {
    const overDeduct = await request(app)
      .post(`/api/admin/inventory/${productAlpha._id}/adjust`)
      .set("X-Store-Slug", "alpha-hub")
      .set("Authorization", `Bearer ${staffAlphaToken}`)
      .send({ delta: -100, notes: "Invalid writeoff" });
    expect(overDeduct.status).toBe(400);

    const addStock = await request(app)
      .post(`/api/admin/inventory/${productAlpha._id}/adjust`)
      .set("X-Store-Slug", "alpha-hub")
      .set("Authorization", `Bearer ${staffAlphaToken}`)
      .send({ delta: 15, notes: "Supplier batch arrived" });
    expect(addStock.status).toBe(200);
    expect(addStock.body.product.stock).toBe(40);
    expect(addStock.body.log.stockBefore).toBe(25);
    expect(addStock.body.log.stockAfter).toBe(40);

    const logsRes = await request(app)
      .get("/api/admin/inventory-logs")
      .set("X-Store-Slug", "alpha-hub")
      .set("Authorization", `Bearer ${staffAlphaToken}`);
    expect(logsRes.status).toBe(200);
    expect(logsRes.body.logs).toHaveLength(1);
    expect(logsRes.body.logs[0].notes).toBe("Supplier batch arrived");
  });

  it("invites new staff with activation token and supports staff forgot/reset password", async () => {
    const invRes = await request(app)
      .post("/api/store-admin/staff/invite")
      .set("X-Store-Slug", "alpha-hub")
      .set("Authorization", `Bearer ${ownerAlphaToken}`)
      .send({
        name: "Invited Dispenser",
        email: "dispenser@veyora.test",
        role: "manager",
        permissions: ["orders:manage"],
      });
    expect(invRes.status).toBe(201);
    expect(invRes.body.isNewAccount).toBe(true);

    const invitedUser = await User.findOne({ email: "dispenser@veyora.test" }).select("+resetPasswordToken");
    expect(invitedUser.isEmailVerified).toBe(false);
    expect(invitedUser.resetPasswordToken).toBeTruthy();

    const resendRes = await request(app)
      .post(`/api/store-admin/staff/${invRes.body.membership._id}/resend-invite`)
      .set("X-Store-Slug", "alpha-hub")
      .set("Authorization", `Bearer ${ownerAlphaToken}`);
    expect(resendRes.status).toBe(200);

    const forgotRes = await request(app)
      .post("/api/staff/auth/forgotpassword")
      .send({ email: "warehouse@veyora.test" });
    expect(forgotRes.status).toBe(200);
    expect(forgotRes.body.success).toBe(true);
  });

  it("includes end-of-day orders in same-day sales reports and enforces valid date ranges", async () => {
    const buyer = await CustomerAccount.create({
      store: storeAlpha._id,
      name: "Same Day Buyer",
      email: "sameday@clinic.test",
      password: "Password123!",
      companyName: "Same Day Clinic",
      licenseNumber: "DL-SD-01",
    });

    const todayStr = new Date().toISOString().slice(0, 10);
    await Order.create({
      store: storeAlpha._id,
      user: buyer._id,
      userModel: "CustomerAccount",
      orderNumber: "ORD-SAMEDAY-1",
      items: [{ product: productAlpha._id, quantity: 2, price: 110, gst: 26.4, total: 246.4 }],
      shippingAddress: { street: "1 Main", city: "Pune", state: "Maharashtra", zipCode: "411001" },
      subtotal: 220,
      gstAmount: 26.4,
      totalPrice: 246.4,
      createdAt: new Date(`${todayStr}T15:30:00.000Z`),
    });

    const okRes = await request(app)
      .get(`/api/admin/reports/sales?startDate=${todayStr}&endDate=${todayStr}`)
      .set("X-Store-Slug", "alpha-hub")
      .set("Authorization", `Bearer ${ownerAlphaToken}`);
    expect(okRes.status).toBe(200);
    expect(okRes.body.totalOrders).toBe(1);
    expect(okRes.body.totalRevenue).toBeCloseTo(246.4, 2);

    const badRes = await request(app)
      .get("/api/admin/reports/sales?startDate=not-a-date&endDate=2026-12-05")
      .set("X-Store-Slug", "alpha-hub")
      .set("Authorization", `Bearer ${ownerAlphaToken}`);
    expect(badRes.status).toBe(400);

    const invertedRes = await request(app)
      .get("/api/admin/reports/sales?startDate=2026-12-10&endDate=2026-12-01")
      .set("X-Store-Slug", "alpha-hub")
      .set("Authorization", `Bearer ${ownerAlphaToken}`);
    expect(invertedRes.status).toBe(400);
  });

  it("preserves 0% GST products accurately in storefront cart totals", async () => {
    const zeroGstProduct = await Product.create({
      store: storeAlpha._id,
      name: "Essential Oral Saline",
      description: "0% GST item",
      category: productAlpha.category,
      manufacturer: "Cipla",
      expiryDate: new Date(Date.now() + 180 * 86400000),
      mrp: 100,
      distributorPrice: 80,
      gstPercentage: 0,
      stock: 10,
    });

    const regRes = await request(app)
      .post("/api/customer/auth/register")
      .set("X-Store-Slug", "alpha-hub")
      .send({
        name: "Zero GST Buyer",
        email: "zerogst@clinic.test",
        password: "Password123!",
        companyName: "Care Clinic",
        licenseNumber: "DL-ZG-01",
      });
    expect(regRes.status).toBe(201);

    const cartRes = await request(app)
      .post("/api/cart/add")
      .set("X-Store-Slug", "alpha-hub")
      .set("Authorization", `Bearer ${regRes.body.token}`)
      .send({ productId: zeroGstProduct._id, quantity: 2 });
    expect(cartRes.status).toBe(200);
    expect(cartRes.body.cart.subtotal).toBe(160);
    expect(cartRes.body.cart.gstAmount).toBe(0);
    expect(cartRes.body.cart.total).toBe(160);
  });
});
