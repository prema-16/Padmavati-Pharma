import { useState, useEffect } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import axios from "axios";
import { FaEnvelope, FaLock, FaEye, FaEyeSlash, FaArrowLeft, FaExclamationCircle, FaShieldAlt, FaBoxOpen, FaLayerGroup } from "react-icons/fa";
import { login, clearError } from "../../redux/slices/authSlice";
import { BASE_URL } from "../../services/api";
import toast from "react-hot-toast";
import PlatformLogo from "../../components/brand/PlatformLogo";
import { useTenantBrand } from "../../context/TenantBrandContext";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";

/* ── Reusable inline error message ──────────────────────────── */
function FieldError({ msg }) {
  if (!msg) return null;
  return (
    <div className="flex items-center gap-1.5 mt-1.5 px-3 py-1.5 bg-red-50 border border-red-200 rounded-lg animate-[fadeIn_.15s_ease]">
      <FaExclamationCircle className="text-red-500 text-xs flex-shrink-0" />
      <p className="text-xs text-red-600 font-medium">{msg}</p>
    </div>
  );
}

export default function Login() {
  useDocumentTitle("Sign In", "platform");
  const { platform, tenant, refreshTenantConfig } = useTenantBrand();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { loading, error, user } = useSelector((s) => s.auth);
  const [authMode, setAuthMode] = useState("customer");
  const [form, setForm] = useState({ email: "", password: "" });
  const [errors, setErrors] = useState({});
  const [showPw, setShowPw] = useState(false);
  const [availableStores, setAvailableStores] = useState([]);

  useEffect(() => {
    if (tenant.isConfigured) return;
    let cancelled = false;
    axios
      .get(`${BASE_URL}/storefront/stores`, { timeout: 10000 })
      .then((res) => {
        if (!cancelled) setAvailableStores(res.data?.stores || []);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [tenant.isConfigured]);

  useEffect(() => {
    if (user) {
      const isStaff = ["owner", "admin", "manager", "staff"].includes(user.role);
      navigate(isStaff ? "/admin/dashboard" : "/");
    }
  }, [user, navigate]);

  useEffect(() => {
    if (error) { toast.error(error); dispatch(clearError()); }
  }, [error]);

  /* ── Validate a single field on blur ── */
  const validateField = (name, value) => {
    let msg = "";
    if (name === "email") {
      if (!value.trim()) msg = "Email address is required.";
      else if (!/\S+@\S+\.\S+/.test(value)) msg = "Please enter a valid email address.";
    }
    if (name === "password") {
      if (!value) msg = "Password is required.";
    }
    setErrors((prev) => ({ ...prev, [name]: msg }));
  };

  /* ── Validate all on submit ── */
  const validate = () => {
    const newErrors = {};
    if (!form.email.trim()) newErrors.email = "Email address is required.";
    else if (!/\S+@\S+\.\S+/.test(form.email)) newErrors.email = "Please enter a valid email address.";
    if (!form.password) newErrors.password = "Password is required.";
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validate()) return;
    if (authMode === "customer" && !tenant.isConfigured) {
      toast.error("Open a pharmacy storefront (?store=<slug> or subdomain) to sign in as a buyer.");
      return;
    }
    const res = await dispatch(
      login({ ...form, mode: authMode, tenantSlug: tenant.slug || "" })
    );
    if (res.meta.requestStatus === "fulfilled") {
      const targetSlug = res.payload?.resolvedSlug;
      if (authMode === "staff" && targetSlug && !tenant.isConfigured) {
        refreshTenantConfig(targetSlug);
      }
    }
  };

  const inputClass = (field) =>
    `input pl-10 h-12 text-base transition-all ${errors[field]
      ? "border-red-400 focus:border-red-500 focus:ring-red-100 bg-red-50/30"
      : ""
    }`;

  return (
    <div className="min-h-screen flex flex-col md:grid md:grid-cols-2">

      {/* ── Left panel — desktop only ── */}
      <div className="hidden md:flex bg-gradient-to-br from-primary via-primary-mid to-primary-dark items-center justify-center p-12 relative overflow-hidden">
        <div className="absolute -bottom-24 -right-24 w-72 h-72 rounded-full bg-secondary/15 blur-3xl pointer-events-none" />
        <div className="text-white max-w-md relative">
          <div className="mb-8">
            <PlatformLogo size="lg" variant="light" showTagline={true} />
          </div>
          {tenant.isConfigured && (
            <div className="inline-flex items-center gap-2 bg-white/10 border border-white/15 rounded-full px-3 py-1 text-xs font-semibold text-teal-200 mb-4">
              Connected Pharmacy: {tenant.name}
            </div>
          )}
          <h2 className="text-3xl font-bold mb-3 tracking-tight">Welcome back to {platform.name}</h2>
          <p className="text-slate-300 leading-7 mb-8 text-sm">
            Sign in to access your pharmacy portal, manage wholesale procurement, or track fulfillment workflows across connected storefronts.
          </p>
          {[
            { icon: FaShieldAlt, title: "Isolated Tenant Security", desc: "Role-scoped session and account controls" },
            { icon: FaBoxOpen, title: "Real-Time Fulfillment", desc: "End-to-end order lifecycle visibility" },
            { icon: FaLayerGroup, title: platform.suite.manage.name, desc: platform.suite.manage.description },
          ].map(({ icon: Icon, title, desc }) => (
            <div key={title} className="flex items-start gap-3.5 mb-5">
              <div className="w-10 h-10 bg-white/10 border border-white/10 rounded-xl flex items-center justify-center flex-shrink-0">
                <Icon className="text-accent-bright text-sm" />
              </div>
              <div>
                <p className="font-semibold text-sm text-white">{title}</p>
                <p className="text-slate-300 text-xs mt-0.5">{desc}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Right panel ── */}
      <div className="flex-1 flex flex-col bg-slate-50">

        {/* Mobile top bar */}
        <div className="md:hidden flex items-center justify-between px-4 pt-5 pb-2">
          <Link to="/" className="flex items-center gap-1.5 text-slate-500 text-sm hover:text-primary transition-colors">
            <FaArrowLeft className="text-xs" /> Storefront
          </Link>
          <PlatformLogo size="xs" variant="dark" />
        </div>

        {/* Form area */}
        <div className="flex-1 flex items-center justify-center px-4 py-6 sm:px-8 sm:py-10">
          <div className="w-full max-w-sm">

            <div className="mb-5">
              <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 leading-tight">Sign In</h1>
              <p className="text-slate-500 text-sm mt-1">
                {tenant.isConfigured
                  ? `Access ${tenant.name} portal or pharmacy workspace`
                  : "Sign in as Pharmacy Staff or open a pharmacy storefront"}
              </p>
            </div>

            {/* Role mode toggle */}
            <div className="grid grid-cols-2 gap-1.5 bg-slate-200/70 p-1 rounded-xl mb-4">
              {[
                ["customer", "Buyer Account"],
                ["staff", "Pharmacy Staff"],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setAuthMode(id)}
                  className={`min-h-0 py-2 rounded-lg text-xs font-semibold transition-all ${
                    authMode === id
                      ? "bg-white text-primary shadow-saas-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {authMode === "customer" && !tenant.isConfigured && (
              <div className="mb-4 px-3.5 py-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
                <p className="leading-relaxed">
                  Select an active pharmacy storefront for buyer sign-in, or switch to{" "}
                  <strong>Pharmacy Staff</strong>.
                </p>
                {availableStores.length > 0 && (
                  <select
                    aria-label="Select pharmacy storefront"
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) refreshTenantConfig(e.target.value);
                    }}
                    className="input h-9 text-xs bg-white"
                  >
                    <option value="">Choose a pharmacy storefront...</option>
                    {availableStores.map((s) => (
                      <option key={s.slug} value={s.slug}>
                        {s.name} ({s.slug})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            <form
              onSubmit={handleSubmit}
              noValidate
              className="card px-5 py-6 sm:px-7 sm:py-8 space-y-5"
            >
              {/* Email */}
              <div>
                <label className="label">Email Address</label>
                <div className="relative">
                  <FaEnvelope className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 text-sm pointer-events-none" />
                  <input
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    value={form.email}
                    onChange={(e) => { setForm({ ...form, email: e.target.value }); if (errors.email) validateField("email", e.target.value); }}
                    onBlur={(e) => validateField("email", e.target.value)}
                    className={inputClass("email")}
                    placeholder="you@company.com"
                  />
                </div>
                <FieldError msg={errors.email} />
              </div>

              {/* Password */}
              <div>
                <label className="label">Password</label>
                <div className="relative">
                  <FaLock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 text-sm pointer-events-none" />
                  <input
                    type={showPw ? "text" : "password"}
                    autoComplete="current-password"
                    value={form.password}
                    onChange={(e) => { setForm({ ...form, password: e.target.value }); if (errors.password) validateField("password", e.target.value); }}
                    onBlur={(e) => validateField("password", e.target.value)}
                    className={`${inputClass("password")} pr-12`}
                    placeholder="Your password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((p) => !p)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-1.5"
                    aria-label={showPw ? "Hide password" : "Show password"}
                  >
                    {showPw ? <FaEyeSlash /> : <FaEye />}
                  </button>
                </div>
                <FieldError msg={errors.password} />
              </div>

              {/* Forgot */}
              <div className="text-right -mt-1">
                <Link
                  to={`/forgot-password${location.search || ""}`}
                  className="text-primary text-sm font-medium hover:underline"
                >
                  Forgot password?
                </Link>
              </div>

              {/* Submit */}
              <button
                type="submit"
                disabled={loading}
                className="btn-primary w-full h-12 text-base disabled:opacity-60"
              >
                {loading ? (
                  <span className="flex items-center justify-center gap-2">
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                    </svg>
                    Signing in...
                  </span>
                ) : "Sign In"}
              </button>
            </form>

            <p className="text-center text-sm text-gray-500 mt-5">
              Don't have an account?{" "}
              <Link to={`/register${location.search || ""}`} className="text-primary font-semibold hover:underline">Register here</Link>
            </p>
            {!tenant.isConfigured && (
              <p className="text-center text-xs text-slate-500 mt-3">
                Platform Operator?{" "}
                <Link to="/platform" className="text-secondary font-semibold hover:underline">
                  Open {platform.suite.control.name}
                </Link>
              </p>
            )}
            <p className="text-center mt-3 hidden md:block">
              <Link to={`/${location.search || ""}`} className="text-gray-400 text-xs hover:text-gray-600">← Back to Home</Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
