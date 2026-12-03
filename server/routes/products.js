const router = require("express").Router();
const ctrl = require("../controllers/productController");
const { requireTenantContext } = require("../middleware/tenantContext");
const {
  protectStaff,
  requirePermission,
  requireOwner,
  optionalStaffContext,
} = require("../middleware/auth");
const upload = require("../middleware/upload");
const validate = require("../middleware/validate");
const {
  validateCreateProduct,
  validateUpdateProduct,
} = require("../middleware/validators/product.validators");

router.use(requireTenantContext);

router.get("/", optionalStaffContext, ctrl.getProducts);
router.get("/featured", ctrl.getFeaturedProducts);
router.get("/:id", optionalStaffContext, ctrl.getProduct);
router.post(
  "/",
  protectStaff,
  requirePermission("catalog:write"),
  upload.single("image"),
  validateCreateProduct,
  validate,
  ctrl.createProduct
);
router.put(
  "/:id",
  protectStaff,
  requirePermission("catalog:write"),
  upload.single("image"),
  validateUpdateProduct,
  validate,
  ctrl.updateProduct
);
router.delete("/:id", protectStaff, requireOwner, ctrl.deleteProduct);

module.exports = router;
