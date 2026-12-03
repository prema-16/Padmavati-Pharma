const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const CustomerAccount = require("../models/CustomerAccount");
const sendEmail = require("../utils/sendEmail");
const loginThrottle = require("../middleware/loginThrottle");
const logger = require("../utils/logger");

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Helper: send customer token response
const sendCustomerToken = (customer, statusCode, res, additionalData = {}) => {
  const token = customer.getSignedCustomerJwtToken();
  const customerData = {
    _id: customer._id,
    store: customer.store,
    name: customer.name,
    email: customer.email,
    companyName: customer.companyName,
    licenseNumber: customer.licenseNumber,
    phone: customer.phone,
    addresses: customer.addresses,
    isActive: customer.isActive,
    isEmailVerified: customer.isEmailVerified,
    createdAt: customer.createdAt,
  };

  res.status(statusCode).json({
    success: true,
    token,
    customer: customerData,
    ...additionalData,
  });
};

// @POST /api/customer/auth/register
exports.register = async (req, res, next) => {
  try {
    if (!req.store || !req.storeId) {
      return res.status(400).json({
        success: false,
        message: "Missing pharmacy tenant context.",
        code: "MISSING_TENANT_CONTEXT",
      });
    }

    const { name, email, password, companyName, licenseNumber, phone, address } = req.body;
    const normalizedEmail = CustomerAccount.normalizeEmail(email);

    const existing = await CustomerAccount.findOne({
      store: req.storeId,
      email: normalizedEmail,
    });

    if (existing) {
      return res.status(400).json({
        success: false,
        message: "Email already registered at this pharmacy",
        code: "EMAIL_ALREADY_REGISTERED",
      });
    }

    const customer = await CustomerAccount.create({
      store: req.storeId,
      name,
      email: normalizedEmail,
      password,
      companyName,
      licenseNumber,
      phone,
      addresses: address ? [address] : [],
    });

    logger.info("New customer registered", {
      customerId: customer._id,
      storeId: req.storeId,
      requestId: req.id,
    });

    sendCustomerToken(customer, 201, res);
  } catch (err) {
    next(err);
  }
};

// @POST /api/customer/auth/login
exports.login = async (req, res, next) => {
  try {
    if (!req.store || !req.storeId) {
      return res.status(400).json({
        success: false,
        message: "Missing pharmacy tenant context.",
        code: "MISSING_TENANT_CONTEXT",
      });
    }

    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Please provide email and password",
        code: "MISSING_CREDENTIALS",
      });
    }

    const normalizedEmail = CustomerAccount.normalizeEmail(email);
    const customer = await CustomerAccount.findOne({
      store: req.storeId,
      email: normalizedEmail,
    }).select("+password");

    if (!customer || !(await customer.matchPassword(password))) {
      loginThrottle.recordFailedAttempt(normalizedEmail, req.storeId);
      logger.warn("Customer login failed - invalid credentials", {
        storeId: req.storeId,
        requestId: req.id,
      });
      return res.status(401).json({
        success: false,
        message: "Invalid credentials",
        code: "INVALID_CREDENTIALS",
      });
    }

    if (!customer.isActive) {
      loginThrottle.recordFailedAttempt(normalizedEmail, req.storeId);
      logger.warn("Customer login failed - account deactivated", {
        customerId: customer._id,
        storeId: req.storeId,
        requestId: req.id,
      });
      return res.status(401).json({
        success: false,
        message: "Account deactivated. Contact pharmacy administrator.",
        code: "ACCOUNT_DEACTIVATED",
      });
    }

    loginThrottle.clearAttempts(normalizedEmail, req.storeId);

    // Update last login without triggering pre-save hook
    await CustomerAccount.findByIdAndUpdate(customer._id, { lastLogin: new Date() });

    logger.info("Customer logged in successfully", {
      customerId: customer._id,
      storeId: req.storeId,
      requestId: req.id,
    });

    sendCustomerToken(customer, 200, res);
  } catch (err) {
    next(err);
  }
};

