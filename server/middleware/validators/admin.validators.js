const { body, param, query, validationResult } = require("express-validator");

const validateUpdateUserRole = [
  body("role")
    .isIn(["owner", "admin", "manager", "staff"])
    .withMessage("Role must be owner, admin, manager, or staff"),
];

module.exports = {
  validateUpdateUserRole,
};
