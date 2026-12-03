/**
 * Generates collision-resistant order numbers.
 *
 * Format: ORD-YYYYMMDD-XXXXXX
 *   - YYYYMMDD  : UTC date at time of generation
 *   - XXXXXX    : 6 uppercase alphanumeric characters from crypto.randomBytes
 *
 * Example: ORD-20261116-X7K2QP
 */

const crypto = require("crypto");

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const SUFFIX_LENGTH = 6;

/**
 * Generates a unique order number using an optional store-configured prefix.
 * @param {string} [prefix="ORD"]
 * @returns {string}  e.g. "ORD-20261116-X7K2QP"
 */
function generateOrderNumber(prefix = "ORD") {
  const cleanPrefix =
    typeof prefix === "string" && /^[A-Z0-9]{2,6}$/.test(prefix.trim().toUpperCase())
      ? prefix.trim().toUpperCase()
      : "ORD";

  // Build YYYYMMDD from UTC date
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const day = String(now.getUTCDate()).padStart(2, "0");
  const datePart = `${year}${month}${day}`;

  // Generate 6 random alphanumeric characters using crypto.randomBytes
  // We draw extra bytes to avoid modulo bias (36 chars → use values < 252)
  const randomChars = [];
  while (randomChars.length < SUFFIX_LENGTH) {
    const bytes = crypto.randomBytes(SUFFIX_LENGTH * 2);
    for (let i = 0; i < bytes.length && randomChars.length < SUFFIX_LENGTH; i++) {
      // Reject values >= 252 to avoid modulo bias (252 = 7 * 36)
      if (bytes[i] < 252) {
        randomChars.push(ALPHABET[bytes[i] % ALPHABET.length]);
      }
    }
  }

  return `${cleanPrefix}-${datePart}-${randomChars.join("")}`;
}

module.exports = generateOrderNumber;
