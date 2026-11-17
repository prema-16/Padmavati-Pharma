const { body, param, query, validationResult } = require("express-validator");

const validateUpdateUserRole = [
  body("role")
    .isIn(["owner", "staff", "customer"])
    .withMessage("Role must be owner, staff, or customer"),
];

module.exports = {
  validateUpdateUserRole,
};
