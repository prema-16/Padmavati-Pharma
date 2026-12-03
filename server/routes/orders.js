const router = require("express").Router();
const ctrl = require("../controllers/orderController");
const { requireTenantContext } = require("../middleware/tenantContext");
const {
  protectCustomer,
  protectStaff,
  protectCustomerOrStaff,
  requirePermission,
} = require("../middleware/auth");
const validate = require("../middleware/validate");
const idempotency = require("../middleware/idempotency");
const {
  validatePlaceOrder,
  validateUpdateOrderStatus,
} = require("../middleware/validators/order.validators");

router.use(requireTenantContext);

// Admin / staff management endpoints (must appear before /:id)
router.get("/admin/all", protectStaff, requirePermission("orders:read"), ctrl.getAllOrders);
router.put("/admin/:id/status", protectStaff, requirePermission("orders:manage"), validateUpdateOrderStatus, validate, ctrl.updateOrderStatus);

// Customer ordering lifecycle
router.post("/", protectCustomer, validatePlaceOrder, validate, idempotency("POST:/api/orders"), ctrl.placeOrder);
router.get("/", protectCustomer, ctrl.getMyOrders);
router.get("/:id", protectCustomerOrStaff, ctrl.getOrder);
router.put("/:id/cancel", protectCustomer, ctrl.cancelOrder);

module.exports = router;
