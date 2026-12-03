import { useState } from "react";
import { FaChartBar, FaStore, FaShieldAlt, FaCheckCircle, FaExclamationTriangle, FaBoxOpen } from "react-icons/fa";
import { PLATFORM_BRAND } from "../../config/brand";
import { VeyoraMark } from "../brand/PlatformLogo";

const PREVIEW_TABS = [
  { id: "manage", label: PLATFORM_BRAND.suite.manage.name, short: "Manage", icon: FaChartBar },
  { id: "store", label: PLATFORM_BRAND.suite.store.name, short: "Store", icon: FaStore },
  { id: "control", label: PLATFORM_BRAND.suite.control.name, short: "Control", icon: FaShieldAlt },
];

const DEMO_STORES = [
  {
    id: "northwind",
    name: "Northwind Rx Supply",
    initials: "NR",
    slug: "northwind-rx",
    accentHex: "#0F766E",
    pillBg: "bg-teal-50 text-teal-800 border-teal-200",
    tagline: "Licensed Hospital & Clinic Fulfillment",
  },
  {
    id: "meridian",
    name: "Meridian MedWholesale",
    initials: "MM",
    slug: "meridian-meds",
    accentHex: "#1D4ED8",
    pillBg: "bg-blue-50 text-blue-800 border-blue-200",
    tagline: "Cold-Chain & Institutional Pharmacy Partner",
  },
];

/**
 * Interactive React product UI showcase rendered directly with Tailwind/JSX components
 * for the public marketing hero stage. Purely illustrative interface preview.
 */
