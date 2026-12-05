const router = require("express").Router();
const ctrl = require("../controllers/adminController");
const orderCtrl = require("../controllers/orderController");
const reviewCtrl = require("../controllers/reviewController");
const { requireTenantContext } = require("../middleware/tenantContext");
const {
  protectStaff,
  requirePermission,
  requireOwner,
} = require("../middleware/auth");
const validate = require("../middleware/validate");
const { validateUpdateUserRole } = require("../middleware/validators/admin.validators");
const { validateUpdateOrderStatus } = require("../middleware/validators/order.validators");
const { validateStoreSettings } = require("../middleware/validators/platform.validators");

router.use(requireTenantContext, protectStaff);

router.get("/dashboard", requirePermission("reports:view"), ctrl.getDashboard);
router.get("/settings", requirePermission("settings:manage"), ctrl.getStoreSettings);
router.put("/settings", requirePermission("settings:manage"), validateStoreSettings, validate, ctrl.updateStoreSettings);
router.get("/users", requirePermission("orders:read"), ctrl.getUsers);
router.put("/users/:id/role", requireOwner, validateUpdateUserRole, validate, ctrl.updateUserRole);
router.put("/users/:id/toggle", requireOwner, ctrl.toggleUserStatus);
router.get("/orders", requirePermission("orders:read"), orderCtrl.getAllOrders);
router.put("/orders/:id/status", requirePermission("orders:manage"), validateUpdateOrderStatus, validate, orderCtrl.updateOrderStatus);
router.get("/reviews", requirePermission("catalog:read"), reviewCtrl.getAllReviews);
router.put("/reviews/:id/approve", requirePermission("catalog:write"), reviewCtrl.approveReview);
router.delete("/reviews/:id", requirePermission("catalog:write"), reviewCtrl.adminDeleteReview);
router.get("/reports/sales", requirePermission("reports:view"), ctrl.getSalesReport);
router.get("/inventory-logs", requirePermission("inventory:read"), ctrl.getInventoryLogs);
router.post("/inventory/:productId/adjust", requirePermission("inventory:adjust"), ctrl.adjustInventoryStock);
router.get("/inquiries", requirePermission("orders:read"), ctrl.getInquiries);
router.put("/inquiries/:id/status", requirePermission("orders:manage"), ctrl.updateInquiryStatus);

module.exports = router;