// @GET /api/customer/auth/me
exports.getMe = async (req, res, next) => {
  try {
    const customer = await CustomerAccount.findOne({
      _id: req.customer._id,
      store: req.storeId,
    });

    if (!customer) {
      return res.status(404).json({
        success: false,
        message: "Customer account not found",
        code: "ACCOUNT_NOT_FOUND",
      });
    }

    res.json({
      success: true,
      customer,
    });
  } catch (err) {
    next(err);
  }
};

// @POST /api/customer/auth/logout
exports.logout = async (req, res, next) => {
  try {
    await CustomerAccount.findByIdAndUpdate(req.customer._id, {
      $inc: { tokenVersion: 1 },
    });

    if (req.customer.email) {
      loginThrottle.clearAttempts(req.customer.email, req.storeId);
    }

    res.json({
      success: true,
      message: "Logged out successfully",
    });
  } catch (err) {
    next(err);
  }
};

// @PUT /api/customer/auth/updateprofile
exports.updateProfile = async (req, res, next) => {
  try {
    const { name, companyName, phone, licenseNumber, addresses, address } = req.body;
    const updateFields = {};
    if (name) updateFields.name = name;
    if (companyName !== undefined) updateFields.companyName = companyName;
    if (phone !== undefined) updateFields.phone = phone;
    if (licenseNumber !== undefined) updateFields.licenseNumber = licenseNumber;
    if (addresses !== undefined) {
      updateFields.addresses = addresses;
    } else if (
      address &&
      typeof address === "object" &&
      address.street &&
      address.city &&
      address.state &&
      address.zipCode
    ) {
      updateFields.addresses = [
        {
          street: String(address.street).trim(),
          city: String(address.city).trim(),
          state: String(address.state).trim(),
          zipCode: String(address.zipCode).trim(),
          country: String(address.country || "India").trim(),
          isDefault: true,
        },
      ];
    }

    const customer = await CustomerAccount.findOneAndUpdate(
      { _id: req.customer._id, store: req.storeId },
      updateFields,
      { new: true, runValidators: true }
    );

    if (!customer) {
      return res.status(404).json({
        success: false,
        message: "Customer account not found",
        code: "ACCOUNT_NOT_FOUND",
      });
    }

    res.json({
      success: true,
      customer,
    });
  } catch (err) {
    next(err);
  }
};

// @PUT /api/customer/auth/changepassword
exports.changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const customer = await CustomerAccount.findOne({
      _id: req.customer._id,
      store: req.storeId,
    }).select("+password");

    if (!customer) {
      return res.status(404).json({
        success: false,
        message: "Customer account not found",
        code: "ACCOUNT_NOT_FOUND",
      });
    }

    if (!(await customer.matchPassword(currentPassword))) {
      return res.status(400).json({
        success: false,
        message: "Current password is incorrect",
        code: "INVALID_CURRENT_PASSWORD",
      });
    }

    customer.password = newPassword;
    customer.tokenVersion = (customer.tokenVersion || 0) + 1;
    await customer.save();

    logger.info("Customer password changed", {
      customerId: customer._id,
      storeId: req.storeId,
      requestId: req.id,
    });

    sendCustomerToken(customer, 200, res);
  } catch (err) {
    next(err);
  }
};

