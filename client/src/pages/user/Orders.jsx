import { imgUrl } from "../../services/imageHelper";
import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import { FaChevronRight, FaBoxOpen, FaPills, FaPlus } from "react-icons/fa";
import api from "../../services/api";
import Spinner from "../../components/common/Spinner";
import EmptyState from "../../components/common/EmptyState";
import PageHeader from "../../components/ui/PageHeader";
import StatusBadge from "../../components/ui/StatusBadge";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";
import { useTenantBrand } from "../../context/TenantBrandContext";

export default function Orders() {
  useDocumentTitle("My Orders", "store");
  const { platform, tenant } = useTenantBrand();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const loadOrders = useCallback(() => {
    setLoading(true);
    setError("");
    api
      .get(`/orders?page=${page}`)
      .then((r) => {
        setOrders(r.data.orders || []);
        setTotalPages(r.data.totalPages || 1);
      })
      .catch((err) => {
        setError(err.response?.data?.message || "Failed to load your orders.");
      })
      .finally(() => setLoading(false));
  }, [page]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  if (loading) return <Spinner />;

  const storeEyebrow = tenant.isConfigured ? tenant.name : platform.suite.store.name;

  if (error) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <EmptyState
          icon={FaBoxOpen}
          suiteTag={storeEyebrow}
          title="Unable to load orders"
          description={error}
          action={<button type="button" onClick={loadOrders} className="btn-primary">Retry</button>}
        />
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10">
      <PageHeader
        eyebrow={storeEyebrow}
        title="My Orders"
        subtitle="Track submitted wholesale orders and fulfillment progress"
        backTo="/products"
        backLabel="Catalog"
        actions={
          <Link to="/products" className="btn-storefront py-2 px-4 text-xs sm:text-sm">
            <FaPlus className="text-[11px]" /> New Order
          </Link>
        }
      />

      {orders.length === 0 ? (
        <EmptyState
          icon={FaBoxOpen}
          suiteTag={storeEyebrow}
          title="No orders yet"
          description="Submitted pharmacy orders and fulfillment statuses will appear here."
          action={
            <Link to="/products" className="btn-storefront inline-flex">
              Browse Catalog
            </Link>
          }
        />
      ) : (
        <div className="space-y-3.5">
          {orders.map((order) => (
            <Link
              key={order._id}
              to={`/orders/${order._id}`}
              className="block card p-4 sm:p-5 hover:border-slate-300 hover:shadow-saas-md transition-all"
            >
              {/* Top row */}
              <div className="flex items-start justify-between gap-3 mb-3.5">
                <div>
                  <p className="font-bold text-sm sm:text-base text-slate-900 tabular-nums">
                    {order.orderNumber || `#${order._id.toString().slice(-8).toUpperCase()}`}
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                    {new Date(order.createdAt).toLocaleDateString("en-IN", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </p>
                </div>
                <div className="flex items-center gap-2.5">
                  <StatusBadge status={order.status} />
                  <FaChevronRight className="text-slate-300 text-xs" />
                </div>
              </div>

              {/* Product thumbnails & Total */}
              <div className="flex items-center gap-2.5 mb-3.5">
                {order.items?.slice(0, 4).map(
                  (item, i) =>
                    item.product && (
                      <div
                        key={i}
                        className="w-12 h-12 rounded-lg overflow-hidden bg-slate-50 border border-slate-200/80 flex items-center justify-center flex-shrink-0"
                      >
                        {item.product.image ? (
                          <img src={imgUrl(item.product.image)} alt="" className="w-full h-full object-contain p-1" />
                        ) : (
                          <FaPills className="text-slate-300 text-sm" />
                        )}
                      </div>
                    )
                )}
                {(order.items?.length || 0) > 4 && (
                  <div className="w-12 h-12 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-xs text-slate-600 font-bold tabular-nums">
                    +{order.items.length - 4}
                  </div>
                )}
                <div className="ml-auto text-right tabular-nums">
                  <p className="font-bold text-primary text-base sm:text-lg">
                    ₹{(order.totalPrice || 0).toFixed(2)}
                  </p>
                  <p className="text-xs text-slate-500">{order.paymentMethod}</p>
                </div>
              </div>

              {/* Footer */}
              <div className="border-t border-slate-100 pt-3 flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500 tabular-nums">
                  {order.items?.length || 0} line item{order.items?.length > 1 ? "s" : ""}
                </span>
                <span className="text-xs font-semibold text-primary inline-flex items-center gap-1">
                  View &amp; Track <FaChevronRight className="text-[10px]" />
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex justify-center gap-1.5 mt-8 tabular-nums">
          {[...Array(totalPages)].map((_, i) => (
            <button
              key={i}
              onClick={() => setPage(i + 1)}
              className={`w-9 h-9 min-h-0 rounded-lg text-sm font-semibold transition-all ${page === i + 1
                  ? "bg-primary text-white shadow-saas-sm"
                  : "border border-slate-200 bg-white text-slate-700 hover:border-primary"
                }`}
            >
              {i + 1}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
