const request = require("supertest");
const app = require("../../index");
const Store = require("../../models/Store");
const User = require("../../models/User");
const CustomerAccount = require("../../models/CustomerAccount");
const loginThrottle = require("../../middleware/loginThrottle");
const { clearTenantCache } = require("../../utils/tenantResolution");

describe("Phase 2 Stage 2.3 — Customer Storefront Auth Integration Tests", () => {
  let storeA;
  let storeB;
  let owner;

  beforeEach(async () => {
    loginThrottle.resetAll();
    clearTenantCache();

    owner = await User.create({
      name: "Pharmacy Owner",
      email: "owner@stores.com",
      password: "Password123!",
      role: "owner",
    });

    storeA = await Store.create({
      name: "MedPlus Pharmacy",
      slug: "medplus",
      drugLicenseNumber: "DL-MEDPLUS-1",
      owner: owner._id,
      contact: { email: "contact@medplus.com", phone: "9876543210" },
      address: { street: "123 High St", city: "Mumbai", state: "MH", zipCode: "400001" },
      status: "active",
    });

    storeB = await Store.create({
      name: "Apollo Pharmacy",
      slug: "apollo",
      drugLicenseNumber: "DL-APOLLO-1",
      owner: owner._id,
      contact: { email: "contact@apollo.com", phone: "9876543211" },
      address: { street: "456 Link Rd", city: "Pune", state: "MH", zipCode: "411001" },
      status: "active",
    });
  });

  describe("POST /api/customer/auth/register", () => {
    it("should register customer successfully under store A context", async () => {
      const res = await request(app)
        .post("/api/customer/auth/register")
        .set("X-Store-Slug", "medplus")
        .send({
          name: "Dr. Rajesh Sharma",
          email: "rajesh@clinic.in",
          password: "Password123!",
          companyName: "Sharma Clinic",
          licenseNumber: "DRUG-LIC-999",
          phone: "9123456789",
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.token).toBeDefined();
      expect(res.body.customer.name).toBe("Dr. Rajesh Sharma");
      expect(res.body.customer.email).toBe("rajesh@clinic.in");
      expect(res.body.customer.store.toString()).toBe(storeA._id.toString());
    });

    it("should reject registration if tenant context header is missing", async () => {
      const res = await request(app)
        .post("/api/customer/auth/register")
        .send({
          name: "Dr. Rajesh Sharma",
          email: "rajesh@clinic.in",
          password: "Password123!",
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe("MISSING_TENANT_CONTEXT");
    });

    it("should allow identical email registration on Store B (cross-store email independence)", async () => {
      // Register on Store A
      await request(app)
        .post("/api/customer/auth/register")
        .set("X-Store-Slug", "medplus")
        .send({
          name: "Dr. Rajesh Sharma",
          email: "rajesh@clinic.in",
          password: "PasswordStoreA!",
        });

      // Register same email on Store B with different password
      const resB = await request(app)
        .post("/api/customer/auth/register")
        .set("X-Store-Slug", "apollo")
        .send({
          name: "Dr. Rajesh Sharma (Apollo Branch)",
          email: "rajesh@clinic.in",
          password: "PasswordStoreB!",
        });

      expect(resB.status).toBe(201);
      expect(resB.body.success).toBe(true);
      expect(resB.body.customer.store.toString()).toBe(storeB._id.toString());

      // Verify two distinct CustomerAccount documents exist in database
      const count = await CustomerAccount.countDocuments({ email: "rajesh@clinic.in" });
      expect(count).toBe(2);
    });

    it("should reject duplicate registration on the same store", async () => {
      await request(app)
        .post("/api/customer/auth/register")
        .set("X-Store-Slug", "medplus")
        .send({
          name: "First Registration",
          email: "duplicate@clinic.in",
          password: "Password123!",
        });

      const res = await request(app)
        .post("/api/customer/auth/register")
        .set("X-Store-Slug", "medplus")
        .send({
          name: "Second Registration",
          email: "duplicate@clinic.in",
          password: "Password456!",
        });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe("EMAIL_ALREADY_REGISTERED");
    });
  });

  describe("POST /api/customer/auth/login", () => {
    beforeEach(async () => {
      await CustomerAccount.create({
        store: storeA._id,
        name: "Login Test Customer",
        email: "login@test.com",
        password: "Password123!",
      });
    });

    it("should log in successfully and return customer JWT with storeId", async () => {
      const res = await request(app)
        .post("/api/customer/auth/login")
        .set("X-Store-Slug", "medplus")
        .send({
          email: "login@test.com",
          password: "Password123!",
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.token).toBeDefined();
      expect(res.body.customer.email).toBe("login@test.com");
    });

    it("should reject login with wrong password", async () => {
      const res = await request(app)
        .post("/api/customer/auth/login")
        .set("X-Store-Slug", "medplus")
        .send({
          email: "login@test.com",
          password: "WrongPassword!",
        });

      expect(res.status).toBe(401);
      expect(res.body.code).toBe("INVALID_CREDENTIALS");
    });

    it("should reject login if customer does not exist in requested store", async () => {
      // User registered on Store A, attempts login on Store B
      const res = await request(app)
        .post("/api/customer/auth/login")
        .set("X-Store-Slug", "apollo")
        .send({
          email: "login@test.com",
          password: "Password123!",
        });

      expect(res.status).toBe(401);
      expect(res.body.code).toBe("INVALID_CREDENTIALS");
    });
  });

  describe("GET /api/customer/auth/me & Profile / Password Lifecycle", () => {
    let customer;
    let customerToken;

    beforeEach(async () => {
      customer = await CustomerAccount.create({
        store: storeA._id,
        name: "Profile Customer",
        email: "profile@customer.com",
        password: "Password123!",
        phone: "9876543210",
      });
      customerToken = customer.getSignedCustomerJwtToken();
    });

    it("should retrieve customer profile with valid customer JWT", async () => {
      const res = await request(app)
        .get("/api/customer/auth/me")
        .set("X-Store-Slug", "medplus")
        .set("Authorization", `Bearer ${customerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.customer.email).toBe("profile@customer.com");
    });

    it("should update profile successfully", async () => {
      const res = await request(app)
        .put("/api/customer/auth/updateprofile")
        .set("X-Store-Slug", "medplus")
        .set("Authorization", `Bearer ${customerToken}`)
        .send({
          name: "Updated Name",
          companyName: "New Pharmacy Ltd",
        });

      expect(res.status).toBe(200);
      expect(res.body.customer.name).toBe("Updated Name");
      expect(res.body.customer.companyName).toBe("New Pharmacy Ltd");
    });

    it("should change password and issue new token, invalidating previous session", async () => {
      const res = await request(app)
        .put("/api/customer/auth/changepassword")
        .set("X-Store-Slug", "medplus")
        .set("Authorization", `Bearer ${customerToken}`)
        .send({
          currentPassword: "Password123!",
          newPassword: "BrandNewPassword123!",
        });

      expect(res.status).toBe(200);
      expect(res.body.token).toBeDefined();
      const newToken = res.body.token;

      // Old token must now be rejected with 401 SESSION_REVOKED
      const oldTokenRes = await request(app)
        .get("/api/customer/auth/me")
        .set("X-Store-Slug", "medplus")
        .set("Authorization", `Bearer ${customerToken}`);

      expect(oldTokenRes.status).toBe(401);
      expect(oldTokenRes.body.code).toBe("SESSION_REVOKED");

      // New token must work cleanly
      const newTokenRes = await request(app)
        .get("/api/customer/auth/me")
        .set("X-Store-Slug", "medplus")
        .set("Authorization", `Bearer ${newToken}`);

      expect(newTokenRes.status).toBe(200);
    });

    it("should logout customer and invalidate tokenVersion", async () => {
      const logoutRes = await request(app)
        .post("/api/customer/auth/logout")
        .set("X-Store-Slug", "medplus")
        .set("Authorization", `Bearer ${customerToken}`);

      expect(logoutRes.status).toBe(200);
      expect(logoutRes.body.success).toBe(true);

      // Replayed token must return 401
      const meRes = await request(app)
        .get("/api/customer/auth/me")
        .set("X-Store-Slug", "medplus")
        .set("Authorization", `Bearer ${customerToken}`);

      expect(meRes.status).toBe(401);
      expect(meRes.body.code).toBe("SESSION_REVOKED");
    });
  });
});
