const request = require("supertest");
const mongoose = require("mongoose");
const app = require("../../index");
const User = require("../../models/User");
const Store = require("../../models/Store");
const CustomerAccount = require("../../models/CustomerAccount");
const Category = require("../../models/Category");
const Product = require("../../models/Product");
const Cart = require("../../models/Cart");
const Order = require("../../models/Order");
const { archiveGhostCartItems } = require("../../utils/cartArchival");
const { clearTenantCache } = require("../../utils/tenantResolution");

describe("Stage 2.7 Clean Customer Identity & Cart Ghost-Item Archival", () => {
  beforeEach(async () => {
    clearTenantCache();
    await CustomerAccount.init();
  });

  async function seedCleanStore() {
    const owner = await User.create({
      name: "Apex Pharmacy Owner",
      email: "owner@apex-test.com",
      password: "OwnerPassword123!",
      role: "owner",
      isActive: true,
    });
    const store = await Store.create({
      name: "Apex Test Pharmacy",
      slug: "apex-test",
      drugLicenseNumber: "DL-APEX-01",
      owner: owner._id,
      contact: { email: "contact@apex-test.com", phone: "9876543210" },
      address: { street: "1 Main St", city: "Pune", state: "MH", zipCode: "411001" },
      status: "active",
      isTenantOne: false,
    });
    return { owner, store };
  }

  describe("1. Legacy JIT bridging permanently disabled on login", () => {
    it("does NOT auto-migrate a legacy User customer on /api/customer/auth/login (even if store has isTenantOne: true)", async () => {
      const owner = await User.create({
        name: "Owner",
        email: "owner@flagship.test",
        password: "OwnerPassword123!",
        role: "owner",
      });
      const flaggedStore = await Store.create({
        name: "Flagged Store",
        slug: "flagged-store",
        drugLicenseNumber: "DL-FLAG-01",
        owner: owner._id,
        contact: { email: "flag@test.com", phone: "9000000000" },
        address: { street: "1 St", city: "Pune", state: "MH", zipCode: "411001" },
        status: "active",
        isTenantOne: true,
      });

      await User.create({
        name: "Legacy Pharmacy Buyer",
        email: "legacy.buyer@pharma.com",
        password: "LegacyPassword!2024",
        role: "customer",
        isActive: true,
      });

      const res = await request(app)
        .post("/api/customer/auth/login")
        .set("x-store-slug", flaggedStore.slug)
        .send({ email: "legacy.buyer@pharma.com", password: "LegacyPassword!2024" });

      expect(res.status).toBe(401);
      expect(res.body.code).toBe("INVALID_CREDENTIALS");
      expect(res.body.jitMigrated).toBeUndefined();
      expect(await CustomerAccount.countDocuments({ store: flaggedStore._id })).toBe(0);
    });
  });

  describe("2. Cart ghost-item archival & active checkout preservation", () => {
    it("archives missing product items cleanly, exposes archivedItems in GET /api/cart, preserves valid checkout, and stays idempotent", async () => {
      const { store } = await seedCleanStore();
      const buyerCustomer = await CustomerAccount.create({
        store: store._id,
        name: "Cart Archival Buyer",
        email: "cart.buyer@apex-test.com",
        password: "BuyerPassword123!",
        isActive: true,
      });
      const buyerCustomerToken = buyerCustomer.getSignedCustomerJwtToken();

      const category = await Category.create({ store: store._id, name: "Injectables", isActive: true });
      const validProduct = await Product.create({
        store: store._id,
        name: "Valid Injection",
        description: "Sterile",
        category: category._id,
        manufacturer: "Cipla",
        expiryDate: new Date(Date.now() + 86400000 * 180),
        mrp: 150,
        distributorPrice: 100,
        stock: 50,
        isActive: true,
      });
      const deletedProductId = new mongoose.Types.ObjectId();

      const cart = await Cart.create({
        store: store._id,
        user: buyerCustomer._id,
        userModel: "CustomerAccount",
        items: [
          { product: validProduct._id, quantity: 3 },
          { product: deletedProductId, quantity: 2 },
        ],
      });

      const archival = await archiveGhostCartItems(cart, {
        existingProductIds: new Set([validProduct._id.toString()]),
      });
      expect(archival.modified).toBe(true);
      await cart.save();

      // Idempotency check on cart archival helper
      const secondArchival = await archiveGhostCartItems(cart, {
        existingProductIds: new Set([validProduct._id.toString()]),
      });
      expect(secondArchival.modified).toBe(false);
      expect(cart.archivedItems).toHaveLength(1);
      expect(cart.archivedItems[0].reason).toBe("PRODUCT_DELETED_PRE_MIGRATION");

      const getCartRes = await request(app)
        .get("/api/cart")
        .set("X-Store-Slug", store.slug)
        .set("Authorization", `Bearer ${buyerCustomerToken}`);
      expect(getCartRes.status).toBe(200);
      expect(getCartRes.body.cart.items).toHaveLength(1);
      expect(getCartRes.body.cart.archivedItems).toHaveLength(1);
      expect(getCartRes.body.cart.subtotal).toBe(300);

      // Checkout still succeeds on remaining valid item
      const orderRes = await request(app)
        .post("/api/orders")
        .set("X-Store-Slug", store.slug)
        .set("Authorization", `Bearer ${buyerCustomerToken}`)
        .send({
          shippingAddress: {
            companyName: "Buyer Med",
            contactPerson: "Buyer",
            phone: "9999999999",
            street: "Road 1",
            city: "Pune",
            state: "MH",
            zipCode: "411001",
            country: "India",
          },
          paymentMethod: "COD",
        });

      expect(orderRes.status).toBe(201);
      const placedOrder = await Order.findById(orderRes.body.order._id);
      expect(placedOrder.items).toHaveLength(1);
      expect(placedOrder.items[0].product.toString()).toBe(validProduct._id.toString());
    });
  });
});
