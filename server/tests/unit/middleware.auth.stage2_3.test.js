const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const {
  protectCustomer,
  protectStaff,
  requirePermission,
  protectSuperAdmin,
} = require("../../middleware/auth");
const loginThrottle = require("../../middleware/loginThrottle");
const User = require("../../models/User");
const CustomerAccount = require("../../models/CustomerAccount");
const Store = require("../../models/Store");
const StoreMembership = require("../../models/StoreMembership");

describe("Phase 2 Stage 2.3 — Authentication & Authorization Middleware Unit Tests", () => {
  let storeA;
  let storeB;
  let padmavatiStore;
  let customerA;
  let staffUser;
  let ownerUser;
  let superAdminUser;

  const mockRes = () => {
    const res = {};
    res.statusCode = 200;
    res.headers = {};
    res.status = jest.fn().mockImplementation((code) => {
      res.statusCode = code;
      return res;
    });
    res.json = jest.fn().mockImplementation((data) => {
      res.data = data;
      return res;
    });
    res.setHeader = jest.fn().mockImplementation((k, v) => {
      res.headers[k] = v;
      return res;
    });
    return res;
  };

  beforeEach(async () => {
    loginThrottle.resetAll();

    ownerUser = await User.create({
      name: "Store Owner",
      email: "owner@storea.com",
      password: "Password123!",
      role: "owner",
    });

    storeA = await Store.create({
      name: "Store A Pharmacy",
      slug: "store-a",
      drugLicenseNumber: "DL-STORE-A",
      owner: ownerUser._id,
      contact: { email: "contact@storea.com", phone: "9999999991" },
      address: { street: "123 A St", city: "Mumbai", state: "MH", zipCode: "400001" },
      status: "active",
    });

    storeB = await Store.create({
      name: "Store B Pharmacy",
      slug: "store-b",
      drugLicenseNumber: "DL-STORE-B",
      owner: ownerUser._id,
      contact: { email: "contact@storeb.com", phone: "9999999992" },
      address: { street: "456 B St", city: "Pune", state: "MH", zipCode: "411001" },
      status: "active",
    });

    padmavatiStore = await Store.create({
      name: "Padmavati Wholesale",
      slug: "padmavati",
      drugLicenseNumber: "DL-PADMAVATI-1",
      owner: ownerUser._id,
      contact: { email: "info@padmavati.com", phone: "9999999993" },
      address: { street: "Padmavati Lane", city: "Mumbai", state: "MH", zipCode: "400002" },
      status: "active",
      isTenantOne: true,
    });

    customerA = await CustomerAccount.create({
      store: storeA._id,
      name: "Customer Alpha",
      email: "customer@alpha.com",
      password: "Password123!",
    });

    staffUser = await User.create({
      name: "Staff Pharmacist",
      email: "staff@storea.com",
      password: "Password123!",
      role: "staff",
    });

    superAdminUser = await User.create({
      name: "Platform Operator",
      email: "superadmin@platform.com",
      password: "Password123!",
      role: "owner",
      isSuperAdmin: true,
    });
  });

  describe("protectCustomer Middleware", () => {
    it("should return 400 MISSING_TENANT_CONTEXT if req.store is absent", async () => {
      const req = { headers: { authorization: "Bearer valid-token" } };
      const res = mockRes();
      const next = jest.fn();

      await protectCustomer(req, res, next);
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.data.code).toBe("MISSING_TENANT_CONTEXT");
      expect(next).not.toHaveBeenCalled();
    });

    it("should return 401 NO_TOKEN if authorization header is missing", async () => {
      const req = { store: storeA, storeId: storeA._id, headers: {} };
      const res = mockRes();
      const next = jest.fn();

      await protectCustomer(req, res, next);
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.data.code).toBe("NO_TOKEN");
      expect(next).not.toHaveBeenCalled();
    });

    it("should return 401 TOKEN_INVALID if JWT is malformed", async () => {
      const req = {
        store: storeA,
        storeId: storeA._id,
        headers: { authorization: "Bearer invalid.jwt.token" },
      };
      const res = mockRes();
      const next = jest.fn();

      await protectCustomer(req, res, next);
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.data.code).toBe("TOKEN_INVALID");
      expect(next).not.toHaveBeenCalled();
    });

    it("should return 401 INVALID_TOKEN_TYPE if token is not of type customer", async () => {
      const staffToken = jwt.sign(
        { id: staffUser._id, type: "staff", tokenVersion: 0 },
        process.env.JWT_SECRET
      );
      const req = {
        store: storeA,
        storeId: storeA._id,
        headers: { authorization: `Bearer ${staffToken}` },
      };
      const res = mockRes();
      const next = jest.fn();

      await protectCustomer(req, res, next);
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.data.code).toBe("INVALID_TOKEN_TYPE");
      expect(next).not.toHaveBeenCalled();
    });

    it("should return 401 TENANT_TOKEN_MISMATCH if customer token storeId does not match request storeId", async () => {
      // Token issued for Store A, presented to Store B
      const customerTokenA = customerA.getSignedCustomerJwtToken();
      const req = {
        store: storeB,
        storeId: storeB._id,
        headers: { authorization: `Bearer ${customerTokenA}` },
      };
      const res = mockRes();
      const next = jest.fn();

      await protectCustomer(req, res, next);
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.data.code).toBe("TENANT_TOKEN_MISMATCH");
      expect(next).not.toHaveBeenCalled();
    });

    it("should return 401 ACCOUNT_DEACTIVATED if customer account isActive is false", async () => {
      await CustomerAccount.findByIdAndUpdate(customerA._id, { isActive: false });
      const token = customerA.getSignedCustomerJwtToken();
      const req = {
        store: storeA,
        storeId: storeA._id,
        headers: { authorization: `Bearer ${token}` },
      };
      const res = mockRes();
      const next = jest.fn();

      await protectCustomer(req, res, next);
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.data.code).toBe("ACCOUNT_DEACTIVATED");
      expect(next).not.toHaveBeenCalled();
    });

    it("should return 401 SESSION_REVOKED if tokenVersion on token does not match document", async () => {
      const token = customerA.getSignedCustomerJwtToken();
      // Customer changes password / logs out, bumping tokenVersion in DB
      await CustomerAccount.findByIdAndUpdate(customerA._id, { $inc: { tokenVersion: 1 } });

      const req = {
        store: storeA,
        storeId: storeA._id,
        headers: { authorization: `Bearer ${token}` },
      };
      const res = mockRes();
      const next = jest.fn();

      await protectCustomer(req, res, next);
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.data.code).toBe("SESSION_REVOKED");
      expect(next).not.toHaveBeenCalled();
    });

    it("should authenticate valid customer token and bind req.customer", async () => {
      const token = customerA.getSignedCustomerJwtToken();
      const req = {
        store: storeA,
        storeId: storeA._id,
        headers: { authorization: `Bearer ${token}` },
      };
      const res = mockRes();
      const next = jest.fn();

      await protectCustomer(req, res, next);
      expect(next).toHaveBeenCalled();
      expect(req.customer).toBeDefined();
      expect(req.customer._id.toString()).toBe(customerA._id.toString());
    });

    describe("Padmavati Tenant #1 Legacy Token Transition (Decision 1)", () => {
      let legacyCustomerUser;
      let migratedCustomerAccount;

      beforeEach(async () => {
        process.env.FEATURE_LEGACY_AUTH_FALLBACK = "true";
        delete process.env.LEGACY_TRANSITION_DEADLINE;

        legacyCustomerUser = await User.create({
          name: "Legacy Padmavati Customer",
          email: "legacy@padmavati.com",
          password: "Password123!",
          role: "customer",
          isActive: true,
          tokenVersion: 0,
        });

        migratedCustomerAccount = await CustomerAccount.create({
          _id: legacyCustomerUser._id, // Exact ObjectId preserved
          store: padmavatiStore._id,
          name: legacyCustomerUser.name,
          email: legacyCustomerUser.email,
          password: "Password123!",
          isActive: true,
          tokenVersion: 0,
        });
      });

      afterEach(() => {
        delete process.env.FEATURE_LEGACY_AUTH_FALLBACK;
        delete process.env.LEGACY_TRANSITION_DEADLINE;
      });

      it("should accept legacy customer token on Padmavati Tenant #1 and set migration header when deadline is valid", async () => {
        // Configure valid future deadline
        process.env.LEGACY_TRANSITION_DEADLINE = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();

        // Legacy token lacks type: "customer" and storeId
        const legacyToken = jwt.sign(
          { id: legacyCustomerUser._id, role: "customer", tokenVersion: 0 },
          process.env.JWT_SECRET
        );

        const req = {
          store: padmavatiStore,
          storeId: padmavatiStore._id,
          headers: { authorization: `Bearer ${legacyToken}` },
        };
        const res = mockRes();
        const next = jest.fn();

        await protectCustomer(req, res, next);
        expect(next).toHaveBeenCalled();
        expect(res.setHeader).toHaveBeenCalledWith("X-Session-Migration-Required", "true");
        expect(req.customer).toBeDefined();
        expect(req.isLegacyToken).toBe(true);
      });

      it("should FAIL CLOSED with 401 LEGACY_SESSION_EXPIRED if LEGACY_TRANSITION_DEADLINE is missing", async () => {
        delete process.env.LEGACY_TRANSITION_DEADLINE;

        const legacyToken = jwt.sign(
          { id: legacyCustomerUser._id, role: "customer", tokenVersion: 0 },
          process.env.JWT_SECRET
        );

        const req = {
          store: padmavatiStore,
          storeId: padmavatiStore._id,
          headers: { authorization: `Bearer ${legacyToken}` },
        };
        const res = mockRes();
        const next = jest.fn();

        await protectCustomer(req, res, next);
        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.data.code).toBe("LEGACY_SESSION_EXPIRED");
        expect(next).not.toHaveBeenCalled();
      });

      it("should FAIL CLOSED with 401 LEGACY_SESSION_EXPIRED if LEGACY_TRANSITION_DEADLINE is empty", async () => {
        process.env.LEGACY_TRANSITION_DEADLINE = "   ";

        const legacyToken = jwt.sign(
          { id: legacyCustomerUser._id, role: "customer", tokenVersion: 0 },
          process.env.JWT_SECRET
        );

        const req = {
          store: padmavatiStore,
          storeId: padmavatiStore._id,
          headers: { authorization: `Bearer ${legacyToken}` },
        };
        const res = mockRes();
        const next = jest.fn();

        await protectCustomer(req, res, next);
        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.data.code).toBe("LEGACY_SESSION_EXPIRED");
        expect(next).not.toHaveBeenCalled();
      });

      it("should FAIL CLOSED with 401 LEGACY_SESSION_EXPIRED if LEGACY_TRANSITION_DEADLINE is malformed", async () => {
        process.env.LEGACY_TRANSITION_DEADLINE = "not-a-valid-utc-date";

        const legacyToken = jwt.sign(
          { id: legacyCustomerUser._id, role: "customer", tokenVersion: 0 },
          process.env.JWT_SECRET
        );

        const req = {
          store: padmavatiStore,
          storeId: padmavatiStore._id,
          headers: { authorization: `Bearer ${legacyToken}` },
        };
        const res = mockRes();
        const next = jest.fn();

        await protectCustomer(req, res, next);
        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.data.code).toBe("LEGACY_SESSION_EXPIRED");
        expect(next).not.toHaveBeenCalled();
      });

      it("should accept token at boundary time before deadline expires", async () => {
        // Set deadline to 1 hour in the future
        process.env.LEGACY_TRANSITION_DEADLINE = new Date(Date.now() + 3600000).toISOString();

        const legacyToken = jwt.sign(
          { id: legacyCustomerUser._id, role: "customer", tokenVersion: 0 },
          process.env.JWT_SECRET
        );

        const req = {
          store: padmavatiStore,
          storeId: padmavatiStore._id,
          headers: { authorization: `Bearer ${legacyToken}` },
        };
        const res = mockRes();
        const next = jest.fn();

        await protectCustomer(req, res, next);
        expect(next).toHaveBeenCalled();
        expect(res.setHeader).toHaveBeenCalledWith("X-Session-Migration-Required", "true");
      });

      it("should strictly REJECT legacy token on non-Padmavati store", async () => {
        const legacyToken = jwt.sign(
          { id: legacyCustomerUser._id, role: "customer", tokenVersion: 0 },
          process.env.JWT_SECRET
        );

        const req = {
          store: storeA, // Not Tenant One
          storeId: storeA._id,
          headers: { authorization: `Bearer ${legacyToken}` },
        };
        const res = mockRes();
        const next = jest.fn();

        await protectCustomer(req, res, next);
        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.data.code).toBe("INVALID_TOKEN_TYPE");
        expect(next).not.toHaveBeenCalled();
      });

      it("should strictly REJECT legacy token if role is owner or staff", async () => {
        const legacyStaffToken = jwt.sign(
          { id: staffUser._id, role: "staff", tokenVersion: 0 },
          process.env.JWT_SECRET
        );

        const req = {
          store: padmavatiStore,
          storeId: padmavatiStore._id,
          headers: { authorization: `Bearer ${legacyStaffToken}` },
        };
        const res = mockRes();
        const next = jest.fn();

        await protectCustomer(req, res, next);
        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.data.code).toBe("INVALID_TOKEN_TYPE");
        expect(next).not.toHaveBeenCalled();
      });

      it("should strictly REJECT legacy token after transition deadline has expired", async () => {
        // Set deadline to yesterday
        process.env.LEGACY_TRANSITION_DEADLINE = new Date(Date.now() - 86400000).toISOString();

        const legacyToken = jwt.sign(
          { id: legacyCustomerUser._id, role: "customer", tokenVersion: 0 },
          process.env.JWT_SECRET
        );

        const req = {
          store: padmavatiStore,
          storeId: padmavatiStore._id,
          headers: { authorization: `Bearer ${legacyToken}` },
        };
        const res = mockRes();
        const next = jest.fn();

        await protectCustomer(req, res, next);
        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.data.code).toBe("LEGACY_SESSION_EXPIRED");
        expect(next).not.toHaveBeenCalled();
      });
    });
  });

  describe("protectStaff Middleware (Decision 2)", () => {
    let activeMembership;

    beforeEach(async () => {
      activeMembership = await StoreMembership.create({
        store: storeA._id,
        user: staffUser._id,
        role: "staff",
        permissions: ["orders:read", "catalog:read"],
        status: "active",
      });
    });

    it("should return 401 INVALID_TOKEN_TYPE if token is customer type", async () => {
      const customerToken = customerA.getSignedCustomerJwtToken();
      const req = {
        store: storeA,
        storeId: storeA._id,
        headers: { authorization: `Bearer ${customerToken}` },
      };
      const res = mockRes();
      const next = jest.fn();

      await protectStaff(req, res, next);
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.data.code).toBe("INVALID_TOKEN_TYPE");
      expect(next).not.toHaveBeenCalled();
    });

    it("should return 403 NO_STORE_MEMBERSHIP if staff user has no membership at requested store", async () => {
      const staffToken = jwt.sign(
        { id: staffUser._id, type: "staff", tokenVersion: 0 },
        process.env.JWT_SECRET
      );
      // Requesting Store B where staffUser has no membership
      const req = {
        store: storeB,
        storeId: storeB._id,
        headers: { authorization: `Bearer ${staffToken}` },
      };
      const res = mockRes();
      const next = jest.fn();

      await protectStaff(req, res, next);
      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.data.code).toBe("NO_STORE_MEMBERSHIP");
      expect(next).not.toHaveBeenCalled();
    });

    it("should return 403 MEMBERSHIP_SUSPENDED if membership status is suspended", async () => {
      await StoreMembership.findByIdAndUpdate(activeMembership._id, { status: "suspended" });

      const staffToken = jwt.sign(
        { id: staffUser._id, type: "staff", tokenVersion: 0 },
        process.env.JWT_SECRET
      );
      const req = {
        store: storeA,
        storeId: storeA._id,
        headers: { authorization: `Bearer ${staffToken}` },
      };
      const res = mockRes();
      const next = jest.fn();

      await protectStaff(req, res, next);
      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.data.code).toBe("MEMBERSHIP_SUSPENDED");
      expect(next).not.toHaveBeenCalled();
    });

    it("should return 403 STORE_SUSPENDED if store status is suspended", async () => {
      const suspendedStore = { ...storeA.toObject(), status: "suspended" };
      const staffToken = jwt.sign(
        { id: staffUser._id, type: "staff", tokenVersion: 0 },
        process.env.JWT_SECRET
      );
      const req = {
        store: suspendedStore,
        storeId: suspendedStore._id,
        headers: { authorization: `Bearer ${staffToken}` },
      };
      const res = mockRes();
      const next = jest.fn();

      await protectStaff(req, res, next);
      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.data.code).toBe("STORE_SUSPENDED");
      expect(next).not.toHaveBeenCalled();
    });

    it("should authenticate valid staff token and bind req.user and req.membership", async () => {
      const staffToken = jwt.sign(
        { id: staffUser._id, type: "staff", tokenVersion: 0 },
        process.env.JWT_SECRET
      );
      const req = {
        store: storeA,
        storeId: storeA._id,
        headers: { authorization: `Bearer ${staffToken}` },
      };
      const res = mockRes();
      const next = jest.fn();

      await protectStaff(req, res, next);
      expect(next).toHaveBeenCalled();
      expect(req.user).toBeDefined();
      expect(req.membership).toBeDefined();
      expect(req.membership.store.toString()).toBe(storeA._id.toString());
    });
  });

  describe("requirePermission Middleware", () => {
    it("should allow pharmacy owner implicit access to all operations", () => {
      const req = { membership: { role: "owner", permissions: [] } };
      const res = mockRes();
      const next = jest.fn();

      requirePermission("orders:manage")(req, res, next);
      expect(next).toHaveBeenCalled();
    });

    it("should allow staff with explicitly assigned permission", () => {
      const req = {
        membership: { role: "staff", permissions: ["orders:manage"] },
      };
      const res = mockRes();
      const next = jest.fn();

      requirePermission("orders:manage")(req, res, next);
      expect(next).toHaveBeenCalled();
    });

    it("should allow admin role with default admin permissions", () => {
      const req = { membership: { role: "admin", permissions: [] } };
      const res = mockRes();
      const next = jest.fn();

      requirePermission("catalog:write")(req, res, next);
      expect(next).toHaveBeenCalled();
    });

    it("should return 403 INSUFFICIENT_PERMISSIONS when staff lacks permission", () => {
      const req = {
        membership: { role: "staff", permissions: ["orders:read"] },
      };
      const res = mockRes();
      const next = jest.fn();

      requirePermission("catalog:write")(req, res, next);
      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.data.code).toBe("INSUFFICIENT_PERMISSIONS");
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe("protectSuperAdmin Middleware", () => {
    it("should return 403 SUPERADMIN_REQUIRED if token is of type staff", async () => {
      const staffToken = jwt.sign(
        { id: staffUser._id, type: "staff", tokenVersion: 0 },
        process.env.JWT_SECRET
      );
      const req = { headers: { authorization: `Bearer ${staffToken}` } };
      const res = mockRes();
      const next = jest.fn();

      await protectSuperAdmin(req, res, next);
      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.data.code).toBe("SUPERADMIN_REQUIRED");
      expect(next).not.toHaveBeenCalled();
    });

    it("should return 403 FORBIDDEN if user is not a superadmin", async () => {
      // Craft token with superadmin claim but user record has isSuperAdmin: false
      const fakeToken = jwt.sign(
        { id: staffUser._id, type: "superadmin", isSuperAdmin: true, tokenVersion: 0 },
        process.env.JWT_SECRET
      );
      const req = { headers: { authorization: `Bearer ${fakeToken}` } };
      const res = mockRes();
      const next = jest.fn();

      await protectSuperAdmin(req, res, next);
      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.data.code).toBe("FORBIDDEN");
      expect(next).not.toHaveBeenCalled();
    });

    it("should authenticate genuine Super Admin token and bind req.user", async () => {
      const validToken = jwt.sign(
        { id: superAdminUser._id, type: "superadmin", isSuperAdmin: true, tokenVersion: 0 },
        process.env.JWT_SECRET
      );
      const req = { headers: { authorization: `Bearer ${validToken}` } };
      const res = mockRes();
      const next = jest.fn();

      await protectSuperAdmin(req, res, next);
      expect(next).toHaveBeenCalled();
      expect(req.user).toBeDefined();
      expect(req.user.isSuperAdmin).toBe(true);
    });
  });

  describe("loginThrottle Tenant Isolation", () => {
    it("should isolate failed login count between different stores for identical email", () => {
      const email = "shared.customer@gmail.com";
      const storeId1 = storeA._id;
      const storeId2 = storeB._id;

      // Fail 4 times on Store A
      loginThrottle.recordFailedAttempt(email, storeId1);
      loginThrottle.recordFailedAttempt(email, storeId1);
      loginThrottle.recordFailedAttempt(email, storeId1);
      loginThrottle.recordFailedAttempt(email, storeId1);

      expect(loginThrottle.getAttempts(email, storeId1)).toBe(4);
      // Store B count must be 0!
      expect(loginThrottle.getAttempts(email, storeId2)).toBe(0);
    });
  });
});
