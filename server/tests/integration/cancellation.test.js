const request = require("supertest");
const app = require("../../index");
const User = require("../../models/User");
const Category = require("../../models/Category");
const Product = require("../../models/Product");
const Order = require("../../models/Order");
const InventoryLog = require("../../models/InventoryLog");

describe("Order Cancellation & Stock Restoration Tests", () => {
  let customer;
  let customerToken;
  let otherCustomer;
  let otherCustomerToken;
  let product;
  let order;

  beforeEach(async () => {
    customer = await User.create({
      name: "Cancel Cust",
      email: "cancel@test.com",
      password: "Password123!",
      role: "customer",
      isActive: true,
      tokenVersion: 0,
    });
    customerToken = customer.getSignedJwtToken();

    otherCustomer = await User.create({
      name: "Other Cust",
      email: "other@test.com",
      password: "Password123!",
      role: "customer",
      isActive: true,
      tokenVersion: 0,
    });
    otherCustomerToken = otherCustomer.getSignedJwtToken();

    const category = await Category.create({ name: "General", isActive: true });

    product = await Product.create({
      name: "Restore Medicine",
      description: "Stock restoration test item",
      category: category._id,
      manufacturer: "PharmaCorp",
      expiryDate: new Date(Date.now() + 100000),
      mrp: 100,
      distributorPrice: 60,
      stock: 10,
      isActive: true,
    });

    order = await Order.create({
      user: customer._id,
      orderNumber: "ORD-TEST-001",
      items: [
        {
          product: product._id,
          quantity: 2,
          price: 60,
          gst: 7.2,
          total: 127.2,
        },
      ],
      shippingAddress: {
        street: "Street 1",
        city: "City",
        state: "State",
        zipCode: "12345",
      },
      paymentMethod: "COD",
      totalPrice: 127.2,
      status: "Pending",
    });
  });

  it("should cancel pending order, restore stock, and write inventory log", async () => {
    const res = await request(app)
      .put(`/api/orders/${order._id}/cancel`)
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ reason: "Accidental order" });

    expect(res.status).toBe(200);
    expect(res.body.order.status).toBe("Cancelled");

    // Stock was 10, restored +2 -> should now be 12
    const updatedProduct = await Product.findById(product._id);
    expect(updatedProduct.stock).toBe(12);

    // Verify InventoryLog
    const log = await InventoryLog.findOne({
      orderId: order._id,
      source: "order_cancelled",
    });
    expect(log).not.toBeNull();
    expect(log.delta).toBe(2);
  });

  it("IDEMPOTENT CANCELLATION: Repeated cancellation does not restore stock twice", async () => {
    // First cancellation
    const firstRes = await request(app)
      .put(`/api/orders/${order._id}/cancel`)
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ reason: "Customer requested" });
    expect(firstRes.status).toBe(200);

    const stockAfterFirst = (await Product.findById(product._id)).stock;
    expect(stockAfterFirst).toBe(12);

    // Second cancellation on the already cancelled order
    const secondRes = await request(app)
      .put(`/api/orders/${order._id}/cancel`)
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ reason: "Customer requested again" });

    expect(secondRes.status).toBe(200);
    expect(secondRes.body.message).toMatch(/already cancelled/i);

    // Stock must STILL be 12 (NOT 14!)
    const stockAfterSecond = (await Product.findById(product._id)).stock;
    expect(stockAfterSecond).toBe(12);
  });

  it("should reject cancellation of shipped order (400)", async () => {
    order.status = "Shipped";
    await order.save();

    const res = await request(app)
      .put(`/api/orders/${order._id}/cancel`)
      .set("Authorization", `Bearer ${customerToken}`)
      .send();

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/cannot cancel/i);
  });

  it("should reject cancellation of another user's order (404)", async () => {
    const res = await request(app)
      .put(`/api/orders/${order._id}/cancel`)
      .set("Authorization", `Bearer ${otherCustomerToken}`)
      .send();

    expect(res.status).toBe(404);
  });
});
