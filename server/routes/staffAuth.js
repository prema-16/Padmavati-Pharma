const router = require("express").Router();
const ctrl = require("../controllers/staffAuthController");
const loginThrottle = require("../middleware/loginThrottle");
const validate = require("../middleware/validate");
const { validateActivateOwner } = require("../middleware/validators/platform.validators");

router.post("/login", loginThrottle.forScope("staff"), ctrl.login);
router.get("/stores", ctrl.getStores);
router.post("/logout", ctrl.logout);
router.get("/activate/:token", ctrl.verifyActivationToken);
router.post("/activate", validateActivateOwner, validate, ctrl.activateAccount);
router.put("/activate/:token", validateActivateOwner, validate, ctrl.activateAccount);

module.exports = router;
