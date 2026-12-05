import { useState, useRef, useEffect } from "react";
import { Link, NavLink, useNavigate, useLocation } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import {
  FaPills, FaShoppingCart, FaBars, FaTimes, FaChevronDown,
  FaSignOutAlt, FaUser, FaBox, FaTachometerAlt, FaSearch,
  FaHome, FaInfoCircle, FaEnvelope, FaShieldAlt, FaHeart,
} from "react-icons/fa";
import { performLogout } from "../../redux/slices/authSlice";
import { useTenantBrand } from "../../context/TenantBrandContext";
import PlatformLogo from "../brand/PlatformLogo";
import TenantLogo from "../brand/TenantLogo";

export default function Navbar() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { platform, tenant } = useTenantBrand();
  const { user } = useSelector((s) => s.auth);
  const { items } = useSelector((s) => s.cart);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dropOpen, setDropOpen] = useState(false);
  const dropRef = useRef(null);
  const cartCount = items?.length || 0;

  useEffect(() => {
    document.documentElement.classList.remove("dark");
    localStorage.removeItem("theme");
  }, []);

  useEffect(() => { setMenuOpen(false); }, [location.pathname]);

  useEffect(() => {
    const h = (e) => {
      if (dropRef.current && !dropRef.current.contains(e.target)) setDropOpen(false);
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  useEffect(() => {
    document.body.style.overflow = menuOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [menuOpen]);

  const handleLogout = async () => {
    await dispatch(performLogout());
    navigate("/");
    setMenuOpen(false);
    setDropOpen(false);
  };

  const navLinks = tenant.isConfigured
    ? [
      { to: "/", label: "Home", icon: FaHome },
      { to: "/products", label: "Catalog", icon: FaPills },
      { to: "/about", label: "About", icon: FaInfoCircle },
      { to: "/contact", label: "Contact", icon: FaEnvelope },
    ]
    : [
      { to: "/", label: "Platform", icon: FaHome },
      { to: "/products", label: "Catalog", icon: FaPills },
      { to: "/about", label: "Architecture", icon: FaInfoCircle },
      { to: "/contact", label: "Partner Inquiry", icon: FaEnvelope },
    ];

  return (
    <>
      <nav className="sticky top-0 z-50 bg-white/95 backdrop-blur-md border-b border-slate-200/80 transition-colors duration-150">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">

          {/* Left Brand: Tenant Store identity on configured Storefront, Veyora platform identity on Marketing */}
          <Link to="/" className="flex items-center flex-shrink-0 min-w-0">
            {tenant.isConfigured ? (
              <TenantLogo size="md" variant="dark" showSublabel={true} />
            ) : (
              <PlatformLogo size="md" variant="dark" />
            )}
          </Link>

          {/* Center Nav Links */}
          <ul className="hidden md:flex items-center gap-1 justify-center">
            {navLinks.map((l) => (
              <li key={l.to}>
                <NavLink
                  to={l.to}
                  end={l.to === "/"}
                  className={({ isActive }) =>
                    `px-3.5 py-2 rounded-lg text-sm font-medium transition-all ${isActive
                      ? "text-primary font-semibold bg-primary-light"
                      : "text-slate-600 hover:text-primary hover:bg-slate-100/80"
                    }`
                  }
                >
                  {l.label}
                </NavLink>
              </li>
            ))}
          </ul>

          {/* Right Actions */}
          <div className="flex items-center gap-2.5">
            {!tenant.isConfigured && (
              <Link
                to="/platform"
                className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-primary bg-slate-100 hover:bg-secondary-light rounded-lg transition-all"
                title={platform.suite.control.name}
              >
                <FaShieldAlt className="text-secondary text-[11px]" />
                <span>{platform.suite.control.shortName}</span>
              </Link>
            )}

            <Link
              to="/products"
              className="md:hidden w-9 h-9 flex items-center justify-center rounded-lg bg-slate-100 text-slate-600 hover:bg-primary-light hover:text-primary transition-all"
              aria-label="Browse catalog"
            >
              <FaSearch className="text-sm" />
            </Link>

            {user?.role === "customer" && (
              <Link
                to="/cart"
                className="relative flex items-center gap-1.5 px-3 py-2 bg-primary-light text-primary rounded-lg font-semibold text-sm hover:bg-primary hover:text-white transition-all"
              >
                <FaShoppingCart className="text-sm" />
                <span className="hidden sm:inline">Cart</span>
                {cartCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 bg-secondary text-white text-[11px] w-5 h-5 rounded-full flex items-center justify-center font-bold tabular-nums">
                    {cartCount > 9 ? "9+" : cartCount}
                  </span>
                )}
              </Link>
            )}

            {user ? (
              <div className="relative hidden md:block" ref={dropRef}>
                <button
                  onClick={() => setDropOpen((p) => !p)}
                  className="flex items-center gap-2 px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm font-medium hover:border-primary bg-white transition-all"
                >
                  <div className="w-7 h-7 bg-primary text-white rounded-md flex items-center justify-center font-bold text-xs flex-shrink-0">
                    {user.name.charAt(0).toUpperCase()}
                  </div>
                  <span className="max-w-[96px] truncate text-slate-800">{user.name.split(" ")[0]}</span>
                  <FaChevronDown className="text-[10px] text-slate-400" />
                </button>

                {dropOpen && (
                  <div className="absolute right-0 top-full mt-2 w-60 bg-white border border-slate-200 rounded-xl shadow-saas-md py-2 z-50">
                    <div className="px-4 py-2.5 border-b border-slate-100 mb-1">
                      <p className="font-semibold text-sm truncate text-slate-900">{user.name}</p>
                      <span
                        className={`inline-block mt-1 text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wide ${user.role === "owner"
                          ? "bg-primary-light text-primary"
                          : user.role === "staff"
                            ? "bg-secondary-light text-secondary-dark"
                            : "bg-slate-100 text-slate-700"
                          }`}
                      >
                        {user.role}
                      </span>
                    </div>
                    {["owner", "admin", "manager", "staff"].includes(user.role) && (
                      <Link
                        to="/admin/dashboard"
                        onClick={() => setDropOpen(false)}
                        className="flex items-center gap-3 px-4 py-2 text-sm text-slate-700 hover:bg-primary-light hover:text-primary transition-all"
                      >
                        <FaTachometerAlt className="text-secondary text-xs" /> {platform.suite.manage.name}
                      </Link>
                    )}
                    {user.role === "customer" && (
                      <>
                        <Link
                          to="/profile"
                          onClick={() => setDropOpen(false)}
                          className="flex items-center gap-3 px-4 py-2 text-sm text-slate-700 hover:bg-primary-light hover:text-primary transition-all"
                        >
                          <FaUser className="text-secondary text-xs" /> Profile
                        </Link>
                        <Link
                          to="/my-orders"
                          onClick={() => setDropOpen(false)}
                          className="flex items-center gap-3 px-4 py-2 text-sm text-slate-700 hover:bg-primary-light hover:text-primary transition-all"
                        >
                          <FaBox className="text-secondary text-xs" /> My Orders
                        </Link>
                        <Link
                          to="/wishlist"
                          onClick={() => setDropOpen(false)}
                          className="flex items-center gap-3 px-4 py-2 text-sm text-slate-700 hover:bg-primary-light hover:text-primary transition-all"
                        >
                          <FaHeart className="text-secondary text-xs" /> Wishlist
                        </Link>
                      </>
                    )}
                    <hr className="my-1.5 border-slate-100" />
                    <button
                      onClick={handleLogout}
                      className="flex items-center gap-3 px-4 py-2 text-sm text-red-600 hover:bg-red-50 w-full transition-all"
                    >
                      <FaSignOutAlt className="text-xs" /> Sign Out
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="hidden md:flex items-center gap-2">
                <Link
                  to="/login"
                  className="px-4 py-2 text-sm font-semibold text-slate-700 hover:text-primary rounded-lg hover:bg-slate-100 transition-all inline-flex items-center"
                >
                  Sign In
                </Link>
                <Link
                  to="/register"
                  className="btn-primary py-2 px-4 text-sm"
                >
                  {tenant.isConfigured ? "Register" : "Get Started"}
                </Link>
              </div>
            )}

            <button
              className="md:hidden p-2 text-slate-700 rounded-lg hover:bg-slate-100 transition-all"
              onClick={() => setMenuOpen((p) => !p)}
              aria-label={menuOpen ? "Close menu" : "Open menu"}
            >
              {menuOpen ? <FaTimes className="text-lg" /> : <FaBars className="text-lg" />}
            </button>
          </div>
        </div>
      </nav>

      {/* Mobile Drawer */}
      {menuOpen && (
        <div className="md:hidden fixed inset-0 top-16 z-40 bg-primary/40 backdrop-blur-xs" onClick={() => setMenuOpen(false)}>
          <div
            className="bg-white w-72 sm:w-80 h-full shadow-2xl flex flex-col overflow-y-auto border-r border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            {user ? (
              <div className="flex items-center gap-3 px-5 py-4 bg-slate-50 border-b border-slate-200">
                <div className="w-10 h-10 bg-primary text-white rounded-lg flex items-center justify-center font-bold flex-shrink-0">
                  {user.name.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="font-semibold text-sm text-slate-900 truncate">{user.name}</p>
                  <span className="inline-block mt-0.5 text-[10px] font-bold px-2 py-0.5 rounded uppercase bg-secondary-light text-secondary-dark">
                    {user.role}
                  </span>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 px-4 py-4 border-b border-slate-100">
                <Link
                  to="/login"
                  onClick={() => setMenuOpen(false)}
                  className="btn-outline py-2 text-sm text-center"
                >
                  Sign In
                </Link>
                <Link
                  to="/register"
                  onClick={() => setMenuOpen(false)}
                  className="btn-primary py-2 text-sm text-center"
                >
                  {tenant.isConfigured ? "Register" : "Get Started"}
                </Link>
              </div>
            )}

            <div className="px-3 py-3 flex flex-col gap-1">
              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider px-3 mb-1">
                {tenant.isConfigured ? "Storefront" : "Navigation"}
              </p>
              {navLinks.map((l) => (
                <NavLink
                  key={l.to}
                  to={l.to}
                  end={l.to === "/"}
                  onClick={() => setMenuOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-semibold transition-all ${isActive ? "bg-primary text-white" : "text-slate-700 hover:bg-primary-light hover:text-primary"
                    }`
                  }
                >
                  <l.icon className="text-sm flex-shrink-0" />
                  {l.label}
                </NavLink>
              ))}
            </div>

            {user?.role === "customer" && (
              <div className="px-3 pb-3 flex flex-col gap-1 border-t border-slate-100 pt-3 mt-1">
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider px-3 mb-1">Account</p>
                <Link
                  to="/profile"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-semibold text-slate-700 hover:bg-primary-light hover:text-primary transition-all"
                >
                  <FaUser className="text-sm flex-shrink-0 text-secondary" /> Profile
                </Link>
                <Link
                  to="/my-orders"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-semibold text-slate-700 hover:bg-primary-light hover:text-primary transition-all"
                >
                  <FaBox className="text-sm flex-shrink-0 text-secondary" /> My Orders
                </Link>
                <Link
                  to="/wishlist"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-semibold text-slate-700 hover:bg-primary-light hover:text-primary transition-all"
                >
                  <FaHeart className="text-sm flex-shrink-0 text-secondary" /> Wishlist
                </Link>
                <Link
                  to="/cart"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-semibold text-slate-700 hover:bg-primary-light hover:text-primary transition-all"
                >
                  <FaShoppingCart className="text-sm flex-shrink-0 text-secondary" /> Cart
                  {cartCount > 0 && (
                    <span className="ml-auto bg-secondary text-white text-xs w-5 h-5 rounded-full flex items-center justify-center font-bold tabular-nums">
                      {cartCount > 9 ? "9+" : cartCount}
                    </span>
                  )}
                </Link>
              </div>
            )}

            {["owner", "admin", "manager", "staff"].includes(user?.role) && (
              <div className="px-3 pb-3 flex flex-col gap-1 border-t border-slate-100 pt-3 mt-1">
                <Link
                  to="/admin/dashboard"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-semibold text-slate-700 hover:bg-primary-light hover:text-primary transition-all"
                >
                  <FaTachometerAlt className="text-sm flex-shrink-0 text-secondary" /> {platform.suite.manage.name}
                </Link>
              </div>
            )}

            {!tenant.isConfigured && (
              <div className="px-3 pb-3 flex flex-col gap-1 border-t border-slate-100 pt-3 mt-1">
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider px-3 mb-1">Suite Consoles</p>
                <Link
                  to="/platform"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-semibold text-slate-700 hover:bg-secondary-light hover:text-primary transition-all"
                >
                  <FaShieldAlt className="text-sm flex-shrink-0 text-secondary" /> {platform.suite.control.name}
                </Link>
              </div>
            )}

            {user && (
              <div className="mt-auto px-3 pb-6 border-t border-slate-100 pt-3">
                <button
                  onClick={handleLogout}
                  className="flex items-center gap-3 w-full px-3.5 py-2.5 rounded-lg text-sm font-semibold text-red-600 hover:bg-red-50 transition-all"
                >
                  <FaSignOutAlt className="text-sm flex-shrink-0" /> Sign Out
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
