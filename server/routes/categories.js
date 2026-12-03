const router = require("express").Router();
const ctrl = require("../controllers/categoryController");
const { requireTenantContext } = require("../middleware/tenantContext");
const {
  protectStaff,
  requirePermission,
  requireOwner,
} = require("../middleware/auth");
const validate = require("../middleware/validate");
const {
  validateCreateCategory,
  validateUpdateCategory,
} = require("../middleware/validators/category.validators");

router.use(requireTenantContext);

router.get("/", ctrl.getCategories);
router.get("/all", protectStaff, requirePermission("catalog:read"), ctrl.getAllCategories);
router.post("/", protectStaff, requirePermission("catalog:write"), validateCreateCategory, validate, ctrl.createCategory);
router.put("/:id", protectStaff, requirePermission("catalog:write"), validateUpdateCategory, validate, ctrl.updateCategory);
router.delete("/:id", protectStaff, requireOwner, ctrl.deleteCategory);

module.exports = router;
