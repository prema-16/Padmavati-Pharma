const { body, param, query, validationResult } = require("express-validator");

const validatePlaceOrder = [
  body("shippingAddress")
    .notEmpty()
    .withMessage("Shipping address is required")
    .bail()
    .isObject()
    .withMessage("Shipping address must be an object"),
  body("shippingAddress.companyName")
    .optional()
    .isString()
    .trim(),
  body("shippingAddress.contactPerson")
    .optional()
    .isString()
    .trim(),
  body("shippingAddress.phone")
    .optional()
    .isString()
    .trim(),
  body("shippingAddress.country")
    .optional()
    .isString()
    .trim(),
  body("shippingAddress.street")
    .isString()
    .trim()
    .notEmpty()
    .withMessage("Street is required"),
  body("shippingAddress.city")
    .isString()
    .trim()
    .notEmpty()
    .withMessage("City is required"),
  body("shippingAddress.state")
    .isString()
    .trim()
    .notEmpty()
    .withMessage("State is required"),
  body("shippingAddress.zipCode")
    .isString()
    .trim()
    .notEmpty()
    .withMessage("ZIP code is required"),
  body("paymentMethod")
    .optional()
    .isIn(["COD", "Bank Transfer", "Credit"])
    .withMessage("Invalid payment method"),
  body("notes")
    .optional()
    .isString()
    .trim()
    .isLength({ max: 1000 })
    .withMessage("Notes must be 1000 characters or fewer"),
];

const validateUpdateOrderStatus = [
  body("status")
    .isIn(["Pending", "Confirmed", "Packed", "Shipped", "Delivered", "Cancelled"])
    .withMessage("Invalid status"),
  body("paymentStatus")
    .optional()
    .isIn(["Pending", "Paid", "Failed"])
    .withMessage("Invalid payment status"),
  body("trackingNumber")
    .optional()
    .isString()
    .trim()
    .isLength({ max: 120 })
    .withMessage("Tracking number must be 120 characters or fewer"),
  body("notes")
    .optional()
    .isString()
    .trim()
    .isLength({ max: 1000 })
    .withMessage("Notes must be 1000 characters or fewer"),
];

module.exports = {
  validatePlaceOrder,
  validateUpdateOrderStatus,
};
