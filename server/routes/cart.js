const router = require("express").Router();
const ctrl = require("../controllers/cartController");
const { requireTenantContext } = require("../middleware/tenantContext");
const { protectCustomer } = require("../middleware/auth");
const validate = require("../middleware/validate");
const {
  validateAddToCart,
  validateUpdateCart,
} = require("../middleware/validators/cart.validators");

router.use(requireTenantContext, protectCustomer);

router.get("/", ctrl.getCart);
router.post("/add", validateAddToCart, validate, ctrl.addToCart);
router.put("/update", validateUpdateCart, validate, ctrl.updateCart);
router.delete("/remove/:productId", ctrl.removeFromCart);
router.delete("/clear", ctrl.clearCart);

module.exports = router;
