import { useState, useEffect, useCallback } from "react";
import { useSelector } from "react-redux";
import { FaUsers, FaUserPlus, FaPaperPlane, FaTrash, FaShieldAlt } from "react-icons/fa";
import api from "../../services/api";
import Spinner from "../../components/common/Spinner";
import EmptyState from "../../components/common/EmptyState";
import PageHeader from "../../components/ui/PageHeader";
import StatusBadge from "../../components/ui/StatusBadge";
import ConfirmDialog from "../../components/common/ConfirmDialog";
import toast from "react-hot-toast";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";
import { ALL_STAFF_PERMISSIONS, hasStaffPermission } from "../../utils/permissions";

export default function AdminUsers() {
  useDocumentTitle("Customers & Staff", "manage");
  const { user: me } = useSelector((s) => s.auth);
  const isOwner = me?.role === "owner";
  const canManageStaff = hasStaffPermission(me, "staff:manage");
  const canReadBuyers = hasStaffPermission(me, "orders:read");

  const [viewTab, setViewTab] = useState(canManageStaff ? "staff" : "customers");
  const [customers, setCustomers] = useState([]);
  const [customerPage, setCustomerPage] = useState(1);
  const [customerTotalPages, setCustomerTotalPages] = useState(1);
  const [staffMembers, setStaffMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Invite Staff modal
  const [showInvite, setShowInvite] = useState(false);
  const [inviteForm, setInviteForm] = useState({
    name: "",
    email: "",
    role: "staff",
    permissions: [],
  });
  const [inviting, setInviting] = useState(false);

  // Edit Staff role/permissions modal
  const [editMember, setEditMember] = useState(null);
  const [editRole, setEditRole] = useState("staff");
  const [editPermissions, setEditPermissions] = useState([]);
  const [savingRole, setSavingRole] = useState(false);

  const [removeTarget, setRemoveTarget] = useState(null);

  const loadDirectory = useCallback(async () => {
    if (!canManageStaff && !canReadBuyers) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      if (viewTab === "staff" && canManageStaff) {
        const res = await api.get("/store-admin/staff");
        setStaffMembers(res.data?.staff || []);
      } else if (canReadBuyers) {
        const res = await api.get(`/admin/users?role=customer&page=${customerPage}&limit=20`);
        setCustomers(res.data?.users || []);
        setCustomerTotalPages(res.data?.totalPages || 1);
      }
    } catch (err) {
      setError(err.response?.data?.message || "Failed to load directory");
    } finally {
      setLoading(false);
    }
  }, [viewTab, canManageStaff, canReadBuyers, customerPage]);

  useEffect(() => {
    loadDirectory();
  }, [loadDirectory]);

  const togglePermission = (list, setList, key) => {
    setList(list.includes(key) ? list.filter((p) => p !== key) : [...list, key]);
  };

  const handleInviteSubmit = async (e) => {
    e.preventDefault();
    if (!inviteForm.name.trim() || !inviteForm.email.trim()) {
      toast.error("Name and email are required");
      return;
    }
    setInviting(true);
    try {
      const res = await api.post("/store-admin/staff/invite", {
        name: inviteForm.name.trim(),
        email: inviteForm.email.trim().toLowerCase(),
        role: inviteForm.role,
        permissions: inviteForm.role === "owner" ? [] : inviteForm.permissions,
      });
      toast.success(
        res.data?.activationEmailSent
          ? "Staff member invited & activation email sent"
          : res.data?.isNewAccount
            ? "Staff member added (use Resend Invite if email was not delivered)"
            : "Existing staff account linked to this pharmacy"
      );
      setShowInvite(false);
      setInviteForm({ name: "", email: "", role: "staff", permissions: [] });
      loadDirectory();
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not invite staff member");
    } finally {
      setInviting(false);
    }
  };

  const handleSaveMemberRole = async () => {
    if (!editMember) return;
    setSavingRole(true);
    try {
      await api.put(`/store-admin/staff/${editMember._id}/role`, {
        role: editRole,
        permissions: editRole === "owner" ? [] : editPermissions,
      });
      toast.success("Staff role & permissions updated");
      setEditMember(null);
      loadDirectory();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to update role");
    } finally {
      setSavingRole(false);
    }
  };

  const handleStaffStatusToggle = async (member) => {
    const nextStatus = member.status === "active" ? "suspended" : "active";
    try {
      await api.put(`/store-admin/staff/${member._id}/status`, { status: nextStatus });
      toast.success(`Staff membership ${nextStatus === "active" ? "reactivated" : "suspended"}`);
      loadDirectory();
    } catch (err) {
      toast.error(err.response?.data?.message || "Status update failed");
    }
  };

  const handleResendInvite = async (memberId) => {
    try {
      const res = await api.post(`/store-admin/staff/${memberId}/resend-invite`);
      toast.success(res.data?.message || "Invitation processed");
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to re-send invite");
    }
  };

  const handleRemoveStaff = async () => {
    if (!removeTarget) return;
    try {
      await api.delete(`/store-admin/staff/${removeTarget._id}`);
      toast.success("Staff membership removed");
      setRemoveTarget(null);
      loadDirectory();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to remove staff");
      setRemoveTarget(null);
    }
  };

  const handleToggleCustomer = async (id) => {
    try {
      await api.put(`/admin/users/${id}/toggle`);
      toast.success("Buyer status updated");
      loadDirectory();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed");
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Directory & Permissions"
        title="Customers & Staff"
        subtitle="Manage pharmacy staff invitations, role permissions, and storefront buyer accounts"
        actions={
          canManageStaff && (
            <button
              type="button"
              onClick={() => {
                setViewTab("staff");
                setShowInvite(true);
              }}
              className="btn-primary"
            >
              <FaUserPlus className="text-xs" /> Invite Staff
            </button>
          )
        }
      />

      <div className="flex gap-2 flex-wrap">
        {canManageStaff && (
          <button
            type="button"
            onClick={() => setViewTab("staff")}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all min-h-0 ${viewTab === "staff"
                ? "bg-primary text-white shadow-xs"
                : "bg-white border border-slate-200 text-slate-600 hover:border-primary"
              }`}
          >
            Staff Team
          </button>
        )}
        {canReadBuyers && (
          <button
            type="button"
            onClick={() => setViewTab("customers")}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all min-h-0 ${viewTab === "customers"
                ? "bg-primary text-white shadow-xs"
                : "bg-white border border-slate-200 text-slate-600 hover:border-primary"
              }`}
          >
            Buyer Accounts
          </button>
        )}
      </div>

      {!canManageStaff && !canReadBuyers ? (
        <div className="card">
          <EmptyState
            icon={FaShieldAlt}
            title="Directory Access Restricted"
            description="Staff management requires staff:manage and buyer accounts require orders:read permission."
          />
        </div>
      ) : loading ? (
        <Spinner label="Loading accounts..." />
      ) : error ? (
        <div className="card">
          <EmptyState
            icon={FaUsers}
            title="Unable to load directory"
            description={error}
            action={<button type="button" onClick={loadDirectory} className="btn-primary">Retry</button>}
          />
        </div>
      ) : viewTab === "staff" && canManageStaff ? (
        staffMembers.length === 0 ? (
          <div className="card">
            <EmptyState
              icon={FaShieldAlt}
              title="No team members yet"
              description="Invite pharmacists or order managers with scoped role permissions."
              action={
                <button type="button" onClick={() => setShowInvite(true)} className="btn-primary">
                  Invite First Staff Member
                </button>
              }
            />
          </div>
        ) : (
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="saas-table-head">
                  <tr>
                    <th className="px-5 py-3 text-left">Staff Member</th>
                    <th className="px-5 py-3 text-center">Role</th>
                    <th className="px-5 py-3 text-left">Extra Permissions</th>
                    <th className="px-5 py-3 text-center">Status</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {staffMembers.map((m) => {
                    const isSelf = m.user?._id === me?._id;
                    const needsActivation = m.user && m.user.isEmailVerified === false;
                    return (
                      <tr key={m._id} className="hover:bg-slate-50/80">
                        <td className="px-5 py-3.5">
                          <p className="font-semibold text-slate-900">
                            {m.user?.name || "Unknown"}
                            {isSelf && <span className="ml-2 text-[10px] font-bold text-secondary">(You)</span>}
                          </p>
                          <p className="text-xs text-slate-400">
                            {m.user?.email}
                            {needsActivation && (
                              <span className="ml-2 text-amber-600 font-semibold">(Pending Activation)</span>
                            )}
                          </p>
                        </td>
                        <td className="px-5 py-3.5 text-center">
                          <StatusBadge status={m.role} />
                        </td>
                        <td className="px-5 py-3.5 text-xs text-slate-500">
                          {m.role === "owner"
                            ? "Full Owner Access"
                            : m.permissions?.length
                              ? m.permissions.join(", ")
                              : "Role Defaults"}
                        </td>
                        <td className="px-5 py-3.5 text-center">
                          <StatusBadge status={m.status === "active" ? "Active" : "Suspended"} />
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex justify-end gap-1.5 flex-wrap">
                            {needsActivation && (
                              <button
                                type="button"
                                onClick={() => handleResendInvite(m._id)}
                                className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-semibold text-primary hover:bg-slate-100 inline-flex items-center gap-1 min-h-0"
                                title="Resend activation link"
                              >
                                <FaPaperPlane className="text-[10px]" /> Resend
                              </button>
                            )}
                            {(isOwner || m.role !== "owner") && (!isSelf || isOwner) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditMember(m);
                                  setEditRole(m.role);
                                  setEditPermissions(m.permissions || []);
                                }}
                                className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 hover:border-primary min-h-0"
                              >
                                Role
                              </button>
                            )}
                            {!isSelf && (isOwner || m.role !== "owner") && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleStaffStatusToggle(m)}
                                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold min-h-0 ${m.status === "active"
                                      ? "bg-amber-50 text-amber-700 hover:bg-amber-100"
                                      : "bg-secondary-light text-secondary-dark hover:bg-secondary/20"
                                    }`}
                                >
                                  {m.status === "active" ? "Suspend" : "Activate"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRemoveTarget(m)}
                                  className="w-8 h-8 bg-red-50 text-red-600 rounded-lg flex items-center justify-center hover:bg-red-100 min-h-0"
                                  aria-label="Remove staff member"
                                >
                                  <FaTrash className="text-xs" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : customers.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={FaUsers}
            title="No buyers registered yet"
            description="Customers registering on this pharmacy's storefront will appear here."
          />
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="saas-table-head">
                <tr>
                  <th className="px-5 py-3 text-left">Buyer</th>
                  <th className="px-5 py-3 text-left">Organization</th>
                  <th className="px-5 py-3 text-left">Phone</th>
                  <th className="px-5 py-3 text-center">Status</th>
                  <th className="px-5 py-3 text-right">Joined</th>
                  {isOwner && <th className="px-5 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customers.map((u) => (
                  <tr key={u._id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-slate-900">{u.name}</p>
                      <p className="text-xs text-slate-400">{u.email}</p>
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">{u.companyName || "—"}</td>
                    <td className="px-5 py-3.5 text-slate-500 tabular-nums">{u.phone || "—"}</td>
                    <td className="px-5 py-3.5 text-center">
                      <StatusBadge status={u.isActive !== false ? "Active" : "Inactive"} />
                    </td>
                    <td className="px-5 py-3.5 text-right text-slate-400 text-xs tabular-nums">
                      {new Date(u.createdAt).toLocaleDateString("en-IN")}
                    </td>
                    {isOwner && (
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => handleToggleCustomer(u._id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold min-h-0 ${u.isActive !== false
                              ? "bg-red-50 text-red-600 hover:bg-red-100"
                              : "bg-secondary-light text-secondary-dark hover:bg-secondary/20"
                            }`}
                        >
                          {u.isActive !== false ? "Deactivate" : "Activate"}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {customerTotalPages > 1 && (
            <div className="px-6 py-3.5 border-t border-slate-100 flex justify-end gap-2">
              {[...Array(customerTotalPages)].map((_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setCustomerPage(i + 1)}
                  className={`w-8 h-8 rounded-lg text-xs font-semibold min-h-0 ${customerPage === i + 1
                      ? "bg-primary text-white"
                      : "border border-slate-200 text-slate-600"
                    }`}
                >
                  {i + 1}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Invite Staff Modal */}
      {showInvite && (
        <div className="fixed inset-0 bg-primary/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 overflow-y-auto">
          <form onSubmit={handleInviteSubmit} className="bg-white border border-slate-200 rounded-2xl p-6 w-full max-w-lg shadow-2xl space-y-4 my-8">
            <h3 className="font-bold text-lg text-slate-900">Invite Pharmacy Staff Member</h3>
            <div className="grid sm:grid-cols-2 gap-3.5">
              <div>
                <label className="label">Full Name *</label>
                <input
                  type="text"
                  required
                  value={inviteForm.name}
                  onChange={(e) => setInviteForm((p) => ({ ...p, name: e.target.value }))}
                  className="input"
                  placeholder="Dr. Ananya Sharma"
                />
              </div>
              <div>
                <label className="label">Work Email *</label>
                <input
                  type="email"
                  required
                  value={inviteForm.email}
                  onChange={(e) => setInviteForm((p) => ({ ...p, email: e.target.value }))}
                  className="input"
                  placeholder="staff@pharmacy.com"
                />
              </div>
            </div>
            <div>
              <label className="label">Role</label>
              <select
                value={inviteForm.role}
                onChange={(e) => setInviteForm((p) => ({ ...p, role: e.target.value }))}
                className="input"
              >
                <option value="staff">Staff (explicit permissions only)</option>
                <option value="manager">Manager (catalog & orders)</option>
                <option value="admin">Admin (full store ops except staff/settings)</option>
                {isOwner && <option value="owner">Owner (unrestricted store owner)</option>}
              </select>
            </div>
            {inviteForm.role !== "owner" && (
              <div>
                <label className="label">Additional Granular Permissions</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto p-3 rounded-xl bg-slate-50 border border-slate-200">
                  {ALL_STAFF_PERMISSIONS.filter(
                    (perm) => isOwner || hasStaffPermission(me, perm.key)
                  ).map((perm) => (
                    <label key={perm.key} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={inviteForm.permissions.includes(perm.key)}
                        onChange={() =>
                          togglePermission(inviteForm.permissions, (next) =>
                            setInviteForm((p) => ({ ...p, permissions: next }))
                            , perm.key)
                        }
                        className="w-4 h-4 accent-primary"
                      />
                      <span>{perm.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            <div className="flex gap-3 pt-2">
              <button type="submit" disabled={inviting} className="btn-primary flex-1">
                {inviting ? "Inviting..." : "Send Invitation"}
              </button>
              <button type="button" onClick={() => setShowInvite(false)} className="btn-outline flex-1">
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Staff Role / Permissions Modal */}
      {editMember && (
        <div className="fixed inset-0 bg-primary/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 w-full max-w-lg shadow-2xl space-y-4 my-8">
            <h3 className="font-bold text-lg text-slate-900">
              Update Access: {editMember.user?.name}
            </h3>
            <div>
              <label className="label">Role</label>
              <select
                value={editRole}
                onChange={(e) => setEditRole(e.target.value)}
                className="input"
              >
                <option value="staff">Staff</option>
                <option value="manager">Manager</option>
                <option value="admin">Admin</option>
                {isOwner && <option value="owner">Owner</option>}
              </select>
            </div>
            {editRole !== "owner" && (
              <div>
                <label className="label">Explicit Permissions</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto p-3 rounded-xl bg-slate-50 border border-slate-200">
                  {ALL_STAFF_PERMISSIONS.filter(
                    (perm) => isOwner || hasStaffPermission(me, perm.key)
                  ).map((perm) => (
                    <label key={perm.key} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editPermissions.includes(perm.key)}
                        onChange={() => togglePermission(editPermissions, setEditPermissions, perm.key)}
                        className="w-4 h-4 accent-primary"
                      />
                      <span>{perm.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            <div className="flex gap-3 pt-2">
              <button type="button" onClick={handleSaveMemberRole} disabled={savingRole} className="btn-primary flex-1">
                {savingRole ? "Saving..." : "Save Access"}
              </button>
              <button type="button" onClick={() => setEditMember(null)} className="btn-outline flex-1">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title="Remove Staff Membership?"
        message={`Remove ${removeTarget?.user?.name || "this staff member"} from this pharmacy workspace?`}
        confirmText="Remove Staff"
        onConfirm={handleRemoveStaff}
        onCancel={() => setRemoveTarget(null)}
      />
    </div>
  );
}
