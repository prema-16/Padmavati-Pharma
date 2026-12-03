const os = require("os");
const crypto = require("crypto");
const mongoose = require("mongoose");
const PlatformLock = require("../models/PlatformLock");

const DEFAULT_LOCK_NAME = "stage2_5_tenant_migration";
const DEFAULT_LEASE_MS = 60000;
const DEFAULT_HEARTBEAT_INTERVAL_MS = 15000;
const DEFAULT_MAX_COMMIT_TIME_MS = 10000;
const DEFAULT_MAX_RETRIES = 3;

class LockAcquisitionError extends Error {
  constructor(message) {
    super(message);
    this.name = "LockAcquisitionError";
    this.code = "LOCK_HELD_BY_ANOTHER_PROCESS";
  }
}

class FencingError extends Error {
  constructor(message) {
    super(message);
    this.name = "FENCING_VIOLATION";
    this.code = "FENCING_VIOLATION";
  }
}

function isTransientTransactionError(err) {
  if (!err) return false;
  if (typeof err.hasErrorLabel === "function") {
    if (
      err.hasErrorLabel("TransientTransactionError") ||
      err.hasErrorLabel("UnknownTransactionCommitResult")
    ) {
      return true;
    }
  }
  if (Array.isArray(err.errorLabels)) {
    if (
      err.errorLabels.includes("TransientTransactionError") ||
      err.errorLabels.includes("UnknownTransactionCommitResult")
    ) {
      return true;
    }
  }
  return err.code === 112 || err.codeName === "WriteConflict";
}

function isPermanentError(err) {
  if (!err) return false;
  if (err.code === "FENCING_VIOLATION" || err.code === "LOCK_HELD_BY_ANOTHER_PROCESS") {
    return true;
  }
  if (
    err.name === "ValidationError" ||
    err.name === "CastError" ||
    err.name === "MigrationSafetyError" ||
    err.code === 11000
  ) {
    return true;
  }
  return false;
}

/**
 * Retries transient transaction/write-conflict errors with exponential backoff;
 * immediately rethrows permanent errors or fencing violations without retry.
 */
async function withTransientRetry(fn, { maxRetries = DEFAULT_MAX_RETRIES, baseBackoffMs = 150 } = {}) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      if (isPermanentError(err) || !isTransientTransactionError(err) || attempt >= maxRetries) {
        throw err;
      }
      const delayMs = baseBackoffMs * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

/**
 * Manages distributed PlatformLock acquisition, heartbeat lease renewal, circuit-breaking,
 * and atomic mutation-boundary fencing inside MongoDB transactions.
 */
class MigrationLockManager {
  constructor(options = {}) {
    this.lockName = options.lockName || DEFAULT_LOCK_NAME;
    this.lockedBy = options.lockedBy || `${os.hostname()}-${process.pid}-${crypto.randomUUID()}`;
    this.runId = options.runId || `run_${crypto.randomUUID()}`;
    this.leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
    this.logger = options.logger || null;

    this.generation = null;
    this.acquired = false;
    this.heartbeatLost = false;
    this.heartbeatError = null;
    this.heartbeatTimer = null;
    this.onHeartbeatFailure = options.onHeartbeatFailure || null;
  }

  async acquire() {
    const res = await PlatformLock.acquireLock(this.lockName, this.lockedBy, this.leaseMs, {
      runId: this.runId,
    });
    if (!res.success || !res.lock) {
      throw new LockAcquisitionError(
        `Unable to acquire migration lock '${this.lockName}': ${res.reason || "lock active"}`
      );
    }

    this.generation = res.lock.generation;
    this.acquired = true;
    this.heartbeatLost = false;
    this.heartbeatError = null;

    this.logger?.info("Distributed migration lock acquired", {
      lockName: this.lockName,
      lockedBy: this.lockedBy,
      generation: this.generation,
      expiresAt: res.lock.expiresAt,
    });

    return res.lock;
  }

