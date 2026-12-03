/* DISABLED / DO NOT RUN — QUARANTINED UNDER STAGE 2.7 CLEAN PLATFORM POLICY */
const crypto = require("crypto");
const mongoose = require("mongoose");

const User = require("../models/User");
const Store = require("../models/Store");
const StoreMembership = require("../models/StoreMembership");
const CustomerAccount = require("../models/CustomerAccount");
const Category = require("../models/Category");
const Product = require("../models/Product");
const Order = require("../models/Order");
const Cart = require("../models/Cart");
const Wishlist = require("../models/Wishlist");
const Review = require("../models/Review");
const InventoryLog = require("../models/InventoryLog");
const IdempotencyKey = require("../models/IdempotencyKey");
const PlatformLock = require("../models/PlatformLock");
const MigrationState = require("../models/MigrationState");

const { MigrationLockManager } = require("../utils/migrationLock");
const {
  validateTargetEnvironment,
  computeDocumentChecksum,
  splitIntoAdaptiveBatches,
  createMigrationLogger,
  MigrationSafetyError,
  DEFAULT_BATCH_MAX_COUNT,
  DEFAULT_BATCH_MAX_BYTES,
} = require("../utils/migrationSafety");
const { assertScriptNotQuarantined, blockQuarantinedCli } = require("../utils/obsoleteScriptGuard");
const { archiveGhostCartItems, restorePreMigrationArchivedItems } = require("../utils/cartArchival");
const { bootstrapTenantOne, TENANT_ONE_SLUG } = require("./bootstrapTenantOne");

const MIGRATION_ID = "stage2_5_tenant_one_v1";
const MIGRATION_VERSION = "2.5.0";
const MIGRATION_LOCK_NAME = "stage2_5_tenant_migration";

const COLLECTION_SPECS = [
  {
    key: "categories",
    model: Category,
    hasUserModel: false,
    excludeBaselineFields: ["store", "updatedAt", "__v"],
  },
  {
    key: "products",
    model: Product,
    hasUserModel: false,
    excludeBaselineFields: ["store", "updatedAt", "__v"],
  },
  {
    key: "orders",
    model: Order,
    hasUserModel: true,
    excludeBaselineFields: ["store", "userModel", "updatedAt", "__v"],
  },
  {
    key: "carts",
    model: Cart,
    hasUserModel: true,
    hasCartArchival: true,
    excludeBaselineFields: ["store", "userModel", "items", "archivedItems", "updatedAt", "__v"],
  },
  {
    key: "wishlists",
    model: Wishlist,
    hasUserModel: true,
    excludeBaselineFields: ["store", "userModel", "updatedAt", "__v"],
  },
  {
    key: "reviews",
    model: Review,
    hasUserModel: true,
    excludeBaselineFields: ["store", "userModel", "updatedAt", "__v"],
  },
  {
    key: "inventorylogs",
    model: InventoryLog,
    hasUserModel: false,
    excludeBaselineFields: ["store", "updatedAt", "__v"],
  },
  {
    key: "idempotencykeys",
    model: IdempotencyKey,
    hasUserModel: false,
    excludeBaselineFields: ["store", "updatedAt", "__v"],
  },
];

function recordException(ledger, runId, collectionName, documentId, code, reason, severity = "HIGH", details = {}) {
  const entry = {
    runId,
    collectionName,
    documentId,
    code,
    severity,
    reason,
    details,
    resolved: false,
    recordedAt: new Date(),
  };
  ledger.push(entry);
  return entry;
}

async function resolveVerifiedTenantOne() {
  const stores = await Store.find({ isTenantOne: true });
  if (stores.length !== 1) {
    throw new MigrationSafetyError(
      stores.length === 0 ? "TENANT_ONE_NOT_FOUND" : "DUPLICATE_TENANT_ONE",
      stores.length === 0
        ? "Migration aborted: Tenant #1 Store record does not exist; run bootstrapTenantOne first"
        : `Migration aborted: found ${stores.length} stores with isTenantOne: true`
    );
  }
  const store = stores[0];
  if (store.slug !== TENANT_ONE_SLUG || store.status !== "active") {
    throw new MigrationSafetyError(
      "TENANT_ONE_INVALID_STATE",
      `Migration aborted: Tenant #1 store is in invalid state (slug=${store.slug}, status=${store.status})`
    );
  }
  const membership = await StoreMembership.findOne({
    store: store._id,
    user: store.owner,
    role: "owner",
    status: "active",
  });
  if (!membership) {
    throw new MigrationSafetyError(
      "OWNER_MEMBERSHIP_MISSING",
      "Migration aborted: Tenant #1 owner StoreMembership is missing or inactive"
    );
  }
  return store;
}

/**
 * Inspects legacy identities, relationships, collisions, and foreign-store conflicts
 * before and during migration without mutating records.
 */
