const request = require("supertest");
const express = require("express");
const mongoose = require("mongoose");
const Store = require("../../models/Store");
const User = require("../../models/User");
const CustomerAccount = require("../../models/CustomerAccount");
const {
  requireTenantContext,
  resolveOptionalTenantContext,
} = require("../../middleware/tenantContext");
const { clearTenantCache } = require("../../utils/tenantResolution");

describe("Phase 2 Stage 2.2 — Tenant Context Middleware Security Tests", () => {
  let app;
  let ownerUser;
  let storePadmavati;
  let storeGreenCross;
  let storeSuspended;
  let storeCityChemists;
  let storeUnverified;

  beforeAll(async () => {
    // Build test express application with trust proxy enabled (matching server/index.js)
    app = express();
    app.set("trust proxy", 1);
    app.use(express.json());

    // 1. Isolated Approved Platform Routes
    app.get("/api/health", (req, res) => {
      res.json({ success: true, status: "healthy", platform: true });
    });

    app.get("/api/health/ping", (req, res) => {
      res.json({ success: true, ping: "pong" });
    });

    app.get("/api/platform", (req, res) => {
      res.json({ success: true, platformRoot: true });
    });

    app.get("/api/platform/metrics", (req, res) => {
      res.json({ success: true, metrics: { totalStores: 5 } });
    });

    // 2. Fake platform routes that MUST NOT be exempt from tenant resolution
    app.get("/api/platform_fake", requireTenantContext, (req, res) => {
      res.json({ success: true, storeSlug: req.store.slug });
    });

    app.get("/api/platforms", requireTenantContext, (req, res) => {
      res.json({ success: true, storeSlug: req.store.slug });
    });

    // 3. Sub-router to test that sub-router root endpoints cannot bypass tenant resolution
    const ordersRouter = express.Router();
    ordersRouter.use(requireTenantContext);
    ordersRouter.get("/", (req, res) => {
      res.json({ success: true, subRouterRoot: true, storeSlug: req.store.slug });
    });
    app.use("/api/sub-orders", ordersRouter);

    // 4. Tenant-scoped endpoints using requireTenantContext
    app.get("/api/storefront/info", requireTenantContext, (req, res) => {
      res.json({
        success: true,
        storeId: req.storeId,
        slug: req.store.slug,
        name: req.store.name,
      });
    });

    // 5. Downstream mutation test endpoint
    app.get("/api/storefront/test-mutation", requireTenantContext, (req, res) => {
      // Attempt to mutate req.storeId (should fail or be ignored due to immutability)
      try {
        req.storeId = "000000000000000000000000";
      } catch {
        // TypeError expected in strict mode
      }
      // Attempt to mutate req.store properties
      if (req.store) {
        req.store.name = "Mutated In Downstream Request";
      }
      res.json({
        success: true,
        storeId: req.storeId,
        storeName: req.store?.name,
      });
    });

    // 6. Slug-based development / preview route
    app.get("/api/stores/:storeSlug/info", requireTenantContext, (req, res) => {
      res.json({
        success: true,
        storeId: req.storeId,
        slug: req.store.slug,
        name: req.store.name,
      });
    });

    // 7. Simulated customer protected endpoint verifying token store binding
    app.get("/api/customer/orders", requireTenantContext, (req, res) => {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({ success: false, message: "No token provided" });
      }

      const token = authHeader.split(" ")[1];
      const jwt = require("jsonwebtoken");
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        // Security rule: Customer token storeId must match resolved tenant storeId
        if (decoded.storeId !== req.storeId.toString()) {
          return res.status(401).json({
            success: false,
            message: "Unauthorized: Token was not issued by this pharmacy tenant.",
          });
        }
        res.json({ success: true, customerId: decoded.id, storeId: decoded.storeId });
      } catch {
        res.status(401).json({ success: false, message: "Invalid token" });
      }
    });

    // 8. Optional tenant route
    app.get("/api/public/catalog", resolveOptionalTenantContext, (req, res) => {
      res.json({
        success: true,
        hasStoreContext: Boolean(req.store),
        storeId: req.storeId || null,
      });
    });
  });

  beforeEach(async () => {
    delete process.env.EXPOSE_TENANT_DEBUG_HEADERS;
    clearTenantCache();
    await Store.deleteMany({});
    await User.deleteMany({});
    await CustomerAccount.deleteMany({});

    ownerUser = await User.create({
      name: "Owner",
      email: "owner@stores.com",
      password: "Password123!",
      role: "owner",
    });

    // Tenant #1: Padmavati Pharma
    storePadmavati = await Store.create({
      name: "Padmavati Pharma",
      slug: "padmavati",
      drugLicenseNumber: "DL-PADMA-01",
      owner: ownerUser._id,
      contact: { email: "contact@padmavati.com", phone: "1111111111" },
      address: { street: "1 St", city: "Pune", state: "MH", zipCode: "411001" },
      isTenantOne: true,
      status: "active",
    });

    // Tenant #2: Green Cross
    storeGreenCross = await Store.create({
      name: "Green Cross Pharmacy",
      slug: "green-cross",
      drugLicenseNumber: "DL-GREEN-02",
      owner: ownerUser._id,
      contact: { email: "contact@greencross.com", phone: "2222222222" },
      address: { street: "2 St", city: "Mumbai", state: "MH", zipCode: "400001" },
      status: "active",
    });

    // Tenant #3: Suspended
    storeSuspended = await Store.create({
      name: "Suspended Pharmacy",
      slug: "suspended-pharma",
      drugLicenseNumber: "DL-SUSP-03",
      owner: ownerUser._id,
      contact: { email: "susp@pharma.com", phone: "3333333333" },
      address: { street: "3 St", city: "Pune", state: "MH", zipCode: "411002" },
      status: "suspended",
    });

    // Tenant #4: Verified Custom Domain
    storeCityChemists = await Store.create({
      name: "City Chemists",
      slug: "city-chemists",
      drugLicenseNumber: "DL-CITY-04",
      owner: ownerUser._id,
      contact: { email: "city@chemists.com", phone: "4444444444" },
      address: { street: "4 St", city: "Delhi", state: "DL", zipCode: "110001" },
      customDomain: {
        domain: "www.citychemists.in",
        isVerified: true,
        verifiedAt: new Date(),
      },
      status: "active",
    });

    // Tenant #5: Unverified Custom Domain
    storeUnverified = await Store.create({
      name: "Unverified Pharmacy",
      slug: "unverified-pharma",
      drugLicenseNumber: "DL-UNV-05",
      owner: ownerUser._id,
      contact: { email: "unv@pharma.com", phone: "5555555555" },
      address: { street: "5 St", city: "Delhi", state: "DL", zipCode: "110002" },
      customDomain: {
        domain: "www.unverifieddomain.com",
        isVerified: false,
      },
      status: "active",
    });
  });

  afterAll(() => {
    delete process.env.EXPOSE_TENANT_DEBUG_HEADERS;
    clearTenantCache();
  });

  describe("Positive Tenant Resolution Scenarios", () => {
    it("should resolve Padmavati Pharma via allowlisted legacy storefront Origin", async () => {
      const res = await request(app)
        .get("/api/storefront/info")
        .set("Origin", "https://padmavati-pharma-e5mzwqqo9-premanand-londhe-s-projects.vercel.app");

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.slug).toBe("padmavati");
      expect(res.headers["x-store-slug"]).toBe("padmavati");
    });

    it("should resolve registered pharmacy via platform subdomain Origin", async () => {
      process.env.PLATFORM_DOMAIN = "saasplatform.com";
      const res = await request(app)
        .get("/api/storefront/info")
        .set("Origin", "https://green-cross.saasplatform.com");

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.slug).toBe("green-cross");
      expect(res.headers["x-store-id"]).toBe(storeGreenCross._id.toString());
    });

    it("should resolve verified custom domain via Origin", async () => {
      const res = await request(app)
        .get("/api/storefront/info")
        .set("Origin", "https://www.citychemists.in");

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.slug).toBe("city-chemists");
    });

    it("should resolve verified custom domain having a trailing DNS root dot", async () => {
      const res = await request(app)
        .get("/api/storefront/info")
        .set("Origin", "https://www.citychemists.in.");

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.slug).toBe("city-chemists");
    });

    it("should resolve pharmacy via X-Store-Slug header (Mobile App flow)", async () => {
      const res = await request(app)
        .get("/api/storefront/info")
        .set("X-Store-Slug", "green-cross");

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.slug).toBe("green-cross");
    });

    it("should resolve pharmacy via X-Store-Id header", async () => {
      const res = await request(app)
        .get("/api/storefront/info")
        .set("X-Store-Id", storeGreenCross._id.toString());

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.slug).toBe("green-cross");
    });

    it("should resolve development route via URL path slug (/api/stores/:storeSlug/*)", async () => {
      const res = await request(app).get("/api/stores/green-cross/info");

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.slug).toBe("green-cross");
    });

    it("should resolve legitimate trusted reverse-proxy host (X-Forwarded-Host)", async () => {
      const res = await request(app)
        .get("/api/storefront/info")
        .set("X-Forwarded-Host", "www.citychemists.in");

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.slug).toBe("city-chemists");
    });
  });

  describe("Negative & Adversarial Security Scenarios", () => {
    it("should FAIL CLOSED (400) when NO tenant selector or storefront origin is provided", async () => {
      const res = await request(app).get("/api/storefront/info");

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe("MISSING_TENANT_CONTEXT");
      expect(res.body.message).toContain("Missing or unresolvable pharmacy tenant identifier");
    });

    it("should FAIL CLOSED (400) when requesting directly via shared backend API host without tenant header", async () => {
      const res = await request(app)
        .get("/api/storefront/info")
        .set("Host", "padmavati-pharma.onrender.com");

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe("MISSING_TENANT_CONTEXT");
    });

    it("should FAIL CLOSED (404) for unknown / unregistered storefront host", async () => {
      const res = await request(app)
        .get("/api/storefront/info")
        .set("Origin", "https://unregistered-arbitrary-domain.com");

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
    });

    it("should FAIL CLOSED (404) for unverified custom domain", async () => {
      const res = await request(app)
        .get("/api/storefront/info")
        .set("Origin", "https://www.unverifieddomain.com");

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe("UNVERIFIED_CUSTOM_DOMAIN");
      expect(res.body.message).toContain("not verified");
    });

    it("should FAIL CLOSED (400) when X-Store-Slug and X-Store-Id CONFLICT", async () => {
      const res = await request(app)
        .get("/api/storefront/info")
        .set("X-Store-Slug", "green-cross")
        .set("X-Store-Id", storePadmavati._id.toString()); // Points to Padmavati!

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe("TENANT_CONFLICT");
      expect(res.body.message).toContain("Conflicting tenant identifiers provided");
    });

    it("should FAIL CLOSED (400) when Header slug and Host domain CONFLICT", async () => {
      const res = await request(app)
        .get("/api/storefront/info")
        .set("X-Store-Slug", "green-cross")
        .set("Origin", "https://www.citychemists.in"); // Points to City Chemists!

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe("TENANT_CONFLICT");
    });

    it("should FAIL CLOSED (400) when Path slug and Header slug CONFLICT", async () => {
      const res = await request(app)
        .get("/api/stores/green-cross/info")
        .set("X-Store-Slug", "padmavati"); // Conflicting Header!

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe("TENANT_CONFLICT");
    });

    it("should FAIL CLOSED (404) when spoofed forwarded-host is untrusted / unregistered", async () => {
      const res = await request(app)
        .get("/api/storefront/info")
        .set("X-Forwarded-Host", "evil-unregistered-domain.com");

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
    });

    it("should FAIL CLOSED (400) when spoofed forwarded-host CONFLICTS with tenant header", async () => {
      const res = await request(app)
        .get("/api/storefront/info")
        .set("X-Forwarded-Host", "www.citychemists.in")
        .set("X-Store-Slug", "green-cross"); // Conflict!

      expect(res.status).toBe(400);
      expect(res.body.code).toBe("TENANT_CONFLICT");
    });

    it("should FAIL CLOSED (400) for malformed X-Store-Id", async () => {
      const res = await request(app)
        .get("/api/storefront/info")
        .set("X-Store-Id", "not-a-valid-object-id");

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe("INVALID_TENANT_ID");
    });

    it("should FAIL CLOSED (400) for reserved system slug", async () => {
      const res = await request(app)
        .get("/api/storefront/info")
        .set("X-Store-Slug", "admin");

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe("RESERVED_TENANT_SLUG");
    });

    it("should FAIL CLOSED (403) when resolved pharmacy tenant is SUSPENDED", async () => {
      const res = await request(app)
        .get("/api/storefront/info")
        .set("X-Store-Slug", "suspended-pharma");

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe("TENANT_SUSPENDED");
      expect(res.body.message).toContain("suspended");
    });

    it("should NOT bypass tenant resolution for /api/platform_fake or /api/platforms", async () => {
      // 1. Without tenant header, /api/platform_fake must FAIL with 400 (not bypass!)
      const fakeRes = await request(app).get("/api/platform_fake");
      expect(fakeRes.status).toBe(400);
      expect(fakeRes.body.code).toBe("MISSING_TENANT_CONTEXT");

      // 2. Without tenant header, /api/platforms must FAIL with 400 (not bypass!)
      const platformsRes = await request(app).get("/api/platforms");
      expect(platformsRes.status).toBe(400);
      expect(platformsRes.body.code).toBe("MISSING_TENANT_CONTEXT");
    });

    it("should NOT bypass tenant resolution on sub-router root endpoints", async () => {
      // Hitting sub-router root /api/sub-orders without tenant header must FAIL with 400
      const subRes = await request(app).get("/api/sub-orders");
      expect(subRes.status).toBe(400);
      expect(subRes.body.code).toBe("MISSING_TENANT_CONTEXT");

      // Hitting with valid header should succeed
      const validSubRes = await request(app)
        .get("/api/sub-orders")
        .set("X-Store-Slug", "green-cross");
      expect(validSubRes.status).toBe(200);
      expect(validSubRes.body.subRouterRoot).toBe(true);
      expect(validSubRes.body.storeSlug).toBe("green-cross");
    });

    it("should isolate approved platform routes without requiring tenant context", async () => {
      const healthRes = await request(app).get("/api/health");
      expect(healthRes.status).toBe(200);
      expect(healthRes.body.status).toBe("healthy");

      const pingRes = await request(app).get("/api/health/ping");
      expect(pingRes.status).toBe(200);
      expect(pingRes.body.ping).toBe("pong");

      const platformRootRes = await request(app).get("/api/platform");
      expect(platformRootRes.status).toBe(200);
      expect(platformRootRes.body.platformRoot).toBe(true);

      const metricsRes = await request(app).get("/api/platform/metrics");
      expect(metricsRes.status).toBe(200);
      expect(metricsRes.body.metrics).toBeDefined();
    });

    it("should prevent cross-tenant token use (Origin/Header manipulation cannot grant access)", async () => {
      // 1. Create Customer in Padmavati (Store A)
      const customerPadmavati = await CustomerAccount.create({
        store: storePadmavati._id,
        name: "Padmavati Customer",
        email: "padmavati.customer@test.com",
        password: "CustomerPassword123!",
      });
      const tokenPadmavati = customerPadmavati.getSignedCustomerJwtToken();

      // 2. Attacker uses Padmavati token but spoofs Green Cross header to access Green Cross customer orders
      const res = await request(app)
        .get("/api/customer/orders")
        .set("X-Store-Slug", "green-cross") // Resolves to Green Cross
        .set("Authorization", `Bearer ${tokenPadmavati}`); // Token issued for Padmavati!

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain("Token was not issued by this pharmacy tenant");
    });

    it("should prevent in-memory cache pollution across subsequent HTTP requests", async () => {
      // 1. Request that attempts mutation
      const mutRes = await request(app)
        .get("/api/storefront/test-mutation")
        .set("X-Store-Slug", "green-cross");

      expect(mutRes.status).toBe(200);
      expect(mutRes.body.storeId).toBe(storeGreenCross._id.toString()); // Not overwritten!

      // 2. Subsequent request should see pristine store name from cache
      const cleanRes = await request(app)
        .get("/api/storefront/info")
        .set("X-Store-Slug", "green-cross");

      expect(cleanRes.status).toBe(200);
      expect(cleanRes.body.name).toBe("Green Cross Pharmacy"); // Clean!
    });
  });

  describe("Configurable Debug Response Headers", () => {
    const originalEnv = process.env.NODE_ENV;

    afterEach(() => {
      process.env.NODE_ENV = originalEnv;
      delete process.env.EXPOSE_TENANT_DEBUG_HEADERS;
    });

    it("should NOT emit debug headers in production when EXPOSE_TENANT_DEBUG_HEADERS is unset", async () => {
      process.env.NODE_ENV = "production";
      delete process.env.EXPOSE_TENANT_DEBUG_HEADERS;

      const res = await request(app)
        .get("/api/storefront/info")
        .set("X-Store-Slug", "green-cross");

      expect(res.status).toBe(200);
      expect(res.headers["x-store-id"]).toBeUndefined();
      expect(res.headers["x-store-slug"]).toBeUndefined();
    });

    it("should emit debug headers in production when EXPOSE_TENANT_DEBUG_HEADERS is 'true'", async () => {
      process.env.NODE_ENV = "production";
      process.env.EXPOSE_TENANT_DEBUG_HEADERS = "true";

      const res = await request(app)
        .get("/api/storefront/info")
        .set("X-Store-Slug", "green-cross");

      expect(res.status).toBe(200);
      expect(res.headers["x-store-id"]).toBe(storeGreenCross._id.toString());
      expect(res.headers["x-store-slug"]).toBe("green-cross");
    });
  });

  describe("Optional Tenant Context Middleware", () => {
    it("should leave req.store null when no tenant hints are sent", async () => {
      const res = await request(app).get("/api/public/catalog");

      expect(res.status).toBe(200);
      expect(res.body.hasStoreContext).toBe(false);
      expect(res.body.storeId).toBeNull();
    });

    it("should bind req.store when valid tenant header is provided", async () => {
      const res = await request(app)
        .get("/api/public/catalog")
        .set("X-Store-Slug", "green-cross");

      expect(res.status).toBe(200);
      expect(res.body.hasStoreContext).toBe(true);
      expect(res.body.storeId).toBe(storeGreenCross._id.toString());
    });

    it("should still fail closed (403) on optional routes if tenant hint is SUSPENDED", async () => {
      const res = await request(app)
        .get("/api/public/catalog")
        .set("X-Store-Slug", "suspended-pharma");

      expect(res.status).toBe(403);
      expect(res.body.code).toBe("TENANT_SUSPENDED");
    });
  });
});
