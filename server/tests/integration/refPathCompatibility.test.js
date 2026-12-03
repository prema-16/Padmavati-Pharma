const request = require("supertest");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const app = require("../../index");
const User = require("../../models/User");
const Store = require("../../models/Store");
const StoreMembership = require("../../models/StoreMembership");
const CustomerAccount = require("../../models/CustomerAccount");
const Category = require("../../models/Category");
const Product = require("../../models/Product");
const Order = require("../../models/Order");
const Cart = require("../../models/Cart");
const Wishlist = require("../../models/Wishlist");
const Review = require("../../models/Review");

describe("Stage 2.5.10 — refPath Backward Compatibility & Endpoint Population Tests", () => {
  let adminUser;
  let adminToken;
  let legacyCustomer;
  let explicitCustomer;
  let customerAccount;
  let customerAccountToken;
  let store;
  let category;
  let product;

  const validShipping = {
    companyName: "Legacy Meds LLP",
    contactPerson: "Ramesh Shah",
    phone: "9876543210",
    street: "42 Pharma Marg",
    city: "Pune",
    state: "Maharashtra",
    zipCode: "411001",
    country: "India",
  };

  beforeEach(async () => {
    adminUser = await User.create({
      name: "Admin Owner",
      email: "admin-refpath@test.com",
      password: "Password123!",
      role: "owner",
      companyName: "RefPath HQ",
      isActive: true,
    });

    legacyCustomer = await User.create({
      name: "Legacy Retail Pharmacy",
      email: "legacy-retail@test.com",
      password: "Password123!",
      role: "customer",
      companyName: "Shree Ganesh Medical",
      isActive: true,
    });

    explicitCustomer = await User.create({
      name: "Explicit Legacy User",
      email: "explicit-user-ctrl@test.com",
      password: "Password123!",
      role: "customer",
      companyName: "Modern Care Distributors",
      isActive: true,
    });

    store = await Store.create({
      name: "RefPath Test Pharmacy",
      slug: "refpath-pharmacy",
      drugLicenseNumber: "DL-RP-001",
      owner: adminUser._id,
      contact: { email: "store@refpath.test", phone: "9876543210" },
      address: { street: "1 Main", city: "Pune", state: "MH", zipCode: "411001" },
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

    customerAccount = await CustomerAccount.create({
      store: store._id,
      name: "MultiTenant Clinic Buyer",
      email: "clinic-buyer@store1.com",
      password: "Password123!",
      companyName: "Apollo Clinic B2B",
      isActive: true,
    });
    customerAccountToken = customerAccount.getSignedCustomerJwtToken();

    category = await Category.create({ store: store._id, name: "Antibiotics-RP", isActive: true });
    product = await Product.create({
      store: store._id,
      name: "Azithromycin 500mg",
      description: "Wholesale pack",
      category: category._id,
      manufacturer: "Cipla",
      expiryDate: new Date(Date.now() + 86400000 * 365),
      mrp: 150,
      distributorPrice: 100,
      stock: 50,
      gstPercentage: 12,
      isActive: true,
    });
  });

  it("populates buyer fields across admin/order endpoints for legacy (no userModel), explicit User, and CustomerAccount orders", async () => {
    const legacyOrderId = new mongoose.Types.ObjectId();
    // Insert directly into MongoDB without userModel (simulating pre-migration legacy record within store)
    await Order.collection.insertOne({
      _id: legacyOrderId,
      store: store._id,
      user: legacyCustomer._id,
      orderNumber: "ORD-LEGACY-NO-MODEL",
      items: [{ product: product._id, quantity: 2, price: 100, gst: 24, total: 224 }],
      shippingAddress: validShipping,
      paymentMethod: "COD",
      paymentStatus: "Pending",
      totalPrice: 224,
      status: "Pending",
      createdAt: new Date(Date.now() - 2000),
      updatedAt: new Date(Date.now() - 2000),
    });

    const explicitOrder = await Order.create({
      store: store._id,
      user: explicitCustomer._id,
      userModel: "User",
      orderNumber: "ORD-EXPLICIT-MODEL",
      items: [{ product: product._id, quantity: 1, price: 100, gst: 12, total: 112 }],
      shippingAddress: validShipping,
      totalPrice: 112,
      status: "Confirmed",
      createdAt: new Date(Date.now() - 1000),
    });

    await Order.create({
      store: store._id,
      user: customerAccount._id,
      userModel: "CustomerAccount",
      orderNumber: "ORD-CUST-ACC-MODEL",
      items: [{ product: product._id, quantity: 3, price: 100, gst: 36, total: 336 }],
      shippingAddress: validShipping,
      totalPrice: 336,
      status: "Pending",
      createdAt: new Date(),
    });

    // 1. GET /api/admin/dashboard
    const dashRes = await request(app)
      .get("/api/admin/dashboard")
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(dashRes.status).toBe(200);
    const dashByNum = new Map(dashRes.body.recentOrders.map((o) => [o.orderNumber, o]));
    expect(dashByNum.get("ORD-LEGACY-NO-MODEL").user).toMatchObject({
      name: legacyCustomer.name,
      email: legacyCustomer.email,
      companyName: legacyCustomer.companyName,
    });
    expect(dashByNum.get("ORD-EXPLICIT-MODEL").user).toMatchObject({
      name: explicitCustomer.name,
      email: explicitCustomer.email,
      companyName: explicitCustomer.companyName,
    });
    expect(dashByNum.get("ORD-CUST-ACC-MODEL").user).toMatchObject({
      name: customerAccount.name,
      email: customerAccount.email,
      companyName: customerAccount.companyName,
    });

    // 2. GET /api/orders/:id (admin view + customer owner authorization intact)
    const detailRes = await request(app)
      .get(`/api/orders/${legacyOrderId}`)
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.order.user).toMatchObject({
      name: legacyCustomer.name,
      email: legacyCustomer.email,
      companyName: legacyCustomer.companyName,
    });

    // Verify CustomerAccount cannot read explicitCustomer's order (403)
    const forbiddenRes = await request(app)
      .get(`/api/orders/${explicitOrder._id}`)
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${customerAccountToken}`);
    expect(forbiddenRes.status).toBe(403);

    // 3. GET /api/orders/admin/all
    const allOrdersRes = await request(app)
      .get("/api/orders/admin/all")
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(allOrdersRes.status).toBe(200);
    const allByNum = new Map(allOrdersRes.body.orders.map((o) => [o.orderNumber, o]));
    expect(allByNum.get("ORD-LEGACY-NO-MODEL").user.name).toBe(legacyCustomer.name);
    expect(allByNum.get("ORD-CUST-ACC-MODEL").user.name).toBe(customerAccount.name);

    // 4. GET /api/admin/orders
    const adminOrdersRes = await request(app)
      .get("/api/admin/orders")
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(adminOrdersRes.status).toBe(200);
    const adminByNum = new Map(adminOrdersRes.body.orders.map((o) => [o.orderNumber, o]));
    expect(adminByNum.get("ORD-LEGACY-NO-MODEL").user.email).toBe(legacyCustomer.email);

    // 5. GET /api/admin/reports/sales
    const salesRes = await request(app)
      .get("/api/admin/reports/sales")
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(salesRes.status).toBe(200);
    const salesByNum = new Map(salesRes.body.orders.map((o) => [o.orderNumber, o]));
    expect(salesByNum.get("ORD-LEGACY-NO-MODEL").user).toMatchObject({
      name: legacyCustomer.name,
      companyName: legacyCustomer.companyName,
    });
    expect(salesByNum.get("ORD-CUST-ACC-MODEL").user).toMatchObject({
      name: customerAccount.name,
      companyName: customerAccount.companyName,
    });
  });

  it("populates reviewer fields across public/admin review endpoints for legacy (no userModel), explicit User, and CustomerAccount reviews", async () => {
    const legacyReviewId = new mongoose.Types.ObjectId();
    await Review.collection.insertOne({
      _id: legacyReviewId,
      store: store._id,
      user: legacyCustomer._id,
      product: product._id,
      rating: 5,
      comment: "Legacy review without userModel field",
      isApproved: true,
      createdAt: new Date(Date.now() - 2000),
      updatedAt: new Date(Date.now() - 2000),
    });

    await Review.create({
      store: store._id,
      user: explicitCustomer._id,
      userModel: "User",
      product: product._id,
      rating: 4,
      comment: "Explicit User model approved review",
      isApproved: true,
      createdAt: new Date(Date.now() - 1000),
    });

    await Review.create({
      store: store._id,
      user: customerAccount._id,
      userModel: "CustomerAccount",
      product: product._id,
      rating: 5,
      comment: "Tenant CustomerAccount approved review",
      isApproved: true,
      createdAt: new Date(),
    });

    const secondaryProduct = await Product.create({
      store: store._id,
      name: "Paracetamol-RP-PendingReview",
      description: "Second wholesale pack for pending review fixture",
      category: category._id,
      manufacturer: "Cipla",
      expiryDate: new Date(Date.now() + 86400000 * 365),
      mrp: 50,
      distributorPrice: 35,
      stock: 50,
      gstPercentage: 12,
      isActive: true,
    });

    await Review.collection.insertOne({
      store: store._id,
      user: legacyCustomer._id,
      product: secondaryProduct._id,
      rating: 3,
      comment: "Unapproved legacy review must stay hidden publicly",
      isApproved: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // 1. Public GET /api/reviews/:productId
    const pubRes = await request(app)
      .get(`/api/reviews/${product._id}`)
      .set("X-Store-Slug", store.slug);
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.reviews).toHaveLength(3);
    const pubNames = pubRes.body.reviews.map((r) => r.user?.name);
    expect(pubNames).toEqual(
      expect.arrayContaining([legacyCustomer.name, explicitCustomer.name, customerAccount.name])
    );

    // 2. Admin GET /api/admin/reviews?status=all
    const adminRevRes = await request(app)
      .get("/api/admin/reviews?status=all")
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(adminRevRes.status).toBe(200);
    expect(adminRevRes.body.reviews).toHaveLength(4);
    const legacyRev = adminRevRes.body.reviews.find((r) => r._id === legacyReviewId.toString());
    expect(legacyRev.user).toMatchObject({
      name: legacyCustomer.name,
      email: legacyCustomer.email,
    });
    const custRev = adminRevRes.body.reviews.find((r) => r.userModel === "CustomerAccount");
    expect(custRev.user).toMatchObject({
      name: customerAccount.name,
      email: customerAccount.email,
    });
  });

  it("sets userModel: 'CustomerAccount' explicitly on newly created Cart, Wishlist, Order, and Review writes", async () => {
    const cartRes = await request(app)
      .post("/api/cart/add")
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${customerAccountToken}`)
      .send({ productId: product._id.toString(), quantity: 2 });
    expect(cartRes.status).toBe(200);
    const createdCart = await Cart.findOne({ store: store._id, user: customerAccount._id });
    expect(createdCart.userModel).toBe("CustomerAccount");

    const wishRes = await request(app)
      .post(`/api/wishlist/${product._id}`)
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${customerAccountToken}`);
    expect(wishRes.status).toBe(200);
    const createdWishlist = await Wishlist.findOne({ store: store._id, user: customerAccount._id });
    expect(createdWishlist.userModel).toBe("CustomerAccount");

    const orderRes = await request(app)
      .post("/api/orders")
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${customerAccountToken}`)
      .send({ shippingAddress: validShipping, paymentMethod: "COD" });
    expect(orderRes.status).toBe(201);
    const createdOrder = await Order.findById(orderRes.body.order._id);
    expect(createdOrder.userModel).toBe("CustomerAccount");

    createdOrder.status = "Delivered";
    await createdOrder.save();

    const reviewRes = await request(app)
      .post("/api/reviews")
      .set("X-Store-Slug", store.slug)
      .set("Authorization", `Bearer ${customerAccountToken}`)
      .send({
        productId: product._id.toString(),
        rating: 5,
        comment: "Fast wholesale dispatch and authentic batch!",
      });
    expect(reviewRes.status).toBe(201);
    const createdReview = await Review.findById(reviewRes.body.review._id);
    expect(createdReview.userModel).toBe("CustomerAccount");
  });
});
