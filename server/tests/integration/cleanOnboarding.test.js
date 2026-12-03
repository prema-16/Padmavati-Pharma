const { spawnSync } = require("child_process");
const path = require("path");
const crypto = require("crypto");
const request = require("supertest");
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
const loginThrottle = require("../../middleware/loginThrottle");
const { clearTenantCache } = require("../../utils/tenantResolution");
const { QUARANTINE_CODE } = require("../../utils/obsoleteScriptGuard");
const { bootstrapTenantOne } = require("../../scripts/bootstrapTenantOne");
const { runMigration } = require("../../scripts/migrateToMultiTenant");
const { dropLegacyIndexes } = require("../../scripts/dropLegacyIndexes");
const { verifyMigrationIntegrity } = require("../../scripts/verifyMigrationIntegrity");

function extractActivationToken(mail) {
  const match = String(mail?.html || "").match(/\/activate-owner\/([a-f0-9]{64})/i);
  return match ? match[1] : null;
}

describe("Stage 2.7 — Clean Platform Initialization & Pharmacy Onboarding", () => {
  let superAdmin;
  let superAdminToken;
  let sentEmails;
  let transportSpy;

  beforeEach(async () => {
    loginThrottle.resetAll();
    clearTenantCache();
    sentEmails = [];

    transportSpy = jest.spyOn(nodemailer, "createTransport").mockImplementation(() => ({
      options: { host: "smtp.mock.local", port: 587 },
      sendMail: async (mail) => {
        sentEmails.push(mail);
        return { messageId: `mock-${sentEmails.length}` };
      },
    }));

    superAdmin = await User.create({
      name: "Veyora Super Admin",
      email: "superadmin@veyora.test",
      password: "SuperPassword123!",
      role: "owner",
      isSuperAdmin: true,
      isActive: true,
    });

    const loginRes = await request(app)
      .post("/api/platform/auth/login")
      .send({ email: "superadmin@veyora.test", password: "SuperPassword123!" });

    superAdminToken = loginRes.body.token;
  });

  afterEach(() => {
    if (transportSpy) transportSpy.mockRestore();
  });

  describe("1. Clean platform initialization & zero automatic Tenant #1", () => {
    it("starts with zero pharmacies, zero Padmavati tenant, and zero metrics stores", async () => {
      const [storesRes, metricsRes] = await Promise.all([
        request(app).get("/api/platform/stores").set("Authorization", `Bearer ${superAdminToken}`),
        request(app).get("/api/platform/metrics").set("Authorization", `Bearer ${superAdminToken}`),
      ]);

      expect(storesRes.status).toBe(200);
      expect(storesRes.body.total).toBe(0);
      expect(storesRes.body.stores).toEqual([]);

      expect(metricsRes.status).toBe(200);
      expect(metricsRes.body.metrics.totalStores).toBe(0);
      expect(metricsRes.body.metrics.totalCustomers).toBe(0);

      expect(await Store.findOne({ $or: [{ slug: "padmavati" }, { isTenantOne: true }] })).toBeNull();

      // Storefront config without tenant context must fail closed
      const storefrontRes = await request(app).get("/api/storefront/config");
      expect(storefrontRes.status).toBe(400);
      expect(storefrontRes.body.code).toBe("MISSING_TENANT_CONTEXT");
    });

    it("refuses legacy JIT customer migration during login even if legacy User records exist", async () => {
      // Seed isolated legacy User and active store
      await User.create({
        name: "Legacy Orphan Customer",
        email: "legacy.buyer@oldapp.test",
        password: "LegacyPassword1!",
        role: "customer",
        isActive: true,
      });

      await request(app)
        .post("/api/platform/stores")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({
          name: "Fresh Meds Pharmacy",
          slug: "fresh-meds",
          drugLicenseNumber: "DL-FRESH-01",
          ownerName: "Owner Fresh",
          ownerEmail: "owner@fresh-meds.test",
        });

      const loginRes = await request(app)
        .post("/api/customer/auth/login")
        .set("X-Store-Slug", "fresh-meds")
        .send({ email: "legacy.buyer@oldapp.test", password: "LegacyPassword1!" });

      expect(loginRes.status).toBe(401);
      expect(loginRes.body.code).toBe("INVALID_CREDENTIALS");
      expect(loginRes.body.jitMigrated).toBeUndefined();
      expect(await CustomerAccount.countDocuments()).toBe(0);
    });
  });

  describe("2. Independent pharmacy onboarding & empty tenant isolation", () => {
    it("creates two independent pharmacies starting with empty tenant collections and zero legacy inheritance", async () => {
      // Unrelated legacy non-tenant data already present in DB must NOT attach to onboarded tenants
      const legacyCustomer = await User.create({
        name: "Preexisting Unassigned User",
        email: "unassigned@legacy.test",
        password: "Password123!",
        role: "customer",
      });
      const legacyCategory = await Category.create({
        store: new User()._id,
        name: "Unrelated Foreign Category",
      });
      await Product.create({
        store: legacyCategory.store,
        name: "Foreign Legacy Drug",
        description: "Must never leak to onboarded pharmacies",
        category: legacyCategory._id,
        manufacturer: "Legacy Corp",
        expiryDate: new Date(Date.now() + 86400000 * 180),
        mrp: 100,
        distributorPrice: 80,
        stock: 50,
      });

      const [resOne, resTwo] = await Promise.all([
        request(app)
          .post("/api/platform/stores")
          .set("Authorization", `Bearer ${superAdminToken}`)
          .send({
            name: "Apex MedWholesale",
            slug: "apex-meds",
            drugLicenseNumber: "DL-APEX-101",
            ownerName: "Dr. Kavita Rao",
            ownerEmail: "kavita@apex-meds.test",
            contact: { email: "desk@apex-meds.test", phone: "+91 9811111111" },
            address: { street: "10 Health Blvd", city: "Pune", state: "MH", zipCode: "411001" },
          }),
        request(app)
          .post("/api/platform/stores")
          .set("Authorization", `Bearer ${superAdminToken}`)
          .send({
            name: "CrestCare Pharma",
            slug: "crest-care",
            drugLicenseNumber: "DL-CREST-202",
            ownerName: "Rohan Desai",
            ownerEmail: "rohan@crest-care.test",
            status: "pending_verification",
            contact: { email: "ops@crest-care.test", phone: "+91 9822222222" },
            address: { street: "20 Market St", city: "Surat", state: "GJ", zipCode: "395001" },
          }),
      ]);

      expect(resOne.status).toBe(201);
      expect(resOne.body.store.slug).toBe("apex-meds");
      expect(resOne.body.store.isTenantOne).toBe(false);
      expect(resOne.body.store.status).toBe("active");
      expect(resOne.body.owner.activationRequired).toBe(true);
      expect(resOne.body.activationEmailSent).toBe(true);

      // Verify zero secrets/tokens exposed in response payload
      expect(resOne.body.token).toBeUndefined();
      expect(resOne.body.activationToken).toBeUndefined();
      expect(resOne.body.owner.resetPasswordToken).toBeUndefined();
      expect(resOne.body.owner.password).toBeUndefined();

      expect(resTwo.status).toBe(201);
      expect(resTwo.body.store.slug).toBe("crest-care");
      expect(resTwo.body.store.isTenantOne).toBe(false);
      expect(resTwo.body.store.status).toBe("pending_verification");

      const storeOneId = resOne.body.store._id;
      const storeTwoId = resTwo.body.store._id;

      // Both stores start strictly empty across all tenant collections
      for (const sid of [storeOneId, storeTwoId]) {
        expect(await Product.countDocuments({ store: sid })).toBe(0);
        expect(await Category.countDocuments({ store: sid })).toBe(0);
        expect(await InventoryLog.countDocuments({ store: sid })).toBe(0);
        expect(await CustomerAccount.countDocuments({ store: sid })).toBe(0);
        expect(await Cart.countDocuments({ store: sid })).toBe(0);
        expect(await Order.countDocuments({ store: sid })).toBe(0);
      }

      // Store 1 catalog API returns empty (does not see unrelated legacy product)
      const catalogRes = await request(app)
        .get("/api/products")
        .set("X-Store-Slug", "apex-meds");
      expect(catalogRes.status).toBe(200);
      expect(catalogRes.body.products).toEqual([]);

      // Pending verification Store 2 fails closed on storefront access until Super Admin activates
      const pendRes = await request(app)
        .get("/api/storefront/config")
        .set("X-Store-Slug", "crest-care");
      expect(pendRes.status).toBe(403);
      expect(pendRes.body.code).toBe("TENANT_PENDING_VERIFICATION");

      expect(legacyCustomer._id).toBeDefined();
    });

    it("rejects duplicate slug atomically without creating orphan owner accounts", async () => {
      const first = await request(app)
        .post("/api/platform/stores")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({
          name: "Medline Alpha",
          slug: "medline-alpha",
          drugLicenseNumber: "DL-MED-01",
          ownerName: "Owner One",
          ownerEmail: "owner1@medline.test",
        });
      expect(first.status).toBe(201);

      const dupSlug = await request(app)
        .post("/api/platform/stores")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({
          name: "Medline Duplicate",
          slug: "medline-alpha",
          drugLicenseNumber: "DL-MED-02",
          ownerName: "Owner Two",
          ownerEmail: "owner2@medline.test",
        });

      expect(dupSlug.status).toBe(409);
      expect(dupSlug.body.code).toBe("SLUG_EXISTS");

      // Owner Two MUST NOT be left behind in User table
      expect(await User.findOne({ email: "owner2@medline.test" })).toBeNull();
      expect(await Store.countDocuments({ slug: "medline-alpha" })).toBe(1);
    });

    it("rejects duplicate owner emails cleanly unless explicitly linking existing active owner, and never links customers or superadmins", async () => {
      await request(app)
        .post("/api/platform/stores")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({
          name: "First Pharmacy",
          slug: "first-pharma",
          drugLicenseNumber: "DL-FIRST-01",
          ownerName: "Shared Owner",
          ownerEmail: "shared.owner@pharma.test",
        });

      // Without linkExistingOwner -> 409 OWNER_ALREADY_EXISTS and zero store created
      const dupOwnerRes = await request(app)
        .post("/api/platform/stores")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({
          name: "Second Pharmacy",
          slug: "second-pharma",
          drugLicenseNumber: "DL-SECOND-01",
          ownerName: "Shared Owner",
          ownerEmail: "shared.owner@pharma.test",
        });
      expect(dupOwnerRes.status).toBe(409);
      expect(dupOwnerRes.body.code).toBe("OWNER_ALREADY_EXISTS");
      expect(await Store.findOne({ slug: "second-pharma" })).toBeNull();

      // Incompatible customer/superadmin user email -> 409 OWNER_EMAIL_CONFLICT even with linkExistingOwner: true
      const conflictRes = await request(app)
        .post("/api/platform/stores")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({
          name: "Bad Owner Pharmacy",
          slug: "bad-owner-pharma",
          drugLicenseNumber: "DL-BAD-01",
          ownerName: "Super Admin",
          ownerEmail: "superadmin@veyora.test",
          linkExistingOwner: true,
        });
      expect(conflictRes.status).toBe(409);
      expect(conflictRes.body.code).toBe("OWNER_EMAIL_CONFLICT");

      // Explicit multi-store link for valid owner -> reuses single User cleanly
      const linkedRes = await request(app)
        .post("/api/platform/stores")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({
          name: "Second Branch Pharmacy",
          slug: "second-branch",
          drugLicenseNumber: "DL-BRANCH-02",
          ownerName: "Shared Owner",
          ownerEmail: "shared.owner@pharma.test",
          linkExistingOwner: true,
        });
      expect(linkedRes.status).toBe(201);
      expect(linkedRes.body.owner.activationRequired).toBe(false);
      expect(await User.countDocuments({ email: "shared.owner@pharma.test" })).toBe(1);
    });

    it("handles duplicate onboarding submissions idempotently via Idempotency-Key and rejects mismatched payload reuse", async () => {
      const payload = {
        name: "Idempotent Pharmacy",
        slug: "idempotent-pharma",
        drugLicenseNumber: "DL-IDEMP-01",
        ownerName: "Dr. Meera Joshi",
        ownerEmail: "meera@idemp.test",
        contact: { email: "contact@idemp.test", phone: "9800000001" },
      };

      const first = await request(app)
        .post("/api/platform/stores")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .set("Idempotency-Key", "onboard-key-abc123")
        .send(payload);

      const replay = await request(app)
        .post("/api/platform/stores")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .set("Idempotency-Key", "onboard-key-abc123")
        .send(payload);

      expect(first.status).toBe(201);
      expect(replay.status).toBe(201);
      expect(replay.headers["x-idempotency-replayed"]).toBe("true");
      expect(replay.body.store._id).toBe(first.body.store._id);
      expect(await Store.countDocuments({ slug: "idempotent-pharma" })).toBe(1);
      expect(await User.countDocuments({ email: "meera@idemp.test" })).toBe(1);
      expect(sentEmails).toHaveLength(1);

      // Same key with DIFFERENT payload -> 422 IDEMPOTENCY_CONFLICT
      const conflict = await request(app)
        .post("/api/platform/stores")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .set("Idempotency-Key", "onboard-key-abc123")
        .send({ ...payload, slug: "another-pharma" });
      expect(conflict.status).toBe(422);
      expect(conflict.body.code).toBe("IDEMPOTENCY_CONFLICT");
    });

    it("rejects reserved or malformed slugs cleanly", async () => {
      const resReserved = await request(app)
        .post("/api/platform/stores")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({
          name: "Platform Fake",
          slug: "platform",
          drugLicenseNumber: "DL-01",
          ownerEmail: "a@b.test",
        });
      expect(resReserved.status).toBe(422);
    });
  });

  describe("3. Owner activation, token expiry/single-use, branding config & role isolation", () => {
    it("enforces owner activation before sign-in, blocks expired/reused tokens, enables branding updates, and isolates tenants", async () => {
      const createRes = await request(app)
        .post("/api/platform/stores")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({
          name: "Sunrise Chemists",
          slug: "sunrise-chemists",
          drugLicenseNumber: "DL-SUN-01",
          ownerName: "Sunil Verma",
          ownerEmail: "sunil@sunrise.test",
        });

      expect(createRes.status).toBe(201);
      expect(sentEmails).toHaveLength(1);
      const rawToken = extractActivationToken(sentEmails[0]);
      expect(rawToken).toBeTruthy();

      // Verify raw activation token is NEVER persisted in audit logs
      const auditEntries = await PlatformAuditLog.find({ targetStore: createRes.body.store._id }).lean();
      expect(JSON.stringify(auditEntries)).not.toContain(rawToken);

      // Login attempt before activation fails cleanly (even before knowing provisional password)
      const preActLogin = await request(app)
        .post("/api/staff/auth/login")
        .send({ email: "sunil@sunrise.test", password: "SomePassword123!" });
      expect(preActLogin.status).toBe(403);
      expect(preActLogin.body.code).toBe("OWNER_ACTIVATION_REQUIRED");

      // Token verification probe works without consuming token
      const verifyRes = await request(app).get(`/api/staff/auth/activate/${rawToken}`);
      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.valid).toBe(true);
      expect(verifyRes.body.owner.email).toBe("sunil@sunrise.test");

      // Simulate expired activation token and confirm fail closed
      const expiredTokenRaw = crypto.randomBytes(32).toString("hex");
      const expiredUser = await User.create({
        name: "Expired Owner",
        email: "expired@sunrise.test",
        password: "RandomLongProvisionalPassword!1",
        role: "owner",
        resetPasswordToken: crypto.createHash("sha256").update(expiredTokenRaw).digest("hex"),
        resetPasswordExpire: new Date(Date.now() - 60000),
      });
      const expiredRes = await request(app)
        .put(`/api/staff/auth/activate/${expiredTokenRaw}`)
        .send({ password: "StrongPassword123" });
      expect(expiredRes.status).toBe(400);
      expect(expiredRes.body.code).toBe("INVALID_OR_EXPIRED_ACTIVATION_TOKEN");
      expect(expiredUser._id).toBeDefined();

      // Valid owner activation succeeds cleanly
      const activateRes = await request(app)
        .put(`/api/staff/auth/activate/${rawToken}`)
        .send({ password: "OwnerStrongPass99" });
      expect(activateRes.status).toBe(200);
      expect(activateRes.body.user.isEmailVerified).toBe(true);
      expect(activateRes.body.stores[0].slug).toBe("sunrise-chemists");

      // Replaying the exact same activation token must fail closed (single-use)
      const reuseRes = await request(app)
        .put(`/api/staff/auth/activate/${rawToken}`)
        .send({ password: "HijackedPassword99" });
      expect(reuseRes.status).toBe(400);
      expect(reuseRes.body.code).toBe("INVALID_OR_EXPIRED_ACTIVATION_TOKEN");

      // Resending activation on already verified owner refuses cleanly
      const resendAfter = await request(app)
        .post(`/api/platform/stores/${createRes.body.store._id}/resend-activation`)
        .set("Authorization", `Bearer ${superAdminToken}`);
      expect(resendAfter.status).toBe(400);
      expect(resendAfter.body.code).toBe("ALREADY_ACTIVATED");

      // Activated owner signs in via /api/staff/auth/login
      const ownerLoginRes = await request(app)
        .post("/api/staff/auth/login")
        .send({ email: "sunil@sunrise.test", password: "OwnerStrongPass99" });
      expect(ownerLoginRes.status).toBe(200);
      const ownerToken = ownerLoginRes.body.token;
      expect(ownerLoginRes.body.stores[0].role).toBe("owner");
      expect(ownerLoginRes.body.stores[0].store.isTenantOne).toBeUndefined();

      // Owner cannot access /api/platform/* routes (403 SUPERADMIN_REQUIRED)
      const escalationRes = await request(app)
        .get("/api/platform/stores")
        .set("Authorization", `Bearer ${ownerToken}`);
      expect(escalationRes.status).toBe(403);
      expect(escalationRes.body.code).toBe("SUPERADMIN_REQUIRED");

      // Owner configures pharmacy branding & storefront settings
      const updateSettingsRes = await request(app)
        .put("/api/admin/settings")
        .set("X-Store-Slug", "sunrise-chemists")
        .set("Authorization", `Bearer ${ownerToken}`)
        .send({
          name: "Sunrise Wholesale & Retail",
          branding: {
            primaryColor: "#0F766E",
            secondaryColor: "#14B8A6",
            tagline: "Trusted 24h Medical Wholesale",
            logo: "/uploads/sunrise-logo.png",
          },
          settings: {
            currency: "INR",
            minOrderAmount: 1500,
            orderNumberPrefix: "SUN",
          },
        });

      expect(updateSettingsRes.status).toBe(200);
      expect(updateSettingsRes.body.store.branding.primaryColor).toBe("#0F766E");

      // Storefront public config reflects new branding immediately (cache invalidated)
      const cfgRes = await request(app)
        .get("/api/storefront/config")
        .set("X-Store-Slug", "sunrise-chemists");
      expect(cfgRes.status).toBe(200);
      expect(cfgRes.body.store.name).toBe("Sunrise Wholesale & Retail");
      expect(cfgRes.body.store.branding.primaryColor).toBe("#0F766E");
      expect(cfgRes.body.store.settings.minOrderAmount).toBe(1500);

      // Staff without settings:manage cannot modify store settings
      const clerk = await User.create({
        name: "Sunrise Billing Clerk",
        email: "clerk@sunrise.test",
        password: "ClerkPassword123!",
        role: "staff",
      });
      await StoreMembership.create({
        store: createRes.body.store._id,
        user: clerk._id,
        role: "staff",
        permissions: ["orders:read"],
        status: "active",
      });
      const clerkLogin = await request(app)
        .post("/api/staff/auth/login")
        .send({ email: "clerk@sunrise.test", password: "ClerkPassword123!" });

      const forbiddenSettings = await request(app)
        .put("/api/admin/settings")
        .set("X-Store-Slug", "sunrise-chemists")
        .set("Authorization", `Bearer ${clerkLogin.body.token}`)
        .send({ name: "Hacked Name" });
      expect(forbiddenSettings.status).toBe(403);
      expect(forbiddenSettings.body.code).toBe("INSUFFICIENT_PERMISSIONS");

      // Create second independent pharmacy and verify Sunrise owner is denied access
      const otherStoreRes = await request(app)
        .post("/api/platform/stores")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({
          name: "WestEnd Pharmacy",
          slug: "westend-pharma",
          drugLicenseNumber: "DL-WEST-02",
          ownerName: "Vikram Patel",
          ownerEmail: "vikram@westend.test",
        });
      expect(otherStoreRes.status).toBe(201);

      const crossStoreAttempt = await request(app)
        .get("/api/admin/dashboard")
        .set("X-Store-Slug", "westend-pharma")
        .set("Authorization", `Bearer ${ownerToken}`);
      expect(crossStoreAttempt.status).toBe(403);
      expect(crossStoreAttempt.body.code).toBe("NO_STORE_MEMBERSHIP");

      // WestEnd storefront branding stays isolated default (no bleed from Sunrise)
      const westConfig = await request(app)
        .get("/api/storefront/config")
        .set("X-Store-Slug", "westend-pharma");
      expect(westConfig.status).toBe(200);
      expect(westConfig.body.store.name).toBe("WestEnd Pharmacy");
      expect(westConfig.body.store.branding.primaryColor).not.toBe("#0F766E");
    });
  });

  describe("4. Platform Super Admin directory, status lifecycle, domain cache invalidation & audit trail", () => {
    it("supports search, pagination, store details with membership/stats, suspend/reactivate, and domain cache invalidation", async () => {
      const storeRes = await request(app)
        .post("/api/platform/stores")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({
          name: "PrimeCare Depot",
          slug: "primecare-depot",
          drugLicenseNumber: "DL-PRIME-99",
          ownerName: "Anita Kapoor",
          ownerEmail: "anita@primecare.test",
          status: "pending_verification",
        });

      const storeId = storeRes.body.store._id;

      // Activate pending store -> cache invalidated immediately -> storefront accessible
      const actRes = await request(app)
        .put(`/api/platform/stores/${storeId}/status`)
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({ status: "active", reason: "Verified drug license documents" });
      expect(actRes.status).toBe(200);
      expect(actRes.body.store.status).toBe("active");

      const liveRes = await request(app)
        .get("/api/storefront/config")
        .set("X-Store-Slug", "primecare-depot");
      expect(liveRes.status).toBe(200);

      // Assign verified custom domain & resolve via Host/Origin
      const domRes = await request(app)
        .put(`/api/platform/stores/${storeId}/domain`)
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({ domain: "shop.primecare-depot.in", isVerified: true });
      expect(domRes.status).toBe(200);

      const byDomainRes = await request(app)
        .get("/api/storefront/config")
        .set("Origin", "https://shop.primecare-depot.in");
      expect(byDomainRes.status).toBe(200);
      expect(byDomainRes.body.store.slug).toBe("primecare-depot");

      // Change domain and ensure old domain is immediately invalidated from cache
      const domChangeRes = await request(app)
        .put(`/api/platform/stores/${storeId}/domain`)
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({ domain: "orders.primecare-depot.in", isVerified: true });
      expect(domChangeRes.status).toBe(200);

      const oldDomRes = await request(app)
        .get("/api/storefront/config")
        .set("Origin", "https://shop.primecare-depot.in");
      expect(oldDomRes.status).toBe(404);
      expect(oldDomRes.body.code).toBe("TENANT_NOT_FOUND");

      // Suspend store -> immediately blocks storefront requests
      const suspRes = await request(app)
        .put(`/api/platform/stores/${storeId}/status`)
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({ status: "suspended", reason: "Compliance hold" });
      expect(suspRes.status).toBe(200);

      const blockedRes = await request(app)
        .get("/api/storefront/config")
        .set("X-Store-Slug", "primecare-depot");
      expect(blockedRes.status).toBe(403);
      expect(blockedRes.body.code).toBe("TENANT_SUSPENDED");

      // Reactivate store -> restores access cleanly
      const reactRes = await request(app)
        .put(`/api/platform/stores/${storeId}/status`)
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({ status: "active" });
      expect(reactRes.status).toBe(200);

      const restoredRes = await request(app)
        .get("/api/storefront/config")
        .set("X-Store-Slug", "primecare-depot");
      expect(restoredRes.status).toBe(200);

      // Search & Pagination + Details Inspector + Audit Trail
      const searchRes = await request(app)
        .get("/api/platform/stores?search=primecare&page=1&limit=5")
        .set("Authorization", `Bearer ${superAdminToken}`);
      expect(searchRes.status).toBe(200);
      expect(searchRes.body.stores).toHaveLength(1);

      const detailRes = await request(app)
        .get(`/api/platform/stores/${storeId}`)
        .set("Authorization", `Bearer ${superAdminToken}`);
      expect(detailRes.status).toBe(200);
      expect(detailRes.body.ownerMembership.role).toBe("owner");
      expect(detailRes.body.stats.products).toBe(0);
      expect(detailRes.body.auditLogs.length).toBeGreaterThanOrEqual(4);

      const actions = detailRes.body.auditLogs.map((a) => a.action);
      expect(actions).toEqual(
        expect.arrayContaining([
          "STORE_ONBOARDED",
          "STORE_ACTIVATED",
          "STORE_DOMAIN_UPDATED",
          "STORE_SUSPENDED",
          "STORE_REACTIVATED",
        ])
      );
    });
  });

  describe("5. Obsolete Tenant #1 migration scripts remain hard-blocked", () => {
    it("blocks obsolete Tenant #1 migration functions & CLI scripts cleanly", async () => {
      await expect(bootstrapTenantOne({ dryRun: true })).rejects.toMatchObject({
        code: QUARANTINE_CODE,
      });
      await expect(runMigration({ dryRun: true })).rejects.toMatchObject({
        code: QUARANTINE_CODE,
      });
      await expect(dropLegacyIndexes({ dryRun: true })).rejects.toMatchObject({
        code: QUARANTINE_CODE,
      });
      await expect(verifyMigrationIntegrity()).rejects.toMatchObject({
        code: QUARANTINE_CODE,
      });

      const cliCheck = spawnSync(
        process.execPath,
        [path.resolve(__dirname, "../../scripts/migrateToMultiTenant.js")],
        { encoding: "utf8" }
      );
      expect(cliCheck.status).toBe(1);
      expect(`${cliCheck.stdout}${cliCheck.stderr}`).toContain("QUARANTINED / DISABLED");
    });
  });
});
