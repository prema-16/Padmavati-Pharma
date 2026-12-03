const mongoose = require("mongoose");
const Order = require("../models/Order");
const Cart = require("../models/Cart");
const Product = require("../models/Product");
const InventoryLog = require("../models/InventoryLog");
const generateOrderNumber = require("../utils/generateOrderNumber");
const hashPayload = require("../utils/hashPayload");
const logger = require("../utils/logger");
const { hasMembershipPermission } = require("../middleware/auth");

const SHIPPING_FIELDS = [
  "companyName",
  "contactPerson",
  "phone",
  "street",
  "city",
  "state",
  "zipCode",
  "country",
];

const ALLOWED_STATUS_TRANSITIONS = {
  Pending: new Set(["Confirmed", "Packed", "Shipped", "Delivered", "Cancelled"]),
  Confirmed: new Set(["Packed", "Shipped", "Delivered", "Cancelled"]),
  Packed: new Set(["Shipped", "Delivered", "Cancelled"]),
  Shipped: new Set(["Delivered", "Cancelled"]),
  Delivered: new Set(),
  Cancelled: new Set(),
};

function sanitizeShippingAddress(raw = {}) {
  const addr = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const sanitized = {};
  for (const field of SHIPPING_FIELDS) {
    if (typeof addr[field] === "string") {
      sanitized[field] = addr[field].trim();
    }
  }
  return sanitized;
}

function isLegacyOrderPayloadMatch(existingOrder, body) {
  const reqShipping = sanitizeShippingAddress(body?.shippingAddress);
  const orderShipping = sanitizeShippingAddress(existingOrder?.shippingAddress);
  for (const field of SHIPPING_FIELDS) {
    if ((reqShipping[field] || "") !== (orderShipping[field] || "")) {
      return false;
    }
  }
  const reqPayment = body?.paymentMethod || "COD";
  const orderPayment = existingOrder?.paymentMethod || "COD";
  if (reqPayment !== orderPayment) return false;

  const reqNotes = typeof body?.notes === "string" ? body.notes.trim() : "";
  const orderNotes = typeof existingOrder?.notes === "string" ? existingOrder.notes.trim() : "";
  return reqNotes === orderNotes;
}

async function restoreOrderStock({ order, storeId, actorId, noteSuffix, session }) {
  for (const item of order.items) {
    const product = await Product.findOneAndUpdate(
      { _id: item.product, store: storeId },
      { $inc: { stock: item.quantity } },
      { session, new: true }
    );

    if (product) {
      await InventoryLog.create(
        [
          {
            store: storeId,
            product: item.product,
            orderId: order._id,
            userId: actorId,
            source: "order_cancelled",
            delta: item.quantity,
            stockBefore: product.stock - item.quantity,
            stockAfter: product.stock,
            notes: `Order ${order.orderNumber} ${noteSuffix}`,
          },
        ],
        { session }
      );
    }
  }
}

function getOrderActor(req) {
  const actor = req.customer || req.user;
  const userModel = req.customer ? "CustomerAccount" : "User";
  return { actor, userModel };
}

