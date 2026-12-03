import { useState, useEffect } from "react";
import { FaEdit, FaTrash, FaPlus, FaExclamationCircle, FaTags } from "react-icons/fa";
import api from "../../services/api";
import toast from "react-hot-toast";
import Spinner from "../../components/common/Spinner";
import EmptyState from "../../components/common/EmptyState";
import PageHeader from "../../components/ui/PageHeader";
import StatusBadge from "../../components/ui/StatusBadge";
import ConfirmDialog from "../../components/common/ConfirmDialog";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";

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
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState({ name: "", description: "" });
  const [formErrors, setFormErrors] = useState({});
  const [confirm, setConfirm] = useState(null);

  const load = () => {
    api.get("/categories/all").then((r) => setCategories(r.data.categories)).finally(() => setLoading(false));
  };
  useEffect(() => { load(); }, []);

  const openAdd = () => { setForm({ name: "", description: "" }); setFormErrors({}); setModal("add"); };
  const openEdit = (c) => { setForm({ name: c.name, description: c.description || "" }); setFormErrors({}); setModal(c); };

  const validateForm = () => {
    const errs = {};
    if (!form.name.trim()) errs.name = "Category name is required.";
    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSave = async () => {
    if (!validateForm()) return;
    try {
      if (modal === "add") await api.post("/categories", form);
      else await api.put(`/categories/${modal._id}`, form);
      toast.success(modal === "add" ? "Category added!" : "Category updated!");
      setModal(null);
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed");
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
          <button onClick={openAdd} className="btn-primary">
            <FaPlus className="text-xs" /> Add Category
          </button>
        }
      />

      {loading ? (
        <Spinner label="Loading categories..." />
      ) : categories.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={FaTags}
            title="No categories configured"
            description="Group products cleanly into dosage forms or therapeutic segments."
            action={<button onClick={openAdd} className="btn-primary">Add Category</button>}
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
                        <button onClick={() => openEdit(c)} className="w-8 h-8 bg-slate-100 text-slate-700 rounded-lg flex items-center justify-center hover:bg-primary hover:text-white transition-all min-h-0" aria-label="Edit category">
                          <FaEdit className="text-xs" />
                        </button>
                        <button onClick={() => setConfirm(c._id)} className="w-8 h-8 bg-red-50 text-red-600 rounded-lg flex items-center justify-center hover:bg-red-600 hover:text-white transition-all min-h-0" aria-label="Delete category">
                          <FaTrash className="text-xs" />
                        </button>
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
                    <button onClick={() => openEdit(c)} className="w-8 h-8 bg-slate-100 text-slate-700 rounded-lg flex items-center justify-center min-h-0"><FaEdit className="text-xs" /></button>
                    <button onClick={() => setConfirm(c._id)} className="w-8 h-8 bg-red-50 text-red-600 rounded-lg flex items-center justify-center min-h-0"><FaTrash className="text-xs" /></button>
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
