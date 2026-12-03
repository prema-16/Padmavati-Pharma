import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import {
  FaBoxOpen, FaRupeeSign, FaUsers, FaPills,
  FaExclamationTriangle, FaClock, FaPlus, FaArrowRight,
} from "react-icons/fa";
import { Bar, Doughnut } from "react-chartjs-2";
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend, ArcElement } from "chart.js";
import api from "../../services/api";
import Spinner from "../../components/common/Spinner";
import EmptyState from "../../components/common/EmptyState";
import PageHeader from "../../components/ui/PageHeader";
import StatCard from "../../components/ui/StatCard";
import StatusBadge from "../../components/ui/StatusBadge";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";
import { useTenantBrand } from "../../context/TenantBrandContext";

ChartJS.register(CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend, ArcElement);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default function Dashboard() {
  useDocumentTitle("Dashboard", "manage");
  const { platform } = useTenantBrand();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get("/admin/dashboard").then((r) => setData(r.data)).finally(() => setLoading(false));
  }, []);

  if (loading) return <Spinner label="Loading workspace metrics..." />;
  if (!data) return null;

  const { stats, recentOrders, lowStock, expiringProducts, monthlySales } = data;
  const salesByMonth = Array(12).fill(0);
  monthlySales?.forEach((m) => { salesByMonth[m._id - 1] = m.total || 0; });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={platform.suite.manage.name}
        title="Operations Dashboard"
        subtitle={new Date().toLocaleDateString("en-IN", {
          weekday: "long", day: "numeric", month: "long", year: "numeric",
        })}
        actions={
          <Link to="/admin/products/add" className="btn-primary">
            <FaPlus className="text-xs" /> Add Product
          </Link>
        }
      />

      {/* Executive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
        <StatCard
          icon={FaBoxOpen}
          label="Total Orders"
          value={stats.totalOrders ?? 0}
          meta={`${stats.pendingOrders ?? 0} awaiting processing`}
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
            <p className="text-xs text-slate-500 mt-0.5 mb-4">Pending vs processed order split</p>
          </div>
          <Doughnut
            data={{
              labels: ["Pending", "Processed", "Cancelled"],
              datasets: [
                {
                  data: [
                    stats.pendingOrders || 0,
                    Math.max(0, (stats.totalOrders || 0) - (stats.pendingOrders || 0)),
                    0,
                  ],
                  backgroundColor: ["#F59E0B", "#0D9488", "#EF4444"],
                  borderWidth: 0,
                },
              ],
            }}
            options={{
              cutout: "68%",
              plugins: {
                legend: { position: "bottom", labels: { padding: 16, font: { size: 12 }, color: "#334155" } },
              },
            }}
          />
        </div>
      </div>

      {/* Inventory & Expiry Watchlists */}
      <div className="grid md:grid-cols-2 gap-5">
        <div className="card overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
              <FaExclamationTriangle className="text-amber-500" /> Low Stock Watchlist
            </h3>
            <Link to="/admin/products" className="text-xs font-semibold text-secondary hover:underline min-h-0">
              Manage Catalog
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
              Inspect Batches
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
                        #{o.orderNumber?.split("-").pop() || o._id.toString().slice(-6).toUpperCase()}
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
                <div key={o._id} className="p-4 space-y-2">
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-slate-900 text-sm tabular-nums">
                      #{o.orderNumber?.split("-").pop() || o._id.toString().slice(-6).toUpperCase()}
                    </span>
                    <span className="text-xs text-slate-400 tabular-nums">
                      {new Date(o.createdAt).toLocaleDateString("en-IN")}
                    </span>
                  </div>
                  <div>
                    <p className="font-semibold text-sm text-slate-800">{o.user?.companyName || o.user?.name}</p>
                    <p className="text-xs text-slate-400">{o.user?.email}</p>
                  </div>
                  <div className="flex justify-between items-center pt-1">
                    <span className="font-bold text-primary tabular-nums">₹{(o.totalPrice || 0).toFixed(2)}</span>
                    <StatusBadge status={o.status} />
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
