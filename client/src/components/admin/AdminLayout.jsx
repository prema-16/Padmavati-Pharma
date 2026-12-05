import { useState } from "react";
import { NavLink, Link, Outlet, useNavigate, useLocation } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import {
  FaTachometerAlt, FaPills, FaBoxOpen, FaUsers, FaTags,
  FaStar, FaSignOutAlt, FaBars, FaStore, FaTimes, FaCog, FaWarehouse,
} from "react-icons/fa";
import { performLogout, syncStaffStoreContext } from "../../redux/slices/authSlice";
import PlatformLogo from "../brand/PlatformLogo";
import { useTenantBrand } from "../../context/TenantBrandContext";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";
import { hasStaffPermission } from "../../utils/permissions";

const links = [
  { to: "/admin/dashboard", icon: FaTachometerAlt, label: "Overview", section: "Workspace", permission: "reports:view" },
  { to: "/admin/settings", icon: FaCog, label: "Branding & Settings", section: "Workspace", permission: "settings:manage" },
  { to: "/admin/products", icon: FaPills, label: "Products", section: "Catalog", permission: "catalog:read" },
  { to: "/admin/categories", icon: FaTags, label: "Categories", section: "Catalog", permission: "catalog:read" },
  { to: "/admin/inventory", icon: FaWarehouse, label: "Inventory Logs", section: "Catalog", permission: "inventory:read" },
  { to: "/admin/orders", icon: FaBoxOpen, label: "Orders & Inquiries", section: "Fulfillment", permission: "orders:read" },
  { to: "/admin/users", icon: FaUsers, label: "Customers & Staff", section: "Directory", permission: ["orders:read", "staff:manage"] },
  { to: "/admin/reviews", icon: FaStar, label: "Reviews", section: "Directory", permission: "catalog:read" },
];

