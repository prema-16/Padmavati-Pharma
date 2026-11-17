/**
 * In-memory per-account brute force protection.
 * Throttles after 5 failed login attempts per email in a 15-minute window.
 */

const attempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

const loginThrottle = {
  recordFailedAttempt(email) {
    if (!email) return;
    const key = email.toLowerCase().trim();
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

  clearAttempts(email) {
    if (!email) return;
    attempts.delete(email.toLowerCase().trim());
  },

  async checkThrottle(req, res, next) {
    const email = req.body?.email;
    if (!email) return next();

    const key = email.toLowerCase().trim();
    const record = attempts.get(key);
    const now = Date.now();

    if (record && now <= record.resetAt && record.count >= MAX_ATTEMPTS) {
      // Artificial delay of 2 seconds to slow down brute-force attempts
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }

    next();
  },
};

module.exports = loginThrottle;
