const request = require("supertest");
const jwt = require("jsonwebtoken");
const app = require("../../index");
const User = require("../../models/User");
const Store = require("../../models/Store");
const StoreMembership = require("../../models/StoreMembership");
const CustomerAccount = require("../../models/CustomerAccount");
const Category = require("../../models/Category");
const Product = require("../../models/Product");
const Cart = require("../../models/Cart");
const Order = require("../../models/Order");
const InventoryLog = require("../../models/InventoryLog");
const IdempotencyKey = require("../../models/IdempotencyKey");
const hashPayload = require("../../utils/hashPayload");

describe("Order Integration, Concurrency & Crash Recovery Tests", () => {
  let store;
  let customer1;
  let customer1Token;
  let customer2;
  let customer2Token;
  let adminUser;
  let adminToken;
  let category;
  let product;

  beforeEach(async () => {
    adminUser = await User.create({
      name: "Admin User",
      email: "admin_orders@test.com",
      password: "Password123!",
      role: "owner",
      isActive: true,
      tokenVersion: 0,
    });

    store = await Store.create({
      name: "Test Orders Store",
      slug: "test-orders-store",
      drugLicenseNumber: "DL-ORD-001",
      owner: adminUser._id,
      contact: { email: "orders@store.test", phone: "9876543210" },
      address: { street: "1 Order St", city: "Mumbai", state: "MH", zipCode: "400001" },
      status: "active",
    });

    await StoreMembership.create({
      store: store._id,
      user: adminUser._id,
      role: "owner",
      status: "active",
    });

    adminToken = jwt.sign(
      { id: adminUser._id, type: "staff", tokenVersion: 0 },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    customer1 = await CustomerAccount.create({
      store: store._id,
      name: "Customer One",
      email: "cust1@test.com",
      password: "Password123!",
      isActive: true,
      tokenVersion: 0,
    });
    customer1Token = customer1.getSignedCustomerJwtToken();

    customer2 = await CustomerAccount.create({
      store: store._id,
      name: "Customer Two",
      email: "cust2@test.com",
      password: "Password123!",
      isActive: true,
      tokenVersion: 0,
    });
    customer2Token = customer2.getSignedCustomerJwtToken();

    category = await Category.create({
      store: store._id,
      name: "Tablets Category",
      isActive: true,
    });

    product = await Product.create({
      store: store._id,
      name: "Limited Stock Medicine",
      description: "Only 1 unit in inventory",
      category: category._id,
      manufacturer: "PharmaCorp",
      expiryDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
      mrp: 100,
      distributorPrice: 70,
      stock: 1,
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
    await Cart.create({
      store: store._id,
      user: customer1._id,
      userModel: "CustomerAccount",
      items: [{ product: product._id, quantity: 1 }],
    });

    const res = await request(app)
      .post("/api/orders")
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${customer1Token}`)
      .send({
        shippingAddress: validShipping,
        paymentMethod: "COD",
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.order.orderNumber).toMatch(/^ORD-/);

    const updatedProduct = await Product.findById(product._id);
    expect(updatedProduct.stock).toBe(0);

    const log = await InventoryLog.findOne({
      store: store._id,
      product: product._id,
      orderId: res.body.order._id,
      source: "order_placed",
    });
    expect(log).not.toBeNull();
    expect(log.delta).toBe(-1);
    expect(log.stockAfter).toBe(0);
  });

  it("CRITICAL CONCURRENCY: Two customers ordering the last available unit simultaneously", async () => {
    await Cart.create({
      store: store._id,
      user: customer1._id,
      userModel: "CustomerAccount",
      items: [{ product: product._id, quantity: 1 }],
    });

    await Cart.create({
      store: store._id,
      user: customer2._id,
      userModel: "CustomerAccount",
      items: [{ product: product._id, quantity: 1 }],
    });

    const [res1, res2] = await Promise.all([
      request(app)
        .post("/api/orders")
        .set("X-Store-Slug", store.slug)
        .set("Authorization", `Bearer ${customer1Token}`)
        .send({ shippingAddress: validShipping }),
      request(app)
        .post("/api/orders")
        .set("X-Store-Slug", store.slug)
        .set("Authorization", `Bearer ${customer2Token}`)
        .send({ shippingAddress: validShipping }),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([201, 400]);

    const finalProduct = await Product.findById(product._id);
    expect(finalProduct.stock).toBe(0);

    const orderCount = await Order.countDocuments({ store: store._id });
    expect(orderCount).toBe(1);
  });

  it("IDEMPOTENCY: Replaying the same order request returns cached response", async () => {
    await Cart.create({
      store: store._id,
      user: customer1._id,
      userModel: "CustomerAccount",
      items: [{ product: product._id, quantity: 1 }],
    });

    const idempotencyKey = "test-uuid-key-12345678";

    const firstRes = await request(app)
      .post("/api/orders")
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${customer1Token}`)
      .set("Idempotency-Key", idempotencyKey)
      .send({ shippingAddress: validShipping });
    expect(firstRes.status).toBe(201);
    const orderId = firstRes.body.order._id;

    const secondRes = await request(app)
      .post("/api/orders")
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${customer1Token}`)
      .set("Idempotency-Key", idempotencyKey)
      .send({ shippingAddress: validShipping });

    expect(secondRes.status).toBe(201);
    expect(secondRes.body.order._id).toBe(orderId);

    const count = await Order.countDocuments({ store: store._id });
    expect(count).toBe(1);
  });

  it("IDEMPOTENCY: Reusing key with different payload returns 422", async () => {
    await Cart.create({
      store: store._id,
      user: customer1._id,
      userModel: "CustomerAccount",
      items: [{ product: product._id, quantity: 1 }],
    });

    const idempotencyKey = "test-uuid-key-reuse-mismatch";

    await request(app)
      .post("/api/orders")
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${customer1Token}`)
      .set("Idempotency-Key", idempotencyKey)
      .send({ shippingAddress: validShipping, notes: "Original notes" });

    const diffRes = await request(app)
      .post("/api/orders")
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${customer1Token}`)
      .set("Idempotency-Key", idempotencyKey)
      .send({ shippingAddress: validShipping, notes: "Different notes altered" });

    expect(diffRes.status).toBe(422);
    expect(diffRes.body.message).toMatch(/different request payload/i);
  });

  it("CRASH RECOVERY: If server crashed after transaction committed but before idempotency response recorded, retry recovers order", async () => {
    const crashKey = "test-crash-recovery-key-uuid";
    const payload = { shippingAddress: validShipping, notes: "Order before crash" };

    const committedOrder = await Order.create({
      store: store._id,
      user: customer1._id,
      userModel: "CustomerAccount",
      orderNumber: "ORD-CRASH-TEST-001",
      idempotencyKey: crashKey,
      items: [{ product: product._id, quantity: 1, price: 70, gst: 8.4, total: 78.4 }],
      shippingAddress: validShipping,
      paymentMethod: "COD",
      totalPrice: 78.4,
      status: "Pending",
    });

    await IdempotencyKey.create({
      store: store._id,
      key: crashKey,
      userId: customer1._id,
      operation: "POST:/api/orders",
      payloadHash: hashPayload(payload),
      status: "processing",
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    const retryRes = await request(app)
      .post("/api/orders")
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${customer1Token}`)
      .set("Idempotency-Key", crashKey)
      .send(payload);

    expect(retryRes.status).toBe(201);
    expect(retryRes.body.order._id).toBe(committedOrder._id.toString());

    const updatedKey = await IdempotencyKey.findOne({ store: store._id, key: crashKey, userId: customer1._id });
    expect(updatedKey.status).toBe("completed");
    expect(updatedKey.statusCode).toBe(201);

    const totalOrders = await Order.countDocuments({ store: store._id });
    expect(totalOrders).toBe(1);
  });

  it("INVENTORY INTEGRITY: Admin setting order status to Cancelled restores stock and logs inventory", async () => {
    product.stock = 0;
    await product.save();

    const orderToCancel = await Order.create({
      store: store._id,
      user: customer1._id,
      userModel: "CustomerAccount",
      orderNumber: "ORD-ADMIN-CANCEL-001",
      items: [{ product: product._id, quantity: 1, price: 70, gst: 8.4, total: 78.4 }],
      shippingAddress: validShipping,
      paymentMethod: "COD",
      totalPrice: 78.4,
      status: "Confirmed",
    });

    const cancelRes = await request(app)
      .put(`/api/admin/orders/${orderToCancel._id}/status`)
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "Cancelled", notes: "Cancelled per customer phone request" });

    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.order.status).toBe("Cancelled");

    const refreshedProduct = await Product.findById(product._id);
    expect(refreshedProduct.stock).toBe(1);

    const cancelLog = await InventoryLog.findOne({
      store: store._id,
      orderId: orderToCancel._id,
      source: "order_cancelled",
    });
    expect(cancelLog).not.toBeNull();
    expect(cancelLog.delta).toBe(1);

    const repeatRes = await request(app)
      .put(`/api/admin/orders/${orderToCancel._id}/status`)
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "Cancelled", notes: "Repeat call" });

    expect(repeatRes.status).toBe(200);
    const productAfterRepeat = await Product.findById(product._id);
    expect(productAfterRepeat.stock).toBe(1);

    const reactivateRes = await request(app)
      .put(`/api/admin/orders/${orderToCancel._id}/status`)
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "Confirmed" });

    expect(reactivateRes.status).toBe(400);
    expect(reactivateRes.body.message).toMatch(/cannot change status of a cancelled order/i);
  });

  it("IDEMPOTENCY: Passing idempotencyKey in request body is supported and idempotent", async () => {
    await Cart.create({
      store: store._id,
      user: customer1._id,
      userModel: "CustomerAccount",
      items: [{ product: product._id, quantity: 1 }],
    });

    const bodyKey = "test-uuid-in-body-key-999";

    const firstRes = await request(app)
      .post("/api/orders")
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${customer1Token}`)
      .send({ shippingAddress: validShipping, idempotencyKey: bodyKey });

    expect(firstRes.status).toBe(201);
    const orderId = firstRes.body.order._id;

    const secondRes = await request(app)
      .post("/api/orders")
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${customer1Token}`)
      .send({ shippingAddress: validShipping, idempotencyKey: bodyKey });

    expect(secondRes.status).toBe(201);
    expect(secondRes.body.order._id).toBe(orderId);

    const totalOrders = await Order.countDocuments({ store: store._id });
    expect(totalOrders).toBe(1);
  });
});
