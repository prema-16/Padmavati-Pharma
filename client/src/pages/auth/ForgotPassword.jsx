import { useState } from "react";
import { Link } from "react-router-dom";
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
    if (!tenant.isConfigured) {
      toast.error("Open a pharmacy storefront (?store=<slug> or subdomain) to reset your password.");
      return;
    }
    const err = validateEmail(email);
    if (err) {
      setEmailErr(err);
      return;
    }
    setLoading(true);
    try {
      await api.post("/customer/auth/forgotpassword", { email });
      setSent(true);
      toast.success("Reset link sent to your email");
    } catch (err) {
      toast.error(err.response?.data?.message || "Something went wrong");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 p-4 sm:p-6">
      <div className="max-w-7xl w-full mx-auto">
        <Link to="/login" className="inline-flex items-center gap-1.5 text-slate-500 text-xs font-semibold hover:text-primary transition-colors">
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
              <Link to="/login" className="btn-primary w-full h-11">Back to Sign In</Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="bg-white border border-slate-200/90 rounded-xl shadow-saas-md p-6 sm:p-8 space-y-5">
              <div>
                <h1 className="text-xl font-bold text-slate-900">Reset your password</h1>
                <p className="text-slate-500 text-sm mt-1">Enter your registered email to receive recovery instructions.</p>
              </div>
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
