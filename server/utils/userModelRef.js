const USER_MODEL_ENUM = ["User", "CustomerAccount"];
const USER_MODEL_FALLBACK_VIRTUAL = "_resolvedUserModel";

/**
 * Resolves the Mongoose refPath field/virtual name on Order, Cart, Wishlist,
 * and Review documents so documents lacking `userModel` populate as `"User"`.
 *
 * Mongoose requires function `refPath` callbacks to return a path/virtual on the
 * document rather than a model name directly. When `userModel` is populated
 * (`"User"` or `"CustomerAccount"`), populate reads `userModel`; otherwise it
 * reads `_resolvedUserModel` which falls back to `"User"`.
 *
 * Precondition: queries calling `.populate("user")` must not project out `userModel`.
 *
 * @param {object} doc - Hydrated Mongoose document or lean POJO.
 * @returns {string} Path name on `doc` yielding the target Mongoose model name.
 */
function resolveUserRefPath(doc) {
  return doc && doc.userModel ? "userModel" : USER_MODEL_FALLBACK_VIRTUAL;
}

/**
 * Attaches the fallback virtual used by `resolveUserRefPath` without setting a
 * schema default on `userModel`, keeping unmigrated documents distinguishable on disk.
 *
 * @param {import("mongoose").Schema} schema - Target Mongoose schema.
 */
function registerUserModelFallbackVirtual(schema) {
  schema.virtual(USER_MODEL_FALLBACK_VIRTUAL).get(function () {
    return this.userModel || "User";
  });
}

module.exports = {
  USER_MODEL_ENUM,
  USER_MODEL_FALLBACK_VIRTUAL,
  resolveUserRefPath,
  registerUserModelFallbackVirtual,
};
