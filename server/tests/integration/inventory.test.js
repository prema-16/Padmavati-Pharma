const request = require("supertest");
const app = require("../../index");
const User = require("../../models/User");
const Category = require("../../models/Category");
const Product = require("../../models/Product");
const InventoryLog = require("../../models/InventoryLog");

describe("Inventory Log Integration Tests", () => {
  let owner;
  let ownerToken;
  let category;

  beforeEach(async () => {
    owner = await User.create({
      name: "Owner User",
      email: "owner_inv@test.com",
      password: "Password123!",
      role: "owner",
      isActive: true,
      tokenVersion: 0,
    });
    ownerToken = owner.getSignedJwtToken();

    category = await Category.create({ name: "Syrups", isActive: true });
  });

  it("should record inventory log on product creation and admin stock update", async () => {
    // 1. Create product with initial stock 50
    const createRes = await request(app)
      .post("/api/products")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({
        name: "Cough Care 100ml",
        description: "Syrup",
        category: category._id.toString(),
        manufacturer: "PharmaCorp",
        expiryDate: new Date(Date.now() + 100000).toISOString(),
        mrp: 80,
        distributorPrice: 50,
        stock: 50,
      });

    expect(createRes.status).toBe(201);
    const productId = createRes.body.product._id;

    // Verify initial stock inventory log
    const initialLog = await InventoryLog.findOne({
      product: productId,
      source: "admin_adjustment",
    });
    expect(initialLog).not.toBeNull();
    expect(initialLog.delta).toBe(50);
    expect(initialLog.stockAfter).toBe(50);

    // 2. Admin updates stock to 75 (+25)
    const updateRes = await request(app)
      .put(`/api/products/${productId}`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ stock: 75 });

    expect(updateRes.status).toBe(200);

    const adjustmentLog = await InventoryLog.findOne({
      product: productId,
      stockBefore: 50,
      stockAfter: 75,
    });
    expect(adjustmentLog).not.toBeNull();
    expect(adjustmentLog.delta).toBe(25);
  });

  it("should record inventory log on product deactivation", async () => {
    const product = await Product.create({
      name: "Expiring Item",
      description: "To be deactivated",
      category: category._id,
      manufacturer: "PharmaCorp",
      expiryDate: new Date(Date.now() + 100000),
      mrp: 100,
      distributorPrice: 70,
      stock: 30,
      isActive: true,
    });

    await request(app)
      .delete(`/api/products/${product._id}`)
      .set("Authorization", `Bearer ${ownerToken}`);

    const deactLog = await InventoryLog.findOne({
      product: product._id,
      source: "product_deactivated",
    });

    expect(deactLog).not.toBeNull();
    expect(deactLog.delta).toBe(0);
    expect(deactLog.stockAfter).toBe(30);
  });
});