async function analyzePreAttributionState(tenantOneId, runId) {
  const exceptions = [];
  const validUserIds = new Set((await User.find().select("_id")).map((u) => u._id.toString()));
  const validCustomerIds = new Set(
    (await CustomerAccount.find({ store: tenantOneId }).select("_id")).map((c) => c._id.toString())
  );

  // Check duplicate normalized customer emails in legacy User collection
  const legacyCustomers = await User.find({ role: "customer" }).select("_id email isActive");
  const emailGroups = new Map();
  for (const u of legacyCustomers) {
    const norm = CustomerAccount.normalizeEmail(u.email);
    if (!emailGroups.has(norm)) emailGroups.set(norm, []);
    emailGroups.get(norm).push(u);
  }
  for (const [normEmail, group] of emailGroups.entries()) {
    if (group.length > 1) {
      recordException(
        exceptions,
        runId,
        "users",
        group.map((g) => g._id.toString()),
        "AMBIGUOUS_LEGACY_USER_EMAIL",
        `Multiple legacy User records resolve to normalized email '${normEmail}'`,
        "CRITICAL",
        { candidateIds: group.map((g) => g._id.toString()) }
      );
    }
  }

  // Check Category active duplicates for Tenant #1 target
  const categories = await Category.find().lean();
  const categoryIds = new Set(categories.map((c) => c._id.toString()));
  const activeCatNames = new Map();
  for (const cat of categories) {
    if (cat.store && cat.store.toString() !== tenantOneId.toString()) {
      recordException(
        exceptions,
        runId,
        "categories",
        cat._id,
        "CROSS_TENANT_EXISTING_STORE_CONFLICT",
        "Category already belongs to another Store; refusing overwrite",
        "HIGH",
        { existingStoreId: cat.store.toString() }
      );
      continue;
    }
    if (cat.deletedAt == null) {
      const existing = activeCatNames.get(cat.name);
      if (existing) {
        recordException(
          exceptions,
          runId,
          "categories",
          cat._id,
          "DUPLICATE_ACTIVE_CATEGORY_NAME",
          `Duplicate active category name '${cat.name}' conflicts with ${existing}`,
          "CRITICAL"
        );
      } else {
        activeCatNames.set(cat.name, cat._id.toString());
      }
    }
  }

  // Products
  const products = await Product.find().lean();
  const productIds = new Set(products.map((p) => p._id.toString()));
  const quarantinedIds = new Set();

  for (const prod of products) {
    if (prod.store && prod.store.toString() !== tenantOneId.toString()) {
      recordException(
        exceptions,
        runId,
        "products",
        prod._id,
        "CROSS_TENANT_EXISTING_STORE_CONFLICT",
        "Product already belongs to another Store; refusing overwrite",
        "HIGH",
        { existingStoreId: prod.store.toString() }
      );
      quarantinedIds.add(`products:${prod._id.toString()}`);
      continue;
    }
    if (!prod.category || !categoryIds.has(prod.category.toString())) {
      recordException(
        exceptions,
        runId,
        "products",
        prod._id,
        "ORPHAN_PRODUCT_CATEGORY",
        `Product references non-existent category '${prod.category}'`,
        "HIGH"
      );
      quarantinedIds.add(`products:${prod._id.toString()}`);
    }
  }

  // Orders
  const orders = await Order.find().lean();
  const seenOrderNums = new Map();
  for (const order of orders) {
    if (order.store && order.store.toString() !== tenantOneId.toString()) {
      recordException(
        exceptions,
        runId,
        "orders",
        order._id,
        "CROSS_TENANT_EXISTING_STORE_CONFLICT",
        "Order already belongs to another Store; refusing overwrite",
        "HIGH",
        { existingStoreId: order.store.toString() }
      );
      quarantinedIds.add(`orders:${order._id.toString()}`);
      continue;
    }
    if (order.orderNumber) {
      if (seenOrderNums.has(order.orderNumber)) {
        recordException(
          exceptions,
          runId,
          "orders",
          order._id,
          "DUPLICATE_ORDER_NUMBER",
          `Duplicate orderNumber '${order.orderNumber}' within Tenant #1`,
          "CRITICAL"
        );
      } else {
        seenOrderNums.set(order.orderNumber, order._id.toString());
      }
    }
    const uId = order.user?.toString();
    const targetIsCustomerAccount = order.userModel === "CustomerAccount";
    const resolved = targetIsCustomerAccount ? validCustomerIds.has(uId) : validUserIds.has(uId);
    if (!uId || !resolved) {
      recordException(
        exceptions,
        runId,
        "orders",
        order._id,
        "ORPHAN_ORDER_USER",
        `Order user '${uId}' not found in ${targetIsCustomerAccount ? "CustomerAccount" : "User"}`,
        "HIGH"
      );
      quarantinedIds.add(`orders:${order._id.toString()}`);
    }
  }

  // Carts
  const carts = await Cart.find().lean();
  for (const cart of carts) {
    if (cart.store && cart.store.toString() !== tenantOneId.toString()) {
      recordException(
        exceptions,
        runId,
        "carts",
        cart._id,
        "CROSS_TENANT_EXISTING_STORE_CONFLICT",
        "Cart already belongs to another Store; refusing overwrite",
        "HIGH"
      );
      quarantinedIds.add(`carts:${cart._id.toString()}`);
      continue;
    }
    const uId = cart.user?.toString();
    const isCust = cart.userModel === "CustomerAccount";
    if (!uId || !(isCust ? validCustomerIds.has(uId) : validUserIds.has(uId))) {
      recordException(
        exceptions,
        runId,
        "carts",
        cart._id,
        "ORPHAN_CART_USER",
        `Cart user '${uId}' not found`,
        "HIGH"
      );
      quarantinedIds.add(`carts:${cart._id.toString()}`);
    }
  }

  // Wishlists
  const wishlists = await Wishlist.find().lean();
  for (const wl of wishlists) {
    if (wl.store && wl.store.toString() !== tenantOneId.toString()) {
      recordException(
        exceptions,
        runId,
        "wishlists",
        wl._id,
        "CROSS_TENANT_EXISTING_STORE_CONFLICT",
        "Wishlist already belongs to another Store; refusing overwrite",
        "HIGH"
      );
      quarantinedIds.add(`wishlists:${wl._id.toString()}`);
      continue;
    }
    for (const pid of wl.products || []) {
      if (!productIds.has(pid.toString())) {
        recordException(
          exceptions,
          runId,
          "wishlists",
          wl._id,
          "WISHLIST_MISSING_PRODUCT",
          `Wishlist references missing product '${pid}'`,
          "WARN"
        );
      }
    }
  }

  // Reviews
  const reviews = await Review.find().lean();
  for (const rev of reviews) {
    if (rev.store && rev.store.toString() !== tenantOneId.toString()) {
      recordException(
        exceptions,
        runId,
        "reviews",
        rev._id,
        "CROSS_TENANT_EXISTING_STORE_CONFLICT",
        "Review already belongs to another Store; refusing overwrite",
        "HIGH"
      );
      quarantinedIds.add(`reviews:${rev._id.toString()}`);
      continue;
    }
    const uId = rev.user?.toString();
    const isCust = rev.userModel === "CustomerAccount";
    if (!uId || !(isCust ? validCustomerIds.has(uId) : validUserIds.has(uId))) {
      recordException(
        exceptions,
        runId,
        "reviews",
        rev._id,
        "ORPHAN_REVIEW_USER",
        `Review user '${uId}' not found`,
        "HIGH"
      );
      quarantinedIds.add(`reviews:${rev._id.toString()}`);
    }
    if (!rev.product || !productIds.has(rev.product.toString())) {
      recordException(
        exceptions,
        runId,
        "reviews",
        rev._id,
        "ORPHAN_REVIEW_PRODUCT",
        `Review product '${rev.product}' not found`,
        "HIGH"
      );
      quarantinedIds.add(`reviews:${rev._id.toString()}`);
    }
  }

  // InventoryLogs & IdempotencyKeys foreign-store checks
  const invLogs = await InventoryLog.find().lean();
  for (const il of invLogs) {
    if (il.store && il.store.toString() !== tenantOneId.toString()) {
      recordException(
        exceptions,
        runId,
        "inventorylogs",
        il._id,
        "CROSS_TENANT_EXISTING_STORE_CONFLICT",
        "InventoryLog already belongs to another Store; refusing overwrite",
        "HIGH"
      );
      quarantinedIds.add(`inventorylogs:${il._id.toString()}`);
    }
  }
  const idemKeys = await IdempotencyKey.find().lean();
  for (const ik of idemKeys) {
    if (ik.store && ik.store.toString() !== tenantOneId.toString()) {
      recordException(
        exceptions,
        runId,
        "idempotencykeys",
        ik._id,
        "CROSS_TENANT_EXISTING_STORE_CONFLICT",
        "IdempotencyKey already belongs to another Store; refusing overwrite",
        "HIGH"
      );
      quarantinedIds.add(`idempotencykeys:${ik._id.toString()}`);
    }
  }

  return {
    exceptions,
    quarantinedIds,
    validProductIds: productIds,
  };
}

