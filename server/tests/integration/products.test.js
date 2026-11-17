const request = require("supertest");
const app = require("../../index");
const User = require("../../models/User");
const Category = require("../../models/Category");
const Product = require("../../models/Product");

describe("Product Integration Tests", () => {
  let ownerToken;
  let customerToken;
  let category;

  beforeEach(async () => {
    const owner = await User.create({
      name: "Owner Admin",
      email: "owner@test.com",
      password: "Password123!",
      role: "owner",
      isActive: true,
      tokenVersion: 0,
    });
    ownerToken = owner.getSignedJwtToken();

    const customer = await User.create({
      name: "Regular Customer",
      email: "cust@test.com",
      password: "Password123!",
      role: "customer",
      isActive: true,
      tokenVersion: 0,
    });
    customerToken = customer.getSignedJwtToken();

    category = await Category.create({
      name: "General Tablets",
      description: "Oral tablets",
      isActive: true,
    });
  });

  it("should allow owner to create a product with valid fields", async () => {
    const res = await request(app)
      .post("/api/products")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({
        name: "Paracetamol 650",
        description: "Fever reducer",
        category: category._id.toString(),
        manufacturer: "PharmaCorp",
        expiryDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
        mrp: 30,
        distributorPrice: 20,
        stock: 50,
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.product.name).toBe("Paracetamol 650");
  });

  it("should forbid customer from creating product (403)", async () => {
    const res = await request(app)
      .post("/api/products")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        name: "Forbidden Product",
        description: "Test",
        category: category._id.toString(),
        manufacturer: "PharmaCorp",
        expiryDate: new Date().toISOString(),
        mrp: 30,
        distributorPrice: 20,
        stock: 50,
      });

    expect(res.status).toBe(403);
  });

  it("should reject product creation with negative price (422)", async () => {
    const res = await request(app)
      .post("/api/products")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({
        name: "Invalid Price Product",
        description: "Test",
        category: category._id.toString(),
        manufacturer: "PharmaCorp",
        expiryDate: new Date().toISOString(),
        mrp: -10,
        distributorPrice: 20,
        stock: 50,
      });

    expect(res.status).toBe(422);
    expect(res.body.errors).toBeDefined();
  });

  it("should soft-delete product and exclude it from public storefront", async () => {
    const product = await Product.create({
      name: "Product To Deactivate",
      description: "Will be deleted",
      category: category._id,
      manufacturer: "PharmaCorp",
      expiryDate: new Date(Date.now() + 100000),
      mrp: 100,
      distributorPrice: 80,
      stock: 20,
      isActive: true,
    });

    // Delete as owner
    const delRes = await request(app)
      .delete(`/api/products/${product._id}`)
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(delRes.status).toBe(200);

    // Verify still exists in DB but isActive: false
    const dbProduct = await Product.findById(product._id);
    expect(dbProduct).not.toBeNull();
    expect(dbProduct.isActive).toBe(false);
    expect(dbProduct.deletedAt).toBeDefined();

    // Verify excluded from storefront GET /api/products
    const listRes = await request(app).get("/api/products");
    expect(listRes.status).toBe(200);
    const found = listRes.body.products.find((p) => p._id.toString() === product._id.toString());
    expect(found).toBeUndefined();

    // Direct fetch by non-admin returns 404
    const singleRes = await request(app).get(`/api/products/${product._id}`);
    expect(singleRes.status).toBe(404);
  });
});
