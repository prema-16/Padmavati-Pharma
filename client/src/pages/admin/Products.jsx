import { imgUrl } from "../../services/imageHelper";
import { useState, useEffect, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FaEdit, FaTrash, FaPlus, FaPills, FaSearch, FaWarehouse } from "react-icons/fa";
import api from "../../services/api";
import Spinner from "../../components/common/Spinner";
import EmptyState from "../../components/common/EmptyState";
import PageHeader from "../../components/ui/PageHeader";
import StatusBadge from "../../components/ui/StatusBadge";
import toast from "react-hot-toast";
import { useSelector } from "react-redux";
import ConfirmDialog from "../../components/common/ConfirmDialog";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";
import { hasStaffPermission } from "../../utils/permissions";

export default function AdminProducts() {
  useDocumentTitle("Products", "manage");
  const navigate = useNavigate();
  const { user } = useSelector((s) => s.auth);
  const canWrite = hasStaffPermission(user, "catalog:write");
  const canAdjustInventory = hasStaffPermission(user, "inventory:adjust");
  const isOwner = user?.role === "owner";

  const [products, setProducts] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [confirm, setConfirm] = useState(null);
  const [searchInput, setSearchInput] = useState("");
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1);
      setSearchTerm(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams({
      limit: "20",
      page: String(page),
      isActive: "all",
    });
    if (searchTerm) params.set("search", searchTerm);

    api
      .get(`/products?${params.toString()}`)
      .then((r) => {
        setProducts(r.data.products || []);
        setTotalPages(r.data.totalPages || 1);
        setTotalCount(r.data.total ?? (r.data.products || []).length);
      })
      .catch((err) => {
        setError(err.response?.data?.message || "Failed to load catalog inventory.");
      })
      .finally(() => setLoading(false));
  }, [page, searchTerm]);

  useEffect(() => { load(); }, [load]);

  const handleDelete = async () => {
    try {
      await api.delete(`/products/${confirm}`);
      toast.success("Product deactivated");
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to delete product");
    } finally {
      setConfirm(null);
    }
  };

  const filteredProducts = products;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Catalog Management"
        title="Products"
        subtitle={`${totalCount} catalog item(s) across pharmacy inventory`}
        actions={
          <div className="flex flex-wrap gap-2">
            {canAdjustInventory && (
              <Link to="/admin/inventory" className="btn-outline">
                <FaWarehouse className="text-xs" /> Adjust Stock
              </Link>
            )}
            {canWrite && (
              <Link to="/admin/products/add" className="btn-primary">
                <FaPlus className="text-xs" /> Add Product
              </Link>
            )}
          </div>
        }
      />

      {/* Filter Bar */}
      <div className="card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <FaSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search all products by name or manufacturer..."
            className="input pl-9 py-2 text-sm"
          />
        </div>
        <span className="text-xs font-medium text-slate-500 tabular-nums">
          Showing {filteredProducts.length} of {totalCount}
        </span>
      </div>

      {loading ? (
        <Spinner label="Loading catalog inventory..." />
      ) : error ? (
        <div className="card">
          <EmptyState
            icon={FaPills}
            title="Unable to load products"
            description={error}
            action={<button onClick={load} className="btn-primary">Retry</button>}
          />
        </div>
      ) : filteredProducts.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={FaPills}
            title="No products found"
            description="Add formulations to build your wholesale catalog or clear the active search."
            action={
              searchTerm ? (
                <button onClick={() => { setSearchInput(""); setSearchTerm(""); }} className="btn-outline">Clear Search</button>
              ) : canWrite ? (
                <Link to="/admin/products/add" className="btn-primary">Add Product</Link>
              ) : null
            }
          />
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto hidden md:block">
            <table className="w-full text-sm">
              <thead className="saas-table-head">
                <tr>
                  <th className="px-5 py-3 text-left">Product</th>
                  <th className="px-5 py-3 text-left">Category</th>
                  <th className="px-5 py-3 text-right">MRP</th>
                  <th className="px-5 py-3 text-right">Wholesale</th>
                  <th className="px-5 py-3 text-center">Stock</th>
                  <th className="px-5 py-3 text-center">Expiry</th>
                  <th className="px-5 py-3 text-center">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProducts.map((p) => {
                  const isExpiring =
                    p.expiryDate && new Date(p.expiryDate) < new Date(Date.now() + 30 * 86400000);
                  return (
                    <tr key={p._id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          {p.image ? (
                            <img src={imgUrl(p.image)} className="w-10 h-10 object-cover rounded-lg border border-slate-200 bg-white flex-shrink-0" alt="" />
                          ) : (
                            <div className="w-10 h-10 bg-primary-light text-primary rounded-lg flex items-center justify-center flex-shrink-0">
                              <FaPills className="text-sm" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 truncate max-w-[220px]">{p.name}</p>
                            <p className="text-xs text-slate-400 truncate">{p.manufacturer}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <span className="badge-primary">{p.category?.name || "Uncategorized"}</span>
                      </td>
                      <td className="px-5 py-3.5 text-right text-slate-500 tabular-nums">₹{p.mrp}</td>
                      <td className="px-5 py-3.5 text-right font-bold text-primary tabular-nums">₹{p.distributorPrice}</td>
                      <td className="px-5 py-3.5 text-center tabular-nums">
                        <span className={p.stock === 0 ? "badge-danger" : p.stock < 10 ? "badge-warning" : "text-slate-700 font-semibold"}>
                          {p.stock}
                        </span>
                      </td>
                      <td className={`px-5 py-3.5 text-center text-xs tabular-nums ${isExpiring ? "text-red-600 font-bold" : "text-slate-500"}`}>
                        {p.expiryDate ? new Date(p.expiryDate).toLocaleDateString("en-IN", { month: "short", year: "numeric" }) : "—"}
                      </td>
                      <td className="px-5 py-3.5 text-center">
                        <StatusBadge status={p.isActive !== false ? "Active" : "Inactive"} />
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          {canWrite && (
                            <button
                              onClick={() => navigate(`/admin/products/edit/${p._id}`)}
                              className="w-8 h-8 bg-slate-100 text-slate-700 rounded-lg flex items-center justify-center hover:bg-primary hover:text-white transition-all min-h-0"
                              aria-label="Edit product"
                            >
                              <FaEdit className="text-xs" />
                            </button>
                          )}
                          {isOwner && (
                            <button
                              onClick={() => setConfirm(p._id)}
                              className="w-8 h-8 bg-red-50 text-red-600 rounded-lg flex items-center justify-center hover:bg-red-600 hover:text-white transition-all min-h-0"
                              aria-label="Delete product"
                            >
                              <FaTrash className="text-xs" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="md:hidden divide-y divide-slate-100">
            {filteredProducts.map((p) => (
              <div key={p._id} className="p-4 flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  {p.image ? (
                    <img src={imgUrl(p.image)} className="w-12 h-12 object-cover rounded-lg border border-slate-200 flex-shrink-0" alt="" />
                  ) : (
                    <div className="w-12 h-12 bg-primary-light text-primary rounded-lg flex items-center justify-center flex-shrink-0">
                      <FaPills />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <h4 className="font-semibold text-sm text-slate-900 truncate">{p.name}</h4>
                    <p className="text-xs text-slate-400 truncate">{p.manufacturer}</p>
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    {canWrite && (
                      <button
                        onClick={() => navigate(`/admin/products/edit/${p._id}`)}
                        className="w-8 h-8 bg-slate-100 text-slate-700 rounded-lg flex items-center justify-center min-h-0"
                      >
                        <FaEdit className="text-xs" />
                      </button>
                    )}
                    {isOwner && (
                      <button
                        onClick={() => setConfirm(p._id)}
                        className="w-8 h-8 bg-red-50 text-red-600 rounded-lg flex items-center justify-center min-h-0"
                      >
                        <FaTrash className="text-xs" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                  <div><span className="text-slate-400">Category:</span> <span className="font-semibold text-primary">{p.category?.name}</span></div>
                  <div className="text-right"><StatusBadge status={p.isActive !== false ? "Active" : "Inactive"} /></div>
                  <div><span className="text-slate-400">MRP / Dist:</span> <span className="font-medium text-slate-700">₹{p.mrp}</span> / <span className="font-bold text-primary">₹{p.distributorPrice}</span></div>
                  <div className="text-right"><span className="text-slate-400">Stock:</span> <span className="font-bold text-slate-900">{p.stock}</span></div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex justify-center gap-2">
          {[...Array(totalPages)].map((_, i) => (
            <button
              key={i}
              onClick={() => setPage(i + 1)}
              className={`w-9 h-9 rounded-lg text-xs font-semibold tabular-nums min-h-0 ${
                page === i + 1
                  ? "bg-primary text-white"
                  : "bg-white border border-slate-200 text-slate-600 hover:border-primary"
              }`}
            >
              {i + 1}
            </button>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={!!confirm}
        title="Delete Product?"
        message="This will permanently remove the formulation from catalog and cannot be undone."
        confirmText="Delete Product"
        onConfirm={handleDelete}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
