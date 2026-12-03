/* DISABLED / DO NOT RUN — QUARANTINED UNDER STAGE 2.7 CLEAN PLATFORM POLICY */
const Category = require("../models/Category");
const Product = require("../models/Product");
const Order = require("../models/Order");
const Cart = require("../models/Cart");
const Wishlist = require("../models/Wishlist");
const Review = require("../models/Review");
const InventoryLog = require("../models/InventoryLog");
const IdempotencyKey = require("../models/IdempotencyKey");
const CustomerAccount = require("../models/CustomerAccount");
const PlatformLock = require("../models/PlatformLock");
const MigrationState = require("../models/MigrationState");

const { MigrationLockManager } = require("../utils/migrationLock");
const {
  validateTargetEnvironment,
  timingSafeTokenEqual,
  createMigrationLogger,
  MigrationSafetyError,
} = require("../utils/migrationSafety");
const { assertScriptNotQuarantined, blockQuarantinedCli } = require("../utils/obsoleteScriptGuard");
const { verifyMigrationIntegrity, STATUS_PASS } = require("./verifyMigrationIntegrity");
const { MIGRATION_ID } = require("./migrateToMultiTenant");

const INDEX_TRANSITION_LOCK_NAME = "stage2_5_index_transition";

function sameKeyPattern(actualKey, expectedKey) {
  const actualEntries = Object.entries(actualKey || {});
  const expectedEntries = Object.entries(expectedKey || {});
  if (actualEntries.length !== expectedEntries.length) return false;
  return actualEntries.every(([k, v], i) => expectedEntries[i][0] === k && expectedEntries[i][1] === v);
}

const LEGACY_GLOBAL_INDEX_SPECS = [
  {
    collectionKey: "categories",
    model: Category,
    legacyName: "name_1",
    legacyKey: { name: 1 },
    legacyUnique: true,
    requiredReplacementName: "store_1_name_1_partial",
    requiredReplacementKey: { store: 1, name: 1 },
  },
  {
    collectionKey: "orders",
    model: Order,
    legacyName: "orderNumber_1",
    legacyKey: { orderNumber: 1 },
    legacyUnique: true,
    requiredReplacementKey: { store: 1, orderNumber: 1 },
  },
  {
    collectionKey: "orders",
    model: Order,
    legacyName: "idempotencyKey_1",
    legacyKey: { idempotencyKey: 1 },
    legacyUnique: true,
    requiredReplacementName: "store_1_idempotencyKey_1_partial",
    requiredReplacementKey: { store: 1, idempotencyKey: 1 },
  },
  {
    collectionKey: "carts",
    model: Cart,
    legacyName: "user_1",
    legacyKey: { user: 1 },
    legacyUnique: true,
    requiredReplacementKey: { store: 1, user: 1 },
  },
  {
    collectionKey: "wishlists",
    model: Wishlist,
    legacyName: "user_1",
    legacyKey: { user: 1 },
    legacyUnique: true,
    requiredReplacementKey: { store: 1, user: 1 },
  },
  {
    collectionKey: "reviews",
    model: Review,
    legacyName: "user_1_product_1",
    legacyKey: { user: 1, product: 1 },
    legacyUnique: true,
    requiredReplacementKey: { store: 1, user: 1, product: 1 },
  },
  {
    collectionKey: "idempotencykeys",
    model: IdempotencyKey,
    legacyName: "key_1_userId_1_operation_1",
    legacyKey: { key: 1, userId: 1, operation: 1 },
    legacyUnique: true,
    requiredReplacementKey: { store: 1, key: 1, userId: 1, operation: 1 },
  },
];

const TENANT_INDEX_MODELS = [
  Category,
  Product,
  Order,
  Cart,
  Wishlist,
  Review,
  InventoryLog,
  IdempotencyKey,
  CustomerAccount,
];

async function safeGetCollectionIndexes(model) {
  try {
    return await model.collection.indexes();
  } catch (err) {
    if (err.codeName === "NamespaceNotFound" || err.code === 26 || /ns does not exist/i.test(err.message)) {
      return [];
    }
    throw err;
  }
}

/**
 * Inspects actual live database indexes across tenant-owned collections (never trusting
 * Mongoose schema declarations alone), verifies tenant-index collision readiness,
 * detects global unique indexes blocking multi-tenancy, and documents Product text index state.
 */
