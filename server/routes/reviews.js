const router = require("express").Router();
const ctrl = require("../controllers/reviewController");
const { requireTenantContext } = require("../middleware/tenantContext");
const {
  protectCustomer,
  protectStaff,
  requirePermission,
} = require("../middleware/auth");
const validate = require("../middleware/validate");
const { validateAddReview } = require("../middleware/validators/review.validators");

router.use(requireTenantContext);

// Admin moderation endpoints (must appear before /:productId)
router.get("/admin/all", protectStaff, requirePermission("catalog:read"), ctrl.getAllReviews);
router.put("/admin/:id/approve", protectStaff, requirePermission("catalog:write"), ctrl.approveReview);
router.delete("/admin/:id", protectStaff, requirePermission("catalog:write"), ctrl.adminDeleteReview);

// Public / customer storefront reviews
router.get("/:productId", ctrl.getProductReviews);
router.post("/", protectCustomer, validateAddReview, validate, ctrl.addReview);
router.delete("/:id", protectCustomer, ctrl.deleteReview);

module.exports = router;
