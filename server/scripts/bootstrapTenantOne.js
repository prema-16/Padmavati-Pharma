/* DISABLED / DO NOT RUN — QUARANTINED UNDER STAGE 2.7 CLEAN PLATFORM POLICY */
const User = require("../models/User");
const Store = require("../models/Store");
const StoreMembership = require("../models/StoreMembership");
const { MigrationLockManager } = require("../utils/migrationLock");
const {
  validateTargetEnvironment,
  createMigrationLogger,
  MigrationSafetyError,
} = require("../utils/migrationSafety");
const { assertScriptNotQuarantined, blockQuarantinedCli } = require("../utils/obsoleteScriptGuard");

const TENANT_ONE_SLUG = "padmavati";
const TENANT_ONE_NAME = "Padmavati Pharma";
const BOOTSTRAP_LOCK_NAME = "stage2_5_tenant_bootstrap";

const CANONICAL_OWNER_PERMISSIONS = StoreMembership.ALLOWED_PERMISSIONS || [
  "catalog:read",
  "catalog:write",
  "orders:read",
  "orders:manage",
  "inventory:read",
  "inventory:adjust",
  "staff:manage",
  "settings:manage",
  "reports:view",
];

function buildTenantOneStorePayload(ownerUser, storeOverrides = {}) {
  const ownerAddr = ownerUser.address || {};
  return {
    name: storeOverrides.name || TENANT_ONE_NAME,
    slug: TENANT_ONE_SLUG,
    legalBusinessName: storeOverrides.legalBusinessName || ownerUser.companyName || TENANT_ONE_NAME,
    drugLicenseNumber: storeOverrides.drugLicenseNumber || ownerUser.licenseNumber || "DL-PADMAVATI-001",
    gstin: storeOverrides.gstin,
    owner: ownerUser._id,
    contact: {
      email: storeOverrides.contactEmail || ownerUser.email,
      phone: storeOverrides.contactPhone || ownerUser.phone || "9999999999",
    },
    address: {
      street: storeOverrides.street || ownerAddr.street || "Legacy Head Office",
      city: storeOverrides.city || ownerAddr.city || "Pune",
      state: storeOverrides.state || ownerAddr.state || "Maharashtra",
      zipCode: storeOverrides.zipCode || ownerAddr.zipCode || "411001",
      country: storeOverrides.country || ownerAddr.country || "India",
    },
    status: "active",
    isTenantOne: true,
    version: 1,
    orderSequence: 0,
  };
}

/**
 * Validates that exactly one active owner User exists in `users` without creating one.
 */
async function resolveSingleOwnerUser(session = null) {
  const query = User.find({ role: "owner" });
  if (session) query.session(session);
  const allOwners = await query;
  if (allOwners.length === 0) {
    throw new MigrationSafetyError(
      "OWNER_NOT_FOUND",
      "Bootstrap aborted: zero owner users found; automatic owner creation is prohibited"
    );
  }
  if (allOwners.length > 1) {
    throw new MigrationSafetyError(
      "AMBIGUOUS_OWNER",
      `Bootstrap aborted: expected exactly 1 owner user, found ${allOwners.length}`,
      { ownerIds: allOwners.map((u) => u._id.toString()) }
    );
  }
  const ownerUser = allOwners[0];
  if (!ownerUser.isActive) {
    throw new MigrationSafetyError(
      "OWNER_INACTIVE",
      "Bootstrap aborted: single owner account is deactivated",
      { ownerId: ownerUser._id.toString() }
    );
  }
  return ownerUser;
}

/**
 * Checks Store and StoreMembership state for Tenant #1 consistency and idempotency.
 */
