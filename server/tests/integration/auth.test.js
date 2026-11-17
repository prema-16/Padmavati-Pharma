const request = require("supertest");
const app = require("../../index");
const User = require("../../models/User");

describe("Auth Integration Tests", () => {
  it("should register a new user successfully", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Test Customer",
        email: "customer@example.com",
        password: "Password123!",
        companyName: "Test Pharmacy",
        phone: "9876543210",
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.token).toBeDefined();
    expect(res.body.user.email).toBe("customer@example.com");
  });

  it("should reject register with short password (<8 chars)", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Short Pwd",
        email: "short@example.com",
        password: "123",
      });

    expect(res.status).toBe(422);
    expect(res.body.success).toBe(false);
    expect(res.body.errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: "password" })])
    );
  });

  it("should reject duplicate registration email", async () => {
    await request(app)
      .post("/api/auth/register")
      .send({
        name: "User One",
        email: "dup@example.com",
        password: "Password123!",
      });

    const res = await request(app)
      .post("/api/auth/register")
      .send({
        name: "User Two",
        email: "dup@example.com",
        password: "Password123!",
      });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/already registered/i);
  });

  it("should login with valid credentials and return token", async () => {
    await request(app)
      .post("/api/auth/register")
      .send({
        name: "Login User",
        email: "login@example.com",
        password: "Password123!",
      });

    const res = await request(app)
      .post("/api/auth/login")
      .send({
        email: "login@example.com",
        password: "Password123!",
      });

    expect(res.status).toBe(200);
    expect(res.body.token).toBeDefined();
  });

  it("should reject login with wrong password", async () => {
    await request(app)
      .post("/api/auth/register")
      .send({
        name: "Wrong Pwd User",
        email: "wrongpwd@example.com",
        password: "Password123!",
      });

    const res = await request(app)
      .post("/api/auth/login")
      .send({
        email: "wrongpwd@example.com",
        password: "IncorrectPassword",
      });

    expect(res.status).toBe(401);
  });

  it("should invalidate old token after logout", async () => {
    const regRes = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Logout User",
        email: "logout@example.com",
        password: "Password123!",
      });

    const token = regRes.body.token;

    // Verify token works on /me
    const meResBefore = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${token}`);
    expect(meResBefore.status).toBe(200);

    // Call logout endpoint
    const logoutRes = await request(app)
      .post("/api/auth/logout")
      .set("Authorization", `Bearer ${token}`);
    expect(logoutRes.status).toBe(200);

    // Verify same token is now rejected
    const meResAfter = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${token}`);
    expect(meResAfter.status).toBe(401);
    expect(meResAfter.body.message).toMatch(/session revoked/i);
  });

  it("should invalidate old token after password change", async () => {
    const regRes = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Change Pwd User",
        email: "changepwd@example.com",
        password: "OldPassword123!",
      });

    const oldToken = regRes.body.token;

    // Change password
    const changeRes = await request(app)
      .put("/api/auth/changepassword")
      .set("Authorization", `Bearer ${oldToken}`)
      .send({
        currentPassword: "OldPassword123!",
        newPassword: "NewPassword123!",
      });
    expect(changeRes.status).toBe(200);
    const newToken = changeRes.body.token;

    // Old token should be rejected
    const testOld = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${oldToken}`);
    expect(testOld.status).toBe(401);

    // New token should be accepted
    const testNew = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${newToken}`);
    expect(testNew.status).toBe(200);
  });
});