// @POST /api/orders
exports.placeOrder = async (req, res, next) => {
  let session;
  try {
    session = await mongoose.startSession();
  } catch (err) {
    logger.error("Failed to start MongoDB session for placeOrder", {
      error: err.message,
      requestId: req.id,
    });
    return res.status(503).json({
      success: false,
      message: "Order service temporarily unavailable. Please try again.",
    });
  }

  const { actor, userModel } = getOrderActor(req);
  let createdOrder;
  const rawIdempotencyKey =
    req.idempotencyKey ??
    req.headers["idempotency-key"] ??
    req.headers["Idempotency-Key"] ??
    req.body?.idempotencyKey;
  const idempotencyKey =
    typeof rawIdempotencyKey === "string" && rawIdempotencyKey.trim()
      ? rawIdempotencyKey.trim()
      : undefined;
  const payloadHash = idempotencyKey
    ? req.idempotencyPayloadHash || hashPayload(req.body)
    : undefined;

  // Immediate crash / post-TTL recovery: verify matching payload before replaying existing order
  if (idempotencyKey) {
    const existingOrder = await Order.findOne({
      store: req.storeId,
      idempotencyKey,
      user: actor._id,
    });
    if (existingOrder) {
      const payloadMatches = existingOrder.idempotencyPayloadHash
        ? existingOrder.idempotencyPayloadHash === payloadHash
        : isLegacyOrderPayloadMatch(existingOrder, req.body);

      if (!payloadMatches) {
        logger.warn("Idempotency key reused with different payload after cache expiry", {
          orderId: existingOrder._id,
          storeId: req.storeId,
          idempotencyKey,
          userId: actor._id,
          requestId: req.id,
        });
        session.endSession();
        return res.status(422).json({
          success: false,
          message: "Idempotency key reused with a different request payload.",
        });
      }

      logger.info("Early recovery of committed order matching idempotency key", {
        orderId: existingOrder._id,
        storeId: req.storeId,
        idempotencyKey,
        userId: actor._id,
        requestId: req.id,
      });
      session.endSession();
      return res.status(201).json({ success: true, order: existingOrder });
    }
  }

  try {
    await session.withTransaction(async () => {
      // 1. Read cart within transaction scoped strictly to store & actor
      const cart = await Cart.findOne({ store: req.storeId, user: actor._id })
        .populate("items.product")
        .session(session);

      if (!cart || !cart.items || cart.items.length === 0) {
        const error = new Error("Cart is empty");
        error.statusCode = 400;
        throw error;
      }

      let subtotal = 0;
      let gstAmount = 0;
      const orderItems = [];
      const stockDeductions = [];

      // 2. Validate store ownership and atomically deduct stock for every product
      for (const item of cart.items) {
        if (!item.product) {
          const error = new Error("Cart contains an unavailable product");
          error.statusCode = 400;
          throw error;
        }

        const productId = item.product._id;
        const quantity = item.quantity;
        if (!Number.isInteger(quantity) || quantity < 1) {
          const error = new Error("Cart contains an invalid item quantity");
          error.statusCode = 400;
          throw error;
        }

        const updatedProduct = await Product.findOneAndUpdate(
          {
            _id: productId,
            store: req.storeId,
            stock: { $gte: quantity },
            isActive: true,
          },
          { $inc: { stock: -quantity } },
          { session, new: true, select: "name distributorPrice gstPercentage stock store" }
        );

        if (!updatedProduct) {
          const error = new Error(`Insufficient stock or unavailable: ${item.product.name}`);
          error.statusCode = 400;
          throw error;
        }

        const price = updatedProduct.distributorPrice;
        const gst = (price * quantity * (updatedProduct.gstPercentage ?? 12)) / 100;
        const total = price * quantity + gst;

        subtotal += price * quantity;
        gstAmount += gst;

        orderItems.push({
          product: productId,
          quantity,
          price,
          gst,
          total,
        });

        stockDeductions.push({
          product: productId,
          delta: -quantity,
          stockBefore: updatedProduct.stock + quantity,
          stockAfter: updatedProduct.stock,
        });
      }

      const orderNumber = generateOrderNumber(req.store?.settings?.orderNumberPrefix);

      // 3. Create the store-scoped order within the session (server-owned pricing & state)
      const sanitizedShippingAddress = sanitizeShippingAddress(req.body.shippingAddress);
      const cleanNotes = typeof req.body.notes === "string" ? req.body.notes.trim() : undefined;

      const [order] = await Order.create(
        [
          {
            store: req.storeId,
            user: actor._id,
            userModel,
            orderNumber,
            idempotencyKey: idempotencyKey || undefined,
            idempotencyPayloadHash: payloadHash || undefined,
            items: orderItems,
            shippingAddress: sanitizedShippingAddress,
            paymentMethod: req.body.paymentMethod || "COD",
            paymentStatus: "Pending",
            status: "Pending",
            notes: cleanNotes || undefined,
            subtotal,
            gstAmount,
            shippingCost: 0,
            totalPrice: subtotal + gstAmount,
            statusHistory: [
              { status: "Pending", updatedBy: actor._id, notes: "Order placed" },
            ],
          },
        ],
        { session }
      );

      createdOrder = order;

      // 4. Record tenant-scoped InventoryLog entries within the session
      for (const deduction of stockDeductions) {
        await InventoryLog.create(
          [
            {
              store: req.storeId,
              product: deduction.product,
              orderId: order._id,
              userId: actor._id,
              source: "order_placed",
              delta: deduction.delta,
              stockBefore: deduction.stockBefore,
              stockAfter: deduction.stockAfter,
              notes: `Order ${orderNumber} placed`,
            },
          ],
          { session }
        );
      }

      // 5. Atomically clear cart inside the transaction so order + stock + cart stay consistent
      await Cart.findOneAndUpdate(
        { store: req.storeId, user: actor._id },
        { items: [] },
        { session }
      );
    });

    logger.info("Order successfully placed", {
      orderId: createdOrder._id,
      orderNumber: createdOrder.orderNumber,
      storeId: req.storeId,
      userId: actor._id,
      requestId: req.id,
    });

    res.status(201).json({ success: true, order: createdOrder });
  } catch (err) {
    if (err.code === 11000 && idempotencyKey) {
      const racedOrder = await Order.findOne({
        store: req.storeId,
        idempotencyKey,
        user: actor._id,
      });
      if (racedOrder) {
        const payloadMatches = racedOrder.idempotencyPayloadHash
          ? racedOrder.idempotencyPayloadHash === payloadHash
          : isLegacyOrderPayloadMatch(racedOrder, req.body);

        if (!payloadMatches) {
          return res.status(422).json({
            success: false,
            message: "Idempotency key reused with a different request payload.",
          });
        }
        return res.status(201).json({ success: true, order: racedOrder });
      }
    }
    logger.error("Order transaction failed", {
      error: err.message,
      storeId: req.storeId,
      userId: actor?._id,
      requestId: req.id,
    });
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  } finally {
    session.endSession();
  }
};

