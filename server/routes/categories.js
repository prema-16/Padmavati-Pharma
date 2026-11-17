const router = require("express").Router();
const ctrl = require("../controllers/categoryController");
const { protect, authorize } = require("../middleware/auth");
const validate = require("../middleware/validate");
const {
  validateCreateCategory,
  validateUpdateCategory,
} = require("../middleware/validators/category.validators");

router.get("/", ctrl.getCategories);
router.get("/all", protect, authorize("owner", "staff"), ctrl.getAllCategories);
router.post("/", protect, authorize("owner", "staff"), validateCreateCategory, validate, ctrl.createCategory);
router.put("/:id", protect, authorize("owner", "staff"), validateUpdateCategory, validate, ctrl.updateCategory);
router.delete("/:id", protect, authorize("owner"), ctrl.deleteCategory);

module.exports = router;
