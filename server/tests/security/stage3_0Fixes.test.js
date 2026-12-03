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
const loginThrottle = require("../../middleware/loginThrottle");
const { clearTenantCache } = require("../../utils/tenantResolution");

const validShipping = {
  companyName: "Nexa Care Pharmacy",
  contactPerson: "Rohan Mehta",
  phone: "9876500001",
  street: "42 MG Road",
  city: "Pune",
  state: "Maharashtra",
  zipCode: "411001",
  country: "India",
};

describe("Stage 3.0 — Commerce Idempotency, Status & Checkout Security Suite", () => {
  let owner;
  let restrictedStaff;
  let store;
  let otherStore;
  let category;
  let product;
  let customer1;
  let customer2;
  let ownerToken;
  let restrictedStaffToken;
  let customer1Token;
  let customer2Token;

  beforeEach(async () => {
    loginThrottle.resetAll();
    clearTenantCache();

    owner = await User.create({
      name: "Stage3 Owner",
      email: "owner.stage3@veyora.test",
      password: "Password123!",
      role: "owner",
      isEmailVerified: true,
      isActive: true,
    });

    restrictedStaff = await User.create({
      name: "Catalog Only Staff",
      email: "catalog.stage3@veyora.test",
      password: "Password123!",
      role: "staff",
      isEmailVerified: true,
      isActive: true,
    });

    store = await Store.create({
      name: "Stage3 Pharmacy",
      slug: "stage3-pharmacy",
      drugLicenseNumber: "DL-STG3-01",
      owner: owner._id,
      contact: { email: "store@stage3.test", phone: "9000000001" },
      address: { street: "1 Main St", city: "Pune", state: "MH", zipCode: "411001" },
      status: "active",
    });

    otherStore = await Store.create({
      name: "Stage3 Other Pharmacy",
      slug: "stage3-other-pharmacy",
      drugLicenseNumber: "DL-STG3-02",
      owner: owner._id,
      contact: { email: "other@stage3.test", phone: "9000000002" },
      address: { street: "2 Main St", city: "Mumbai", state: "MH", zipCode: "400001" },
      status: "active",
    });

    await StoreMembership.create({
      store: store._id,
      user: owner._id,
      role: "owner",
      status: "active",
    });

    await StoreMembership.create({
      store: store._id,
      user: restrictedStaff._id,
      role: "staff",
      permissions: ["catalog:read"],
      status: "active",
    });

    ownerToken = jwt.sign(
      { id: owner._id, type: "staff", tokenVersion: 0 },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );
    restrictedStaffToken = jwt.sign(
      { id: restrictedStaff._id, type: "staff", tokenVersion: 0 },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    customer1 = await CustomerAccount.create({
      store: store._id,
      name: "Buyer One",
      email: "buyer1@stage3.test",
      password: "Password123!",
      isActive: true,
      tokenVersion: 0,
    });
    customer2 = await CustomerAccount.create({
      store: store._id,
      name: "Buyer Two",
      email: "buyer2@stage3.test",
      password: "Password123!",
      isActive: true,
      tokenVersion: 0,
    });

    customer1Token = customer1.getSignedCustomerJwtToken();
    customer2Token = customer2.getSignedCustomerJwtToken();

    category = await Category.create({
      store: store._id,
      name: "General Tablets",
      isActive: true,
    });

    product = await Product.create({
      store: store._id,
      name: "Paracetamol 650mg",
      description: "Fever & analgesic tablets",
      category: category._id,
      manufacturer: "Veyora Labs",
      expiryDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
      mrp: 120,
      distributorPrice: 80,
      gstPercentage: 12,
      stock: 20,
      isActive: true,
    });
  });

  describe("Task 2A — Tenant + Customer Order Idempotency", () => {
    it("allows two different buyers in the SAME store to submit the same Idempotency-Key without collision", async () => {
      await Cart.create([
        {
          store: store._id,
          user: customer1._id,
          userModel: "CustomerAccount",
          items: [{ product: product._id, quantity: 2 }],
        },
        {
          store: store._id,
          user: customer2._id,
          userModel: "CustomerAccount",
          items: [{ product: product._id, quantity: 3 }],
        },
      ]);

      const sharedKey = "checkout-attempt-001";

      const [res1, res2] = await Promise.all([
        request(app)
          .post("/api/orders")
          .set("X-Store-Slug", store.slug)
          .set("Authorization", `Bearer ${customer1Token}`)
          .set("Idempotency-Key", sharedKey)
          .send({ shippingAddress: validShipping, paymentMethod: "COD" }),
        request(app)
          .post("/api/orders")
          .set("X-Store-Slug", store.slug)
          .set("Authorization", `Bearer ${customer2Token}`)
          .set("Idempotency-Key", sharedKey)
          .send({ shippingAddress: validShipping, paymentMethod: "COD" }),
      ]);

      expect(res1.status).toBe(201);
      expect(res2.status).toBe(201);
      expect(res1.body.order._id).not.toBe(res2.body.order._id);
      expect(res1.body.order.user.toString()).toBe(customer1._id.toString());
      expect(res2.body.order.user.toString()).toBe(customer2._id.toString());

      const updatedProduct = await Product.findById(product._id);
      expect(updatedProduct.stock).toBe(15);
    });

    it("enforces payload matching on permanent Order recovery even after 24h IdempotencyKey expiry (hash and legacy orders)", async () => {
      await Cart.create({
        store: store._id,
        user: customer1._id,
        userModel: "CustomerAccount",
        items: [{ product: product._id, quantity: 2 }],
      });

      const key = "post-ttl-recovery-key";
      const createRes = await request(app)
        .post("/api/orders")
        .set("X-Store-Slug", store.slug)
        .set("Authorization", `Bearer ${customer1Token}`)
        .set("Idempotency-Key", key)
        .send({ shippingAddress: validShipping, paymentMethod: "COD", notes: "Original note" });

      expect(createRes.status).toBe(201);
      expect(createRes.body.order.idempotencyPayloadHash).toBeDefined();

      // Verify IdempotencyKey was already marked completed before response returned
      const storedKey = await IdempotencyKey.findOne({ store: store._id, key, userId: customer1._id });
      expect(storedKey).not.toBeNull();
      expect(storedKey.status).toBe("completed");
      expect(storedKey.statusCode).toBe(201);

      // Simulate 24h TTL expiration deleting the IdempotencyKey document
      await IdempotencyKey.deleteMany({ store: store._id, key, userId: customer1._id });

      // Put an item back in cart so a bypass bug would mistakenly create a 2nd order
      await Cart.findOneAndUpdate(
        { store: store._id, user: customer1._id },
        { items: [{ product: product._id, quantity: 1 }] },
        { upsert: true }
      );

      // Same customer + same key + DIFFERENT payload after TTL expiry MUST return 422
      const mismatchRes = await request(app)
        .post("/api/orders")
        .set("X-Store-Slug", store.slug)
        .set("Authorization", `Bearer ${customer1Token}`)
        .set("Idempotency-Key", key)
        .send({
          shippingAddress: { ...validShipping, street: "99 Tampered Ave" },
          paymentMethod: "COD",
          notes: "Original note",
        });

      expect(mismatchRes.status).toBe(422);
      expect(mismatchRes.body.message).toMatch(/different request payload/i);

      // Same customer + same key + ORIGINAL payload replays the original order 201
      const replayRes = await request(app)
        .post("/api/orders")
        .set("X-Store-Slug", store.slug)
        .set("Authorization", `Bearer ${customer1Token}`)
        .set("Idempotency-Key", key)
        .send({ shippingAddress: validShipping, paymentMethod: "COD", notes: "Original note" });

      expect(replayRes.status).toBe(201);
      expect(replayRes.body.order._id).toBe(createRes.body.order._id);
      expect(await Order.countDocuments({ store: store._id, user: customer1._id })).toBe(1);
      expect((await Product.findById(product._id)).stock).toBe(18);

      // Legacy pre-Stage-3.0 order without idempotencyPayloadHash also rejects payload mismatch after TTL expiry
      await Order.create({
        store: store._id,
        user: customer2._id,
        userModel: "CustomerAccount",
        orderNumber: "ORD-LEGACY-NOHASH",
        items: [{ product: product._id, quantity: 1, price: 80, gst: 9.6, total: 89.6 }],
        shippingAddress: validShipping,
        paymentMethod: "COD",
        totalPrice: 89.6,
        idempotencyKey: "legacy-ttl-expired-key",
      });

      const legacyMismatch = await request(app)
        .post("/api/orders")
        .set("X-Store-Slug", store.slug)
        .set("Authorization", `Bearer ${customer2Token}`)
        .set("Idempotency-Key", "legacy-ttl-expired-key")
        .send({
          shippingAddress: validShipping,
          paymentMethod: "Bank Transfer",
        });

      expect(legacyMismatch.status).toBe(422);
    });

    it("rejects malformed or oversized Idempotency-Key safely with 400", async () => {
      const res = await request(app)
        .post("/api/orders")
        .set("X-Store-Slug", store.slug)
        .set("Authorization", `Bearer ${customer1Token}`)
        .set("Idempotency-Key", "a".repeat(300))
        .send({ shippingAddress: validShipping, paymentMethod: "COD" });

      expect(res.status).toBe(400);
    });
  });

  describe("Task 2B — Order Status Transitions & Atomic Stock Restoration", () => {
    it("blocks Delivered -> Cancelled through both admin updateOrderStatus and customer cancelOrder without touching stock", async () => {
      await Cart.create({
        store: store._id,
        user: customer1._id,
        userModel: "CustomerAccount",
        items: [{ product: product._id, quantity: 4 }],
      });

      const orderRes = await request(app)
        .post("/api/orders")
        .set("X-Store-Slug", store.slug)
        .set("Authorization", `Bearer ${customer1Token}`)
        .send({ shippingAddress: validShipping, paymentMethod: "COD" });
      expect(orderRes.status).toBe(201);
      const orderId = orderRes.body.order._id;

      // Advance Pending -> Confirmed -> Packed -> Shipped -> Delivered
      for (const nextStatus of ["Confirmed", "Packed", "Shipped", "Delivered"]) {
        const res = await request(app)
          .put(`/api/admin/orders/${orderId}/status`)
          .set("X-Store-Slug", store.slug)
          .set("Authorization", `Bearer ${ownerToken}`)
          .send({ status: nextStatus });
        expect(res.status).toBe(200);
        expect(res.body.order.status).toBe(nextStatus);
      }

      // Admin cannot transition Delivered -> Cancelled or any earlier status
      const adminCancelDelivered = await request(app)
        .put(`/api/admin/orders/${orderId}/status`)
        .set("X-Store-Slug", store.slug)
        .set("Authorization", `Bearer ${ownerToken}`)
        .send({ status: "Cancelled", notes: "Attempted refund cancel" });
      expect(adminCancelDelivered.status).toBe(400);
      expect(adminCancelDelivered.body.message).toMatch(/delivered orders cannot be cancelled/i);

      const adminRevertDelivered = await request(app)
        .put(`/api/admin/orders/${orderId}/status`)
        .set("X-Store-Slug", store.slug)
        .set("Authorization", `Bearer ${ownerToken}`)
        .send({ status: "Pending" });
      expect(adminRevertDelivered.status).toBe(400);

      // Customer cannot cancel Delivered order
      const customerCancelDelivered = await request(app)
        .put(`/api/orders/${orderId}/cancel`)
        .set("X-Store-Slug", store.slug)
        .set("Authorization", `Bearer ${customer1Token}`)
        .send({ reason: "Customer late cancel" });
      expect(customerCancelDelivered.status).toBe(400);

      const finalOrder = await Order.findById(orderId);
      expect(finalOrder.status).toBe("Delivered");
      expect((await Product.findById(product._id)).stock).toBe(16);
      expect(await InventoryLog.countDocuments({ orderId, source: "order_cancelled" })).toBe(0);
    });

    it("blocks invalid backward status transitions while permitting same-status metadata updates", async () => {
      const order = await Order.create({
        store: store._id,
        user: customer1._id,
        userModel: "CustomerAccount",
        orderNumber: "ORD-BACKWARD-01",
        items: [{ product: product._id, quantity: 1, price: 80, gst: 9.6, total: 89.6 }],
        shippingAddress: validShipping,
        paymentMethod: "COD",
        totalPrice: 89.6,
        status: "Shipped",
      });

      for (const invalidTarget of ["Pending", "Confirmed", "Packed"]) {
        const res = await request(app)
          .put(`/api/admin/orders/${order._id}/status`)
          .set("X-Store-Slug", store.slug)
          .set("Authorization", `Bearer ${ownerToken}`)
          .send({ status: invalidTarget });
        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/invalid status transition/i);
      }

      // Same-status metadata update (trackingNumber + paymentStatus) succeeds cleanly
      const metaRes = await request(app)
        .put(`/api/admin/orders/${order._id}/status`)
        .set("X-Store-Slug", store.slug)
        .set("Authorization", `Bearer ${ownerToken}`)
        .send({
          status: "Shipped",
          trackingNumber: "TRK-998877",
          paymentStatus: "Paid",
          notes: "Updated courier tracking",
        });
      expect(metaRes.status).toBe(200);
      expect(metaRes.body.order.status).toBe("Shipped");
      expect(metaRes.body.order.trackingNumber).toBe("TRK-998877");
      expect(metaRes.body.order.paymentStatus).toBe("Paid");
    });

    it("concurrent admin cancellations never double-restore product stock", async () => {
      await Product.findByIdAndUpdate(product._id, { stock: 15 });
      const order = await Order.create({
        store: store._id,
        user: customer1._id,
        userModel: "CustomerAccount",
        orderNumber: "ORD-RACE-CANCEL-01",
        items: [{ product: product._id, quantity: 5, price: 80, gst: 9.6, total: 448 }],
        shippingAddress: validShipping,
        paymentMethod: "COD",
        totalPrice: 448,
        status: "Confirmed",
      });

      const [r1, r2, r3] = await Promise.all([
        request(app)
          .put(`/api/admin/orders/${order._id}/status`)
          .set("X-Store-Slug", store.slug)
          .set("Authorization", `Bearer ${ownerToken}`)
          .send({ status: "Cancelled", notes: "Cancel #1" }),
        request(app)
          .put(`/api/admin/orders/${order._id}/status`)
          .set("X-Store-Slug", store.slug)
          .set("Authorization", `Bearer ${ownerToken}`)
          .send({ status: "Cancelled", notes: "Cancel #2" }),
        request(app)
          .put(`/api/admin/orders/${order._id}/status`)
          .set("X-Store-Slug", store.slug)
          .set("Authorization", `Bearer ${ownerToken}`)
          .send({ status: "Cancelled", notes: "Cancel #3" }),
      ]);

      expect([200, 409]).toContain(r1.status);
      expect([200, 409]).toContain(r2.status);
      expect([200, 409]).toContain(r3.status);
      expect([r1.status, r2.status, r3.status]).toContain(200);

      // Product stock must increase by +5 ONCE (15 -> 20, NEVER 25 or 30)
      expect((await Product.findById(product._id)).stock).toBe(20);
      expect(await InventoryLog.countDocuments({ orderId: order._id, source: "order_cancelled" })).toBe(1);
    });
  });

  describe("Task 3 — Cart Stale Cleanup, Transactional Cart Clear & Input Hardening", () => {
    it("cleans deleted/deactivated items on getCart safely without 500 crashes across cart mutations", async () => {
      const discontinued = await Product.create({
        store: store._id,
        name: "Discontinued Drops",
        description: "Inactive soon",
        category: category._id,
        manufacturer: "Veyora Labs",
        expiryDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
        mrp: 50,
        distributorPrice: 40,
        stock: 10,
        isActive: false,
      });

      const toDelete = await Product.create({
        store: store._id,
        name: "Deleted Syrup",
        description: "Will be deleted",
        category: category._id,
        manufacturer: "Veyora Labs",
        expiryDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
        mrp: 50,
        distributorPrice: 40,
        stock: 10,
        isActive: true,
      });

      await Cart.create({
        store: store._id,
        user: customer1._id,
        userModel: "CustomerAccount",
        items: [
          { product: product._id, quantity: 2 },
          { product: discontinued._id, quantity: 1 },
          { product: toDelete._id, quantity: 1 },
        ],
      });

      await Product.deleteOne({ _id: toDelete._id });

      // Mutating cart when a deleted product ref exists must NOT throw 500 TypeError
      const updateRes = await request(app)
        .put("/api/cart/update")
        .set("X-Store-Slug", store.slug)
        .set("Authorization", `Bearer ${customer1Token}`)
        .send({ productId: product._id.toString(), quantity: 3 });
      expect(updateRes.status).toBe(200);

      // Re-insert broken ref + inactive ref and test remove + getCart archive cleanup
      await Cart.findOneAndUpdate(
        { store: store._id, user: customer1._id },
        {
          items: [
            { product: product._id, quantity: 2 },
            { product: discontinued._id, quantity: 1 },
            { product: toDelete._id, quantity: 1 },
          ],
        }
      );

      const getCartRes = await request(app)
        .get("/api/cart")
        .set("X-Store-Slug", store.slug)
        .set("Authorization", `Bearer ${customer1Token}`);

      expect(getCartRes.status).toBe(200);
      expect(getCartRes.body.cart.items).toHaveLength(1);
      expect(getCartRes.body.cart.staleItems).toHaveLength(2);
      expect(getCartRes.body.cart.archivedItems.length).toBeGreaterThanOrEqual(2);

      // DB cart.items now only contains active items, so checkout succeeds cleanly!
      const checkoutRes = await request(app)
        .post("/api/orders")
        .set("X-Store-Slug", store.slug)
        .set("Authorization", `Bearer ${customer1Token}`)
        .send({ shippingAddress: validShipping, paymentMethod: "COD" });

      expect(checkoutRes.status).toBe(201);
      expect(checkoutRes.body.order.items).toHaveLength(1);

      const clearedCart = await Cart.findOne({ store: store._id, user: customer1._id });
      expect(clearedCart.items).toHaveLength(0);
    });

    it("ignores spoofed financial/status fields on POST /api/orders and enforces staff RBAC + validation", async () => {
      await Cart.create({
        store: store._id,
        user: customer1._id,
        userModel: "CustomerAccount",
        items: [{ product: product._id, quantity: 2 }],
      });

      const orderRes = await request(app)
        .post("/api/orders")
        .set("X-Store-Slug", store.slug)
        .set("Authorization", `Bearer ${customer1Token}`)
        .send({
          shippingAddress: { ...validShipping, adminOverride: true, discount: 9999 },
          paymentMethod: "COD",
          totalPrice: 1,
          subtotal: 1,
          gstAmount: 0,
          shippingCost: -100,
          status: "Delivered",
          paymentStatus: "Paid",
          items: [],
          notes: "  Verified delivery note  ",
        });

      expect(orderRes.status).toBe(201);
      expect(orderRes.body.order.subtotal).toBe(160); // 2 * 80
      expect(orderRes.body.order.gstAmount).toBeCloseTo(19.2, 2); // 12% of 160
      expect(orderRes.body.order.totalPrice).toBeCloseTo(179.2, 2);
      expect(orderRes.body.order.shippingCost).toBe(0);
      expect(orderRes.body.order.status).toBe("Pending");
      expect(orderRes.body.order.paymentStatus).toBe("Pending");
      expect(orderRes.body.order.notes).toBe("Verified delivery note");
      expect(orderRes.body.order.shippingAddress.adminOverride).toBeUndefined();

      // Invalid paymentStatus on updateOrderStatus rejected cleanly
      const badPayRes = await request(app)
        .put(`/api/admin/orders/${orderRes.body.order._id}/status`)
        .set("X-Store-Slug", store.slug)
        .set("Authorization", `Bearer ${ownerToken}`)
        .send({ status: "Confirmed", paymentStatus: "Compromised" });
      expect(badPayRes.status).toBe(422);

      // Staff without orders:read or orders:manage denied cleanly
      const [readDenied, manageDenied, singleDenied] = await Promise.all([
        request(app).get("/api/admin/orders").set("X-Store-Slug", store.slug).set("Authorization", `Bearer ${restrictedStaffToken}`),
        request(app).put(`/api/admin/orders/${orderRes.body.order._id}/status`).set("X-Store-Slug", store.slug).set("Authorization", `Bearer ${restrictedStaffToken}`).send({ status: "Confirmed" }),
        request(app).get(`/api/orders/${orderRes.body.order._id}`).set("X-Store-Slug", store.slug).set("Authorization", `Bearer ${restrictedStaffToken}`),
      ]);

      expect(readDenied.status).toBe(403);
      expect(manageDenied.status).toBe(403);
      expect(singleDenied.status).toBe(403);

      // Cross-tenant access with valid owner token under wrong tenant slug denied cleanly
      const crossOrderRead = await request(app)
        .get(`/api/orders/${orderRes.body.order._id}`)
        .set("X-Store-Slug", otherStore.slug)
        .set("Authorization", `Bearer ${ownerToken}`);
      expect([403, 404]).toContain(crossOrderRead.status);
    });
  });
});
