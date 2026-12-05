import { Routes, Route, Navigate, Outlet, useLocation } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { useEffect } from "react";
import Navbar from "./components/common/Navbar";
import Footer from "./components/common/Footer";
import BottomNav from "./components/common/BottomNav";
import Spinner from "./components/common/Spinner";
import TenantUnavailable from "./components/common/TenantUnavailable";
import { useTenantBrand } from "./context/TenantBrandContext";
import { clearCrossTenantSession } from "./redux/slices/authSlice";
import { resetCart } from "./redux/slices/cartSlice";

// Public pages
import Home from "./pages/Home";
import Products from "./pages/Products";
import ProductDetail from "./pages/ProductDetail";
import About from "./pages/About";
import Contact from "./pages/Contact";

// Auth
import Login from "./pages/auth/Login";
import Register from "./pages/auth/Register";
import ForgotPassword from "./pages/auth/ForgotPassword";
import ResetPassword from "./pages/auth/ResetPassword";
import ActivateOwner from "./pages/auth/ActivateOwner";

// Customer
import Cart from "./pages/user/Cart";
import Checkout from "./pages/user/Checkout";
import Orders from "./pages/user/Orders";
import OrderDetail from "./pages/user/OrderDetail";
import Profile from "./pages/user/Profile";
import Wishlist from "./pages/user/Wishlist";

// Admin
import AdminLayout from "./components/admin/AdminLayout";
import Dashboard from "./pages/admin/Dashboard";
import AdminProducts from "./pages/admin/Products";
import ProductForm from "./pages/admin/ProductForm";
import AdminOrders from "./pages/admin/Orders";
import AdminOrderDetail from "./pages/admin/OrderDetail";
import AdminUsers from "./pages/admin/Users";
import AdminCategories from "./pages/admin/Categories";
import AdminReviews from "./pages/admin/Reviews";
import AdminSettings from "./pages/admin/Settings";
import AdminInventory from "./pages/admin/Inventory";

// Platform Control
import PlatformControl from "./pages/platform/PlatformControl";

const STAFF_ROLES = ["owner", "admin", "manager", "staff"];

// ── Scroll to top on every navigation ─────────────────────────
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}

// ── Layout wrapper (Navbar + Footer) ──────────────────────────
function PublicLayout() {
  const { tenantError } = useTenantBrand();
  return (
    <div className="flex flex-col min-h-screen">
      <Navbar />
      <main className="flex-1 pb-mobile">
        {tenantError ? <TenantUnavailable error={tenantError} /> : <Outlet />}
      </main>
      <Footer />
      <BottomNav />
    </div>
  );
}

// ── Requires resolved active pharmacy storefront ──────────────
function StorefrontRoute() {
  const { tenant, tenantError } = useTenantBrand();
  if (tenantError) return <TenantUnavailable error={tenantError} />;
  if (!tenant.isConfigured) return <TenantUnavailable mode="unconfigured" />;
  return <Outlet />;
}

// ── Route guards ───────────────────────────────────────────────
function PrivateRoute() {
  const { token, user } = useSelector((s) => s.auth);
  if (!token) return <Navigate to="/login" replace />;
  if (user?.role && user.role !== "customer") return <Navigate to="/admin/dashboard" replace />;
  return <Outlet />;
}

function AdminRoute() {
  const { token, user } = useSelector((s) => s.auth);
  const { tenant, tenantError } = useTenantBrand();
  if (tenantError) return <TenantUnavailable error={tenantError} />;
  if (!token) return <Navigate to="/login" replace />;
  if (!STAFF_ROLES.includes(user?.role)) return <Navigate to="/" replace />;
  if (!tenant.isConfigured) return <TenantUnavailable mode="unconfigured" />;
  return <Outlet />;
}

export default function App() {
  const { pathname } = useLocation();
  const dispatch = useDispatch();
  const { tenantLoading } = useTenantBrand();
  const isBypassTenantGate =
    pathname.startsWith("/platform") || pathname.startsWith("/activate-owner");

  useEffect(() => {
    const onExpired = () => {
      dispatch(clearCrossTenantSession());
      dispatch(resetCart());
    };
    window.addEventListener("veyora:session-expired", onExpired);
    return () => window.removeEventListener("veyora:session-expired", onExpired);
  }, [dispatch]);

  if (tenantLoading && !isBypassTenantGate) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <Spinner size="lg" label="Resolving storefront workspace..." />
      </div>
    );
  }

  return (
    <>
      <ScrollToTop />
      <Routes>
        {/* Veyora Control — isolated platform super-admin console */}
        <Route path="/platform" element={<PlatformControl />} />

        {/* Auth & Owner Activation pages — no Navbar/Footer */}
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password/:token" element={<ResetPassword />} />
        <Route path="/activate-owner/:token" element={<ActivateOwner />} />

        {/* Admin pages — own sidebar layout, no public Navbar */}
        <Route element={<AdminRoute />}>
          <Route element={<AdminLayout />}>
            <Route path="/admin" element={<Navigate to="/admin/dashboard" replace />} />
            <Route path="/admin/dashboard" element={<Dashboard />} />
            <Route path="/admin/products" element={<AdminProducts />} />
            <Route path="/admin/products/add" element={<ProductForm />} />
            <Route path="/admin/products/edit/:id" element={<ProductForm />} />
            <Route path="/admin/orders" element={<AdminOrders />} />
            <Route path="/admin/orders/:id" element={<AdminOrderDetail />} />
            <Route path="/admin/users" element={<AdminUsers />} />
            <Route path="/admin/categories" element={<AdminCategories />} />
            <Route path="/admin/inventory" element={<AdminInventory />} />
            <Route path="/admin/reviews" element={<AdminReviews />} />
            <Route path="/admin/settings" element={<AdminSettings />} />
          </Route>
        </Route>

        {/* Public + Storefront pages — with Navbar/Footer */}
        <Route element={<PublicLayout />}>
          <Route path="/" element={<Home />} />
          <Route path="/about" element={<About />} />
          <Route path="/contact" element={<Contact />} />

          {/* Storefront-scoped catalog & buyer commerce */}
          <Route element={<StorefrontRoute />}>
            <Route path="/products" element={<Products />} />
            <Route path="/products/:id" element={<ProductDetail />} />

            <Route element={<PrivateRoute />}>
              <Route path="/cart" element={<Cart />} />
              <Route path="/checkout" element={<Checkout />} />
              <Route path="/my-orders" element={<Orders />} />
              <Route path="/orders/:id" element={<OrderDetail />} />
              <Route path="/profile" element={<Profile />} />
              <Route path="/wishlist" element={<Wishlist />} />
            </Route>
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </>
  );
}
