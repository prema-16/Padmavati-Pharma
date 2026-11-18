const router = require("express").Router();
const ctrl = require("../controllers/platformController");
const { protectSuperAdmin } = require("../middleware/auth");
const loginThrottle = require("../middleware/loginThrottle");

// Public platform auth
router.post("/auth/login", loginThrottle.checkThrottle, ctrl.login);

// Protected Super Admin operations
router.use(protectSuperAdmin);

router.post("/stores", ctrl.createStore);
router.get("/stores", ctrl.listStores);
router.get("/stores/:id", ctrl.getStore);
router.put("/stores/:id/status", ctrl.updateStoreStatus);
router.get("/metrics", ctrl.getMetrics);

module.exports = router;
