const mongoose = require("mongoose");
const User = require("../../models/User");
const PlatformLock = require("../../models/PlatformLock");
const {
  runBootstrap,
  validatePasswordComplexity,
  validateMongoUriPreflight,
  assertSafeBootstrapTarget,
  parseCliArgs,
  LOCK_NAME,
} = require("../../scripts/provisionSuperAdmin");
const { runEmergencyRecovery } = require("../../scripts/emergencyAdminRecovery");

describe("Phase 2 Stage 2.1 — Super Admin CLI Provisioning & Emergency Recovery", () => {
  beforeEach(async () => {
    await User.deleteMany({});
    await PlatformLock.deleteMany({});
  });

  describe("Password Complexity Validator", () => {
    it("should accept valid high-entropy passwords (>12 chars, upper, lower, number, special)", () => {
      expect(validatePasswordComplexity("CorrectHorseBattery123!")).toBeNull();
      expect(validatePasswordComplexity("Adm!n$tr4t0r2026Secure")).toBeNull();
    });

    it("should reject passwords under 12 characters", () => {
      expect(validatePasswordComplexity("Short1!Aa")).toContain("at least 12 characters");
    });

    it("should reject passwords missing uppercase letters", () => {
      expect(validatePasswordComplexity("alllowercase123456789!")).toContain("uppercase letter");
    });

    it("should reject passwords missing lowercase letters", () => {
      expect(validatePasswordComplexity("ALLUPPERCASE123456789!")).toContain("lowercase letter");
    });

    it("should reject passwords missing digits", () => {
      expect(validatePasswordComplexity("NoDigitsInThisPassword!!")).toContain("at least one digit");
    });

    it("should reject passwords missing special characters", () => {
      expect(validatePasswordComplexity("NoSpecialCharacters123456")).toContain("special character");
    });
  });

  describe("runBootstrap() Initial Creation", () => {
    it("should create a new Super Admin account when none exists", async () => {
      const result = await runBootstrap({
        email: "superadmin@padmavati.com",
        name: "Head Superadmin",
        password: "SuperSecretPassword123!",
        confirmPassword: "SuperSecretPassword123!",
        interactive: false,
      });

      expect(result.success).toBe(true);
      expect(result.action).toBe("created");
      expect(result.email).toBe("superadmin@padmavati.com");

      const created = await User.findById(result.userId).select("+password");
      expect(created).toBeDefined();
      expect(created.isSuperAdmin).toBe(true);
      expect(created.isActive).toBe(true);
      expect(created.role).toBe("owner");

      const matches = await created.matchPassword("SuperSecretPassword123!");
      expect(matches).toBe(true);

      // Verify lock was released
      const lock = await PlatformLock.findOne({ name: LOCK_NAME });
      expect(lock).toBeNull();
    });

    it("should succeed for fresh creation with staging disablePromotion and exact confirmDb", async () => {
      const currentDb = mongoose.connection.db.databaseName;
      const result = await runBootstrap({
        email: "fresh.staging@veyora.test",
        name: "Staging Admin",
        password: "StagingPassword123!",
        confirmPassword: "StagingPassword123!",
        interactive: false,
        disablePromotion: true,
        confirmDb: currentDb,
        requireConfirmDb: true,
      });

      expect(result.success).toBe(true);
      expect(result.action).toBe("created");
      const created = await User.findById(result.userId);
      expect(created.isSuperAdmin).toBe(true);
      expect(created.isEmailVerified).toBe(true);
    });

    it("should reject re-bootstrap when an active Super Admin already exists", async () => {
      await User.create({
        name: "Existing Super Admin",
        email: "existing.super@padmavati.com",
        password: "ExistingPassword123!",
        isSuperAdmin: true,
        isActive: true,
        role: "owner",
      });

      await expect(
        runBootstrap({
          email: "another.admin@padmavati.com",
          name: "Second Superadmin",
          password: "SecondPassword123!",
          confirmPassword: "SecondPassword123!",
          interactive: false,
        })
      ).rejects.toThrow(/BOOTSTRAP REJECTED: An active Super Admin already exists/);
    });

    it("should reject passwords that do not match confirmation", async () => {
      await expect(
        runBootstrap({
          email: "mismatch@padmavati.com",
          name: "Admin",
          password: "FirstPassword123!",
          confirmPassword: "DifferentPassword123!",
          interactive: false,
        })
      ).rejects.toThrow(/Passwords do not match/);
    });
  });

  describe("runBootstrap() Account Promotion", () => {
    let existingPharmacist;

    beforeEach(async () => {
      existingPharmacist = await User.create({
        name: "Existing Pharmacist",
        email: "pharmacist@padmavati.com",
        password: "OldPassword123!",
        role: "staff",
        tokenVersion: 1,
      });
    });

    it("should promote existing user when confirmPromotion is true and increment tokenVersion", async () => {
      const result = await runBootstrap({
        email: "pharmacist@padmavati.com",
        password: "NewSuperAdminPass123!",
        confirmPassword: "NewSuperAdminPass123!",
        interactive: false,
        confirmPromotion: true,
      });

      expect(result.success).toBe(true);
      expect(result.action).toBe("promoted");

      const updated = await User.findById(existingPharmacist._id).select("+password");
      expect(updated.isSuperAdmin).toBe(true);
      expect(updated.tokenVersion).toBe(2); // Invalidate all prior sessions
      expect(updated.passwordChangedAt).toBeDefined();

      const matchesNew = await updated.matchPassword("NewSuperAdminPass123!");
      expect(matchesNew).toBe(true);
    });

    it("should reject promotion if confirmPromotion is false in non-interactive mode", async () => {
      await expect(
        runBootstrap({
          email: "pharmacist@padmavati.com",
          password: "NewSuperAdminPass123!",
          confirmPassword: "NewSuperAdminPass123!",
          interactive: false,
          confirmPromotion: false,
        })
      ).rejects.toThrow(/Explicit confirmPromotion flag required/);
    });

    it("should reject promotion of deactivated user without explicit confirmReactivation", async () => {
      await User.findByIdAndUpdate(existingPharmacist._id, { isActive: false });

      await expect(
        runBootstrap({
          email: "pharmacist@padmavati.com",
          password: "NewSuperAdminPass123!",
          confirmPassword: "NewSuperAdminPass123!",
          interactive: false,
          confirmPromotion: true,
          confirmReactivation: false,
        })
      ).rejects.toThrow(/Explicit confirmReactivation flag required/);

      // Verify user remains deactivated
      const check = await User.findById(existingPharmacist._id);
      expect(check.isActive).toBe(false);
      expect(check.isSuperAdmin).toBe(false);
    });

    it("should reactivate deactivated user when confirmReactivation is true", async () => {
      await User.findByIdAndUpdate(existingPharmacist._id, { isActive: false });

      const result = await runBootstrap({
        email: "pharmacist@padmavati.com",
        password: "NewSuperAdminPass123!",
        confirmPassword: "NewSuperAdminPass123!",
        interactive: false,
        confirmPromotion: true,
        confirmReactivation: true,
      });

      expect(result.success).toBe(true);
      const updated = await User.findById(existingPharmacist._id);
      expect(updated.isActive).toBe(true);
      expect(updated.isSuperAdmin).toBe(true);
    });
  });

  describe("PlatformLock Concurrency & Lease Expiration", () => {
    it("should prevent concurrent bootstrap executions via atomic distributed lock", async () => {
      // Simulate active lock held by another process
      await PlatformLock.create({
        name: LOCK_NAME,
        lockedBy: "other-worker-host-1234",
        lockedAt: new Date(),
        expiresAt: new Date(Date.now() + 60000), // active for 60s
      });

      await expect(
        runBootstrap({
          email: "concurrent@padmavati.com",
          name: "Concurrent Admin",
          password: "SecurePassword123!",
          confirmPassword: "SecurePassword123!",
          interactive: false,
        })
      ).rejects.toThrow(/BOOTSTRAP LOCKED/);
    });

    it("should abort bootstrap if lease expires before database write", async () => {
      // Use short lease duration of 1 millisecond so it immediately expires
      await expect(
        runBootstrap({
          email: "lease.expired@padmavati.com",
          name: "Expired Admin",
          password: "SecurePassword123!",
          confirmPassword: "SecurePassword123!",
          interactive: false,
          leaseDurationMs: -1000, // already expired upon acquisition
        })
      ).rejects.toThrow(/BOOTSTRAP ABORTED: Lock lease expired/);

      // Verify no user was created
      const user = await User.findOne({ email: "lease.expired@padmavati.com" });
      expect(user).toBeNull();
    });
  });

  describe("Emergency Admin Recovery (Console Tool)", () => {
    let superAdmin;

    beforeEach(async () => {
      superAdmin = await User.create({
        name: "Locked Super Admin",
        email: "locked.super@padmavati.com",
        password: "InitialPassword123!",
        isSuperAdmin: true,
        isActive: true,
        tokenVersion: 3,
        role: "owner",
      });
    });

    it("should reset Super Admin password and bump tokenVersion", async () => {
      const result = await runEmergencyRecovery({
        email: "locked.super@padmavati.com",
        password: "NewRecoveredPassword123!",
        confirmPassword: "NewRecoveredPassword123!",
        interactive: false,
      });

      expect(result.success).toBe(true);
      expect(result.email).toBe("locked.super@padmavati.com");

      const refreshed = await User.findById(superAdmin._id).select("+password");
      expect(refreshed.tokenVersion).toBe(4); // Incremented
      expect(refreshed.passwordChangedAt).toBeDefined();

      const matches = await refreshed.matchPassword("NewRecoveredPassword123!");
      expect(matches).toBe(true);
    });

    it("should reject emergency recovery for non-existent email", async () => {
      await expect(
        runEmergencyRecovery({
          email: "nonexistent@padmavati.com",
          password: "NewRecoveredPassword123!",
          confirmPassword: "NewRecoveredPassword123!",
          interactive: false,
        })
      ).rejects.toThrow(/RECOVERY FAILED: No active Super Admin account found/);
    });

    it("should reject emergency recovery for standard user who is not a Super Admin", async () => {
      await User.create({
        name: "Standard User",
        email: "standard@padmavati.com",
        password: "StandardPassword123!",
        isSuperAdmin: false,
        role: "staff",
      });

      await expect(
        runEmergencyRecovery({
          email: "standard@padmavati.com",
          password: "NewRecoveredPassword123!",
          confirmPassword: "NewRecoveredPassword123!",
          interactive: false,
        })
      ).rejects.toThrow(/RECOVERY FAILED: No active Super Admin account found/);
    });
  });

  describe("Stage 3.3 Fail-Closed URI, Target Identity & Promotion Guards", () => {
    it("should reject missing, malformed, and database-less MONGO_URI values in preflight", () => {
      expect(() => validateMongoUriPreflight(undefined)).toThrow(/MONGO_URI environment variable is required/);
      expect(() => validateMongoUriPreflight("   ")).toThrow(/MONGO_URI environment variable is required/);
      expect(() => validateMongoUriPreflight("https://example.com/db")).toThrow(/Invalid MONGO_URI/);
      expect(() => validateMongoUriPreflight("mongodb://127.0.0.1:27017/")).toThrow(/explicit database name/);
    });

    it("should block known legacy production Atlas host and pharmaDB in URI preflight", () => {
      expect(() =>
        validateMongoUriPreflight("mongodb+srv://u:p@cluster0.gz75iug.mongodb.net/veyoraStaging")
      ).toThrow(/protected legacy production MongoDB host/i);

      expect(() =>
        validateMongoUriPreflight("mongodb+srv://u:p@ss@cluster0.gz75iug.mongodb.net/veyoraStaging")
      ).toThrow(/protected legacy production MongoDB host/i);

      expect(() =>
        validateMongoUriPreflight("mongodb+srv://u:p@veyora-staging.abc.mongodb.net/pharmaDB?retryWrites=true")
      ).toThrow(/protected legacy production database/i);

      expect(() =>
        validateMongoUriPreflight("mongodb://127.0.0.1:27017/PHARMADB")
      ).toThrow(/protected legacy production database/i);

      const safe = validateMongoUriPreflight(
        "mongodb+srv://u:p@veyora-staging.abc.mongodb.net/veyoraStaging?retryWrites=true"
      );
      expect(safe).toEqual({
        scheme: "mongodb+srv",
        hosts: ["veyora-staging.abc.mongodb.net"],
        dbName: "veyoraStaging",
      });
    });

    it("should block production host/database, standalone clusters, and mismatched confirmDb on active connection check", async () => {
      const makeMockConn = ({ dbName, host, setName }) => ({
        readyState: 1,
        host,
        name: dbName,
        db: {
          databaseName: dbName,
          admin: () => ({
            command: async () => (setName ? { setName } : {}),
          }),
        },
        getClient: () => ({ options: { srvHost: host, hosts: [host] } }),
      });

      await expect(
        assertSafeBootstrapTarget({
          conn: makeMockConn({ dbName: "pharmaDB", host: "veyora-staging.abc.mongodb.net", setName: "atlas-rs" }),
          confirmDb: "pharmaDB",
          requireConfirmDb: true,
        })
      ).rejects.toThrow(/protected legacy production database/i);

      await expect(
        assertSafeBootstrapTarget({
          conn: makeMockConn({ dbName: "veyoraStaging", host: "cluster0.gz75iug.mongodb.net", setName: "atlas-rs" }),
          confirmDb: "veyoraStaging",
          requireConfirmDb: true,
        })
      ).rejects.toThrow(/protected legacy production MongoDB host/i);

      await expect(
        assertSafeBootstrapTarget({
          conn: makeMockConn({ dbName: "veyoraStaging", host: "veyora-staging.abc.mongodb.net", setName: null }),
          confirmDb: "veyoraStaging",
          requireConfirmDb: true,
        })
      ).rejects.toThrow(/standalone/i);

      await expect(
        assertSafeBootstrapTarget({
          conn: makeMockConn({ dbName: "veyoraStaging", host: "veyora-staging.abc.mongodb.net", setName: "atlas-rs" }),
          confirmDb: "wrongDbName",
          requireConfirmDb: true,
        })
      ).rejects.toThrow(/Exact database confirmation required/i);

      await expect(
        runBootstrap({
          email: "prod.block@veyora.test",
          name: "Blocked Admin",
          password: "SecurePassword123!",
          confirmPassword: "SecurePassword123!",
          interactive: false,
          connection: makeMockConn({ dbName: "pharmaDB", host: "veyora-staging.abc.mongodb.net", setName: "atlas-rs" }),
        })
      ).rejects.toThrow(/protected legacy production database/i);
    });

    it("should abort if email already exists by default or when disablePromotion is true", async () => {
      const existingOwner = await User.create({
        name: "Existing Owner",
        email: "existing.owner@veyora.test",
        password: "OldPassword123!",
        role: "owner",
        isActive: true,
        isSuperAdmin: false,
      });

      // Default call (no flags) aborts without promoting
      await expect(
        runBootstrap({
          email: "existing.owner@veyora.test",
          name: "Attempted Overwrite",
          password: "NewSuperAdminPass123!",
          confirmPassword: "NewSuperAdminPass123!",
          interactive: false,
        })
      ).rejects.toThrow(/already exists.*Fresh Super Admin creation only/i);

      // Even with confirmPromotion=true, disablePromotion=true (CLI mode) aborts
      await expect(
        runBootstrap({
          email: "existing.owner@veyora.test",
          name: "Attempted Overwrite",
          password: "NewSuperAdminPass123!",
          confirmPassword: "NewSuperAdminPass123!",
          interactive: false,
          confirmPromotion: true,
          disablePromotion: true,
        })
      ).rejects.toThrow(/already exists.*promotion is disabled/i);

      const untouched = await User.findById(existingOwner._id);
      expect(untouched.isSuperAdmin).toBe(false);
    });

    it("should reject customer-account promotion in all paths even with confirmPromotion=true", async () => {
      const customerUser = await User.create({
        name: "Buyer Customer",
        email: "buyer.customer@veyora.test",
        password: "CustomerPass123!",
        role: "customer",
        isActive: true,
        isSuperAdmin: false,
      });

      await expect(
        runBootstrap({
          email: "buyer.customer@veyora.test",
          password: "NewSuperAdminPass123!",
          confirmPassword: "NewSuperAdminPass123!",
          interactive: false,
        })
      ).rejects.toThrow(/Customer account.*cannot be promoted/i);

      await expect(
        runBootstrap({
          email: "buyer.customer@veyora.test",
          password: "NewSuperAdminPass123!",
          confirmPassword: "NewSuperAdminPass123!",
          interactive: false,
          confirmPromotion: true,
        })
      ).rejects.toThrow(/Customer account.*cannot be promoted/i);

      const untouched = await User.findById(customerUser._id);
      expect(untouched.isSuperAdmin).toBe(false);
    });

    it("should parse --email=, --name=, and --confirm-db= preserving '=' inside values and reject password flags", () => {
      const parsed = parseCliArgs([
        "--email=ops+tag=1@veyora.test",
        "--name=Premanand=Staging",
        "--confirm-db=veyoraStaging",
      ]);
      expect(parsed).toEqual({
        email: "ops+tag=1@veyora.test",
        name: "Premanand=Staging",
        confirmDb: "veyoraStaging",
      });

      expect(() => parseCliArgs(["--email=a@b.com", "--password=bad"])).toThrow(/SECURITY VIOLATION/);
      expect(() => parseCliArgs(["--email=a@b.com", "-p"])).toThrow(/SECURITY VIOLATION/);
    });
  });
});