function needsMigrationFilter(hasUserModel, tenantOneId) {
  const storeUnassigned = [{ store: { $exists: false } }, { store: null }];
  if (!hasUserModel) {
    return { $or: storeUnassigned };
  }
  return {
    $or: [
      ...storeUnassigned,
      {
        $and: [
          { store: tenantOneId },
          { $or: [{ userModel: { $exists: false } }, { userModel: null }] },
        ],
      },
    ],
  };
}

async function persistExceptionsLedger(migrationId, runId, newExceptions) {
  if (!newExceptions || newExceptions.length === 0) return;
  await MigrationState.updateOne(
    { migrationId },
    {
      $push: { exceptions: { $each: newExceptions } },
      $set: { lastRunId: runId },
    }
  );
}

/**
 * Executes idempotent, fenced, resumable multi-tenant data migration for Tenant #1.
 * Defaults strictly to `dryRun: true` (zero DB mutations).
 */
async function runMigration(options = {}) {
  assertScriptNotQuarantined("migrateToMultiTenant.js");
  const {
    dryRun = true,
    migrationId = MIGRATION_ID,
    autoBootstrap = false,
    quarantineExceptions = false,
    batchMaxCount = DEFAULT_BATCH_MAX_COUNT,
    batchMaxBytes = DEFAULT_BATCH_MAX_BYTES,
    leaseMs = 60000,
    heartbeatIntervalMs = 15000,
    lockName = MIGRATION_LOCK_NAME,
    runId: providedRunId,
    onBatchCommitted = null,
    beforeBatchCommit = null,
    ...safetyOptions
  } = options;

  const log = createMigrationLogger({
    runId: providedRunId,
    phase: dryRun ? "migration_dry_run" : "migration_execute",
  });

  const envInfo = await validateTargetEnvironment({
    ...safetyOptions,
    dryRun,
    requireReplicaSet: !dryRun,
  });

  log.info("Environment checks passed for migration runner", {
    dbName: envInfo.dbName,
    hosts: envInfo.hosts,
    dryRun: Boolean(dryRun),
    migrationVersion: MIGRATION_VERSION,
  });

  if (autoBootstrap && !dryRun) {
    await bootstrapTenantOne({
      ...safetyOptions,
      dryRun: false,
      runId: `${log.runId}_bootstrap`,
    });
  }

  const tenantOneStore = await resolveVerifiedTenantOne();
  const tenantOneId = tenantOneStore._id;

  // Analyze relationships, identity ambiguity, duplicates, and foreign store conflicts
  const analysis = await analyzePreAttributionState(tenantOneId, log.runId);

  const criticalOrHighNonWarn = analysis.exceptions.filter((e) => e.severity === "CRITICAL" || e.severity === "HIGH");
  const hasCriticalFatal = analysis.exceptions.some((e) => e.severity === "CRITICAL");

  // Plan per collection
  const projectionSummary = {};
  for (const spec of COLLECTION_SPECS) {
    const allDocs = await spec.model.find().sort({ _id: 1 }).lean();
    const candidates = allDocs.filter((d) => {
      const storeUnset = d.store == null;
      const storeIsTenantOne = d.store != null && d.store.toString() === tenantOneId.toString();
      const missingUserModel = spec.hasUserModel && (d.userModel == null || d.userModel === "");
      const key = `${spec.key}:${d._id.toString()}`;
      if (analysis.quarantinedIds.has(key)) return false;
      return storeUnset || (storeIsTenantOne && missingUserModel);
    });
    const batches = splitIntoAdaptiveBatches(candidates, batchMaxCount, batchMaxBytes);

    let projectedGhostItemsArchived = 0;
    if (spec.hasCartArchival) {
      for (const c of candidates) {
        for (const item of c.items || []) {
          const pid = item.product?.toString();
          if (!pid || !analysis.validProductIds.has(pid)) {
            projectedGhostItemsArchived += 1;
          }
        }
      }
    }

    projectionSummary[spec.key] = {
      totalDocs: allDocs.length,
      pendingAttributionCount: candidates.length,
      plannedBatches: batches.length,
      ...(spec.hasCartArchival ? { projectedGhostItemsArchived } : {}),
    };
  }

  if (dryRun) {
    log.info("Dry-run completed with zero database mutations", {
      tenantOneId: tenantOneId.toString(),
      exceptionCount: analysis.exceptions.length,
    });

    const dryRunBlocked = hasCriticalFatal || (!quarantineExceptions && criticalOrHighNonWarn.length > 0);
    return {
      success: !dryRunBlocked,
      dryRun: true,
      runId: log.runId,
      migrationVersion: MIGRATION_VERSION,
      tenantOneId,
      collections: projectionSummary,
      exceptions: analysis.exceptions,
      logs: log.getEntries(),
    };
  }

  // Mutating run: Acquire distributed fencing lock & start heartbeat
  const lockManager = new MigrationLockManager({
    lockName,
    runId: log.runId,
    leaseMs,
    heartbeatIntervalMs,
    logger: log,
  });

  await lockManager.acquire();
  lockManager.startHeartbeat();

  const runtimeExceptions = [...analysis.exceptions];

  try {
    // 1. Initialize or resume MigrationState durably inside fenced transaction
    let stateDoc = await MigrationState.findOne({ migrationId });
    if (!stateDoc) {
      const baselines = [];
      const collectionTotalsMap = new Map();

      for (const spec of COLLECTION_SPECS) {
        const docs = await spec.model.find().sort({ _id: 1 }).lean();
        const collectionHashes = [];
        for (const d of docs) {
          const hash = computeDocumentChecksum(d, spec.excludeBaselineFields);
          collectionHashes.push({ id: d._id.toString(), hash });
          baselines.push({
            collectionName: spec.key,
            documentId: d._id,
            checksum: hash,
            updatedAtIso: d.updatedAt ? new Date(d.updatedAt).toISOString() : null,
            hadStoreBefore: d.store != null,
            hadUserModelBefore: Boolean(d.userModel),
          });
        }
        const aggHash = crypto
          .createHash("sha256")
          .update(JSON.stringify(collectionHashes))
          .digest("hex");

        collectionTotalsMap.set(spec.key, {
          baselineCount: docs.length,
          postCount: docs.length,
          collectionChecksum: aggHash,
        });
      }

      const initialCheckpoints = new Map();
      for (const spec of COLLECTION_SPECS) {
        initialCheckpoints.set(spec.key, {
          status: "pending",
          processedCount: 0,
          modifiedCount: 0,
          archivedCount: 0,
          batchesCompleted: 0,
          totalBatches: projectionSummary[spec.key].plannedBatches,
          expectedCount: projectionSummary[spec.key].totalDocs,
        });
      }

      await lockManager.withTransactionAndFencing(async (session) => {
        const [created] = await MigrationState.create(
          [
            {
              migrationId,
              migrationVersion: MIGRATION_VERSION,
              lastRunId: log.runId,
              status: "in_progress",
              tenantOneStoreId: tenantOneId,
              checkpoints: initialCheckpoints,
              collectionTotals: collectionTotalsMap,
              documentBaselines: baselines,
              exceptions: runtimeExceptions,
              startedAt: new Date(),
            },
          ],
          { session }
        );
        stateDoc = created;
      });
    } else {
      await lockManager.withTransactionAndFencing(async (session) => {
        await MigrationState.updateOne(
          { migrationId },
          {
            $set: {
              lastRunId: log.runId,
              status: "in_progress",
              tenantOneStoreId: tenantOneId,
            },
            ...(runtimeExceptions.length > 0 ? { $push: { exceptions: { $each: runtimeExceptions } } } : {}),
          },
          { session }
        );
      });
      stateDoc = await MigrationState.findOne({ migrationId });
    }

    // Abort on critical schema duplicates/ambiguous identity OR strict high exceptions
    if (hasCriticalFatal || (!quarantineExceptions && criticalOrHighNonWarn.length > 0)) {
      await MigrationState.updateOne({ migrationId }, { $set: { status: "failed" } });
      const firstErr = criticalOrHighNonWarn[0];
      throw new MigrationSafetyError(
        firstErr.code,
        `Migration halted due to ${criticalOrHighNonWarn.length} pre-attribution exception(s): ${firstErr.reason}`,
        { exceptionCount: criticalOrHighNonWarn.length }
      );
    }

    const migrationStats = {};

    // 2. Process each collection with adaptive batches + fenced transactions + crash-resumable checkpoints
    for (const spec of COLLECTION_SPECS) {
      const existingCheckpoint = stateDoc.checkpoints?.get(spec.key);
      const pendingFilter = needsMigrationFilter(spec.hasUserModel, tenantOneId);

      // Query only documents still needing store/userModel attribution (idempotent resume!)
      const remainingRaw = await spec.model.find(pendingFilter).sort({ _id: 1 });
      const eligibleDocs = remainingRaw.filter(
        (doc) => !analysis.quarantinedIds.has(`${spec.key}:${doc._id.toString()}`)
      );

      if (existingCheckpoint?.status === "completed" && eligibleDocs.length === 0) {
        migrationStats[spec.key] = {
          resumedSkipped: true,
          processedCount: existingCheckpoint.processedCount,
          modifiedCount: existingCheckpoint.modifiedCount,
          runModifiedCount: 0,
          batchesExecuted: 0,
        };
        continue;
      }

      const batches = splitIntoAdaptiveBatches(eligibleDocs, batchMaxCount, batchMaxBytes);
      let processedCount = existingCheckpoint?.processedCount || 0;
      let modifiedCount = existingCheckpoint?.modifiedCount || 0;
      let runModifiedCount = 0;
      let archivedCount = existingCheckpoint?.archivedCount || 0;
      let batchesCompleted = existingCheckpoint?.batchesCompleted || 0;

      if (batches.length === 0) {
        await lockManager.withTransactionAndFencing(async (session) => {
          await MigrationState.updateOne(
            { migrationId },
            {
              $set: {
                [`checkpoints.${spec.key}.status`]: "completed",
                [`checkpoints.${spec.key}.updatedAt`]: new Date(),
              },
            },
            { session }
          );
        });
        migrationStats[spec.key] = {
          resumedSkipped: false,
          processedCount,
          modifiedCount,
          runModifiedCount: 0,
          archivedCount,
          batchesExecuted: 0,
        };
        continue;
      }

      for (let bIdx = 0; bIdx < batches.length; bIdx++) {
        const batch = batches[bIdx];
        const batchId = `${spec.key}_batch_${batchesCompleted + 1}`;
        const now = new Date();
        let batchModified = 0;
        let batchArchived = 0;

        try {
          await lockManager.withTransactionAndFencing(async (session, fencingMeta) => {
            if (typeof beforeBatchCommit === "function") {
              await beforeBatchCommit({
                collectionKey: spec.key,
                batchIndex: bIdx,
                batchId,
                batchSize: batch.docs.length,
                session,
                lockManager,
                fencingMeta,
              });
            }

            if (spec.hasCartArchival) {
              for (const cartDoc of batch.docs) {
                const archivalResult = await archiveGhostCartItems(cartDoc, {
                  existingProductIds: analysis.validProductIds,
                  session,
                  archivedAt: now,
                });
                batchArchived += archivalResult.archivedCount;

                const updatePayload = {
                  $set: {
                    ...(cartDoc.store == null ? { store: tenantOneId } : {}),
                    ...(cartDoc.userModel == null ? { userModel: "User" } : {}),
                    ...(archivalResult.modified
                      ? {
                        items: cartDoc.items,
                        archivedItems: cartDoc.archivedItems,
                      }
                      : {}),
                  },
                };

                const filter = {
                  _id: cartDoc._id,
                  $or: [{ store: { $exists: false } }, { store: null }, { store: tenantOneId }],
                };
                const res = await Cart.updateOne(filter, updatePayload, { session });
                batchModified += res.modifiedCount;
              }
            } else {
              const ops = batch.docs.map((doc) => {
                const setFields = {};
                if (doc.store == null) setFields.store = tenantOneId;
                if (spec.hasUserModel && doc.userModel == null) setFields.userModel = "User";

                return {
                  updateOne: {
                    filter: {
                      _id: doc._id,
                      $or: [{ store: { $exists: false } }, { store: null }, { store: tenantOneId }],
                    },
                    update: { $set: setFields },
                  },
                };
              });

              if (ops.length > 0) {
                const bulkRes = await spec.model.bulkWrite(ops, { session, ordered: true });
                batchModified = bulkRes.modifiedCount || 0;
              }
            }

            const lastDocId = batch.docs[batch.docs.length - 1]._id;
            const isLastBatch = bIdx === batches.length - 1;
            const checkpointUpdate = {
              [`checkpoints.${spec.key}.status`]: isLastBatch ? "completed" : "in_progress",
              [`checkpoints.${spec.key}.lastProcessedId`]: lastDocId,
              [`checkpoints.${spec.key}.processedCount`]: processedCount + batch.docs.length,
              [`checkpoints.${spec.key}.modifiedCount`]: modifiedCount + batchModified,
              [`checkpoints.${spec.key}.archivedCount`]: archivedCount + batchArchived,
              [`checkpoints.${spec.key}.batchesCompleted`]: batchesCompleted + 1,
              [`checkpoints.${spec.key}.updatedAt`]: now,
            };

            await MigrationState.updateOne({ migrationId }, { $set: checkpointUpdate }, { session });
          });
        } catch (batchErr) {
          // Persist permanent/partial failure to durable exception ledger unless fencing lost
          if (batchErr.code !== "FENCING_VIOLATION" && batchErr.code !== "SIMULATED_CRASH") {
            const errEntry = recordException(
              runtimeExceptions,
              log.runId,
              spec.key,
              batch.docs.map((d) => d._id),
              batchErr.code || "BATCH_EXECUTION_ERROR",
              batchErr.message,
              "HIGH",
              { batchId }
            );
            await persistExceptionsLedger(migrationId, log.runId, [errEntry]);
            if (quarantineExceptions) {
              log.warn("Partial batch exception quarantined in durable ledger; continuing", {
                batchId,
                error: batchErr.message,
              });
              continue;
            }
          }
          await MigrationState.updateOne(
            { migrationId },
            { $set: { status: "failed", [`checkpoints.${spec.key}.status`]: "failed" } }
          ).catch(() => { });
          throw batchErr;
        }

        processedCount += batch.docs.length;
        modifiedCount += batchModified;
        runModifiedCount += batchModified;
        archivedCount += batchArchived;
        batchesCompleted += 1;

        log.info("Committed migration batch", {
          collection: spec.key,
          batchId,
          docs: batch.docs.length,
          bytes: batch.bytes,
          modified: batchModified,
          archived: batchArchived,
        });

        if (typeof onBatchCommitted === "function") {
          await onBatchCommitted({
            collectionKey: spec.key,
            batchIndex: bIdx,
            batchId,
            processedCount,
            modifiedCount,
            batchesCompleted,
          });
        }
      }

      migrationStats[spec.key] = {
        resumedSkipped: false,
        processedCount,
        modifiedCount,
        runModifiedCount,
        archivedCount,
        batchesExecuted: batches.length,
      };
    }

    // 3. Record post-migration exact timestamps and full post-migration checksums for "Proven Unchanged" rollback guard
    const postStateDoc = await MigrationState.findOne({ migrationId }).lean();
    const updatedBaselines = [...(postStateDoc?.documentBaselines || [])];
    const baselineIndex = new Map(
      updatedBaselines.map((b, idx) => [`${b.collectionName}:${b.documentId.toString()}`, idx])
    );

    const postTotalsSet = {};
    for (const spec of COLLECTION_SPECS) {
      const postDocs = await spec.model.find().sort({ _id: 1 }).lean();
      const postHashes = [];
      for (const d of postDocs) {
        const postHash = computeDocumentChecksum(d, ["__v"]);
        postHashes.push({ id: d._id.toString(), hash: postHash });

        const mapKey = `${spec.key}:${d._id.toString()}`;
        const existingIdx = baselineIndex.get(mapKey);
        const postUpdatedAt = d.updatedAt ? new Date(d.updatedAt).toISOString() : null;
        if (existingIdx !== undefined) {
          updatedBaselines[existingIdx] = {
            ...updatedBaselines[existingIdx],
            postChecksum: postHash,
            migratedUpdatedAtIso: postUpdatedAt,
          };
        }
      }
      const aggPostHash = crypto.createHash("sha256").update(JSON.stringify(postHashes)).digest("hex");
      postTotalsSet[`collectionTotals.${spec.key}.postCount`] = postDocs.length;
      postTotalsSet[`collectionTotals.${spec.key}.postCollectionChecksum`] = aggPostHash;
    }

    // Store postChecksum snapshots per document safely inside Mixed/Map metadata on checkpoints or baselines
    const finalStatus =
      runtimeExceptions.some((e) => e.severity === "HIGH" || e.severity === "CRITICAL")
        ? "completed_with_exceptions"
        : "completed";

    await lockManager.withTransactionAndFencing(async (session) => {
      await MigrationState.updateOne(
        { migrationId },
        {
          $set: {
            status: finalStatus,
            completedAt: new Date(),
            documentBaselines: updatedBaselines,
            ...postTotalsSet,
          },
        },
        { session }
      );
    });

    log.info("Multi-tenant migration run finished", {
      status: finalStatus,
      tenantOneId: tenantOneId.toString(),
      exceptionCount: runtimeExceptions.length,
    });

    return {
      success: finalStatus === "completed",
      dryRun: false,
      status: finalStatus,
      runId: log.runId,
      migrationId,
      migrationVersion: MIGRATION_VERSION,
      tenantOneId,
      collections: migrationStats,
      exceptions: runtimeExceptions,
      logs: log.getEntries(),
    };
  } finally {
    await lockManager.release();
  }
}

