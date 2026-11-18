const request = require("supertest");
const app = require("../../index");
const Store = require("../../models/Store");
const User = require("../../models/User");
const StoreMembership = require("../../models/StoreMembership");
const loginThrottle = require("../../middleware/loginThrottle");
const { clearTenantCache } = require("../../utils/tenantResolution");

describe("Phase 2 Stage 2.3 — Staff Auth & Store Management Integration Tests", () => {
  let storeA;
  let storeB;
  let ownerUser;
  let staffUser;
  let ownerToken;
  let staffToken;

  beforeEach(async () => {
    loginThrottle.resetAll();
    clearTenantCache();

    ownerUser = await User.create({
      name: "Dr. Vikram Owner",
      email: "vikram@medplus.com",
      password: "Password123!",
      role: "owner",
    });

    staffUser = await User.create({
      name: "Rahul Pharmacist",
      email: "rahul@pharma.com",
      password: "Password123!",
      role: "staff",
    });

    storeA = await Store.create({
      name: "MedPlus Central",
      slug: "medplus-central",
      drugLicenseNumber: "DL-MED-01",
      owner: ownerUser._id,
      contact: { email: "contact@medplus.com", phone: "9876543210" },
      address: { street: "100 MG Rd", city: "Mumbai", state: "MH", zipCode: "400001" },
      status: "active",
    });

    storeB = await Store.create({
      name: "MedPlus Express",
      slug: "medplus-express",
      drugLicenseNumber: "DL-MED-02",
      owner: ownerUser._id,
      contact: { email: "express@medplus.com", phone: "9876543211" },
      address: { street: "200 Link Rd", city: "Mumbai", state: "MH", zipCode: "400050" },
      status: "active",
    });

    // Owner holds memberships in Store A and Store B
    await StoreMembership.create({
      store: storeA._id,
      user: ownerUser._id,
      role: "owner",
      status: "active",
    });
    await StoreMembership.create({
      store: storeB._id,
      user: ownerUser._id,
      role: "owner",
      status: "active",
    });

    // Staff member holds membership in Store A only
    await StoreMembership.create({
      store: storeA._id,
      user: staffUser._id,
      role: "staff",
      permissions: ["orders:read", "catalog:read"],
      status: "active",
    });

    // Generate tokens via login
    const ownerLogin = await request(app)
      .post("/api/staff/auth/login")
      .send({ email: "vikram@medplus.com", password: "Password123!" });
    ownerToken = ownerLogin.body.token;

    const staffLogin = await request(app)
      .post("/api/staff/auth/login")
      .send({ email: "rahul@pharma.com", password: "Password123!" });
    staffToken = staffLogin.body.token;
  });

  describe("POST /api/staff/auth/login", () => {
    it("should log in staff member and return global staff token with store memberships", async () => {
      const res = await request(app)
        .post("/api/staff/auth/login")
        .send({
          email: "vikram@medplus.com",
          password: "Password123!",
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.token).toBeDefined();
      expect(res.body.user.email).toBe("vikram@medplus.com");
      expect(res.body.stores).toHaveLength(2);
    });

    it("should reject login with invalid password", async () => {
      const res = await request(app)
        .post("/api/staff/auth/login")
        .send({
          email: "vikram@medplus.com",
          password: "WrongPassword!",
        });

      expect(res.status).toBe(401);
      expect(res.body.code).toBe("INVALID_CREDENTIALS");
    });
  });

  describe("GET /api/staff/auth/stores", () => {
    it("should return list of stores where user holds active membership", async () => {
      const res = await request(app)
        .get("/api/staff/auth/stores")
        .set("Authorization", `Bearer ${staffToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.stores).toHaveLength(1);
      expect(res.body.stores[0].store.slug).toBe("medplus-central");
    });
  });

  describe("Store Staff Management (/api/store-admin/staff)", () => {
    it("should list staff members at store A for store owner", async () => {
      const res = await request(app)
        .get("/api/store-admin/staff")
        .set("X-Store-Slug", "medplus-central")
        .set("Authorization", `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.staff).toHaveLength(2); // Owner + Staff
    });

    it("should invite a new staff member to store A", async () => {
      const res = await request(app)
        .post("/api/store-admin/staff/invite")
        .set("X-Store-Slug", "medplus-central")
        .set("Authorization", `Bearer ${ownerToken}`)
        .send({
          name: "Dr. Ananya Dispatcher",
          email: "ananya@pharma.com",
          role: "manager",
          permissions: ["orders:manage", "catalog:read"],
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.membership.role).toBe("manager");
      expect(res.body.membership.permissions).toContain("orders:manage");
    });

    it("should update role and permissions of staff member", async () => {
      const staffMember = await StoreMembership.findOne({
        store: storeA._id,
        user: staffUser._id,
      });

      const res = await request(app)
        .put(`/api/store-admin/staff/${staffMember._id}/role`)
        .set("X-Store-Slug", "medplus-central")
        .set("Authorization", `Bearer ${ownerToken}`)
        .send({
          role: "admin",
          permissions: ["catalog:write", "orders:manage"],
        });

      expect(res.status).toBe(200);
      expect(res.body.membership.role).toBe("admin");
    });

    it("should suspend a staff member status", async () => {
      const staffMember = await StoreMembership.findOne({
        store: storeA._id,
        user: staffUser._id,
      });

      const res = await request(app)
        .put(`/api/store-admin/staff/${staffMember._id}/status`)
        .set("X-Store-Slug", "medplus-central")
        .set("Authorization", `Bearer ${ownerToken}`)
        .send({ status: "suspended" });

      expect(res.status).toBe(200);
      expect(res.body.membership.status).toBe("suspended");

      // Suspended staff member accessing store A must now be rejected with 403
      const staffAccessRes = await request(app)
        .get("/api/store-admin/staff")
        .set("X-Store-Slug", "medplus-central")
        .set("Authorization", `Bearer ${staffToken}`);

      expect(staffAccessRes.status).toBe(403);
      expect(staffAccessRes.body.code).toBe("MEMBERSHIP_SUSPENDED");
    });

    it("should return 404 RESOURCE_NOT_FOUND when attempting to modify foreign store staff member (Anti-Enumeration Masking)", async () => {
      // Store B has owner only. Create a membership on Store B
      const foreignStaffUser = await User.create({
        name: "Foreign Staff",
        email: "foreign@storeb.com",
        password: "Password123!",
        role: "staff",
      });
      const foreignMembership = await StoreMembership.create({
        store: storeB._id,
        user: foreignStaffUser._id,
        role: "staff",
        status: "active",
      });

      // Attempting to update foreign membership using Store A context
      const res = await request(app)
        .put(`/api/store-admin/staff/${foreignMembership._id}/role`)
        .set("X-Store-Slug", "medplus-central")
        .set("Authorization", `Bearer ${ownerToken}`)
        .send({ role: "admin" });

      expect(res.status).toBe(404);
      expect(res.body.code).toBe("RESOURCE_NOT_FOUND");
    });
  });
});
