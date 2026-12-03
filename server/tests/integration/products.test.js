const request = require("supertest");
const jwt = require("jsonwebtoken");
const app = require("../../index");
const User = require("../../models/User");
const Store = require("../../models/Store");
const StoreMembership = require("../../models/StoreMembership");
const CustomerAccount = require("../../models/CustomerAccount");
const Category = require("../../models/Category");
const Product = require("../../models/Product");

describe("Product Integration Tests", () => {
  let store;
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

    store = await Store.create({
      name: "Test Pharmacy Catalog",
      slug: "test-pharmacy",
      drugLicenseNumber: "DL-TEST-001",
      owner: owner._id,
      contact: { email: "store@test.com", phone: "9876543210" },
      address: { street: "1 Test Rd", city: "Mumbai", state: "MH", zipCode: "400001" },
      status: "active",
    });

    await StoreMembership.create({
      store: store._id,
      user: owner._id,
      role: "owner",
      status: "active",
    });

    ownerToken = jwt.sign(
      { id: owner._id, type: "staff", tokenVersion: 0 },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    const customer = await CustomerAccount.create({
      store: store._id,
      name: "Regular Customer",
      email: "cust@test.com",
      password: "Password123!",
      isActive: true,
      tokenVersion: 0,
    });
    customerToken = customer.getSignedCustomerJwtToken();

    category = await Category.create({
      store: store._id,
      name: "General Tablets",
      description: "Oral tablets",
      isActive: true,
    });
  });

  it("should allow owner to create a product with valid fields", async () => {
    const res = await request(app)
      .post("/api/products")
      .set("X-Store-Slug", store.slug)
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

  it("should forbid customer from creating product (401 INVALID_TOKEN_TYPE)", async () => {
    const res = await request(app)
      .post("/api/products")
      .set("X-Store-Slug", store.slug)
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

    expect([401, 403]).toContain(res.status);
  });

  it("should reject product creation with negative price (422)", async () => {
    const res = await request(app)
      .post("/api/products")
      .set("X-Store-Slug", store.slug)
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
      store: store._id,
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

    const delRes = await request(app)
      .delete(`/api/products/${product._id}`)
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(delRes.status).toBe(200);

    const dbProduct = await Product.findById(product._id);
    expect(dbProduct).not.toBeNull();
    expect(dbProduct.isActive).toBe(false);
    expect(dbProduct.deletedAt).toBeDefined();

    const listRes = await request(app)
      .get("/api/products")
      .set("X-Store-Slug", store.slug);
    expect(listRes.status).toBe(200);
    const found = listRes.body.products.find((p) => p._id.toString() === product._id.toString());
    expect(found).toBeUndefined();

    const singleRes = await request(app)
      .get(`/api/products/${product._id}`)
      .set("X-Store-Slug", store.slug);
    expect(singleRes.status).toBe(404);
  });
});
