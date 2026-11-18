# Stage 2.4 — Data Migration Preflight Plan (Padmavati Pharma Tenant #1)

**Date:** November 18, 2026  
**Status:** COMPLETE (READ-ONLY AUDIT & PLANNING)  
**Target SaaS Architecture:** Padmavati Pharma Multi-Tenant B2B Wholesale SaaS  
**Target Migration Execution:** Phase 2 — Stage 2.5  
**Base Commit:** `c22dacaea9a0f0c9be0d54a9cabd3182fe215ae4` (`main`)

---

## 1. Migration Architecture & Goals

This document outlines the detailed, step-by-step preflight and execution plan for **Stage 2.5** (Schema & Data Migration).

The operational goals are:
1. **Preserve 100% of Existing Production Data:** Padmavati Pharma is the founding tenant (Tenant #1). All existing products, categories, orders, carts, wishlists, reviews, and inventory logs must be seamlessly attributed to Padmavati Pharma.
2. **Zero Data Loss & Zero Unplanned Downtime:** Staged, idempotent backfill script executed in batches with complete transaction support where feasible.
3. **Deterministic Idempotency:** The migration script can be run multiple times safely; it will only process documents missing the `store` field (`{ store: { $exists: false } }`).
4. **Clean Reversibility:** A verified rollback procedure must exist to revert schema fields and indexes if anomalies are detected during preflight or post-migration checks.

---

## 2. Pre-Migration Prerequisites & Safety Gates

Before executing any migration in Stage 2.5, the following preflight conditions must be strictly verified:

### 2.1 Backup & Point-in-Time Restore (PITR) Gate
- [ ] MongoDB Atlas continuous backup verified active.
- [ ] Manual snapshot taken immediately before migration initiation:
  `Snapshot Label: pre-stage2.5-tenant-migration-YYYYMMDD-HHMM`
- [ ] Snapshot restoration drill confirmed operational in staging environment.
- [ ] Target RPO: 0 seconds (no lost transactions).
- [ ] Target RTO: < 15 minutes (restore to point-in-time if catastrophic abort occurs).

### 2.2 Target Tenant #1 Identification Gate
- Padmavati Pharma must exist as an active record in the `stores` collection:
  ```javascript
  // Lookup query to establish Tenant #1 ID
  const padmavatiStore = await Store.findOne({
    $or: [
      { slug: 'padmavati' },
      { name: /Padmavati/i },
      { isDefault: true }
    ]
  });
  if (!padmavatiStore) {
    throw new Error("PREFLIGHT FAILED: Padmavati Pharma Store record not found in database.");
  }
  const TENANT_1_STORE_ID = padmavatiStore._id;
  ```
- If no default store exists, Stage 2.5 migration script must securely initialize Padmavati Pharma store using the verified configuration from Stage 2.1 before migrating child collections.

---

## 3. Preflight Diagnostic & Integrity Checks

The migration script in Stage 2.5 must run a comprehensive dry-run diagnostic routine **before applying any write**:

| Diagnostic Check | Target Collection | Condition Checked | Action if Violation Found |
| :--- | :--- | :--- | :--- |
| **Check 1: Category Name Collisions** | `categories` | Case-insensitive duplicates in existing unpartitioned categories (`name`) | Log warning. Padmavati data is currently single-tenant, so duplicates indicate dirty legacy data requiring deduplication. |
| **Check 2: Orphan Products** | `products` | Products where `category` ObjectId does not exist in `categories` | Flag orphan product IDs. Reassign to a default "General / Uncategorized" category before migration. |
| **Check 3: Ghost Cart Items** | `carts` | Cart items where `productId` no longer exists in `products` | Clean up deleted items from carts prior to backfilling `store`. |
| **Check 4: Ghost Wishlist Items** | `wishlists` | Wishlist items where `productId` no longer exists | Remove orphaned product IDs from wishlist array. |
| **Check 5: User References in Orders** | `orders` | Orders where `user` ObjectId does not exist in `users` | Flag for audit. Orders must retain historical user ID even if user account was closed. |
| **Check 6: Negative Stock Inconsistencies** | `products` | Products where `stock < 0` | Log warning. Rectify or cap at 0 in inventory logs. |

---

## 4. Staged Migration Execution Phases (Stage 2.5 Roadmap)

The migration process is designed as a 6-phase pipeline:

```
[ Phase 1: Dry-Run Diagnostics ]
         |
         v (All checks PASS)
[ Phase 2: Schema Field Injection (Optional in Mongoose) ]
         |
         v
[ Phase 3: Idempotent Batch Backfill ]
  - Categories -> Products -> Carts -> Wishlists -> Orders -> Reviews -> InventoryLogs
         |
         v
[ Phase 4: Post-Backfill Integrity Assertions ]
  - Assert 0 documents with { store: { $exists: false } }
         |
         v
[ Phase 5: Atomic Index Reconfiguration ]
  - Drop global unique indexes -> Build compound tenant indexes
         |
         v
[ Phase 6: Schema Hardening (required: true, immutable: true) ]
```

### Phase 1: Dry-Run Diagnostic Phase
- Connects to database in read-only mode.
- Counts total documents per collection.
- Counts documents already possessing `store` vs missing `store`.
- Validates foreign keys.
- Output: Diagnostic report table. Exits safely if any blocking violation is encountered.

### Phase 2: Schema Field Injection
- Updates Mongoose schema definitions in `server/models/`:
  - Adds `store: { type: Schema.Types.ObjectId, ref: 'Store', required: false }` (initially optional so existing read/write paths during deployment do not throw validation errors).

### Phase 3: Idempotent Batch Backfill Algorithm
To prevent lock contention on large production datasets, updates are executed in batches of 500 documents:

```javascript
async function backfillCollection(model, modelName, storeId, batchSize = 500) {
  let migrated = 0;
  while (true) {
    const docs = await model.find({ store: { $exists: false } })
      .select('_id')
      .limit(batchSize)
      .lean();

    if (docs.length === 0) break;

    const ids = docs.map(d => d._id);
    const result = await model.updateMany(
      { _id: { $in: ids }, store: { $exists: false } },
      { $set: { store: storeId } }
    );

    migrated += result.modifiedCount;
    console.log(`[${modelName}] Migrated ${migrated} records...`);
  }
  return migrated;
}
```

**Execution Order:**
1. `categories`: Must be backfilled first so product validation passes.
2. `products`: Backfilled second.
3. `carts`: Backfilled third.
4. `wishlists`: Backfilled fourth.
5. `orders`: Backfilled fifth.
6. `reviews`: Backfilled sixth.
7. `inventorylogs`: Backfilled seventh.
8. `idempotencykeys`: Backfilled or flushed (transient keys).

### Phase 4: Post-Backfill Integrity Assertions
Before modifying any index, the script executes verification queries:
```javascript
for (const { model, name } of collections) {
  const unmigrated = await model.countDocuments({ store: { $exists: false } });
  if (unmigrated > 0) {
    throw new Error(`CRITICAL POST-MIGRATION ASSERTION FAILED: ${unmigrated} unmigrated records found in ${name}`);
  }
}
```

### Phase 5: Atomic Index Reconfiguration
Global indexes that block multi-tenancy are safely dropped and replaced with compound tenant indexes.

*Index migration procedure per collection:*
1. Create new compound index in the background (`background: true`).
2. Verify index build completion.
3. Drop obsolete global unique index.

*Detailed Index Operations:*
1. **`categories`:**
   - Drop: `name_1`
   - Create: `{ store: 1, name: 1 }` (unique)
2. **`carts`:**
   - Drop: `user_1`
   - Create: `{ store: 1, user: 1 }` (unique)
3. **`wishlists`:**
   - Drop: `user_1`
   - Create: `{ store: 1, user: 1 }` (unique)
4. **`orders`:**
   - Drop: `orderNumber_1` (if unique)
   - Drop: `idempotencyKey_1` (sparse unique)
   - Create: `{ store: 1, orderNumber: 1 }` (unique)
   - Create: `{ store: 1, idempotencyKey: 1 }` (sparse unique)
   - Create: `{ store: 1, user: 1, createdAt: -1 }`
5. **`products`:**
   - Create: `{ store: 1, category: 1 }`
   - Create: `{ store: 1, status: 1 }`
   - Recreate text index: `{ store: 1, name: 'text', description: 'text', brand: 'text' }`

### Phase 6: Schema Hardening
- Update Mongoose models to make `store` strictly `required: true` and `immutable: true`.

---

## 5. Rollback & Disaster Recovery Procedures

### 5.1 Software-Level Rollback (Reverting Migration Script)
If index building fails or application testing shows unexpected anomalies before production cutover:
1. **Step 1: Recreate Global Indexes:**
   - Re-index `name_1` on `categories`.
   - Re-index `user_1` on `carts` and `wishlists`.
   - Re-index `orderNumber_1` on `orders`.
2. **Step 2: Drop Compound Indexes:**
   - Drop `{ store: 1, name: 1 }`, `{ store: 1, user: 1 }`, etc.
3. **Step 3: Remove Tenant Field (if necessary):**
   ```javascript
   // Emergency unbackfill
   await model.updateMany(
     { store: padmavatiStoreId },
     { $unset: { store: "" } }
   );
   ```

### 5.2 Hard Disaster Recovery (Atlas Point-in-Time Restore)
If database corruption or irreversible data degradation occurs:
1. Immediately invoke Atlas PITR to 1 minute prior to the migration execution timestamp.
2. Direct application traffic back to the restored cluster.
3. Verify document counts against pre-migration baseline metrics.
