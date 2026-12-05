import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import axios from "axios";
import {
  FaStore, FaShieldAlt, FaUsers, FaCheckCircle, FaPauseCircle,
  FaSignOutAlt, FaEnvelope, FaLock, FaEye, FaEyeSlash,
  FaArrowLeft, FaPalette, FaUserCheck, FaUndo, FaPlus,
  FaSearch, FaTimes, FaPaperPlane, FaChevronLeft, FaChevronRight,
  FaBan, FaPlay, FaGlobe, FaHistory, FaArchive, FaClock,
} from "react-icons/fa";
import toast from "react-hot-toast";
import { BASE_URL } from "../../services/api";
import PlatformLogo from "../../components/brand/PlatformLogo";
import Spinner from "../../components/common/Spinner";
import EmptyState from "../../components/common/EmptyState";
import ConfirmDialog from "../../components/common/ConfirmDialog";
import PageHeader from "../../components/ui/PageHeader";
import StatCard from "../../components/ui/StatCard";
import StatusBadge from "../../components/ui/StatusBadge";
import { useTenantBrand } from "../../context/TenantBrandContext";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";

const PLATFORM_TOKEN_KEY = "veyora_platform_token";
const PLATFORM_USER_KEY = "veyora_platform_user";

function readStoredPlatformAuth() {
  try {
    const token = localStorage.getItem(PLATFORM_TOKEN_KEY) || "";
    const userRaw = localStorage.getItem(PLATFORM_USER_KEY);
    return { token, user: userRaw ? JSON.parse(userRaw) : null };
  } catch {
    return { token: "", user: null };
  }
}

