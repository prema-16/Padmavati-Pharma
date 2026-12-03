const mongoose = require("mongoose");
const PlatformLock = require("../../models/PlatformLock");
const Category = require("../../models/Category");
const {
  MigrationLockManager,
  LockAcquisitionError,
  FencingError,
  withTransientRetry,
} = require("../../utils/migrationLock");

describe("Stage 2.5 Migration: Distributed Fencing Lock, Lease Expiry & Retry", () => {
  it("allows strictly 1 concurrent caller to acquire the lock under Promise.all contention", async () => {
    const workers = Array.from({ length: 5 }, (_, idx) => {
      return new MigrationLockManager({
        lockName: "concurrent_test_lock",
        lockedBy: `worker-${idx}`,
        leaseMs: 10000,
      });
    });

    const results = await Promise.allSettled(workers.map((w) => w.acquire()));
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(fulfilled[0].value.generation).toBe(1);
    expect(rejected).toHaveLength(4);
    for (const r of rejected) {
      expect(r.reason).toBeInstanceOf(LockAcquisitionError);
      expect(r.reason.code).toBe("LOCK_HELD_BY_ANOTHER_PROCESS");
    }

    const holder = workers.find((w) => w.acquired);
    await holder.release();
  });

  it("increments monotonic generation on lease expiry takeover and rejects stale worker inside transaction boundary", async () => {
    const workerA = new MigrationLockManager({
      lockName: "fencing_takeover_lock",
      lockedBy: "worker-A",
      leaseMs: 5000,
    });
    const workerB = new MigrationLockManager({
      lockName: "fencing_takeover_lock",
      lockedBy: "worker-B",
      leaseMs: 5000,
    });

    const lockA = await workerA.acquire();
    expect(lockA.generation).toBe(1);

    // Expire Worker A's lease to simulate pause/crash before takeover
    await PlatformLock.updateOne(
      { name: "fencing_takeover_lock" },
      { $set: { expiresAt: new Date(Date.now() - 5000) } }
    );

    const lockB = await workerB.acquire();
    expect(lockB.generation).toBe(2);

    // Worker A tries a stale release -> must NOT delete Worker B's higher generation lock
    expect(await PlatformLock.releaseLock("fencing_takeover_lock", "worker-A", 1)).toBe(false);
    const activeLockDoc = await PlatformLock.findOne({ name: "fencing_takeover_lock" });
    expect(activeLockDoc.lockedBy).toBe("worker-B");
    expect(activeLockDoc.generation).toBe(2);

    // Worker A tries to commit a transactional mutation with stale generation 1 -> FENCING_VIOLATION + rollback
    await expect(
      workerA.withTransactionAndFencing(async (session) => {
        await Category.create([{ name: "Stale Worker Ghost Category" }], { session });
      })
    ).rejects.toMatchObject({
      code: "FENCING_VIOLATION",
    });

    // No category should survive Worker A's aborted fenced transaction
    expect(await Category.countDocuments({ name: "Stale Worker Ghost Category" })).toBe(0);

    // Worker B (generation 2) can still commit cleanly
    await workerB.withTransactionAndFencing(async (session) => {
      await Category.create([{ name: "Worker B Valid Category" }], { session });
    });
    expect(await Category.countDocuments({ name: "Worker B Valid Category" })).toBe(1);

    await workerB.release();
  });

  it("extends lease via heartbeat renewal and trips circuit breaker on heartbeat loss to block further batch commits", async () => {
    const worker = new MigrationLockManager({
      lockName: "heartbeat_test_lock",
      lockedBy: "worker-hb",
      leaseMs: 5000,
    });

    let callbackError = null;
    worker.onHeartbeatFailure = (err) => {
      callbackError = err;
    };

    const acquired = await worker.acquire();
    const initialHeartbeat = acquired.lastHeartbeat;
    await new Promise((resolve) => setTimeout(resolve, 25));

    const renewed = await worker.renewOnce();
    expect(renewed.success).toBe(true);
    expect(new Date(renewed.lock.lastHeartbeat).getTime()).toBeGreaterThanOrEqual(
      new Date(initialHeartbeat).getTime()
    );

    // Simulate external lock loss / takeover in DB before next heartbeat
    await PlatformLock.updateOne(
      { name: "heartbeat_test_lock" },
      { $set: { lockedBy: "other-worker", generation: 99 } }
    );

    const failedRenew = await worker.renewOnce();
    expect(failedRenew.success).toBe(false);
    expect(worker.heartbeatLost).toBe(true);
    expect(callbackError).toBeInstanceOf(FencingError);
    expect(callbackError.message).toContain("LOCK_HEARTBEAT_LOST");

    // Subsequent batch execution must fail immediately before touching DB
    let callbackExecuted = false;
    await expect(
      worker.withTransactionAndFencing(async (session) => {
        callbackExecuted = true;
        await Category.create([{ name: "Should Never Commit" }], { session });
      })
    ).rejects.toMatchObject({ code: "FENCING_VIOLATION" });

    expect(callbackExecuted).toBe(false);
    expect(await Category.countDocuments({ name: "Should Never Commit" })).toBe(0);
    await worker.release();
  });

  it("retries TransientTransactionError with backoff and refuses to retry permanent or fencing errors", async () => {
    let transientAttempts = 0;
    const ok = await withTransientRetry(
      async () => {
        transientAttempts += 1;
        if (transientAttempts < 3) {
          const err = new Error("Write conflict");
          err.code = 112;
          err.errorLabels = ["TransientTransactionError"];
          throw err;
        }
        return "recovered";
      },
      { maxRetries: 4, baseBackoffMs: 10 }
    );
    expect(ok).toBe("recovered");
    expect(transientAttempts).toBe(3);

    // Permanent validation error must abort immediately on attempt 1
    let permanentAttempts = 0;
    await expect(
      withTransientRetry(
        async () => {
          permanentAttempts += 1;
          const err = new Error("Invalid document");
          err.name = "ValidationError";
          throw err;
        },
        { maxRetries: 4, baseBackoffMs: 10 }
      )
    ).rejects.toThrow("Invalid document");
    expect(permanentAttempts).toBe(1);

    // Fencing violation must NEVER retry
    let fenceAttempts = 0;
    await expect(
      withTransientRetry(
        async () => {
          fenceAttempts += 1;
          throw new FencingError("Fence broken");
        },
        { maxRetries: 4, baseBackoffMs: 10 }
      )
    ).rejects.toMatchObject({ code: "FENCING_VIOLATION" });
    expect(fenceAttempts).toBe(1);
  });
});
