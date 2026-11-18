const router = require("express").Router();
const ctrl = require("../controllers/customerAuthController");
const { protectCustomer } = require("../middleware/auth");
const { requireTenantContext } = require("../middleware/tenantContext");
const validate = require("../middleware/validate");
const loginThrottle = require("../middleware/loginThrottle");
const {
  validateCustomerRegister,
  validateCustomerLogin,
  validateCustomerChangePassword,
  validateCustomerForgotPassword,
  validateCustomerResetPassword,
} = require("../middleware/validators/customerAuth.validators");

// Enforce mandatory pharmacy tenant context on all customer storefront auth routes
router.use(requireTenantContext);

router.post("/register", validateCustomerRegister, validate, ctrl.register);
router.post("/login", loginThrottle.checkThrottle, validateCustomerLogin, validate, ctrl.login);
router.get("/me", protectCustomer, ctrl.getMe);
router.post("/logout", protectCustomer, ctrl.logout);
router.put("/updateprofile", protectCustomer, ctrl.updateProfile);
router.put("/changepassword", protectCustomer, validateCustomerChangePassword, validate, ctrl.changePassword);
router.post("/forgotpassword", validateCustomerForgotPassword, validate, ctrl.forgotPassword);
router.put("/resetpassword/:token", validateCustomerResetPassword, validate, ctrl.resetPassword);

module.exports = router;
