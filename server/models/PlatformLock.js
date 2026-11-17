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
  },
  { timestamps: true }
);

/**
 * Atomically acquires a distributed lock.
 * If the lock does not exist, or has expired, it is granted.
 * If held by another active process with an unexpired lease, acquisition fails.
 *
 * @param {string} name - Name of the lock (e.g. 'superadmin_bootstrap')
 * @param {string} lockedBy - Unique owner identifier (e.g. 'host-pid-uuid')
 * @param {number} leaseMs - Lease duration in milliseconds (default: 60000)
 * @returns {Promise<{ success: boolean, lock?: object, reason?: string }>}
 */
platformLockSchema.statics.acquireLock = async function (name, lockedBy, leaseMs = 60000) {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + leaseMs);

  try {
    // 1. Try to acquire by creating new lock or taking over expired lease
    const result = await this.findOneAndUpdate(
      {
        name,
        $or: [
          { expiresAt: { $lt: now } }, // Expired lease auto-reclaim
          { lockedBy },               // Re-entrant lock by same owner
        ],
      },
      {
        $set: {
          lockedBy,
          lockedAt: now,
          expiresAt,
        },
      },
      { returnDocument: "after" }
    );

    if (result) {
      return { success: true, lock: result };
    }

    // 2. If not matched, try an insert (first-time acquisition)
    try {
      const created = await this.create({
        name,
        lockedBy,
        lockedAt: now,
        expiresAt,
      });
      return { success: true, lock: created };
    } catch (insertErr) {
      if (insertErr.code === 11000) {
        // Raced with another process that inserted first
        const existing = await this.findOne({ name });
        return {
          success: false,
          reason: `Lock held by ${existing?.lockedBy} until ${existing?.expiresAt}`,
        };
      }
      throw insertErr;
    }
  } catch (err) {
    if (err.code === 11000) {
      const existing = await this.findOne({ name });
      return {
        success: false,
        reason: `Lock held by ${existing?.lockedBy} until ${existing?.expiresAt}`,
      };
    }
    throw err;
  }
};

/**
 * Safely releases a lock. Only the owner who acquired the lock can release it.
 *
 * @param {string} name - Lock name
 * @param {string} lockedBy - Expected owner identifier
 * @returns {Promise<boolean>} - True if released, false if not owned or not found
 */
platformLockSchema.statics.releaseLock = async function (name, lockedBy) {
  const result = await this.deleteOne({ name, lockedBy });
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
