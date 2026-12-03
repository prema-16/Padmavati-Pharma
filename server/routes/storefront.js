const router = require("express").Router();
const ctrl = require("../controllers/storefrontController");
const { requireTenantContext } = require("../middleware/tenantContext");

// Server-resolved public storefront metadata (fails closed on missing, unknown, or suspended tenants)
router.get("/config", requireTenantContext, ctrl.getPublicConfig);

module.exports = router;
