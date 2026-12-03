const request = require("supertest");
const app = require("../../index");
const Store = require("../../models/Store");
const User = require("../../models/User");
const StoreMembership = require("../../models/StoreMembership");
const CustomerAccount = require("../../models/CustomerAccount");
const Category = require("../../models/Category");
const Product = require("../../models/Product");
const Cart = require("../../models/Cart");
const Order = require("../../models/Order");
const Review = require("../../models/Review");
const InventoryLog = require("../../models/InventoryLog");
const loginThrottle = require("../../middleware/loginThrottle");
const { clearTenantCache } = require("../../utils/tenantResolution");

describe("Stage 2.6 — Two Independent Pharmacies Multi-Tenant Storefront Isolation", () => {
  let superAdminToken;
  let ownerAlpha;
  let ownerBeta;
  let staffAlpha;
  let alphaOwnerToken;
  let betaOwnerToken;
  let alphaStaffToken;

  let storeAlpha;
  let storeBeta;
  let storeSuspended;
  let storePending;

  let catAlpha;
  let catBeta;
  let prodAlpha;
  let prodBeta;

  let custAlpha;
  let custBeta;
  let custAlphaToken;
  let custBetaToken;

  const validShipping = {
    companyName: "Buyer Clinic LLP",
    contactPerson: "Dr. Patel",
    phone: "9876543210",
    street: "101 Pharmacy Ave",
    city: "Pune",
    state: "Maharashtra",
    zipCode: "411001",
    country: "India",
  };

  beforeEach(async () => {
    loginThrottle.resetAll();
    clearTenantCache();
    process.env.PLATFORM_DOMAIN = "saasplatform.com";

    // Owners, staff, and superadmin (clean platform, no Padmavati Tenant #1)
    const superAdmin = await User.create({
      name: "Platform Operator",
      email: "sa@veyora.test",
      password: "SuperPassword123!",
      role: "owner",
      isSuperAdmin: true,
    });

    ownerAlpha = await User.create({
      name: "Alpha Owner",
      email: "owner@alpha-pharma.test",
      password: "Password123!",
      role: "owner",
    });

    staffAlpha = await User.create({
      name: "Alpha Catalog Manager",
      email: "staff@alpha-pharma.test",
      password: "Password123!",
      role: "staff",
    });

    ownerBeta = await User.create({
      name: "Beta Owner",
      email: "owner@beta-chemist.test",
      password: "Password123!",
      role: "owner",
    });

    storeAlpha = await Store.create({
      name: "Alpha Wholesale Pharmacy",
      slug: "pharmacy-alpha",
      legalBusinessName: "Alpha Pharma Pvt Ltd",
      drugLicenseNumber: "DL-ALPHA-101",
      gstin: "27AABCA1234A1Z5",
      owner: ownerAlpha._id,
      contact: { email: "desk@alpha-pharma.test", phone: "+91 9000011111" },
      address: { street: "1 Alpha Plaza", city: "Nashik", state: "Maharashtra", zipCode: "422001", country: "India" },
      branding: {
        logo: "https://cdn.alpha.invalid/logo.png",
        primaryColor: "#2563EB",
        secondaryColor: "#10B981",
        tagline: "Alpha Cold-Chain & Wholesale Hub",
      },
      customDomain: {
        domain: "shop.alpha-pharma.invalid",
        isVerified: true,
        verifiedAt: new Date(),
      },
      settings: { currency: "INR", minOrderAmount: 500 },
      subscription: { plan: "enterprise", status: "active", maxProducts: 10000 },
      status: "active",
    });

    storeBeta = await Store.create({
      name: "Beta Chemist Distribution",
      slug: "pharmacy-beta",
      legalBusinessName: "Beta Medical Distributors",
      drugLicenseNumber: "DL-BETA-202",
      gstin: "27AABCB5678B1Z9",
      owner: ownerBeta._id,
      contact: { email: "desk@beta-chemist.test", phone: "+91 9000022222" },
      address: { street: "22 Beta Hub", city: "Pune", state: "Maharashtra", zipCode: "411004", country: "India" },
      branding: {
        logo: "/uploads/beta-logo.png",
        primaryColor: "#7C3AED",
        secondaryColor: "#059669",
        tagline: "Beta Rapid Generic Fulfillment",
      },
      customDomain: {
        domain: "shop.beta-unverified.invalid",
        isVerified: false,
      },
      settings: { currency: "INR", minOrderAmount: 250 },
      status: "active",
    });

    storeSuspended = await Store.create({
      name: "Suspended Pharmacy",
      slug: "pharmacy-suspended",
      drugLicenseNumber: "DL-SUSP-999",
      owner: ownerAlpha._id,
      contact: { email: "susp@test.invalid", phone: "9000099999" },
      address: { street: "9 Suspended", city: "Pune", state: "MH", zipCode: "411001" },
      branding: { logo: "https://cdn.susp.invalid/logo.png", primaryColor: "#DC2626" },
      status: "suspended",
    });

    storePending = await Store.create({
      name: "Pending Pharmacy",
      slug: "pharmacy-pending",
      drugLicenseNumber: "DL-PEND-888",
      owner: ownerBeta._id,
      contact: { email: "pend@test.invalid", phone: "9000088888" },
      address: { street: "8 Pending", city: "Mumbai", state: "MH", zipCode: "400001" },
      status: "pending_verification",
    });

    await StoreMembership.create({ store: storeAlpha._id, user: ownerAlpha._id, role: "owner", status: "active" });
    await StoreMembership.create({
      store: storeAlpha._id,
      user: staffAlpha._id,
      role: "staff",
      permissions: ["catalog:read", "catalog:write", "orders:read"],
      status: "active",
    });
    await StoreMembership.create({ store: storeBeta._id, user: ownerBeta._id, role: "owner", status: "active" });

    // Separate store categories & products
    catAlpha = await Category.create({ store: storeAlpha._id, name: "Alpha Antibiotics", isActive: true });
    catBeta = await Category.create({ store: storeBeta._id, name: "Beta Cardiac", isActive: true });

    prodAlpha = await Product.create({
      store: storeAlpha._id,
      name: "Amoxicillin Alpha 500",
      description: "Alpha store antibiotic",
      category: catAlpha._id,
      manufacturer: "AlphaLabs",
      expiryDate: new Date(Date.now() + 86400000 * 365),
      mrp: 150,
      distributorPrice: 120,
      stock: 10,
      gstPercentage: 12,
      isActive: true,
    });

    prodBeta = await Product.create({
      store: storeBeta._id,
      name: "Atorvastatin Beta 20",
      description: "Beta store cardiac formulation",
      category: catBeta._id,
      manufacturer: "BetaMeds",
      expiryDate: new Date(Date.now() + 86400000 * 365),
      mrp: 300,
      distributorPrice: 240,
      stock: 5,
      gstPercentage: 12,
      isActive: true,
    });

    // Separate customers per tenant
    custAlpha = await CustomerAccount.create({
      store: storeAlpha._id,
      name: "Alpha Buyer Clinic",
      email: "buyer@alpha-clinic.test",
      password: "PasswordAlpha123!",
      companyName: "Alpha Care",
      licenseNumber: "DL-BUY-A",
      phone: "9111111111",
    });
    custBeta = await CustomerAccount.create({
      store: storeBeta._id,
      name: "Beta Buyer Hospital",
      email: "buyer@beta-hospital.test",
      password: "PasswordBeta123!",
      companyName: "Beta Medical",
      licenseNumber: "DL-BUY-B",
      phone: "9222222222",
    });

    custAlphaToken = custAlpha.getSignedCustomerJwtToken();
    custBetaToken = custBeta.getSignedCustomerJwtToken();

    // Authenticate staff & superadmin through real endpoints
    const [saLoginRes, alphaOwnerRes, alphaStaffRes, betaOwnerRes] = await Promise.all([
      request(app).post("/api/platform/auth/login").send({ email: "sa@veyora.test", password: "SuperPassword123!" }),
      request(app).post("/api/staff/auth/login").send({ email: "owner@alpha-pharma.test", password: "Password123!" }),
      request(app).post("/api/staff/auth/login").send({ email: "staff@alpha-pharma.test", password: "Password123!" }),
      request(app).post("/api/staff/auth/login").send({ email: "owner@beta-chemist.test", password: "Password123!" }),
    ]);

    superAdminToken = saLoginRes.body.token;
    alphaOwnerToken = alphaOwnerRes.body.token;
    alphaStaffToken = alphaStaffRes.body.token;
    betaOwnerToken = betaOwnerRes.body.token;
  });

  describe("1-3 & 7. Catalog, Categories, Search, Filtering, and Details Isolation", () => {
    it("Alpha sees only Alpha products & categories; Beta sees only Beta products & categories", async () => {
      const [alphaProdRes, betaProdRes, alphaCatRes, betaCatRes] = await Promise.all([
        request(app).get("/api/products").set("X-Store-Slug", "pharmacy-alpha"),
        request(app).get("/api/products").set("X-Store-Slug", "pharmacy-beta"),
        request(app).get("/api/categories").set("X-Store-Slug", "pharmacy-alpha"),
        request(app).get("/api/categories").set("X-Store-Slug", "pharmacy-beta"),
      ]);

      expect(alphaProdRes.status).toBe(200);
      expect(alphaProdRes.body.total).toBe(1);
      expect(alphaProdRes.body.products.map((p) => p.name)).toEqual(["Amoxicillin Alpha 500"]);

      expect(betaProdRes.status).toBe(200);
      expect(betaProdRes.body.total).toBe(1);
      expect(betaProdRes.body.products.map((p) => p.name)).toEqual(["Atorvastatin Beta 20"]);

      expect(alphaCatRes.body.categories.map((c) => c.name)).toEqual(["Alpha Antibiotics"]);
      expect(betaCatRes.body.categories.map((c) => c.name)).toEqual(["Beta Cardiac"]);
    });

    it("resolves tenant catalogs cleanly via .localhost subdomain, platform subdomain, and verified custom domain", async () => {
      const [localSubRes, platformSubRes, customDomRes] = await Promise.all([
        request(app).get("/api/products").set("Origin", "http://pharmacy-alpha.localhost:5173"),
        request(app).get("/api/products").set("Origin", "https://pharmacy-beta.saasplatform.com"),
        request(app).get("/api/products").set("Origin", "https://shop.alpha-pharma.invalid"),
      ]);

      expect(localSubRes.status).toBe(200);
      expect(localSubRes.body.products[0].name).toBe("Amoxicillin Alpha 500");

      expect(platformSubRes.status).toBe(200);
      expect(platformSubRes.body.products[0].name).toBe("Atorvastatin Beta 20");

      expect(customDomRes.status).toBe(200);
      expect(customDomRes.body.products[0].name).toBe("Amoxicillin Alpha 500");
    });

    it("Alpha cannot open Beta product details or Beta product reviews (404 anti-enumeration)", async () => {
      const prodRes = await request(app)
        .get(`/api/products/${prodBeta._id}`)
        .set("X-Store-Slug", "pharmacy-alpha");
      expect(prodRes.status).toBe(404);

      const revRes = await request(app)
        .get(`/api/reviews/${prodBeta._id}`)
        .set("X-Store-Slug", "pharmacy-alpha");
      expect(revRes.status).toBe(404);
    });

    it("tenant-specific search and category filtering do not leak cross-tenant products", async () => {
      const searchBetaInAlpha = await request(app)
        .get("/api/products?search=Atorvastatin")
        .set("X-Store-Slug", "pharmacy-alpha");
      expect(searchBetaInAlpha.status).toBe(200);
      expect(searchBetaInAlpha.body.total).toBe(0);
      expect(searchBetaInAlpha.body.products).toHaveLength(0);

      const betaCatInAlpha = await request(app)
        .get(`/api/products?category=${catBeta._id}`)
        .set("X-Store-Slug", "pharmacy-alpha");
      expect(betaCatInAlpha.status).toBe(200);
      expect(betaCatInAlpha.body.total).toBe(0);
      expect(betaCatInAlpha.body.products).toHaveLength(0);
    });
  });

  describe("4-6 & 12-13. Carts, Wishlist, Orders, Reviews, Admin Scoping & Adversarial Protection", () => {
    it("Alpha carts & wishlists cannot contain Beta products", async () => {
      const cartRes = await request(app)
        .post("/api/cart/add")
        .set("X-Store-Slug", "pharmacy-alpha")
        .set("Authorization", `Bearer ${custAlphaToken}`)
        .send({ productId: prodBeta._id.toString(), quantity: 1 });
      expect(cartRes.status).toBe(404);

      const wishRes = await request(app)
        .post(`/api/wishlist/${prodBeta._id}`)
        .set("X-Store-Slug", "pharmacy-alpha")
        .set("Authorization", `Bearer ${custAlphaToken}`);
      expect(wishRes.status).toBe(404);

      const alphaCartCheck = await Cart.findOne({ store: storeAlpha._id, user: custAlpha._id });
      expect(alphaCartCheck).toBeNull();
    });

    it("Alpha customers cannot read Beta orders and Alpha/Beta admins cannot read or mutate cross-tenant resources", async () => {
      // Beta customer places a Beta order
      await request(app)
        .post("/api/cart/add")
        .set("X-Store-Slug", "pharmacy-beta")
        .set("Authorization", `Bearer ${custBetaToken}`)
        .send({ productId: prodBeta._id.toString(), quantity: 1 });

      const betaOrderRes = await request(app)
        .post("/api/orders")
        .set("X-Store-Slug", "pharmacy-beta")
        .set("Authorization", `Bearer ${custBetaToken}`)
        .send({ shippingAddress: validShipping, paymentMethod: "COD" });
      expect(betaOrderRes.status).toBe(201);
      const betaOrderId = betaOrderRes.body.order._id;

      // 1. Alpha customer with Alpha header cannot read Beta order by ID -> 404
      const crossOrderAlphaHeader = await request(app)
        .get(`/api/orders/${betaOrderId}`)
        .set("X-Store-Slug", "pharmacy-alpha")
        .set("Authorization", `Bearer ${custAlphaToken}`);
      expect(crossOrderAlphaHeader.status).toBe(404);

      // 2. Alpha customer with Beta header gets rejected at auth layer -> 401 TENANT_TOKEN_MISMATCH
      const crossOrderBetaHeader = await request(app)
        .get(`/api/orders/${betaOrderId}`)
        .set("X-Store-Slug", "pharmacy-beta")
        .set("Authorization", `Bearer ${custAlphaToken}`);
      expect(crossOrderBetaHeader.status).toBe(401);
      expect(crossOrderBetaHeader.body.code).toBe("TENANT_TOKEN_MISMATCH");

      // 3. Alpha customer order history shows 0 orders
      const alphaMyOrders = await request(app)
        .get("/api/orders")
        .set("X-Store-Slug", "pharmacy-alpha")
        .set("Authorization", `Bearer ${custAlphaToken}`);
      expect(alphaMyOrders.status).toBe(200);
      expect(alphaMyOrders.body.orders).toHaveLength(0);

      // 4. Alpha owner tries to access Beta dashboard, orders, products, categories, or mutate Beta records -> 403 NO_STORE_MEMBERSHIP
      const [
        crossDash,
        crossProdUpdate,
        crossOrderStatus,
        crossCatDelete,
      ] = await Promise.all([
        request(app).get("/api/admin/dashboard").set("X-Store-Slug", "pharmacy-beta").set("Authorization", `Bearer ${alphaOwnerToken}`),
        request(app).put(`/api/products/${prodBeta._id}`).set("X-Store-Slug", "pharmacy-beta").set("Authorization", `Bearer ${alphaOwnerToken}`).send({ stock: 999 }),
        request(app).put(`/api/admin/orders/${betaOrderId}/status`).set("X-Store-Slug", "pharmacy-beta").set("Authorization", `Bearer ${alphaOwnerToken}`).send({ status: "Delivered" }),
        request(app).delete(`/api/categories/${catBeta._id}`).set("X-Store-Slug", "pharmacy-beta").set("Authorization", `Bearer ${alphaOwnerToken}`),
      ]);

      expect(crossDash.status).toBe(403);
      expect(crossDash.body.code).toBe("NO_STORE_MEMBERSHIP");
      expect(crossProdUpdate.status).toBe(403);
      expect(crossOrderStatus.status).toBe(403);
      expect(crossCatDelete.status).toBe(403);

      // 5. Alpha owner under Alpha header cannot mutate Beta product/order/category IDs -> 404
      const [alphaTargetedBetaProd, alphaTargetedBetaOrder] = await Promise.all([
        request(app).put(`/api/products/${prodBeta._id}`).set("X-Store-Slug", "pharmacy-alpha").set("Authorization", `Bearer ${alphaOwnerToken}`).send({ stock: 999 }),
        request(app).put(`/api/admin/orders/${betaOrderId}/status`).set("X-Store-Slug", "pharmacy-alpha").set("Authorization", `Bearer ${alphaOwnerToken}`).send({ status: "Delivered" }),
      ]);
      expect(alphaTargetedBetaProd.status).toBe(404);
      expect(alphaTargetedBetaOrder.status).toBe(404);

      // Verify Beta records remain completely untouched
      const untouchedProdBeta = await Product.findById(prodBeta._id);
      expect(untouchedProdBeta.stock).toBe(4); // 5 - 1 ordered by Beta customer
      const untouchedOrderBeta = await Order.findById(betaOrderId);
      expect(untouchedOrderBeta.status).toBe("Pending");

      // 6. Alpha dashboard sees 0 Beta orders / $0 Beta revenue
      const alphaDash = await request(app)
        .get("/api/admin/dashboard")
        .set("X-Store-Slug", "pharmacy-alpha")
        .set("Authorization", `Bearer ${alphaOwnerToken}`);
      expect(alphaDash.status).toBe(200);
      expect(alphaDash.body.stats.totalOrders).toBe(0);
      expect(alphaDash.body.stats.totalUsers).toBe(1); // Only custAlpha
      expect(alphaDash.body.stats.totalProducts).toBe(1); // Only prodAlpha
    });

    it("Adversarial: spoofing store ID or Beta category inside createProduct fails safely", async () => {
      // Spoofing Beta's category while in Alpha fails cleanly
      const crossCatCreate = await request(app)
        .post("/api/products")
        .set("X-Store-Slug", "pharmacy-alpha")
        .set("Authorization", `Bearer ${alphaStaffToken}`)
        .send({
          name: "Injected Product",
          description: "Attempt cross-category link",
          category: catBeta._id.toString(),
          manufacturer: "EvilMeds",
          expiryDate: new Date(Date.now() + 86400000 * 100).toISOString(),
          mrp: 50,
          distributorPrice: 40,
          stock: 10,
        });
      expect(crossCatCreate.status).toBe(404);

      // Spoofing body.store = storeBeta._id while using Alpha category forces store: storeAlpha._id
      const spoofedBodyRes = await request(app)
        .post("/api/products")
        .set("X-Store-Slug", "pharmacy-alpha")
        .set("Authorization", `Bearer ${alphaStaffToken}`)
        .send({
          store: storeBeta._id.toString(),
          name: "Alpha Scoped Product",
          description: "Valid under Alpha",
          category: catAlpha._id.toString(),
          manufacturer: "AlphaLabs",
          expiryDate: new Date(Date.now() + 86400000 * 100).toISOString(),
          mrp: 60,
          distributorPrice: 45,
          stock: 20,
        });
      expect(spoofedBodyRes.status).toBe(201);
      expect(spoofedBodyRes.body.product.store.toString()).toBe(storeAlpha._id.toString());
    });

    it("stock deduction and Idempotency-Key scoping work independently across Alpha and Beta", async () => {
      const sharedIdemKey = "same-client-uuid-in-both-stores";

      await Promise.all([
        request(app)
          .post("/api/cart/add")
          .set("X-Store-Slug", "pharmacy-alpha")
          .set("Authorization", `Bearer ${custAlphaToken}`)
          .send({ productId: prodAlpha._id.toString(), quantity: 2 }),
        request(app)
          .post("/api/cart/add")
          .set("X-Store-Slug", "pharmacy-beta")
          .set("Authorization", `Bearer ${custBetaToken}`)
          .send({ productId: prodBeta._id.toString(), quantity: 1 }),
      ]);

      // Both stores use the exact same Idempotency-Key cleanly without colliding
      const [ordAlpha1, ordBeta1] = await Promise.all([
        request(app)
          .post("/api/orders")
          .set("X-Store-Slug", "pharmacy-alpha")
          .set("Authorization", `Bearer ${custAlphaToken}`)
          .set("Idempotency-Key", sharedIdemKey)
          .send({ shippingAddress: validShipping, paymentMethod: "COD" }),
        request(app)
          .post("/api/orders")
          .set("X-Store-Slug", "pharmacy-beta")
          .set("Authorization", `Bearer ${custBetaToken}`)
          .set("Idempotency-Key", sharedIdemKey)
          .send({ shippingAddress: validShipping, paymentMethod: "COD" }),
      ]);

      expect(ordAlpha1.status).toBe(201);
      expect(ordBeta1.status).toBe(201);
      expect(ordAlpha1.body.order._id).not.toBe(ordBeta1.body.order._id);
      expect(ordAlpha1.body.order.store.toString()).toBe(storeAlpha._id.toString());
      expect(ordBeta1.body.order.store.toString()).toBe(storeBeta._id.toString());

      // Replay in Alpha returns Alpha order cleanly
      const ordAlphaReplay = await request(app)
        .post("/api/orders")
        .set("X-Store-Slug", "pharmacy-alpha")
        .set("Authorization", `Bearer ${custAlphaToken}`)
        .set("Idempotency-Key", sharedIdemKey)
        .send({ shippingAddress: validShipping, paymentMethod: "COD" });
      expect(ordAlphaReplay.status).toBe(201);
      expect(ordAlphaReplay.body.order._id).toBe(ordAlpha1.body.order._id);

      // Reusing same key with different payload in Alpha fails with 422
      const ordAlphaMismatch = await request(app)
        .post("/api/orders")
        .set("X-Store-Slug", "pharmacy-alpha")
        .set("Authorization", `Bearer ${custAlphaToken}`)
        .set("Idempotency-Key", sharedIdemKey)
        .send({ shippingAddress: validShipping, paymentMethod: "COD", notes: "tampered" });
      expect(ordAlphaMismatch.status).toBe(422);

      const updatedAlphaProd = await Product.findById(prodAlpha._id);
      const updatedBetaProd = await Product.findById(prodBeta._id);
      expect(updatedAlphaProd.stock).toBe(8);
      expect(updatedBetaProd.stock).toBe(4);

      const logAlpha = await InventoryLog.findOne({ store: storeAlpha._id, orderId: ordAlpha1.body.order._id });
      expect(logAlpha.delta).toBe(-2);
    });
  });

  describe("8-10. Public Storefront Config, Branding Switch, and Fail-Closed Boundaries", () => {
    it("returns public branding/contact config without leaking internal secrets, and switches cleanly between Alpha and Beta", async () => {
      const [resAlpha, resBeta, resPathAlpha] = await Promise.all([
        request(app).get("/api/storefront/config").set("X-Store-Slug", "pharmacy-alpha"),
        request(app).get("/api/storefront/config").set("X-Store-Slug", "pharmacy-beta"),
        request(app).get("/api/stores/pharmacy-alpha/config"),
      ]);

      expect(resAlpha.status).toBe(200);
      expect(resAlpha.body.store.name).toBe("Alpha Wholesale Pharmacy");
      expect(resAlpha.body.store.branding.primaryColor).toBe("#2563EB");
      expect(resAlpha.body.store.branding.logo).toBe("https://cdn.alpha.invalid/logo.png");
      expect(resAlpha.body.store.contact.email).toBe("desk@alpha-pharma.test");
      expect(resAlpha.body.store.settings.minOrderAmount).toBe(500);
      // Verify private fields never leak
      expect(resAlpha.body.store._id).toBeUndefined();
      expect(resAlpha.body.store.owner).toBeUndefined();
      expect(resAlpha.body.store.subscription).toBeUndefined();
      expect(resAlpha.body.store.orderSequence).toBeUndefined();
      expect(resAlpha.body.store.gstin).toBeUndefined();

      expect(resBeta.status).toBe(200);
      expect(resBeta.body.store.name).toBe("Beta Chemist Distribution");
      expect(resBeta.body.store.branding.primaryColor).toBe("#7C3AED");
      expect(resBeta.body.store.branding.logo).toBe("/uploads/beta-logo.png");
      expect(resBeta.body.store.name).not.toBe(resAlpha.body.store.name);

      expect(resPathAlpha.status).toBe(200);
      expect(resPathAlpha.body.store.slug).toBe("pharmacy-alpha");
    });

    it("fails closed for suspended, pending_verification, unknown, unverified domain, and missing tenant context", async () => {
      const [suspRes, pendRes, unknownRes, unverifiedDomRes, missingConfig, missingProds, missingOrders] =
        await Promise.all([
          request(app).get("/api/storefront/config").set("X-Store-Slug", "pharmacy-suspended"),
          request(app).get("/api/products").set("X-Store-Slug", "pharmacy-pending"),
          request(app).get("/api/storefront/config").set("Origin", "http://nonexistent.localhost:5173"),
          request(app).get("/api/storefront/config").set("Origin", "https://shop.beta-unverified.invalid"),
          request(app).get("/api/storefront/config"),
          request(app).get("/api/products"),
          request(app).get("/api/orders").set("Authorization", `Bearer ${custAlphaToken}`),
        ]);

      expect(suspRes.status).toBe(403);
      expect(suspRes.body.code).toBe("TENANT_SUSPENDED");
      expect(suspRes.body.store).toBeUndefined();

      expect(pendRes.status).toBe(403);
      expect(pendRes.body.code).toBe("TENANT_PENDING_VERIFICATION");

      expect(unknownRes.status).toBe(404);
      expect(unknownRes.body.code).toBe("TENANT_NOT_FOUND");

      expect(unverifiedDomRes.status).toBe(404);
      expect(unverifiedDomRes.body.code).toBe("UNVERIFIED_CUSTOM_DOMAIN");

      expect(missingConfig.status).toBe(400);
      expect(missingConfig.body.code).toBe("MISSING_TENANT_CONTEXT");

      expect(missingProds.status).toBe(400);
      expect(missingProds.body.code).toBe("MISSING_TENANT_CONTEXT");

      expect(missingOrders.status).toBe(400);
      expect(missingOrders.body.code).toBe("MISSING_TENANT_CONTEXT");
    });

    it("suspending an active store via Super Admin invalidates cache immediately and blocks storefront access", async () => {
      // Prime tenant resolution cache on Alpha
      const preRes = await request(app).get("/api/storefront/config").set("X-Store-Slug", "pharmacy-alpha");
      expect(preRes.status).toBe(200);

      // Suspend Alpha via platform control
      const suspRes = await request(app)
        .put(`/api/platform/stores/${storeAlpha._id}/status`)
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({ status: "suspended" });
      expect(suspRes.status).toBe(200);

      // Immediate storefront & commerce requests must fail closed with 403
      const [postConfigRes, postCartRes] = await Promise.all([
        request(app).get("/api/storefront/config").set("X-Store-Slug", "pharmacy-alpha"),
        request(app)
          .post("/api/cart/add")
          .set("X-Store-Slug", "pharmacy-alpha")
          .set("Authorization", `Bearer ${custAlphaToken}`)
          .send({ productId: prodAlpha._id.toString(), quantity: 1 }),
      ]);

      expect(postConfigRes.status).toBe(403);
      expect(postConfigRes.body.code).toBe("TENANT_SUSPENDED");
      expect(postCartRes.status).toBe(403);
      expect(postCartRes.body.code).toBe("TENANT_SUSPENDED");
    });
  });

  describe("11. Tenant-Bound Customer Authentication Across Pharmacies", () => {
    it("allows identical buyer email at Alpha and Beta independently without cross-store credential or session bleed", async () => {
      const sharedEmail = "procurement@citymeds.test";

      const regAlpha = await request(app)
        .post("/api/customer/auth/register")
        .set("X-Store-Slug", "pharmacy-alpha")
        .send({
          name: "CityMeds Alpha",
          email: sharedEmail,
          password: "AlphaOnlyPassword1!",
          companyName: "CityMeds A",
          licenseNumber: "DL-CM-A",
        });

      const regBeta = await request(app)
        .post("/api/customer/auth/register")
        .set("X-Store-Slug", "pharmacy-beta")
        .send({
          name: "CityMeds Beta",
          email: sharedEmail,
          password: "BetaOnlyPassword2!",
          companyName: "CityMeds B",
          licenseNumber: "DL-CM-B",
        });

      expect(regAlpha.status).toBe(201);
      expect(regBeta.status).toBe(201);
      expect(regAlpha.body.customer._id).not.toBe(regBeta.body.customer._id);

      // Alpha password must NOT authenticate on Beta
      const wrongStoreLogin = await request(app)
        .post("/api/customer/auth/login")
        .set("X-Store-Slug", "pharmacy-beta")
        .send({ email: sharedEmail, password: "AlphaOnlyPassword1!" });
      expect(wrongStoreLogin.status).toBe(401);

      // Correct store logins succeed and stay tenant-bound
      const alphaLogin = await request(app)
        .post("/api/customer/auth/login")
        .set("X-Store-Slug", "pharmacy-alpha")
        .send({ email: sharedEmail, password: "AlphaOnlyPassword1!" });
      expect(alphaLogin.status).toBe(200);

      // Alpha token cannot call Beta profile or updateprofile
      const crossMe = await request(app)
        .get("/api/customer/auth/me")
        .set("X-Store-Slug", "pharmacy-beta")
        .set("Authorization", `Bearer ${alphaLogin.body.token}`);
      expect(crossMe.status).toBe(401);
      expect(crossMe.body.code).toBe("TENANT_TOKEN_MISMATCH");

      // Single-object profile address update works cleanly inside Alpha
      const updRes = await request(app)
        .put("/api/customer/auth/updateprofile")
        .set("X-Store-Slug", "pharmacy-alpha")
        .set("Authorization", `Bearer ${alphaLogin.body.token}`)
        .send({
          name: "CityMeds Alpha Updated",
          address: {
            street: "45 Main St",
            city: "Nashik",
            state: "Maharashtra",
            zipCode: "422002",
          },
        });
      expect(updRes.status).toBe(200);
      expect(updRes.body.customer.addresses).toHaveLength(1);
      expect(updRes.body.customer.addresses[0].city).toBe("Nashik");
    });
  });
});
