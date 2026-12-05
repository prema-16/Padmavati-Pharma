import { useState, useEffect, useCallback } from "react";
import { useSelector } from "react-redux";
import { FaWarehouse, FaPlus, FaMinus, FaChevronLeft, FaChevronRight } from "react-icons/fa";
import api from "../../services/api";
import Spinner from "../../components/common/Spinner";
import EmptyState from "../../components/common/EmptyState";
import PageHeader from "../../components/ui/PageHeader";
import toast from "react-hot-toast";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";
import { hasStaffPermission } from "../../utils/permissions";

const SOURCE_LABELS = {
  order_placed: "Order Placed",
  order_cancelled: "Order Cancelled",
  admin_adjustment: "Admin Adjustment",
  product_deactivated: "Product Deactivated",
  stock_in: "Stock Replenished",
};

export default function AdminInventory() {
  useDocumentTitle("Inventory Logs", "manage");
  const { user } = useSelector((s) => s.auth);
  const canAdjust = hasStaffPermission(user, "inventory:adjust");

  const [logs, setLogs] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [showAdjust, setShowAdjust] = useState(false);
  const [adjustForm, setAdjustForm] = useState({ productId: "", delta: "", notes: "" });
  const [adjusting, setAdjusting] = useState(false);

  const loadLogs = useCallback(async (targetPage = page) => {
    setLoading(true);
    setError("");
    try {
      const res = await api.get(`/admin/inventory-logs?page=${targetPage}&limit=25`);
      setLogs(res.data?.logs || []);
      setTotalPages(res.data?.totalPages || 1);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to load inventory audit logs");
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    loadLogs(page);
  }, [page, loadLogs]);

  useEffect(() => {
    if (!canAdjust) return;
    api
      .get("/products?limit=100&isActive=all")
      .then((res) => setProducts(res.data?.products || []))
      .catch(() => {});
  }, [canAdjust]);

  const handleAdjustSubmit = async (e) => {
    e.preventDefault();
    const numericDelta = Number(adjustForm.delta);
    if (!adjustForm.productId) {
      toast.error("Select a catalog product");
      return;
    }
    if (!Number.isInteger(numericDelta) || numericDelta === 0) {
      toast.error("Enter a non-zero whole number stock change (e.g. +50 or -5)");
      return;
    }

    setAdjusting(true);
    try {
      const res = await api.post(`/admin/inventory/${adjustForm.productId}/adjust`, {
        delta: numericDelta,
        notes: adjustForm.notes,
      });
      const updatedProduct = res.data?.product;
      if (updatedProduct?._id) {
        setProducts((prev) =>
          prev.map((p) => (p._id === updatedProduct._id ? { ...p, stock: updatedProduct.stock } : p))
        );
      }
      toast.success(`Updated stock to ${updatedProduct?.stock ?? ""}`);
      setShowAdjust(false);
      setAdjustForm({ productId: "", delta: "", notes: "" });
      loadLogs(1);
      setPage(1);
    } catch (err) {
      toast.error(err.response?.data?.message || "Stock adjustment failed");
    } finally {
      setAdjusting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Stock Control"
        title="Inventory Audit & Adjustments"
        subtitle="Track order stock deductions, cancellation restorations, and manual stock movements"
        actions={
          canAdjust && (
            <button type="button" onClick={() => setShowAdjust(true)} className="btn-primary">
              <FaPlus className="text-xs" /> Adjust Stock
            </button>
          )
        }
      />

      {loading ? (
        <Spinner label="Loading inventory logs..." />
      ) : error ? (
        <div className="card">
          <EmptyState
            icon={FaWarehouse}
            title="Unable to load inventory logs"
            description={error}
            action={<button onClick={() => loadLogs(page)} className="btn-primary">Retry</button>}
          />
        </div>
      ) : logs.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={FaWarehouse}
            title="No inventory movements yet"
            description="Stock additions, order deductions, and manual adjustments will appear here."
            action={
              canAdjust && (
                <button type="button" onClick={() => setShowAdjust(true)} className="btn-primary">
                  <FaPlus className="text-xs" /> Record Stock Adjustment
                </button>
              )
            }
          />
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="saas-table-head">
                <tr>
                  <th className="px-5 py-3 text-left">Product</th>
                  <th className="px-5 py-3 text-left">Source</th>
                  <th className="px-5 py-3 text-center">Change</th>
                  <th className="px-5 py-3 text-center">Before → After</th>
                  <th className="px-5 py-3 text-left">Actor / Note</th>
                  <th className="px-5 py-3 text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {logs.map((log) => (
                  <tr key={log._id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-slate-900">{log.product?.name || "Archived SKU"}</p>
                      {log.product?.batchNumber && (
                        <p className="text-[11px] font-mono text-slate-400">{log.product.batchNumber}</p>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-slate-700 font-medium">
                      {SOURCE_LABELS[log.source] || log.source}
                    </td>
                    <td className="px-5 py-3.5 text-center tabular-nums font-bold">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md ${
                          log.delta >= 0
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-red-50 text-red-700"
                        }`}
                      >
                        {log.delta >= 0 ? <FaPlus className="text-[9px]" /> : <FaMinus className="text-[9px]" />}
                        {Math.abs(log.delta)}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-center tabular-nums text-slate-600">
                      {log.stockBefore} → <strong className="text-slate-900">{log.stockAfter}</strong>
                    </td>
                    <td className="px-5 py-3.5 text-slate-600 max-w-xs">
                      <p className="truncate">{log.notes || "—"}</p>
                      {log.userId?.email && (
                        <p className="text-[11px] text-slate-400 truncate">{log.userId.email}</p>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right text-slate-400 tabular-nums">
                      {new Date(log.createdAt).toLocaleString("en-IN")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="px-6 py-3.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>Page {page} of {totalPages}</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="btn-outline px-3 py-1.5 min-h-0 text-xs disabled:opacity-40"
                >
                  <FaChevronLeft /> Prev
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="btn-outline px-3 py-1.5 min-h-0 text-xs disabled:opacity-40"
                >
                  Next <FaChevronRight />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {showAdjust && (
        <div className="fixed inset-0 bg-primary/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <form onSubmit={handleAdjustSubmit} className="bg-white border border-slate-200 rounded-2xl p-6 w-full max-w-md shadow-2xl space-y-4">
            <h3 className="font-bold text-lg text-slate-900">Manual Stock Adjustment</h3>
            <div>
              <label className="label">Product *</label>
              <select
                value={adjustForm.productId}
                onChange={(e) => setAdjustForm((p) => ({ ...p, productId: e.target.value }))}
                className="input text-sm"
                required
              >
                <option value="">Select product...</option>
                {products.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.name} (Current: {p.stock})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Quantity Delta (+ add, - deduct) *</label>
              <input
                type="number"
                step="1"
                value={adjustForm.delta}
                onChange={(e) => setAdjustForm((p) => ({ ...p, delta: e.target.value }))}
                className="input"
                placeholder="e.g. 50 or -10"
                required
              />
            </div>
            <div>
              <label className="label">Reason / Batch Note</label>
              <input
                type="text"
                value={adjustForm.notes}
                onChange={(e) => setAdjustForm((p) => ({ ...p, notes: e.target.value }))}
                className="input"
                placeholder="Supplier restock or damaged stock write-off"
                maxLength={300}
              />
            </div>
            <div className="flex gap-3 pt-2">
              <button type="submit" disabled={adjusting} className="btn-primary flex-1">
                {adjusting ? "Updating..." : "Apply Adjustment"}
              </button>
              <button type="button" onClick={() => setShowAdjust(false)} className="btn-outline flex-1">
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