async function inspectLegacyIndexes(options = {}) {
  assertScriptNotQuarantined("dropLegacyIndexes.js:inspectLegacyIndexes");
  const { ...safetyOptions } = options;

  const envInfo = await validateTargetEnvironment({
    ...safetyOptions,
    dryRun: true,
    requireReplicaSet: false,
  });

  const existingByCollection = {};
  for (const model of TENANT_INDEX_MODELS) {
    const colName = model.collection.collectionName;
    existingByCollection[colName] = await safeGetCollectionIndexes(model);
  }

  const detectedLegacyIndexes = [];
  const missingTenantReplacements = [];

  for (const spec of LEGACY_GLOBAL_INDEX_SPECS) {
    const indexes = existingByCollection[spec.collectionKey] || [];

    const legacyMatch = indexes.find(
      (idx) =>
        idx.name === spec.legacyName &&
        sameKeyPattern(idx.key, spec.legacyKey) &&
        Boolean(idx.unique) === spec.legacyUnique
    );

    const replacementMatch = indexes.find((idx) => {
      if (spec.requiredReplacementName && idx.name !== spec.requiredReplacementName) {
        return false;
      }
      return sameKeyPattern(idx.key, spec.requiredReplacementKey) && idx.unique === true;
    });

    if (legacyMatch) {
      detectedLegacyIndexes.push({
        collection: spec.collectionKey,
        indexName: legacyMatch.name,
        key: legacyMatch.key,
        unique: Boolean(legacyMatch.unique),
        sparse: Boolean(legacyMatch.sparse),
        replacementPresent: Boolean(replacementMatch),
        replacementIndexName: replacementMatch?.name || null,
      });

      if (!replacementMatch) {
        missingTenantReplacements.push({
          collection: spec.collectionKey,
          legacyIndex: legacyMatch.name,
          expectedReplacementKey: spec.requiredReplacementKey,
          expectedReplacementName: spec.requiredReplacementName || null,
        });
      }
    }
  }

  // Inspect global Product text index limitation
  const productIndexes = existingByCollection.products || [];
  const globalProductTextIdx = productIndexes.find(
    (idx) => idx.key && idx.key._fts === "text" && idx.key.store !== 1
  );
  const scopedProductTextIdx = productIndexes.find(
    (idx) => idx.key && idx.key._fts === "text" && idx.key.store === 1
  );

  // Check tenant-scoped unique key collisions directly from collection data
  const integrityCheck = await verifyMigrationIntegrity({
    ...safetyOptions,
    requireBaselineState: false,
  });

  const uniquenessCheck = integrityCheck.checks.tenantScopedUniqueness;
  const attributionCheck = integrityCheck.checks.tenantAttribution;

  const readyToDrop =
    detectedLegacyIndexes.length > 0 &&
    missingTenantReplacements.length === 0 &&
    uniquenessCheck?.status === STATUS_PASS &&
    attributionCheck?.status === STATUS_PASS;

  return {
    success: true,
    dryRun: true,
    dbName: envInfo.dbName,
    existingIndexes: existingByCollection,
    detectedLegacyGlobalUniqueIndexes: detectedLegacyIndexes,
    missingTenantReplacements,
    collisionChecksPassed: uniquenessCheck?.status === STATUS_PASS,
    collisionCheckDetails: uniquenessCheck,
    tenantAttributionPassed: attributionCheck?.status === STATUS_PASS,
    productTextIndexLimitation: {
      hasGlobalTextIndexWithoutStorePrefix: Boolean(globalProductTextIdx),
      globalTextIndexName: globalProductTextIdx?.name || null,
      hasStoreScopedTextIndex: Boolean(scopedProductTextIdx),
      note: "Global Product text index retained until Stage 2.6 controller query scoping and Phase G text-index transition complete.",
    },
    readyToDrop,
  };
}

/**
 * Separately invoked index-creation helper (never runs inside bootstrap or backfill).
 * Validates zero collisions before creating schema-declared compound tenant indexes.
 */
async function ensureTenantIndexes(options = {}) {
  assertScriptNotQuarantined("dropLegacyIndexes.js:ensureTenantIndexes");
  const { dryRun = true, ...safetyOptions } = options;

  await validateTargetEnvironment({
    ...safetyOptions,
    dryRun,
    requireReplicaSet: false,
  });

  const inspection = await inspectLegacyIndexes(safetyOptions);
  if (!inspection.collisionChecksPassed) {
    throw new MigrationSafetyError(
      "INDEX_COLLISION_DETECTED",
      "Cannot build tenant-scoped unique indexes: duplicate tenant-scoped keys exist in collection data",
      inspection.collisionCheckDetails
    );
  }

  if (dryRun) {
    return {
      success: true,
      dryRun: true,
      inspection,
    };
  }

  const created = {};
  for (const model of TENANT_INDEX_MODELS) {
    const colName = model.collection.collectionName;
    if (model === Product) {
      // Do not automatically alter single-per-collection text index before Stage 2.6
      await model.collection.createIndex({ store: 1, category: 1, isActive: 1 });
      await model.collection.createIndex({ store: 1, isActive: 1, distributorPrice: 1 });
      await model.collection.createIndex({ store: 1, createdAt: -1 });
      created[colName] = ["store_1_category_1_isActive_1", "store_1_isActive_1_distributorPrice_1", "store_1_createdAt_-1"];
    } else {
      created[colName] = await model.createIndexes();
    }
  }

  return {
    success: true,
    dryRun: false,
    created,
  };
}

/**
 * Gated utility to drop legacy global unique indexes ONLY after:
 * 1) Explicit separate approval (`confirmDrop: true`, `dryRun: false`, valid `authToken`)
 * 2) Complete data attribution and collision-free verification
 * 3) Replacement compound tenant indexes verified ALREADY BUILT in MongoDB
 */
