const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const { protect, authorize } = require("../../middleware/auth");
const User = require("../../models/User");

describe("Auth Middleware Unit Tests", () => {
  let user;

  beforeEach(async () => {
    user = await User.create({
      name: "Test Auth User",
      email: "authuser@example.com",
      password: "Password123!",
      role: "customer",
      isActive: true,
      tokenVersion: 1,
    });
  });

  it("should reject request with no authorization header", async () => {
    const req = { headers: {} };
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    const next = jest.fn();

    await protect(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/no token/i) }));
    expect(next).not.toHaveBeenCalled();
  });

  it("should reject request with expired or invalid token", async () => {
    const req = { headers: { authorization: "Bearer invalid.jwt.token" } };
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    const next = jest.fn();

    await protect(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/invalid or expired/i) }));
  });

  it("should pass request with valid token and matching tokenVersion", async () => {
    const token = jwt.sign(
      { id: user._id, role: user.role, tokenVersion: user.tokenVersion },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    const req = { headers: { authorization: `Bearer ${token}` } };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();

    await protect(req, res, next);
    expect(next).toHaveBeenCalled();
    expect(req.user._id.toString()).toBe(user._id.toString());
  });

  it("should reject request when tokenVersion is outdated (revoked session)", async () => {
    const staleToken = jwt.sign(
      { id: user._id, role: user.role, tokenVersion: 0 }, // Outdated version!
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    const req = { headers: { authorization: `Bearer ${staleToken}` } };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();

    await protect(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/revoked/i) }));
    expect(next).not.toHaveBeenCalled();
  });

  it("should reject request if user account is deactivated", async () => {
    user.isActive = false;
    await user.save();

    const token = jwt.sign(
      { id: user._id, role: user.role, tokenVersion: user.tokenVersion },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    const req = { headers: { authorization: `Bearer ${token}` } };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();

    await protect(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/deactivated/i) }));
  });

  it("authorize middleware should allow authorized role and block unauthorized role", () => {
    const req = { user: { role: "customer" } };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();

    // Check allow
    authorize("customer", "staff")(req, res, next);
    expect(next).toHaveBeenCalled();

    // Check block
    const nextBlock = jest.fn();
    authorize("owner")(req, res, nextBlock);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(nextBlock).not.toHaveBeenCalled();
  });
});
