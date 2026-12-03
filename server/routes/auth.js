const router = require("express").Router();
const ctrl = require("../controllers/authController");
const { protect } = require("../middleware/auth");
const validate = require("../middleware/validate");
const loginThrottle = require("../middleware/loginThrottle");
const {
  validateRegister,
  validateLogin,
  validateChangePassword,
  validateForgotPassword,
  validateResetPassword,
} = require("../middleware/validators/auth.validators");

router.post("/register", validateRegister, validate, ctrl.register);
router.post("/login", validateLogin, validate, loginThrottle.checkThrottle, ctrl.login);
router.post("/logout", protect, ctrl.logout);
router.get("/me", protect, ctrl.getMe);
router.put("/updateprofile", protect, ctrl.updateProfile);
router.put("/changepassword", protect, validateChangePassword, validate, ctrl.changePassword);
router.post("/forgotpassword", validateForgotPassword, validate, ctrl.forgotPassword);
router.put("/resetpassword/:token", validateResetPassword, validate, ctrl.resetPassword);

module.exports = router;
