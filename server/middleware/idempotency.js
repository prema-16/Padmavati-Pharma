const IdempotencyKey = require("../models/IdempotencyKey");
const hashPayload = require("../utils/hashPayload");
const logger = require("../utils/logger");

/**
 * Idempotency middleware for preventing duplicate operations.
 * Scoped to user and operation with automatic crash recovery.
 */
module.exports = function idempotency(operationName) {
  return async function (req, res, next) {
    const key =
      req.headers["idempotency-key"] ||
      req.headers["Idempotency-Key"] ||
      (req.body && req.body.idempotencyKey);

    // Backward-compatible: if no idempotency key provided, proceed normally
    if (!key) {
      return next();
    }

    if (!req.user || !req.user._id) {
      return res.status(401).json({ success: false, message: "Authentication required for idempotent requests" });
    }

    const userId = req.user._id;
    const operation = operationName || `${req.method}:${req.baseUrl}${req.path}`;
    const payloadHash = hashPayload(req.body);
    const ttlMs = 24 * 60 * 60 * 1000; // 24 hours

    let keyRecord;
    let isReserved = false;

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        keyRecord = await IdempotencyKey.create({
          key,
          userId,
          operation,
          payloadHash,
          status: "processing",
          expiresAt: new Date(Date.now() + ttlMs),
        });
        isReserved = true;
        break;
      } catch (err) {
        if (err.code === 11000) {
          // Key already exists
          const existing = await IdempotencyKey.findOne({ key, userId, operation });
          if (!existing) {
            continue; // Raced with deletion, retry loop
          }

          if (existing.payloadHash !== payloadHash) {
            return res.status(422).json({
              success: false,
              message: "Idempotency key reused with a different request payload.",
            });
          }

          if (existing.status === "completed") {
            return res.status(existing.statusCode || 200).json(existing.responseBody);
          }

          // CRASH RECOVERY: Check if the transaction actually committed before the server crashed
          const Order = require("../models/Order");
          const committedOrder = await Order.findOne({ idempotencyKey: key, user: userId });
          if (committedOrder) {
            const recoveredBody = { success: true, order: committedOrder };
            await IdempotencyKey.findByIdAndUpdate(existing._id, {
              status: "completed",
              statusCode: 201,
              responseBody: recoveredBody,
            });
            logger.info("Recovered committed order from processing idempotency state", {
              orderId: committedOrder._id,
              key,
              userId,
              requestId: req.id,
            });
            return res.status(201).json(recoveredBody);
          }

          if (existing.status === "processing") {
            const ageMs = Date.now() - new Date(existing.createdAt).getTime();
            if (ageMs < 60000) {
              return res.status(409).json({
                success: false,
                message: "A request with this idempotency key is currently being processed.",
              });
            }
            // Abandoned request (>60s) where NO order was committed — safe to remove and retry
            await IdempotencyKey.deleteOne({ _id: existing._id });
            continue;
          }

          if (existing.status === "failed") {
            // Previously failed attempt where NO order was committed — remove and allow retry
            await IdempotencyKey.deleteOne({ _id: existing._id });
            continue;
          }
        }
        logger.error("Idempotency reservation error", { error: err.message, requestId: req.id });
        return next(err);
      }
    }

    if (!isReserved) {
      return res.status(500).json({ success: false, message: "Unable to process idempotent request" });
    }

    // Intercept response to store result
    const originalJson = res.json.bind(res);
    res.json = function (body) {
      const statusCode = res.statusCode || 200;
      const isSuccess = statusCode >= 200 && statusCode < 400;

      // Update idempotency record asynchronously
      IdempotencyKey.findByIdAndUpdate(keyRecord._id, {
        status: isSuccess ? "completed" : "failed",
        statusCode,
        responseBody: isSuccess ? body : null,
      }).catch((err) => {
        logger.error("Failed to update idempotency key status", {
          id: keyRecord._id,
          error: err.message,
          requestId: req.id,
        });
      });

      return originalJson(body);
    };

    next();
  };
};
