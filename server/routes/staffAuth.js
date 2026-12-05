const router = require("express").Router();
const { body } = require("express-validator");
const ctrl = require("../controllers/staffAuthController");
const loginThrottle = require("../middleware/loginThrottle");
const validate = require("../middleware/validate");
const { validateActivateOwner } = require("../middleware/validators/platform.validators");

router.post("/login", loginThrottle.forScope("staff"), ctrl.login);
router.get("/stores", ctrl.getStores);
router.post("/logout", ctrl.logout);
router.post(
  "/forgotpassword",
  [body("email").trim().isEmail().withMessage("Please provide a valid email address")],
  validate,
  ctrl.forgotPassword
);
router.put("/resetpassword/:token", validateActivateOwner, validate, ctrl.resetPassword);
router.get("/activate/:token", ctrl.verifyActivationToken);
router.post("/activate", validateActivateOwner, validate, ctrl.activateAccount);
router.put("/activate/:token", validateActivateOwner, validate, ctrl.activateAccount);

module.exports = router;
