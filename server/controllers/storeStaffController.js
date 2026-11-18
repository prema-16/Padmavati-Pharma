const StoreMembership = require("../models/StoreMembership");
const User = require("../models/User");
const crypto = require("crypto");
const logger = require("../utils/logger");

// @GET /api/store-admin/staff
exports.getStaffMembers = async (req, res, next) => {
  try {
    const members = await StoreMembership.find({ store: req.storeId })
      .populate("user", "name email phone isActive lastLogin createdAt")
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
    if (!email || !name) {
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

    const normalizedEmail = email.trim().toLowerCase().normalize("NFKC");

    // Locate or create user account
    let user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      const provisionalPassword = crypto.randomBytes(16).toString("hex");
      user = await User.create({
        name: name.trim(),
        email: normalizedEmail,
        password: provisionalPassword,
        role: "staff",
        isActive: true,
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
      permissions,
      status: "active",
      invitedBy: req.user._id,
    });

    logger.info("Staff member invited to store", {
      storeId: req.storeId,
      invitedUserId: user._id,
      role,
      invitedBy: req.user._id,
      requestId: req.id,
    });

    res.status(201).json({
      success: true,
      membership,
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

    // 1. Prevent self-role modification by non-owners (admins/staff cannot self-promote)
    if (isSelf && !isCallerOwner && role && role !== req.membership.role) {
      return res.status(403).json({
        success: false,
        message: "Users cannot modify their own role. Role changes must be performed by a pharmacy owner.",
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
    }

    if (permissions && Array.isArray(permissions)) {
      membership.permissions = permissions;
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