export default function AdminLayout() {
  useDocumentTitle("Operations Console", "manage");
  const [sideOpen, setSideOpen] = useState(false);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useSelector((s) => s.auth);
  const { platform, tenant, refreshTenantConfig } = useTenantBrand();
  const visibleLinks = links.filter((l) => {
    if (!l.permission) return true;
    if (Array.isArray(l.permission)) return l.permission.some((p) => hasStaffPermission(user, p));
    return hasStaffPermission(user, l.permission);
  });
  const staffStores = Array.isArray(user?.stores) ? user.stores : [];

  const handleLogout = async () => {
    await dispatch(performLogout());
    navigate("/");
  };

  const handleSwitchStore = (nextSlug) => {
    if (!nextSlug || nextSlug === tenant.slug) return;
    dispatch(syncStaffStoreContext(nextSlug));
    refreshTenantConfig(nextSlug);
  };

  const activeRoute = links.find((l) => location.pathname.startsWith(l.to));

  const Sidebar = () => (
    <aside className="h-full flex flex-col bg-primary-dark text-slate-300 w-64 py-5 border-r border-white/10">
      <div className="px-5 mb-5 flex items-center justify-between">
        <PlatformLogo size="sm" variant="light" suiteProduct="manage" />
        <button
          className="md:hidden text-slate-400 hover:text-white p-1.5 min-h-0"
          onClick={() => setSideOpen(false)}
          aria-label="Close sidebar"
        >
          <FaTimes />
        </button>
      </div>

      {/* Independent Pharmacy Scope Card */}
      <div className="mx-4 mb-5 rounded-xl bg-white/5 border border-white/10 px-3.5 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-accent-bright">
            {tenant.isConfigured ? "Active Tenant" : "Pharmacy Scope"}
          </span>
          <span className="w-1.5 h-1.5 rounded-full bg-accent-bright" />
        </div>
        {staffStores.length > 1 ? (
          <select
            value={tenant.slug || user?.storeSlug || ""}
            onChange={(e) => handleSwitchStore(e.target.value)}
            aria-label="Switch active pharmacy workspace"
            className="mt-1.5 w-full rounded-lg bg-primary border border-white/15 px-2.5 py-1.5 text-xs font-semibold text-white outline-none focus:border-accent-bright"
          >
            {staffStores.map((m) => (
              <option key={m.store?.slug} value={m.store?.slug}>
                {m.store?.name} ({m.role})
              </option>
            ))}
          </select>
        ) : (
          <p className="text-xs font-semibold text-white truncate mt-1">
            {tenant.isConfigured ? tenant.name : "Default Workspace"}
          </p>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto px-3 space-y-4">
        {["Workspace", "Catalog", "Fulfillment", "Directory"].map((section) => {
          const sectionLinks = visibleLinks.filter((l) => l.section === section);
          if (sectionLinks.length === 0) return null;
          return (
            <div key={section}>
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500 px-3 mb-1.5">
                {section}
              </p>
              <div className="space-y-0.5">
                {sectionLinks.map(({ to, icon: Icon, label }) => (
                  <NavLink
                    key={to}
                    to={to}
                    onClick={() => setSideOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-all border-l-2 ${
                        isActive
                          ? "bg-white/10 text-white border-accent-bright font-semibold"
                          : "text-slate-300 border-transparent hover:bg-white/5 hover:text-white"
                      }`
                    }
                  >
                    <Icon className="w-4 text-xs flex-shrink-0 text-accent-bright/90" />
                    <span className="truncate">{label}</span>
                  </NavLink>
                ))}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="mt-auto px-3 pt-4 border-t border-white/10 space-y-1">
        <Link
          to={tenant.slug ? `/?store=${encodeURIComponent(tenant.slug)}` : "/"}
          onClick={() => setSideOpen(false)}
          className="flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-white/10 hover:text-white transition-all"
        >
          <FaStore className="w-4 text-accent-bright" /> Open {platform.suite.store.shortName}
        </Link>
        <button
          onClick={handleLogout}
          className="flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-red-300 hover:bg-red-500/10 hover:text-red-200 w-full transition-all"
        >
          <FaSignOutAlt className="w-4" /> Sign Out
        </button>
      </div>
    </aside>
  );

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Desktop fixed sidebar */}
      <div className="hidden md:flex flex-col fixed left-0 top-0 bottom-0 w-64 z-30">
        <Sidebar />
      </div>

      {/* Mobile slide-over drawer */}
      {sideOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="w-64 flex flex-col shadow-2xl">
            <Sidebar />
          </div>
          <div className="flex-1 bg-primary/50 backdrop-blur-xs" onClick={() => setSideOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 md:ml-64 flex flex-col min-w-0">
        <header className="bg-white/95 backdrop-blur-md border-b border-slate-200/90 px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between sticky top-0 z-20 gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              className="md:hidden p-2 -ml-1 text-slate-700 hover:bg-slate-100 rounded-lg"
              onClick={() => setSideOpen(true)}
              aria-label="Open management navigation"
            >
              <FaBars />
            </button>
            <div className="flex items-center gap-2 min-w-0 text-sm">
              <span className="font-bold text-primary truncate">{platform.suite.manage.name}</span>
              {activeRoute && (
                <>
                  <span className="text-slate-300 hidden sm:inline">/</span>
                  <span className="text-slate-500 font-medium hidden sm:inline truncate">
                    {activeRoute.label}
                  </span>
                </>
              )}
              {tenant.isConfigured && (
                <span className="hidden lg:inline-flex items-center text-[11px] font-semibold px-2.5 py-0.5 rounded-md bg-secondary-light text-secondary-dark truncate max-w-[180px] ml-2">
                  {tenant.name}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 flex-shrink-0">
            <div className="hidden sm:block text-right">
              <p className="text-xs font-semibold text-slate-900 leading-none">{user?.name}</p>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-secondary mt-1">
                {user?.role}
              </p>
            </div>
            <div className="w-8 h-8 bg-primary text-white rounded-lg flex items-center justify-center font-bold text-xs shadow-xs">
              {user?.name?.charAt(0)?.toUpperCase()}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
