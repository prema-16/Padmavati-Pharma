const mongoose = require("mongoose");
const Store = require("../../models/Store");
const StoreMembership = require("../../models/StoreMembership");
const CustomerAccount = require("../../models/CustomerAccount");
const PlatformLock = require("../../models/PlatformLock");
const User = require("../../models/User");

describe("Phase 2 Stage 2.1 — Core Models & Index Verification", () => {
  let testUser;

  beforeEach(async () => {
    testUser = await User.create({
      name: "Test Pharmacist",
      email: "pharmacist@test.com",
      password: "Password123!",
      role: "owner",
    });
  });

  describe("Store Model", () => {
    it("should create a valid Store with normalized slug and default settings", async () => {
      const store = await Store.create({
        name: "Green Cross Pharmacy",
        slug: "green-cross",
        drugLicenseNumber: "DL-MH-12345",
        owner: testUser._id,
        contact: {
          email: "contact@greencross.com",
          phone: "9876543210",
        },
        address: {
          street: "12 Chemist Lane",
          city: "Pune",
          state: "Maharashtra",
          zipCode: "411001",
        },
      });

      expect(store._id).toBeDefined();
      expect(store.slug).toBe("green-cross");
      expect(store.status).toBe("active");
      expect(store.settings.currency).toBe("INR");
      expect(store.version).toBe(1);
    });

    it("should enforce unique constraint on slug", async () => {
      await Store.create({
        name: "First Store",
        slug: "unique-slug",
        drugLicenseNumber: "DL-001",
        owner: testUser._id,
        contact: { email: "first@store.com", phone: "1111111111" },
        address: { street: "S1", city: "C1", state: "ST", zipCode: "400001" },
      });

      await expect(
        Store.create({
          name: "Second Store",
          slug: "unique-slug", // duplicate slug!
          drugLicenseNumber: "DL-002",
          owner: testUser._id,
          contact: { email: "second@store.com", phone: "2222222222" },
          address: { street: "S2", city: "C2", state: "ST", zipCode: "400002" },
        })
      ).rejects.toThrow();
    });

    it("should reject invalid slug formatting (e.g. uppercase or consecutive hyphens)", async () => {
      const invalidStore = new Store({
        name: "Invalid Slug Store",
        slug: "invalid--slug", // consecutive hyphens
        drugLicenseNumber: "DL-003",
        owner: testUser._id,
        contact: { email: "invalid@slug.com", phone: "3333333333" },
        address: { street: "S3", city: "C3", state: "ST", zipCode: "400003" },
      });

      await expect(invalidStore.validate()).rejects.toThrow(/Slug may only contain/);
    });
  });

  describe("StoreMembership Model", () => {
    let testStore;

    beforeEach(async () => {
      testStore = await Store.create({
        name: "Membership Test Store",
        slug: "membership-store",
        drugLicenseNumber: "DL-MEM-001",
        owner: testUser._id,
        contact: { email: "mem@store.com", phone: "4444444444" },
        address: { street: "S4", city: "C4", state: "ST", zipCode: "400004" },
      });
    });

    it("should create a valid StoreMembership and enforce role enums", async () => {
      const membership = await StoreMembership.create({
        store: testStore._id,
        user: testUser._id,
        role: "owner",
        permissions: ["catalog:read", "catalog:write", "staff:manage"],
      });

      expect(membership._id).toBeDefined();
      expect(membership.role).toBe("owner");
      expect(membership.status).toBe("active");
    });

    it("should reject duplicate membership for same user in same store", async () => {
      await StoreMembership.create({
        store: testStore._id,
        user: testUser._id,
        role: "staff",
      });

      await expect(
        StoreMembership.create({
          store: testStore._id,
          user: testUser._id,
          role: "manager", // duplicate { store, user }
        })
      ).rejects.toThrow();
    });

    it("should allow same user to hold memberships in different stores", async () => {
      const secondStore = await Store.create({
        name: "Second Store",
        slug: "second-store-mem",
        drugLicenseNumber: "DL-MEM-002",
        owner: testUser._id,
        contact: { email: "mem2@store.com", phone: "5555555555" },
        address: { street: "S5", city: "C5", state: "ST", zipCode: "400005" },
      });

      const mem1 = await StoreMembership.create({
        store: testStore._id,
        user: testUser._id,
        role: "owner",
      });

      const mem2 = await StoreMembership.create({
        store: secondStore._id,
        user: testUser._id,
        role: "staff",
      });

      expect(mem1._id).toBeDefined();
      expect(mem2._id).toBeDefined();
      expect(mem1.store.toString()).not.toBe(mem2.store.toString());
    });
  });

  describe("CustomerAccount Model", () => {
    let storeA;
    let storeB;

    beforeEach(async () => {
      storeA = await Store.create({
        name: "Store Alpha",
        slug: "store-alpha",
        drugLicenseNumber: "DL-ALPHA-01",
        owner: testUser._id,
        contact: { email: "alpha@store.com", phone: "6666666666" },
        address: { street: "SA", city: "CA", state: "ST", zipCode: "400001" },
      });

      storeB = await Store.create({
        name: "Store Beta",
        slug: "store-beta",
        drugLicenseNumber: "DL-BETA-01",
        owner: testUser._id,
        contact: { email: "beta@store.com", phone: "7777777777" },
        address: { street: "SB", city: "CB", state: "ST", zipCode: "400002" },
      });
    });

    it("should create CustomerAccount with hashed password and normalized email", async () => {
      const customer = await CustomerAccount.create({
        store: storeA._id,
        name: "Rajesh Chemist",
        email: "  Rajesh.Chemist@Example.com  ",
        password: "CustomerPass123!",
        phone: "9876543210",
        companyName: "Rajesh Medical Store",
      });

      expect(customer._id).toBeDefined();
      expect(customer.email).toBe("rajesh.chemist@example.com"); // normalized
      expect(customer.password).not.toBe("CustomerPass123!"); // hashed

      const isMatch = await customer.matchPassword("CustomerPass123!");
      expect(isMatch).toBe(true);

      const wrongMatch = await customer.matchPassword("WrongPassword");
      expect(wrongMatch).toBe(false);
    });

    it("should allow SAME email in Store A and Store B (Customer Account Isolation)", async () => {
      const custA = await CustomerAccount.create({
        store: storeA._id,
        name: "Alice Chemist",
        email: "alice@pharma.com",
        password: "PasswordForStoreA1!",
      });

      const custB = await CustomerAccount.create({
        store: storeB._id,
        name: "Alice Chemist",
        email: "alice@pharma.com", // identical email!
        password: "DifferentPasswordForStoreB2!",
      });

      expect(custA._id).toBeDefined();
      expect(custB._id).toBeDefined();
      expect(custA.store.toString()).toBe(storeA._id.toString());
      expect(custB.store.toString()).toBe(storeB._id.toString());

      // Verify passwords are authenticated independently
      expect(await custA.matchPassword("PasswordForStoreA1!")).toBe(true);
      expect(await custA.matchPassword("DifferentPasswordForStoreB2!")).toBe(false);

      expect(await custB.matchPassword("DifferentPasswordForStoreB2!")).toBe(true);
      expect(await custB.matchPassword("PasswordForStoreA1!")).toBe(false);
    });

    it("should reject duplicate email within the SAME store", async () => {
      await CustomerAccount.create({
        store: storeA._id,
        name: "First Customer",
        email: "duplicate@storea.com",
        password: "Password123!",
      });

      await expect(
        CustomerAccount.create({
          store: storeA._id,
          name: "Second Customer",
          email: "duplicate@storea.com", // duplicate in storeA!
          password: "Password456!",
        })
      ).rejects.toThrow();
    });

    it("should normalize Unicode equivalent representations (NFKC) on save and query lookup", async () => {
      // Full-width ASCII Unicode email: Ｒａｊｅｓｈ＠ｇｍａｉｌ．ｃｏｍ
      const fullWidthEmail = "\uFF32\uFF41\uFF4A\uFF45\uFF53\uFF48\uFF20\uFF47\uFF4D\uFF41\uFF49\uFF4C\uFF0E\uFF43\uFF4F\uFF4D";
      const standardEmail = "rajesh@gmail.com";

      const customer = await CustomerAccount.create({
        store: storeA._id,
        name: "Unicode Customer",
        email: fullWidthEmail,
        password: "Password123!",
      });

      expect(customer.email).toBe(standardEmail);

      // Verify query lookup using full-width email finds the document
      const foundByUnicode = await CustomerAccount.findOne({
        store: storeA._id,
        email: fullWidthEmail,
      });
      expect(foundByUnicode).toBeDefined();
      expect(foundByUnicode._id.toString()).toBe(customer._id.toString());

      // Verify duplicate rejection with equivalent Unicode representation
      await expect(
        CustomerAccount.create({
          store: storeA._id,
          name: "Duplicate Unicode Customer",
          email: standardEmail,
          password: "Password456!",
        })
      ).rejects.toThrow();
    });

    it("should generate a customer JWT containing storeId and type: 'customer'", () => {
      const customer = new CustomerAccount({
        store: storeA._id,
        name: "JWT Customer",
        email: "jwt@customer.com",
        password: "Password123!",
      });

      const token = customer.getSignedCustomerJwtToken();
      expect(typeof token).toBe("string");

      const jwt = require("jsonwebtoken");
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      expect(decoded.storeId.toString()).toBe(storeA._id.toString());
      expect(decoded.type).toBe("customer");
    });
  });

  describe("PlatformLock Model", () => {
    it("should atomically acquire and release lock by owner identifier", async () => {
      const lockName = "test_lock_1";
      const owner1 = "host1-pid1-uuid1";

      // 1. Acquire lock
      const acq1 = await PlatformLock.acquireLock(lockName, owner1, 10000);
      expect(acq1.success).toBe(true);
      expect(acq1.lock.lockedBy).toBe(owner1);

      // 2. Second process attempts to acquire while active
      const owner2 = "host2-pid2-uuid2";
      const acq2 = await PlatformLock.acquireLock(lockName, owner2, 10000);
      expect(acq2.success).toBe(false);
      expect(acq2.reason).toMatch(/Lock held by/);

      // 3. Unauthorized owner attempts release (fails)
      const releasedByWrong = await PlatformLock.releaseLock(lockName, owner2);
      expect(releasedByWrong).toBe(false);

      // Verify lock still valid for owner1
      const isValid = await PlatformLock.isLockValid(lockName, owner1);
      expect(isValid).toBe(true);

      // 4. Authorized owner releases lock (succeeds)
      const releasedByRight = await PlatformLock.releaseLock(lockName, owner1);
      expect(releasedByRight).toBe(true);

      // 5. Owner2 can now acquire lock
      const acq3 = await PlatformLock.acquireLock(lockName, owner2, 10000);
      expect(acq3.success).toBe(true);
    });

    it("should auto-reclaim an expired lock lease (crash recovery)", async () => {
      const lockName = "crash_recovery_lock";
      const deadOwner = "crashed-process-uuid";

      // 1. Acquire lock with 50ms lease
      const acq1 = await PlatformLock.acquireLock(lockName, deadOwner, 50);
      expect(acq1.success).toBe(true);

      // Wait 60ms for lease to expire
      await new Promise((resolve) => setTimeout(resolve, 60));

      // 2. Lock should now be invalid for dead owner
      const isValid = await PlatformLock.isLockValid(lockName, deadOwner);
      expect(isValid).toBe(false);

      // 3. New process acquires expired lock automatically
      const newOwner = "surviving-process-uuid";
      const acq2 = await PlatformLock.acquireLock(lockName, newOwner, 10000);
      expect(acq2.success).toBe(true);
      expect(acq2.lock.lockedBy).toBe(newOwner);
    });

    it("should ensure ONLY ONE process acquires lock under simultaneous Promise.all race", async () => {
      const lockName = "simultaneous_race_lock";
      const attempts = [
        PlatformLock.acquireLock(lockName, "worker-alpha", 10000),
        PlatformLock.acquireLock(lockName, "worker-beta", 10000),
        PlatformLock.acquireLock(lockName, "worker-gamma", 10000),
      ];

      const results = await Promise.all(attempts);
      const successful = results.filter((r) => r.success);
      const failed = results.filter((r) => !r.success);

      expect(successful).toHaveLength(1);
      expect(failed).toHaveLength(2);
      expect(["worker-alpha", "worker-beta", "worker-gamma"]).toContain(successful[0].lock.lockedBy);
    });
  });
});
