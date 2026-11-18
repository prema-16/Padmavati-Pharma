const request = require("supertest");
const jwt = require("jsonwebtoken");
const app = require("../../index");
const Store = require("../../models/Store");
const User = require("../../models/User");
const CustomerAccount = require("../../models/CustomerAccount");
const StoreMembership = require("../../models/StoreMembership");
const loginThrottle = require("../../middleware/loginThrottle");
const { clearTenantCache } = require("../../utils/tenantResolution");

describe("Phase 2 Stage 2.3 — Adversarial Security Penetration Tests (SEC-01 - SEC-13, SEC-16 - SEC-26, D1-01 - D1-06)", () => {
  let storeA;
  let storeB;
  let padmavatiStore;
  let ownerA;
  let ownerB;
  let customerA;
  let customerB;
  let staffA;
  let staffB;
  let adminA;
  let superAdmin;
  let ownerMembershipA;
  let adminMembershipA;

  let customerTokenA;
  let customerTokenB;
  let staffTokenA;
  let staffTokenB;
  let adminTokenA;
  let ownerTokenA;
  let superAdminToken;

  beforeEach(async () => {
    loginThrottle.resetAll();
    clearTenantCache();
    delete process.env.FEATURE_LEGACY_AUTH_FALLBACK;
    delete process.env.LEGACY_TRANSITION_DEADLINE;

    // 1. Create Owners
    ownerA = await User.create({
      name: "Owner A",
      email: "owner@storea.com",
      password: "Password123!",
      role: "owner",
    });

    ownerB = await User.create({
      name: "Owner B",
      email: "owner@storeb.com",
      password: "Password123!",
      role: "owner",
    });

    // 2. Create Stores
    storeA = await Store.create({
      name: "Store Alpha",
      slug: "store-alpha",
      drugLicenseNumber: "DL-ALPHA-01",
      owner: ownerA._id,
      contact: { email: "contact@alpha.com", phone: "9876543210" },
      address: { street: "100 Alpha St", city: "Mumbai", state: "MH", zipCode: "400001" },
      status: "active",
    });

    storeB = await Store.create({
      name: "Store Beta",
      slug: "store-beta",
      drugLicenseNumber: "DL-BETA-01",
      owner: ownerB._id,
      contact: { email: "contact@beta.com", phone: "9876543211" },
      address: { street: "200 Beta St", city: "Pune", state: "MH", zipCode: "411001" },
      status: "active",
    });

    padmavatiStore = await Store.create({
      name: "Padmavati Wholesale",
      slug: "padmavati",
      drugLicenseNumber: "DL-PADMAVATI-01",
      owner: ownerA._id,
      contact: { email: "padmavati@store.com", phone: "9876543212" },
      address: { street: "1 Padmavati Rd", city: "Mumbai", state: "MH", zipCode: "400002" },
      status: "active",
      isTenantOne: true,
    });

    // 3. Create Store Memberships for Owners
    ownerMembershipA = await StoreMembership.create({
      store: storeA._id,
      user: ownerA._id,
      role: "owner",
      status: "active",
    });
    await StoreMembership.create({
      store: storeB._id,
      user: ownerB._id,
      role: "owner",
      status: "active",
    });
    await StoreMembership.create({
      store: padmavatiStore._id,
      user: ownerA._id,
      role: "owner",
      status: "active",
    });

    // 4. Create Customers
    customerA = await CustomerAccount.create({
      store: storeA._id,
      name: "Customer Alpha",
      email: "buyer@alpha.com",
      password: "Password123!",
      isActive: true,
      tokenVersion: 0,
    });
    customerTokenA = customerA.getSignedCustomerJwtToken();

    customerB = await CustomerAccount.create({
      store: storeB._id,
      name: "Customer Beta",
      email: "buyer@beta.com",
      password: "Password123!",
      isActive: true,
      tokenVersion: 0,
    });
    customerTokenB = customerB.getSignedCustomerJwtToken();

    // 5. Create Staff & Admin Users & Memberships
    staffA = await User.create({
      name: "Staff Alpha",
      email: "staff@alpha.com",
      password: "Password123!",
      role: "staff",
      isActive: true,
      tokenVersion: 0,
    });
    await StoreMembership.create({
      store: storeA._id,
      user: staffA._id,
      role: "staff",
      permissions: ["orders:read", "catalog:read"],
      status: "active",
    });

    staffB = await User.create({
      name: "Staff Beta",
      email: "staff@beta.com",
      password: "Password123!",
      role: "staff",
      isActive: true,
      tokenVersion: 0,
    });
    await StoreMembership.create({
      store: storeB._id,
      user: staffB._id,
      role: "staff",
      permissions: ["orders:read", "catalog:read"],
      status: "active",
    });

    adminA = await User.create({
      name: "Admin Alpha",
      email: "admin@alpha.com",
      password: "Password123!",
      role: "staff",
      isActive: true,
      tokenVersion: 0,
    });
    adminMembershipA = await StoreMembership.create({
      store: storeA._id,
      user: adminA._id,
      role: "admin",
      permissions: ["staff:manage", "orders:manage"],
      status: "active",
    });

    // 6. Create Super Admin
    superAdmin = await User.create({
      name: "Super Administrator",
      email: "superadmin@platform.com",
      password: "SuperPassword123!",
      role: "owner",
      isSuperAdmin: true,
      isActive: true,
      tokenVersion: 0,
    });

    // Generate tokens
    ownerTokenA = jwt.sign(
      { id: ownerA._id, type: "staff", tokenVersion: 0 },
      process.env.JWT_SECRET,
      { expiresIn: "24h" }
    );
    adminTokenA = jwt.sign(
      { id: adminA._id, type: "staff", tokenVersion: 0 },
      process.env.JWT_SECRET,
      { expiresIn: "24h" }
    );
    staffTokenA = jwt.sign(
      { id: staffA._id, type: "staff", tokenVersion: 0 },
      process.env.JWT_SECRET,
      { expiresIn: "24h" }
    );
    staffTokenB = jwt.sign(
      { id: staffB._id, type: "staff", tokenVersion: 0 },
      process.env.JWT_SECRET,
      { expiresIn: "24h" }
    );
    superAdminToken = jwt.sign(
      { id: superAdmin._id, type: "superadmin", isSuperAdmin: true, tokenVersion: 0 },
      process.env.JWT_SECRET,
      { expiresIn: "8h" }
    );
  });

  describe("Adversarial Penetration Proofs (SEC-01 - SEC-08)", () => {
    it("SEC-01: Cross-Tenant Customer Token Replay must fail with 401 TENANT_TOKEN_MISMATCH", async () => {
      // Replay Customer A's token against Store B
      const res = await request(app)
        .get("/api/customer/auth/me")
        .set("X-Store-Slug", "store-beta")
        .set("Authorization", `Bearer ${customerTokenA}`);

      expect(res.status).toBe(401);
      expect(res.body.code).toBe("TENANT_TOKEN_MISMATCH");
    });

    it("SEC-02: Header Spoofing with Conflicting Selectors must fail closed with 400 TENANT_CONFLICT", async () => {
      // Attacker sends X-Store-Id for Store A and header X-Store-Slug for Store B
      const res = await request(app)
        .get("/api/customer/auth/me")
        .set("X-Store-Id", storeA._id.toString())
        .set("X-Store-Slug", "store-beta")
        .set("Authorization", `Bearer ${customerTokenA}`);

      expect(res.status).toBe(400);
      expect(res.body.code).toBe("TENANT_CONFLICT");
    });

    it("SEC-03: Customer Token on Staff Admin Route must fail with 401 INVALID_TOKEN_TYPE", async () => {
      const res = await request(app)
        .get("/api/store-admin/staff")
        .set("X-Store-Slug", "store-alpha")
        .set("Authorization", `Bearer ${customerTokenA}`);

      expect(res.status).toBe(401);
      expect(res.body.code).toBe("INVALID_TOKEN_TYPE");
    });

    it("SEC-04: Staff Token on Customer Route must fail with 401 INVALID_TOKEN_TYPE", async () => {
      const res = await request(app)
        .get("/api/customer/auth/me")
        .set("X-Store-Slug", "store-alpha")
        .set("Authorization", `Bearer ${staffTokenA}`);

      expect(res.status).toBe(401);
      expect(res.body.code).toBe("INVALID_TOKEN_TYPE");
    });

    it("SEC-05: Super Admin Token on Customer Route must fail with 401 INVALID_TOKEN_TYPE", async () => {
      const res = await request(app)
        .get("/api/customer/auth/me")
        .set("X-Store-Slug", "store-alpha")
        .set("Authorization", `Bearer ${superAdminToken}`);

      expect(res.status).toBe(401);
      expect(res.body.code).toBe("INVALID_TOKEN_TYPE");
    });

    it("SEC-06: Staff Cross-Store Access Denial must fail with 403 NO_STORE_MEMBERSHIP", async () => {
      // Staff member of Store A tries accessing Store B staff management
      const res = await request(app)
        .get("/api/store-admin/staff")
        .set("X-Store-Slug", "store-beta")
        .set("Authorization", `Bearer ${staffTokenA}`);

      expect(res.status).toBe(403);
      expect(res.body.code).toBe("NO_STORE_MEMBERSHIP");
    });

    it("SEC-07: Suspended Staff Membership Denial must fail with 403 MEMBERSHIP_SUSPENDED", async () => {
      // Suspend Staff A's membership in Store A
      await StoreMembership.findOneAndUpdate(
        { store: storeA._id, user: staffA._id },
        { status: "suspended" }
      );

      const res = await request(app)
        .get("/api/store-admin/staff")
        .set("X-Store-Slug", "store-alpha")
        .set("Authorization", `Bearer ${staffTokenA}`);

      expect(res.status).toBe(403);
      expect(res.body.code).toBe("MEMBERSHIP_SUSPENDED");
    });

    it("SEC-08: Insufficient Permission Privilege Escalation must fail with 403 INSUFFICIENT_PERMISSIONS", async () => {
      // Staff A only has orders:read and catalog:read, lacks staff:manage
      const res = await request(app)
        .post("/api/store-admin/staff/invite")
        .set("X-Store-Slug", "store-alpha")
        .set("Authorization", `Bearer ${staffTokenA}`)
        .send({
          name: "Unauthorized Invitee",
          email: "unauthorized@test.com",
          role: "staff",
        });

      expect(res.status).toBe(403);
      expect(res.body.code).toBe("INSUFFICIENT_PERMISSIONS");
    });
  });

  describe("Session Revocation & Anti-Enumeration (SEC-09 - SEC-18)", () => {
    it("SEC-09 & SEC-10: Cross-Tenant Resource Lookup must return 404 RESOURCE_NOT_FOUND (Masking)", async () => {
      // Create a foreign membership on Store B
      const foreignMembership = await StoreMembership.findOne({
        store: storeB._id,
        user: staffB._id,
      });

      // Login as Owner of Store A
      const ownerTokenA = jwt.sign(
        { id: ownerA._id, type: "staff", tokenVersion: 0 },
        process.env.JWT_SECRET
      );

      // Attempt to access Store B's membership from Store A
      const res = await request(app)
        .put(`/api/store-admin/staff/${foreignMembership._id}/role`)
        .set("X-Store-Slug", "store-alpha")
        .set("Authorization", `Bearer ${ownerTokenA}`)
        .send({ role: "manager" });

      expect(res.status).toBe(404);
      expect(res.body.code).toBe("RESOURCE_NOT_FOUND");
    });

    it("SEC-11: Revoked Customer Session Replay must fail with 401 SESSION_REVOKED", async () => {
      // Customer logs out, bumping tokenVersion in database
      await CustomerAccount.findByIdAndUpdate(customerA._id, { $inc: { tokenVersion: 1 } });

      const res = await request(app)
        .get("/api/customer/auth/me")
        .set("X-Store-Slug", "store-alpha")
        .set("Authorization", `Bearer ${customerTokenA}`);

      expect(res.status).toBe(401);
      expect(res.body.code).toBe("SESSION_REVOKED");
    });

    it("SEC-12: Revoked Staff Session Replay must fail with 401 SESSION_REVOKED", async () => {
      // Staff user session revoked
      await User.findByIdAndUpdate(staffA._id, { $inc: { tokenVersion: 1 } });

      const res = await request(app)
        .get("/api/store-admin/staff")
        .set("X-Store-Slug", "store-alpha")
        .set("Authorization", `Bearer ${staffTokenA}`);

      expect(res.status).toBe(401);
      expect(res.body.code).toBe("SESSION_REVOKED");
    });

    it("SEC-13: Suspended Store Access must fail with 403 TENANT_SUSPENDED / STORE_SUSPENDED", async () => {
      await Store.findByIdAndUpdate(storeA._id, { status: "suspended" });

      const res = await request(app)
        .get("/api/store-admin/staff")
        .set("X-Store-Slug", "store-alpha")
        .set("Authorization", `Bearer ${staffTokenA}`);

      expect(res.status).toBe(403);
      expect(["TENANT_SUSPENDED", "STORE_SUSPENDED"]).toContain(res.body.code);
    });

    it("SEC-16: Cross-Store Login Throttling Isolation (Store B failures do not lock Store A)", async () => {
      const email = "shared@dentist.in";
      // Register on both Store A and Store B
      await CustomerAccount.create({
        store: storeA._id,
        name: "Store A Dentist",
        email,
        password: "StoreAPassword123!",
      });
      await CustomerAccount.create({
        store: storeB._id,
        name: "Store B Dentist",
        email,
        password: "StoreBPassword123!",
      });

      // Attacker fails 5 times on Store B
      for (let i = 0; i < 5; i++) {
        await request(app)
          .post("/api/customer/auth/login")
          .set("X-Store-Slug", "store-beta")
          .send({ email, password: "WrongPassword!" });
      }

      // Store A login must proceed smoothly with 200 OK!
      const storeARes = await request(app)
        .post("/api/customer/auth/login")
        .set("X-Store-Slug", "store-alpha")
        .send({ email, password: "StoreAPassword123!" });

      expect(storeARes.status).toBe(200);
      expect(storeARes.body.success).toBe(true);
      expect(storeARes.body.token).toBeDefined();
    });

    it("SEC-17: Unicode NFKC Homoglyph Attack duplicate rejection", async () => {
      // Full-width email: ａｌｐｈａ＠ｃｌｉｎｉｃ．ｉｎ
      const fullWidthEmail = "\uFF41\uFF4C\uFF50\uFF48\uFF41\uFF20\uFF43\uFF4C\uFF49\uFF4E\uFF49\uFF43\uFF0E\uFF49\uFF4E";
      const asciiEmail = "alpha@clinic.in";

      // Register with standard email
      await request(app)
        .post("/api/customer/auth/register")
        .set("X-Store-Slug", "store-alpha")
        .send({
          name: "Standard Customer",
          email: asciiEmail,
          password: "Password123!",
        });

      // Attempt to register with equivalent full-width representation
      const res = await request(app)
        .post("/api/customer/auth/register")
        .set("X-Store-Slug", "store-alpha")
        .send({
          name: "Homoglyph Attacker",
          email: fullWidthEmail,
          password: "Password456!",
        });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe("EMAIL_ALREADY_REGISTERED");
    });
  });

  describe("Padmavati Tenant #1 Legacy Token Decision 1 Validation Tests (D1-01 - D1-06)", () => {
    let legacyCustomer;
    let migratedCustomer;

    beforeEach(async () => {
      process.env.FEATURE_LEGACY_AUTH_FALLBACK = "true";
      delete process.env.LEGACY_TRANSITION_DEADLINE;

      legacyCustomer = await User.create({
        name: "Legacy Padmavati Customer",
        email: "legacy@padmavati.com",
        password: "Password123!",
        role: "customer",
        isActive: true,
        tokenVersion: 0,
      });

      migratedCustomer = await CustomerAccount.create({
        _id: legacyCustomer._id, // Exact ObjectId preserved
        store: padmavatiStore._id,
        name: legacyCustomer.name,
        email: legacyCustomer.email,
        password: "Password123!",
        isActive: true,
        tokenVersion: 0,
      });
    });

    afterEach(() => {
      delete process.env.FEATURE_LEGACY_AUTH_FALLBACK;
      delete process.env.LEGACY_TRANSITION_DEADLINE;
    });

    it("D1-01: Legacy token on Padmavati within 14 days returns 200 + upgrade header", async () => {
      // Set valid 14-day future deadline
      process.env.LEGACY_TRANSITION_DEADLINE = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();

      const legacyToken = jwt.sign(
        { id: legacyCustomer._id, role: "customer", tokenVersion: 0 },
        process.env.JWT_SECRET
      );

      const res = await request(app)
        .get("/api/customer/auth/me")
        .set("X-Store-Slug", "padmavati")
        .set("Authorization", `Bearer ${legacyToken}`);

      expect(res.status).toBe(200);
      expect(res.headers["x-session-migration-required"]).toBe("true");
      expect(res.body.upgradedToken).toBeDefined();

      // Verify the upgraded token is a valid multi-tenant token
      const decodedUpgraded = jwt.verify(res.body.upgradedToken, process.env.JWT_SECRET);
      expect(decodedUpgraded.type).toBe("customer");
      expect(decodedUpgraded.storeId).toBe(padmavatiStore._id.toString());
    });

    it("D1-02: Legacy token on Store B is strictly rejected with 401 INVALID_TOKEN_TYPE", async () => {
      const legacyToken = jwt.sign(
        { id: legacyCustomer._id, role: "customer", tokenVersion: 0 },
        process.env.JWT_SECRET
      );

      const res = await request(app)
        .get("/api/customer/auth/me")
        .set("X-Store-Slug", "store-beta")
        .set("Authorization", `Bearer ${legacyToken}`);

      expect(res.status).toBe(401);
      expect(res.body.code).toBe("INVALID_TOKEN_TYPE");
    });

    it("D1-03: Legacy token with role owner/staff is strictly rejected", async () => {
      const legacyStaffToken = jwt.sign(
        { id: staffA._id, role: "staff", tokenVersion: 0 },
        process.env.JWT_SECRET
      );

      const res = await request(app)
        .get("/api/customer/auth/me")
        .set("X-Store-Slug", "padmavati")
        .set("Authorization", `Bearer ${legacyStaffToken}`);

      expect(res.status).toBe(401);
      expect(res.body.code).toBe("INVALID_TOKEN_TYPE");
    });

    it("D1-04: Legacy token after 14-day cutoff is strictly rejected with 401 LEGACY_SESSION_EXPIRED", async () => {
      // Set deadline to past date
      process.env.LEGACY_TRANSITION_DEADLINE = new Date(Date.now() - 1000).toISOString();

      const legacyToken = jwt.sign(
        { id: legacyCustomer._id, role: "customer", tokenVersion: 0 },
        process.env.JWT_SECRET
      );

      const res = await request(app)
        .get("/api/customer/auth/me")
        .set("X-Store-Slug", "padmavati")
        .set("Authorization", `Bearer ${legacyToken}`);

      expect(res.status).toBe(401);
      expect(res.body.code).toBe("LEGACY_SESSION_EXPIRED");
    });

    it("D1-05: Missing or empty LEGACY_TRANSITION_DEADLINE fails closed with 401 LEGACY_SESSION_EXPIRED", async () => {
      delete process.env.LEGACY_TRANSITION_DEADLINE;

      const legacyToken = jwt.sign(
        { id: legacyCustomer._id, role: "customer", tokenVersion: 0 },
        process.env.JWT_SECRET
      );

      const res = await request(app)
        .get("/api/customer/auth/me")
        .set("X-Store-Slug", "padmavati")
        .set("Authorization", `Bearer ${legacyToken}`);

      expect(res.status).toBe(401);
      expect(res.body.code).toBe("LEGACY_SESSION_EXPIRED");
    });

    it("D1-06: Malformed LEGACY_TRANSITION_DEADLINE fails closed with 401 LEGACY_SESSION_EXPIRED", async () => {
      process.env.LEGACY_TRANSITION_DEADLINE = "not-a-valid-utc-date";

      const legacyToken = jwt.sign(
        { id: legacyCustomer._id, role: "customer", tokenVersion: 0 },
        process.env.JWT_SECRET
      );

      const res = await request(app)
        .get("/api/customer/auth/me")
        .set("X-Store-Slug", "padmavati")
        .set("Authorization", `Bearer ${legacyToken}`);

      expect(res.status).toBe(401);
      expect(res.body.code).toBe("LEGACY_SESSION_EXPIRED");
    });
  });

  describe("Privilege Escalation & Store Owner Security (SEC-19 - SEC-26)", () => {
    it("SEC-19: Admin with staff:manage cannot self-promote to owner (403 SELF_ROLE_CHANGE_FORBIDDEN)", async () => {
      const res = await request(app)
        .put(`/api/store-admin/staff/${adminMembershipA._id}/role`)
        .set("X-Store-Slug", "store-alpha")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({ role: "owner" });

      expect(res.status).toBe(403);
      expect(res.body.code).toBe("SELF_ROLE_CHANGE_FORBIDDEN");

      // Verify membership was unchanged in DB
      const check = await StoreMembership.findById(adminMembershipA._id);
      expect(check.role).toBe("admin");
    });

    it("SEC-20: Admin with staff:manage cannot promote another staff member to owner (403 FORBIDDEN)", async () => {
      const staffMemA = await StoreMembership.findOne({ store: storeA._id, user: staffA._id });

      const res = await request(app)
        .put(`/api/store-admin/staff/${staffMemA._id}/role`)
        .set("X-Store-Slug", "store-alpha")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({ role: "owner" });

      expect(res.status).toBe(403);
      expect(res.body.code).toBe("FORBIDDEN");

      const check = await StoreMembership.findById(staffMemA._id);
      expect(check.role).toBe("staff");
    });

    it("SEC-21: Non-owner cannot modify an existing owner's role or membership (403 FORBIDDEN)", async () => {
      const res = await request(app)
        .put(`/api/store-admin/staff/${ownerMembershipA._id}/role`)
        .set("X-Store-Slug", "store-alpha")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({ role: "staff" });

      expect(res.status).toBe(403);
      expect(res.body.code).toBe("FORBIDDEN");

      const check = await StoreMembership.findById(ownerMembershipA._id);
      expect(check.role).toBe("owner");
    });

    it("SEC-22: Non-owner cannot suspend or delete an existing owner's membership (403 FORBIDDEN)", async () => {
      // Attempt status suspension
      const suspRes = await request(app)
        .put(`/api/store-admin/staff/${ownerMembershipA._id}/status`)
        .set("X-Store-Slug", "store-alpha")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({ status: "suspended" });

      expect(suspRes.status).toBe(403);
      expect(suspRes.body.code).toBe("FORBIDDEN");

      // Attempt deletion
      const delRes = await request(app)
        .delete(`/api/store-admin/staff/${ownerMembershipA._id}`)
        .set("X-Store-Slug", "store-alpha")
        .set("Authorization", `Bearer ${adminTokenA}`);

      expect(delRes.status).toBe(403);
      expect(delRes.body.code).toBe("FORBIDDEN");

      const check = await StoreMembership.findById(ownerMembershipA._id);
      expect(check).toBeDefined();
      expect(check.status).toBe("active");
    });

    it("SEC-23: Owner cannot demote the last active owner (400 LAST_OWNER_DEMOTION_BLOCKED)", async () => {
      // Owner A is the only active owner on Store A
      const res = await request(app)
        .put(`/api/store-admin/staff/${ownerMembershipA._id}/role`)
        .set("X-Store-Slug", "store-alpha")
        .set("Authorization", `Bearer ${ownerTokenA}`)
        .send({ role: "admin" });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe("LAST_OWNER_DEMOTION_BLOCKED");

      const check = await StoreMembership.findById(ownerMembershipA._id);
      expect(check.role).toBe("owner");
    });

    it("SEC-24: Owner cannot suspend themselves or the last active owner (400 SELF_SUSPENSION_BLOCKED)", async () => {
      const res = await request(app)
        .put(`/api/store-admin/staff/${ownerMembershipA._id}/status`)
        .set("X-Store-Slug", "store-alpha")
        .set("Authorization", `Bearer ${ownerTokenA}`)
        .send({ status: "suspended" });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe("SELF_SUSPENSION_BLOCKED");

      const check = await StoreMembership.findById(ownerMembershipA._id);
      expect(check.status).toBe("active");
    });

    it("SEC-25: Owner cannot delete themselves or the last active owner (400 SELF_REMOVAL_BLOCKED)", async () => {
      const res = await request(app)
        .delete(`/api/store-admin/staff/${ownerMembershipA._id}`)
        .set("X-Store-Slug", "store-alpha")
        .set("Authorization", `Bearer ${ownerTokenA}`);

      expect(res.status).toBe(400);
      expect(res.body.code).toBe("SELF_REMOVAL_BLOCKED");

      const check = await StoreMembership.findById(ownerMembershipA._id);
      expect(check).toBeDefined();
    });

    it("SEC-26: Legitimate authorized owner addition and subsequent role transfer succeeds when multiple active owners exist", async () => {
      // 1. Owner A promotes Admin A to owner
      const promoteRes = await request(app)
        .put(`/api/store-admin/staff/${adminMembershipA._id}/role`)
        .set("X-Store-Slug", "store-alpha")
        .set("Authorization", `Bearer ${ownerTokenA}`)
        .send({ role: "owner" });

      expect(promoteRes.status).toBe(200);
      expect(promoteRes.body.success).toBe(true);
      expect(promoteRes.body.membership.role).toBe("owner");

      // Verify there are now 2 active owners
      const count = await StoreMembership.countDocuments({
        store: storeA._id,
        role: "owner",
        status: "active",
      });
      expect(count).toBe(2);

      // 2. Now that Admin A is also an owner, Admin A can demote Owner A to admin (ownership transfer)
      const demoteRes = await request(app)
        .put(`/api/store-admin/staff/${ownerMembershipA._id}/role`)
        .set("X-Store-Slug", "store-alpha")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({ role: "admin" });

      expect(demoteRes.status).toBe(200);
      expect(demoteRes.body.success).toBe(true);
      expect(demoteRes.body.membership.role).toBe("admin");

      // 3. Verify exactly 1 active owner remains (Admin A)
      const remainingOwner = await StoreMembership.findOne({
        store: storeA._id,
        role: "owner",
        status: "active",
      });
      expect(remainingOwner.user.toString()).toBe(adminA._id.toString());
    });
  });
});
