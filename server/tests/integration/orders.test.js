const request = require("supertest");
const app = require("../../index");
const User = require("../../models/User");
const Category = require("../../models/Category");
const Product = require("../../models/Product");
const Cart = require("../../models/Cart");
const Order = require("../../models/Order");
const InventoryLog = require("../../models/InventoryLog");
const IdempotencyKey = require("../../models/IdempotencyKey");
const hashPayload = require("../../utils/hashPayload");

describe("Order Integration, Concurrency & Crash Recovery Tests", () => {
  let customer1;
  let customer1Token;
  let customer2;
  let customer2Token;
  let adminUser;
  let adminToken;
  let category;
  let product;

  beforeEach(async () => {
    customer1 = await User.create({
      name: "Customer One",
      email: "cust1@test.com",
      password: "Password123!",
      role: "customer",
      isActive: true,
      tokenVersion: 0,
    });
    customer1Token = customer1.getSignedJwtToken();

    customer2 = await User.create({
      name: "Customer Two",
      email: "cust2@test.com",
      password: "Password123!",
      role: "customer",
      isActive: true,
      tokenVersion: 0,
    });
    customer2Token = customer2.getSignedJwtToken();

    adminUser = await User.create({
      name: "Admin User",
      email: "admin_orders@test.com",
      password: "Password123!",
      role: "owner",
      isActive: true,
      tokenVersion: 0,
    });
    adminToken = adminUser.getSignedJwtToken();

    category = await Category.create({
      name: "Tablets Category",
      isActive: true,
    });

    product = await Product.create({
      name: "Limited Stock Medicine",
      description: "Only 1 unit in inventory",
      category: category._id,
      manufacturer: "PharmaCorp",
      expiryDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
      mrp: 100,
      distributorPrice: 70,
      stock: 1, // Only 1 in stock!
      gstPercentage: 12,
      isActive: true,
    });
  });

  const validShipping = {
    street: "123 Main Road",
    city: "Mumbai",
    state: "Maharashtra",
    zipCode: "400001",
    country: "India",
  };

  it("should place order, deduct stock atomically, and write inventory log", async () => {
    // Add to cart
    await Cart.create({
      user: customer1._id,
      items: [{ product: product._id, quantity: 1 }],
    });

    const res = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${customer1Token}`)
      .send({
        shippingAddress: validShipping,
        paymentMethod: "COD",
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.order.orderNumber).toMatch(/^ORD-/);

    // Verify stock is deducted to 0
    const updatedProduct = await Product.findById(product._id);
    expect(updatedProduct.stock).toBe(0);

    // Verify InventoryLog was recorded
    const log = await InventoryLog.findOne({
      product: product._id,
      orderId: res.body.order._id,
      source: "order_placed",
    });
    expect(log).not.toBeNull();
    expect(log.delta).toBe(-1);
    expect(log.stockAfter).toBe(0);
  });

  it("CRITICAL CONCURRENCY: Two customers ordering the last available unit simultaneously", async () => {
    // Customer 1 has 1 in cart
    await Cart.create({
      user: customer1._id,
      items: [{ product: product._id, quantity: 1 }],
    });

    // Customer 2 also has 1 in cart
    await Cart.create({
      user: customer2._id,
      items: [{ product: product._id, quantity: 1 }],
    });

    // Both place orders concurrently
    const [res1, res2] = await Promise.all([
      request(app)
        .post("/api/orders")
        .set("Authorization", `Bearer ${customer1Token}`)
        .send({ shippingAddress: validShipping }),
      request(app)
        .post("/api/orders")
        .set("Authorization", `Bearer ${customer2Token}`)
        .send({ shippingAddress: validShipping }),
    ]);

    const statuses = [res1.status, res2.status].sort();

    // Exactly one must succeed (201) and exactly one must fail (400)
    expect(statuses).toEqual([201, 400]);

    // Stock must be exactly 0 (no overselling)
    const finalProduct = await Product.findById(product._id);
    expect(finalProduct.stock).toBe(0);

    // Exactly 1 order in database
    const orderCount = await Order.countDocuments();
    expect(orderCount).toBe(1);
  });

  it("IDEMPOTENCY: Replaying the same order request returns cached response", async () => {
    await Cart.create({
      user: customer1._id,
      items: [{ product: product._id, quantity: 1 }],
    });

    const idempotencyKey = "test-uuid-key-12345678";

    // First request
    const firstRes = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${customer1Token}`)
      .set("Idempotency-Key", idempotencyKey)
      .send({ shippingAddress: validShipping });
    expect(firstRes.status).toBe(201);
    const orderId = firstRes.body.order._id;

    // Second request with same key and same body
    const secondRes = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${customer1Token}`)
      .set("Idempotency-Key", idempotencyKey)
      .send({ shippingAddress: validShipping });

    // Must replay exact same response, not fail with duplicate key or create new order
    expect(secondRes.status).toBe(201);
    expect(secondRes.body.order._id).toBe(orderId);

    // Only one order was created
    const count = await Order.countDocuments();
    expect(count).toBe(1);
  });

  it("IDEMPOTENCY: Reusing key with different payload returns 422", async () => {
    await Cart.create({
      user: customer1._id,
      items: [{ product: product._id, quantity: 1 }],
    });

    const idempotencyKey = "test-uuid-key-reuse-mismatch";

    // First request
    await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${customer1Token}`)
      .set("Idempotency-Key", idempotencyKey)
      .send({ shippingAddress: validShipping, notes: "Original notes" });

    // Second request with same key but different body
    const diffRes = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${customer1Token}`)
      .set("Idempotency-Key", idempotencyKey)
      .send({ shippingAddress: validShipping, notes: "Different notes altered" });

    expect(diffRes.status).toBe(422);
    expect(diffRes.body.message).toMatch(/different request payload/i);
  });

  it("CRASH RECOVERY: If server crashed after transaction committed but before idempotency response recorded, retry recovers order", async () => {
    const crashKey = "test-crash-recovery-key-uuid";
    const payload = { shippingAddress: validShipping, notes: "Order before crash" };

    // Simulate scenario:
    // 1. Order was successfully created and committed with crashKey
    const committedOrder = await Order.create({
      user: customer1._id,
      orderNumber: "ORD-CRASH-TEST-001",
      idempotencyKey: crashKey,
      items: [{ product: product._id, quantity: 1, price: 70, gst: 8.4, total: 78.4 }],
      shippingAddress: validShipping,
      paymentMethod: "COD",
      totalPrice: 78.4,
      status: "Pending",
    });

    // 2. Server crashed before res.json finished, so IdempotencyKey is still in 'processing' state!
    await IdempotencyKey.create({
      key: crashKey,
      userId: customer1._id,
      operation: "POST:/api/orders",
      payloadHash: hashPayload(payload),
      status: "processing",
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    // 3. Client retries with same crashKey and payload
    const retryRes = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${customer1Token}`)
      .set("Idempotency-Key", crashKey)
      .send(payload);

    // Must recover the committed order with 201 without throwing error or duplicating
    expect(retryRes.status).toBe(201);
    expect(retryRes.body.order._id).toBe(committedOrder._id.toString());

    // Verify IdempotencyKey was promoted to 'completed'
    const updatedKey = await IdempotencyKey.findOne({ key: crashKey, userId: customer1._id });
    expect(updatedKey.status).toBe("completed");
    expect(updatedKey.statusCode).toBe(201);

    // Ensure total orders is still exactly 1
    const totalOrders = await Order.countDocuments();
    expect(totalOrders).toBe(1);
  });

  it("INVENTORY INTEGRITY: Admin setting order status to Cancelled restores stock and logs inventory", async () => {
    // 1. Create an active order with quantity 1 (product stock starts at 1, deduct to 0)
    product.stock = 0;
    await product.save();

    const orderToCancel = await Order.create({
      user: customer1._id,
      orderNumber: "ORD-ADMIN-CANCEL-001",
      items: [{ product: product._id, quantity: 1, price: 70, gst: 8.4, total: 78.4 }],
      shippingAddress: validShipping,
      paymentMethod: "COD",
      totalPrice: 78.4,
      status: "Confirmed",
    });

    // 2. Admin updates status to Cancelled
    const cancelRes = await request(app)
      .put(`/api/admin/orders/${orderToCancel._id}/status`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "Cancelled", notes: "Cancelled per customer phone request" });

    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.order.status).toBe("Cancelled");

    // 3. Verify stock restored back to 1
    const refreshedProduct = await Product.findById(product._id);
    expect(refreshedProduct.stock).toBe(1);

    // 4. Verify inventory log
    const cancelLog = await InventoryLog.findOne({
      orderId: orderToCancel._id,
      source: "order_cancelled",
    });
    expect(cancelLog).not.toBeNull();
    expect(cancelLog.delta).toBe(1);

    // 5. Repeated admin update to Cancelled does NOT restore stock a second time (idempotency)
    const repeatRes = await request(app)
      .put(`/api/admin/orders/${orderToCancel._id}/status`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "Cancelled", notes: "Repeat call" });

    expect(repeatRes.status).toBe(200);
    const productAfterRepeat = await Product.findById(product._id);
    expect(productAfterRepeat.stock).toBe(1); // Still 1!

    // 6. Attempting to change status of an already cancelled order returns 400
    const reactivateRes = await request(app)
      .put(`/api/admin/orders/${orderToCancel._id}/status`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "Confirmed" });

    expect(reactivateRes.status).toBe(400);
    expect(reactivateRes.body.message).toMatch(/cannot change status of a cancelled order/i);
  });

  it("IDEMPOTENCY: Passing idempotencyKey in request body is supported and idempotent", async () => {
    await Cart.create({
      user: customer1._id,
      items: [{ product: product._id, quantity: 1 }],
    });

    const bodyKey = "test-uuid-in-body-key-999";

    const firstRes = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${customer1Token}`)
      .send({ shippingAddress: validShipping, idempotencyKey: bodyKey });

    expect(firstRes.status).toBe(201);
    const orderId = firstRes.body.order._id;

    // Retry with same body key
    const secondRes = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${customer1Token}`)
      .send({ shippingAddress: validShipping, idempotencyKey: bodyKey });

    expect(secondRes.status).toBe(201);
    expect(secondRes.body.order._id).toBe(orderId);

    const totalOrders = await Order.countDocuments();
    expect(totalOrders).toBe(1);
  });
});
