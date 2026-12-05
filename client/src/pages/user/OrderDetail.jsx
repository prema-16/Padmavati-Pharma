import { imgUrl } from "../../services/imageHelper";
import { useState, useEffect, useCallback } from "react";
import { useParams, Link } from "react-router-dom";
import { FaCheck, FaPills, FaBoxOpen, FaPauseCircle } from "react-icons/fa";
import api from "../../services/api";
import Spinner from "../../components/common/Spinner";
import EmptyState from "../../components/common/EmptyState";
import PageHeader from "../../components/ui/PageHeader";
import StatusBadge from "../../components/ui/StatusBadge";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";
import { useTenantBrand } from "../../context/TenantBrandContext";
import toast from "react-hot-toast";

const STEPS = ["Pending", "Confirmed", "Packed", "Shipped", "Delivered"];

export default function OrderDetail() {
  const { id } = useParams();
  const { platform, tenant } = useTenantBrand();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  const [showCancel, setShowCancel] = useState(false);

  useDocumentTitle(order?.orderNumber ? `Order ${order.orderNumber}` : "Order Details", "store");

  const loadOrder = useCallback(() => {
    setLoading(true);
    setError("");
    api
      .get(`/orders/${id}`)
      .then((r) => setOrder(r.data.order))
      .catch((err) => {
        if (err.response?.status !== 404) {
          setError(err.response?.data?.message || "Failed to load order details.");
        }
        setOrder(null);
      })
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    loadOrder();
  }, [loadOrder]);

  const handleCancel = async () => {
    setCancelling(true);
    try {
      const r = await api.put(`/orders/${id}/cancel`, { reason });
      setOrder(r.data.order);
      setShowCancel(false);
      toast.success("Order cancelled");
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed");
    } finally {
      setCancelling(false);
    }
  };

  if (loading) return <Spinner />;

  const storeEyebrow = tenant.isConfigured ? tenant.name : platform.suite.store.name;

  if (error || !order) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12">
        <EmptyState
          icon={FaBoxOpen}
          suiteTag={storeEyebrow}
          title={error ? "Unable to load order" : "Order not found"}
          description={error || "We could not locate this order under your account."}
          action={
            error ? (
              <button type="button" onClick={loadOrder} className="btn-primary">Retry</button>
            ) : (
              <Link to="/my-orders" className="btn-outline">
                Back to My Orders
              </Link>
            )
          }
        />
      </div>
    );
  }

  const currentIdx = STEPS.indexOf(order.status);
  const cancelled = order.status === "Cancelled";

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10">
      <PageHeader
        eyebrow={storeEyebrow}
        title="Order Details"
        subtitle={`${order.orderNumber || order._id} · Placed ${new Date(order.createdAt).toLocaleDateString("en-IN")}`}
        backTo="/my-orders"
        backLabel="My Orders"
        actions={<StatusBadge status={order.status} />}
      />

      <div className="space-y-4">
        {/* Status Stepper or Cancelled Notice */}
        {!cancelled ? (
          <div className="card p-5">
            <div className="flex items-center justify-between">
              {STEPS.map((step, idx) => {
                const done = idx < currentIdx;
                const active = idx === currentIdx;
                return (
                  <div
                    key={step}
                    className={`flex-1 flex flex-col items-center relative ${idx < STEPS.length - 1
                        ? "after:content-[''] after:absolute after:top-3.5 after:left-[55%] after:w-[calc(100%-10px)] after:h-0.5 " +
                        (done ? "after:bg-secondary" : "after:bg-slate-200")
                        : ""
                      }`}
                  >
                    <div
                      className={`relative z-10 w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold border-2 transition-all mb-1.5 tabular-nums ${done
                          ? "bg-secondary border-secondary text-white"
                          : active
                            ? "border-primary text-primary bg-white shadow-saas-sm"
                            : "border-slate-200 text-slate-400 bg-white"
                        }`}
                    >
                      {done ? <FaCheck className="text-[10px]" /> : idx + 1}
                    </div>
                    <p
                      className={`text-[10px] sm:text-xs font-semibold text-center ${done || active ? "text-slate-900" : "text-slate-400"
                        }`}
                    >
                      {step}
                    </p>
                  </div>
                );
              })}
            </div>
            {order.trackingNumber && (
              <div className="mt-4 bg-primary-light/70 border border-primary/15 rounded-lg px-3.5 py-2.5 text-xs text-primary flex items-center gap-2">
                <FaBoxOpen className="text-secondary flex-shrink-0" />
                <span>
                  Tracking Reference: <strong className="font-mono">{order.trackingNumber}</strong>
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="card bg-red-50/70 border-red-200 p-4 text-sm text-red-700 flex items-center gap-2.5">
            <FaPauseCircle className="flex-shrink-0 text-red-600" />
            <span>
              Order Cancelled{order.cancelReason ? ` — ${order.cancelReason}` : ""}
            </span>
          </div>
        )}

        {/* Order Items */}
        <div className="card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
            <p className="font-bold text-sm text-slate-900">Line Items</p>
            <span className="text-xs text-slate-500 tabular-nums">
              {order.items?.length || 0} item(s)
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {order.items.map((item) => (
              <div key={item._id} className="flex items-center gap-3.5 px-5 py-3.5">
                <div className="w-12 h-12 rounded-lg bg-slate-50 border border-slate-200/80 flex-shrink-0 flex items-center justify-center overflow-hidden">
                  {item.product?.image ? (
                    <img src={imgUrl(item.product.image)} className="w-full h-full object-contain p-1" alt="" />
                  ) : (
                    <FaPills className="text-slate-300 text-sm" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-sm text-slate-900 truncate">
                    {item.product?.name || "Catalog Item"}
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums">
                    Qty {item.quantity} × ₹{item.price?.toFixed(2)}
                  </p>
                </div>
                <p className="font-bold text-primary text-sm tabular-nums">
                  ₹{item.total?.toFixed(2)}
                </p>
              </div>
            ))}
          </div>
          <div className="bg-slate-50 border-t border-slate-100 px-5 py-3.5 text-right space-y-1 tabular-nums">
            <p className="text-xs text-slate-500">
              Subtotal ₹{order.subtotal?.toFixed(2)} + GST ₹{order.gstAmount?.toFixed(2)}
            </p>
            <p className="font-bold text-base text-primary">Total: ₹{order.totalPrice?.toFixed(2)}</p>
          </div>
        </div>

        {/* Shipping + Payment */}
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="card p-5">
            <p className="font-bold text-xs text-slate-500 uppercase tracking-wider mb-2.5">
              Ship To
            </p>
            {order.shippingAddress && (
              <div className="text-xs text-slate-600 leading-5 space-y-1">
                <p className="font-bold text-sm text-slate-900">
                  {order.shippingAddress.companyName}
                </p>
                <p>{order.shippingAddress.contactPerson}</p>
                <p className="tabular-nums">Phone: {order.shippingAddress.phone}</p>
                {order.shippingAddress.street && <p>{order.shippingAddress.street}</p>}
                <p className="text-slate-500">
                  {order.shippingAddress.city}, {order.shippingAddress.state}{" "}
                  {order.shippingAddress.zipCode}
                </p>
              </div>
            )}
          </div>

          <div className="card p-5">
            <p className="font-bold text-xs text-slate-500 uppercase tracking-wider mb-2.5">
              Payment
            </p>
            <p className="font-bold text-sm text-slate-900 mb-2">{order.paymentMethod}</p>
            <StatusBadge status={order.paymentStatus || "Pending"} />
            <p className="text-xs text-slate-400 mt-3 tabular-nums">
              Recorded {new Date(order.createdAt).toLocaleDateString("en-IN")}
            </p>
          </div>
        </div>

        {/* Activity Timeline */}
        {order.statusHistory?.length > 0 && (
          <div className="card p-5">
            <p className="font-bold text-sm text-slate-900 mb-4">Fulfillment Activity</p>
            <div className="space-y-3">
              {[...order.statusHistory].reverse().map((h, i) => (
                <div key={i} className="flex items-start gap-3">
                  <div className="w-6 h-6 bg-secondary-light border border-secondary/20 rounded-full flex items-center justify-center flex-shrink-0 text-secondary-dark mt-0.5">
                    <FaCheck className="text-[10px]" />
                  </div>
                  <div>
                    <p className="font-semibold text-sm text-slate-900">{h.status}</p>
                    {h.notes && <p className="text-xs text-slate-500">{h.notes}</p>}
                    <p className="text-xs text-slate-400 tabular-nums mt-0.5">
                      {new Date(h.timestamp).toLocaleString("en-IN")}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Cancel Option */}
        {["Pending", "Confirmed"].includes(order.status) && (
          <div className="card p-5">
            {!showCancel ? (
              <button
                type="button"
                onClick={() => setShowCancel(true)}
                className="w-full py-2.5 border border-red-200 text-red-600 rounded-lg font-semibold text-sm hover:bg-red-50 transition-colors"
              >
                Cancel Order
              </button>
            ) : (
              <div className="space-y-3">
                <label className="label text-xs">Cancellation Reason (optional)</label>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="input text-sm"
                  rows="2"
                  placeholder="Optional explanation for cancellation..."
                />
                <div className="flex gap-2.5">
                  <button
                    type="button"
                    onClick={handleCancel}
                    disabled={cancelling}
                    className="btn-danger flex-1 justify-center disabled:opacity-60"
                  >
                    {cancelling ? "Cancelling..." : "Confirm Cancel"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCancel(false)}
                    className="btn-outline flex-1 justify-center"
                  >
                    Keep Order
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
