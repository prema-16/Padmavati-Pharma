const router = require("express").Router();
const ctrl = require("../controllers/orderController");
const { protect, authorize } = require("../middleware/auth");
const validate = require("../middleware/validate");
const idempotency = require("../middleware/idempotency");
const {
  validatePlaceOrder,
  validateUpdateOrderStatus,
} = require("../middleware/validators/order.validators");

router.use(protect);
router.post("/", idempotency("POST:/api/orders"), validatePlaceOrder, validate, ctrl.placeOrder);
router.get("/", ctrl.getMyOrders);
router.get("/:id", ctrl.getOrder);
router.put("/:id/cancel", ctrl.cancelOrder);

// Admin
router.get("/admin/all", authorize("owner", "staff"), ctrl.getAllOrders);
router.put("/admin/:id/status", authorize("owner", "staff"), validateUpdateOrderStatus, validate, ctrl.updateOrderStatus);

module.exports = router;
