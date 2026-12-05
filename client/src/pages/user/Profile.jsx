import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
  FaUser,
  FaLock,
  FaSignOutAlt,
  FaArrowLeft,
  FaChevronRight,
  FaBox,
  FaShieldAlt,
  FaHeart,
} from "react-icons/fa";
import { updateProfile, performLogout, updateSessionToken } from "../../redux/slices/authSlice";
import api from "../../services/api";
import toast from "react-hot-toast";
import { useNavigate } from "react-router-dom";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";
import { useTenantBrand } from "../../context/TenantBrandContext";
import { INDIA_STATES } from "../../utils/constants";

export default function Profile() {
  useDocumentTitle("Profile", "store");
  const { platform, tenant } = useTenantBrand();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { user, loading } = useSelector((s) => s.auth);
  const [tab, setTab] = useState("home"); // home | edit | password
  const [form, setForm] = useState({
    name: user?.name || "",
    companyName: user?.companyName || "",
    phone: user?.phone || "",
    licenseNumber: user?.licenseNumber || "",
    address: {
      street: user?.address?.street || user?.addresses?.[0]?.street || "",
      city: user?.address?.city || user?.addresses?.[0]?.city || "",
      state: user?.address?.state || user?.addresses?.[0]?.state || "",
      zipCode: user?.address?.zipCode || user?.addresses?.[0]?.zipCode || "",
    },
  });
  const [pwForm, setPwForm] = useState({ currentPassword: "", newPassword: "", confirmNew: "" });
  const f = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const fa = (k) => (e) => setForm({ ...form, address: { ...form.address, [k]: e.target.value } });

  const handleProfile = async (e) => {
    e.preventDefault();
    const addrValues = [
      form.address.street?.trim(),
      form.address.city?.trim(),
      form.address.state?.trim(),
      form.address.zipCode?.trim(),
    ];
    const filledCount = addrValues.filter(Boolean).length;
    if (filledCount > 0 && filledCount < 4) {
      toast.error("Please complete all four delivery address fields (street, city, state, PIN).");
      return;
    }

    const res = await dispatch(updateProfile(form));
    if (res.meta.requestStatus === "fulfilled") {
      toast.success("Profile updated!");
      setTab("home");
    } else {
      toast.error(res.payload || "Update failed");
    }
  };

  const handlePassword = async (e) => {
    e.preventDefault();
    if (pwForm.newPassword !== pwForm.confirmNew) return toast.error("Passwords do not match");
    try {
      const res = await api.put("/customer/auth/changepassword", {
        currentPassword: pwForm.currentPassword,
        newPassword: pwForm.newPassword,
      });
      if (res.data?.token) {
        dispatch(updateSessionToken(res.data.token));
      }
      toast.success("Password changed!");
      setPwForm({ currentPassword: "", newPassword: "", confirmNew: "" });
      setTab("home");
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed");
    }
  };

  const storeEyebrow = tenant.isConfigured ? tenant.name : platform.suite.store.name;

  // ── Home screen ────────────────────────────────────────────
  if (tab === "home") {
    return (
      <div className="max-w-xl mx-auto px-4 sm:px-6 py-6 sm:py-10">
        {/* Executive Profile Card */}
        <div className="rounded-xl bg-primary-dark bg-architectural-grid text-white p-6 mb-5 border border-slate-800 shadow-saas-md flex items-center gap-4">
          <div className="w-16 h-16 bg-white/10 border border-white/15 rounded-xl flex items-center justify-center text-2xl font-bold flex-shrink-0">
            {user?.name?.charAt(0) || "P"}
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-accent-bright mb-0.5">
              {storeEyebrow}
            </p>
            <h2 className="font-bold text-xl leading-tight truncate">{user?.name}</h2>
            <p className="text-slate-300 text-xs sm:text-sm truncate mt-0.5">{user?.email}</p>
            {user?.companyName && (
              <p className="text-slate-400 text-xs mt-1 truncate">{user.companyName}</p>
            )}
          </div>
        </div>

        {/* Account Menu */}
        <div className="card overflow-hidden divide-y divide-slate-100">
          {[
            {
              icon: FaUser,
              label: "Edit Profile",
              sub: "Update contact info & delivery address",
              action: () => setTab("edit"),
              tone: "bg-primary-light text-primary border-primary/10",
            },
            {
              icon: FaBox,
              label: "My Orders",
              sub: "View & track submitted orders",
              action: () => navigate("/my-orders"),
              tone: "bg-secondary-light text-secondary-dark border-secondary/20",
            },
            {
              icon: FaHeart,
              label: "Saved Wishlist",
              sub: "Bookmarked items for quick re-ordering",
              action: () => navigate("/wishlist"),
              tone: "bg-red-50 text-red-600 border-red-200/60",
            },
            {
              icon: FaLock,
              label: "Change Password",
              sub: "Rotate account credentials",
              action: () => setTab("password"),
              tone: "bg-slate-100 text-slate-700 border-slate-200",
            },
          ].map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={item.action}
              className="w-full flex items-center gap-4 px-5 py-4 hover:bg-slate-50 transition-colors text-left"
            >
              <div className={`w-10 h-10 rounded-lg border flex items-center justify-center flex-shrink-0 ${item.tone}`}>
                <item.icon className="text-sm" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-sm text-slate-900">{item.label}</p>
                <p className="text-xs text-slate-500">{item.sub}</p>
              </div>
              <FaChevronRight className="text-slate-300 text-xs" />
            </button>
          ))}

          <button
            type="button"
            onClick={async () => {
              await dispatch(performLogout());
              navigate("/");
            }}
            className="w-full flex items-center gap-4 px-5 py-4 hover:bg-red-50/70 transition-colors text-left"
          >
            <div className="w-10 h-10 rounded-lg bg-red-50 border border-red-200/70 text-red-600 flex items-center justify-center flex-shrink-0">
              <FaSignOutAlt className="text-sm" />
            </div>
            <div className="flex-1">
              <p className="font-semibold text-sm text-red-600">Sign Out</p>
              <p className="text-xs text-slate-500">End current session on this browser</p>
            </div>
            <FaChevronRight className="text-slate-300 text-xs" />
          </button>
        </div>

        {/* License Info */}
        {user?.licenseNumber && (
          <div className="card mt-4 p-4 flex items-center gap-3.5 bg-slate-50/80">
            <div className="w-10 h-10 rounded-lg bg-secondary-light border border-secondary/20 text-secondary-dark flex items-center justify-center flex-shrink-0">
              <FaShieldAlt className="text-sm" />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Pharmacy Drug License
              </p>
              <p className="font-semibold text-sm text-slate-900 tabular-nums mt-0.5">
                {user.licenseNumber}
              </p>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── Edit Profile ───────────────────────────────────────────
  if (tab === "edit") {
    return (
      <div className="max-w-xl mx-auto px-4 sm:px-6 py-6 sm:py-10">
        <div className="mb-6">
          <button
            type="button"
            onClick={() => setTab("home")}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-primary mb-2 transition-colors min-h-0"
          >
            <FaArrowLeft className="text-[10px]" /> Back to Profile
          </button>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Edit Profile</h1>
        </div>

        <form onSubmit={handleProfile} className="space-y-4">
          <div className="card p-5 space-y-4">
            <h3 className="font-bold text-xs text-slate-500 uppercase tracking-wider">
              Account Identity
            </h3>
            <div>
              <label className="label">Full Name</label>
              <input value={form.name} onChange={f("name")} className="input" required />
            </div>
            <div>
              <label className="label">Email (read-only)</label>
              <input value={user?.email || ""} className="input bg-slate-50 text-slate-400" disabled />
            </div>
            <div>
              <label className="label">Phone</label>
              <input value={form.phone} onChange={f("phone")} className="input" placeholder="+91 XXXXXXXXXX" />
            </div>
            <div>
              <label className="label">Company / Pharmacy Name</label>
              <input value={form.companyName} onChange={f("companyName")} className="input" />
            </div>
            <div>
              <label className="label">Drug License Number</label>
              <input value={form.licenseNumber} onChange={f("licenseNumber")} className="input" />
            </div>
          </div>

          <div className="card p-5 space-y-4">
            <h3 className="font-bold text-xs text-slate-500 uppercase tracking-wider">
              Default Delivery Address
            </h3>
            <div>
              <label className="label">Street Address</label>
              <input
                value={form.address.street}
                onChange={fa("street")}
                className="input"
                placeholder="123 Medical Street"
              />
            </div>
            <div className="grid grid-cols-2 gap-3.5">
              <div>
                <label className="label">City</label>
                <input value={form.address.city} onChange={fa("city")} className="input" />
              </div>
              <div>
                <label className="label">PIN Code</label>
                <input value={form.address.zipCode} onChange={fa("zipCode")} className="input" />
              </div>
            </div>
            <div>
              <label className="label">State</label>
              <select value={form.address.state} onChange={fa("state")} className="input">
                <option value="">Select State</option>
                {INDIA_STATES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="btn-storefront w-full py-3.5 text-sm sm:text-base justify-center disabled:opacity-60"
          >
            {loading ? "Saving..." : "Save Changes"}
          </button>
        </form>
      </div>
    );
  }

  // ── Change Password ────────────────────────────────────────
  return (
    <div className="max-w-xl mx-auto px-4 sm:px-6 py-6 sm:py-10">
      <div className="mb-6">
        <button
          type="button"
          onClick={() => setTab("home")}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-primary mb-2 transition-colors min-h-0"
        >
          <FaArrowLeft className="text-[10px]" /> Back to Profile
        </button>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Change Password</h1>
      </div>

      <form onSubmit={handlePassword} className="card p-6 space-y-4">
        <div>
          <label className="label">Current Password</label>
          <input
            type="password"
            value={pwForm.currentPassword}
            onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
            className="input"
            required
          />
        </div>
        <div>
          <label className="label">New Password</label>
          <input
            type="password"
            value={pwForm.newPassword}
            onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
            className="input"
            required
            minLength="6"
          />
        </div>
        <div>
          <label className="label">Confirm New Password</label>
          <input
            type="password"
            value={pwForm.confirmNew}
            onChange={(e) => setPwForm({ ...pwForm, confirmNew: e.target.value })}
            className="input"
            required
          />
        </div>
        <button type="submit" className="btn-storefront w-full py-3.5 text-sm sm:text-base justify-center">
          Update Password
        </button>
      </form>
    </div>
  );
}
