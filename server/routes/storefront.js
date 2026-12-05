const router = require("express").Router();
const { body } = require("express-validator");
const ctrl = require("../controllers/storefrontController");
const {
  requireTenantContext,
  resolveOptionalTenantContext,
} = require("../middleware/tenantContext");
const validate = require("../middleware/validate");

const validateInquiry = [
  body("name").trim().notEmpty().withMessage("Name is required").isLength({ max: 120 }),
  body("email").trim().isEmail().withMessage("Valid email address is required"),
  body("subject").trim().notEmpty().withMessage("Subject is required").isLength({ max: 160 }),
  body("message").trim().notEmpty().withMessage("Message is required").isLength({ max: 2000 }),
  body("phone").optional().trim().isLength({ max: 30 }),
  body("company").optional().trim().isLength({ max: 160 }),
];

// Public active storefront directory for platform storefront discovery
router.get("/stores", ctrl.getPublicStores);

// Server-resolved public storefront metadata (fails closed on missing, unknown, or suspended tenants)
router.get("/config", requireTenantContext, ctrl.getPublicConfig);

// Persisted partner or storefront contact inquiry (scoped to store when resolved, else platform)
router.post("/inquiries", resolveOptionalTenantContext, validateInquiry, validate, ctrl.submitInquiry);

module.exports = router;
