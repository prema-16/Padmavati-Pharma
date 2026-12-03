const { spawnSync } = require("child_process");
const path = require("path");
const mongoose = require("mongoose");
const User = require("../../models/User");
const Store = require("../../models/Store");
const StoreMembership = require("../../models/StoreMembership");
const scrubSecrets = require("../../utils/scrubSecrets");
const {
  validateTargetEnvironment,
  createMigrationLogger,
  MigrationSafetyError,
} = require("../../utils/migrationSafety");
const { QUARANTINE_CODE } = require("../../utils/obsoleteScriptGuard");
const { bootstrapTenantOne } = require("../../scripts/bootstrapTenantOne");

function localSafetyOpts(overrides = {}) {
  return {
    allowedDbNames: [mongoose.connection.name],
    allowedHosts: ["127.0.0.1", "localhost"],
    ...overrides,
  };
}

describe("Stage 2.5 Safety Guards & Stage 2.7 Quarantine Enforcement", () => {
  async function createOwnerUser(overrides = {}) {
    return User.create({
      name: "Pharmacy Owner",
      email: "owner@example.test",
      password: "OwnerPassword123!",
      role: "owner",
      companyName: "Example Pharmacy",
      phone: "9876543210",
      licenseNumber: "DL-MH-2024-001",
      address: {
        street: "101 Pharma Market",
        city: "Pune",
        state: "Maharashtra",
        zipCode: "411002",
        country: "India",
      },
      isActive: true,
      ...overrides,
    });
  }

  describe("1. Obsolete Tenant #1 bootstrap quarantine (DISABLED / DO NOT RUN)", () => {
    it("blocks programmatic bootstrapTenantOne calls unconditionally with OBSOLETE_SCRIPT_QUARANTINED", async () => {
      await createOwnerUser();

      await expect(bootstrapTenantOne(localSafetyOpts({ dryRun: true }))).rejects.toMatchObject({
        name: "MigrationSafetyError",
        code: QUARANTINE_CODE,
      });

      await expect(bootstrapTenantOne(localSafetyOpts({ dryRun: false }))).rejects.toMatchObject({
        name: "MigrationSafetyError",
        code: QUARANTINE_CODE,
      });

      expect(await Store.countDocuments()).toBe(0);
      expect(await StoreMembership.countDocuments()).toBe(0);
    });

    it("blocks CLI invocation of scripts/bootstrapTenantOne.js with non-zero exit and disabled notice", () => {
      const scriptPath = path.resolve(__dirname, "../../scripts/bootstrapTenantOne.js");
      const res = spawnSync(process.execPath, [scriptPath, "--dry-run"], {
        encoding: "utf8",
      });
      expect(res.status).toBe(1);
      expect(`${res.stdout}${res.stderr}`).toContain("QUARANTINED / DISABLED");
    });
  });

  describe("2. Fail-closed environment, DB allowlist & production approval guards", () => {
    it("refuses unset or empty NODE_ENV as ENV_AMBIGUOUS", async () => {
      await expect(
        validateTargetEnvironment(localSafetyOpts({ nodeEnv: "" }))
      ).rejects.toMatchObject({
        code: "ENV_AMBIGUOUS",
      });
    });

    it("refuses database name outside allowlist (default allowlist rejects test DB)", async () => {
      await expect(
        validateTargetEnvironment({
          nodeEnv: "test",
          allowedHosts: ["127.0.0.1", "localhost"],
        })
      ).rejects.toMatchObject({
        code: "DB_ALLOWLIST_REJECTED",
      });
    });

    it("refuses host outside allowlist", async () => {
      await expect(
        validateTargetEnvironment({
          nodeEnv: "test",
          allowedDbNames: [mongoose.connection.name],
          allowedHosts: ["cluster0.gz75iug.mongodb.net"],
        })
      ).rejects.toMatchObject({
        code: "HOST_ALLOWLIST_REJECTED",
      });
    });

    it("refuses non-local remote cluster execution under non-production env without explicit target sign-off", async () => {
      const fakeRemoteConnection = {
        readyState: 1,
        name: "pharmaDB",
        host: "cluster0.gz75iug.mongodb.net",
        db: {
          databaseName: "pharmaDB",
          admin: () => ({
            command: async () => ({ setName: "atlas-rs0" }),
          }),
        },
        getClient: () => ({
          s: { options: { srvHost: "cluster0.gz75iug.mongodb.net" } },
        }),
      };

      await expect(
        validateTargetEnvironment({
          dryRun: false,
          nodeEnv: "staging",
          allowedDbNames: ["pharmaDB"],
          allowedHosts: ["cluster0.gz75iug.mongodb.net"],
          connection: fakeRemoteConnection,
        })
      ).rejects.toMatchObject({
        code: "ENV_REMOTE_NONPROD_AMBIGUITY",
      });
    });

    it("enforces targetDbSignOff, backupVerified, and separate 16+ char production approval token for NODE_ENV=production writes", async () => {
      const dbName = mongoose.connection.name;
      const validToken = "prod-migration-approval-token-32bytes";

      await expect(
        validateTargetEnvironment(
          localSafetyOpts({
            dryRun: false,
            nodeEnv: "production",
            targetDbSignOff: "wrong_db",
            backupVerified: true,
            productionApprovalToken: validToken,
            expectedProductionApprovalToken: validToken,
          })
        )
      ).rejects.toMatchObject({ code: "PRODUCTION_SIGNOFF_REQUIRED" });

      await expect(
        validateTargetEnvironment(
          localSafetyOpts({
            dryRun: false,
            nodeEnv: "production",
            targetDbSignOff: dbName,
            backupVerified: false,
            productionApprovalToken: validToken,
            expectedProductionApprovalToken: validToken,
          })
        )
      ).rejects.toMatchObject({ code: "BACKUP_VERIFICATION_REQUIRED" });

      await expect(
        validateTargetEnvironment(
          localSafetyOpts({
            dryRun: false,
            nodeEnv: "production",
            targetDbSignOff: dbName,
            backupVerified: true,
            productionApprovalToken: "wrong-token",
            expectedProductionApprovalToken: validToken,
          })
        )
      ).rejects.toMatchObject({ code: "PRODUCTION_APPROVAL_REQUIRED" });

      const ok = await validateTargetEnvironment(
        localSafetyOpts({
          dryRun: false,
          nodeEnv: "production",
          targetDbSignOff: dbName,
          backupVerified: true,
          productionApprovalToken: validToken,
          expectedProductionApprovalToken: validToken,
        })
      );
      expect(ok.dbName).toBe(dbName);
      expect(ok.isReplicaSet).toBe(true);
    });
  });

  describe("3. Secret & MongoDB connection-string redaction", () => {
    it("redacts MongoDB URIs, credentials, and approval tokens across error messages and structured migration logs", () => {
      const rawUri = "mongodb+srv://adminUser:SuperSecretP@ssw0rd@cluster0.gz75iug.mongodb.net/pharmaDB?retryWrites=true";
      const sanitizedRaw = scrubSecrets.redactConnectionString(`Connecting to ${rawUri}`);
      expect(sanitizedRaw).not.toContain("adminUser");
      expect(sanitizedRaw).not.toContain("SuperSecret");
      expect(sanitizedRaw).toContain("mongodb+srv://[REDACTED]@cluster0.gz75iug.mongodb.net");

      const sanitizedAssign = scrubSecrets.redactConnectionString(
        `MONGO_URI=${rawUri} JWT_SECRET=myjwtsecret123`
      );
      expect(sanitizedAssign).not.toContain("SuperSecret");
      expect(sanitizedAssign).not.toContain("myjwtsecret123");
      expect(sanitizedAssign).toContain("MONGO_URI=[REDACTED]");

      const err = new MigrationSafetyError("TEST_ERR", `Bad uri ${rawUri}`, {
        mongoUri: rawUri,
        productionApprovalToken: "secret-prod-approval-xyz",
        nested: { authToken: "drop-token-123" },
      });
      expect(err.message).not.toContain("SuperSecret");
      expect(err.details.mongoUri).toBe("[REDACTED]");
      expect(err.details.productionApprovalToken).toBe("[REDACTED]");
      expect(err.details.nested.authToken).toBe("[REDACTED]");

      const migLogger = createMigrationLogger({ phase: "test_phase" });
      const entry = migLogger.info("Batch status", {
        batchId: "orders_batch_1",
        mongoUri: rawUri,
        password: "PlaintextPassword!",
        msg: `Leak check ${rawUri}`,
      });
      expect(entry.runId).toBe(migLogger.runId);
      expect(entry.phase).toBe("test_phase");
      expect(entry.mongoUri).toBe("[REDACTED]");
      expect(entry.password).toBe("[REDACTED]");
      expect(entry.msg).not.toContain("SuperSecret");
    });
  });
});