  async renewOnce() {
    if (!this.acquired || this.heartbeatLost) {
      return { success: false, reason: "Lock not held or already aborted" };
    }

    try {
      const res = await PlatformLock.renewLock(
        this.lockName,
        this.lockedBy,
        this.generation,
        this.leaseMs
      );
      if (!res.success) {
        this._tripHeartbeatBreaker(res.reason || "Lock lease renewal failed");
      }
      return res;
    } catch (err) {
      this._tripHeartbeatBreaker(err.message || "Unexpected lock renewal error");
      return { success: false, reason: err.message };
    }
  }

  _tripHeartbeatBreaker(reason) {
    this.heartbeatLost = true;
    this.heartbeatError = new FencingError(`LOCK_HEARTBEAT_LOST: ${reason}`);
    this.stopHeartbeat();
    this.logger?.error("Migration lock heartbeat failed; halting future commits", {
      lockName: this.lockName,
      lockedBy: this.lockedBy,
      generation: this.generation,
      reason,
    });
    if (typeof this.onHeartbeatFailure === "function") {
      try {
        this.onHeartbeatFailure(this.heartbeatError);
      } catch {
        // Ignore observer callback errors so breaker remains tripped
      }
    }
  }

  startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      void this.renewOnce();
    }, this.heartbeatIntervalMs);
    if (typeof this.heartbeatTimer.unref === "function") {
      this.heartbeatTimer.unref();
    }
  }

  stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  /**
   * Fail-closed guard + atomic write on PlatformLock inside active transaction session.
   */
  async assertAtMutationBoundary(session) {
    if (!this.acquired || this.generation == null) {
      throw new FencingError("Migration lock has not been acquired");
    }
    if (this.heartbeatLost) {
      throw this.heartbeatError || new FencingError("LOCK_HEARTBEAT_LOST: Aborting batch");
    }

    try {
      return await PlatformLock.assertLockAtMutationBoundary(
        this.lockName,
        this.lockedBy,
        this.generation,
        session
      );
    } catch (err) {
      if (err.code === "FENCING_VIOLATION") {
        throw new FencingError(err.message);
      }
      throw err;
    }
  }

  /**
   * Executes a work callback inside a fenced MongoDB replica-set transaction.
   * Performs atomic lock verification inside the transaction session before commit,
   * and retries transient transaction errors cleanly without retrying permanent/fencing errors.
   */
  async withTransactionAndFencing(fn, { maxRetries = DEFAULT_MAX_RETRIES, maxCommitTimeMS = DEFAULT_MAX_COMMIT_TIME_MS } = {}) {
    if (!this.acquired) {
      throw new FencingError("Cannot execute fenced transaction without active lock");
    }
    if (this.heartbeatLost) {
      throw this.heartbeatError || new FencingError("LOCK_HEARTBEAT_LOST");
    }

    return withTransientRetry(
      async (attempt) => {
        if (this.heartbeatLost) {
          throw this.heartbeatError || new FencingError("LOCK_HEARTBEAT_LOST");
        }

        const session = await mongoose.startSession();
        try {
          let result;
          await session.withTransaction(
            async () => {
              await this.assertAtMutationBoundary(session);
              result = await fn(session, {
                attempt,
                generation: this.generation,
                lockedBy: this.lockedBy,
              });
            },
            {
              readConcern: { level: "majority" },
              writeConcern: { w: "majority" },
              maxCommitTimeMS,
            }
          );
          return result;
        } finally {
          await session.endSession();
        }
      },
      { maxRetries }
    );
  }

  async release() {
    this.stopHeartbeat();
    if (!this.acquired) return false;
    try {
      return await PlatformLock.releaseLock(this.lockName, this.lockedBy, this.generation);
    } finally {
      this.acquired = false;
    }
  }
}

module.exports = {
  DEFAULT_LOCK_NAME,
  DEFAULT_LEASE_MS,
  DEFAULT_HEARTBEAT_INTERVAL_MS,
  DEFAULT_MAX_COMMIT_TIME_MS,
  DEFAULT_MAX_RETRIES,
  LockAcquisitionError,
  FencingError,
  isTransientTransactionError,
  isPermanentError,
  withTransientRetry,
  MigrationLockManager,
};