// @POST /api/customer/auth/forgotpassword
exports.forgotPassword = async (req, res, next) => {
  try {
    if (!req.store || !req.storeId) {
      return res.status(400).json({
        success: false,
        message: "Missing pharmacy tenant context.",
        code: "MISSING_TENANT_CONTEXT",
      });
    }

    const normalizedEmail = CustomerAccount.normalizeEmail(req.body.email);
    const customer = await CustomerAccount.findOne({
      store: req.storeId,
      email: normalizedEmail,
      isActive: true,
    });

    if (!customer) {
      return res.status(404).json({
        success: false,
        message: "No customer account with that email at this pharmacy",
        code: "ACCOUNT_NOT_FOUND",
      });
    }

    const token = crypto.randomBytes(32).toString("hex");
    customer.resetPasswordToken = crypto.createHash("sha256").update(token).digest("hex");
    customer.resetPasswordExpire = Date.now() + 3600000; // 1 hour
    await customer.save();

    const clientUrl = process.env.CLIENT_URL || "http://localhost:5173";
    const storeQuery = req.store?.slug ? `?store=${encodeURIComponent(req.store.slug)}` : "";
    const resetUrl = `${clientUrl}/reset-password/${token}${storeQuery}`;
    const storeName = req.store.name || "Veyora Store";
    const safeStoreName = escapeHtml(storeName);
    const safeCustomerName = escapeHtml(customer.name);
    const primaryColor = req.store.branding?.primaryColor || "#10283F";

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background: ${primaryColor}; padding: 20px; border-radius: 12px 12px 0 0; text-align: center;">
          <h1 style="color: white; margin: 0; font-size: 24px;">💊 ${safeStoreName}</h1>
        </div>
        <div style="background: #f9fafb; padding: 30px; border-radius: 0 0 12px 12px; border: 1px solid #e5e7eb;">
          <h2 style="color: #111827; margin-top: 0;">Reset Your Password</h2>
          <p style="color: #6b7280;">Hi ${safeCustomerName},</p>
          <p style="color: #6b7280;">We received a request to reset your password for your account at <strong>${safeStoreName}</strong>. Click the button below to set a new password. This link expires in <strong>1 hour</strong>.</p>
          <div style="text-align: center; margin: 30px 0;">
            <a href="${resetUrl}" style="background: ${primaryColor}; color: white; padding: 14px 28px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 16px;">
              Reset Password
            </a>
          </div>
          <p style="color: #9ca3af; font-size: 13px;">If the button doesn't work, copy and paste this link into your browser:</p>
          <p style="color: #6b7280; font-size: 13px; word-break: break-all;">${resetUrl}</p>
          <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0;" />
          <p style="color: #9ca3af; font-size: 12px;">If you didn't request a password reset, you can safely ignore this email.</p>
        </div>
      </div>
    `;

    try {
      await sendEmail({
        to: customer.email,
        subject: `Password Reset Link — ${storeName}`,
        html,
      });
      res.json({
        success: true,
        message: "Password reset link has been sent to your email.",
      });
    } catch (emailErr) {
      customer.resetPasswordToken = undefined;
      customer.resetPasswordExpire = undefined;
      await customer.save();
      logger.error("Email send error for customer password reset", {
        error: emailErr.message,
        customerId: customer._id,
        storeId: req.storeId,
      });
      return res.status(500).json({
        success: false,
        message: "Email could not be sent. Please try again later.",
      });
    }
  } catch (err) {
    next(err);
  }
};

// @PUT /api/customer/auth/resetpassword/:token
exports.resetPassword = async (req, res, next) => {
  try {
    if (!req.store || !req.storeId) {
      return res.status(400).json({
        success: false,
        message: "Missing pharmacy tenant context.",
        code: "MISSING_TENANT_CONTEXT",
      });
    }

    const resetPasswordToken = crypto.createHash("sha256").update(req.params.token).digest("hex");
    const hashedPassword = await bcrypt.hash(req.body.password, 12);

    const customer = await CustomerAccount.findOneAndUpdate(
      {
        store: req.storeId,
        resetPasswordToken,
        resetPasswordExpire: { $gt: Date.now() },
        isActive: true,
      },
      {
        $set: { password: hashedPassword },
        $unset: { resetPasswordToken: 1, resetPasswordExpire: 1 },
        $inc: { tokenVersion: 1 },
      },
      { returnDocument: "after" }
    );

    if (!customer) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired reset token",
        code: "INVALID_RESET_TOKEN",
      });
    }

    logger.info("Customer reset password successfully", {
      customerId: customer._id,
      storeId: req.storeId,
      requestId: req.id,
    });

    sendCustomerToken(customer, 200, res);
  } catch (err) {
    next(err);
  }
};
