const request = require("supertest");
const express = require("express");
const validate = require("../../middleware/validate");
const {
  validateRegister,
  validateLogin,
  validateChangePassword,
} = require("../../middleware/validators/auth.validators");
const {
  validateAddToCart,
  validateUpdateCart,
} = require("../../middleware/validators/cart.validators");
const {
  validateCreateCategory,
} = require("../../middleware/validators/category.validators");
const {
  validateUpdateUserRole,
} = require("../../middleware/validators/admin.validators");

describe("Validator Unit Tests", () => {
  let app;

  beforeEach(() => {
    app = express();
    app.use(express.json());

    app.post("/test/register", validateRegister, validate, (req, res) => res.json({ ok: true }));
    app.post("/test/login", validateLogin, validate, (req, res) => res.json({ ok: true }));
    app.post("/test/change-password", validateChangePassword, validate, (req, res) => res.json({ ok: true }));
    app.post("/test/cart-add", validateAddToCart, validate, (req, res) => res.json({ ok: true }));
    app.post("/test/cart-update", validateUpdateCart, validate, (req, res) => res.json({ ok: true }));
    app.post("/test/category", validateCreateCategory, validate, (req, res) => res.json({ ok: true }));
    app.post("/test/user-role", validateUpdateUserRole, validate, (req, res) => res.json({ ok: true }));
  });

  it("should reject register without name and invalid email", async () => {
    const res = await request(app).post("/test/register").send({
      name: "",
      email: "not-an-email",
      password: "pass",
    });
    expect(res.status).toBe(422);
    expect(res.body.errors.some((e) => e.field === "name")).toBe(true);
    expect(res.body.errors.some((e) => e.field === "email")).toBe(true);
    expect(res.body.errors.some((e) => e.field === "password")).toBe(true);
  });

  it("should accept valid register payload", async () => {
    const res = await request(app).post("/test/register").send({
      name: "Valid User",
      email: "valid@example.com",
      password: "ValidPassword123!",
    });
    expect(res.status).toBe(200);
  });

  it("should reject cart quantity <= 0", async () => {
    const res = await request(app).post("/test/cart-add").send({
      productId: "507f1f77bcf86cd799439011",
      quantity: -2,
    });
    expect(res.status).toBe(422);
    expect(res.body.errors.some((e) => e.field === "quantity")).toBe(true);
  });

  it("should reject invalid user role escalation", async () => {
    const res = await request(app).post("/test/user-role").send({
      role: "super_hacker_admin",
    });
    expect(res.status).toBe(422);
    expect(res.body.errors.some((e) => e.field === "role")).toBe(true);
  });

  it("should accept valid user role", async () => {
    const res = await request(app).post("/test/user-role").send({
      role: "staff",
    });
    expect(res.status).toBe(200);
  });
});
