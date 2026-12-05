import { imgUrl } from "../../services/imageHelper";
import { useState, useEffect, useCallback } from "react";
import { useParams } from "react-router-dom";
import { useSelector } from "react-redux";
import { FaCheck, FaPills, FaSave } from "react-icons/fa";
import api from "../../services/api";
import Spinner from "../../components/common/Spinner";
import EmptyState from "../../components/common/EmptyState";
import PageHeader from "../../components/ui/PageHeader";
import StatusBadge from "../../components/ui/StatusBadge";
import toast from "react-hot-toast";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";
import { hasStaffPermission } from "../../utils/permissions";

const ALLOWED_TRANSITIONS = {
  Pending: ["Pending", "Confirmed", "Packed", "Shipped", "Delivered", "Cancelled"],
  Confirmed: ["Confirmed", "Packed", "Shipped", "Delivered", "Cancelled"],
  Packed: ["Packed", "Shipped", "Delivered", "Cancelled"],
  Shipped: ["Shipped", "Delivered", "Cancelled"],
  Delivered: ["Delivered"],
  Cancelled: ["Cancelled"],
};

export default function AdminOrderDetail() {
  const { id } = useParams();
  useDocumentTitle("Order Details", "manage");
  const { user } = useSelector((s) => s.auth);
  const canManage = hasStaffPermission(user, "orders:manage");

  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [update, setUpdate] = useState({ status: "", paymentStatus: "Pending", trackingNumber: "", notes: "" });
  const [saving, setSaving] = useState(false);

  const loadOrder = useCallback(() => {
    setLoading(true);
    setError("");
    api
      .get(`/orders/${id}`)
      .then((r) => {
        setOrder(r.data.order);
        setUpdate({
          status: r.data.order.status,
          paymentStatus: r.data.order.paymentStatus || "Pending",
          trackingNumber: r.data.order.trackingNumber || "",
          notes: "",
        });
      })
      .catch((err) => {
        setError(err.response?.data?.message || "Failed to load order details.");
      })
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    loadOrder();
  }, [loadOrder]);

  const handleUpdate = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await api.put(`/admin/orders/${id}/status`, update);
      setOrder(r.data.order);
      setUpdate((prev) => ({
        ...prev,
        status: r.data.order.status,
        paymentStatus: r.data.order.paymentStatus || prev.paymentStatus,
        trackingNumber: r.data.order.trackingNumber || "",
        notes: "",
      }));
      toast.success("Order updated!");
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to update order");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Spinner label="Loading order details..." />;
  if (error || !order) {
    return (
      <div className="card">
        <EmptyState
          title={error ? "Unable to load order" : "Order not found"}
          description={error || "Verify the order identifier and try again."}
          action={error ? <button onClick={loadOrder} className="btn-primary">Retry</button> : null}
        />
      </div>
    );
  }

  const allowedOptions = ALLOWED_TRANSITIONS[order.status] || [order.status];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Fulfillment Record"
        title="Order Details"
        subtitle={order.orderNumber || `#${order._id}`}
        backTo="/admin/orders"
        backLabel="Back to Orders"
        actions={<StatusBadge status={order.status} />}
      />

      <div className="grid lg:grid-cols-[1fr_340px] gap-6 items-start">
        <div className="space-y-5">
          <div className="card overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <span className="text-sm font-bold text-slate-900">Line Items ({order.items.length})</span>
              <span className="font-bold text-primary text-lg tabular-nums">₹{order.totalPrice?.toFixed(2)}</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="saas-table-head">
                  <tr>
                    <th className="px-5 py-3 text-left">Product</th>
                    <th className="px-5 py-3 text-center">Qty</th>
                    <th className="px-5 py-3 text-right">Unit Price</th>
                    <th className="px-5 py-3 text-right">Line Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {order.items.map((item) => (
                    <tr key={item._id}>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          {item.product?.image ? (
                            <img src={imgUrl(item.product.image)} className="w-9 h-9 object-cover rounded-lg border border-slate-200 flex-shrink-0" alt="" />
                          ) : (
                            <div className="w-9 h-9 bg-slate-100 rounded-lg flex items-center justify-center text-slate-400 flex-shrink-0">
                              <FaPills className="text-xs" />
                            </div>
                          )}
                          <span className="font-medium text-slate-900">{item.product?.name || "N/A"}</span>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-center tabular-nums">{item.quantity}</td>
                      <td className="px-5 py-3.5 text-right tabular-nums text-slate-600">₹{item.price?.toFixed(2)}</td>
                      <td className="px-5 py-3.5 text-right font-bold text-primary tabular-nums">₹{item.total?.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 text-right space-y-1 text-sm tabular-nums">
              <p className="text-slate-500">Subtotal: ₹{order.subtotal?.toFixed(2)} · GST: ₹{order.gstAmount?.toFixed(2)}</p>
              <p className="font-bold text-slate-900 text-base">Total: ₹{order.totalPrice?.toFixed(2)}</p>
            </div>
          </div>

          {canManage && (
            <div className="card p-6">
              <h3 className="font-bold text-slate-900 mb-4">Update Fulfillment Status</h3>
              <form onSubmit={handleUpdate} className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="label">Status</label>
                  <select
                    value={update.status}
                    onChange={(e) => setUpdate({ ...update, status: e.target.value })}
                    disabled={allowedOptions.length <= 1}
                    className="input disabled:bg-slate-50"
                  >
                    {allowedOptions.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label">Payment Status</label>
                  <select
                    value={update.paymentStatus}
                    onChange={(e) => setUpdate({ ...update, paymentStatus: e.target.value })}
                    className="input"
                  >
                    {["Pending", "Paid", "Failed"].map((ps) => (
                      <option key={ps}>{ps}</option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="label">Tracking No.</label>
                  <input value={update.trackingNumber} onChange={(e) => setUpdate({ ...update, trackingNumber: e.target.value })} className="input" placeholder="Optional" />
                </div>
                <div className="sm:col-span-2">
                  <label className="label">Notes</label>
                  <textarea value={update.notes} onChange={(e) => setUpdate({ ...update, notes: e.target.value })} className="input" rows="2" />
                </div>
                <button type="submit" disabled={saving} className="sm:col-span-2 btn-primary py-3 disabled:opacity-60">
                  <FaSave className="text-xs" /> {saving ? "Saving..." : "Update Order Status"}
                </button>
              </form>
            </div>
          )}
        </div>

        <div className="space-y-5">
          <div className="card p-5">
            <h4 className="font-bold mb-3 text-xs uppercase tracking-wider text-slate-500">Buyer Account</h4>
            <p className="font-semibold text-slate-900">{order.user?.name}</p>
            <p className="text-sm text-slate-500">{order.user?.email}</p>
            {order.user?.companyName && <p className="text-xs font-medium text-primary mt-1">{order.user.companyName}</p>}
          </div>

          <div className="card p-5">
            <h4 className="font-bold mb-3 text-xs uppercase tracking-wider text-slate-500">Shipping Destination</h4>
            {order.shippingAddress && (
              <div className="text-sm text-slate-600 space-y-1">
                <p className="font-semibold text-slate-900">{order.shippingAddress.companyName}</p>
                <p>{order.shippingAddress.contactPerson} · {order.shippingAddress.phone}</p>
                <p className="text-slate-500 text-xs leading-relaxed">
                  {order.shippingAddress.street}, {order.shippingAddress.city}, {order.shippingAddress.state} - {order.shippingAddress.zipCode}
                </p>
              </div>
            )}
          </div>

          <div className="card p-5">
            <h4 className="font-bold mb-3 text-xs uppercase tracking-wider text-slate-500">Audit Timeline</h4>
            <div className="space-y-3.5">
              {[...(order.statusHistory || [])].reverse().map((h, i) => (
                <div key={i} className="flex gap-3 text-sm">
                  <div className="w-6 h-6 bg-secondary-light border border-secondary/20 rounded-full flex items-center justify-center text-secondary text-[10px] flex-shrink-0 mt-0.5">
                    <FaCheck />
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 text-xs">{h.status}</p>
                    {h.notes && <p className="text-xs text-slate-500 mt-0.5">{h.notes}</p>}
                    <p className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                      {new Date(h.timestamp).toLocaleString("en-IN")}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
