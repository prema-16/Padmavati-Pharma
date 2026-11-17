const mongoose = require("mongoose");
const Order = require("../models/Order");
const Cart = require("../models/Cart");
const Product = require("../models/Product");
const InventoryLog = require("../models/InventoryLog");
const generateOrderNumber = require("../utils/generateOrderNumber");
const logger = require("../utils/logger");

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

  let createdOrder;
  const idempotencyKey = req.headers["idempotency-key"] || req.headers["Idempotency-Key"] || req.body.idempotencyKey;

  // Immediate crash recovery: check if an order with this key was already created
  if (idempotencyKey) {
    const existingOrder = await Order.findOne({ idempotencyKey, user: req.user._id });
    if (existingOrder) {
      logger.info("Early recovery of committed order matching idempotency key", {
        orderId: existingOrder._id,
        idempotencyKey,
        userId: req.user._id,
        requestId: req.id,
      });
      session.endSession();
      return res.status(201).json({ success: true, order: existingOrder });
    }
  }

  try {
    await session.withTransaction(async () => {
      // 1. Read cart within transaction
      const cart = await Cart.findOne({ user: req.user._id })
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

      // 2. Validate and atomically deduct stock for every product
      for (const item of cart.items) {
        if (!item.product) {
          const error = new Error("Cart contains an unavailable product");
          error.statusCode = 400;
          throw error;
        }

        const productId = item.product._id;
        const quantity = item.quantity;

        // Atomic conditional stock update — fails if stock is insufficient or product deactivated
        const updatedProduct = await Product.findOneAndUpdate(
          {
            _id: productId,
            stock: { $gte: quantity },
            isActive: true,
          },
          { $inc: { stock: -quantity } },
          { session, new: true, select: "name distributorPrice gstPercentage stock" }
        );

        if (!updatedProduct) {
          const error = new Error(`Insufficient stock or unavailable: ${item.product.name}`);
          error.statusCode = 400;
          throw error;
        }

        const price = updatedProduct.distributorPrice;
        const gst = (price * quantity * (updatedProduct.gstPercentage || 12)) / 100;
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

      const orderNumber = generateOrderNumber();

      // 3. Create the order within the session
      const [order] = await Order.create(
        [
          {
            user: req.user._id,
            orderNumber,
            idempotencyKey: idempotencyKey || undefined,
            items: orderItems,
            shippingAddress: req.body.shippingAddress,
            paymentMethod: req.body.paymentMethod || "COD",
            notes: req.body.notes,
            subtotal,
            gstAmount,
            shippingCost: 0,
            totalPrice: subtotal + gstAmount,
            statusHistory: [
              { status: "Pending", updatedBy: req.user._id, notes: "Order placed" },
            ],
          },
        ],
        { session }
      );

      createdOrder = order;

      // 4. Record InventoryLog entries for each item within the session
      for (const deduction of stockDeductions) {
        await InventoryLog.create(
          [
            {
              product: deduction.product,
              orderId: order._id,
              userId: req.user._id,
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
    });

    // 5. Clear cart outside the financial transaction (non-critical user convenience)
    await Cart.findOneAndUpdate({ user: req.user._id }, { items: [] }).catch((cartErr) => {
      logger.warn("Cart clear after order placement encountered error", {
        userId: req.user._id,
        error: cartErr.message,
        requestId: req.id,
      });
    });

    logger.info("Order successfully placed", {
      orderId: createdOrder._id,
      orderNumber: createdOrder.orderNumber,
      userId: req.user._id,
      requestId: req.id,
    });

    res.status(201).json({ success: true, order: createdOrder });
  } catch (err) {
    logger.error("Order transaction failed", {
      error: err.message,
      userId: req.user?._id,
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

// @GET /api/orders (my orders)
exports.getMyOrders = async (req, res, next) => {
  try {
    const { page = 1, limit = 10 } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const total = await Order.countDocuments({ user: req.user._id });
    const orders = await Order.find({ user: req.user._id })
      .populate("items.product", "name image")
      .sort("-createdAt")
      .skip(skip)
      .limit(parseInt(limit));
    res.json({ success: true, orders, total, totalPages: Math.ceil(total / parseInt(limit)) });
  } catch (err) {
    next(err);
  }
};

// @GET /api/orders/:id
exports.getOrder = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id)
      .populate("items.product")
      .populate("user", "name email companyName")
      .populate("statusHistory.updatedBy", "name");

    if (!order) return res.status(404).json({ success: false, message: "Order not found" });
    if (order.user._id.toString() !== req.user._id.toString() && req.user.role === "customer")
      return res.status(403).json({ success: false, message: "Not authorized" });

    // Handle historical orders where a product may have been soft-deleted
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
      // 1. Atomic status transition: only succeeds if current status is Pending or Confirmed
      const order = await Order.findOneAndUpdate(
        {
          _id: req.params.id,
          user: req.user._id,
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
              updatedBy: req.user._id,
              notes: req.body.reason || "Customer cancelled",
              timestamp: new Date(),
            },
          },
        },
        { session, new: true }
      );

      if (!order) {
        // Find existing state to provide accurate, safe response
        const existing = await Order.findOne({ _id: req.params.id, user: req.user._id }).session(session);
        if (!existing) {
          const error = new Error("Order not found");
          error.statusCode = 404;
          throw error;
        }

        if (existing.status === "Cancelled") {
          // Idempotent: already cancelled. Do NOT restore stock a second time!
          isAlreadyCancelled = true;
          cancelledOrder = existing;
          return;
        }

        const error = new Error("Cannot cancel at this stage");
        error.statusCode = 400;
        throw error;
      }

      cancelledOrder = order;

      // 2. Transition succeeded: restore stock for each item atomically and log
      for (const item of order.items) {
        const product = await Product.findByIdAndUpdate(
          item.product,
          { $inc: { stock: item.quantity } },
          { session, new: true }
        );

        if (product) {
          await InventoryLog.create(
            [
              {
                product: item.product,
                orderId: order._id,
                userId: req.user._id,
                source: "order_cancelled",
                delta: item.quantity,
                stockBefore: product.stock - item.quantity,
                stockAfter: product.stock,
                notes: `Order ${order.orderNumber} cancelled`,
              },
            ],
            { session }
          );
        }
      }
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
      userId: req.user._id,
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

// ── Admin ──────────────────────────────────────────────────────

// @GET /api/admin/orders
exports.getAllOrders = async (req, res, next) => {
  try {
    const { page = 1, limit = 20, status } = req.query;
    const query = status ? { status } : {};
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const total = await Order.countDocuments(query);
    const orders = await Order.find(query)
      .populate("user", "name email companyName")
      .populate("items.product", "name")
      .sort("-createdAt")
      .skip(skip)
      .limit(parseInt(limit));
    res.json({ success: true, orders, total, totalPages: Math.ceil(total / parseInt(limit)) });
  } catch (err) {
    next(err);
  }
};

// @PUT /api/admin/orders/:id
exports.updateOrderStatus = async (req, res, next) => {
  let session;
  try {
    session = await mongoose.startSession();
  } catch (err) {
    session = null;
  }

  try {
    const { status, trackingNumber, notes, paymentStatus } = req.body;
    let updatedOrder;

    const executeUpdate = async (sess) => {
      const orderQuery = Order.findById(req.params.id);
      if (sess) orderQuery.session(sess);
      const order = await orderQuery;

      if (!order) {
        const error = new Error("Order not found");
        error.statusCode = 404;
        throw error;
      }

      // Terminal state guard: cannot un-cancel a cancelled order without inventory drift
      if (order.status === "Cancelled" && status && status !== "Cancelled") {
        const error = new Error("Cannot change status of a cancelled order. A new order must be placed.");
        error.statusCode = 400;
        throw error;
      }

      if (status) {
        const prevStatus = order.status;

        // If transitioning to Cancelled from an active status, restore stock atomically
        if (status === "Cancelled" && prevStatus !== "Cancelled") {
          for (const item of order.items) {
            const product = await Product.findByIdAndUpdate(
              item.product,
              { $inc: { stock: item.quantity } },
              { session: sess || undefined, new: true }
            );

            if (product) {
              const logData = [
                {
                  product: item.product,
                  orderId: order._id,
                  userId: req.user._id,
                  source: "order_cancelled",
                  delta: item.quantity,
                  stockBefore: product.stock - item.quantity,
                  stockAfter: product.stock,
                  notes: `Order ${order.orderNumber} cancelled by admin`,
                },
              ];
              if (sess) {
                await InventoryLog.create(logData, { session: sess });
              } else {
                await InventoryLog.create(logData[0]);
              }
            }
          }
          order.cancelledAt = new Date();
          order.cancelReason = notes || "Cancelled by admin";
        }

        order.status = status;
        if (status === "Delivered") {
          order.deliveredAt = new Date();
          order.paymentStatus = "Paid";
        }
        order.statusHistory.push({
          status,
          updatedBy: req.user._id,
          notes: notes || `Status updated to ${status}`,
          timestamp: new Date(),
        });
      }

      if (paymentStatus) {
        order.paymentStatus = paymentStatus;
      }

      if (trackingNumber) order.trackingNumber = trackingNumber;
      if (notes && !status) order.notes = notes;

      await order.save({ session: sess || undefined });
      updatedOrder = order;
    };

    if (session) {
      await session.withTransaction(async () => {
        await executeUpdate(session);
      });
    } else {
      await executeUpdate(null);
    }

    res.json({ success: true, order: updatedOrder });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  } finally {
    if (session) {
      session.endSession();
    }
  }
};
