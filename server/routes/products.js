const router = require("express").Router();
const ctrl = require("../controllers/productController");
const { protect, authorize } = require("../middleware/auth");
const upload = require("../middleware/upload");
const validate = require("../middleware/validate");
const {
  validateCreateProduct,
  validateUpdateProduct,
} = require("../middleware/validators/product.validators");

router.get("/", ctrl.getProducts);
router.get("/featured", ctrl.getFeaturedProducts);
router.get("/:id", ctrl.getProduct);
router.post(
  "/",
  protect,
  authorize("owner", "staff"),
  upload.single("image"),
  validateCreateProduct,
  validate,
  ctrl.createProduct
);
router.put(
  "/:id",
  protect,
  authorize("owner", "staff"),
  upload.single("image"),
  validateUpdateProduct,
  validate,
  ctrl.updateProduct
);
router.delete("/:id", protect, authorize("owner"), ctrl.deleteProduct);

module.exports = router;
