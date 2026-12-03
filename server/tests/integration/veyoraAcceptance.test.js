const request = require("supertest");
const mongoose = require("mongoose");
const nodemailer = require("nodemailer");
const app = require("../../index");
const User = require("../../models/User");
const Store = require("../../models/Store");
const StoreMembership = require("../../models/StoreMembership");
const CustomerAccount = require("../../models/CustomerAccount");
const Category = require("../../models/Category");
const Product = require("../../models/Product");
const Cart = require("../../models/Cart");
const Order = require("../../models/Order");
const InventoryLog = require("../../models/InventoryLog");
const PlatformAuditLog = require("../../models/PlatformAuditLog");
const PlatformIdempotency = require("../../models/PlatformIdempotency");
const loginThrottle = require("../../middleware/loginThrottle");
const { clearTenantCache } = require("../../utils/tenantResolution");

function extractActivationToken(mail) {
  const match = String(mail?.html || "").match(/\/activate-owner\/([a-f0-9]{64})/i);
  return match ? match[1] : null;
}

describe("Stage 2.8 — Veyora Brand Finalization & 15-Step End-to-End Acceptance", () => {
  let superAdminToken;
  let sentEmails;
  let transportSpy;
  let previousClientUrl;

  beforeEach(async () => {
    loginThrottle.resetAll();
    clearTenantCache();
    sentEmails = [];
    previousClientUrl = process.env.CLIENT_URL;
    process.env.CLIENT_URL = "http://localhost:5173";

    transportSpy = jest.spyOn(nodemailer, "createTransport").mockImplementation(() => ({
      options: { host: "smtp.mock.local", port: 587 },
      sendMail: async (mail) => {
        sentEmails.push(mail);
        return { messageId: `veyora-mock-${sentEmails.length}` };
      },
    }));

    await User.create({
      name: "Veyora Operator",
      email: "operator@veyora.test",
      password: "SuperPassword123!",
      role: "owner",
      isSuperAdmin: true,
      isActive: true,
    });

    const saLoginRes = await request(app)
      .post("/api/platform/auth/login")
      .send({ email: "operator@veyora.test", password: "SuperPassword123!" });
    expect(saLoginRes.status).toBe(200);
    superAdminToken = saLoginRes.body.token;
  });

  afterEach(() => {
    if (previousClientUrl === undefined) delete process.env.CLIENT_URL;
    else process.env.CLIENT_URL = previousClientUrl;
    jest.restoreAllMocks();
  });

  describe("Complete 15-Step Clean-Tenant End-to-End SaaS Journey", () => {
    it("executes all 15 onboarding, activation, branding, catalog, commerce, isolation, suspend/reactivate, and token-reuse checks", async () => {
      // Root API reports Veyora branding cleanly
      const rootRes = await request(app).get("/");
      expect(rootRes.status).toBe(200);
      expect(rootRes.body.name).toBe("Veyora Multi-Tenant API");

      // Step 2: Super Admin creates Pharmacy Alpha
      const alphaCreate = await request(app)
        .post("/api/platform/stores")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .set("Idempotency-Key", "e2e-alpha-create")
        .send({
          name: "Pharmacy Alpha",
          slug: "pharmacy-alpha",
          drugLicenseNumber: "DL-ALPHA-2026",
          ownerName: "Alice Alpha",
          ownerEmail: "owner@alpha-veyora.test",
          contact: { email: "contact@alpha-veyora.test", phone: "+91 9000010001" },
          address: { street: "1 Alpha Lane", city: "Pune", state: "MH", zipCode: "411001" },
        });
      expect(alphaCreate.status).toBe(201);
      const alphaStoreId = alphaCreate.body.store._id;

      // Step 3: Super Admin creates Pharmacy Beta
      const betaCreate = await request(app)
        .post("/api/platform/stores")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .set("Idempotency-Key", "e2e-beta-create")
        .send({
          name: "Pharmacy Beta",
          slug: "pharmacy-beta",
          drugLicenseNumber: "DL-BETA-2026",
          ownerName: "Bharat Beta",
          ownerEmail: "owner@beta-veyora.test",
          contact: { email: "contact@beta-veyora.test", phone: "+91 9000020002" },
          address: { street: "2 Beta Marg", city: "Surat", state: "GJ", zipCode: "395001" },
        });
      expect(betaCreate.status).toBe(201);
      const betaStoreId = betaCreate.body.store._id;

      // Step 4: Both pharmacies begin with strictly empty tenant-specific collections
      for (const sid of [alphaStoreId, betaStoreId]) {
        expect(await Category.countDocuments({ store: sid })).toBe(0);
        expect(await Product.countDocuments({ store: sid })).toBe(0);
        expect(await CustomerAccount.countDocuments({ store: sid })).toBe(0);
        expect(await Cart.countDocuments({ store: sid })).toBe(0);
        expect(await Order.countDocuments({ store: sid })).toBe(0);
        expect(await InventoryLog.countDocuments({ store: sid })).toBe(0);
      }

      // Emails sent with Veyora Manage branding (no PD Nexora / no Padmavati)
      expect(sentEmails).toHaveLength(2);
      const alphaMail = sentEmails.find((m) => m.to === "owner@alpha-veyora.test");
      const betaMail = sentEmails.find((m) => m.to === "owner@beta-veyora.test");
      expect(alphaMail.subject).toContain("Veyora");
      expect(alphaMail.html).toContain("Veyora Manage");
      expect(alphaMail.html).not.toMatch(/PD Nexora|Padmavati/i);

      const alphaTokenRaw = extractActivationToken(alphaMail);
      const betaTokenRaw = extractActivationToken(betaMail);
      expect(alphaTokenRaw).toBeTruthy();
      expect(betaTokenRaw).toBeTruthy();

      // Step 5: Alpha owner verifies & activates account
      const alphaVerify = await request(app).get(`/api/staff/auth/activate/${alphaTokenRaw}`);
      expect(alphaVerify.status).toBe(200);
      expect(alphaVerify.body.stores[0].slug).toBe("pharmacy-alpha");

      const alphaActivate = await request(app)
        .put(`/api/staff/auth/activate/${alphaTokenRaw}`)
        .send({ password: "AlphaOwnerPass123" });
      expect(alphaActivate.status).toBe(200);
      expect(alphaActivate.body.user.isEmailVerified).toBe(true);

      // Step 6: Beta owner verifies & activates account
      const betaVerify = await request(app).get(`/api/staff/auth/activate/${betaTokenRaw}`);
      expect(betaVerify.status).toBe(200);
      expect(betaVerify.body.stores[0].slug).toBe("pharmacy-beta");

      const betaActivate = await request(app)
        .post("/api/staff/auth/activate")
        .send({ token: betaTokenRaw, password: "BetaOwnerPass456" });
      expect(betaActivate.status).toBe(200);
      expect(betaActivate.body.user.isEmailVerified).toBe(true);

      // Step 7: Both owners sign in independently
      const [alphaLogin, betaLogin] = await Promise.all([
        request(app)
          .post("/api/staff/auth/login")
          .send({ email: "owner@alpha-veyora.test", password: "AlphaOwnerPass123" }),
        request(app)
          .post("/api/staff/auth/login")
          .send({ email: "owner@beta-veyora.test", password: "BetaOwnerPass456" }),
      ]);
      expect(alphaLogin.status).toBe(200);
      expect(betaLogin.status).toBe(200);
      const alphaOwnerToken = alphaLogin.body.token;
      const betaOwnerToken = betaLogin.body.token;

      // Step 8: Each owner configures independent branding & storefront settings
      const alphaBrandSave = await request(app)
        .put("/api/admin/settings")
        .set("X-Store-Slug", "pharmacy-alpha")
        .set("Authorization", `Bearer ${alphaOwnerToken}`)
        .send({
          name: "Alpha MedSupply Pro",
          branding: {
            primaryColor: "#0F766E",
            secondaryColor: "#14B8A6",
            tagline: "Alpha Clinical Wholesale",
            logo: "/uploads/alpha-brand.png",
          },
          settings: {
            currency: "INR",
            minOrderAmount: 200,
            orderNumberPrefix: "ALP",
          },
        });
      expect(alphaBrandSave.status).toBe(200);

      const betaBrandSave = await request(app)
        .put("/api/admin/settings")
        .set("X-Store-Slug", "pharmacy-beta")
        .set("Authorization", `Bearer ${betaOwnerToken}`)
        .send({
          name: "Beta Chemist Hub",
          branding: {
            primaryColor: "#4338CA",
            secondaryColor: "#059669",
            tagline: "Beta Fast Pharma",
            logo: "/uploads/beta-brand.png",
          },
          settings: {
            currency: "INR",
            minOrderAmount: 100,
            orderNumberPrefix: "BET",
          },
        });
      expect(betaBrandSave.status).toBe(200);

      // Step 9: Each owner creates categories and products in its own store
      const alphaCat = await request(app)
        .post("/api/categories")
        .set("X-Store-Slug", "pharmacy-alpha")
        .set("Authorization", `Bearer ${alphaOwnerToken}`)
        .send({ name: "Alpha Antibiotics" });
      expect(alphaCat.status).toBe(201);

      const betaCat = await request(app)
        .post("/api/categories")
        .set("X-Store-Slug", "pharmacy-beta")
        .set("Authorization", `Bearer ${betaOwnerToken}`)
        .send({ name: "Beta Cardiology" });
      expect(betaCat.status).toBe(201);

      const alphaProd = await request(app)
        .post("/api/products")
        .set("X-Store-Slug", "pharmacy-alpha")
        .set("Authorization", `Bearer ${alphaOwnerToken}`)
        .send({
          name: "Alpha Amoxicillin 500mg",
          description: "Alpha antibiotic pack",
          category: alphaCat.body.category._id,
          manufacturer: "Alpha Labs",
          expiryDate: new Date(Date.now() + 86400000 * 365).toISOString(),
          mrp: 300,
          distributorPrice: 250,
          stock: 40,
        });
      expect(alphaProd.status).toBe(201);

      const betaProd = await request(app)
        .post("/api/products")
        .set("X-Store-Slug", "pharmacy-beta")
        .set("Authorization", `Bearer ${betaOwnerToken}`)
        .send({
          name: "Beta Atorvastatin 20mg",
          description: "Beta cardiac pack",
          category: betaCat.body.category._id,
          manufacturer: "Beta Health",
          expiryDate: new Date(Date.now() + 86400000 * 365).toISOString(),
          mrp: 400,
          distributorPrice: 320,
          stock: 25,
        });
      expect(betaProd.status).toBe(201);

      // Step 10: Customer registers and visits each storefront independently
      const [alphaCfg, betaCfg] = await Promise.all([
        request(app).get("/api/storefront/config").set("X-Store-Slug", "pharmacy-alpha"),
        request(app).get("/api/storefront/config").set("X-Store-Slug", "pharmacy-beta"),
      ]);
      expect(alphaCfg.status).toBe(200);
      expect(alphaCfg.body.store.name).toBe("Alpha MedSupply Pro");
      expect(alphaCfg.body.store.branding.primaryColor).toBe("#0F766E");
      expect(betaCfg.status).toBe(200);
      expect(betaCfg.body.store.name).toBe("Beta Chemist Hub");
      expect(betaCfg.body.store.branding.primaryColor).toBe("#4338CA");

      const custAlphaReg = await request(app)
        .post("/api/customer/auth/register")
        .set("X-Store-Slug", "pharmacy-alpha")
        .send({
          name: "Buyer A",
          email: "buyer@clinic.test",
          password: "BuyerPassAlpha1!",
          companyName: "Alpha Clinic",
          licenseNumber: "DL-BUYER-A",
        });
      expect(custAlphaReg.status).toBe(201);
      const custAlphaToken = custAlphaReg.body.token;

      const custBetaReg = await request(app)
        .post("/api/customer/auth/register")
        .set("X-Store-Slug", "pharmacy-beta")
        .send({
          name: "Buyer B",
          email: "buyer@clinic.test",
          password: "BuyerPassBeta2!",
          companyName: "Beta Clinic",
          licenseNumber: "DL-BUYER-B",
        });
      expect(custBetaReg.status).toBe(201);
      const custBetaToken = custBetaReg.body.token;

      // Step 11: Customers add products to cart and place orders cleanly
      const alphaAddCart = await request(app)
        .post("/api/cart/add")
        .set("X-Store-Slug", "pharmacy-alpha")
        .set("Authorization", `Bearer ${custAlphaToken}`)
        .send({ productId: alphaProd.body.product._id, quantity: 2 });
      expect(alphaAddCart.status).toBe(200);

      const betaAddCart = await request(app)
        .post("/api/cart/add")
        .set("X-Store-Slug", "pharmacy-beta")
        .set("Authorization", `Bearer ${custBetaToken}`)
        .send({ productId: betaProd.body.product._id, quantity: 1 });
      expect(betaAddCart.status).toBe(200);

      const shipping = {
        companyName: "Clinic Pharmacy",
        contactPerson: "Buyer",
        phone: "9876543210",
        street: "12 Wellness Rd",
        city: "Pune",
        state: "MH",
        zipCode: "411001",
        country: "India",
      };

      const alphaOrder = await request(app)
        .post("/api/orders")
        .set("X-Store-Slug", "pharmacy-alpha")
        .set("Authorization", `Bearer ${custAlphaToken}`)
        .send({ shippingAddress: shipping, paymentMethod: "COD" });
      expect(alphaOrder.status).toBe(201);
      expect(alphaOrder.body.order.orderNumber).toMatch(/^ALP-/);

      const betaOrder = await request(app)
        .post("/api/orders")
        .set("X-Store-Slug", "pharmacy-beta")
        .set("Authorization", `Bearer ${custBetaToken}`)
        .send({ shippingAddress: shipping, paymentMethod: "COD" });
      expect(betaOrder.status).toBe(201);
      expect(betaOrder.body.order.orderNumber).toMatch(/^BET-/);

      // Step 12: Alpha cannot access Beta's products, customers, carts, orders, staff, or reports
      const betaProdId = betaProd.body.product._id;
      const betaOrderId = betaOrder.body.order._id;

      const [
        crossProdDetail,
        crossOwnerAdminDash,
        crossOwnerOrders,
        crossOwnerOrderDetail,
        crossOwnerUsers,
        crossOwnerStaff,
        crossOwnerSales,
        crossCustBetaCart,
        crossCustBetaOrder,
        headerConflictSpoof,
      ] = await Promise.all([
        request(app).get(`/api/products/${betaProdId}`).set("X-Store-Slug", "pharmacy-alpha"),
        request(app).get("/api/admin/dashboard").set("X-Store-Slug", "pharmacy-beta").set("Authorization", `Bearer ${alphaOwnerToken}`),
        request(app).get("/api/admin/orders").set("X-Store-Slug", "pharmacy-beta").set("Authorization", `Bearer ${alphaOwnerToken}`),
        request(app).get(`/api/orders/${betaOrderId}`).set("X-Store-Slug", "pharmacy-alpha").set("Authorization", `Bearer ${alphaOwnerToken}`),
        request(app).get("/api/admin/users").set("X-Store-Slug", "pharmacy-beta").set("Authorization", `Bearer ${alphaOwnerToken}`),
        request(app).get("/api/store-admin/staff").set("X-Store-Slug", "pharmacy-beta").set("Authorization", `Bearer ${alphaOwnerToken}`),
        request(app).get("/api/admin/reports/sales").set("X-Store-Slug", "pharmacy-beta").set("Authorization", `Bearer ${alphaOwnerToken}`),
        request(app).post("/api/cart/add").set("X-Store-Slug", "pharmacy-alpha").set("Authorization", `Bearer ${custAlphaToken}`).send({ productId: betaProdId, quantity: 1 }),
        request(app).get(`/api/orders/${betaOrderId}`).set("X-Store-Slug", "pharmacy-alpha").set("Authorization", `Bearer ${custAlphaToken}`),
        request(app).get("/api/products").set("X-Store-Slug", "pharmacy-alpha").set("X-Store-Id", betaStoreId),
      ]);

      expect(crossProdDetail.status).toBe(404);
      expect(crossOwnerAdminDash.status).toBe(403);
      expect(crossOwnerAdminDash.body.code).toBe("NO_STORE_MEMBERSHIP");
      expect(crossOwnerOrders.status).toBe(403);
      expect(crossOwnerOrderDetail.status).toBe(404);
      expect(crossOwnerUsers.status).toBe(403);
      expect(crossOwnerStaff.status).toBe(403);
      expect(crossOwnerSales.status).toBe(403);
      expect(crossCustBetaCart.status).toBe(404);
      expect(crossCustBetaOrder.status).toBe(404);
      expect(headerConflictSpoof.status).toBe(400);
      expect(headerConflictSpoof.body.code).toBe("TENANT_CONFLICT");

      // Step 13: Suspend Alpha -> blocks Alpha storefront & admin operations; Beta continues unimpaired
      const suspendAlpha = await request(app)
        .put(`/api/platform/stores/${alphaStoreId}/status`)
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({ status: "suspended", reason: "Inspection hold" });
      expect(suspendAlpha.status).toBe(200);

      const [suspCfg, suspProds, suspCart, suspAdmin, betaStillOk] = await Promise.all([
        request(app).get("/api/storefront/config").set("X-Store-Slug", "pharmacy-alpha"),
        request(app).get("/api/products").set("X-Store-Slug", "pharmacy-alpha"),
        request(app).get("/api/cart").set("X-Store-Slug", "pharmacy-alpha").set("Authorization", `Bearer ${custAlphaToken}`),
        request(app).get("/api/admin/dashboard").set("X-Store-Slug", "pharmacy-alpha").set("Authorization", `Bearer ${alphaOwnerToken}`),
        request(app).get("/api/storefront/config").set("X-Store-Slug", "pharmacy-beta"),
      ]);
      expect(suspCfg.status).toBe(403);
      expect(suspCfg.body.code).toBe("TENANT_SUSPENDED");
      expect(suspProds.status).toBe(403);
      expect(suspCart.status).toBe(403);
      expect(suspAdmin.status).toBe(403);
      expect(betaStillOk.status).toBe(200);

      // Step 14: Reactivate Alpha -> expected storefront & admin access returns
      const reactivateAlpha = await request(app)
        .put(`/api/platform/stores/${alphaStoreId}/status`)
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({ status: "active" });
      expect(reactivateAlpha.status).toBe(200);

      const [restoredCfg, restoredAdmin] = await Promise.all([
        request(app).get("/api/storefront/config").set("X-Store-Slug", "pharmacy-alpha"),
        request(app).get("/api/admin/dashboard").set("X-Store-Slug", "pharmacy-alpha").set("Authorization", `Bearer ${alphaOwnerToken}`),
      ]);
      expect(restoredCfg.status).toBe(200);
      expect(restoredAdmin.status).toBe(200);

      // Step 15: Verify owner activation links cannot be reused
      const [reuseAlpha, reuseBeta] = await Promise.all([
        request(app).put(`/api/staff/auth/activate/${alphaTokenRaw}`).send({ password: "NewPassword123" }),
        request(app).post("/api/staff/auth/activate").send({ token: betaTokenRaw, password: "NewPassword123" }),
      ]);
      expect(reuseAlpha.status).toBe(400);
      expect(reuseAlpha.body.code).toBe("INVALID_OR_EXPIRED_ACTIVATION_TOKEN");
      expect(reuseBeta.status).toBe(400);
      expect(reuseBeta.body.code).toBe("INVALID_OR_EXPIRED_ACTIVATION_TOKEN");

      // Audit logs captured complete lifecycle
      const alphaAudit = await PlatformAuditLog.find({ targetStore: alphaStoreId });
      const alphaActions = alphaAudit.map((a) => a.action);
      expect(alphaActions).toEqual(
        expect.arrayContaining(["STORE_ONBOARDED", "OWNER_ACTIVATED", "STORE_SUSPENDED", "STORE_REACTIVATED"])
      );
    });
  });

  describe("Stage 2.7/2.8 Onboarding Atomicity, Standalone Fail-Closed & Concurrency Safety", () => {
    it("rolls back Store and owner User atomically when StoreMembership creation fails mid-transaction", async () => {
      const memSpy = jest
        .spyOn(StoreMembership, "create")
        .mockRejectedValueOnce(new Error("Simulated membership failure"));

      const res = await request(app)
        .post("/api/platform/stores")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .set("Idempotency-Key", "rollback-tx-key-01")
        .send({
          name: "Rollback Pharmacy",
          slug: "rollback-pharma",
          drugLicenseNumber: "DL-ROLLBACK-01",
          ownerName: "Rollback Owner",
          ownerEmail: "owner@rollback.test",
        });

      expect(res.status).toBe(500);
      expect(memSpy).toHaveBeenCalledTimes(1);

      // Zero partial/orphan records persisted
      expect(await Store.countDocuments({ slug: "rollback-pharma" })).toBe(0);
      expect(await User.countDocuments({ email: "owner@rollback.test" })).toBe(0);
      expect(await StoreMembership.countDocuments()).toBe(0);
      expect(await PlatformAuditLog.countDocuments()).toBe(0);
      expect(await PlatformIdempotency.countDocuments({ key: "rollback-tx-key-01" })).toBe(0);
    });

    it("fails closed on standalone MongoDB without replica-set transactions (zero non-atomic fallback writes)", async () => {
      const txUnsupportedErr = Object.assign(
        new Error("Transaction numbers are only allowed on a replica set member or mongos"),
        { code: 20, codeName: "IllegalOperation" }
      );

      jest.spyOn(mongoose, "startSession").mockResolvedValueOnce({
        withTransaction: async () => {
          throw txUnsupportedErr;
        },
        endSession: async () => {},
      });

      const res = await request(app)
        .post("/api/platform/stores")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .set("Idempotency-Key", "standalone-guard-01")
        .send({
          name: "Standalone Blocked Store",
          slug: "standalone-blocked",
          drugLicenseNumber: "DL-STANDALONE-01",
          ownerName: "Standalone Owner",
          ownerEmail: "owner@standalone.test",
        });

      expect(res.status).toBe(503);
      expect(res.body.code).toBe("ATOMIC_TRANSACTION_REQUIRED");
      expect(await Store.countDocuments({ slug: "standalone-blocked" })).toBe(0);
      expect(await User.countDocuments({ email: "owner@standalone.test" })).toBe(0);
      expect(await StoreMembership.countDocuments()).toBe(0);
      expect(await PlatformIdempotency.countDocuments({ key: "standalone-guard-01" })).toBe(0);
    });

    it("handles concurrent duplicate onboarding submissions safely without creating duplicate tenants or owners", async () => {
      const payload = {
        name: "Race Pharmacy",
        slug: "race-pharmacy",
        drugLicenseNumber: "DL-RACE-01",
        ownerName: "Race Owner",
        ownerEmail: "owner@race.test",
      };

      const [r1, r2] = await Promise.all([
        request(app)
          .post("/api/platform/stores")
          .set("Authorization", `Bearer ${superAdminToken}`)
          .send(payload),
        request(app)
          .post("/api/platform/stores")
          .set("Authorization", `Bearer ${superAdminToken}`)
          .send(payload),
      ]);

      const statuses = [r1.status, r2.status].sort((a, b) => a - b);
      expect(statuses[0]).toBe(201);
      expect([409, 400]).toContain(statuses[1]);

      expect(await Store.countDocuments({ slug: "race-pharmacy" })).toBe(1);
      expect(await User.countDocuments({ email: "owner@race.test" })).toBe(1);
      expect(await StoreMembership.countDocuments()).toBe(1);
      expect(await PlatformAuditLog.countDocuments({ action: "STORE_ONBOARDED" })).toBe(1);
    });

    it("invalidates prior activation token when Super Admin resends owner activation", async () => {
      const createRes = await request(app)
        .post("/api/platform/stores")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({
          name: "Resend Pharmacy",
          slug: "resend-pharmacy",
          drugLicenseNumber: "DL-RESEND-01",
          ownerName: "Resend Owner",
          ownerEmail: "owner@resend.test",
        });
      expect(createRes.status).toBe(201);

      const firstToken = extractActivationToken(sentEmails[0]);
      expect(firstToken).toBeTruthy();

      const resendRes = await request(app)
        .post(`/api/platform/stores/${createRes.body.store._id}/resend-activation`)
        .set("Authorization", `Bearer ${superAdminToken}`);
      expect(resendRes.status).toBe(200);
      expect(resendRes.body.activationEmailSent).toBe(true);
      expect(sentEmails).toHaveLength(2);

      const secondToken = extractActivationToken(sentEmails[1]);
      expect(secondToken).toBeTruthy();
      expect(secondToken).not.toBe(firstToken);

      // First token must now be invalid; second token activates cleanly
      const oldAttempt = await request(app)
        .put(`/api/staff/auth/activate/${firstToken}`)
        .send({ password: "StrongPassword123" });
      expect(oldAttempt.status).toBe(400);
      expect(oldAttempt.body.code).toBe("INVALID_OR_EXPIRED_ACTIVATION_TOKEN");

      const newAttempt = await request(app)
        .put(`/api/staff/auth/activate/${secondToken}`)
        .send({ password: "StrongPassword123" });
      expect(newAttempt.status).toBe(200);
    });
  });
});
