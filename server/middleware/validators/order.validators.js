const { body, param, query, validationResult } = require("express-validator");

const validatePlaceOrder = [
  body("shippingAddress")
    .notEmpty()
    .withMessage("Shipping address is required"),
  body("shippingAddress.street")
    .trim()
    .notEmpty()
    .withMessage("Street is required"),
  body("shippingAddress.city")
    .trim()
    .notEmpty()
    .withMessage("City is required"),
  body("shippingAddress.state")
    .trim()
    .notEmpty()
    .withMessage("State is required"),
  body("shippingAddress.zipCode")
    .trim()
    .notEmpty()
    .withMessage("ZIP code is required"),
  body("paymentMethod")
    .optional()
    .isIn(["COD", "Bank Transfer", "Credit"])
    .withMessage("Invalid payment method"),
];

const validateUpdateOrderStatus = [
  body("status")
    .isIn(["Pending", "Confirmed", "Packed", "Shipped", "Delivered", "Cancelled"])
    .withMessage("Invalid status"),
  body("trackingNumber").optional().trim(),
  body("notes").optional().trim(),
];

module.exports = {
  validatePlaceOrder,
  validateUpdateOrderStatus,
};