export default function AppShellPreview() {
  const [activeTab, setActiveTab] = useState("manage");
  const [selectedTenantIdx, setSelectedTenantIdx] = useState(0);
  const demoTenant = DEMO_STORES[selectedTenantIdx];

  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white shadow-saas-lg overflow-hidden">
      {/* Window chrome + Suite switcher */}
      <div className="bg-slate-950/95 px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-600" />
            <span className="w-2.5 h-2.5 rounded-full bg-slate-600" />
            <span className="w-2.5 h-2.5 rounded-full bg-slate-600" />
          </div>
          <span className="text-[11px] font-medium text-slate-400 tracking-wide">
            Interactive Workspace Preview · Illustrative Layout
          </span>
        </div>

        <div className="inline-flex bg-white/5 p-1 rounded-lg border border-white/10 self-start sm:self-auto">
          {PREVIEW_TABS.map(({ id, short, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-all min-h-0 ${
                  active
                    ? "bg-secondary text-white shadow-sm"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                <Icon className="text-[11px]" />
                <span>{short}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Showcase viewport */}
      {activeTab === "manage" && (
        <div className="grid md:grid-cols-[210px_1fr] bg-slate-50 min-h-[360px]">
          {/* Mini Manage Sidebar */}
          <div className="hidden md:flex flex-col bg-primary-dark text-slate-300 p-4 border-r border-slate-800">
            <div className="flex items-center gap-2 mb-5 pb-3 border-b border-white/10">
              <VeyoraMark size="xs" variant="light" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-white leading-none">{PLATFORM_BRAND.name}</p>
                <p className="text-[10px] text-accent-bright mt-0.5">{PLATFORM_BRAND.suite.manage.subtitle}</p>
              </div>
            </div>
            <div className="space-y-1 text-xs">
              {["Dashboard", "Catalog & Stock", "Orders Queue", "Categories", "Buyers & Staff"].map((item, idx) => (
                <div
                  key={item}
                  className={`px-2.5 py-2 rounded-md font-medium ${
                    idx === 0 ? "bg-secondary text-white" : "text-slate-400"
                  }`}
                >
                  {item}
                </div>
              ))}
            </div>
          </div>

          {/* Mini Manage Main Canvas */}
          <div className="p-4 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-secondary">
                  {PLATFORM_BRAND.suite.manage.name}
                </p>
                <h3 className="text-base sm:text-lg font-bold text-slate-900">Pharmacy Operations Overview</h3>
              </div>
              <span className="badge-info">Live Metrics Architecture</span>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { label: "Order Pipeline", val: "Status Sync", tone: "text-primary" },
                { label: "GST Itemization", val: "Automated", tone: "text-secondary-dark" },
                { label: "Expiry Alerts", val: "30-Day Window", tone: "text-amber-700" },
                { label: "Stock Audits", val: "Logged Delta", tone: "text-primary" },
              ].map((m) => (
                <div key={m.label} className="bg-white rounded-xl border border-slate-200/80 p-3.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{m.label}</p>
                  <p className={`text-sm font-bold mt-1 ${m.tone}`}>{m.val}</p>
                </div>
              ))}
            </div>

            <div className="grid lg:grid-cols-[1.3fr_1fr] gap-4">
              {/* Architectural Chart Skeleton with real bar geometry */}
              <div className="bg-white rounded-xl border border-slate-200/80 p-4">
                <div className="flex items-center justify-between mb-4">
                  <p className="text-xs font-bold text-slate-800">Monthly Dispatch Cadence</p>
                  <span className="text-[11px] text-slate-400">Sample Chart</span>
                </div>
                <div className="flex items-end gap-2 h-28 pt-2">
                  {[38, 52, 46, 68, 61, 82, 74, 92].map((h, i) => (
                    <div key={i} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                      <div
                        className={`w-full rounded-t transition-all ${
                          i === 7 ? "bg-secondary" : "bg-primary/85"
                        }`}
                        style={{ height: `${h}%` }}
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Risk & Dispatch Watch */}
              <div className="bg-white rounded-xl border border-slate-200/80 p-4 space-y-2.5">
                <p className="text-xs font-bold text-slate-800">Fulfillment & Stock Watch</p>
                {[
                  { icon: FaBoxOpen, label: "Order #2041 · Packed → Shipped", pill: "badge-info", text: "Tracked" },
                  { icon: FaExclamationTriangle, label: "Low-Stock Threshold Monitor", pill: "badge-warning", text: "<10 Units" },
                  { icon: FaCheckCircle, label: "Inventory Audit Ledger", pill: "badge-success", text: "Verified" },
                ].map((row) => (
                  <div key={row.label} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-50 border border-slate-100">
                    <span className="text-xs font-medium text-slate-700 truncate">{row.label}</span>
                    <span className={row.pill}>{row.text}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === "store" && (
        <div className="p-4 sm:p-6 bg-slate-50 min-h-[360px] space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center gap-3 min-w-0">
              <span
                className="w-10 h-10 rounded-lg text-white font-bold text-sm flex items-center justify-center flex-shrink-0"
                style={{ backgroundColor: demoTenant.accentHex }}
              >
                {demoTenant.initials}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 truncate">{demoTenant.name}</p>
                <p className="text-xs text-slate-500 truncate">{demoTenant.tagline}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-shrink-0">
              <span className="text-[11px] font-semibold text-slate-500">Preview Tenant Theme:</span>
              {DEMO_STORES.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedTenantIdx(idx)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-all min-h-0 ${
                    selectedTenantIdx === idx
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
                  }`}
                >
                  {s.initials}
                </button>
              ))}
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            {[
              { sku: "Amoxicillin + Clavulanate 625mg", cat: "Antibiotics", price: "Wholesale Pricing", tag: "In Stock" },
              { sku: "Pantoprazole Sodium 40mg Gastro", cat: "Gastroenterology", price: "GST Included", tag: "Rx Managed" },
              { sku: "Sterile IV Cannula 20G Clinical", cat: "Hospital Supplies", price: "Batch Tracked", tag: "Fast Dispatch" },
            ].map((item) => (
              <div key={item.sku} className="bg-white rounded-xl border border-slate-200/80 p-4 flex flex-col justify-between gap-3">
                <div>
                  <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded border mb-2 ${demoTenant.pillBg}`}>
                    {item.cat}
                  </span>
                  <p className="text-sm font-bold text-slate-900 leading-snug">{item.sku}</p>
                  <p className="text-xs text-slate-500 mt-1">{item.price}</p>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                  <span className="text-[11px] font-semibold text-emerald-700">{item.tag}</span>
                  <span
                    className="text-xs font-semibold text-white px-3 py-1 rounded-md"
                    style={{ backgroundColor: demoTenant.accentHex }}
                  >
                    Order
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between text-xs text-slate-500 px-1">
            <span>Custom theme scoped strictly to active storefront chrome (`{demoTenant.slug}`).</span>
            <span className="font-semibold text-primary">Powered by {PLATFORM_BRAND.suite.store.name}</span>
          </div>
        </div>
      )}

      {activeTab === "control" && (
        <div className="p-4 sm:p-6 bg-slate-50 min-h-[360px] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-secondary">
                {PLATFORM_BRAND.suite.control.name}
              </p>
              <h3 className="text-base sm:text-lg font-bold text-slate-900">Super-Admin Governance & Tenant Isolation</h3>
            </div>
            <span className="badge-primary">Strict Super-Admin JWT Guard</span>
          </div>

          <div className="bg-white rounded-xl border border-slate-200/80 overflow-hidden">
            <div className="grid grid-cols-4 gap-2 px-4 py-2.5 saas-table-head">
              <span>Storefront</span>
              <span>Slug</span>
              <span>Isolated Theme</span>
              <span className="text-right">Status</span>
            </div>
            {DEMO_STORES.map((s) => (
              <div key={s.id} className="grid grid-cols-4 gap-2 px-4 py-3 border-t border-slate-100 items-center text-xs">
                <span className="font-semibold text-slate-900 truncate">{s.name}</span>
                <span className="font-mono text-slate-500 truncate">{s.slug}</span>
                <div className="flex items-center gap-1.5">
                  <span className="w-3.5 h-3.5 rounded-full border border-slate-200" style={{ backgroundColor: s.accentHex }} />
                  <span className="text-slate-600 font-mono">{s.accentHex}</span>
                </div>
                <div className="text-right">
                  <span className="badge-success">Active</span>
                </div>
              </div>
            ))}
          </div>

          <p className="text-xs text-slate-500">
            New deployments start clean with zero pre-migrated legacy tenants; platform super-admin endpoints enforce server-side role & tokenVersion checks.
          </p>
        </div>
      )}
    </div>
  );
}
