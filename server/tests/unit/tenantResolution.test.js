const mongoose = require("mongoose");
const Store = require("../../models/Store");
const User = require("../../models/User");
const {
  resolveTenant,
  resolveSingleSource,
  assertStoreOperational,
  normalizeSlug,
  isValidSlug,
  isReservedSlug,
  isValidObjectId,
  extractHostname,
  invalidateTenantCache,
  clearTenantCache,
  TenantError,
} = require("../../utils/tenantResolution");

describe("Phase 2 Stage 2.2 — Tenant Resolution Utilities Unit Tests", () => {
  let ownerUser;
  let tenantOne;
  let tenantTwo;
  let suspendedTenant;
  let pendingTenant;
  let customDomainTenant;
  let unverifiedDomainTenant;

  beforeEach(async () => {
    clearTenantCache();
    await Store.deleteMany({});
    await User.deleteMany({});

    ownerUser = await User.create({
      name: "Tenant Owner",
      email: "owner@tenants.com",
      password: "Password123!",
      role: "owner",
    });

    // 1. Padmavati Pharma (Tenant #1)
    tenantOne = await Store.create({
      name: "Padmavati Pharma",
      slug: "padmavati",
      drugLicenseNumber: "DL-PADMA-001",
      owner: ownerUser._id,
      contact: { email: "contact@padmavati.com", phone: "1111111111" },
      address: { street: "1 Main St", city: "Pune", state: "MH", zipCode: "411001" },
      isTenantOne: true,
      status: "active",
    });

    // 2. Green Cross Pharmacy (Tenant #2)
    tenantTwo = await Store.create({
      name: "Green Cross Pharmacy",
      slug: "green-cross",
      drugLicenseNumber: "DL-GREEN-002",
      owner: ownerUser._id,
      contact: { email: "contact@greencross.com", phone: "2222222222" },
      address: { street: "2 Chemist Rd", city: "Mumbai", state: "MH", zipCode: "400001" },
      status: "active",
    });

    // 3. Suspended Tenant
    suspendedTenant = await Store.create({
      name: "Suspended Pharmacy",
      slug: "suspended-pharma",
      drugLicenseNumber: "DL-SUSP-003",
      owner: ownerUser._id,
      contact: { email: "susp@pharma.com", phone: "3333333333" },
      address: { street: "3 St", city: "Pune", state: "MH", zipCode: "411002" },
      status: "suspended",
    });

    // 4. Pending Verification Tenant
    pendingTenant = await Store.create({
      name: "Pending Pharmacy",
      slug: "pending-pharma",
      drugLicenseNumber: "DL-PEND-004",
      owner: ownerUser._id,
      contact: { email: "pending@pharma.com", phone: "4444444444" },
      address: { street: "4 St", city: "Pune", state: "MH", zipCode: "411003" },
      status: "pending_verification",
    });

    // 5. Verified Custom Domain Tenant
    customDomainTenant = await Store.create({
      name: "City Chemists",
      slug: "city-chemists",
      drugLicenseNumber: "DL-CITY-005",
      owner: ownerUser._id,
      contact: { email: "city@chemists.com", phone: "5555555555" },
      address: { street: "5 St", city: "Delhi", state: "DL", zipCode: "110001" },
      customDomain: {
        domain: "www.citychemists.in",
        isVerified: true,
        verifiedAt: new Date(),
      },
      status: "active",
    });

    // 6. Unverified Custom Domain Tenant
    unverifiedDomainTenant = await Store.create({
      name: "Unverified Chemists",
      slug: "unverified-chemists",
      drugLicenseNumber: "DL-UNV-006",
      owner: ownerUser._id,
      contact: { email: "unv@chemists.com", phone: "6666666666" },
      address: { street: "6 St", city: "Delhi", state: "DL", zipCode: "110002" },
      customDomain: {
        domain: "www.unverified.in",
        isVerified: false,
      },
      status: "active",
    });
  });

  afterAll(() => {
    clearTenantCache();
  });

  describe("Helper Validators & Extractors", () => {
    it("should normalize slugs with NFKC and lowercase", () => {
      expect(normalizeSlug("  Padmavati-Pharma  ")).toBe("padmavati-pharma");
      expect(normalizeSlug("\uFF30\uFF41\uFF44\uFF4D\uFF41\uFF56\uFF41\uFF54\uFF49")).toBe("padmavati");
    });

    it("should validate slug formats accurately", () => {
      expect(isValidSlug("valid-slug-123")).toBe(true);
      expect(isValidSlug("ab")).toBe(false); // min 3 chars
      expect(isValidSlug("invalid--hyphens")).toBe(false);
      expect(isValidSlug("-starts-with-hyphen")).toBe(false);
      expect(isValidSlug("ends-with-hyphen-")).toBe(false);
      expect(isValidSlug("UpperCase")).toBe(true); // normalizes to lowercase
    });

    it("should identify reserved system slugs", () => {
      expect(isReservedSlug("admin")).toBe(true);
      expect(isReservedSlug("superadmin")).toBe(true);
      expect(isReservedSlug("api")).toBe(true);
      expect(isReservedSlug("platform")).toBe(true);
      expect(isReservedSlug("health")).toBe(true);
      expect(isReservedSlug("billing")).toBe(true);
      expect(isReservedSlug("green-cross")).toBe(false);
      expect(isReservedSlug("padmavati")).toBe(false);
    });

    it("should validate MongoDB ObjectId format", () => {
      expect(isValidObjectId(new mongoose.Types.ObjectId().toString())).toBe(true);
      expect(isValidObjectId("invalid-id")).toBe(false);
      expect(isValidObjectId("12345")).toBe(false);
      expect(isValidObjectId("")).toBe(false);
    });

    it("should extract hostnames cleanly from URLs, ports, trailing dots and IPv6", () => {
      expect(extractHostname("https://padmavati.vercel.app/catalog")).toBe("padmavati.vercel.app");
      expect(extractHostname("http://localhost:5173")).toBe("localhost");
      expect(extractHostname("www.citychemists.in:443")).toBe("www.citychemists.in");
      expect(extractHostname("https://www.citychemists.in.:8443")).toBe("www.citychemists.in"); // trailing dot stripped
      expect(extractHostname("www.citychemists.in.")).toBe("www.citychemists.in"); // bare trailing dot stripped
      expect(extractHostname("[::1]:5000")).toBe("::1"); // IPv6
      expect(extractHostname("invalid-url")).toBe("invalid-url");
      expect(extractHostname(null)).toBeNull();
    });
  });

  describe("resolveSingleSource()", () => {
    it("should resolve store by valid ID", async () => {
      const store = await resolveSingleSource({ id: tenantTwo._id.toString() });
      expect(store).toBeDefined();
      expect(store.slug).toBe("green-cross");
    });

    it("should reject malformed ID with 400", async () => {
      await expect(resolveSingleSource({ id: "invalid-id" })).rejects.toThrow(
        /Invalid tenant ID format/
      );
    });

    it("should resolve store by slug", async () => {
      const store = await resolveSingleSource({ slug: "green-cross" });
      expect(store).toBeDefined();
      expect(store._id.toString()).toBe(tenantTwo._id.toString());
    });

    it("should reject reserved slug with 400", async () => {
      await expect(resolveSingleSource({ slug: "admin" })).rejects.toThrow(/Reserved slug/);
    });

    it("should NOT auto-resolve Padmavati on legacy Vercel storefront hosts under Stage 2.7 clean platform", async () => {
      await expect(
        resolveSingleSource({
          host: "https://padmavati-pharma-e5mzwqqo9-premanand-londhe-s-projects.vercel.app",
        })
      ).rejects.toMatchObject({
        statusCode: 404,
        code: "TENANT_NOT_FOUND",
      });
    });

    it("should NOT resolve Padmavati for shared backend API host", async () => {
      const store = await resolveSingleSource({
        host: "https://padmavati-pharma.onrender.com",
      });
      expect(store).toBeNull();
    });

    it("should resolve store with verified custom domain", async () => {
      const store = await resolveSingleSource({ host: "https://www.citychemists.in" });
      expect(store).toBeDefined();
      expect(store.slug).toBe("city-chemists");
    });

    it("should resolve store with verified custom domain having trailing DNS dot", async () => {
      const store = await resolveSingleSource({ host: "https://www.citychemists.in." });
      expect(store).toBeDefined();
      expect(store.slug).toBe("city-chemists");
    });

    it("should reject unverified custom domain with 404", async () => {
      await expect(
        resolveSingleSource({ host: "https://www.unverified.in" })
      ).rejects.toThrow(/Custom domain 'www.unverified.in' is not verified/);
    });

    it("should resolve store via platform subdomain (slug.saasplatform.com)", async () => {
      process.env.PLATFORM_DOMAIN = "saasplatform.com";
      const store = await resolveSingleSource({ host: "https://green-cross.saasplatform.com" });
      expect(store).toBeDefined();
      expect(store.slug).toBe("green-cross");
    });
  });

  describe("resolveTenant() Conflict Detection & Status Assertion", () => {
    it("should resolve cleanly when header slug and ID match the same store", async () => {
      const resolved = await resolveTenant({
        id: tenantTwo._id.toString(),
        slug: "green-cross",
      });
      expect(resolved).toBeDefined();
      expect(resolved.slug).toBe("green-cross");
    });

    it("should fail closed with 400 when X-Store-Slug and X-Store-Id CONFLICT", async () => {
      await expect(
        resolveTenant({
          id: tenantOne._id.toString(), // Padmavati
          slug: "green-cross",          // GreenCross
        })
      ).rejects.toThrow(/Conflicting tenant identifiers provided/);
    });

    it("should fail closed with 400 when Header slug and Host domain CONFLICT", async () => {
      await expect(
        resolveTenant({
          slug: "green-cross",
          host: "https://www.citychemists.in", // CityChemists
        })
      ).rejects.toThrow(/Conflicting tenant identifiers provided/);
    });

    it("should fail closed with 400 when Header slug and Path slug CONFLICT", async () => {
      await expect(
        resolveTenant({
          slug: "green-cross",
          pathSlug: "padmavati", // Conflicting path slug
        })
      ).rejects.toThrow(/Conflicting tenant identifiers provided/);
    });

    it("should fail closed with 403 when resolved store is SUSPENDED", async () => {
      await expect(resolveTenant({ slug: "suspended-pharma" })).rejects.toThrow(
        /This pharmacy account has been suspended/
      );
    });

    it("should fail closed with 403 when resolved store is PENDING VERIFICATION", async () => {
      await expect(resolveTenant({ slug: "pending-pharma" })).rejects.toThrow(
        /This pharmacy account is pending verification/
      );
    });

    it("should return null when no selectors or hosts are provided", async () => {
      const resolved = await resolveTenant({});
      expect(resolved).toBeNull();
    });
  });

  describe("Tenant Cache Management", () => {
    it("should cache tenant resolution and allow cache invalidation", async () => {
      const store1 = await resolveTenant({ slug: "green-cross" });
      expect(store1).toBeDefined();

      // Invalidate cache
      invalidateTenantCache("green-cross");

      // Resolves again fresh from DB
      const store2 = await resolveTenant({ slug: "green-cross" });
      expect(store2._id.toString()).toBe(store1._id.toString());
    });

    it("should prevent in-memory cache pollution when caller mutates returned store object", async () => {
      // 1. Resolve store and populate cache
      const store1 = await resolveTenant({ slug: "green-cross" });
      expect(store1.name).toBe("Green Cross Pharmacy");

      // 2. Caller mutates returned object properties
      store1.name = "Hacked Store Name In Memory";
      store1.customMaliciousProperty = "compromised";

      // 3. Second resolution from cache should remain pristine and unpolluted
      const store2 = await resolveTenant({ slug: "green-cross" });
      expect(store2.name).toBe("Green Cross Pharmacy");
      expect(store2.customMaliciousProperty).toBeUndefined();
    });
  });
});
