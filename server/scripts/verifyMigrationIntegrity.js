/* DISABLED / DO NOT RUN — QUARANTINED UNDER STAGE 2.7 CLEAN PLATFORM POLICY */
const crypto = require("crypto");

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
const MigrationState = require("../models/MigrationState");

const { validateTargetEnvironment, computeDocumentChecksum } = require("../utils/migrationSafety");
const { assertScriptNotQuarantined, blockQuarantinedCli } = require("../utils/obsoleteScriptGuard");
const { TENANT_ONE_SLUG } = require("./bootstrapTenantOne");
const { MIGRATION_ID, COLLECTION_SPECS } = require("./migrateToMultiTenant");

const STATUS_PASS = "PASS";
const STATUS_FAIL = "FAIL";
const STATUS_BLOCKED = "BLOCKED";
const STATUS_NOT_TESTED = "NOT TESTED";

function makeCheck(status, details = {}) {
  return { status, ...details };
}

/**
 * Runs read-only post-migration relationship, attribution, uniqueness, checksum,
 * and exception-ledger integrity verification across all tenant-owned models.
 * Returns explicit PASS / FAIL / BLOCKED / NOT TESTED per check.
 */
async function verifyMigrationIntegrity(options = {}) {
  assertScriptNotQuarantined("verifyMigrationIntegrity.js");
  const {
    migrationId = MIGRATION_ID,
    preflightCounts = null,
    requireBaselineState = false,
    ...safetyOptions
  } = options;

  const checks = {};

  // 1. Environment & database safety
  let envInfo;
  try {
    envInfo = await validateTargetEnvironment({
      ...safetyOptions,
      dryRun: true,
      requireReplicaSet: false,
    });
    checks.envAndDbSafety = makeCheck(STATUS_PASS, {
      dbName: envInfo.dbName,
      hosts: envInfo.hosts,
      nodeEnv: envInfo.nodeEnv,
    });
  } catch (err) {
    checks.envAndDbSafety = makeCheck(STATUS_BLOCKED, {
      code: err.code || "ENV_VALIDATION_FAILED",
      message: err.message,
    });
    const remainingKeys = [
      "tenantOneBootstrap",
      "tenantAttribution",
      "crossTenantIsolation",
      "productToCategoryIntegrity",
      "cartAndWishlistIntegrity",
      "orderUserRefPathAndPopulation",
      "reviewIntegrity",
      "auditAndIdempotencyAttribution",
      "objectIdAndCountReconciliation",
      "tenantScopedUniqueness",
      "exceptionLedgerAccounting",
      "checksumReconciliation",
    ];
    for (const k of remainingKeys) {
      checks[k] = makeCheck(STATUS_NOT_TESTED, { reason: "Blocked by envAndDbSafety failure" });
    }
    return {
      verdict: STATUS_BLOCKED,
      checks,
    };
  }

  // 2. Tenant #1 bootstrap integrity
  const tenantOneStores = await Store.find({ isTenantOne: true }).lean();
  const padmavatiSlugStores = await Store.find({ slug: TENANT_ONE_SLUG }).lean();

  if (tenantOneStores.length !== 1) {
    checks.tenantOneBootstrap = makeCheck(STATUS_FAIL, {
      reason: `Expected 1 Store with isTenantOne: true, found ${tenantOneStores.length}`,
    });
  } else {
    const t1 = tenantOneStores[0];
    const ownerUser = await User.findById(t1.owner).lean();
    const ownerMembership = await StoreMembership.findOne({
      store: t1._id,
      user: t1.owner,
      role: "owner",
      status: "active",
    }).lean();

    if (
      padmavatiSlugStores.length !== 1 ||
      padmavatiSlugStores[0]._id.toString() !== t1._id.toString() ||
      t1.status !== "active" ||
      !ownerUser ||
      ownerUser.role !== "owner" ||
      !ownerMembership
    ) {
      checks.tenantOneBootstrap = makeCheck(STATUS_FAIL, {
        reason: "Tenant #1 Store or owner StoreMembership integrity check failed",
      });
    } else {
      checks.tenantOneBootstrap = makeCheck(STATUS_PASS, {
        tenantOneId: t1._id.toString(),
        ownerId: t1.owner.toString(),
      });
    }
  }

  if (checks.tenantOneBootstrap.status !== STATUS_PASS) {
    const blockedKeys = [
      "tenantAttribution",
      "crossTenantIsolation",
      "productToCategoryIntegrity",
      "cartAndWishlistIntegrity",
      "orderUserRefPathAndPopulation",
      "reviewIntegrity",
      "auditAndIdempotencyAttribution",
      "objectIdAndCountReconciliation",
      "tenantScopedUniqueness",
      "exceptionLedgerAccounting",
      "checksumReconciliation",
    ];
    for (const k of blockedKeys) {
      checks[k] = makeCheck(STATUS_BLOCKED, { reason: "Blocked by missing/invalid Tenant #1 store" });
    }
    return { verdict: STATUS_BLOCKED, checks };
  }

  const tenantOneId = tenantOneStores[0]._id;
  const allStoreIds = new Set((await Store.find().select("_id").lean()).map((s) => s._id.toString()));

  // 3. Tenant attribution across all business collections
  const unattributedCounts = {};
  const foreignStoreCounts = {};
  for (const spec of COLLECTION_SPECS) {
    const missingStore = await spec.model.countDocuments({
      $or: [{ store: { $exists: false } }, { store: null }],
    });
    const invalidOrForeignStore = await spec.model.countDocuments({
      store: { $exists: true, $ne: null, $ne: tenantOneId },
    });
    if (missingStore > 0) unattributedCounts[spec.key] = missingStore;
    if (invalidOrForeignStore > 0) foreignStoreCounts[spec.key] = invalidOrForeignStore;
  }

  if (Object.keys(unattributedCounts).length === 0 && Object.keys(foreignStoreCounts).length === 0) {
    checks.tenantAttribution = makeCheck(STATUS_PASS, { tenantOneId: tenantOneId.toString() });
  } else {
    checks.tenantAttribution = makeCheck(STATUS_FAIL, {
      unattributedCounts,
      foreignStoreCounts,
    });
  }

  // Build reference lookup maps
  const categories = await Category.find().lean();
  const categoryStoreById = new Map(categories.map((c) => [c._id.toString(), c.store?.toString() || null]));
  const products = await Product.find().lean();
  const productStoreById = new Map(products.map((p) => [p._id.toString(), p.store?.toString() || null]));
  const userIds = new Set((await User.find().select("_id").lean()).map((u) => u._id.toString()));
  const customerAccounts = await CustomerAccount.find().select("_id store").lean();
  const customerStoreById = new Map(customerAccounts.map((c) => [c._id.toString(), c.store?.toString() || null]));

  // 4 & 5. Cross-tenant relationships & Product -> Category validation
  const crossTenantIssues = [];
  const productCategoryIssues = [];

  for (const prod of products) {
    const pStore = prod.store?.toString() || null;
    if (pStore && !allStoreIds.has(pStore)) {
      crossTenantIssues.push({ collection: "products", id: prod._id.toString(), reason: "Unknown store" });
    }
    const catId = prod.category?.toString();
    if (!catId || !categoryStoreById.has(catId)) {
      productCategoryIssues.push({ productId: prod._id.toString(), reason: "Missing category" });
    } else {
      const cStore = categoryStoreById.get(catId);
      if (cStore !== pStore) {
        crossTenantIssues.push({
          collection: "products",
          id: prod._id.toString(),
          productStore: pStore,
          categoryStore: cStore,
          reason: "Cross-tenant Product -> Category reference",
        });
      }
    }
  }

  checks.productToCategoryIntegrity =
    productCategoryIssues.length === 0
      ? makeCheck(STATUS_PASS, { checkedProducts: products.length })
      : makeCheck(STATUS_FAIL, { issues: productCategoryIssues });

  // 6. Cart & Wishlist integrity
  const carts = await Cart.find().lean();
  const wishlists = await Wishlist.find().lean();
  const cartWishlistIssues = [];

  for (const cart of carts) {
    const cStore = cart.store?.toString() || null;
    const uId = cart.user?.toString();
    if (cart.userModel === "CustomerAccount") {
      if (!uId || !customerStoreById.has(uId)) {
        cartWishlistIssues.push({ collection: "carts", id: cart._id.toString(), reason: "Missing CustomerAccount" });
      } else if (customerStoreById.get(uId) !== cStore) {
        crossTenantIssues.push({ collection: "carts", id: cart._id.toString(), reason: "Cross-tenant Cart user" });
      }
    } else if (!uId || !userIds.has(uId)) {
      cartWishlistIssues.push({ collection: "carts", id: cart._id.toString(), reason: "Missing User" });
    }

    for (const item of cart.items || []) {
      const pid = item.product?.toString();
      if (!pid || !productStoreById.has(pid)) {
        cartWishlistIssues.push({
          collection: "carts",
          id: cart._id.toString(),
          productId: pid,
          reason: "Active cart item references missing Product (not archived)",
        });
      } else if (productStoreById.get(pid) !== cStore) {
        crossTenantIssues.push({
          collection: "carts",
          id: cart._id.toString(),
          productId: pid,
          reason: "Cross-tenant active cart item",
        });
      }
    }
  }

  for (const wl of wishlists) {
    const wStore = wl.store?.toString() || null;
    const uId = wl.user?.toString();
    if (wl.userModel === "CustomerAccount") {
      if (!uId || !customerStoreById.has(uId)) {
        cartWishlistIssues.push({ collection: "wishlists", id: wl._id.toString(), reason: "Missing CustomerAccount" });
      } else if (customerStoreById.get(uId) !== wStore) {
        crossTenantIssues.push({ collection: "wishlists", id: wl._id.toString(), reason: "Cross-tenant Wishlist user" });
      }
    } else if (!uId || !userIds.has(uId)) {
      cartWishlistIssues.push({ collection: "wishlists", id: wl._id.toString(), reason: "Missing User" });
    }

    for (const pid of wl.products || []) {
      const pidStr = pid.toString();
      if (!productStoreById.has(pidStr)) {
        cartWishlistIssues.push({
          collection: "wishlists",
          id: wl._id.toString(),
          productId: pidStr,
          reason: "Wishlist references missing Product",
        });
      } else if (productStoreById.get(pidStr) !== wStore) {
        crossTenantIssues.push({
          collection: "wishlists",
          id: wl._id.toString(),
          productId: pidStr,
          reason: "Cross-tenant Wishlist product",
        });
      }
    }
  }

  checks.cartAndWishlistIntegrity =
    cartWishlistIssues.length === 0
      ? makeCheck(STATUS_PASS, { checkedCarts: carts.length, checkedWishlists: wishlists.length })
      : makeCheck(STATUS_FAIL, { issues: cartWishlistIssues });

  // 7. Order -> User / CustomerAccount population & identity preservation
  const populatedOrders = await Order.find().populate("user", "name email role");
  const orderIssues = [];
  for (const ord of populatedOrders) {
    const oStore = ord.store?.toString() || null;
    if (!ord.userModel || !["User", "CustomerAccount"].includes(ord.userModel)) {
      orderIssues.push({ orderId: ord._id.toString(), reason: `Invalid or missing userModel '${ord.userModel}'` });
    }
    if (!ord.user || !ord.user._id || !ord.user.email) {
      orderIssues.push({ orderId: ord._id.toString(), reason: "Order .populate('user') failed to hydrate identity" });
    } else if (ord.userModel === "CustomerAccount") {
      const cStore = customerStoreById.get(ord.user._id.toString());
      if (cStore !== oStore) {
        crossTenantIssues.push({ collection: "orders", id: ord._id.toString(), reason: "Cross-tenant Order CustomerAccount" });
      }
    }
    for (const item of ord.items || []) {
      const pid = item.product?.toString();
      if (pid && productStoreById.has(pid) && productStoreById.get(pid) !== oStore) {
        crossTenantIssues.push({ collection: "orders", id: ord._id.toString(), productId: pid, reason: "Cross-tenant Order item product" });
      }
    }
  }

  checks.orderUserRefPathAndPopulation =
    orderIssues.length === 0
      ? makeCheck(STATUS_PASS, { checkedOrders: populatedOrders.length })
      : makeCheck(STATUS_FAIL, { issues: orderIssues });

  // 8. Reviews integrity
  const reviews = await Review.find().populate("user", "name email");
  const reviewIssues = [];
  for (const rev of reviews) {
    const rStore = rev.store?.toString() || null;
    if (!rev.user || !rev.user._id) {
      reviewIssues.push({ reviewId: rev._id.toString(), reason: "Review user missing or unresolvable" });
    } else if (rev.userModel === "CustomerAccount" && customerStoreById.get(rev.user._id.toString()) !== rStore) {
      crossTenantIssues.push({ collection: "reviews", id: rev._id.toString(), reason: "Cross-tenant Review CustomerAccount" });
    }
    const pid = rev.product?.toString();
    if (!pid || !productStoreById.has(pid)) {
      reviewIssues.push({ reviewId: rev._id.toString(), reason: "Review product missing" });
    } else if (productStoreById.get(pid) !== rStore) {
      crossTenantIssues.push({ collection: "reviews", id: rev._id.toString(), reason: "Cross-tenant Review product" });
    }
  }
  checks.reviewIntegrity =
    reviewIssues.length === 0
      ? makeCheck(STATUS_PASS, { checkedReviews: reviews.length })
      : makeCheck(STATUS_FAIL, { issues: reviewIssues });

  // 9. InventoryLog & IdempotencyKey attribution + references
  const invLogs = await InventoryLog.find().lean();
  const idemKeys = await IdempotencyKey.find().lean();
  const auditIssues = [];
  for (const il of invLogs) {
    const lStore = il.store?.toString() || null;
    const pid = il.product?.toString();
    if (!pid || !productStoreById.has(pid)) {
      auditIssues.push({ collection: "inventorylogs", id: il._id.toString(), reason: "InventoryLog product missing" });
    } else if (productStoreById.get(pid) !== lStore) {
      crossTenantIssues.push({ collection: "inventorylogs", id: il._id.toString(), reason: "Cross-tenant InventoryLog product" });
    }
  }
  for (const ik of idemKeys) {
    if (!ik.userId || !userIds.has(ik.userId.toString())) {
      auditIssues.push({ collection: "idempotencykeys", id: ik._id.toString(), reason: "IdempotencyKey user missing" });
    }
  }
  checks.auditAndIdempotencyAttribution =
    auditIssues.length === 0
      ? makeCheck(STATUS_PASS, { checkedInventoryLogs: invLogs.length, checkedIdempotencyKeys: idemKeys.length })
      : makeCheck(STATUS_FAIL, { issues: auditIssues });

  checks.crossTenantIsolation =
    crossTenantIssues.length === 0
      ? makeCheck(STATUS_PASS, { violations: 0 })
      : makeCheck(STATUS_FAIL, { violations: crossTenantIssues.length, issues: crossTenantIssues });

  // 10. Duplicate tenant-scoped unique keys probe (direct aggregation, independent of index state)
  const dupGroups = {};
  const checkAggDuplicates = async (model, matchStage, groupId) => {
    const res = await model.aggregate([
      ...(matchStage ? [{ $match: matchStage }] : []),
      { $group: { _id: groupId, count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
    ]);
    return res.length;
  };

  const dupCat = await checkAggDuplicates(Category, { deletedAt: null }, { store: "$store", name: "$name" });
  if (dupCat > 0) dupGroups.categories = dupCat;

  const dupOrderNum = await checkAggDuplicates(Order, { orderNumber: { $type: "string" } }, { store: "$store", orderNumber: "$orderNumber" });
  if (dupOrderNum > 0) dupGroups.ordersOrderNumber = dupOrderNum;

  const dupOrderIdemp = await checkAggDuplicates(Order, { idempotencyKey: { $type: "string" } }, { store: "$store", idempotencyKey: "$idempotencyKey" });
  if (dupOrderIdemp > 0) dupGroups.ordersIdempotencyKey = dupOrderIdemp;

  const dupCart = await checkAggDuplicates(Cart, null, { store: "$store", user: "$user" });
  if (dupCart > 0) dupGroups.carts = dupCart;

  const dupWishlist = await checkAggDuplicates(Wishlist, null, { store: "$store", user: "$user" });
  if (dupWishlist > 0) dupGroups.wishlists = dupWishlist;

  const dupReview = await checkAggDuplicates(Review, null, { store: "$store", user: "$user", product: "$product" });
  if (dupReview > 0) dupGroups.reviews = dupReview;

  const dupIdemKey = await checkAggDuplicates(IdempotencyKey, null, { store: "$store", key: "$key", userId: "$userId", operation: "$operation" });
  if (dupIdemKey > 0) dupGroups.idempotencykeys = dupIdemKey;

  const dupCustEmail = await checkAggDuplicates(CustomerAccount, null, { store: "$store", email: "$email" });
  if (dupCustEmail > 0) dupGroups.customerAccountsEmail = dupCustEmail;

  const dupCustLegacy = await checkAggDuplicates(CustomerAccount, { legacyUserId: { $type: "string" } }, { store: "$store", legacyUserId: "$legacyUserId" });
  if (dupCustLegacy > 0) dupGroups.customerAccountsLegacyId = dupCustLegacy;

  checks.tenantScopedUniqueness =
    Object.keys(dupGroups).length === 0
      ? makeCheck(STATUS_PASS, { duplicateGroups: 0 })
      : makeCheck(STATUS_FAIL, { duplicateGroups: dupGroups });

  // 11, 12, 13: Count reconciliation, ObjectIds, Checksums & Exception Ledger
  const stateDoc = await MigrationState.findOne({ migrationId }).lean();
  const totalsMap =
    stateDoc?.collectionTotals instanceof Map
      ? Object.fromEntries(stateDoc.collectionTotals.entries())
      : stateDoc?.collectionTotals || {};

  if (!stateDoc && !preflightCounts) {
    const noStateStatus = requireBaselineState ? STATUS_FAIL : STATUS_NOT_TESTED;
    checks.objectIdAndCountReconciliation = makeCheck(noStateStatus, { reason: "No MigrationState or preflightCounts baseline found" });
    checks.exceptionLedgerAccounting = makeCheck(noStateStatus, { reason: "No MigrationState ledger found" });
    checks.checksumReconciliation = makeCheck(noStateStatus, { reason: "No MigrationState baseline checksums found" });
  } else {
    // Count & ObjectId reconciliation
    const countMismatches = [];
    const baselineByCollection = new Map();
    for (const b of stateDoc?.documentBaselines || []) {
      if (!baselineByCollection.has(b.collectionName)) baselineByCollection.set(b.collectionName, new Map());
      baselineByCollection.get(b.collectionName).set(b.documentId.toString(), b);
    }

    const checksumMismatches = [];
    for (const spec of COLLECTION_SPECS) {
      const docs = await spec.model.find().sort({ _id: 1 }).lean();
      const expectedCount = preflightCounts?.[spec.key] ?? totalsMap[spec.key]?.baselineCount;
      if (expectedCount !== undefined && docs.length !== expectedCount) {
        countMismatches.push({
          collection: spec.key,
          expected: expectedCount,
          actual: docs.length,
        });
      }

      const baseMap = baselineByCollection.get(spec.key);
      if (baseMap) {
        if (docs.length !== baseMap.size) {
          countMismatches.push({
            collection: spec.key,
            baselineIds: baseMap.size,
            actualIds: docs.length,
          });
        }
        for (const d of docs) {
          const base = baseMap.get(d._id.toString());
          if (!base) {
            checksumMismatches.push({ collection: spec.key, documentId: d._id.toString(), reason: "New/changed _id missing from baseline" });
            continue;
          }
          const actualHash = computeDocumentChecksum(d, spec.excludeBaselineFields);
          if (actualHash !== base.checksum) {
            checksumMismatches.push({
              collection: spec.key,
              documentId: d._id.toString(),
              reason: "Canonical checksum disparity on immutable fields",
            });
          }
        }
      }
    }

    checks.objectIdAndCountReconciliation =
      countMismatches.length === 0
        ? makeCheck(STATUS_PASS, { mismatches: 0 })
        : makeCheck(STATUS_FAIL, { mismatches: countMismatches });

    checks.checksumReconciliation = !stateDoc
      ? makeCheck(STATUS_NOT_TESTED, { reason: "MigrationState baseline checksums not recorded" })
      : checksumMismatches.length === 0
      ? makeCheck(STATUS_PASS, { verifiedDocuments: stateDoc.documentBaselines?.length || 0 })
      : makeCheck(STATUS_FAIL, { mismatches: checksumMismatches });

    if (!stateDoc) {
      checks.exceptionLedgerAccounting = makeCheck(STATUS_NOT_TESTED, { reason: "MigrationState ledger not present" });
    } else {
      const unresolvedBlocking = (stateDoc.exceptions || []).filter(
        (e) => !e.resolved && (e.severity === "HIGH" || e.severity === "CRITICAL")
      );
      checks.exceptionLedgerAccounting =
        unresolvedBlocking.length === 0
          ? makeCheck(STATUS_PASS, {
              totalEntries: (stateDoc.exceptions || []).length,
              unresolvedBlocking: 0,
            })
          : makeCheck(STATUS_FAIL, {
              totalEntries: (stateDoc.exceptions || []).length,
              unresolvedBlocking: unresolvedBlocking.length,
              entries: unresolvedBlocking.map((e) => ({
                collection: e.collectionName,
                documentId: e.documentId,
                code: e.code,
                severity: e.severity,
              })),
            });
    }
  }

  const statuses = Object.values(checks).map((c) => c.status);
  let verdict = STATUS_PASS;
  if (statuses.includes(STATUS_FAIL)) {
    verdict = STATUS_FAIL;
  } else if (statuses.includes(STATUS_BLOCKED)) {
    verdict = STATUS_BLOCKED;
  }

  return {
    verdict,
    tenantOneId: tenantOneId.toString(),
    checks,
  };
}

if (require.main === module) {
  blockQuarantinedCli("verifyMigrationIntegrity.js");
}

module.exports = {
  STATUS_PASS,
  STATUS_FAIL,
  STATUS_BLOCKED,
  STATUS_NOT_TESTED,
  verifyMigrationIntegrity,
};
