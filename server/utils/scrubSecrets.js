/**
 * Recursively redacts sensitive keys from any object before logging.
 * This prevents passwords, tokens, and credentials from appearing in logs.
 */

const SENSITIVE_KEYS = new Set([
  "password",
  "newPassword",
  "currentPassword",
  "confirmPassword",
  "token",
  "resetPasswordToken",
  "emailVerificationToken",
  "authorization",
  "Authorization",
  "jwt",
  "JWT",
  "secret",
  "JWT_SECRET",
  "CLOUDINARY_API_SECRET",
  "api_secret",
  "apiSecret",
  "EMAIL_PASS",
  "MONGO_URI",
  "apiKey",
  "api_key",
  "accessToken",
  "refreshToken",
  "idempotencyKey",
]);

/**
 * @param {any} obj - The value to scrub
 * @param {number} depth - Current recursion depth (max 10)
 * @returns {any} A new object with sensitive values replaced by "[REDACTED]"
 */
function scrubSecrets(obj, depth = 0) {
  if (depth > 10) return obj; // prevent infinite recursion
  if (obj === null || obj === undefined) return obj;
  if (typeof obj !== "object") return obj;
  if (Array.isArray(obj)) return obj.map((item) => scrubSecrets(item, depth + 1));

  const result = {};
  for (const [key, value] of Object.entries(obj)) {
    if (SENSITIVE_KEYS.has(key)) {
      result[key] = "[REDACTED]";
    } else if (typeof value === "object" && value !== null) {
      result[key] = scrubSecrets(value, depth + 1);
    } else {
      result[key] = value;
    }
  }
  return result;
}

module.exports = scrubSecrets;