async function dropLegacyIndexes(options = {}) {
  assertScriptNotQuarantined("dropLegacyIndexes.js:dropLegacyIndexes");
  const {
    dryRun = true,
    confirmDrop = false,
    authToken = null,
    expectedAuthToken = process.env.LEGACY_INDEX_DROP_TOKEN,
    migrationId = MIGRATION_ID,
    leaseMs = 60000,
    heartbeatIntervalMs = 15000,
    runId: providedRunId,
    ...safetyOptions
  } = options;

  const log = createMigrationLogger({ runId: providedRunId, phase: "legacy_index_drop" });

  await validateTargetEnvironment({
    ...safetyOptions,
    dryRun,
    requireReplicaSet: !dryRun,
  });

  const inspection = await inspectLegacyIndexes(safetyOptions);

  if (dryRun) {
    return {
      success: true,
      dryRun: true,
      runId: log.runId,
      inspection,
      wouldDrop: inspection.detectedLegacyGlobalUniqueIndexes.map((d) => ({
        collection: d.collection,
        indexName: d.indexName,
        key: d.key,
      })),
      logs: log.getEntries(),
    };
  }

  if (confirmDrop !== true) {
    throw new MigrationSafetyError(
      "LEGACY_INDEX_DROP_CONFIRMATION_REQUIRED",
      "Physical legacy index drop refused: explicit separate confirmDrop: true approval is required"
    );
  }

  if (!timingSafeTokenEqual(authToken, expectedAuthToken)) {
    throw new MigrationSafetyError(
      "LEGACY_INDEX_DROP_AUTH_REQUIRED",
      "Physical legacy index drop refused: missing or invalid separate LEGACY_INDEX_DROP_TOKEN"
    );
  }

  if (!inspection.tenantAttributionPassed) {
    throw new MigrationSafetyError(
      "LEGACY_INDEX_DROP_UNATTRIBUTED_DATA",
      "Legacy index drop refused: unattributed or conflicting tenant records still exist"
    );
  }

  if (!inspection.collisionChecksPassed) {
    throw new MigrationSafetyError(
      "LEGACY_INDEX_DROP_COLLISIONS",
      "Legacy index drop refused: duplicate tenant-scoped keys detected"
    );
  }

  if (inspection.missingTenantReplacements.length > 0) {
    throw new MigrationSafetyError(
      "REPLACEMENT_INDEX_MISSING",
      "Legacy index drop refused: one or more replacement compound tenant indexes are not yet built in MongoDB",
      { missingTenantReplacements: inspection.missingTenantReplacements }
    );
  }

  const lockManager = new MigrationLockManager({
    lockName: INDEX_TRANSITION_LOCK_NAME,
    runId: log.runId,
    leaseMs,
    heartbeatIntervalMs,
    logger: log,
  });

  await lockManager.acquire();
  lockManager.startHeartbeat();

  const dropped = [];
  try {
    for (const target of inspection.detectedLegacyGlobalUniqueIndexes) {
      const spec = LEGACY_GLOBAL_INDEX_SPECS.find(
        (s) => s.collectionKey === target.collection && s.legacyName === target.indexName
      );
      if (!spec) continue;

      const currentIndexes = await safeGetCollectionIndexes(spec.model);
      const exactMatch = currentIndexes.find(
        (idx) =>
          idx.name === spec.legacyName &&
          sameKeyPattern(idx.key, spec.legacyKey) &&
          idx.unique === true
      );
      if (!exactMatch) continue;

      await spec.model.collection.dropIndex(exactMatch.name);
      dropped.push({
        collection: spec.collectionKey,
        indexName: exactMatch.name,
        key: exactMatch.key,
      });

      log.info("Dropped verified legacy global unique index", {
        collection: spec.collectionKey,
        indexName: exactMatch.name,
      });
    }

    await MigrationState.updateOne(
      { migrationId },
      { $set: { legacyIndexesDropped: true, lastRunId: log.runId } }
    );

    const postInspection = await inspectLegacyIndexes(safetyOptions);
    if (postInspection.detectedLegacyGlobalUniqueIndexes.length === 0) {
      await PlatformLock.findOneAndUpdate(
        { name: "multi_tenant_ready" },
        {
          $set: {
            lockedBy: log.runId,
            lockedAt: new Date(),
            expiresAt: new Date("2099-12-31T23:59:59.000Z"),
          },
        },
        { upsert: true, returnDocument: "after" }
      );
    }

    return {
      success: true,
      dryRun: false,
      runId: log.runId,
      dropped,
      remainingLegacyGlobalUniqueIndexes: postInspection.detectedLegacyGlobalUniqueIndexes,
      productTextIndexLimitation: postInspection.productTextIndexLimitation,
      logs: log.getEntries(),
    };
  } finally {
    await lockManager.release();
  }
}

if (require.main === module) {
  blockQuarantinedCli("dropLegacyIndexes.js");
}

module.exports = {
  INDEX_TRANSITION_LOCK_NAME,
  LEGACY_GLOBAL_INDEX_SPECS,
  inspectLegacyIndexes,
  ensureTenantIndexes,
  dropLegacyIndexes,
};
