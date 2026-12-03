const Product = require("../models/Product");

const GHOST_ITEM_REASON = "PRODUCT_DELETED_PRE_MIGRATION";

/**
 * Inspects a Cart document's active `items` array and moves any item whose referenced
 * Product document does not exist in `products` into `archivedItems` without destroying
 * valid items or altering historical quantities.
 *
 * Idempotent: re-running on a clean cart returns `archivedCount: 0` with no changes.
 */
async function archiveGhostCartItems(cart, options = {}) {
  const {
    existingProductIds = null,
    session = null,
    archivedAt = new Date(),
    reason = GHOST_ITEM_REASON,
  } = options;

  const items = Array.isArray(cart?.items) ? cart.items : [];
  if (items.length === 0) {
    return {
      modified: false,
      retainedCount: 0,
      archivedCount: 0,
      archivedProductIds: [],
    };
  }

  let validIdSet = existingProductIds;
  if (!validIdSet) {
    const productIds = items.map((i) => i.product).filter(Boolean);
    const prodQuery = Product.find({ _id: { $in: productIds } }).select("_id");
    if (session) prodQuery.session(session);
    const foundProducts = await prodQuery;
    validIdSet = new Set(foundProducts.map((p) => p._id.toString()));
  }

  const retainedItems = [];
  const newlyArchived = [];

  for (const item of items) {
    const pid = item.product?._id ? item.product._id.toString() : item.product?.toString();
    if (pid && validIdSet.has(pid)) {
      retainedItems.push(item);
    } else {
      newlyArchived.push({
        product: item.product,
        quantity: item.quantity || 1,
        archivedAt,
        reason,
      });
    }
  }

  if (newlyArchived.length === 0) {
    return {
      modified: false,
      retainedCount: retainedItems.length,
      archivedCount: 0,
      archivedProductIds: [],
    };
  }

  cart.items = retainedItems;
  cart.archivedItems = Array.isArray(cart.archivedItems) ? cart.archivedItems : [];
  cart.archivedItems.push(...newlyArchived);

  return {
    modified: true,
    retainedCount: retainedItems.length,
    archivedCount: newlyArchived.length,
    archivedProductIds: newlyArchived.map((entry) => entry.product?.toString() || null),
  };
}

/**
 * Restores items archived with `PRODUCT_DELETED_PRE_MIGRATION` back into `cart.items`
 * during an authorized pre-traffic rollback.
 */
function restorePreMigrationArchivedItems(cart) {
  const archived = Array.isArray(cart?.archivedItems) ? cart.archivedItems : [];
  if (archived.length === 0) {
    return { restoredCount: 0 };
  }

  const toRestore = archived.filter((entry) => entry.reason === GHOST_ITEM_REASON);
  if (toRestore.length === 0) {
    return { restoredCount: 0 };
  }

  cart.items = Array.isArray(cart.items) ? cart.items : [];
  for (const entry of toRestore) {
    cart.items.push({
      product: entry.product,
      quantity: entry.quantity || 1,
    });
  }
  cart.archivedItems = archived.filter((entry) => entry.reason !== GHOST_ITEM_REASON);

  return { restoredCount: toRestore.length };
}

module.exports = {
  GHOST_ITEM_REASON,
  archiveGhostCartItems,
  restorePreMigrationArchivedItems,
};