function makeClientIdempotencyKey() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return `onboard-${crypto.randomUUID()}`;
  }
  return `onboard-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function slugifyName(name) {
  return String(name || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
}

const EMPTY_ONBOARD_FORM = {
  name: "",
  slug: "",
  drugLicenseNumber: "",
  legalBusinessName: "",
  gstin: "",
  ownerName: "",
  ownerEmail: "",
  phone: "",
  status: "active",
  address: {
    street: "",
    city: "",
    state: "",
    zipCode: "",
    country: "India",
  },
};

export default function PlatformControl() {
  useDocumentTitle("Governance Console", "control");
  const { platform, tenant, setTenantConfig, resetTenantConfig } = useTenantBrand();

  const initialAuth = readStoredPlatformAuth();
  const [token, setToken] = useState(initialAuth.token);
  const [adminUser, setAdminUser] = useState(initialAuth.user);

  const [form, setForm] = useState({ email: "", password: "" });
  const [showPw, setShowPw] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);

  const [metrics, setMetrics] = useState(null);
  const [stores, setStores] = useState([]);
  const [totalStoresCount, setTotalStoresCount] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState("");

  // Onboard modal state
  const [showOnboard, setShowOnboard] = useState(false);
  const [onboardForm, setOnboardForm] = useState(EMPTY_ONBOARD_FORM);
  const [slugTouched, setSlugTouched] = useState(false);
  const [onboardKey, setOnboardKey] = useState(() => makeClientIdempotencyKey());
  const [onboarding, setOnboarding] = useState(false);

  // Store details inspector modal state
  const [detailStoreId, setDetailStoreId] = useState(null);
  const [detailData, setDetailData] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [statusBusyId, setStatusBusyId] = useState("");
  const [resendBusy, setResendBusy] = useState(false);
  const [domainInput, setDomainInput] = useState("");
  const [domainVerified, setDomainVerified] = useState(false);
  const [domainSaving, setDomainSaving] = useState(false);
  const [archiveConfirmStore, setArchiveConfirmStore] = useState(null);

  // Platform console tab & audit logs
  const [activeTab, setActiveTab] = useState("tenants"); // tenants | audit
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotalPages, setAuditTotalPages] = useState(1);
  const [auditActionFilter, setAuditActionFilter] = useState("");
  const [auditLoading, setAuditLoading] = useState(false);

  const handleSignOut = useCallback(() => {
    setToken("");
    setAdminUser(null);
    setMetrics(null);
    setStores([]);
    setAuditLogs([]);
    resetTenantConfig();
    localStorage.removeItem(PLATFORM_TOKEN_KEY);
    localStorage.removeItem(PLATFORM_USER_KEY);
  }, [resetTenantConfig]);

  const handlePlatformAuthError = useCallback(
    (err, fallbackMsg) => {
      if (err.response?.status === 401 || err.response?.status === 403) {
        handleSignOut();
        toast.error("Platform session expired. Please sign in again.");
        return true;
      }
      const msg =
        err.response?.data?.errors?.[0]?.message ||
        err.response?.data?.message ||
        fallbackMsg;
      if (msg) toast.error(msg);
      return false;
    },
    [handleSignOut]
  );

  const loadConsoleData = useCallback(
    async (activeToken, activePage = page, activeSearch = searchQuery, activeStatus = statusFilter) => {
      if (!activeToken) return;
      setDataLoading(true);
      setDataError("");
      try {
        const headers = { Authorization: `Bearer ${activeToken}` };
        const params = new URLSearchParams({
          page: String(activePage),
          limit: "10",
        });
        if (activeSearch) params.set("search", activeSearch);
        if (activeStatus) params.set("status", activeStatus);

        const [metricsRes, storesRes] = await Promise.all([
          axios.get(`${BASE_URL}/platform/metrics`, { headers, timeout: 15000 }),
          axios.get(`${BASE_URL}/platform/stores?${params.toString()}`, { headers, timeout: 15000 }),
        ]);
        setMetrics(metricsRes.data?.metrics || null);
        setStores(storesRes.data?.stores || []);
        setTotalStoresCount(storesRes.data?.total ?? 0);
        setTotalPages(storesRes.data?.totalPages ?? 1);
      } catch (err) {
        if (err.response?.status === 401 || err.response?.status === 403) {
          handleSignOut();
          toast.error("Platform session expired. Please sign in again.");
        } else {
          setDataError(err.response?.data?.message || "Unable to load platform telemetry.");
        }
      } finally {
        setDataLoading(false);
      }
    },
    [handleSignOut, page, searchQuery, statusFilter]
  );

  const loadAuditLogs = useCallback(
    async (activeToken, targetPage = auditPage, actionFilter = auditActionFilter) => {
      if (!activeToken) return;
      setAuditLoading(true);
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          limit: "15",
        });
        if (actionFilter) params.set("action", actionFilter);
        const res = await axios.get(`${BASE_URL}/platform/audit-logs?${params.toString()}`, {
          headers: { Authorization: `Bearer ${activeToken}` },
          timeout: 15000,
        });
        setAuditLogs(res.data?.logs || res.data?.auditLogs || []);
        setAuditTotalPages(res.data?.totalPages ?? 1);
      } catch (err) {
        handlePlatformAuthError(err, "Unable to load platform audit logs.");
      } finally {
        setAuditLoading(false);
      }
    },
    [auditActionFilter, auditPage, handlePlatformAuthError]
  );

  useEffect(() => {
    if (token) {
      loadConsoleData(token, page, searchQuery, statusFilter);
    }
  }, [token, page, searchQuery, statusFilter, loadConsoleData]);

  useEffect(() => {
    if (token && activeTab === "audit") {
      loadAuditLogs(token, auditPage, auditActionFilter);
    }
  }, [token, activeTab, auditPage, auditActionFilter, loadAuditLogs]);

  const openStoreInspector = async (storeId) => {
    setDetailStoreId(storeId);
    setDetailData(null);
    setDetailLoading(true);
    try {
      const res = await axios.get(`${BASE_URL}/platform/stores/${storeId}`, {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 15000,
      });
      setDetailData(res.data || null);
      setDomainInput(res.data?.store?.customDomain?.domain || "");
      setDomainVerified(Boolean(res.data?.store?.customDomain?.isVerified));
    } catch (err) {
      handlePlatformAuthError(err, "Failed to load pharmacy details");
      setDetailStoreId(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleStatusChange = async (store, nextStatus) => {
    setStatusBusyId(store._id);
    try {
      await axios.put(
        `${BASE_URL}/platform/stores/${store._id}/status`,
        { status: nextStatus },
        {
          headers: { Authorization: `Bearer ${token}` },
          timeout: 15000,
        }
      );
      toast.success(`${store.name} marked ${nextStatus.replace("_", " ")}`);
      await loadConsoleData(token, page, searchQuery, statusFilter);
      if (detailStoreId === store._id) {
        await openStoreInspector(store._id);
      }
    } catch (err) {
      handlePlatformAuthError(err, "Status update failed");
    } finally {
      setStatusBusyId("");
    }
  };

  const handleSaveDomain = async (e) => {
    e.preventDefault();
    if (!detailData?.store?._id) return;
    setDomainSaving(true);
    try {
      const cleanDomain = domainInput.trim().toLowerCase();
      await axios.put(
        `${BASE_URL}/platform/stores/${detailData.store._id}/domain`,
        { domain: cleanDomain, isVerified: cleanDomain ? domainVerified : false },
        {
          headers: { Authorization: `Bearer ${token}` },
          timeout: 15000,
        }
      );
      toast.success(cleanDomain ? "Custom domain updated" : "Custom domain cleared");
      await openStoreInspector(detailData.store._id);
      await loadConsoleData(token, page, searchQuery, statusFilter);
    } catch (err) {
      handlePlatformAuthError(err, "Failed to update custom domain");
    } finally {
      setDomainSaving(false);
    }
  };

  const handleResendActivation = async (storeId) => {
    setResendBusy(true);
    try {
      const res = await axios.post(
        `${BASE_URL}/platform/stores/${storeId}/resend-activation`,
        {},
        {
          headers: { Authorization: `Bearer ${token}` },
          timeout: 15000,
        }
      );
      toast.success(
        res.data?.activationEmailSent
          ? "Owner activation email dispatched."
          : "New activation token minted (check SMTP settings if email was not delivered)."
      );
      await openStoreInspector(storeId);
    } catch (err) {
      handlePlatformAuthError(err, "Could not re-issue activation link");
    } finally {
      setResendBusy(false);
    }
  };

  const handleCreatePharmacy = async (e) => {
    e.preventDefault();
    const cleanSlug = onboardForm.slug.trim().toLowerCase();
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(cleanSlug) || cleanSlug.length < 3) {
      toast.error("Slug must be 3+ chars of lowercase letters, numbers, and single hyphens.");
      return;
    }
    setOnboarding(true);
    try {
      const body = {
        name: onboardForm.name.trim(),
        slug: cleanSlug,
        drugLicenseNumber: onboardForm.drugLicenseNumber.trim(),
        legalBusinessName: onboardForm.legalBusinessName.trim() || undefined,
        gstin: onboardForm.gstin.trim() || undefined,
        ownerName: onboardForm.ownerName.trim() || undefined,
        ownerEmail: onboardForm.ownerEmail.trim().toLowerCase(),
        status: onboardForm.status,
        contact: {
          email: onboardForm.ownerEmail.trim().toLowerCase(),
          phone: onboardForm.phone.trim() || "0000000000",
        },
        address: {
          street: onboardForm.address.street.trim() || "Main Street",
          city: onboardForm.address.city.trim() || "Mumbai",
          state: onboardForm.address.state.trim() || "Maharashtra",
          zipCode: onboardForm.address.zipCode.trim() || "400001",
          country: onboardForm.address.country.trim() || "India",
        },
      };

      const res = await axios.post(`${BASE_URL}/platform/stores`, body, {
        headers: {
          Authorization: `Bearer ${token}`,
          "Idempotency-Key": onboardKey,
        },
        timeout: 20000,
      });

      toast.success(
        res.data?.activationEmailSent
          ? `Onboarded ${res.data.store?.name} & sent owner activation email`
          : `Onboarded ${res.data?.store?.name || "pharmacy"} cleanly`
      );
      setShowOnboard(false);
      setOnboardForm(EMPTY_ONBOARD_FORM);
      setSlugTouched(false);
      setOnboardKey(makeClientIdempotencyKey());
      setPage(1);
      await loadConsoleData(token, 1, searchQuery, statusFilter);
    } catch (err) {
      if (!handlePlatformAuthError(err, "Could not onboard pharmacy")) {
        if (err.response?.status && err.response.status >= 400 && err.response.status < 500 && err.response.status !== 409) {
          setOnboardKey(makeClientIdempotencyKey());
        }
      }
    } finally {
      setOnboarding(false);
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    if (!form.email.trim() || !form.password) {
      toast.error("Enter platform administrator credentials.");
      return;
    }
    setAuthLoading(true);
    try {
      const res = await axios.post(`${BASE_URL}/platform/auth/login`, form, { timeout: 15000 });
      const nextToken = res.data?.token;
      const nextUser = res.data?.user;
      if (nextToken) {
        localStorage.setItem(PLATFORM_TOKEN_KEY, nextToken);
        localStorage.setItem(PLATFORM_USER_KEY, JSON.stringify(nextUser || {}));
        setToken(nextToken);
        setAdminUser(nextUser);
        toast.success(`Signed in to ${platform.suite.control.name}`);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || "Platform authentication failed");
    } finally {
      setAuthLoading(false);
    }
  };

  if (!token) {
    return (
      <div className="min-h-screen flex flex-col md:grid md:grid-cols-2 bg-slate-50">
        <div className="hidden md:flex bg-primary-dark bg-architectural-grid items-center justify-center p-12 text-white relative overflow-hidden border-r border-slate-800">
          <div className="max-w-md relative">
            <div className="mb-8">
              <PlatformLogo size="lg" variant="light" suiteProduct="control" showTagline={true} />
            </div>
            <h2 className="text-3xl font-bold mb-3 tracking-tight">
              Central Platform Governance
            </h2>
            <p className="text-slate-300 text-sm leading-7 mb-8">
              {platform.suite.control.description} Connected pharmacies keep autonomous storefronts while {platform.name} oversees operational stability cleanly.
            </p>
            <div className="space-y-4">
              {[
                {
                  icon: FaStore,
                  title: "Clean Multi-Tenant Onboarding",
                  desc: "Provision independent pharmacies with empty catalogs and cryptographic owner activation.",
                },
                {
                  icon: FaPalette,
                  title: "Independent Tenant Branding",
                  desc: "Each pharmacy retains its own name, logo, colors, and contact details.",
                },
                {
                  icon: FaShieldAlt,
                  title: "Isolated Super-Admin Session",
                  desc: "Scoped platform governance separate from pharmacy buyer logins.",
                },
              ].map(({ icon: Icon, title, desc }) => (
                <div key={title} className="flex items-start gap-3.5">
                  <div className="w-10 h-10 bg-white/10 border border-white/10 rounded-lg flex items-center justify-center flex-shrink-0">
                    <Icon className="text-accent-bright text-sm" />
                  </div>
                  <div>
                    <p className="font-semibold text-sm">{title}</p>
                    <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">{desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex-1 flex flex-col">
          <div className="flex items-center justify-between px-4 sm:px-8 pt-6 pb-2">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-slate-500 text-sm font-medium hover:text-primary transition-colors min-h-0"
            >
              <FaArrowLeft className="text-xs" /> Storefront
            </Link>
            <div className="md:hidden">
              <PlatformLogo size="xs" variant="dark" suiteProduct="control" />
            </div>
          </div>

          <div className="flex-1 flex items-center justify-center px-4 py-8 sm:px-8">
            <div className="w-full max-w-sm">
              <div className="mb-6">
                <span className="inline-block text-[11px] font-bold uppercase tracking-wider text-secondary-dark bg-secondary-light border border-secondary/20 px-2.5 py-0.5 rounded-md mb-2.5">
                  {platform.suite.control.name}
                </span>
                <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
                  Super-Admin Sign In
                </h1>
                <p className="text-slate-500 text-sm mt-1">
                  Authenticate to onboard pharmacies and manage platform governance
                </p>
              </div>

              <form onSubmit={handleLogin} className="card px-6 py-7 space-y-5">
                <div>
                  <label className="label">Administrator Email</label>
                  <div className="relative">
                    <FaEnvelope className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none" />
                    <input
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      className="input pl-10 h-11"
                      placeholder="admin@organization.com"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="label">Password</label>
                  <div className="relative">
                    <FaLock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none" />
                    <input
                      type={showPw ? "text" : "password"}
                      value={form.password}
                      onChange={(e) => setForm({ ...form, password: e.target.value })}
                      className="input pl-10 pr-12 h-11"
                      placeholder="Enter platform password"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPw((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1.5 min-h-0"
                      aria-label={showPw ? "Hide password" : "Show password"}
                    >
                      {showPw ? <FaEyeSlash /> : <FaEye />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={authLoading}
                  className="btn-primary w-full h-11 text-sm sm:text-base disabled:opacity-60"
                >
                  {authLoading ? "Verifying..." : `Open ${platform.suite.control.shortName} Console`}
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-primary-dark text-white border-b border-slate-800 sticky top-0 z-30 shadow-saas-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <PlatformLogo size="sm" variant="light" suiteProduct="control" />
          </div>
          <div className="flex items-center gap-3 flex-shrink-0">
            <Link
              to={tenant.isConfigured && tenant.slug ? `/?store=${encodeURIComponent(tenant.slug)}` : "/"}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 min-h-0 rounded-lg bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold text-white transition-colors"
            >
              <FaStore className="text-accent-bright" /> Open {platform.suite.store.shortName}
            </Link>
            <div className="hidden md:flex items-center gap-2 text-xs text-slate-300 px-2">
              <span className="w-2 h-2 rounded-full bg-accent-bright" />
              <span className="truncate max-w-[160px]">{adminUser?.email || "Super Admin"}</span>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-0 rounded-lg bg-white/10 hover:bg-red-500/20 border border-white/10 text-xs font-semibold text-white transition-colors"
            >
              <FaSignOutAlt /> Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <PageHeader
          eyebrow={platform.name}
          title={platform.suite.control.name}
          subtitle={platform.tagline}
          actions={
            <div className="flex flex-wrap items-center gap-2.5">
              {tenant.isConfigured && (
                <div className="flex items-center gap-2 bg-secondary-light border border-secondary/20 px-3.5 py-2 rounded-lg">
                  <span className="text-xs font-semibold text-secondary-dark">
                    Preview: <strong>{tenant.name}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={resetTenantConfig}
                    className="text-xs font-bold text-primary hover:underline inline-flex items-center gap-1 min-h-0"
                  >
                    <FaUndo className="text-[10px]" /> Reset
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  setOnboardForm(EMPTY_ONBOARD_FORM);
                  setSlugTouched(false);
                  setOnboardKey(makeClientIdempotencyKey());
                  setShowOnboard(true);
                }}
                className="btn-primary text-xs sm:text-sm"
              >
                <FaPlus /> Onboard Pharmacy
              </button>
            </div>
          }
        />

        {dataLoading ? (
          <Spinner size="lg" label={`Loading ${platform.suite.control.name} telemetry...`} />
        ) : dataError ? (
          <EmptyState
            icon={FaShieldAlt}
            suiteTag={platform.suite.control.name}
            title="Telemetry Unavailable"
            description={dataError}
            action={
              <button
                type="button"
                onClick={() => loadConsoleData(token, page, searchQuery, statusFilter)}
                className="btn-primary"
              >
                Retry
              </button>
            }
          />
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 mb-6">
              <StatCard icon={FaStore} label="Total Pharmacies" value={metrics?.totalStores ?? 0} tone="navy" />
              <StatCard icon={FaCheckCircle} label="Active Tenants" value={metrics?.activeStores ?? 0} tone="teal" />
              <StatCard icon={FaClock} label="Pending" value={metrics?.pendingStores ?? 0} tone="amber" />
              <StatCard icon={FaPauseCircle} label="Suspended" value={metrics?.suspendedStores ?? 0} tone="amber" />
              <StatCard icon={FaUsers} label="Staff & Owners" value={metrics?.totalUsers ?? 0} tone="navy" />
              <StatCard icon={FaUserCheck} label="Buyer Accounts" value={metrics?.totalCustomers ?? 0} tone="teal" />
            </div>

            <div className="flex gap-2 mb-5">
              <button
                type="button"
                onClick={() => setActiveTab("tenants")}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold min-h-0 transition-all ${activeTab === "tenants"
                    ? "bg-primary text-white shadow-xs"
                    : "bg-white border border-slate-200 text-slate-600 hover:border-primary"
                  }`}
              >
                <FaStore /> Pharmacy Tenants ({totalStoresCount})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("audit")}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold min-h-0 transition-all ${activeTab === "audit"
                    ? "bg-primary text-white shadow-xs"
                    : "bg-white border border-slate-200 text-slate-600 hover:border-primary"
                  }`}
              >
                <FaHistory /> Platform Audit Logs
              </button>
            </div>

            {activeTab === "audit" ? (
              <div className="card overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-bold text-slate-900">Platform Governance Audit Log</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Immutable record of tenant onboarding, status transitions, domain changes, and activations.
                    </p>
                  </div>
                  <select
                    value={auditActionFilter}
                    onChange={(e) => {
                      setAuditPage(1);
                      setAuditActionFilter(e.target.value);
                    }}
                    className="input h-9 text-xs w-52"
                  >
                    <option value="">All Actions</option>
                    <option value="STORE_ONBOARDED">STORE_ONBOARDED</option>
                    <option value="STORE_ACTIVATED">STORE_ACTIVATED</option>
                    <option value="STORE_SUSPENDED">STORE_SUSPENDED</option>
                    <option value="STORE_REACTIVATED">STORE_REACTIVATED</option>
                    <option value="STORE_ARCHIVED">STORE_ARCHIVED</option>
                    <option value="STORE_STATUS_CHANGED">STORE_STATUS_CHANGED</option>
                    <option value="STORE_DOMAIN_UPDATED">STORE_DOMAIN_UPDATED</option>
                    <option value="OWNER_ACTIVATION_SENT">OWNER_ACTIVATION_SENT</option>
                    <option value="OWNER_ACTIVATED">OWNER_ACTIVATED</option>
                  </select>
                </div>

                {auditLoading ? (
                  <div className="p-8"><Spinner size="md" label="Loading audit trail..." /></div>
                ) : auditLogs.length === 0 ? (
                  <EmptyState
                    icon={FaHistory}
                    suiteTag={platform.suite.control.name}
                    title="No audit events found"
                    description="Governance actions recorded by Super Admins and tenant owners appear here."
                  />
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="saas-table-head">
                          <tr>
                            <th className="px-5 py-3 text-left">Action</th>
                            <th className="px-5 py-3 text-left">Target Store</th>
                            <th className="px-5 py-3 text-left">Actor</th>
                            <th className="px-5 py-3 text-right">Timestamp</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {auditLogs.map((log) => (
                            <tr key={log._id} className="hover:bg-slate-50/80">
                              <td className="px-5 py-3 font-mono font-semibold text-primary">{log.action}</td>
                              <td className="px-5 py-3 text-slate-700">
                                {log.targetStore?.name || log.targetStore?.slug || "Platform"}
                              </td>
                              <td className="px-5 py-3 text-slate-500">
                                {log.actor?.email || log.actorRole || "system"}
                              </td>
                              <td className="px-5 py-3 text-right text-slate-400 tabular-nums">
                                {new Date(log.createdAt).toLocaleString("en-IN")}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {auditTotalPages > 1 && (
                      <div className="px-6 py-3.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                        <span>Page {auditPage} of {auditTotalPages}</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={auditPage <= 1}
                            onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                            className="btn-outline px-3 py-1.5 min-h-0 text-xs disabled:opacity-40"
                          >
                            <FaChevronLeft /> Prev
                          </button>
                          <button
                            type="button"
                            disabled={auditPage >= auditTotalPages}
                            onClick={() => setAuditPage((p) => Math.min(auditTotalPages, p + 1))}
                            className="btn-outline px-3 py-1.5 min-h-0 text-xs disabled:opacity-40"
                          >
                            Next <FaChevronRight />
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            ) : (
              <div className="card overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div>
                    <h2 className="font-bold text-slate-900">Pharmacy Tenants</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Independent storefronts onboarded cleanly with zero shared tenant data ({totalStoresCount} total).
                    </p>
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      setPage(1);
                      setSearchQuery(searchInput.trim());
                    }}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <div className="relative">
                      <FaSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs pointer-events-none" />
                      <input
                        type="text"
                        value={searchInput}
                        onChange={(e) => setSearchInput(e.target.value)}
                        placeholder="Search name or slug..."
                        className="input pl-8 h-9 text-xs w-48"
                      />
                    </div>
                    <select
                      value={statusFilter}
                      onChange={(e) => {
                        setPage(1);
                        setStatusFilter(e.target.value);
                      }}
                      className="input h-9 text-xs w-40"
                    >
                      <option value="">All statuses</option>
                      <option value="active">Active</option>
                      <option value="pending_verification">Pending Verification</option>
                      <option value="suspended">Suspended</option>
                      <option value="archived">Archived</option>
                    </select>
                    <button type="submit" className="btn-outline h-9 px-3 text-xs min-h-0">
                      Filter
                    </button>
                  </form>
                </div>

                {stores.length === 0 ? (
                  <EmptyState
                    icon={FaStore}
                    suiteTag={platform.suite.control.name}
                    title="No Pharmacy Tenants Found"
                    description={`${platform.name} starts cleanly without forced legacy migrations. Use "Onboard Pharmacy" to provision an independent storefront.`}
                    action={
                      <button type="button" onClick={() => setShowOnboard(true)} className="btn-primary">
                        <FaPlus /> Onboard First Pharmacy
                      </button>
                    }
                  />
                ) : (
                  <>
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="saas-table-head">
                          <tr>
                            <th className="px-5 py-3.5 text-left">Pharmacy</th>
                            <th className="px-5 py-3.5 text-left">Slug</th>
                            <th className="px-5 py-3.5 text-left">Owner</th>
                            <th className="px-5 py-3.5 text-center">Status</th>
                            <th className="px-5 py-3.5 text-right">Governance Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {stores.map((s) => (
                            <tr key={s._id} className="hover:bg-slate-50/70 transition-colors">
                              <td className="px-5 py-3.5 font-semibold text-slate-900">{s.name}</td>
                              <td className="px-5 py-3.5 text-slate-500 font-mono text-xs">{s.slug}</td>
                              <td className="px-5 py-3.5 text-slate-600">
                                <div>{s.owner?.name || s.contact?.email || "—"}</div>
                                <div className="text-[11px] text-slate-400">
                                  {s.owner?.email}
                                  {s.owner && !s.owner.isEmailVerified && (
                                    <span className="ml-1.5 text-amber-600 font-semibold">(Unactivated)</span>
                                  )}
                                </div>
                              </td>
                              <td className="px-5 py-3.5 text-center">
                                <StatusBadge status={s.status} />
                              </td>
                              <td className="px-5 py-3.5 text-right space-x-2">
                                <button
                                  type="button"
                                  onClick={() => openStoreInspector(s._id)}
                                  className="px-2.5 py-1.5 min-h-0 rounded-lg text-xs font-semibold border border-slate-200 text-slate-700 hover:bg-slate-100"
                                >
                                  Details
                                </button>
                                {s.status === "active" ? (
                                  <button
                                    type="button"
                                    disabled={statusBusyId === s._id}
                                    onClick={() => handleStatusChange(s, "suspended")}
                                    className="px-2.5 py-1.5 min-h-0 rounded-lg text-xs font-semibold border border-amber-200 text-amber-700 hover:bg-amber-50 disabled:opacity-50"
                                  >
                                    Suspend
                                  </button>
                                ) : (
                                  s.status !== "archived" && (
                                    <button
                                      type="button"
                                      disabled={statusBusyId === s._id}
                                      onClick={() => handleStatusChange(s, "active")}
                                      className="px-2.5 py-1.5 min-h-0 rounded-lg text-xs font-semibold border border-secondary/30 text-secondary-dark hover:bg-secondary-light disabled:opacity-50"
                                    >
                                      {s.status === "suspended" ? "Reactivate" : "Activate"}
                                    </button>
                                  )
                                )}
                                <button
                                  type="button"
                                  disabled={s.status !== "active"}
                                  title={s.status === "active" ? "Switch in-memory storefront preview" : "Preview is only available for active stores"}
                                  onClick={() => {
                                    setTenantConfig({ ...s, _previewMode: true });
                                    toast.success(`In-memory preview switched to ${s.name}`);
                                  }}
                                  className="px-2.5 py-1.5 min-h-0 rounded-lg text-xs font-semibold border border-slate-200 text-primary hover:border-secondary hover:bg-secondary-light transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                  Preview
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile cards */}
                    <div className="md:hidden divide-y divide-slate-100">
                      {stores.map((s) => (
                        <div key={s._id} className="p-4 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <p className="font-bold text-slate-900 text-sm">{s.name}</p>
                              <p className="text-xs font-mono text-slate-400">{s.slug}</p>
                            </div>
                            <StatusBadge status={s.status} />
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => openStoreInspector(s._id)}
                              className="px-2.5 py-1.5 min-h-0 rounded-lg text-xs font-semibold border border-slate-200"
                            >
                              Details
                            </button>
                            {s.status === "active" ? (
                              <button
                                type="button"
                                onClick={() => handleStatusChange(s, "suspended")}
                                className="px-2.5 py-1.5 min-h-0 rounded-lg text-xs font-semibold border border-amber-200 text-amber-700"
                              >
                                Suspend
                              </button>
                            ) : (
                              s.status !== "archived" && (
                                <button
                                  type="button"
                                  onClick={() => handleStatusChange(s, "active")}
                                  className="px-2.5 py-1.5 min-h-0 rounded-lg text-xs font-semibold border border-secondary/30 text-secondary-dark"
                                >
                                  {s.status === "suspended" ? "Reactivate" : "Activate"}
                                </button>
                              )
                            )}
                            <button
                              type="button"
                              disabled={s.status !== "active"}
                              onClick={() => {
                                setTenantConfig({ ...s, _previewMode: true });
                                toast.success(`In-memory preview set to ${s.name}`);
                              }}
                              className="px-2.5 py-1.5 min-h-0 rounded-lg text-xs font-semibold bg-primary-light text-primary disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              Preview
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    {totalPages > 1 && (
                      <div className="px-6 py-3.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                        <span>
                          Page {page} of {totalPages}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={page <= 1}
                            onClick={() => setPage((p) => Math.max(1, p - 1))}
                            className="btn-outline px-3 py-1.5 min-h-0 text-xs disabled:opacity-40"
                          >
                            <FaChevronLeft /> Prev
                          </button>
                          <button
                            type="button"
                            disabled={page >= totalPages}
                            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                            className="btn-outline px-3 py-1.5 min-h-0 text-xs disabled:opacity-40"
                          >
                            Next <FaChevronRight />
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </>
        )}
      </main>

      {/* Clean Pharmacy Onboarding Modal */}
      {showOnboard && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="card w-full max-w-2xl p-6 sm:p-7 my-8">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-5">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Onboard New Pharmacy Tenant</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Starts with isolated empty inventory, categories, buyers, and orders.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowOnboard(false)}
                className="p-2 text-slate-400 hover:text-slate-600 min-h-0"
                aria-label="Close onboarding form"
              >
                <FaTimes />
              </button>
            </div>

            <form onSubmit={handleCreatePharmacy} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="label">Pharmacy Name *</label>
                  <input
                    type="text"
                    className="input"
                    value={onboardForm.name}
                    onChange={(e) => {
                      const nextName = e.target.value;
                      setOnboardForm((prev) => ({
                        ...prev,
                        name: nextName,
                        slug: slugTouched ? prev.slug : slugifyName(nextName),
                      }));
                    }}
                    placeholder="Apex MedWholesale"
                    required
                  />
                </div>
                <div>
                  <label className="label">Unique Storefront Slug *</label>
                  <input
                    type="text"
                    className="input font-mono text-sm"
                    value={onboardForm.slug}
                    onChange={(e) => {
                      setSlugTouched(true);
                      setOnboardForm((prev) => ({ ...prev, slug: e.target.value.toLowerCase() }));
                    }}
                    placeholder="apex-meds"
                    required
                  />
                </div>
                <div>
                  <label className="label">Drug License Number *</label>
                  <input
                    type="text"
                    className="input"
                    value={onboardForm.drugLicenseNumber}
                    onChange={(e) =>
                      setOnboardForm((prev) => ({ ...prev, drugLicenseNumber: e.target.value }))
                    }
                    placeholder="DL-MH-2026-104"
                    required
                  />
                </div>
                <div>
                  <label className="label">Initial Tenant Status</label>
                  <select
                    className="input"
                    value={onboardForm.status}
                    onChange={(e) => setOnboardForm((prev) => ({ ...prev, status: e.target.value }))}
                  >
                    <option value="active">Active (Live immediately)</option>
                    <option value="pending_verification">Pending Verification</option>
                  </select>
                </div>
                <div>
                  <label className="label">Owner Full Name *</label>
                  <input
                    type="text"
                    className="input"
                    value={onboardForm.ownerName}
                    onChange={(e) => setOnboardForm((prev) => ({ ...prev, ownerName: e.target.value }))}
                    placeholder="Dr. Kavita Rao"
                    required
                  />
                </div>
                <div>
                  <label className="label">Owner Email *</label>
                  <input
                    type="email"
                    className="input"
                    value={onboardForm.ownerEmail}
                    onChange={(e) =>
                      setOnboardForm((prev) => ({ ...prev, ownerEmail: e.target.value }))
                    }
                    placeholder="owner@apexmeds.com"
                    required
                  />
                </div>
                <div>
                  <label className="label">Contact Phone</label>
                  <input
                    type="text"
                    className="input"
                    value={onboardForm.phone}
                    onChange={(e) => setOnboardForm((prev) => ({ ...prev, phone: e.target.value }))}
                    placeholder="+91 9876543210"
                  />
                </div>
                <div>
                  <label className="label">GSTIN (Optional)</label>
                  <input
                    type="text"
                    className="input uppercase"
                    value={onboardForm.gstin}
                    onChange={(e) => setOnboardForm((prev) => ({ ...prev, gstin: e.target.value }))}
                    placeholder="27AABCA1234A1Z5"
                  />
                </div>
                <div>
                  <label className="label">Legal Business Name (Optional)</label>
                  <input
                    type="text"
                    className="input"
                    value={onboardForm.legalBusinessName}
                    onChange={(e) =>
                      setOnboardForm((prev) => ({ ...prev, legalBusinessName: e.target.value }))
                    }
                    placeholder="Apex MedWholesale Pvt Ltd"
                  />
                </div>
                <div>
                  <label className="label">Street Address</label>
                  <input
                    type="text"
                    className="input"
                    value={onboardForm.address.street}
                    onChange={(e) =>
                      setOnboardForm((prev) => ({
                        ...prev,
                        address: { ...prev.address, street: e.target.value },
                      }))
                    }
                    placeholder="101 Medical Market"
                  />
                </div>
                <div>
                  <label className="label">City</label>
                  <input
                    type="text"
                    className="input"
                    value={onboardForm.address.city}
                    onChange={(e) =>
                      setOnboardForm((prev) => ({
                        ...prev,
                        address: { ...prev.address, city: e.target.value },
                      }))
                    }
                    placeholder="Mumbai"
                  />
                </div>
                <div>
                  <label className="label">State</label>
                  <input
                    type="text"
                    className="input"
                    value={onboardForm.address.state}
                    onChange={(e) =>
                      setOnboardForm((prev) => ({
                        ...prev,
                        address: { ...prev.address, state: e.target.value },
                      }))
                    }
                    placeholder="Maharashtra"
                  />
                </div>
                <div>
                  <label className="label">PIN / ZIP Code</label>
                  <input
                    type="text"
                    className="input"
                    value={onboardForm.address.zipCode}
                    onChange={(e) =>
                      setOnboardForm((prev) => ({
                        ...prev,
                        address: { ...prev.address, zipCode: e.target.value },
                      }))
                    }
                    placeholder="400001"
                  />
                </div>
                <div>
                  <label className="label">Country</label>
                  <input
                    type="text"
                    className="input"
                    value={onboardForm.address.country}
                    onChange={(e) =>
                      setOnboardForm((prev) => ({
                        ...prev,
                        address: { ...prev.address, country: e.target.value },
                      }))
                    }
                    placeholder="India"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setShowOnboard(false)} className="btn-outline">
                  Cancel
                </button>
                <button type="submit" disabled={onboarding} className="btn-primary">
                  {onboarding ? "Provisioning Tenant..." : "Provision Pharmacy & Send Activation"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Pharmacy Inspector Drawer/Modal */}
      {detailStoreId && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="card w-full max-w-2xl p-6 sm:p-7 my-8">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-5">
              <h2 className="text-lg font-bold text-slate-900">Pharmacy Governance Details</h2>
              <button
                type="button"
                onClick={() => setDetailStoreId(null)}
                className="p-2 text-slate-400 hover:text-slate-600 min-h-0"
                aria-label="Close details"
              >
                <FaTimes />
              </button>
            </div>

            {detailLoading || !detailData ? (
              <Spinner size="md" label="Loading tenant snapshot..." />
            ) : (
              <div className="space-y-5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200/80">
                  <div>
                    <h3 className="font-bold text-slate-900 text-base">{detailData.store?.name}</h3>
                    <p className="text-xs font-mono text-slate-500">
                      slug: {detailData.store?.slug} · DL: {detailData.store?.drugLicenseNumber}
                    </p>
                  </div>
                  <StatusBadge status={detailData.store?.status} />
                </div>

                {/* Owner & Membership */}
                <div className="border border-slate-200 rounded-xl p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        Owner & Membership
                      </p>
                      <p className="font-semibold text-slate-900 mt-0.5">
                        {detailData.store?.owner?.name} ({detailData.store?.owner?.email})
                      </p>
                      <p className="text-xs text-slate-500">
                        Membership role: <strong>{detailData.ownerMembership?.role || "owner"}</strong> ·{" "}
                        Activation:{" "}
                        <strong
                          className={
                            detailData.store?.owner?.isEmailVerified
                              ? "text-secondary-dark"
                              : "text-amber-700"
                          }
                        >
                          {detailData.store?.owner?.isEmailVerified ? "Activated" : "Pending Activation"}
                        </strong>
                      </p>
                    </div>
                    {detailData.store?.owner && !detailData.store.owner.isEmailVerified && (
                      <button
                        type="button"
                        disabled={resendBusy}
                        onClick={() => handleResendActivation(detailData.store._id)}
                        className="btn-outline text-xs py-1.5 px-3 min-h-0"
                      >
                        <FaPaperPlane className="text-[11px]" />{" "}
                        {resendBusy ? "Sending..." : "Resend Activation"}
                      </button>
                    )}
                  </div>
                </div>

                {/* Isolation Counts */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  {[
                    ["Products", detailData.stats?.products ?? 0],
                    ["Categories", detailData.stats?.categories ?? 0],
                    ["Staff", detailData.stats?.staff ?? 0],
                    ["Buyers", detailData.stats?.customers ?? 0],
                    ["Orders", detailData.stats?.orders ?? 0],
                  ].map(([label, val]) => (
                    <div key={label} className="bg-slate-50 rounded-lg p-3 text-center border border-slate-100">
                      <p className="text-lg font-bold text-slate-900 tabular-nums">{val}</p>
                      <p className="text-[11px] font-semibold text-slate-500 uppercase">{label}</p>
                    </div>
                  ))}
                </div>

                {/* Custom Storefront Domain Binding */}
                <form onSubmit={handleSaveDomain} className="border border-slate-200 rounded-xl p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                    <FaGlobe className="text-secondary" /> Custom Storefront Domain
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
                    <input
                      type="text"
                      value={domainInput}
                      onChange={(e) => setDomainInput(e.target.value.toLowerCase())}
                      placeholder="shop.pharmacy-domain.com"
                      className="input h-9 text-xs font-mono flex-1"
                    />
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 px-2">
                      <input
                        type="checkbox"
                        checked={domainVerified}
                        onChange={(e) => setDomainVerified(e.target.checked)}
                        className="w-4 h-4 accent-primary"
                      />
                      Verified
                    </label>
                    <button
                      type="submit"
                      disabled={domainSaving}
                      className="btn-outline h-9 px-3 text-xs min-h-0"
                    >
                      {domainSaving ? "Saving..." : "Save Domain"}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Leave blank and save to remove custom domain binding. Only verified domains resolve public storefronts.
                  </p>
                </form>

                {/* Recent Audit Events */}
                {detailData.auditLogs?.length > 0 && (
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                      Recent Audit Log
                    </p>
                    <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded-xl text-xs">
                      {detailData.auditLogs.map((a) => (
                        <div key={a._id} className="px-3.5 py-2 flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-slate-700">{a.action}</span>
                          <span className="text-slate-400">
                            {new Date(a.createdAt).toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap justify-between gap-3 pt-3 border-t border-slate-100">
                  <div className="flex flex-wrap gap-2">
                    {detailData.store?.status === "active" ? (
                      <button
                        type="button"
                        disabled={statusBusyId === detailData.store._id}
                        onClick={() => handleStatusChange(detailData.store, "suspended")}
                        className="px-3.5 py-2 rounded-lg text-xs font-semibold border border-amber-200 text-amber-700 hover:bg-amber-50 inline-flex items-center gap-1.5"
                      >
                        <FaBan /> Suspend Pharmacy
                      </button>
                    ) : (
                      detailData.store?.status !== "archived" && (
                        <button
                          type="button"
                          disabled={statusBusyId === detailData.store._id}
                          onClick={() => handleStatusChange(detailData.store, "active")}
                          className="btn-primary text-xs py-2"
                        >
                          <FaPlay />{" "}
                          {detailData.store?.status === "suspended" ? "Reactivate Pharmacy" : "Activate Pharmacy"}
                        </button>
                      )
                    )}
                    {detailData.store?.status !== "archived" && (
                      <button
                        type="button"
                        disabled={statusBusyId === detailData.store._id}
                        onClick={() => setArchiveConfirmStore(detailData.store)}
                        className="px-3.5 py-2 rounded-lg text-xs font-semibold border border-red-200 text-red-600 hover:bg-red-50 inline-flex items-center gap-1.5"
                      >
                        <FaArchive /> Archive
                      </button>
                    )}
                  </div>
                  {detailData.store?.status === "active" && (
                    <Link
                      to={`/?store=${encodeURIComponent(detailData.store?.slug || "")}`}
                      onClick={() => setTenantConfig({ ...detailData.store, _previewMode: true })}
                      className="btn-outline text-xs py-2"
                    >
                      <FaStore /> Open Storefront Preview
                    </Link>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(archiveConfirmStore)}
        title={`Archive ${archiveConfirmStore?.name || "Pharmacy"}?`}
        message="Archiving immediately disables storefront access and buyer sign-in for this tenant."
        confirmText="Archive Store"
        onConfirm={async () => {
          const target = archiveConfirmStore;
          setArchiveConfirmStore(null);
          if (target) await handleStatusChange(target, "archived");
        }}
        onCancel={() => setArchiveConfirmStore(null)}
      />
    </div>
  );
}
