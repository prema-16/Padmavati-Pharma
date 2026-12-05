import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import { useSelector } from "react-redux";
import {
  FaBoxOpen, FaRupeeSign, FaUsers, FaPills,
  FaExclamationTriangle, FaClock, FaPlus, FaArrowRight, FaChartLine,
} from "react-icons/fa";
import { Bar, Doughnut } from "react-chartjs-2";
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend, ArcElement } from "chart.js";
import api from "../../services/api";
import Spinner from "../../components/common/Spinner";
import EmptyState from "../../components/common/EmptyState";
import PageHeader from "../../components/ui/PageHeader";
import StatCard from "../../components/ui/StatCard";
import StatusBadge from "../../components/ui/StatusBadge";
import toast from "react-hot-toast";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";
import { useTenantBrand } from "../../context/TenantBrandContext";
import { hasStaffPermission } from "../../utils/permissions";

ChartJS.register(CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend, ArcElement);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default function Dashboard() {
  useDocumentTitle("Dashboard", "manage");
  const { platform } = useTenantBrand();
  const { user } = useSelector((s) => s.auth);
  const canViewReports = hasStaffPermission(user, "reports:view");
  const canWriteCatalog = hasStaffPermission(user, "catalog:write");

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(canViewReports);
  const [error, setError] = useState("");
  const [statusCode, setStatusCode] = useState(null);

  const [dateRange, setDateRange] = useState({ startDate: "", endDate: "" });
  const [salesReport, setSalesReport] = useState(null);
  const [reportLoading, setReportLoading] = useState(false);

  const loadDashboard = useCallback(async () => {
    if (!canViewReports) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    setStatusCode(null);
    try {
      const r = await api.get("/admin/dashboard");
      setData(r.data);
    } catch (err) {
      setStatusCode(err.response?.status || null);
      setError(err.response?.data?.message || "Failed to load dashboard metrics.");
    } finally {
      setLoading(false);
    }
  }, [canViewReports]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleSalesReport = async (e) => {
    e.preventDefault();
    if (!dateRange.startDate || !dateRange.endDate) {
      toast.error("Select both start and end dates");
      return;
    }
    setReportLoading(true);
    try {
      const res = await api.get(
        `/admin/reports/sales?startDate=${encodeURIComponent(dateRange.startDate)}&endDate=${encodeURIComponent(dateRange.endDate)}`
      );
      setSalesReport(res.data);
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not load sales report");
    } finally {
      setReportLoading(false);
    }
  };

  if (loading) return <Spinner label="Loading workspace metrics..." />;

  if (!canViewReports || statusCode === 403) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow={platform.suite.manage.name}
          title="Pharmacy Workspace"
          subtitle={`Signed in as ${user?.name || "Staff"} (${user?.role || "staff"})`}
        />
        <div className="card p-6 sm:p-8 space-y-4">
          <p className="text-sm text-slate-600">
            Analytics metrics require <strong>reports:view</strong> access. Use your permitted modules in the left menu:
          </p>
          <div className="flex flex-wrap gap-3">
            {hasStaffPermission(user, "orders:read") && (
              <Link to="/admin/orders" className="btn-primary text-xs">Open Orders</Link>
            )}
            {hasStaffPermission(user, "catalog:read") && (
              <Link to="/admin/products" className="btn-outline text-xs">Browse Products</Link>
            )}
            {hasStaffPermission(user, "inventory:read") && (
              <Link to="/admin/inventory" className="btn-outline text-xs">Inventory Logs</Link>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="card">
        <EmptyState
          icon={FaChartLine}
          title="Dashboard Unavailable"
          description={error || "Could not load pharmacy analytics."}
          action={<button type="button" onClick={loadDashboard} className="btn-primary">Retry</button>}
        />
      </div>
    );
  }

  const { stats, recentOrders, lowStock, expiringProducts, monthlySales, topProducts } = data;
  const salesByMonth = Array(12).fill(0);
  monthlySales?.forEach((m) => { salesByMonth[m._id - 1] = m.total || 0; });

  const pendingCount = stats.pendingOrders || 0;
  const deliveredCount = stats.deliveredOrders || 0;
  const cancelledCount = stats.cancelledOrders || 0;
  const inProgressCount = Math.max(
    0,
    (stats.totalOrders || 0) - pendingCount - deliveredCount - cancelledCount
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={platform.suite.manage.name}
        title="Operations Dashboard"
        subtitle={new Date().toLocaleDateString("en-IN", {
          weekday: "long", day: "numeric", month: "long", year: "numeric",
        })}
        actions={
          canWriteCatalog && (
            <Link to="/admin/products/add" className="btn-primary">
              <FaPlus className="text-xs" /> Add Product
            </Link>
          )
        }
      />

      {/* Executive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
        <StatCard
          icon={FaBoxOpen}
          label="Total Orders"
          value={stats.totalOrders ?? 0}
          meta={`${pendingCount} awaiting processing`}
          tone="navy"
        />
        <StatCard
          icon={FaRupeeSign}
          label="Gross Revenue"
          value={`₹${(stats.revenue || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`}
          meta="Cumulative billed total"
          tone="teal"
        />
        <StatCard
          icon={FaUsers}
          label="Buyers & Accounts"
          value={stats.totalUsers ?? 0}
          meta="Registered pharmacy accounts"
          tone="navy"
        />
        <StatCard
          icon={FaPills}
          label="Catalog Items"
          value={stats.totalProducts ?? 0}
          meta={`${lowStock?.length || 0} low stock alert(s)`}
          tone="amber"
        />
      </div>

      {/* Charts */}
      <div className="grid lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 card p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="font-bold text-slate-900">Monthly Sales Trajectory</h2>
              <p className="text-xs text-slate-500 mt-0.5">Recorded invoice volume across calendar months</p>
            </div>
            <span className="badge-primary">INR (₹)</span>
          </div>
          <Bar
            data={{
              labels: MONTHS,
              datasets: [
                {
                  label: "Revenue (₹)",
                  data: salesByMonth,
                  backgroundColor: "rgba(16,40,63,0.92)",
                  hoverBackgroundColor: "#0D9488",
                  borderRadius: 6,
                  borderSkipped: false,
                },
              ],
            }}
            options={{
              responsive: true,
              plugins: { legend: { display: false } },
              scales: {
                y: {
                  ticks: { callback: (v) => `₹${(v / 1000).toFixed(0)}k`, color: "#64748b" },
                  grid: { color: "#f1f5f9" },
                },
                x: { ticks: { color: "#64748b" }, grid: { display: false } },
              },
            }}
          />
        </div>

        <div className="card p-6 flex flex-col justify-between">
          <div>
            <h2 className="font-bold text-slate-900">Fulfillment Breakdown</h2>
            <p className="text-xs text-slate-500 mt-0.5 mb-4">Order status distribution</p>
          </div>
          <Doughnut
            data={{
              labels: ["Pending", "In Progress", "Delivered", "Cancelled"],
              datasets: [
                {
                  data: [pendingCount, inProgressCount, deliveredCount, cancelledCount],
                  backgroundColor: ["#F59E0B", "#10283F", "#0D9488", "#EF4444"],
                  borderWidth: 0,
                },
              ],
            }}
            options={{
              cutout: "68%",
              plugins: {
                legend: { position: "bottom", labels: { padding: 14, font: { size: 11 }, color: "#334155" } },
              },
            }}
          />
        </div>
      </div>

      {/* Inventory, Expiry & Top Products */}
      <div className="grid md:grid-cols-3 gap-5">
        <div className="card overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
              <FaExclamationTriangle className="text-amber-500" /> Low Stock Watchlist
            </h3>
            <Link to="/admin/inventory" className="text-xs font-semibold text-secondary hover:underline min-h-0">
              Adjust
            </Link>
          </div>
          {lowStock?.length ? (
            <div className="divide-y divide-slate-100">
              {lowStock.map((p) => (
                <div key={p._id} className="flex justify-between items-center px-5 py-3 text-sm hover:bg-slate-50/70">
                  <span className="font-medium text-slate-800 truncate pr-3">{p.name}</span>
                  <span className="badge-warning tabular-nums flex-shrink-0">{p.stock} left</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="px-5 py-8 text-center text-slate-400 text-sm">All catalog products maintain healthy stock.</p>
          )}
        </div>

        <div className="card overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
              <FaClock className="text-red-500" /> Near-Expiry Watchlist
            </h3>
            <Link to="/admin/products" className="text-xs font-semibold text-secondary hover:underline min-h-0">
              Batches
            </Link>
          </div>
          {expiringProducts?.length ? (
            <div className="divide-y divide-slate-100">
              {expiringProducts.map((p) => (
                <div key={p._id} className="flex justify-between items-center px-5 py-3 text-sm hover:bg-slate-50/70">
                  <span className="font-medium text-slate-800 truncate pr-3">{p.name}</span>
                  <span className="badge-danger tabular-nums flex-shrink-0">
                    {new Date(p.expiryDate).toLocaleDateString("en-IN", { month: "short", year: "numeric" })}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="px-5 py-8 text-center text-slate-400 text-sm">No products approaching near-term expiration.</p>
          )}
        </div>

        <div className="card overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
              <FaChartLine className="text-secondary" /> Top Selling SKUs
            </h3>
            <span className="text-[11px] font-semibold text-slate-400">By units</span>
          </div>
          {topProducts?.length ? (
            <div className="divide-y divide-slate-100">
              {topProducts.map((tp) => (
                <div key={tp._id} className="flex justify-between items-center px-5 py-3 text-sm hover:bg-slate-50/70">
                  <div className="min-w-0 pr-3">
                    <p className="font-medium text-slate-800 truncate">{tp.product?.name || "SKU"}</p>
                    <p className="text-[11px] text-slate-400 tabular-nums">
                      ₹{(tp.totalRevenue || 0).toFixed(0)} revenue
                    </p>
                  </div>
                  <span className="badge-primary tabular-nums flex-shrink-0">{tp.totalQuantity} sold</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="px-5 py-8 text-center text-slate-400 text-sm">Top products appear after orders are placed.</p>
          )}
        </div>
      </div>

      {/* Custom Date Sales Report */}
      <div className="card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h3 className="font-bold text-slate-900">Date-Range Sales Report</h3>
            <p className="text-xs text-slate-500 mt-0.5">Filter order revenue across a custom reporting period</p>
          </div>
          <form onSubmit={handleSalesReport} className="flex flex-wrap items-center gap-2.5">
            <input
              type="date"
              value={dateRange.startDate}
              onChange={(e) => setDateRange((p) => ({ ...p, startDate: e.target.value }))}
              className="input h-9 text-xs w-auto"
              aria-label="Report start date"
            />
            <span className="text-xs text-slate-400">to</span>
            <input
              type="date"
              value={dateRange.endDate}
              onChange={(e) => setDateRange((p) => ({ ...p, endDate: e.target.value }))}
              className="input h-9 text-xs w-auto"
              aria-label="Report end date"
            />
            <button type="submit" disabled={reportLoading} className="btn-outline h-9 px-3.5 text-xs min-h-0">
              {reportLoading ? "Running..." : "Generate"}
            </button>
          </form>
        </div>

        {salesReport && (
          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 text-sm tabular-nums">
            <div>
              <span className="text-slate-500">Orders in range: </span>
              <strong className="text-slate-900">{salesReport.totalOrders ?? 0}</strong>
            </div>
            <div>
              <span className="text-slate-500">Period Revenue: </span>
              <strong className="text-primary">₹{(salesReport.totalRevenue || 0).toFixed(2)}</strong>
            </div>
          </div>
        )}
      </div>

      {/* Recent Orders */}
      <div className="card overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="font-bold text-slate-900">Recent Orders</h3>
            <p className="text-xs text-slate-500">Latest pharmacy partner purchase orders</p>
          </div>
          <Link to="/admin/orders" className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:text-secondary min-h-0">
            View all <FaArrowRight className="text-[10px]" />
          </Link>
        </div>

        {!recentOrders || recentOrders.length === 0 ? (
          <EmptyState
            icon={FaBoxOpen}
            title="No recent orders"
            description="Incoming pharmacy orders will appear here once buyers check out."
          />
        ) : (
          <>
            <div className="overflow-x-auto hidden md:block">
              <table className="w-full text-sm">
                <thead className="saas-table-head">
                  <tr>
                    <th className="px-5 py-3 text-left">Order</th>
                    <th className="px-5 py-3 text-left">Buyer / Organization</th>
                    <th className="px-5 py-3 text-right">Amount</th>
                    <th className="px-5 py-3 text-center">Status</th>
                    <th className="px-5 py-3 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentOrders.map((o) => (
                    <tr key={o._id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-5 py-3.5 font-semibold text-slate-900 tabular-nums">
                        <Link to={`/admin/orders/${o._id}`} className="hover:text-primary hover:underline min-h-0">
                          #{o.orderNumber?.split("-").pop() || o._id.toString().slice(-6).toUpperCase()}
                        </Link>
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-slate-900">{o.user?.companyName || o.user?.name}</p>
                        <p className="text-xs text-slate-400">{o.user?.email}</p>
                      </td>
                      <td className="px-5 py-3.5 text-right font-bold text-slate-900 tabular-nums">
                        ₹{(o.totalPrice || 0).toFixed(2)}
                      </td>
                      <td className="px-5 py-3.5 text-center">
                        <StatusBadge status={o.status} />
                      </td>
                      <td className="px-5 py-3.5 text-right text-slate-400 text-xs tabular-nums">
                        {new Date(o.createdAt).toLocaleDateString("en-IN")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-slate-100">
              {recentOrders.map((o) => (
                <Link
                  key={o._id}
                  to={`/admin/orders/${o._id}`}
                  className="p-4 flex justify-between items-center gap-3 hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-slate-900 truncate">{o.user?.companyName || o.user?.name}</p>
                    <p className="text-xs text-slate-400 tabular-nums">
                      #{o.orderNumber?.split("-").pop()} · {new Date(o.createdAt).toLocaleDateString("en-IN")}
                    </p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="font-bold text-primary tabular-nums text-sm mb-1">₹{(o.totalPrice || 0).toFixed(0)}</p>
                    <StatusBadge status={o.status} />
                  </div>
                </Link>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
