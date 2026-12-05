import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { FaEnvelope, FaExclamationCircle, FaCheckCircle, FaArrowLeft } from "react-icons/fa";
import api from "../../services/api";
import toast from "react-hot-toast";
import PlatformLogo from "../../components/brand/PlatformLogo";
import { useTenantBrand } from "../../context/TenantBrandContext";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";

function FieldError({ msg }) {
  if (!msg) return null;
  return (
    <div className="flex items-center gap-1.5 mt-1.5 px-3 py-1.5 bg-red-50 border border-red-200 rounded-lg">
      <FaExclamationCircle className="text-red-500 text-xs flex-shrink-0" />
      <p className="text-xs text-red-600 font-medium">{msg}</p>
    </div>
  );
}

export default function ForgotPassword() {
  useDocumentTitle("Forgot Password", "platform");
  const { tenant } = useTenantBrand();
  const location = useLocation();
  const [accountType, setAccountType] = useState("customer");
  const [email, setEmail] = useState("");
  const [emailErr, setEmailErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const validateEmail = (val) => {
    if (!val.trim()) return "Email address is required.";
    if (!/\S+@\S+\.\S+/.test(val)) return "Please enter a valid email address.";
    return "";
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (accountType === "customer" && !tenant.isConfigured) {
      toast.error("Open a pharmacy storefront (?store=<slug> or subdomain) to reset a buyer password.");
      return;
    }
    const err = validateEmail(email);
    if (err) {
      setEmailErr(err);
      return;
    }
    setLoading(true);
    try {
      const endpoint =
        accountType === "staff" ? "/staff/auth/forgotpassword" : "/customer/auth/forgotpassword";
      await api.post(endpoint, { email });
      setSent(true);
      toast.success("If the account exists, a reset link has been sent");
    } catch (errRes) {
      toast.error(errRes.response?.data?.message || "Could not send password reset instructions");
    } finally {
      setLoading(false);
    }
  };

  const backToLogin = `/login${location.search || ""}`;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 p-4 sm:p-6">
      <div className="max-w-7xl w-full mx-auto">
        <Link to={backToLogin} className="inline-flex items-center gap-1.5 text-slate-500 text-xs font-semibold hover:text-primary transition-colors">
          <FaArrowLeft className="text-[10px]" /> Back to Sign In
        </Link>
      </div>

      <div className="flex-1 flex items-center justify-center py-8">
        <div className="w-full max-w-md">
          <div className="flex justify-center mb-7">
            <PlatformLogo size="md" variant="dark" showTagline={true} />
          </div>

          {sent ? (
            <div className="bg-white border border-slate-200 rounded-xl shadow-saas-md p-8 text-center">
              <div className="w-12 h-12 mx-auto mb-4 rounded-xl bg-secondary-light border border-secondary/20 flex items-center justify-center">
                <FaCheckCircle className="text-2xl text-secondary" />
              </div>
              <h1 className="font-bold text-slate-900 text-xl mb-2">Check your email</h1>
              <p className="text-slate-500 text-sm mb-6 leading-relaxed">
                If an account exists for <strong className="text-slate-700">{email}</strong>, a password recovery link has been dispatched.
              </p>
              <Link to={backToLogin} className="btn-primary w-full h-11">Back to Sign In</Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="bg-white border border-slate-200/90 rounded-xl shadow-saas-md p-6 sm:p-8 space-y-5">
              <div>
                <h1 className="text-xl font-bold text-slate-900">Reset your password</h1>
                <p className="text-slate-500 text-sm mt-1">Select your account type and enter your registered email.</p>
              </div>

              <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl">
                {[
                  ["customer", "Buyer Account"],
                  ["staff", "Pharmacy Staff"],
                ].map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setAccountType(id)}
                    className={`min-h-0 py-2 rounded-lg text-xs font-semibold transition-all ${
                      accountType === id ? "bg-white text-primary shadow-xs" : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {accountType === "customer" && !tenant.isConfigured && (
                <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  Buyer recovery requires an active pharmacy storefront (<span className="font-mono">?store=&lt;slug&gt;</span> or subdomain).
                </div>
              )}

              <div>
                <label className="label">Email Address</label>
                <div className="relative">
                  <FaEnvelope className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none" />
                  <input
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (emailErr) setEmailErr(validateEmail(e.target.value));
                    }}
                    onBlur={(e) => setEmailErr(validateEmail(e.target.value))}
                    className={`input pl-10 h-11 text-sm ${emailErr ? "border-red-400 bg-red-50/30" : ""}`}
                    placeholder="you@company.com"
                  />
                </div>
                <FieldError msg={emailErr} />
              </div>
              <button type="submit" disabled={loading} className="btn-primary w-full h-11 text-sm disabled:opacity-60">
                {loading ? "Sending..." : "Send Reset Link"}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
