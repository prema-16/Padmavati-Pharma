const request = require("supertest");
const app = require("../../index");
const User = require("../../models/User");
const Store = require("../../models/Store");
const loginThrottle = require("../../middleware/loginThrottle");
const { clearTenantCache } = require("../../utils/tenantResolution");

describe("Phase 2 Stage 2.3 — Platform Super Admin Integration Tests", () => {
  let superAdminUser;
  let regularStaffUser;
  let superAdminToken;
  let staffToken;

  beforeEach(async () => {
    loginThrottle.resetAll();
    clearTenantCache();

    superAdminUser = await User.create({
      name: "Platform Super Admin",
      email: "operator@platform.com",
      password: "SuperAdminPassword123!",
      role: "owner",
      isSuperAdmin: true,
    });

    regularStaffUser = await User.create({
      name: "Regular Staff Member",
      email: "staff@regular.com",
      password: "Password123!",
      role: "staff",
      isSuperAdmin: false,
    });

    // Login as Super Admin
    const saLogin = await request(app)
      .post("/api/platform/auth/login")
      .send({
        email: "operator@platform.com",
        password: "SuperAdminPassword123!",
      });
    superAdminToken = saLogin.body.token;

    // Login as Staff
    const staffLogin = await request(app)
      .post("/api/staff/auth/login")
      .send({
        email: "staff@regular.com",
        password: "Password123!",
      });
    staffToken = staffLogin.body.token;
  });

  describe("POST /api/platform/auth/login", () => {
    it("should log in Super Admin and issue superadmin JWT", async () => {
      const res = await request(app)
        .post("/api/platform/auth/login")
        .send({
          email: "operator@platform.com",
          password: "SuperAdminPassword123!",
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.token).toBeDefined();
      expect(res.body.user.isSuperAdmin).toBe(true);
    });

    it("should reject non-superadmin user attempting platform login", async () => {
      const res = await request(app)
        .post("/api/platform/auth/login")
        .send({
          email: "staff@regular.com",
          password: "Password123!",
        });

      expect(res.status).toBe(401);
      expect(res.body.code).toBe("INVALID_CREDENTIALS");
    });
  });

  describe("Platform Super Admin Operations (/api/platform/*)", () => {
    it("should strictly reject staff token on platform routes with 403 SUPERADMIN_REQUIRED", async () => {
      const res = await request(app)
        .get("/api/platform/stores")
        .set("Authorization", `Bearer ${staffToken}`);

      expect(res.status).toBe(403);
      expect(res.body.code).toBe("SUPERADMIN_REQUIRED");
    });

    it("should create a new pharmacy store with owner", async () => {
      const res = await request(app)
        .post("/api/platform/stores")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({
          name: "Sanjivani Pharmacy",
          slug: "sanjivani-pharma",
          legalBusinessName: "Sanjivani Private Ltd",
          drugLicenseNumber: "DL-SANJIVANI-01",
          ownerEmail: "owner@sanjivani.com",
          contact: { email: "owner@sanjivani.com", phone: "9876543210" },
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.store.slug).toBe("sanjivani-pharma");

      // Verify store in database
      const storeInDb = await Store.findOne({ slug: "sanjivani-pharma" });
      expect(storeInDb).toBeDefined();
      expect(storeInDb.status).toBe("active");

      // Verify owner account provisioned with cryptographically secure activation token
      const ownerInDb = await User.findOne({ email: "owner@sanjivani.com" }).select("+password");
      expect(ownerInDb).toBeDefined();
      expect(ownerInDb.role).toBe("owner");
      expect(ownerInDb.password).not.toBe("TempPassword123!"); // No static hardcoded password!
      expect(ownerInDb.resetPasswordToken).toBeDefined();
      expect(ownerInDb.resetPasswordExpire).toBeDefined();
      expect(new Date(ownerInDb.resetPasswordExpire).getTime()).toBeGreaterThan(Date.now());

      // Verify credentials are NOT exposed in response payload
      expect(res.body.store.password).toBeUndefined();
      expect(res.body.password).toBeUndefined();
      expect(res.body.resetPasswordToken).toBeUndefined();
    });

    it("should list platform stores for Super Admin", async () => {
      // Create a test store first
      await Store.create({
        name: "Test Store",
        slug: "test-store",
        drugLicenseNumber: "DL-TEST-01",
        owner: superAdminUser._id,
        contact: { email: "test@store.com", phone: "9876543210" },
        address: { street: "123 St", city: "Mumbai", state: "MH", zipCode: "400001" },
      });

      const res = await request(app)
        .get("/api/platform/stores")
        .set("Authorization", `Bearer ${superAdminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.stores.length).toBeGreaterThanOrEqual(1);
    });

    it("should update store status (e.g. suspend a store)", async () => {
      const testStore = await Store.create({
        name: "Suspendable Store",
        slug: "suspendable-store",
        drugLicenseNumber: "DL-SUSP-01",
        owner: superAdminUser._id,
        contact: { email: "susp@store.com", phone: "9876543210" },
        address: { street: "123 St", city: "Mumbai", state: "MH", zipCode: "400001" },
        status: "active",
      });

      const res = await request(app)
        .put(`/api/platform/stores/${testStore._id}/status`)
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({ status: "suspended" });

      expect(res.status).toBe(200);
      expect(res.body.store.status).toBe("suspended");

      const check = await Store.findById(testStore._id);
      expect(check.status).toBe("suspended");
    });

    it("should return platform metrics", async () => {
      const res = await request(app)
        .get("/api/platform/metrics")
        .set("Authorization", `Bearer ${superAdminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.metrics.totalUsers).toBeDefined();
    });
  });
});
