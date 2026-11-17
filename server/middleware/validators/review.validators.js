const { body, param, query, validationResult } = require("express-validator");

const validateAddReview = [
  body("productId").isMongoId().withMessage("Valid product ID is required"),
  body("rating")
    .isInt({ min: 1, max: 5 })
    .withMessage("Rating must be an integer between 1 and 5"),
  body("comment")
    .trim()
    .isLength({ min: 10 })
    .withMessage("Comment must be at least 10 characters"),
];

module.exports = {
  validateAddReview,
};
