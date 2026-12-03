const request = require("supertest");
const app = require("../../index");
const User = require("../../models/User");
const Store = require("../../models/Store");
const CustomerAccount = require("../../models/CustomerAccount");
const Category = require("../../models/Category");
const Product = require("../../models/Product");
const Order = require("../../models/Order");
const InventoryLog = require("../../models/InventoryLog");

describe("Order Cancellation & Stock Restoration Tests", () => {
  let store;
  let customer;
  let customerToken;
  let otherCustomer;
  let otherCustomerToken;
  let product;
  let order;

  beforeEach(async () => {
    const owner = await User.create({
      name: "Cancel Store Owner",
      email: "owner_cancel@test.com",
      password: "Password123!",
      role: "owner",
    });

    store = await Store.create({
      name: "Test Cancel Store",
      slug: "test-cancel-store",
      drugLicenseNumber: "DL-CANCEL-001",
      owner: owner._id,
      contact: { email: "cancel@store.test", phone: "9876543210" },
      address: { street: "1 Cancel St", city: "Mumbai", state: "MH", zipCode: "400001" },
      status: "active",
    });

    customer = await CustomerAccount.create({
      store: store._id,
      name: "Cancel Cust",
      email: "cancel@test.com",
      password: "Password123!",
      isActive: true,
      tokenVersion: 0,
    });
    customerToken = customer.getSignedCustomerJwtToken();

    otherCustomer = await CustomerAccount.create({
      store: store._id,
      name: "Other Cust",
      email: "other@test.com",
      password: "Password123!",
      isActive: true,
      tokenVersion: 0,
    });
    otherCustomerToken = otherCustomer.getSignedCustomerJwtToken();

    const category = await Category.create({ store: store._id, name: "General", isActive: true });

    product = await Product.create({
      store: store._id,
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
      store: store._id,
      user: customer._id,
      userModel: "CustomerAccount",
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
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ reason: "Accidental order" });

    expect(res.status).toBe(200);
    expect(res.body.order.status).toBe("Cancelled");

    const updatedProduct = await Product.findById(product._id);
    expect(updatedProduct.stock).toBe(12);

    const log = await InventoryLog.findOne({
      store: store._id,
      orderId: order._id,
      source: "order_cancelled",
    });
    expect(log).not.toBeNull();
    expect(log.delta).toBe(2);
  });

  it("IDEMPOTENT CANCELLATION: Repeated cancellation does not restore stock twice", async () => {
    const firstRes = await request(app)
      .put(`/api/orders/${order._id}/cancel`)
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ reason: "Customer requested" });
    expect(firstRes.status).toBe(200);

    const stockAfterFirst = (await Product.findById(product._id)).stock;
    expect(stockAfterFirst).toBe(12);

    const secondRes = await request(app)
      .put(`/api/orders/${order._id}/cancel`)
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ reason: "Customer requested again" });

    expect(secondRes.status).toBe(200);
    expect(secondRes.body.message).toMatch(/already cancelled/i);

    const stockAfterSecond = (await Product.findById(product._id)).stock;
    expect(stockAfterSecond).toBe(12);
  });

  it("should reject cancellation of shipped order (400)", async () => {
    order.status = "Shipped";
    await order.save();

    const res = await request(app)
      .put(`/api/orders/${order._id}/cancel`)
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${customerToken}`)
      .send();

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/cannot cancel/i);
  });

  it("should reject cancellation of another user's order (404)", async () => {
    const res = await request(app)
      .put(`/api/orders/${order._id}/cancel`)
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${otherCustomerToken}`)
      .send();

    expect(res.status).toBe(404);
  });
});
