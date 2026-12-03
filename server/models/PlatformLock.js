const mongoose = require("mongoose");

const platformLockSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Lock name is required"],
      unique: true,
      trim: true,
    },
    lockedBy: {
      type: String,
      required: [true, "Lock ownership identifier is required"],
      trim: true,
    },
    lockedAt: {
      type: Date,
      default: Date.now,
    },
    expiresAt: {
      type: Date,
      required: [true, "Lock lease expiration is required"],
      index: true,
    },
    generation: {
      type: Number,
      default: 1,
    },
    lastHeartbeat: {
      type: Date,
    },
    lastBatchAt: {
      type: Date,
    },
    runId: {
      type: String,
      trim: true,
    },
  },
  { timestamps: true }
);

/**
 * Atomically acquires a distributed lock with monotonic generation fencing.
 * If the lock does not exist, it is created with generation 1.
 * If it has expired or is re-entered by the same lockedBy owner, ownership updates
 * atomically and `generation` is incremented via `$inc: { generation: 1 }`.
 *
 * @param {string} name - Name of the lock (e.g. 'stage2_5_tenant_migration')
 * @param {string} lockedBy - Unique owner identifier (e.g. 'host-pid-uuid')
 * @param {number} leaseMs - Lease duration in milliseconds (default: 60000)
 * @param {object} [options]
 * @param {string} [options.runId] - Optional migration run identifier
 * @returns {Promise<{ success: boolean, lock?: object, generation?: number, reason?: string }>}
 */
platformLockSchema.statics.acquireLock = async function (
  name,
  lockedBy,
  leaseMs = 60000,
  options = {}
) {
  if (this.db && this.db.readyState === 1 && typeof this.init === "function") {
    await this.init();
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + leaseMs);
  const { runId } = options;

  const setFields = {
    lockedBy,
    lockedAt: now,
    expiresAt,
    lastHeartbeat: now,
  };
  if (runId !== undefined) {
    setFields.runId = runId;
  }

  try {
    // 1. Try to acquire by reclaiming expired lease or re-entering own lock, bumping generation
    const result = await this.findOneAndUpdate(
      {
        name,
        $or: [
          { expiresAt: { $lt: now } },
          { lockedBy },
        ],
      },
      {
        $set: setFields,
        $inc: { generation: 1 },
      },
      { returnDocument: "after" }
    );

    if (result) {
      return { success: true, lock: result, generation: result.generation };
    }

    // 2. If not matched, try inserting a fresh lock document with generation = 1
    try {
      const created = await this.create({
        name,
        lockedBy,
        lockedAt: now,
        expiresAt,
        lastHeartbeat: now,
        generation: 1,
        ...(runId !== undefined ? { runId } : {}),
      });
      return { success: true, lock: created, generation: created.generation };
    } catch (insertErr) {
      if (insertErr.code === 11000) {
        const existing = await this.findOne({ name });
        return {
          success: false,
          reason: `Lock held by ${existing?.lockedBy} (gen=${existing?.generation}) until ${existing?.expiresAt}`,
        };
      }
      throw insertErr;
    }
  } catch (err) {
    if (err.code === 11000) {
      const existing = await this.findOne({ name });
      return {
        success: false,
        reason: `Lock held by ${existing?.lockedBy} (gen=${existing?.generation}) until ${existing?.expiresAt}`,
      };
    }
    throw err;
  }
};

/**
 * Atomically renews an active lock lease if and only if owned by `(lockedBy, generation)`
 * and not yet expired.
 *
 * @param {string} name
 * @param {string} lockedBy
 * @param {number} generation
 * @param {number} leaseMs
 * @returns {Promise<{ success: boolean, lock?: object, reason?: string }>}
 */
platformLockSchema.statics.renewLock = async function (name, lockedBy, generation, leaseMs = 60000) {
  if (!Number.isInteger(generation) || generation < 1) {
    return { success: false, reason: "Invalid fencing generation for lock renewal" };
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + leaseMs);

  const renewed = await this.findOneAndUpdate(
    {
      name,
      lockedBy,
      generation,
      expiresAt: { $gt: now },
    },
    {
      $set: {
        expiresAt,
        lastHeartbeat: now,
      },
    },
    { returnDocument: "after" }
  );

  if (!renewed) {
    const existing = await this.findOne({ name });
    return {
      success: false,
      reason: existing
        ? `Lock renewal rejected: held by ${existing.lockedBy} (gen=${existing.generation}, expiresAt=${existing.expiresAt?.toISOString?.()})`
        : "Lock renewal rejected: lock document not found",
    };
  }

  return { success: true, lock: renewed };
};

/**
 * Atomic mutation-boundary fencing guard executed inside the write transaction session.
 * Forces a WiredTiger write lock on the lock document conditioned on `(lockedBy, generation, expiresAt > now)`.
 * Avoids MVCC read-snapshot blindspots where stale workers read outdated generations.
 *
 * @param {string} name
 * @param {string} lockedBy
 * @param {number} generation
 * @param {import("mongoose").ClientSession} session
 * @returns {Promise<{ matchedCount: number }>}
 */
platformLockSchema.statics.assertLockAtMutationBoundary = async function (
  name,
  lockedBy,
  generation,
  session
) {
  if (!session) {
    const err = new Error("FENCING_VIOLATION: Transaction session is required at mutation boundary");
    err.code = "FENCING_VIOLATION";
    throw err;
  }
  if (!Number.isInteger(generation) || generation < 1) {
    const err = new Error("FENCING_VIOLATION: Invalid fencing generation");
    err.code = "FENCING_VIOLATION";
    throw err;
  }

  const now = new Date();
  const updateResult = await this.updateOne(
    {
      name,
      lockedBy,
      generation,
      expiresAt: { $gt: now },
    },
    {
      $set: {
        lastBatchAt: now,
        lastHeartbeat: now,
      },
    },
    { session }
  );

  if (updateResult.matchedCount !== 1) {
    const err = new Error(
      `FENCING_VIOLATION: Lock '${name}' for owner '${lockedBy}' at generation ${generation} is expired, missing, or superseded`
    );
    err.code = "FENCING_VIOLATION";
    throw err;
  }

  return updateResult;
};

/**
 * Safely releases a lock. Only the owner who holds the lock (and matching generation if supplied) can release it.
 *
 * @param {string} name - Lock name
 * @param {string} lockedBy - Expected owner identifier
 * @param {number} [generation] - Optional expected fencing generation
 * @returns {Promise<boolean>} - True if released, false if not owned or not found
 */
platformLockSchema.statics.releaseLock = async function (name, lockedBy, generation) {
  const filter = { name, lockedBy };
  if (typeof generation === "number") {
    filter.generation = generation;
  }
  const result = await this.deleteOne(filter);
  return result.deletedCount === 1;
};

/**
 * Verifies that the lock is still held by the owner and has not expired.
 *
 * @param {string} name - Lock name
 * @param {string} lockedBy - Owner identifier
 * @returns {Promise<boolean>}
 */
platformLockSchema.statics.isLockValid = async function (name, lockedBy) {
  const lock = await this.findOne({
    name,
    lockedBy,
    expiresAt: { $gt: new Date() },
  });
  return Boolean(lock);
};

module.exports = mongoose.model("PlatformLock", platformLockSchema);
