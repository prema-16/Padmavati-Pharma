/**
 * Recursively redacts sensitive keys and database connection-string credentials
 * from objects and strings before logging or reporting.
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
  "mongoUri",
  "connectionString",
  "databaseUri",
  "uri",
  "apiKey",
  "api_key",
  "accessToken",
  "refreshToken",
  "idempotencyKey",
  "authToken",
  "approvalToken",
  "productionApprovalToken",
  "legacyIndexDropToken",
  "confirmToken",
  "activationToken",
  "rawToken",
  "rawSetupToken",
  "activationUrl",
  "provisionalPassword",
]);

const MONGO_URI_AUTH_RE = /(mongodb(?:\+srv)?:\/\/)([^/\s,;]+)@/gi;
const ENV_SECRET_ASSIGN_RE = /\b(MONGO_URI|JWT_SECRET|EMAIL_PASS|CLOUDINARY_API_SECRET|MIGRATION_PROD_APPROVAL_TOKEN|LEGACY_INDEX_DROP_TOKEN)\s*=\s*([^\s,;]+)/gi;

/**
 * Redacts embedded credentials from MongoDB URIs and inline secret assignments.
 * @param {string} value
 * @returns {string}
 */
function redactConnectionString(value) {
  if (typeof value !== "string") return value;
  return value
    .replace(MONGO_URI_AUTH_RE, "$1[REDACTED]@")
    .replace(ENV_SECRET_ASSIGN_RE, "$1=[REDACTED]");
}

/**
 * @param {any} obj - The value to scrub
 * @param {number} depth - Current recursion depth (max 10)
 * @returns {any} A new value with sensitive fields and URI credentials redacted
 */
function scrubSecrets(obj, depth = 0) {
  if (depth > 10) return obj; // prevent infinite recursion
  if (obj === null || obj === undefined) return obj;
  if (typeof obj === "string") return redactConnectionString(obj);
  if (typeof obj !== "object") return obj;
  if (obj instanceof Date) return obj;
  if (Array.isArray(obj)) return obj.map((item) => scrubSecrets(item, depth + 1));

  const result = {};
  for (const [key, value] of Object.entries(obj)) {
    if (SENSITIVE_KEYS.has(key)) {
      result[key] = "[REDACTED]";
    } else if (typeof value === "object" && value !== null) {
      result[key] = scrubSecrets(value, depth + 1);
    } else if (typeof value === "string") {
      result[key] = redactConnectionString(value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

module.exports = scrubSecrets;
module.exports.redactConnectionString = redactConnectionString;