// @GET /api/orders (my orders in this store)
exports.getMyOrders = async (req, res, next) => {
  try {
    const { actor } = getOrderActor(req);
    const { page = 1, limit = 10 } = req.query;
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10) || 10));
    const skip = (pageNum - 1) * limitNum;

    const query = { store: req.storeId, user: actor._id };
    const [total, orders] = await Promise.all([
      Order.countDocuments(query),
      Order.find(query)
        .populate("items.product", "name image")
        .sort("-createdAt")
        .skip(skip)
        .limit(limitNum),
    ]);

    res.json({ success: true, orders, total, totalPages: Math.ceil(total / limitNum) });
  } catch (err) {
    next(err);
  }
};

// @GET /api/orders/:id
exports.getOrder = async (req, res, next) => {
  try {
    const order = await Order.findOne({ _id: req.params.id, store: req.storeId })
      .populate("items.product")
      .populate("user", "name email companyName")
      .populate("statusHistory.updatedBy", "name");

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    // Customers may view only their own orders within this store; store staff require orders:read
    const isStaff = Boolean(req.membership && req.actorRole === "staff");
    if (isStaff) {
      if (!hasMembershipPermission(req.membership, "orders:read")) {
        return res.status(403).json({
          success: false,
          message: "Missing required permission: orders:read",
          code: "INSUFFICIENT_PERMISSIONS",
        });
      }
    } else {
      const actorId = req.customer?._id || req.user?._id;
      const orderOwnerId = order.user?._id ? order.user._id.toString() : order.user?.toString();
      if (!actorId || orderOwnerId !== actorId.toString()) {
        return res.status(403).json({ success: false, message: "Not authorized" });
      }
    }

    const orderObj = order.toObject();
    orderObj.items = orderObj.items.map((item) => {
      if (!item.product) {
        item.product = { name: "[Product discontinued or removed]", isArchived: true };
      }
      return item;
    });

    res.json({ success: true, order: orderObj });
  } catch (err) {
    next(err);
  }
};

// @PUT /api/orders/:id/cancel
exports.cancelOrder = async (req, res, next) => {
  const { actor } = getOrderActor(req);
  let session;
  try {
    session = await mongoose.startSession();
  } catch (err) {
    logger.error("Failed to start session for cancelOrder", { error: err.message, requestId: req.id });
    return res.status(503).json({ success: false, message: "Service temporarily unavailable" });
  }

  try {
    let cancelledOrder;
    let isAlreadyCancelled = false;

    await session.withTransaction(async () => {
      const order = await Order.findOneAndUpdate(
        {
          _id: req.params.id,
          store: req.storeId,
          user: actor._id,
          status: { $in: ["Pending", "Confirmed"] },
        },
        {
          $set: {
            status: "Cancelled",
            cancelReason: req.body.reason || "Customer cancelled",
            cancelledAt: new Date(),
          },
          $push: {
            statusHistory: {
              status: "Cancelled",
              updatedBy: actor._id,
              notes: req.body.reason || "Customer cancelled",
              timestamp: new Date(),
            },
          },
        },
        { session, new: true }
      );

      if (!order) {
        const existing = await Order.findOne({
          _id: req.params.id,
          store: req.storeId,
          user: actor._id,
        }).session(session);
        if (!existing) {
          const error = new Error("Order not found");
          error.statusCode = 404;
          throw error;
        }

        if (existing.status === "Cancelled") {
          isAlreadyCancelled = true;
          cancelledOrder = existing;
          return;
        }

        const error = new Error("Cannot cancel at this stage");
        error.statusCode = 400;
        throw error;
      }

      cancelledOrder = order;

      await restoreOrderStock({
        order,
        storeId: req.storeId,
        actorId: actor._id,
        noteSuffix: "cancelled",
        session,
      });
    });

    if (isAlreadyCancelled) {
      return res.json({
        success: true,
        message: "Order is already cancelled",
        order: cancelledOrder,
      });
    }

    logger.info("Order successfully cancelled", {
      orderId: cancelledOrder._id,
      storeId: req.storeId,
      userId: actor._id,
      requestId: req.id,
    });

    res.json({ success: true, order: cancelledOrder });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  } finally {
    session.endSession();
  }
};

