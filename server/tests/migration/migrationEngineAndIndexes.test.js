const { spawnSync } = require("child_process");
const path = require("path");
const mongoose = require("mongoose");
const Store = require("../../models/Store");
const MigrationState = require("../../models/MigrationState");
const { QUARANTINE_CODE } = require("../../utils/obsoleteScriptGuard");
const { splitIntoAdaptiveBatches } = require("../../utils/migrationSafety");
const { bootstrapTenantOne } = require("../../scripts/bootstrapTenantOne");
const { runMigration, rollbackMigration } = require("../../scripts/migrateToMultiTenant");
const { verifyMigrationIntegrity } = require("../../scripts/verifyMigrationIntegrity");
const {
  inspectLegacyIndexes,
  ensureTenantIndexes,
  dropLegacyIndexes,
} = require("../../scripts/dropLegacyIndexes");

function localSafetyOpts(overrides = {}) {
  return {
    allowedDbNames: [mongoose.connection.name],
    allowedHosts: ["127.0.0.1", "localhost"],
    ...overrides,
  };
}

describe("Stage 2.7 Quarantine Enforcement & Utility Verification", () => {
  it("blocks all obsolete Tenant #1 migration scripts programmatically with OBSOLETE_SCRIPT_QUARANTINED", async () => {
    await expect(bootstrapTenantOne(localSafetyOpts({ dryRun: false }))).rejects.toMatchObject({
      code: QUARANTINE_CODE,
    });
    await expect(runMigration(localSafetyOpts({ dryRun: true }))).rejects.toMatchObject({
      code: QUARANTINE_CODE,
    });
    await expect(runMigration(localSafetyOpts({ dryRun: false }))).rejects.toMatchObject({
      code: QUARANTINE_CODE,
    });
    await expect(rollbackMigration(localSafetyOpts({ dryRun: false }))).rejects.toMatchObject({
      code: QUARANTINE_CODE,
    });
    await expect(ensureTenantIndexes(localSafetyOpts({ dryRun: false }))).rejects.toMatchObject({
      code: QUARANTINE_CODE,
    });
    await expect(
      dropLegacyIndexes(
        localSafetyOpts({
          dryRun: false,
          confirmDrop: true,
          authToken: "valid",
          expectedAuthToken: "valid",
        })
      )
    ).rejects.toMatchObject({ code: QUARANTINE_CODE });
    await expect(verifyMigrationIntegrity(localSafetyOpts())).rejects.toMatchObject({
      code: QUARANTINE_CODE,
    });

    expect(await Store.countDocuments()).toBe(0);
    expect(await MigrationState.countDocuments()).toBe(0);
  });

  it("blocks ordinary CLI execution of all 4 quarantined Stage 2.5 migration scripts", () => {
    const scripts = [
      "bootstrapTenantOne.js",
      "migrateToMultiTenant.js",
      "dropLegacyIndexes.js",
      "verifyMigrationIntegrity.js",
    ];

    for (const file of scripts) {
      const res = spawnSync(
        process.execPath,
        [path.resolve(__dirname, `../../scripts/${file}`)],
        { encoding: "utf8" }
      );
      expect(res.status).toBe(1);
      expect(`${res.stdout}${res.stderr}`).toContain("QUARANTINED / DISABLED");
    }
  });

  it("preserves adaptive batching helper utility cleanly", () => {
    const syntheticDocs = Array.from({ length: 5 }, (_, i) => ({
      _id: new mongoose.Types.ObjectId(),
      name: `Doc ${i}`,
      payload: "x".repeat(250),
    }));

    const byCount = splitIntoAdaptiveBatches(syntheticDocs, 2, 1024 * 1024);
    expect(byCount.map((b) => b.docs.length)).toEqual([2, 2, 1]);

    const byBytes = splitIntoAdaptiveBatches(syntheticDocs, 500, 500);
    expect(byBytes.length).toBeGreaterThanOrEqual(4);
    for (const b of byBytes) {
      expect(b.bytes).toBeLessThanOrEqual(500);
    }
  });

  it("blocks inspectLegacyIndexes as part of quarantined legacy index tooling", async () => {
    await expect(inspectLegacyIndexes(localSafetyOpts())).rejects.toMatchObject({
      code: QUARANTINE_CODE,
    });
  });
});
