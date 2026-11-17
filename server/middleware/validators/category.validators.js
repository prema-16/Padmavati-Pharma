const { body, param, query, validationResult } = require("express-validator");

const validateCreateCategory = [
  body("name")
    .trim()
    .notEmpty()
    .withMessage("Category name is required")
    .isLength({ max: 100 }),
  body("description").optional().trim().isLength({ max: 500 }),
];

const validateUpdateCategory = [
  body("name").optional().trim().notEmpty().isLength({ max: 100 }),
  body("description").optional().trim().isLength({ max: 500 }),
  body("isActive").optional().isBoolean(),
];

module.exports = {
  validateCreateCategory,
  validateUpdateCategory,
};