// ── Admin / Staff ────────────────────────────────────────────────

// @GET /api/admin/orders & /api/orders/admin/all
exports.getAllOrders = async (req, res, next) => {
  try {
    const { page = 1, limit = 20, status } = req.query;
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));
    const query = { store: req.storeId };
    if (status) query.status = status;

    const skip = (pageNum - 1) * limitNum;
    const [total, orders] = await Promise.all([
      Order.countDocuments(query),
      Order.find(query)
        .populate("user", "name email companyName")
        .populate("items.product", "name")
        .sort("-createdAt")
        .skip(skip)
        .limit(limitNum),
    ]);

    res.json({ success: true, orders, total, totalPages: Math.ceil(total / limitNum) });
  } catch (err) {
    next(err);
  }
};

// @PUT /api/admin/orders/:id/status & /api/orders/admin/:id/status
exports.updateOrderStatus = async (req, res, next) => {
  let session;
  try {
    session = await mongoose.startSession();
  } catch (err) {
    logger.error("Failed to start MongoDB session for updateOrderStatus", {
      error: err.message,
      requestId: req.id,
    });
    return res.status(503).json({
      success: false,
      message: "Order service temporarily unavailable. Please try again.",
    });
  }

  try {
    const { status, trackingNumber, notes, paymentStatus } = req.body;
    let updatedOrder;

    await session.withTransaction(async () => {
      const order = await Order.findOne({ _id: req.params.id, store: req.storeId }).session(session);

      if (!order) {
        const error = new Error("Order not found");
        error.statusCode = 404;
        throw error;
      }

      const prevStatus = order.status;

      if (status) {
        // Idempotent repeat cancellation on an already-cancelled order: never restore stock twice
        if (prevStatus === "Cancelled" && status === "Cancelled") {
          updatedOrder = order;
          return;
        }

        if (prevStatus === "Cancelled" && status !== "Cancelled") {
          const error = new Error(
            "Cannot change status of a cancelled order. A new order must be placed."
          );
          error.statusCode = 400;
          throw error;
        }

        if (prevStatus === "Delivered" && status !== "Delivered") {
          const error = new Error(
            status === "Cancelled"
              ? "Delivered orders cannot be cancelled."
              : "Cannot change status of a delivered order."
          );
          error.statusCode = 400;
          throw error;
        }

        if (status !== prevStatus) {
          const allowedTargets = ALLOWED_STATUS_TRANSITIONS[prevStatus];
          if (!allowedTargets || !allowedTargets.has(status)) {
            const error = new Error(`Invalid status transition from ${prevStatus} to ${status}`);
            error.statusCode = 400;
            throw error;
          }
        }
      }

      const updateSet = {};
      const updateOps = {};
      const isStatusTransition = Boolean(status && status !== prevStatus);

      if (isStatusTransition) {
        updateSet.status = status;
        if (status === "Delivered") {
          updateSet.deliveredAt = new Date();
          updateSet.paymentStatus = "Paid";
        }
        if (status === "Cancelled") {
          updateSet.cancelledAt = new Date();
          updateSet.cancelReason = notes || "Cancelled by admin";
        }
        updateOps.$push = {
          statusHistory: {
            status,
            updatedBy: req.user._id,
            notes: notes || `Status updated to ${status}`,
            timestamp: new Date(),
          },
        };
      }

      if (paymentStatus) {
        updateSet.paymentStatus = paymentStatus;
      }
      if (trackingNumber) {
        updateSet.trackingNumber = trackingNumber;
      }
      if (notes && !isStatusTransition) {
        updateSet.notes = notes;
      }

      if (Object.keys(updateSet).length === 0 && !updateOps.$push) {
        updatedOrder = order;
        return;
      }

      if (Object.keys(updateSet).length > 0) {
        updateOps.$set = updateSet;
      }

      // Atomic conditional state guard prevents concurrent double-cancellations from double-restoring stock
      const nextOrder = await Order.findOneAndUpdate(
        { _id: order._id, store: req.storeId, status: prevStatus },
        updateOps,
        { session, new: true }
      );

      if (!nextOrder) {
        const conflictError = new Error("Order status was modified concurrently. Please retry.");
        conflictError.statusCode = 409;
        throw conflictError;
      }

      if (isStatusTransition && status === "Cancelled" && prevStatus !== "Cancelled") {
        await restoreOrderStock({
          order: nextOrder,
          storeId: req.storeId,
          actorId: req.user._id,
          noteSuffix: "cancelled by admin",
          session,
        });
      }

      updatedOrder = nextOrder;
    });

    res.json({ success: true, order: updatedOrder });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  } finally {
    session.endSession();
  }
};
