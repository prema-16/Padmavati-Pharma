const StoreMembership = require("../models/StoreMembership");
const User = require("../models/User");
const crypto = require("crypto");
const logger = require("../utils/logger");
const sendEmail = require("../utils/sendEmail");
const { hasMembershipPermission } = require("../middleware/auth");

const STAFF_INVITE_TTL_MS = 48 * 60 * 60 * 1000;

function mintStaffActivationToken() {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const hashedToken = crypto.createHash("sha256").update(rawToken).digest("hex");
  return { rawToken, hashedToken, expiresAt: new Date(Date.now() + STAFF_INVITE_TTL_MS) };
}

async function sendStaffInviteEmail({ email, name, storeName, storeSlug, role, rawToken }) {
  const clientUrl = process.env.CLIENT_URL || "http://localhost:5173";
  const activationUrl = `${clientUrl}/activate-owner/${rawToken}`;
  try {
    await sendEmail({
      to: email,
      subject: `You were invited to ${storeName} on Veyora Manage`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
          <div style="background: #10283F; padding: 24px; border-radius: 12px 12px 0 0; text-align: center;">
            <h1 style="color: #FFFFFF; margin: 0; font-size: 22px;">Veyora Manage</h1>
            <p style="color: #99F6E4; margin: 6px 0 0; font-size: 13px;">Pharmacy Team Invitation</p>
          </div>
          <div style="background: #F8FAFC; padding: 28px; border-radius: 0 0 12px 12px; border: 1px solid #E2E8F0;">
            <p style="color: #0F172A;">Hello ${name},</p>
            <p style="color: #475569;">You have been added as <strong>${role}</strong> for <strong>${storeName}</strong> (<code>${storeSlug}</code>).</p>
            <p style="color: #475569;">Activate your account and set your password within 48 hours:</p>
            <div style="text-align: center; margin: 24px 0;">
              <a href="${activationUrl}" style="background: #0D9488; color: #FFFFFF; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold;">Accept Invitation</a>
            </div>
            <p style="color: #64748B; font-size: 12px; word-break: break-all;">${activationUrl}</p>
          </div>
        </div>
      `,
      fromName: "Veyora",
    });
    return true;
  } catch (err) {
    logger.warn("Staff invitation email could not be delivered immediately", {
      storeSlug,
      error: err.message,
    });
    return false;
  }
}

// @GET /api/store-admin/staff
exports.getStaffMembers = async (req, res, next) => {
  try {
    const members = await StoreMembership.find({ store: req.storeId })
      .populate("user", "name email phone isActive isEmailVerified lastLogin createdAt")
      .populate("invitedBy", "name email")
      .sort("-createdAt");

    res.json({
      success: true,
      count: members.length,
      staff: members,
    });
  } catch (err) {
    next(err);
  }
};

// @POST /api/store-admin/staff/invite
exports.inviteStaffMember = async (req, res, next) => {
  try {
    const { email, name, role = "staff", permissions = [] } = req.body;
    if (typeof email !== "string" || typeof name !== "string" || !email.trim() || !name.trim()) {
      return res.status(400).json({
        success: false,
        message: "Please provide staff member name and email",
        code: "MISSING_FIELDS",
      });
    }

    const isCallerOwner = req.membership && req.membership.role === "owner";
    const allowedRoles = isCallerOwner
      ? ["owner", "admin", "manager", "staff"]
      : ["admin", "manager", "staff"];

    if (!allowedRoles.includes(role)) {
      if (role === "owner") {
        return res.status(403).json({
          success: false,
          message: "Only a pharmacy owner can invite another owner",
          code: "FORBIDDEN",
        });
      }
      return res.status(400).json({
        success: false,
        message: `Invalid staff role: ${role}. Must be admin, manager, or staff.`,
        code: "INVALID_ROLE",
      });
    }

    if (permissions !== undefined && !Array.isArray(permissions)) {
      return res.status(400).json({
        success: false,
        message: "Permissions must be an array",
        code: "INVALID_PERMISSIONS",
      });
    }

    const sanitizedPermissions = Array.isArray(permissions)
      ? permissions.filter((p) => StoreMembership.ALLOWED_PERMISSIONS.includes(p))
      : [];

    if (!isCallerOwner && sanitizedPermissions.some((p) => !hasMembershipPermission(req.membership, p))) {
      return res.status(403).json({
        success: false,
        message: "You cannot grant permissions you do not possess",
        code: "FORBIDDEN",
      });
    }

    const normalizedEmail = email.trim().toLowerCase().normalize("NFKC");

    // Locate or create user account
    let user = await User.findOne({ email: normalizedEmail });
    let pendingActivationToken = null;
    if (user) {
      if (user.isSuperAdmin || !user.isActive || user.role === "customer") {
        return res.status(409).json({
          success: false,
          message: "This account is not eligible to be added as pharmacy staff.",
          code: "USER_INELIGIBLE",
        });
      }
    } else {
      const provisionalPassword = crypto.randomBytes(16).toString("hex");
      const tokenBundle = mintStaffActivationToken();
      pendingActivationToken = tokenBundle.rawToken;
      user = await User.create({
        name: name.trim(),
        email: normalizedEmail,
        password: provisionalPassword,
        role: role === "owner" ? "owner" : "staff",
        isActive: true,
        isEmailVerified: false,
        resetPasswordToken: tokenBundle.hashedToken,
        resetPasswordExpire: tokenBundle.expiresAt,
      });
    }

    // Check if membership already exists
    const existingMembership = await StoreMembership.findOne({
      store: req.storeId,
      user: user._id,
    });

    if (existingMembership) {
      return res.status(400).json({
        success: false,
        message: "This user already has a membership at this pharmacy",
        code: "MEMBERSHIP_EXISTS",
      });
    }

    const membership = await StoreMembership.create({
      store: req.storeId,
      user: user._id,
      role,
      permissions: sanitizedPermissions,
      status: "active",
      invitedBy: req.user._id,
    });

    let activationEmailSent = false;
    if (pendingActivationToken) {
      activationEmailSent = await sendStaffInviteEmail({
        email: normalizedEmail,
        name: user.name,
        storeName: req.store?.name || "Pharmacy Workspace",
        storeSlug: req.store?.slug || "",
        role,
        rawToken: pendingActivationToken,
      });
    }

    logger.info("Staff member invited to store", {
      storeId: req.storeId,
      invitedUserId: user._id,
      role,
      invitedBy: req.user._id,
      activationEmailSent,
      requestId: req.id,
    });

    res.status(201).json({
      success: true,
      membership,
      isNewAccount: Boolean(pendingActivationToken),
      activationEmailSent,
    });
  } catch (err) {
    next(err);
  }
};

// @POST /api/store-admin/staff/:id/resend-invite
exports.resendStaffInvite = async (req, res, next) => {
  try {
    const membership = await StoreMembership.findOne({
      _id: req.params.id,
      store: req.storeId,
    }).populate("user");

    if (!membership || !membership.user) {
      return res.status(404).json({
        success: false,
        message: "Staff membership not found",
        code: "RESOURCE_NOT_FOUND",
      });
    }

    if (membership.user.isEmailVerified) {
      return res.status(400).json({
        success: false,
        message: "Staff account has already completed password activation.",
        code: "ALREADY_ACTIVATED",
      });
    }

    const { rawToken, hashedToken, expiresAt } = mintStaffActivationToken();
    await User.findByIdAndUpdate(membership.user._id, {
      resetPasswordToken: hashedToken,
      resetPasswordExpire: expiresAt,
    });

    const activationEmailSent = await sendStaffInviteEmail({
      email: membership.user.email,
      name: membership.user.name,
      storeName: req.store?.name || "Pharmacy Workspace",
      storeSlug: req.store?.slug || "",
      role: membership.role,
      rawToken,
    });

    res.json({
      success: true,
      activationEmailSent,
      message: activationEmailSent
        ? "Staff invitation link re-sent to email."
        : "New activation token created (check SMTP settings if email could not be delivered).",
    });
  } catch (err) {
    next(err);
  }
};

// @PUT /api/store-admin/staff/:id/role
exports.updateStaffRole = async (req, res, next) => {
  try {
    const { role, permissions } = req.body;
    const membership = await StoreMembership.findOne({
      _id: req.params.id,
      store: req.storeId,
    });

    if (!membership) {
      return res.status(404).json({
        success: false,
        message: "Staff membership not found",
        code: "RESOURCE_NOT_FOUND",
      });
    }

    const isSelf = membership.user.toString() === req.user._id.toString();
    const isCallerOwner = req.membership && req.membership.role === "owner";

    // 1. Prevent self-role or self-permission modification by non-owners (admins/staff cannot self-promote)
    if (isSelf && !isCallerOwner && ((role && role !== req.membership.role) || permissions !== undefined)) {
      return res.status(403).json({
        success: false,
        message: "Users cannot modify their own role or permissions. Changes must be performed by a pharmacy owner.",
        code: "SELF_ROLE_CHANGE_FORBIDDEN",
      });
    }

    // 2. Only an authorized existing store owner may assign the owner role or modify an owner's membership
    if (!isCallerOwner && (role === "owner" || membership.role === "owner")) {
      return res.status(403).json({
        success: false,
        message: role === "owner"
          ? "Only a pharmacy owner can assign the owner role"
          : "Only a pharmacy owner can modify an owner's membership",
        code: "FORBIDDEN",
      });
    }

    // 3. Prevent accidental demotion of the last active owner
    if (membership.role === "owner" && role && role !== "owner") {
      const activeOwnerCount = await StoreMembership.countDocuments({
        store: req.storeId,
        role: "owner",
        status: "active",
      });
      if (activeOwnerCount <= 1) {
        return res.status(400).json({
          success: false,
          message: "Cannot demote the last active pharmacy owner. Transfer ownership or add another owner first.",
          code: "LAST_OWNER_DEMOTION_BLOCKED",
        });
      }
    }

    if (permissions !== undefined) {
      if (!Array.isArray(permissions)) {
        return res.status(400).json({
          success: false,
          message: "Permissions must be an array",
          code: "INVALID_PERMISSIONS",
        });
      }
      const requestedPermissions = permissions.filter((p) =>
        StoreMembership.ALLOWED_PERMISSIONS.includes(p)
      );
      if (!isCallerOwner && requestedPermissions.some((p) => !hasMembershipPermission(req.membership, p))) {
        return res.status(403).json({
          success: false,
          message: "You cannot grant permissions you do not possess",
          code: "FORBIDDEN",
        });
      }
      membership.permissions = requestedPermissions;
    }

    const previousRole = membership.role;
    if (role) {
      const validRoles = ["owner", "admin", "manager", "staff"];
      if (!validRoles.includes(role)) {
        return res.status(400).json({
          success: false,
          message: `Invalid role: ${role}`,
          code: "INVALID_ROLE",
        });
      }
      membership.role = role;
      if (permissions === undefined && previousRole !== role && role !== "owner") {
        membership.permissions = [];
      }
    }

    await membership.save();

    logger.info("Staff member role/permissions updated", {
      storeId: req.storeId,
      membershipId: membership._id,
      newRole: membership.role,
      updatedBy: req.user._id,
      requestId: req.id,
    });

    res.json({
      success: true,
      membership,
    });
  } catch (err) {
    next(err);
  }
};

// @PUT /api/store-admin/staff/:id/status
exports.toggleStaffStatus = async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!["active", "suspended"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be either 'active' or 'suspended'",
        code: "INVALID_STATUS",
      });
    }

    const membership = await StoreMembership.findOne({
      _id: req.params.id,
      store: req.storeId,
    });

    if (!membership) {
      return res.status(404).json({
        success: false,
        message: "Staff membership not found",
        code: "RESOURCE_NOT_FOUND",
      });
    }

    const isSelf = membership.user.toString() === req.user._id.toString();
    const isCallerOwner = req.membership && req.membership.role === "owner";

    // Prevent suspending yourself
    if (isSelf && status === "suspended") {
      return res.status(400).json({
        success: false,
        message: "Cannot suspend your own membership",
        code: "SELF_SUSPENSION_BLOCKED",
      });
    }

    // Only an owner can modify an owner's status
    if (membership.role === "owner" && !isCallerOwner) {
      return res.status(403).json({
        success: false,
        message: "Only a pharmacy owner can modify an owner's status",
        code: "FORBIDDEN",
      });
    }

    // Prevent suspending the last active owner
    if (membership.role === "owner" && status === "suspended") {
      const activeOwnerCount = await StoreMembership.countDocuments({
        store: req.storeId,
        role: "owner",
        status: "active",
      });
      if (activeOwnerCount <= 1) {
        return res.status(400).json({
          success: false,
          message: "Cannot suspend the last active pharmacy owner",
          code: "LAST_OWNER_SUSPENSION_BLOCKED",
        });
      }
    }

    membership.status = status;
    await membership.save();

    logger.info("Staff membership status updated", {
      storeId: req.storeId,
      membershipId: membership._id,
      newStatus: status,
      updatedBy: req.user._id,
      requestId: req.id,
    });

    res.json({
      success: true,
      membership,
    });
  } catch (err) {
    next(err);
  }
};

// @DELETE /api/store-admin/staff/:id
exports.removeStaffMember = async (req, res, next) => {
  try {
    const membership = await StoreMembership.findOne({
      _id: req.params.id,
      store: req.storeId,
    });

    if (!membership) {
      return res.status(404).json({
        success: false,
        message: "Staff membership not found",
        code: "RESOURCE_NOT_FOUND",
      });
    }

    const isSelf = membership.user.toString() === req.user._id.toString();
    const isCallerOwner = req.membership && req.membership.role === "owner";

    // Prevent removing your own membership
    if (isSelf) {
      return res.status(400).json({
        success: false,
        message: "Cannot remove your own membership",
        code: "SELF_REMOVAL_BLOCKED",
      });
    }

    // Only an owner can delete an owner's membership
    if (membership.role === "owner" && !isCallerOwner) {
      return res.status(403).json({
        success: false,
        message: "Only a pharmacy owner can remove an owner's membership",
        code: "FORBIDDEN",
      });
    }

    // Prevent deleting the last active owner
    if (membership.role === "owner") {
      const activeOwnerCount = await StoreMembership.countDocuments({
        store: req.storeId,
        role: "owner",
        status: "active",
      });
      if (activeOwnerCount <= 1) {
        return res.status(400).json({
          success: false,
          message: "Cannot remove the last active pharmacy owner",
          code: "LAST_OWNER_REMOVAL_BLOCKED",
        });
      }
    }

    await StoreMembership.deleteOne({ _id: membership._id });

    logger.info("Staff member removed from store", {
      storeId: req.storeId,
      membershipId: membership._id,
      deletedBy: req.user._id,
      requestId: req.id,
    });

    res.json({
      success: true,
      message: "Staff membership removed successfully",
    });
  } catch (err) {
    next(err);
  }
};
