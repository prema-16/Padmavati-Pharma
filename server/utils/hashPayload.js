/**
 * SHA-256 hash of a request payload for idempotency checks.
 *
 * Keys are sorted before serialization so that two objects with the same
 * entries in a different order produce the same digest.
 */

const crypto = require("crypto");

/**
 * Deterministically JSON-stringifies an object (sorted keys, all levels).
 * @param {any} value
 * @returns {string}
 */
function stableStringify(value) {
  if (value === null || value === undefined) return "{}";
  if (typeof value !== "object" || Array.isArray(value)) {
    return JSON.stringify(value);
  }
  const sorted = Object.keys(value)
    .sort()
    .reduce((acc, key) => {
      acc[key] = value[key];
      return acc;
    }, {});
  // Recurse into nested objects
  return JSON.stringify(sorted, (_, v) => {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      return Object.keys(v)
        .sort()
        .reduce((acc, k) => {
          acc[k] = v[k];
          return acc;
        }, {});
    }
    return v;
  });
}

/**
 * Returns the hex-encoded SHA-256 digest of the payload.
 * @param {object|null|undefined} body
 * @returns {string}  64-character hex string
 */
function hashPayload(body) {
  const str = stableStringify(body);
  return crypto.createHash("sha256").update(str, "utf8").digest("hex");
}

module.exports = hashPayload;
