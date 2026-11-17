const router = require("express").Router();
const ctrl = require("../controllers/cartController");
const { protect } = require("../middleware/auth");
const validate = require("../middleware/validate");
const {
  validateAddToCart,
  validateUpdateCart,
} = require("../middleware/validators/cart.validators");

router.use(protect);
router.get("/", ctrl.getCart);
router.post("/add", validateAddToCart, validate, ctrl.addToCart);
router.put("/update", validateUpdateCart, validate, ctrl.updateCart);
router.delete("/remove/:productId", ctrl.removeFromCart);
router.delete("/clear", ctrl.clearCart);

module.exports = router;
