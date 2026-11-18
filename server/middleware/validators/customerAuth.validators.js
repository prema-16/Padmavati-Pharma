const { body, param } = require("express-validator");

const validateCustomerRegister = [
  body("name")
    .trim()
    .notEmpty()
    .withMessage("Name is required")
    .isLength({ max: 100 })
    .withMessage("Name cannot exceed 100 characters"),
  body("email")
    .trim()
    .customSanitizer((val) => (typeof val === "string" ? val.trim().toLowerCase().normalize("NFKC") : val))
    .isEmail()
    .withMessage("Please provide a valid email address"),
  body("password")
    .isLength({ min: 6 })
    .withMessage("Password must be at least 6 characters"),
  body("phone")
    .optional()
    .trim()
    .isLength({ max: 30 })
    .withMessage("Invalid phone number"),
  body("companyName")
    .optional()
    .trim()
    .isLength({ max: 200 })
    .withMessage("Company name cannot exceed 200 characters"),
  body("licenseNumber")
    .optional()
    .trim()
    .isLength({ max: 100 })
    .withMessage("License number cannot exceed 100 characters"),
  body("address")
    .optional()
    .isObject()
    .withMessage("Address must be an object"),
];

const validateCustomerLogin = [
  body("email")
    .trim()
    .isEmail()
    .withMessage("Please provide a valid email address"),
  body("password")
    .notEmpty()
    .withMessage("Password is required"),
];

const validateCustomerChangePassword = [
  body("currentPassword")
    .notEmpty()
    .withMessage("Current password is required"),
  body("newPassword")
    .isLength({ min: 6 })
    .withMessage("New password must be at least 6 characters"),
];

const validateCustomerForgotPassword = [
  body("email")
    .trim()
    .isEmail()
    .withMessage("Please provide a valid email address"),
];

const validateCustomerResetPassword = [
  body("password")
    .isLength({ min: 6 })
    .withMessage("Password must be at least 6 characters"),
];

module.exports = {
  validateCustomerRegister,
  validateCustomerLogin,
  validateCustomerChangePassword,
  validateCustomerForgotPassword,
  validateCustomerResetPassword,
};
