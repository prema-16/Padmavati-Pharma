import { imgUrl } from "../../services/imageHelper";
import { useState, useEffect, useCallback } from "react";
import { useSelector } from "react-redux";
import { FaCheck, FaTrash, FaStar, FaPills } from "react-icons/fa";
import api from "../../services/api";
import Spinner from "../../components/common/Spinner";
import EmptyState from "../../components/common/EmptyState";
import PageHeader from "../../components/ui/PageHeader";
import StatusBadge from "../../components/ui/StatusBadge";
import toast from "react-hot-toast";
import ConfirmDialog from "../../components/common/ConfirmDialog";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";
import { hasStaffPermission } from "../../utils/permissions";

export default function AdminReviews() {
  useDocumentTitle("Reviews", "manage");
  const { user } = useSelector((s) => s.auth);
  const canWrite = hasStaffPermission(user, "catalog:write");

  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("pending");
  const [confirm, setConfirm] = useState(null);

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    api
      .get(`/admin/reviews?status=${filter}`)
      .then((r) => setReviews(r.data.reviews || []))
      .catch((err) => setError(err.response?.data?.message || "Failed to load reviews."))
      .finally(() => setLoading(false));
  }, [filter]);
  useEffect(() => { load(); }, [load]);

  const approve = async (id) => {
    try {
      await api.put(`/admin/reviews/${id}/approve`);
      toast.success("Approved!");
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to approve review");
    }
  };

  const del = async () => {
    try {
      await api.delete(`/admin/reviews/${confirm}`);
      toast.success("Deleted!");
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to delete review");
    } finally {
      setConfirm(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Catalog Moderation"
        title="Reviews"
        subtitle="Approve verified buyer product feedback prior to public storefront display"
      />

      <div className="flex gap-2">
        {["pending", "approved", "all"].map((s) => (
          <button
            key={s}
            onClick={() => setFilter(s)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all capitalize min-h-0 ${filter === s
                ? "bg-primary text-white shadow-xs"
                : "bg-white border border-slate-200 text-slate-600 hover:border-primary"
              }`}
          >
            {s}
          </button>
        ))}
      </div>

      {loading ? (
        <Spinner label="Loading reviews..." />
      ) : error ? (
        <div className="card">
          <EmptyState
            icon={FaStar}
            title="Unable to load reviews"
            description={error}
            action={<button onClick={load} className="btn-primary">Retry</button>}
          />
        </div>
      ) : reviews.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={FaStar}
            title="No reviews found"
            description="Reviews matching the selected moderation queue will appear here."
          />
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="saas-table-head">
                <tr>
                  <th className="px-5 py-3 text-left">Product</th>
                  <th className="px-5 py-3 text-left">Buyer</th>
                  <th className="px-5 py-3 text-center">Rating</th>
                  <th className="px-5 py-3 text-left">Feedback</th>
                  <th className="px-5 py-3 text-right">Date</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reviews.map((r) => (
                  <tr key={r._id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2.5">
                        {r.product?.image ? (
                          <img src={imgUrl(r.product.image)} className="w-9 h-9 object-cover rounded-lg border border-slate-200" alt="" />
                        ) : (
                          <div className="w-9 h-9 bg-slate-100 rounded-lg flex items-center justify-center text-slate-400">
                            <FaPills className="text-xs" />
                          </div>
                        )}
                        <span className="font-medium text-slate-900">{r.product?.name || "N/A"}</span>
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-slate-900">{r.user?.name}</p>
                      <p className="text-xs text-slate-400">{r.user?.email}</p>
                    </td>
                    <td className="px-5 py-3.5 text-center">
                      <div className="flex gap-0.5 justify-center">
                        {[...Array(5)].map((_, i) => (
                          <FaStar key={i} className={`text-xs ${i < r.rating ? "text-amber-400" : "text-slate-200"}`} />
                        ))}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 max-w-xs text-slate-600 text-xs leading-relaxed">
                      {r.comment.substring(0, 100)}{r.comment.length > 100 ? "..." : ""}
                    </td>
                    <td className="px-5 py-3.5 text-right text-slate-400 text-xs tabular-nums">
                      {new Date(r.createdAt).toLocaleDateString("en-IN")}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex gap-1.5 justify-end items-center">
                        {!r.isApproved ? (
                          canWrite && (
                            <button onClick={() => approve(r._id)} className="w-8 h-8 bg-secondary-light text-secondary-dark rounded-lg flex items-center justify-center hover:bg-secondary hover:text-white min-h-0" aria-label="Approve review">
                              <FaCheck className="text-xs" />
                            </button>
                          )
                        ) : (
                          <StatusBadge status="Approved" />
                        )}
                        {canWrite && (
                          <button onClick={() => setConfirm(r._id)} className="w-8 h-8 bg-red-50 text-red-600 rounded-lg flex items-center justify-center hover:bg-red-600 hover:text-white min-h-0" aria-label="Delete review">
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
            {reviews.map((r) => (
              <div key={r._id} className="p-4 flex flex-col gap-2.5">
                <div className="flex justify-between items-start gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {r.product?.image && <img src={imgUrl(r.product.image)} className="w-8 h-8 object-cover rounded-lg flex-shrink-0" alt="" />}
                    <span className="font-semibold text-sm text-slate-900 truncate">{r.product?.name || "N/A"}</span>
                  </div>
                  <div className="flex gap-1.5 flex-shrink-0">
                    {!r.isApproved && canWrite && (
                      <button onClick={() => approve(r._id)} className="w-8 h-8 bg-secondary-light text-secondary-dark rounded-lg flex items-center justify-center min-h-0"><FaCheck className="text-xs" /></button>
                    )}
                    {canWrite && (
                      <button onClick={() => setConfirm(r._id)} className="w-8 h-8 bg-red-50 text-red-600 rounded-lg flex items-center justify-center min-h-0"><FaTrash className="text-xs" /></button>
                    )}
                  </div>
                </div>
                <div className="text-xs">
                  <p className="font-medium text-slate-800">{r.user?.name}</p>
                  <p className="text-slate-400">{r.user?.email}</p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex gap-0.5">{[...Array(5)].map((_, i) => <FaStar key={i} className={`text-[10px] ${i < r.rating ? "text-amber-400" : "text-slate-200"}`} />)}</div>
                  <span className="text-[10px] text-slate-400 tabular-nums">{new Date(r.createdAt).toLocaleDateString("en-IN")}</span>
                  {r.isApproved && <StatusBadge status="Approved" className="ml-auto" />}
                </div>
                <p className="text-xs text-slate-600 bg-slate-50 p-3 rounded-lg border border-slate-100">{r.comment}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!confirm}
        title="Delete Review?"
        message="This will permanently remove the buyer review and cannot be undone."
        confirmText="Delete Review"
        onConfirm={del}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
