import { useState, useEffect } from "react";
import { useSelector } from "react-redux";
import { FaUsers } from "react-icons/fa";
import api from "../../services/api";
import Spinner from "../../components/common/Spinner";
import EmptyState from "../../components/common/EmptyState";
import PageHeader from "../../components/ui/PageHeader";
import StatusBadge from "../../components/ui/StatusBadge";
import toast from "react-hot-toast";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";

export default function AdminUsers() {
  useDocumentTitle("Customers & Staff", "manage");
  const { user: me } = useSelector((s) => s.auth);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [roleFilter, setRoleFilter] = useState("");
  const [modal, setModal] = useState(null);
  const [newRole, setNewRole] = useState("");

  const load = () => {
    setLoading(true);
    api.get(`/admin/users?role=${roleFilter}&limit=50`).then((r) => setUsers(r.data.users)).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [roleFilter]);

  const handleRoleUpdate = async () => {
    try {
      await api.put(`/admin/users/${modal._id}/role`, { role: newRole });
      toast.success("Role updated!");
      setModal(null);
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed");
    }
  };

  const handleToggle = async (id) => {
    try {
      await api.put(`/admin/users/${id}/toggle`);
      toast.success("User status updated");
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed");
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Directory & Permissions"
        title="Customers & Staff"
        subtitle="Manage pharmacy buyer accounts, staff memberships, and activation states"
      />

      <div className="flex gap-2 flex-wrap">
        {["", "owner", "staff", "customer"].map((r) => (
          <button
            key={r || "all"}
            onClick={() => setRoleFilter(r)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all min-h-0 ${
              roleFilter === r
                ? "bg-primary text-white shadow-xs"
                : "bg-white border border-slate-200 text-slate-600 hover:border-primary"
            }`}
          >
            {r ? r.charAt(0).toUpperCase() + r.slice(1) : "All Accounts"}
          </button>
        ))}
      </div>

      {loading ? (
        <Spinner label="Loading accounts..." />
      ) : users.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={FaUsers}
            title="No users found"
            description="No accounts matched the selected role filter."
            action={roleFilter ? <button onClick={() => setRoleFilter("")} className="btn-outline">Reset Filter</button> : null}
          />
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto hidden md:block">
            <table className="w-full text-sm">
              <thead className="saas-table-head">
                <tr>
                  <th className="px-5 py-3 text-left">Account</th>
                  <th className="px-5 py-3 text-left">Organization</th>
                  <th className="px-5 py-3 text-left">Phone</th>
                  <th className="px-5 py-3 text-center">Role</th>
                  <th className="px-5 py-3 text-center">Status</th>
                  <th className="px-5 py-3 text-right">Joined</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u._id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 bg-primary text-white rounded-lg flex items-center justify-center font-bold text-xs flex-shrink-0">
                          {u.name?.charAt(0)?.toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 truncate">{u.name}</p>
                          <p className="text-xs text-slate-400 truncate">{u.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">{u.companyName || "—"}</td>
                    <td className="px-5 py-3.5 text-slate-500 tabular-nums">{u.phone || "—"}</td>
                    <td className="px-5 py-3.5 text-center"><StatusBadge status={u.role} /></td>
                    <td className="px-5 py-3.5 text-center"><StatusBadge status={u.isActive !== false ? "Active" : "Inactive"} /></td>
                    <td className="px-5 py-3.5 text-right text-slate-400 text-xs tabular-nums">
                      {new Date(u.createdAt).toLocaleDateString("en-IN")}
                    </td>
                    <td className="px-5 py-3.5">
                      {me?.role === "owner" && u._id !== me._id && u.userId !== me._id && (
                        <div className="flex justify-end gap-2">
                          {u.accountType !== "customer" && (
                            <button onClick={() => { setModal(u); setNewRole(u.role); }} className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 hover:border-primary min-h-0">
                              Role
                            </button>
                          )}
                          <button
                            onClick={() => handleToggle(u._id)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold min-h-0 ${
                              u.isActive !== false ? "bg-red-50 text-red-600 hover:bg-red-100" : "bg-secondary-light text-secondary-dark hover:bg-secondary/20"
                            }`}
                          >
                            {u.isActive !== false ? "Deactivate" : "Activate"}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="md:hidden divide-y divide-slate-100">
            {users.map((u) => (
              <div key={u._id} className="p-4 flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-primary text-white rounded-lg flex items-center justify-center font-bold text-sm flex-shrink-0">
                    {u.name?.charAt(0)?.toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h4 className="font-semibold text-sm text-slate-900 truncate">{u.name}</h4>
                    <p className="text-xs text-slate-400 truncate">{u.email}</p>
                  </div>
                  <StatusBadge status={u.role} />
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-xs">
                  <div><span className="text-slate-400">Company:</span> <span className="font-medium text-slate-700">{u.companyName || "—"}</span></div>
                  <div><span className="text-slate-400">Phone:</span> <span className="font-medium text-slate-700 tabular-nums">{u.phone || "—"}</span></div>
                  <div><StatusBadge status={u.isActive !== false ? "Active" : "Inactive"} /></div>
                  <div className="text-right text-slate-400 tabular-nums">{new Date(u.createdAt).toLocaleDateString("en-IN")}</div>
                </div>
                {me?.role === "owner" && u._id !== me._id && u.userId !== me._id && (
                  <div className="flex gap-2.5">
                    {u.accountType !== "customer" && (
                      <button onClick={() => { setModal(u); setNewRole(u.role); }} className="flex-1 py-2 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 min-h-0">Change Role</button>
                    )}
                    <button onClick={() => handleToggle(u._id)} className={`flex-1 py-2 rounded-lg text-xs font-semibold min-h-0 ${u.isActive !== false ? "bg-red-50 text-red-600" : "bg-secondary-light text-secondary-dark"}`}>
                      {u.isActive !== false ? "Deactivate" : "Activate"}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {modal && (
        <div className="fixed inset-0 bg-primary/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="font-bold text-lg text-slate-900 mb-4">Change Role for {modal.name}</h3>
            <select value={newRole} onChange={(e) => setNewRole(e.target.value)} className="input mb-5">
              <option value="staff">Staff</option>
              <option value="manager">Manager</option>
              <option value="admin">Admin</option>
              <option value="owner">Owner</option>
            </select>
            <div className="flex gap-3">
              <button onClick={handleRoleUpdate} className="btn-primary flex-1">Update Role</button>
              <button onClick={() => setModal(null)} className="btn-outline flex-1">Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
