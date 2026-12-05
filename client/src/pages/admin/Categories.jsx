import { useState, useEffect, useCallback } from "react";
import { useSelector } from "react-redux";
import { FaEdit, FaTrash, FaPlus, FaExclamationCircle, FaTags } from "react-icons/fa";
import api from "../../services/api";
import toast from "react-hot-toast";
import Spinner from "../../components/common/Spinner";
import EmptyState from "../../components/common/EmptyState";
import PageHeader from "../../components/ui/PageHeader";
import StatusBadge from "../../components/ui/StatusBadge";
import ConfirmDialog from "../../components/common/ConfirmDialog";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";
import { hasStaffPermission } from "../../utils/permissions";

function FieldError({ msg }) {
  if (!msg) return null;
  return (
    <div className="flex items-center gap-1.5 mt-1.5 px-3 py-1.5 bg-red-50 border border-red-200 rounded-lg">
      <FaExclamationCircle className="text-red-500 text-xs flex-shrink-0" />
      <p className="text-xs text-red-600 font-medium">{msg}</p>
    </div>
  );
}

export default function AdminCategories() {
  useDocumentTitle("Categories", "manage");
  const { user } = useSelector((s) => s.auth);
  const canWrite = hasStaffPermission(user, "catalog:write");
  const isOwner = user?.role === "owner";

  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState({ name: "", description: "", isActive: true });
  const [formErrors, setFormErrors] = useState({});
  const [confirm, setConfirm] = useState(null);

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    api
      .get("/categories/all")
      .then((r) => setCategories(r.data.categories || []))
      .catch((err) => {
        setError(err.response?.data?.message || "Failed to load categories.");
      })
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => { load(); }, [load]);

  const openAdd = () => { setForm({ name: "", description: "", isActive: true }); setFormErrors({}); setModal("add"); };
  const openEdit = (c) => { setForm({ name: c.name, description: c.description || "", isActive: c.isActive !== false }); setFormErrors({}); setModal(c); };

  const validateForm = () => {
    const errs = {};
    if (!form.name.trim()) errs.name = "Category name is required.";
    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSave = async () => {
    if (!validateForm()) return;
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim(),
        ...(modal !== "add" ? { isActive: form.isActive } : {}),
      };
      if (modal === "add") await api.post("/categories", payload);
      else await api.put(`/categories/${modal._id}`, payload);
      toast.success(modal === "add" ? "Category added!" : "Category updated!");
      setModal(null);
      load();
    } catch (err) {
      const msg =
        err.response?.data?.errors?.[0]?.message ||
        err.response?.data?.message ||
        "Failed to save category";
      toast.error(msg);
    }
  };

  const handleDelete = async () => {
    try {
      await api.delete(`/categories/${confirm}`);
      toast.success("Category deleted!");
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || "Cannot delete — products exist");
    } finally {
      setConfirm(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Catalog Taxonomy"
        title="Categories"
        subtitle={`${categories.length} therapeutic and product categories configured`}
        actions={
          canWrite && (
            <button onClick={openAdd} className="btn-primary">
              <FaPlus className="text-xs" /> Add Category
            </button>
          )
        }
      />

      {loading ? (
        <Spinner label="Loading categories..." />
      ) : error ? (
        <div className="card">
          <EmptyState
            icon={FaTags}
            title="Unable to load categories"
            description={error}
            action={<button onClick={load} className="btn-primary">Retry</button>}
          />
        </div>
      ) : categories.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={FaTags}
            title="No categories configured"
            description="Group products cleanly into dosage forms or therapeutic segments."
            action={canWrite ? <button onClick={openAdd} className="btn-primary">Add Category</button> : null}
          />
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="saas-table-head">
                <tr>
                  <th className="px-5 py-3 text-left">Name</th>
                  <th className="px-5 py-3 text-left">Description</th>
                  <th className="px-5 py-3 text-center">Products</th>
                  <th className="px-5 py-3 text-center">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {categories.map((c) => (
                  <tr key={c._id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-5 py-3.5 font-semibold text-slate-900">{c.name}</td>
                    <td className="px-5 py-3.5 text-slate-500">{c.description || "—"}</td>
                    <td className="px-5 py-3.5 text-center">
                      <span className="badge-primary tabular-nums">{c.productCount || 0}</span>
                    </td>
                    <td className="px-5 py-3.5 text-center">
                      <StatusBadge status={c.isActive !== false ? "Active" : "Inactive"} />
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex justify-end gap-1.5">
                        {canWrite && (
                          <button onClick={() => openEdit(c)} className="w-8 h-8 bg-slate-100 text-slate-700 rounded-lg flex items-center justify-center hover:bg-primary hover:text-white transition-all min-h-0" aria-label="Edit category">
                            <FaEdit className="text-xs" />
                          </button>
                        )}
                        {isOwner && (
                          <button onClick={() => setConfirm(c._id)} className="w-8 h-8 bg-red-50 text-red-600 rounded-lg flex items-center justify-center hover:bg-red-600 hover:text-white transition-all min-h-0" aria-label="Delete category">
                            <FaTrash className="text-xs" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="md:hidden divide-y divide-slate-100">
            {categories.map((c) => (
              <div key={c._id} className="p-4 flex flex-col gap-2.5">
                <div className="flex justify-between items-center gap-3">
                  <h4 className="font-semibold text-sm text-slate-900 truncate">{c.name}</h4>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    {canWrite && <button onClick={() => openEdit(c)} className="w-8 h-8 bg-slate-100 text-slate-700 rounded-lg flex items-center justify-center min-h-0"><FaEdit className="text-xs" /></button>}
                    {isOwner && <button onClick={() => setConfirm(c._id)} className="w-8 h-8 bg-red-50 text-red-600 rounded-lg flex items-center justify-center min-h-0"><FaTrash className="text-xs" /></button>}
                  </div>
                </div>
                <p className="text-xs text-slate-500 line-clamp-2">{c.description || "No description provided"}</p>
                <div className="flex justify-between items-center text-xs mt-1">
                  <span className="font-semibold text-primary tabular-nums">{c.productCount || 0} products</span>
                  <StatusBadge status={c.isActive !== false ? "Active" : "Inactive"} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {modal && (
        <div className="fixed inset-0 bg-primary/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 w-full max-w-sm shadow-2xl">
            <h3 className="font-bold text-lg text-slate-900 mb-5">{modal === "add" ? "Add Category" : "Edit Category"}</h3>
            <div className="space-y-4">
              <div>
                <label className="label">Name <span className="text-red-500">*</span></label>
                <input
                  value={form.name}
                  onChange={(e) => { setForm({ ...form, name: e.target.value }); if (formErrors.name) setFormErrors({}); }}
                  className={`input ${formErrors.name ? "border-red-400 bg-red-50/30" : ""}`}
                  placeholder="e.g. Tablets"
                />
                <FieldError msg={formErrors.name} />
              </div>
              <div>
                <label className="label">Description</label>
                <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="input" rows="3" placeholder="Optional category notes" />
              </div>
              {modal !== "add" && (
                <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                    className="w-4 h-4 accent-primary"
                  />
                  <span>Active in Storefront Catalog</span>
                </label>
              )}
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={handleSave} className="btn-primary flex-1">Save</button>
              <button onClick={() => setModal(null)} className="btn-outline flex-1">Cancel</button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!confirm}
        title="Delete Category?"
        message="This will permanently delete the category and cannot be undone."
        confirmText="Delete Category"
        onConfirm={handleDelete}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
