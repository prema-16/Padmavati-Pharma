const { body, param, query, validationResult } = require("express-validator");

const validateCreateProduct = [
  body("name")
    .trim()
    .notEmpty()
    .withMessage("Product name is required")
    .isLength({ max: 200 }),
  body("description").trim().notEmpty().withMessage("Description is required"),
  body("category").isMongoId().withMessage("Valid category ID is required"),
  body("manufacturer")
    .trim()
    .notEmpty()
    .withMessage("Manufacturer is required"),
  body("expiryDate")
    .isISO8601()
    .withMessage("Valid expiry date is required"),
  body("mrp")
    .isFloat({ min: 0 })
    .withMessage("MRP must be a non-negative number"),
  body("distributorPrice")
    .isFloat({ min: 0 })
    .withMessage("Distributor price must be a non-negative number"),
  body("stock")
    .isInt({ min: 0 })
    .withMessage("Stock must be a non-negative integer"),
  body("gstPercentage")
    .optional()
    .isFloat({ min: 0, max: 100 })
    .withMessage("GST must be 0-100"),
  body("discount")
    .optional()
    .isFloat({ min: 0, max: 100 })
    .withMessage("Discount must be 0-100"),
];

const validateUpdateProduct = [
  body("name").optional().trim().notEmpty().isLength({ max: 200 }),
  body("mrp")
    .optional()
    .isFloat({ min: 0 })
    .withMessage("MRP must be a non-negative number"),
  body("distributorPrice")
    .optional()
    .isFloat({ min: 0 })
    .withMessage("Distributor price must be non-negative"),
  body("stock")
    .optional()
    .isInt({ min: 0 })
    .withMessage("Stock must be a non-negative integer"),
  body("gstPercentage").optional().isFloat({ min: 0, max: 100 }),
  body("discount").optional().isFloat({ min: 0, max: 100 }),
  body("expiryDate")
    .optional()
    .isISO8601()
    .withMessage("Valid expiry date required"),
];

module.exports = {
  validateCreateProduct,
  validateUpdateProduct,
};
