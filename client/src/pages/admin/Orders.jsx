import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import { FaBoxOpen, FaEnvelopeOpenText } from "react-icons/fa";
import api from "../../services/api";
import Spinner from "../../components/common/Spinner";
import EmptyState from "../../components/common/EmptyState";
import PageHeader from "../../components/ui/PageHeader";
import StatusBadge from "../../components/ui/StatusBadge";
import toast from "react-hot-toast";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";
import { hasStaffPermission } from "../../utils/permissions";

const STATUSES = ["", "Pending", "Confirmed", "Packed", "Shipped", "Delivered", "Cancelled"];

const ALLOWED_TRANSITIONS = {
  Pending: ["Pending", "Confirmed", "Packed", "Shipped", "Delivered", "Cancelled"],
  Confirmed: ["Confirmed", "Packed", "Shipped", "Delivered", "Cancelled"],
  Packed: ["Packed", "Shipped", "Delivered", "Cancelled"],
  Shipped: ["Shipped", "Delivered", "Cancelled"],
  Delivered: ["Delivered"],
  Cancelled: ["Cancelled"],
};

export default function AdminOrders() {
  useDocumentTitle("Orders & Inquiries", "manage");
  const navigate = useNavigate();
  const { user } = useSelector((s) => s.auth);
  const canManageOrders = hasStaffPermission(user, "orders:manage");

  const [sectionTab, setSectionTab] = useState("orders"); // orders | inquiries
  const [orders, setOrders] = useState([]);
  const [inquiries, setInquiries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [modal, setModal] = useState(null);
  const [update, setUpdate] = useState({ status: "", paymentStatus: "Pending", trackingNumber: "", notes: "" });
  const [updating, setUpdating] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    if (sectionTab === "inquiries") {
      api
        .get(`/admin/inquiries?page=${page}&limit=20`)
        .then((r) => {
          setInquiries(r.data.inquiries || []);
          setTotalPages(r.data.totalPages || 1);
        })
        .catch((err) => {
          setError(err.response?.data?.message || "Failed to load buyer inquiries.");
        })
        .finally(() => setLoading(false));
      return;
    }

    api
      .get(`/admin/orders?status=${statusFilter}&page=${page}&limit=20`)
      .then((r) => {
        setOrders(r.data.orders || []);
        setTotalPages(r.data.totalPages || 1);
      })
      .catch((err) => {
        setError(err.response?.data?.message || "Failed to load orders.");
      })
      .finally(() => setLoading(false));
  }, [sectionTab, statusFilter, page]);

  useEffect(() => { load(); }, [load]);

  const openModal = (order) => {
    setModal(order);
    setUpdate({
      status: order.status,
      paymentStatus: order.paymentStatus || "Pending",
      trackingNumber: order.trackingNumber || "",
      notes: "",
    });
  };

  const handleUpdate = async () => {
    setUpdating(true);
    try {
      await api.put(`/admin/orders/${modal._id}/status`, update);
      toast.success("Order updated!");
      setModal(null);
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to update order");
    } finally {
      setUpdating(false);
    }
  };

  const handleInquiryStatus = async (inquiryId, status) => {
    try {
      await api.put(`/admin/inquiries/${inquiryId}/status`, { status });
      toast.success(`Inquiry marked ${status}`);
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not update inquiry");
    }
  };

  const allowedOptions = modal ? ALLOWED_TRANSITIONS[modal.status] || [modal.status] : [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Fulfillment & Desk"
        title={sectionTab === "inquiries" ? "Buyer Inquiries" : "Orders"}
        subtitle={
          sectionTab === "inquiries"
            ? "Messages submitted through this pharmacy's storefront contact page"
            : "Track wholesale order progression, payment settlement, and tracking numbers"
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => { setSectionTab("orders"); setPage(1); }}
            className={`px-4 py-2 rounded-lg text-xs font-semibold min-h-0 ${
              sectionTab === "orders"
                ? "bg-primary text-white shadow-xs"
                : "bg-white border border-slate-200 text-slate-600"
            }`}
          >
            Fulfillment Orders
          </button>
          <button
            type="button"
            onClick={() => { setSectionTab("inquiries"); setPage(1); }}
            className={`px-4 py-2 rounded-lg text-xs font-semibold min-h-0 ${
              sectionTab === "inquiries"
                ? "bg-primary text-white shadow-xs"
                : "bg-white border border-slate-200 text-slate-600"
            }`}
          >
            Buyer Inquiries
          </button>
        </div>
      </div>

      {sectionTab === "orders" && (
        <div className="flex gap-2 flex-wrap">
          {STATUSES.map((s) => (
            <button
              key={s || "all"}
              onClick={() => { setStatusFilter(s); setPage(1); }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all min-h-0 ${
                statusFilter === s
                  ? "bg-primary text-white shadow-xs"
                  : "bg-white border border-slate-200 text-slate-600 hover:border-primary"
              }`}
            >
              {s || "All Orders"}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <Spinner label={sectionTab === "inquiries" ? "Loading inquiries..." : "Loading orders..."} />
      ) : error ? (
        <div className="card">
          <EmptyState
            icon={sectionTab === "inquiries" ? FaEnvelopeOpenText : FaBoxOpen}
            title="Unable to load data"
            description={error}
            action={<button onClick={load} className="btn-primary">Retry</button>}
          />
        </div>
      ) : sectionTab === "inquiries" ? (
        inquiries.length === 0 ? (
          <div className="card">
            <EmptyState
              icon={FaEnvelopeOpenText}
              title="No storefront inquiries yet"
              description="Messages submitted from your pharmacy storefront Contact page appear here."
            />
          </div>
        ) : (
          <div className="card overflow-hidden divide-y divide-slate-100">
            {inquiries.map((inq) => (
              <div key={inq._id} className="p-5 flex flex-col md:flex-row md:items-start justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-900 text-sm">{inq.subject}</span>
                    <StatusBadge status={inq.status === "resolved" ? "Delivered" : inq.status === "reviewed" ? "Confirmed" : "Pending"} />
                  </div>
                  <p className="text-xs text-slate-500">
                    From <strong>{inq.name}</strong> ({inq.email})
                    {inq.company ? ` · ${inq.company}` : ""}
                    {inq.phone ? ` · ${inq.phone}` : ""}
                  </p>
                  <p className="text-sm text-slate-700 pt-1 leading-relaxed">{inq.message}</p>
                  <p className="text-[11px] text-slate-400 tabular-nums pt-1">
                    {new Date(inq.createdAt).toLocaleString("en-IN")}
                  </p>
                </div>
                {canManageOrders && (
                  <div className="flex gap-2 flex-shrink-0">
                    {inq.status !== "reviewed" && (
                      <button
                        type="button"
                        onClick={() => handleInquiryStatus(inq._id, "reviewed")}
                        className="btn-outline px-3 py-1.5 text-xs min-h-0"
                      >
                        Mark Reviewed
                      </button>
                    )}
                    {inq.status !== "resolved" && (
                      <button
                        type="button"
                        onClick={() => handleInquiryStatus(inq._id, "resolved")}
                        className="btn-primary px-3 py-1.5 text-xs min-h-0"
                      >
                        Resolve
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )
      ) : orders.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={FaBoxOpen}
            title="No orders match this filter"
            description="Adjust the status filter above or wait for incoming pharmacy orders."
            action={statusFilter ? <button onClick={() => setStatusFilter("")} className="btn-outline">Show All Orders</button> : null}
          />
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto hidden md:block">
            <table className="w-full text-sm">
              <thead className="saas-table-head">
                <tr>
                  <th className="px-5 py-3 text-left">Order</th>
                  <th className="px-5 py-3 text-left">Customer</th>
                  <th className="px-5 py-3 text-center">Items</th>
                  <th className="px-5 py-3 text-right">Total</th>
                  <th className="px-5 py-3 text-center">Status</th>
                  <th className="px-5 py-3 text-center">Payment</th>
                  <th className="px-5 py-3 text-right">Date</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((o) => (
                  <tr key={o._id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-5 py-3.5 font-semibold text-slate-900 tabular-nums">
                      #{o.orderNumber?.split("-").pop() || o._id.toString().slice(-6).toUpperCase()}
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-slate-900">{o.user?.companyName || o.user?.name}</p>
                      <p className="text-xs text-slate-400">{o.user?.email}</p>
                    </td>
                    <td className="px-5 py-3.5 text-center text-slate-600 tabular-nums">{o.items?.length} item(s)</td>
                    <td className="px-5 py-3.5 text-right font-bold text-slate-900 tabular-nums">₹{(o.totalPrice || 0).toFixed(2)}</td>
                    <td className="px-5 py-3.5 text-center"><StatusBadge status={o.status} /></td>
                    <td className="px-5 py-3.5 text-center"><StatusBadge status={o.paymentStatus || "Pending"} /></td>
                    <td className="px-5 py-3.5 text-right text-slate-400 text-xs tabular-nums">
                      {new Date(o.createdAt).toLocaleDateString("en-IN")}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex justify-end gap-2">
                        <button onClick={() => navigate(`/admin/orders/${o._id}`)} className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-semibold hover:border-primary text-slate-700 min-h-0">
                          Inspect
                        </button>
                        {canManageOrders && (
                          <button onClick={() => openModal(o)} className="px-3 py-1.5 bg-primary text-white rounded-lg text-xs font-semibold hover:bg-primary-dark min-h-0">
                            Update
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
            {orders.map((o) => (
              <div key={o._id} className="p-4 flex flex-col gap-3">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-slate-900 text-sm tabular-nums">
                    #{o.orderNumber?.split("-").pop() || o._id.toString().slice(-6).toUpperCase()}
                  </span>
                  <span className="text-xs text-slate-400 tabular-nums">{new Date(o.createdAt).toLocaleDateString("en-IN")}</span>
                </div>
                <div>
                  <p className="font-semibold text-sm text-slate-900">{o.user?.companyName || o.user?.name}</p>
                  <p className="text-xs text-slate-400">{o.user?.email}</p>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500">{o.items?.length} item(s)</span>
                  <span className="font-bold text-primary tabular-nums text-sm">₹{(o.totalPrice || 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between items-center gap-3 pt-1">
                  <StatusBadge status={o.status} />
                  <div className="flex gap-2">
                    <button onClick={() => navigate(`/admin/orders/${o._id}`)} className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 bg-white min-h-0">Inspect</button>
                    {canManageOrders && (
                      <button onClick={() => openModal(o)} className="px-3 py-1.5 bg-primary text-white rounded-lg text-xs font-semibold min-h-0">Update</button>
                    )}
                  </div>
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

      {modal && (
        <div className="fixed inset-0 bg-primary/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 w-full max-w-md shadow-2xl">
            <h3 className="font-bold text-lg text-slate-900 mb-5">Update Order Status</h3>
            <div className="space-y-4">
              <div>
                <label className="label">Order Status</label>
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
              <div>
                <label className="label">Tracking Number (optional)</label>
                <input value={update.trackingNumber} onChange={(e) => setUpdate({ ...update, trackingNumber: e.target.value })} className="input" placeholder="Enter dispatch tracking code" />
              </div>
              <div>
                <label className="label">Internal / Buyer Note (optional)</label>
                <textarea value={update.notes} onChange={(e) => setUpdate({ ...update, notes: e.target.value })} className="input" rows="2" />
              </div>
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={handleUpdate} disabled={updating} className="btn-primary flex-1 disabled:opacity-60">
                {updating ? "Updating..." : "Save Status"}
              </button>
              <button onClick={() => setModal(null)} className="btn-outline flex-1">Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