async function inspectTenantOneState(ownerUser, session = null) {
  const storeQuery = Store.find({
    $or: [{ isTenantOne: true }, { slug: TENANT_ONE_SLUG }],
  });
  if (session) storeQuery.session(session);
  const matchingTenantStores = await storeQuery;

  if (matchingTenantStores.length > 1) {
    throw new MigrationSafetyError(
      "DUPLICATE_TENANT_ONE",
      `Bootstrap aborted: found ${matchingTenantStores.length} stores matching Tenant #1 criteria`,
      { storeIds: matchingTenantStores.map((s) => s._id.toString()) }
    );
  }

  if (matchingTenantStores.length === 1) {
    const existingStore = matchingTenantStores[0];
    if (!existingStore.isTenantOne || existingStore.slug !== TENANT_ONE_SLUG) {
      throw new MigrationSafetyError(
        "TENANT_IDENTITY_CONFLICT",
        "Bootstrap aborted: store conflicts between isTenantOne flag and canonical 'padmavati' slug",
        {
          storeId: existingStore._id.toString(),
          slug: existingStore.slug,
          isTenantOne: existingStore.isTenantOne,
        }
      );
    }

    if (existingStore.status !== "active") {
      throw new MigrationSafetyError(
        "TENANT_ONE_INACTIVE",
        `Bootstrap aborted: existing Tenant #1 store status is '${existingStore.status}', expected 'active'`,
        { storeId: existingStore._id.toString() }
      );
    }

    if (existingStore.owner.toString() !== ownerUser._id.toString()) {
      throw new MigrationSafetyError(
        "TENANT_OWNER_MISMATCH",
        "Bootstrap aborted: existing Tenant #1 owner does not match verified owner User ObjectId",
        {
          expectedOwnerId: ownerUser._id.toString(),
          actualOwnerId: existingStore.owner.toString(),
        }
      );
    }

    const memQuery = StoreMembership.findOne({
      store: existingStore._id,
      user: ownerUser._id,
    });
    if (session) memQuery.session(session);
    const existingMembership = await memQuery;

    if (existingMembership) {
      if (existingMembership.role !== "owner" || existingMembership.status !== "active") {
        throw new MigrationSafetyError(
          "MEMBERSHIP_CONFLICT",
          "Bootstrap aborted: existing owner StoreMembership has invalid role or status",
          {
            role: existingMembership.role,
            status: existingMembership.status,
          }
        );
      }
      return {
        mode: "verify_existing",
        store: existingStore,
        membership: existingMembership,
      };
    }

    return {
      mode: "repair_missing_membership",
      store: existingStore,
      membership: null,
    };
  }

  const countQuery = Store.countDocuments();
  if (session) countQuery.session(session);
  const totalStores = await countQuery;
  if (totalStores > 0) {
    throw new MigrationSafetyError(
      "TENANT_ONE_MISSING_WITH_EXISTING_STORES",
      `Bootstrap aborted: ${totalStores} store(s) exist without a Tenant #1 record`
    );
  }

  return {
    mode: "create_new",
    store: null,
    membership: null,
  };
}

/**
 * Runs idempotent, fenced, transactional Tenant #1 bootstrap.
 * Defaults to `dryRun: true`.
 */
async function bootstrapTenantOne(options = {}) {
  assertScriptNotQuarantined("bootstrapTenantOne.js");
  const {
    dryRun = true,
    storeOverrides = {},
    leaseMs = 60000,
    heartbeatIntervalMs = 15000,
    lockName = BOOTSTRAP_LOCK_NAME,
    runId,
    ...safetyOptions
  } = options;

  const log = createMigrationLogger({ runId, phase: "bootstrap" });
  const envInfo = await validateTargetEnvironment({
    ...safetyOptions,
    dryRun,
    requireReplicaSet: !dryRun,
  });

  log.info("Validated environment for Tenant #1 bootstrap", {
    dbName: envInfo.dbName,
    hosts: envInfo.hosts,
    dryRun: Boolean(dryRun),
  });

  if (dryRun) {
    const ownerUser = await resolveSingleOwnerUser();
    const state = await inspectTenantOneState(ownerUser);
    return {
      success: true,
      dryRun: true,
      runId: log.runId,
      action:
        state.mode === "create_new"
          ? "would_create"
          : state.mode === "repair_missing_membership"
            ? "would_create_membership"
            : "would_verify_existing",
      ownerUserId: ownerUser._id,
      storeId: state.store?._id || null,
      membershipId: state.membership?._id || null,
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
    const result = await lockManager.withTransactionAndFencing(async (session) => {
      const ownerUser = await resolveSingleOwnerUser(session);
      const state = await inspectTenantOneState(ownerUser, session);

      if (state.mode === "verify_existing") {
        return {
          action: "verified_existing",
          store: state.store,
          membership: state.membership,
          ownerUser,
        };
      }

      let store = state.store;
      if (state.mode === "create_new") {
        const payload = buildTenantOneStorePayload(ownerUser, storeOverrides);
        const [createdStore] = await Store.create([payload], { session });
        store = createdStore;
      }

      const [membership] = await StoreMembership.create(
        [
          {
            store: store._id,
            user: ownerUser._id,
            role: "owner",
            permissions: [...CANONICAL_OWNER_PERMISSIONS],
            status: "active",
          },
        ],
        { session }
      );

      return {
        action: state.mode === "create_new" ? "created" : "repaired_membership",
        store,
        membership,
        ownerUser,
      };
    });

    log.info("Tenant #1 bootstrap completed", {
      action: result.action,
      storeId: result.store._id.toString(),
      ownerUserId: result.ownerUser._id.toString(),
      membershipId: result.membership._id.toString(),
    });

    return {
      success: true,
      dryRun: false,
      runId: log.runId,
      action: result.action,
      storeId: result.store._id,
      membershipId: result.membership._id,
      ownerUserId: result.ownerUser._id,
      store: result.store,
      membership: result.membership,
      logs: log.getEntries(),
    };
  } finally {
    await lockManager.release();
  }
}

if (require.main === module) {
  blockQuarantinedCli("bootstrapTenantOne.js");
}

module.exports = {
  TENANT_ONE_SLUG,
  TENANT_ONE_NAME,
  BOOTSTRAP_LOCK_NAME,
  CANONICAL_OWNER_PERMISSIONS,
  resolveSingleOwnerUser,
  inspectTenantOneState,
  bootstrapTenantOne,
};
