const mongoose = require("mongoose");
const Store = require("../../models/Store");
const User = require("../../models/User");
const CustomerAccount = require("../../models/CustomerAccount");
const Category = require("../../models/Category");
const Product = require("../../models/Product");
const Order = require("../../models/Order");
const Cart = require("../../models/Cart");
const Wishlist = require("../../models/Wishlist");
const Review = require("../../models/Review");
const InventoryLog = require("../../models/InventoryLog");
const IdempotencyKey = require("../../models/IdempotencyKey");
const PlatformLock = require("../../models/PlatformLock");

describe("Phase 2 Stage 2.5.8 — Phase A Schema Compatibility & Partial Index Tests", () => {
  let storeA, storeB, ownerUser;

  beforeEach(async () => {
    // Ensure all model indexes are synchronized in in-memory MongoDB
    await Promise.all([
      Store.init(),
      User.init(),
      CustomerAccount.init(),
      Category.init(),
      Product.init(),
      Order.init(),
      Cart.init(),
      Wishlist.init(),
      Review.init(),
      InventoryLog.init(),
      IdempotencyKey.init(),
      PlatformLock.init(),
    ]);

    ownerUser = await User.create({
      name: "Padmavati Owner",
      email: "owner@padmavati.com",
      password: "Password123!",
      role: "owner",
    });

    storeA = await Store.create({
      name: "Padmavati Pharma",
      slug: "padmavati-store-a",
      drugLicenseNumber: "DL-PAD-001",
      owner: ownerUser._id,
      contact: { email: "contact@storeA.com", phone: "9876543210" },
      address: { street: "1 Main St", city: "Pune", state: "MH", zipCode: "411001" },
    });

    storeB = await Store.create({
      name: "Secondary Pharmacy",
      slug: "pharmacy-store-b",
      drugLicenseNumber: "DL-SEC-002",
      owner: ownerUser._id,
      contact: { email: "contact@storeB.com", phone: "9876543211" },
      address: { street: "2 Main St", city: "Mumbai", state: "MH", zipCode: "400001" },
    });
  });

  describe("CustomerAccount legacyUserId Partial Unique Index", () => {
    it("should allow multiple CustomerAccounts without legacyUserId in the same store to coexist", async () => {
      const cust1 = await CustomerAccount.create({
        store: storeA._id,
        name: "New Buyer One",
        email: "buyer1@test.com",
        password: "Password123!",
      });

      const cust2 = await CustomerAccount.create({
        store: storeA._id,
        name: "New Buyer Two",
        email: "buyer2@test.com",
        password: "Password123!",
      });

      const cust3 = await CustomerAccount.create({
        store: storeA._id,
        name: "New Buyer Three",
        email: "buyer3@test.com",
        password: "Password123!",
      });

      expect(cust1._id).toBeDefined();
      expect(cust2._id).toBeDefined();
      expect(cust3._id).toBeDefined();
      expect(cust1.legacyUserId).toBeUndefined();
      expect(cust2.legacyUserId).toBeUndefined();
      expect(cust3.legacyUserId).toBeUndefined();
    });

    it("should reject duplicate non-empty legacyUserId within the same store", async () => {
      await CustomerAccount.create({
        store: storeA._id,
        name: "Mapped Buyer One",
        email: "mapped1@test.com",
        password: "Password123!",
        legacyUserId: "legacy-user-12345",
      });

      await expect(
        CustomerAccount.create({
          store: storeA._id,
          name: "Mapped Buyer Duplicate",
          email: "mapped2@test.com",
          password: "Password123!",
          legacyUserId: "legacy-user-12345",
        })
      ).rejects.toThrow();
    });

    it("should allow identical legacyUserId across DIFFERENT stores", async () => {
      const accountA = await CustomerAccount.create({
        store: storeA._id,
        name: "Store A Buyer",
        email: "cross-buyer@test.com",
        password: "Password123!",
        legacyUserId: "shared-legacy-id-999",
      });

      const accountB = await CustomerAccount.create({
        store: storeB._id,
        name: "Store B Buyer",
        email: "cross-buyer@test.com",
        password: "Password123!",
        legacyUserId: "shared-legacy-id-999",
      });

      expect(accountA._id).toBeDefined();
      expect(accountB._id).toBeDefined();
      expect(accountA.store.toString()).not.toBe(accountB.store.toString());
      expect(accountA.legacyUserId).toBe(accountB.legacyUserId);
    });
  });

  describe("Category Soft-Delete Partial Unique Index", () => {
    it("should allow creating a new category with the same name if the previous one is soft-deleted", async () => {
      const cat1 = await Category.create({
        store: storeA._id,
        name: "Antibiotics",
        description: "Original category",
      });

      // Soft delete cat1
      cat1.deletedAt = new Date();
      cat1.isActive = false;
      await cat1.save();

      // Creating a new active category with the exact same name should succeed due to partialFilterExpression
      const cat2 = await Category.create({
        store: storeA._id,
        name: "Antibiotics",
        description: "Replacement active category",
        deletedAt: null,
      });

      expect(cat2._id).toBeDefined();
      expect(cat2.name).toBe("Antibiotics");
      expect(cat1._id.toString()).not.toBe(cat2._id.toString());
    });

    it("should reject duplicate active category names within the same store", async () => {
      await Category.create({
        store: storeA._id,
        name: "Painkillers",
        deletedAt: null,
      });

      await expect(
        Category.create({
          store: storeA._id,
          name: "Painkillers",
          deletedAt: null,
        })
      ).rejects.toThrow();
    });

    it("should allow the same category name across DIFFERENT stores", async () => {
      const catStoreA = await Category.create({
        store: storeA._id,
        name: "Vitamins",
      });

      const catStoreB = await Category.create({
        store: storeB._id,
        name: "Vitamins",
      });

      expect(catStoreA._id).toBeDefined();
      expect(catStoreB._id).toBeDefined();
      expect(catStoreA.name).toBe(catStoreB.name);
    });
  });

  describe("Order Idempotency Partial Unique Index", () => {
    it("should allow multiple orders without idempotencyKey to coexist in the same store", async () => {
      const order1 = await Order.create({
        store: storeA._id,
        user: ownerUser._id,
        userModel: "User",
        orderNumber: "ORD-TEST-001",
        totalPrice: 1500,
      });

      const order2 = await Order.create({
        store: storeA._id,
        user: ownerUser._id,
        userModel: "User",
        orderNumber: "ORD-TEST-002",
        totalPrice: 2500,
      });

      const order3 = await Order.create({
        store: storeA._id,
        user: ownerUser._id,
        userModel: "User",
        orderNumber: "ORD-TEST-003",
        totalPrice: 3500,
      });

      expect(order1._id).toBeDefined();
      expect(order2._id).toBeDefined();
      expect(order3._id).toBeDefined();
      expect(order1.idempotencyKey).toBeUndefined();
      expect(order2.idempotencyKey).toBeUndefined();
      expect(order3.idempotencyKey).toBeUndefined();
    });

    it("should reject duplicate string idempotencyKey for the SAME user within the same store", async () => {
      await Order.create({
        store: storeA._id,
        user: ownerUser._id,
        userModel: "User",
        orderNumber: "ORD-TEST-010",
        totalPrice: 500,
        idempotencyKey: "idemp-key-abc-123",
      });

      await expect(
        Order.create({
          store: storeA._id,
          user: ownerUser._id,
          userModel: "User",
          orderNumber: "ORD-TEST-011",
          totalPrice: 700,
          idempotencyKey: "idemp-key-abc-123",
        })
      ).rejects.toThrow();
    });

    it("should allow DIFFERENT users in the same store to reuse an identical idempotencyKey without E11000", async () => {
      const otherBuyer = await User.create({
        name: "Other Buyer",
        email: `other-buyer-${Date.now()}@test.com`,
        password: "Password123!",
        role: "customer",
      });

      const orderU1 = await Order.create({
        store: storeA._id,
        user: ownerUser._id,
        userModel: "User",
        orderNumber: "ORD-TEST-U1",
        totalPrice: 300,
        idempotencyKey: "shared-buyer-key-001",
      });

      const orderU2 = await Order.create({
        store: storeA._id,
        user: otherBuyer._id,
        userModel: "User",
        orderNumber: "ORD-TEST-U2",
        totalPrice: 450,
        idempotencyKey: "shared-buyer-key-001",
      });

      expect(orderU1._id).toBeDefined();
      expect(orderU2._id).toBeDefined();
      expect(orderU1._id.toString()).not.toBe(orderU2._id.toString());
    });

    it("should allow identical idempotencyKey across DIFFERENT stores", async () => {
      const orderA = await Order.create({
        store: storeA._id,
        user: ownerUser._id,
        userModel: "User",
        orderNumber: "ORD-TEST-A-1",
        totalPrice: 100,
        idempotencyKey: "client-uuid-cross-tenant-1",
      });

      const orderB = await Order.create({
        store: storeB._id,
        user: ownerUser._id,
        userModel: "User",
        orderNumber: "ORD-TEST-B-1",
        totalPrice: 200,
        idempotencyKey: "client-uuid-cross-tenant-1",
      });

      expect(orderA._id).toBeDefined();
      expect(orderB._id).toBeDefined();
      expect(orderA.idempotencyKey).toBe(orderB.idempotencyKey);
    });

    it("should correctly populate user reference via dynamic refPath (userModel)", async () => {
      // 1. Order pointing to legacy User
      const orderLegacy = await Order.create({
        store: storeA._id,
        user: ownerUser._id,
        userModel: "User",
        orderNumber: "ORD-LEGACY-01",
        totalPrice: 1000,
      });

      const populatedLegacy = await Order.findById(orderLegacy._id).populate("user");
      expect(populatedLegacy.user).toBeDefined();
      expect(populatedLegacy.user.email).toBe(ownerUser.email);
      expect(populatedLegacy.userModel).toBe("User");

      // 2. Order pointing to CustomerAccount
      const customer = await CustomerAccount.create({
        store: storeA._id,
        name: "New Wholesale Clinic",
        email: "clinic@wholesale.com",
        password: "Password123!",
      });

      const orderCustomer = await Order.create({
        store: storeA._id,
        user: customer._id,
        userModel: "CustomerAccount",
        orderNumber: "ORD-NEW-01",
        totalPrice: 5000,
      });

      const populatedCustomer = await Order.findById(orderCustomer._id).populate("user");
      expect(populatedCustomer.user).toBeDefined();
      expect(populatedCustomer.user.email).toBe(customer.email);
      expect(populatedCustomer.userModel).toBe("CustomerAccount");
    });
  });

  describe("Cart Tenant-Scoped Unique Index", () => {
    it("should allow the same user to have a Cart in two different stores", async () => {
      const cartA = await Cart.create({
        store: storeA._id,
        user: ownerUser._id,
        userModel: "User",
        items: [],
      });
      const cartB = await Cart.create({
        store: storeB._id,
        user: ownerUser._id,
        userModel: "User",
        items: [],
      });
      expect(cartA._id).toBeDefined();
      expect(cartB._id).toBeDefined();
      expect(cartA.store.toString()).not.toBe(cartB.store.toString());
    });

    it("should reject a duplicate Cart for the same user in the same store", async () => {
      await Cart.create({
        store: storeA._id,
        user: ownerUser._id,
        userModel: "User",
        items: [],
      });
      await expect(
        Cart.create({
          store: storeA._id,
          user: ownerUser._id,
          userModel: "User",
          items: [],
        })
      ).rejects.toThrow();
    });
  });

  describe("Wishlist Tenant-Scoped Unique Index", () => {
    it("should allow the same user to have a Wishlist in two different stores", async () => {
      const wlA = await Wishlist.create({
        store: storeA._id,
        user: ownerUser._id,
        userModel: "User",
        products: [],
      });
      const wlB = await Wishlist.create({
        store: storeB._id,
        user: ownerUser._id,
        userModel: "User",
        products: [],
      });
      expect(wlA._id).toBeDefined();
      expect(wlB._id).toBeDefined();
      expect(wlA.store.toString()).not.toBe(wlB.store.toString());
    });

    it("should reject a duplicate Wishlist for the same user in the same store", async () => {
      await Wishlist.create({
        store: storeA._id,
        user: ownerUser._id,
        userModel: "User",
        products: [],
      });
      await expect(
        Wishlist.create({
          store: storeA._id,
          user: ownerUser._id,
          userModel: "User",
          products: [],
        })
      ).rejects.toThrow();
    });
  });

  describe("Order orderNumber Tenant-Scoped Unique Index", () => {
    it("should allow the same orderNumber in two different stores", async () => {
      const orderA = await Order.create({
        store: storeA._id,
        user: ownerUser._id,
        userModel: "User",
        orderNumber: "ORD-SHARED-001",
        totalPrice: 1000,
      });
      const orderB = await Order.create({
        store: storeB._id,
        user: ownerUser._id,
        userModel: "User",
        orderNumber: "ORD-SHARED-001",
        totalPrice: 2000,
      });
      expect(orderA._id).toBeDefined();
      expect(orderB._id).toBeDefined();
      expect(orderA.store.toString()).not.toBe(orderB.store.toString());
      expect(orderA.orderNumber).toBe(orderB.orderNumber);
    });

    it("should reject a duplicate orderNumber within the same store", async () => {
      await Order.create({
        store: storeA._id,
        user: ownerUser._id,
        userModel: "User",
        orderNumber: "ORD-DUP-001",
        totalPrice: 500,
      });
      await expect(
        Order.create({
          store: storeA._id,
          user: ownerUser._id,
          userModel: "User",
          orderNumber: "ORD-DUP-001",
          totalPrice: 600,
        })
      ).rejects.toThrow();
    });
  });

  describe("Review Tenant-Scoped Unique Index", () => {
    let sharedProduct;
    beforeEach(async () => {
      const cat = await Category.create({ name: "PhaseA-ReviewCat", store: storeA._id });
      sharedProduct = await Product.create({
        store: storeA._id,
        name: "PhaseA-ReviewProduct",
        description: "Test product for review index",
        category: cat._id,
        manufacturer: "TestMfg",
        expiryDate: new Date("2029-01-01"),
        mrp: 100,
        distributorPrice: 80,
        stock: 10,
      });
    });

    it("should reject a duplicate review by the same user for the same product in the same store", async () => {
      await Review.create({
        store: storeA._id,
        user: ownerUser._id,
        userModel: "User",
        product: sharedProduct._id,
        rating: 4,
        comment: "Very good product overall",
      });
      await expect(
        Review.create({
          store: storeA._id,
          user: ownerUser._id,
          userModel: "User",
          product: sharedProduct._id,
          rating: 5,
          comment: "Changed my mind it is excellent",
        })
      ).rejects.toThrow();
    });

    it("should allow the same user to review the same product across different stores", async () => {
      const reviewA = await Review.create({
        store: storeA._id,
        user: ownerUser._id,
        userModel: "User",
        product: sharedProduct._id,
        rating: 3,
        comment: "Decent product from store A",
      });
      const reviewB = await Review.create({
        store: storeB._id,
        user: ownerUser._id,
        userModel: "User",
        product: sharedProduct._id,
        rating: 4,
        comment: "Better experience from store B",
      });
      expect(reviewA._id).toBeDefined();
      expect(reviewB._id).toBeDefined();
      expect(reviewA.store.toString()).not.toBe(reviewB.store.toString());
    });
  });

  describe("IdempotencyKey Tenant-Scoped Unique Index", () => {
    it("should reject a duplicate key+userId+operation within the same store", async () => {
      const baseKey = {
        store: storeA._id,
        key: "idem-key-dup-test-001",
        userId: ownerUser._id,
        operation: "POST:/api/orders",
        payloadHash: "hash-abc-001",
        status: "completed",
        expiresAt: new Date(Date.now() + 86400000),
      };
      await IdempotencyKey.create(baseKey);
      await expect(
        IdempotencyKey.create({ ...baseKey, payloadHash: "hash-abc-002" })
      ).rejects.toThrow();
    });

    it("should allow the same key+userId+operation across different stores", async () => {
      const sharedKey = {
        key: "idem-key-cross-store-001",
        userId: ownerUser._id,
        operation: "POST:/api/orders",
        payloadHash: "hash-xyz-001",
        status: "completed",
        expiresAt: new Date(Date.now() + 86400000),
      };
      const idemA = await IdempotencyKey.create({ ...sharedKey, store: storeA._id });
      const idemB = await IdempotencyKey.create({ ...sharedKey, store: storeB._id });
      expect(idemA._id).toBeDefined();
      expect(idemB._id).toBeDefined();
      expect(idemA.store.toString()).not.toBe(idemB.store.toString());
    });
  });

  describe("CustomerAccount legacyUserId Empty-String Normalization", () => {
    it("should allow multiple CustomerAccounts with explicit null legacyUserId in the same store to coexist", async () => {
      const cust1 = await CustomerAccount.create({
        store: storeA._id,
        name: "Null Legacy One",
        email: "nulllegacy1@test.com",
        password: "Password123!",
        legacyUserId: null,
      });
      const cust2 = await CustomerAccount.create({
        store: storeA._id,
        name: "Null Legacy Two",
        email: "nulllegacy2@test.com",
        password: "Password123!",
        legacyUserId: null,
      });
      expect(cust1._id).toBeDefined();
      expect(cust2._id).toBeDefined();
      expect(cust1.legacyUserId).toBeNull();
      expect(cust2.legacyUserId).toBeNull();
    });

    it("should normalize empty string legacyUserId to undefined so multiple accounts coexist", async () => {
      const cust1 = await CustomerAccount.create({
        store: storeA._id,
        name: "Empty Legacy One",
        email: "emptlegacy1@test.com",
        password: "Password123!",
        legacyUserId: "",
      });
      const cust2 = await CustomerAccount.create({
        store: storeA._id,
        name: "Empty Legacy Two",
        email: "emptlegacy2@test.com",
        password: "Password123!",
        legacyUserId: "   ",
      });
      expect(cust1._id).toBeDefined();
      expect(cust2._id).toBeDefined();
      // After setter normalization, legacyUserId should be absent (not stored as empty string)
      const found1 = await CustomerAccount.findById(cust1._id);
      const found2 = await CustomerAccount.findById(cust2._id);
      expect(found1.legacyUserId).toBeFalsy();
      expect(found2.legacyUserId).toBeFalsy();
    });

    it("should reject duplicate non-empty legacyUserId in same store but allow same value in different store", async () => {
      await CustomerAccount.create({
        store: storeA._id,
        name: "Legacy Buyer StoreA",
        email: "legacybuyer-a1@test.com",
        password: "Password123!",
        legacyUserId: "legacy-xref-001",
      });

      // Same store same legacyUserId → reject
      await expect(
        CustomerAccount.create({
          store: storeA._id,
          name: "Legacy Buyer StoreA Dup",
          email: "legacybuyer-a2@test.com",
          password: "Password123!",
          legacyUserId: "legacy-xref-001",
        })
      ).rejects.toThrow();

      // Different store same legacyUserId → allow
      const crossStoreAccount = await CustomerAccount.create({
        store: storeB._id,
        name: "Legacy Buyer StoreB",
        email: "legacybuyer-b1@test.com",
        password: "Password123!",
        legacyUserId: "legacy-xref-001",
      });
      expect(crossStoreAccount._id).toBeDefined();
    });
  });

  describe("Category Partial Index — omitted deletedAt treated as active", () => {
    it("should reject duplicate active category name in same store when deletedAt is omitted", async () => {
      // Create first category without explicitly setting deletedAt (field is omitted)
      await Category.create({
        store: storeA._id,
        name: "OmittedDeletedAtCat",
        // deletedAt intentionally omitted — should be treated as active (null) by partialFilterExpression
      });

      // Second category with same name and no deletedAt should be rejected
      await expect(
        Category.create({
          store: storeA._id,
          name: "OmittedDeletedAtCat",
        })
      ).rejects.toThrow();
    });
  });

  describe("Cart Schema archivedItems & Invariance", () => {
    it("should support archivedItems subdocuments for ghost products", async () => {
      const ghostProductId = new mongoose.Types.ObjectId();
      const validCategory = await Category.create({ name: "Capsules", store: storeA._id });
      const validProduct = await Product.create({
        store: storeA._id,
        name: "Amoxicillin 500mg",
        description: "Antibiotic",
        category: validCategory._id,
        manufacturer: "Cipla",
        expiryDate: new Date("2028-01-01"),
        mrp: 120,
        distributorPrice: 95,
        stock: 50,
      });

      const cart = await Cart.create({
        store: storeA._id,
        user: ownerUser._id,
        userModel: "User",
        items: [{ product: validProduct._id, quantity: 2 }],
        archivedItems: [
          {
            product: ghostProductId,
            quantity: 1,
            archivedAt: new Date(),
            reason: "PRODUCT_DELETED_PRE_MIGRATION",
          },
        ],
      });

      expect(cart._id).toBeDefined();
      expect(cart.items).toHaveLength(1);
      expect(cart.items[0].product.toString()).toBe(validProduct._id.toString());
      expect(cart.archivedItems).toHaveLength(1);
      expect(cart.archivedItems[0].product.toString()).toBe(ghostProductId.toString());
      expect(cart.archivedItems[0].reason).toBe("PRODUCT_DELETED_PRE_MIGRATION");
    });
  });

  describe("PlatformLock Schema Fields", () => {
    it("should initialize with generation default 1 and allow lastHeartbeat updates", async () => {
      const lock = await PlatformLock.create({
        name: "stage2_5_test_lock",
        lockedBy: "worker-uuid-1",
        expiresAt: new Date(Date.now() + 60000),
      });

      expect(lock._id).toBeDefined();
      expect(lock.generation).toBe(1);
      expect(lock.lastHeartbeat).toBeUndefined();

      lock.generation += 1;
      lock.lastHeartbeat = new Date();
      await lock.save();

      const updated = await PlatformLock.findById(lock._id);
      expect(updated.generation).toBe(2);
      expect(updated.lastHeartbeat).toBeDefined();
    });
  });

  describe("Optional store References on All Models", () => {
    it("should allow creating documents without store for legacy backward compatibility", async () => {
      const category = await Category.create({ name: "Generic Syrups" });
      expect(category._id).toBeDefined();
      expect(category.store).toBeUndefined();

      const product = await Product.create({
        name: "Cough Syrup",
        description: "Syrup",
        category: category._id,
        manufacturer: "Dabur",
        expiryDate: new Date("2027-01-01"),
        mrp: 80,
        distributorPrice: 60,
        stock: 20,
      });
      expect(product._id).toBeDefined();
      expect(product.store).toBeUndefined();

      const invLog = await InventoryLog.create({
        product: product._id,
        userId: ownerUser._id,
        source: "stock_in",
        delta: 20,
        stockBefore: 0,
        stockAfter: 20,
      });
      expect(invLog._id).toBeDefined();
      expect(invLog.store).toBeUndefined();
    });
  });

  describe("Polymorphic user / refPath Backward Compatibility (Order, Cart, Wishlist, Review)", () => {
    let legacyBuyer, explicitUserBuyer, customerAccountBuyer, sampleCategory, sampleProduct;

    beforeEach(async () => {
      legacyBuyer = await User.create({
        name: "Legacy Pharmacy Buyer",
        email: "legacy-buyer@padmavati.com",
        password: "Password123!",
        role: "customer",
        companyName: "Legacy Medico Traders",
      });

      explicitUserBuyer = await User.create({
        name: "Explicit User Buyer",
        email: "explicit-user@padmavati.com",
        password: "Password123!",
        role: "customer",
        companyName: "Explicit Pharma Co",
      });

      customerAccountBuyer = await CustomerAccount.create({
        store: storeA._id,
        name: "Tenant Customer Account",
        email: "tenant-customer@storeA.com",
        password: "Password123!",
        companyName: "StoreA Clinic Wholesale",
      });

      sampleCategory = await Category.create({ store: storeA._id, name: "RefPath-Cat" });
      sampleProduct = await Product.create({
        store: storeA._id,
        name: "RefPath-Product",
        description: "Test product for polymorphic populate",
        category: sampleCategory._id,
        manufacturer: "TestLabs",
        expiryDate: new Date("2029-01-01"),
        mrp: 100,
        distributorPrice: 80,
        stock: 25,
      });
    });

    it("should keep userModel undefined (no default) when omitted on save for pre-migration compatibility", async () => {
      const orderNoModel = await Order.create({
        store: storeA._id,
        user: legacyBuyer._id,
        orderNumber: "ORD-NO-MODEL-001",
        totalPrice: 500,
      });
      expect(orderNoModel.userModel).toBeUndefined();

      const rawDoc = await Order.collection.findOne({ _id: orderNoModel._id });
      expect(Object.prototype.hasOwnProperty.call(rawDoc, "userModel")).toBe(false);
    });

    it("should populate user fields on Order, Cart, Wishlist, Review for legacy docs without userModel, explicit User, and CustomerAccount", async () => {
      // 1. Raw inserts omitting userModel completely (simulating legacy MongoDB documents)
      const [legacyOrderId, legacyCartId, legacyWishlistId, legacyReviewId] = [
        new mongoose.Types.ObjectId(),
        new mongoose.Types.ObjectId(),
        new mongoose.Types.ObjectId(),
        new mongoose.Types.ObjectId(),
      ];

      await Order.collection.insertOne({
        _id: legacyOrderId,
        store: storeA._id,
        user: legacyBuyer._id,
        orderNumber: "ORD-LEGACY-DISK-1",
        totalPrice: 200,
        status: "Pending",
        items: [{ product: sampleProduct._id, quantity: 1, price: 80, gst: 9.6, total: 89.6 }],
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await Cart.collection.insertOne({
        _id: legacyCartId,
        store: storeA._id,
        user: legacyBuyer._id,
        items: [{ product: sampleProduct._id, quantity: 2 }],
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await Wishlist.collection.insertOne({
        _id: legacyWishlistId,
        store: storeA._id,
        user: legacyBuyer._id,
        products: [sampleProduct._id],
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await Review.collection.insertOne({
        _id: legacyReviewId,
        store: storeA._id,
        user: legacyBuyer._id,
        product: sampleProduct._id,
        rating: 5,
        comment: "Reliable legacy stock delivery",
        isApproved: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      // 2. Explicit userModel: "User"
      const [userOrder, userCart, userWishlist, userReview] = await Promise.all([
        Order.create({
          store: storeA._id,
          user: explicitUserBuyer._id,
          userModel: "User",
          orderNumber: "ORD-EXPLICIT-USER-1",
          totalPrice: 300,
        }),
        Cart.create({
          store: storeA._id,
          user: explicitUserBuyer._id,
          userModel: "User",
          items: [],
        }),
        Wishlist.create({
          store: storeA._id,
          user: explicitUserBuyer._id,
          userModel: "User",
          products: [],
        }),
        Review.create({
          store: storeA._id,
          user: explicitUserBuyer._id,
          userModel: "User",
          product: sampleProduct._id,
          rating: 4,
          comment: "Explicit user review is great",
          isApproved: true,
        }),
      ]);

      // 3. Explicit userModel: "CustomerAccount"
      const [custOrder, custCart, custWishlist, custReview] = await Promise.all([
        Order.create({
          store: storeA._id,
          user: customerAccountBuyer._id,
          userModel: "CustomerAccount",
          orderNumber: "ORD-CUST-ACC-1",
          totalPrice: 400,
        }),
        Cart.create({
          store: storeA._id,
          user: customerAccountBuyer._id,
          userModel: "CustomerAccount",
          items: [],
        }),
        Wishlist.create({
          store: storeA._id,
          user: customerAccountBuyer._id,
          userModel: "CustomerAccount",
          products: [],
        }),
        Review.create({
          store: storeA._id,
          user: customerAccountBuyer._id,
          userModel: "CustomerAccount",
          product: sampleProduct._id,
          rating: 5,
          comment: "CustomerAccount review comment",
          isApproved: true,
        }),
      ]);

      // Batch query populate (mixed docs) + .lean() + doc.populate across ALL 4 models
      const pairs = [
        [Order, legacyOrderId, userOrder._id, custOrder._id],
        [Cart, legacyCartId, userCart._id, custCart._id],
        [Wishlist, legacyWishlistId, userWishlist._id, custWishlist._id],
        [Review, legacyReviewId, userReview._id, custReview._id],
      ];

      for (const [Model, legId, expId, custId] of pairs) {
        const docs = await Model.find({ _id: { $in: [legId, expId, custId] } }).populate(
          "user",
          "name email companyName"
        );
        const byId = new Map(docs.map((d) => [d._id.toString(), d]));

        const legDoc = byId.get(legId.toString());
        expect(legDoc.user).toBeDefined();
        expect(legDoc.user.name).toBe(legacyBuyer.name);
        expect(legDoc.user.email).toBe(legacyBuyer.email);
        expect(legDoc.user.companyName).toBe(legacyBuyer.companyName);

        const expDoc = byId.get(expId.toString());
        expect(expDoc.user).toBeDefined();
        expect(expDoc.user.name).toBe(explicitUserBuyer.name);
        expect(expDoc.user.email).toBe(explicitUserBuyer.email);
        expect(expDoc.user.companyName).toBe(explicitUserBuyer.companyName);

        const custDoc = byId.get(custId.toString());
        expect(custDoc.user).toBeDefined();
        expect(custDoc.user.name).toBe(customerAccountBuyer.name);
        expect(custDoc.user.email).toBe(customerAccountBuyer.email);
        expect(custDoc.user.companyName).toBe(customerAccountBuyer.companyName);

        // Verify .lean().populate("user")
        const leanDocs = await Model.find({ _id: { $in: [legId, custId] } })
          .lean()
          .populate("user", "name email companyName");
        const leanById = new Map(leanDocs.map((d) => [d._id.toString(), d]));
        expect(leanById.get(legId.toString()).user.email).toBe(legacyBuyer.email);
        expect(leanById.get(custId.toString()).user.email).toBe(customerAccountBuyer.email);

        // Verify instance doc.populate("user")
        const unpop = await Model.findById(legId);
        await unpop.populate("user", "name email companyName");
        expect(unpop.user.name).toBe(legacyBuyer.name);

        // Verify explicit userModel: null also falls back to "User" without throwing
        await Model.collection.updateOne({ _id: legId }, { $set: { userModel: null } });
        const nullModelDoc = await Model.findById(legId).populate("user", "name email companyName");
        expect(nullModelDoc.user.email).toBe(legacyBuyer.email);
      }
    });
  });
});
