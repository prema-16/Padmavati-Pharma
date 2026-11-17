const request = require("supertest");
const app = require("../../index");
const User = require("../../models/User");
const Category = require("../../models/Category");
const Product = require("../../models/Product");
const Cart = require("../../models/Cart");

describe("Cart Integration Tests", () => {
  let customer;
  let customerToken;
  let activeProduct;
  let inactiveProduct;

  beforeEach(async () => {
    customer = await User.create({
      name: "Cart Customer",
      email: "cart@test.com",
      password: "Password123!",
      role: "customer",
      isActive: true,
      tokenVersion: 0,
    });
    customerToken = customer.getSignedJwtToken();

    const category = await Category.create({ name: "Capsules", isActive: true });

    activeProduct = await Product.create({
      name: "Active Product",
      description: "Available",
      category: category._id,
      manufacturer: "PharmaCorp",
      expiryDate: new Date(Date.now() + 100000),
      mrp: 50,
      distributorPrice: 35,
      stock: 100,
      isActive: true,
    });

    inactiveProduct = await Product.create({
      name: "Inactive Product",
      description: "Deactivated",
      category: category._id,
      manufacturer: "PharmaCorp",
      expiryDate: new Date(Date.now() + 100000),
      mrp: 50,
      distributorPrice: 35,
      stock: 100,
      isActive: false,
    });
  });

  it("should add valid item to cart", async () => {
    const res = await request(app)
      .post("/api/cart/add")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        productId: activeProduct._id.toString(),
        quantity: 2,
      });

    expect(res.status).toBe(200);
    expect(res.body.cart.items.length).toBe(1);
    expect(res.body.cart.items[0].quantity).toBe(2);
  });

  it("should reject adding with quantity <= 0 (422)", async () => {
    const res = await request(app)
      .post("/api/cart/add")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        productId: activeProduct._id.toString(),
        quantity: 0,
      });

    expect(res.status).toBe(422);
  });

  it("should reject adding inactive product to cart (404)", async () => {
    const res = await request(app)
      .post("/api/cart/add")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        productId: inactiveProduct._id.toString(),
        quantity: 1,
      });

    expect(res.status).toBe(404);
  });

  it("should return 404 when updating product not present in cart", async () => {
    const res = await request(app)
      .put("/api/cart/update")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        productId: activeProduct._id.toString(),
        quantity: 5,
      });

    expect(res.status).toBe(404);
  });

  it("should separate deactivated products into staleItems on getCart", async () => {
    // Manually create cart containing both active and inactive products
    await Cart.create({
      user: customer._id,
      items: [
        { product: activeProduct._id, quantity: 2 },
        { product: inactiveProduct._id, quantity: 1 },
      ],
    });

    const res = await request(app)
      .get("/api/cart")
      .set("Authorization", `Bearer ${customerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.cart.items.length).toBe(1);
    expect(res.body.cart.items[0].product._id.toString()).toBe(activeProduct._id.toString());
    expect(res.body.cart.staleItems.length).toBe(1);
    expect(res.body.cart.staleItems[0].product._id.toString()).toBe(inactiveProduct._id.toString());
  });
});
