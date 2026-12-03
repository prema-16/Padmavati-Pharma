/**
 * In-memory per-account brute force protection.
 * Throttles after 5 failed login attempts per account in a 15-minute window.
 * Supports tenant-scoped keys to prevent cross-tenant lockout denial-of-service.
 */

const attempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

function makeKey(email, tenantId) {
  if (!email || typeof email !== "string") return "";
  const normEmail = email.toLowerCase().trim().normalize("NFKC");
  const normTenant = tenantId ? tenantId.toString().trim() : "global";
  return `${normTenant}:${normEmail}`;
}

const loginThrottle = {
  recordFailedAttempt(email, tenantId = "global") {
    const key = makeKey(email, tenantId);
    if (!key) return;
    const now = Date.now();
    const record = attempts.get(key) || { count: 0, resetAt: now + WINDOW_MS };

    if (now > record.resetAt) {
      record.count = 1;
      record.resetAt = now + WINDOW_MS;
    } else {
      record.count += 1;
    }

    attempts.set(key, record);
  },

  clearAttempts(email, tenantId = "global") {
    const key = makeKey(email, tenantId);
    if (!key) return;
    attempts.delete(key);
  },

  getAttempts(email, tenantId = "global") {
    const key = makeKey(email, tenantId);
    const record = attempts.get(key);
    if (!record) return 0;
    if (Date.now() > record.resetAt) {
      attempts.delete(key);
      return 0;
    }
    return record.count;
  },

  resetAll() {
    attempts.clear();
  },

  forScope(explicitScope) {
    return async function scopedThrottle(req, res, next) {
      const email = req.body?.email;
      if (typeof email !== "string" || !email.trim()) return next();

      const tenantId = explicitScope || req.storeId || req.tenantId || "global";
      const key = makeKey(email, tenantId);
      const record = attempts.get(key);
      const now = Date.now();

      if (record && now <= record.resetAt && record.count >= MAX_ATTEMPTS) {
        // Artificial delay of 2 seconds to slow down brute-force attempts
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }

      next();
    };
  },

  checkThrottle(req, res, next) {
    return loginThrottle.forScope(null)(req, res, next);
  },
};

module.exports = loginThrottle;
