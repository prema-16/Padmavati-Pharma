import { useState, useEffect } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import axios from "axios";
import {
  FaLock,
  FaEye,
  FaEyeSlash,
  FaCheckCircle,
  FaExclamationCircle,
  FaStore,
  FaArrowRight,
  FaShieldAlt,
} from "react-icons/fa";
import toast from "react-hot-toast";
import { BASE_URL } from "../../services/api";
import PlatformLogo from "../../components/brand/PlatformLogo";
import Spinner from "../../components/common/Spinner";
import { useTenantBrand } from "../../context/TenantBrandContext";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";

export default function ActivateOwner() {
  useDocumentTitle("Activate Pharmacy Owner", "manage");
  const { token } = useParams();
  const navigate = useNavigate();
  const { platform } = useTenantBrand();

  const [checking, setChecking] = useState(true);
  const [tokenValid, setTokenValid] = useState(false);
  const [tokenError, setTokenError] = useState("");
  const [ownerInfo, setOwnerInfo] = useState(null);
  const [stores, setStores] = useState([]);

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [activated, setActivated] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});

  useEffect(() => {
    let cancelled = false;
    setChecking(true);
    setTokenError("");

    axios
      .get(`${BASE_URL}/staff/auth/activate/${encodeURIComponent(token || "")}`, {
        timeout: 12000,
      })
      .then((res) => {
        if (cancelled) return;
        setTokenValid(true);
        setOwnerInfo(res.data?.owner || null);
        setStores(res.data?.stores || []);
      })
      .catch((err) => {
        if (cancelled) return;
        setTokenValid(false);
        setTokenError(
          err.response?.data?.message || "This owner activation link is invalid or has expired."
        );
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  const validate = () => {
    const errs = {};
    if (!password || password.length < 8) {
      errs.password = "Password must be at least 8 characters.";
    } else if (!/^(?=.*[A-Za-z])(?=.*\d).+$/.test(password)) {
      errs.password = "Password must include at least one letter and one number.";
    }
    if (!confirm || confirm !== password) {
      errs.confirm = "Passwords do not match.";
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validate()) return;

    setSubmitting(true);
    try {
      const res = await axios.put(
        `${BASE_URL}/staff/auth/activate/${encodeURIComponent(token || "")}`,
        { password },
        { timeout: 15000 }
      );
      setStores(res.data?.stores || stores);
      setActivated(true);
      toast.success("Owner account activated! You can now sign in.");
    } catch (err) {
      toast.error(err.response?.data?.message || "Activation failed or link already used.");
      if (err.response?.status === 400) {
        setTokenError(err.response?.data?.message || "Invalid or expired activation link.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const primarySlug = stores[0]?.slug || "";

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md">
        <div className="flex justify-center mb-7">
          <PlatformLogo size="md" variant="dark" suiteProduct="manage" showTagline={true} />
        </div>

        {checking ? (
          <div className="card p-10 text-center">
            <Spinner size="md" label="Verifying owner activation link..." />
          </div>
        ) : activated ? (
          <div className="card p-8 text-center">
            <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-secondary-light border border-secondary/20 flex items-center justify-center">
              <FaCheckCircle className="text-3xl text-secondary" />
            </div>
            <h1 className="text-2xl font-bold text-slate-900 mb-2">Workspace Activated</h1>
            <p className="text-sm text-slate-500 leading-relaxed mb-6">
              Your owner credentials for{" "}
              <strong className="text-slate-800">{ownerInfo?.email}</strong> are active. Sign in as{" "}
              <strong>Pharmacy Staff</strong> to configure your branding and start adding products.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <button
                type="button"
                onClick={() =>
                  navigate(primarySlug ? `/login?store=${encodeURIComponent(primarySlug)}` : "/login")
                }
                className="btn-primary justify-center"
              >
                Sign In to {platform.suite.manage.shortName} <FaArrowRight className="text-xs" />
              </button>
              {primarySlug && (
                <Link to={`/?store=${encodeURIComponent(primarySlug)}`} className="btn-outline justify-center">
                  <FaStore className="text-xs" /> View Storefront
                </Link>
              )}
            </div>
          </div>
        ) : !tokenValid ? (
          <div className="card p-8 text-center">
            <div className="w-12 h-12 mx-auto mb-4 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center text-red-600">
              <FaExclamationCircle className="text-xl" />
            </div>
            <h1 className="text-xl font-bold text-slate-900 mb-2">Activation Link Unavailable</h1>
            <p className="text-sm text-slate-500 leading-relaxed mb-6">{tokenError}</p>
            <p className="text-xs text-slate-400 mb-6">
              Ask your {platform.name} Super Admin to issue a new activation link from {platform.suite.control.name}.
            </p>
            <Link to="/login" className="btn-outline justify-center">
              Return to Sign In
            </Link>
          </div>
        ) : (
          <div className="card p-7 sm:p-8">
            <div className="mb-6">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-secondary-dark bg-secondary-light border border-secondary/20 px-2.5 py-0.5 rounded-md mb-2.5">
                <FaShieldAlt className="text-[10px]" /> Owner Activation
              </span>
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                Set Your Owner Password
              </h1>
              <p className="text-sm text-slate-500 mt-1">
                Activating <strong className="text-slate-700">{ownerInfo?.name}</strong> ({ownerInfo?.email})
              </p>
              {stores.length > 0 && (
                <div className="mt-3 p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-600 space-y-1">
                  {stores.map((s) => (
                    <div key={s.slug} className="flex items-center justify-between">
                      <span className="font-semibold text-slate-800">{s.name}</span>
                      <span className="font-mono text-[11px] text-slate-500">{s.slug}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <div>
                <label className="label">New Password</label>
                <div className="relative">
                  <FaLock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none" />
                  <input
                    type={showPwd ? "text" : "password"}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: "" }));
                    }}
                    placeholder="At least 8 characters with letters & numbers"
                    className={`input pl-10 pr-12 h-11 ${fieldErrors.password ? "border-red-400" : ""}`}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((p) => !p)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1.5 min-h-0"
                    aria-label={showPwd ? "Hide password" : "Show password"}
                  >
                    {showPwd ? <FaEyeSlash /> : <FaEye />}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p className="text-xs text-red-600 mt-1 font-medium">{fieldErrors.password}</p>
                )}
              </div>

              <div>
                <label className="label">Confirm Password</label>
                <div className="relative">
                  <FaLock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none" />
                  <input
                    type="password"
                    value={confirm}
                    onChange={(e) => {
                      setConfirm(e.target.value);
                      if (fieldErrors.confirm) setFieldErrors((p) => ({ ...p, confirm: "" }));
                    }}
                    placeholder="Repeat your new password"
                    className={`input pl-10 h-11 ${fieldErrors.confirm ? "border-red-400" : ""}`}
                    required
                  />
                </div>
                {fieldErrors.confirm && (
                  <p className="text-xs text-red-600 mt-1 font-medium">{fieldErrors.confirm}</p>
                )}
              </div>

              <button type="submit" disabled={submitting} className="btn-primary w-full h-11 justify-center">
                {submitting ? "Activating Account..." : "Activate Owner Account"}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
