const scrubSecrets = require("../../utils/scrubSecrets");

describe("scrubSecrets Utility", () => {
  it("should redact sensitive fields", () => {
    const input = {
      name: "John Doe",
      email: "john@example.com",
      password: "SuperSecretPassword123!",
      token: "jwt-token-string",
      resetPasswordToken: "sha-hash-token",
      nested: {
        currentPassword: "oldpassword",
        publicData: "visible",
      },
    };

    const scrubbed = scrubSecrets(input);

    expect(scrubbed.name).toBe("John Doe");
    expect(scrubbed.email).toBe("john@example.com");
    expect(scrubbed.password).toBe("[REDACTED]");
    expect(scrubbed.token).toBe("[REDACTED]");
    expect(scrubbed.resetPasswordToken).toBe("[REDACTED]");
    expect(scrubbed.nested.currentPassword).toBe("[REDACTED]");
    expect(scrubbed.nested.publicData).toBe("visible");
  });

  it("should handle null and undefined safely", () => {
    expect(scrubSecrets(null)).toBeNull();
    expect(scrubSecrets(undefined)).toBeUndefined();
  });

  it("should handle arrays with sensitive fields", () => {
    const input = [
      { user: "Alice", password: "123" },
      { user: "Bob", password: "456" },
    ];
    const scrubbed = scrubSecrets(input);
    expect(scrubbed[0].password).toBe("[REDACTED]");
    expect(scrubbed[1].password).toBe("[REDACTED]");
    expect(scrubbed[0].user).toBe("Alice");
  });
});
