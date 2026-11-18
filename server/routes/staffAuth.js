const router = require("express").Router();
const ctrl = require("../controllers/staffAuthController");
const loginThrottle = require("../middleware/loginThrottle");

router.post("/login", loginThrottle.checkThrottle, ctrl.login);
router.get("/stores", ctrl.getStores);
router.post("/logout", ctrl.logout);

module.exports = router;
