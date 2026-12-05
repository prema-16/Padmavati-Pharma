const router = require("express").Router();
const ctrl = require("../controllers/storeStaffController");
const { protectStaff, requirePermission } = require("../middleware/auth");
const { requireTenantContext } = require("../middleware/tenantContext");

// All store staff management endpoints require tenant context, active staff auth, and staff:manage permission
router.use(requireTenantContext, protectStaff, requirePermission("staff:manage"));

router.get("/", ctrl.getStaffMembers);
router.post("/invite", ctrl.inviteStaffMember);
router.post("/:id/resend-invite", ctrl.resendStaffInvite);
router.put("/:id/role", ctrl.updateStaffRole);
router.put("/:id/status", ctrl.toggleStaffStatus);
router.delete("/:id", ctrl.removeStaffMember);

module.exports = router;