/**
 * Automated rollback obeying the strict Stage 2.5.7 "Proven Unchanged" invariant:
 * refuses rollback whenever legacy indexes were dropped, traffic resumed, or ANY
 * migrated collection/document was added, deleted, or modified post-migration.
 */
async function rollbackMigration(options = {}) {
  assertScriptNotQuarantined("migrateToMultiTenant.js");
  const {
    dryRun = true,
    migrationId = MIGRATION_ID,
    leaseMs = 60000,
    heartbeatIntervalMs = 15000,
    lockName = MIGRATION_LOCK_NAME,
    runId: providedRunId,
    ...safetyOptions
  } = options;

  const log = createMigrationLogger({ runId: providedRunId, phase: "migration_rollback" });

  await validateTargetEnvironment({
    ...safetyOptions,
    dryRun,
    requireReplicaSet: !dryRun,
  });

  const stateDoc = await MigrationState.findOne({ migrationId }).lean();
  if (!stateDoc) {
    throw new MigrationSafetyError(
      "MIGRATION_STATE_NOT_FOUND",
      "Rollback refused: no MigrationState record found; backup restoration required if database was modified"
    );
  }
  if (stateDoc.legacyIndexesDropped) {
    throw new MigrationSafetyError(
      "ROLLBACK_FORBIDDEN_LEGACY_INDEXES_DROPPED",
      "Rollback refused: legacy global indexes have already been dropped; restore from verified backup snapshot"
    );
  }
  const multiTenantReadyLock = await PlatformLock.findOne({ name: "multi_tenant_ready" });
  if (multiTenantReadyLock) {
    throw new MigrationSafetyError(
      "ROLLBACK_FORBIDDEN_MULTI_TENANT_READY",
      "Rollback refused: multi_tenant_ready marker present; restore from verified backup snapshot"
    );
  }
  if (stateDoc.trafficResumed) {
    throw new MigrationSafetyError(
      "ROLLBACK_FORBIDDEN_TRAFFIC_RESUMED",
      "Rollback refused: live traffic has resumed post-migration; restore from verified backup snapshot"
    );
  }

  const tenantOneId = stateDoc.tenantOneStoreId;
  const baselineByCollection = new Map();
  for (const b of stateDoc.documentBaselines || []) {
    if (!baselineByCollection.has(b.collectionName)) {
      baselineByCollection.set(b.collectionName, new Map());
    }
    baselineByCollection.get(b.collectionName).set(b.documentId.toString(), b);
  }

  // Prove 100% of records are unchanged since migration completion
  const collectionTotalsObj =
    stateDoc.collectionTotals instanceof Map
      ? Object.fromEntries(stateDoc.collectionTotals.entries())
      : stateDoc.collectionTotals || {};

  for (const spec of COLLECTION_SPECS) {
    const currentDocs = await spec.model.find().sort({ _id: 1 }).lean();
    const savedTotal = collectionTotalsObj[spec.key];
    const baseMap = baselineByCollection.get(spec.key) || new Map();

    if (savedTotal && currentDocs.length !== savedTotal.postCount) {
      throw new MigrationSafetyError(
        "ROLLBACK_FORBIDDEN_DATA_MODIFIED",
        `Rollback refused: '${spec.key}' document count changed (${savedTotal.postCount} -> ${currentDocs.length}); restore from backup`
      );
    }

    const currentHashes = [];
    for (const d of currentDocs) {
      const idStr = d._id.toString();
      const base = baseMap.get(idStr);
      if (!base) {
        throw new MigrationSafetyError(
          "ROLLBACK_FORBIDDEN_DATA_MODIFIED",
          `Rollback refused: new or unexpected document '${idStr}' in '${spec.key}'; restore from backup`
        );
      }

      // Check timestamp change since migration
      const currentUpdatedIso = d.updatedAt ? new Date(d.updatedAt).toISOString() : null;
      if (base.migratedUpdatedAtIso && currentUpdatedIso !== base.migratedUpdatedAtIso) {
        throw new MigrationSafetyError(
          "ROLLBACK_FORBIDDEN_DATA_MODIFIED",
          `Rollback refused: '${spec.key}' document '${idStr}' was modified after migration (updatedAt changed); restore from backup`
        );
      }

      // Check canonical immutable field hash
      const currentImmutableHash = computeDocumentChecksum(d, spec.excludeBaselineFields);
      if (currentImmutableHash !== base.checksum) {
        throw new MigrationSafetyError(
          "ROLLBACK_FORBIDDEN_DATA_MODIFIED",
          `Rollback refused: '${spec.key}' document '${idStr}' failed canonical checksum verification; restore from backup`
        );
      }

      currentHashes.push({ id: idStr, hash: computeDocumentChecksum(d, ["__v"]) });
    }

    if (savedTotal?.postCollectionChecksum) {
      const currentAggHash = crypto.createHash("sha256").update(JSON.stringify(currentHashes)).digest("hex");
      if (currentAggHash !== savedTotal.postCollectionChecksum) {
        throw new MigrationSafetyError(
          "ROLLBACK_FORBIDDEN_DATA_MODIFIED",
          `Rollback refused: '${spec.key}' full post-migration checksum diverged; restore from backup`
        );
      }
    }
  }

  if (dryRun) {
    return {
      success: true,
      dryRun: true,
      rollbackEligible: true,
      runId: log.runId,
      tenantOneId,
      logs: log.getEntries(),
    };
  }

  const lockManager = new MigrationLockManager({
    lockName,
    runId: log.runId,
    leaseMs,
    heartbeatIntervalMs,
    logger: log,
  });

  await lockManager.acquire();
  lockManager.startHeartbeat();

  try {
    await lockManager.withTransactionAndFencing(async (session) => {
      for (const spec of COLLECTION_SPECS) {
        const baseMap = baselineByCollection.get(spec.key) || new Map();
        const docs = await spec.model.find({ store: tenantOneId }).session(session);

        for (const doc of docs) {
          const base = baseMap.get(doc._id.toString());
          if (!base) continue;

          if (spec.hasCartArchival) {
            restorePreMigrationArchivedItems(doc);
            if (!base.hadStoreBefore) doc.store = undefined;
            if (!base.hadUserModelBefore) doc.userModel = undefined;
            await doc.save({ session });
            continue;
          }

          const unsetFields = {};
          if (!base.hadStoreBefore) unsetFields.store = "";
          if (spec.hasUserModel && !base.hadUserModelBefore) unsetFields.userModel = "";

          if (Object.keys(unsetFields).length > 0) {
            await spec.model.updateOne({ _id: doc._id }, { $unset: unsetFields }, { session });
          }
        }
      }

      await MigrationState.updateOne(
        { migrationId },
        {
          $set: {
            status: "rolled_back",
            rolledBackAt: new Date(),
            lastRunId: log.runId,
          },
        },
        { session }
      );
    });

    log.info("Rollback completed cleanly after proving all records unchanged", { migrationId });
    return {
      success: true,
      dryRun: false,
      status: "rolled_back",
      runId: log.runId,
      logs: log.getEntries(),
    };
  } finally {
    await lockManager.release();
  }
}

if (require.main === module) {
  blockQuarantinedCli("migrateToMultiTenant.js");
}

module.exports = {
  MIGRATION_ID,
  MIGRATION_VERSION,
  MIGRATION_LOCK_NAME,
  COLLECTION_SPECS,
  analyzePreAttributionState,
  resolveVerifiedTenantOne,
  runMigration,
  rollbackMigration,
};
