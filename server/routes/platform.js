const router = require("express").Router();
const ctrl = require("../controllers/platformController");
const { protectSuperAdmin } = require("../middleware/auth");
const loginThrottle = require("../middleware/loginThrottle");
const validate = require("../middleware/validate");
const {
  validateCreateStore,
  validateUpdateStoreStatus,
  validateUpdateStoreDomain,
} = require("../middleware/validators/platform.validators");

// Public platform auth
router.post("/auth/login", loginThrottle.forScope("superadmin"), ctrl.login);

// Protected Super Admin operations
router.use(protectSuperAdmin);

router.post("/stores", validateCreateStore, validate, ctrl.createStore);
router.get("/stores", ctrl.listStores);
router.get("/stores/:id", ctrl.getStore);
router.put("/stores/:id/status", validateUpdateStoreStatus, validate, ctrl.updateStoreStatus);
router.put("/stores/:id/domain", validateUpdateStoreDomain, validate, ctrl.updateStoreDomain);
router.post("/stores/:id/resend-activation", ctrl.resendOwnerActivation);
router.get("/audit-logs", ctrl.listAuditLogs);
router.get("/metrics", ctrl.getMetrics);

module.exports = router;
