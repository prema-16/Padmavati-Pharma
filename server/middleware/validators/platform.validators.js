const { body, param } = require("express-validator");
const {
  normalizeSlug,
  isValidSlug,
  isReservedSlug,
} = require("../../utils/tenantResolution");

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const SAFE_RELATIVE_PATH_RE = /^\/(?!\/)[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=%-]+$/;
const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/i;
const HOSTNAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

function isSafeBrandUrl(val) {
  if (val === "" || val === undefined || val === null) return true;
  if (typeof val !== "string") return false;
  const trimmed = val.trim();
  if (!trimmed) return true;
  if (SAFE_DATA_IMAGE_RE.test(trimmed)) return true;
  if (SAFE_RELATIVE_PATH_RE.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const validateCreateStore = [
  body("name")
    .trim()
    .notEmpty()
    .withMessage("Pharmacy name is required")
    .isLength({ min: 2, max: 100 })
    .withMessage("Pharmacy name must be between 2 and 100 characters"),
  body("slug")
    .trim()
    .customSanitizer((val) => normalizeSlug(val))
    .notEmpty()
    .withMessage("Pharmacy slug is required")
    .custom((val) => {
      if (isReservedSlug(val)) {
        throw new Error(`Reserved slug '${val}' cannot be assigned to a pharmacy tenant`);
      }
      if (!isValidSlug(val)) {
        throw new Error("Slug must be 3-50 chars of lowercase letters, numbers, and non-consecutive hyphens");
      }
      return true;
    }),
  body("drugLicenseNumber")
    .trim()
    .notEmpty()
    .withMessage("Drug license number is required")
    .isLength({ min: 3, max: 100 })
    .withMessage("Drug license number must be between 3 and 100 characters"),
  body("ownerEmail")
    .trim()
    .customSanitizer((val) => (typeof val === "string" ? val.trim().toLowerCase().normalize("NFKC") : val))
    .isEmail()
    .withMessage("Valid owner email is required"),
  body("ownerName")
    .optional()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage("Owner name must be between 2 and 100 characters"),
  body("legalBusinessName")
    .optional()
    .trim()
    .isLength({ max: 200 })
    .withMessage("Legal business name cannot exceed 200 characters"),
  body("gstin")
    .optional({ values: "falsy" })
    .trim()
    .toUpperCase()
    .matches(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/)
    .withMessage("Invalid Indian GSTIN format"),
  body("status")
    .optional()
    .isIn(["active", "pending_verification"])
    .withMessage("Initial store status must be 'active' or 'pending_verification'"),
  body("branding.primaryColor")
    .optional({ values: "falsy" })
    .trim()
    .matches(HEX_COLOR_RE)
    .withMessage("Primary color must be a 6-digit hex color"),
  body("branding.secondaryColor")
    .optional({ values: "falsy" })
    .trim()
    .matches(HEX_COLOR_RE)
    .withMessage("Secondary color must be a 6-digit hex color"),
  body("branding.logo")
    .optional({ values: "falsy" })
    .custom(isSafeBrandUrl)
    .withMessage("Logo URL uses an unsupported or unsafe format"),
  body("branding.favicon")
    .optional({ values: "falsy" })
    .custom(isSafeBrandUrl)
    .withMessage("Favicon URL uses an unsupported or unsafe format"),
  body("branding.tagline")
    .optional()
    .trim()
    .isLength({ max: 150 })
    .withMessage("Tagline cannot exceed 150 characters"),
];

const validateUpdateStoreStatus = [
  param("id").isMongoId().withMessage("Valid store ID is required"),
  body("status")
    .isIn(["active", "suspended", "pending_verification", "archived"])
    .withMessage("Invalid store status"),
  body("reason")
    .optional()
    .trim()
    .isLength({ max: 300 })
    .withMessage("Reason cannot exceed 300 characters"),
];

const validateUpdateStoreDomain = [
  param("id").isMongoId().withMessage("Valid store ID is required"),
  body("domain")
    .optional({ nullable: true })
    .trim()
    .toLowerCase()
    .custom((val) => {
      if (!val) return true;
      const clean = val.replace(/\.+$/, "");
      if (!HOSTNAME_RE.test(clean)) {
        throw new Error("Invalid domain hostname format");
      }
      return true;
    }),
  body("isVerified")
    .optional()
    .isBoolean()
    .withMessage("isVerified must be a boolean"),
];

const validateActivateOwner = [
  body("password")
    .isLength({ min: 8, max: 128 })
    .withMessage("Password must be at least 8 characters")
    .matches(/^(?=.*[A-Za-z])(?=.*\d).+$/)
    .withMessage("Password must contain at least one letter and one digit"),
];

const validateStoreSettings = [
  body("name")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Pharmacy name cannot be empty")
    .isLength({ max: 100 }),
  body("legalBusinessName").optional().trim().isLength({ max: 200 }),
  body("gstin")
    .optional({ values: "falsy" })
    .trim()
    .toUpperCase()
    .matches(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/)
    .withMessage("Invalid Indian GSTIN format"),
  body("contact.email")
    .optional()
    .trim()
    .toLowerCase()
    .isEmail()
    .withMessage("Valid contact email is required"),
  body("contact.phone").optional().trim().isLength({ min: 6, max: 30 }),
  body("branding.primaryColor")
    .optional({ values: "falsy" })
    .trim()
    .matches(HEX_COLOR_RE)
    .withMessage("Primary color must be a 6-digit hex color"),
  body("branding.secondaryColor")
    .optional({ values: "falsy" })
    .trim()
    .matches(HEX_COLOR_RE)
    .withMessage("Secondary color must be a 6-digit hex color"),
  body("branding.logo")
    .optional({ values: "falsy" })
    .custom(isSafeBrandUrl)
    .withMessage("Logo URL uses an unsupported or unsafe format"),
  body("branding.favicon")
    .optional({ values: "falsy" })
    .custom(isSafeBrandUrl)
    .withMessage("Favicon URL uses an unsupported or unsafe format"),
  body("branding.tagline").optional().trim().isLength({ max: 150 }),
  body("settings.currency")
    .optional()
    .trim()
    .isIn(["INR", "USD", "EUR", "GBP", "AED"])
    .withMessage("Unsupported currency code"),
  body("settings.minOrderAmount")
    .optional()
    .isFloat({ min: 0 })
    .withMessage("Minimum order amount must be non-negative"),
  body("settings.orderNumberPrefix")
    .optional()
    .trim()
    .toUpperCase()
    .matches(/^[A-Z0-9]{2,6}$/)
    .withMessage("Order prefix must be 2-6 uppercase alphanumeric characters"),
];

module.exports = {
  isSafeBrandUrl,
  validateCreateStore,
  validateUpdateStoreStatus,
  validateUpdateStoreDomain,
  validateActivateOwner,
  validateStoreSettings,
};
