import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import axios from "axios";
import { FaStore, FaShieldAlt, FaPauseCircle, FaArrowLeft, FaSearch, FaArrowRight } from "react-icons/fa";
import { useTenantBrand } from "../../context/TenantBrandContext";
import { BASE_URL } from "../../services/api";
import { imgUrl } from "../../services/imageHelper";
import PlatformLogo from "../brand/PlatformLogo";
import Spinner from "./Spinner";

const REASON_COPY = {
  TENANT_SUSPENDED: {
    badge: "Storefront Suspended",
    title: "This pharmacy storefront is temporarily unavailable",
    description:
      "Access to this pharmacy portal has been suspended by platform administration. Contact the pharmacy directly or review status in Veyora Control.",
  },
  TENANT_PENDING_VERIFICATION: {
    badge: "Pending Verification",
    title: "This pharmacy storefront is awaiting verification",
    description:
      "Licensing and compliance checks are currently in progress. Ordering and account login will activate once verified.",
  },
  TENANT_ARCHIVED: {
    badge: "Storefront Archived",
    title: "This pharmacy storefront is no longer active",
    description:
      "The requested pharmacy portal has been archived and can no longer serve buyer sessions or accept wholesale orders.",
  },
  TENANT_NOT_FOUND: {
    badge: "Storefront Not Found",
    title: "Pharmacy storefront could not be found",
    description:
      "Check the pharmacy subdomain, verified domain, or preview slug parameter and try again.",
  },
  UNVERIFIED_CUSTOM_DOMAIN: {
    badge: "Domain Pending",
    title: "Custom storefront domain is not verified",
    description:
      "This domain is not yet verified for a pharmacy tenant on Veyora.",
  },
  TENANT_CONFLICT: {
    badge: "Invalid Tenant Request",
    title: "Conflicting pharmacy storefront identifiers",
    description:
      "The requested storefront host and tenant selector do not point to the same pharmacy.",
  },
  UNCONFIGURED_STOREFRONT: {
    badge: "Connected Pharmacies",
    title: "Select a Pharmacy Storefront",
    description:
      "Choose an active pharmacy below to browse its catalog, pricing, and wholesale checkout, or onboard a new storefront in Veyora Control.",
  },
};

export default function TenantUnavailable({ error = null, mode = "error" }) {
  const { platform, refreshTenantConfig } = useTenantBrand();
  const navigate = useNavigate();
  const code =
    mode === "unconfigured"
      ? "UNCONFIGURED_STOREFRONT"
      : error?.code || "TENANT_NOT_FOUND";
  const copy = REASON_COPY[code] || REASON_COPY.TENANT_NOT_FOUND;

  const isDirectoryMode = code === "UNCONFIGURED_STOREFRONT";
  const [stores, setStores] = useState([]);
  const [loadingStores, setLoadingStores] = useState(isDirectoryMode);
  const [storeSearch, setStoreSearch] = useState("");
  const [storesError, setStoresError] = useState("");

  useEffect(() => {
    if (!isDirectoryMode) return;
    let cancelled = false;
    setLoadingStores(true);
    setStoresError("");

    axios
      .get(`${BASE_URL}/storefront/stores`, { timeout: 12000 })
      .then((res) => {
        if (!cancelled) setStores(res.data?.stores || []);
      })
      .catch((err) => {
        if (!cancelled) {
          setStoresError(err.response?.data?.message || "Unable to load connected pharmacies.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingStores(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isDirectoryMode]);

  const filteredStores = stores.filter((s) => {
    if (!storeSearch.trim()) return true;
    const q = storeSearch.trim().toLowerCase();
    return (
      s.name?.toLowerCase().includes(q) ||
      s.slug?.toLowerCase().includes(q) ||
      s.address?.city?.toLowerCase().includes(q)
    );
  });

  const enterStorefront = (slug) => {
    refreshTenantConfig(slug);
    navigate(`/products?store=${encodeURIComponent(slug)}`);
  };

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-12 bg-slate-50">
      <div className={`${isDirectoryMode ? "max-w-3xl" : "max-w-lg"} w-full card p-7 sm:p-9 text-center`}>
        <div className="flex justify-center mb-6">
          <PlatformLogo size="md" variant="dark" />
        </div>

        <div className="w-12 h-12 mx-auto mb-4 rounded-xl bg-amber-50 border border-amber-200/80 text-amber-700 flex items-center justify-center">
          {isDirectoryMode ? (
            <FaStore className="text-xl text-primary" />
          ) : (
            <FaPauseCircle className="text-xl" />
          )}
        </div>

        <span className="inline-block text-[11px] font-bold uppercase tracking-wider text-secondary-dark bg-secondary-light border border-secondary/20 px-2.5 py-0.5 rounded-md mb-3">
          {copy.badge}
        </span>

        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight mb-2">
          {copy.title}
        </h1>
        <p className="text-sm text-slate-500 leading-relaxed mb-6 max-w-xl mx-auto">
          {error?.message || copy.description}
        </p>

        {isDirectoryMode && (
          <div className="mb-7 text-left">
            {loadingStores ? (
              <div className="py-6">
                <Spinner size="sm" label="Loading active pharmacy storefronts..." />
              </div>
            ) : storesError ? (
              <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 text-center">
                {storesError}
              </div>
            ) : stores.length === 0 ? (
              <div className="p-5 rounded-xl bg-slate-100/80 border border-slate-200 text-xs text-slate-600 text-center">
                No active pharmacy storefronts have been onboarded yet. Open{" "}
                <strong>{platform.suite.control.name}</strong> to onboard your first pharmacy.
              </div>
            ) : (
              <div className="space-y-4">
                {stores.length > 3 && (
                  <div className="relative max-w-sm mx-auto">
                    <FaSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs pointer-events-none" />
                    <input
                      type="text"
                      value={storeSearch}
                      onChange={(e) => setStoreSearch(e.target.value)}
                      placeholder="Filter pharmacies by name, city, or slug..."
                      className="input pl-9 py-2 text-xs"
                    />
                  </div>
                )}

                {filteredStores.length === 0 ? (
                  <p className="text-center text-xs text-slate-500 py-4">
                    No active pharmacies matched "{storeSearch}".
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {filteredStores.map((s) => (
                      <button
                        key={s.slug}
                        type="button"
                        onClick={() => enterStorefront(s.slug)}
                        className="text-left p-4 rounded-xl border border-slate-200 bg-white hover:border-secondary hover:shadow-saas-md transition-all flex items-center gap-3.5 group"
                      >
                        {s.branding?.logo ? (
                          <img
                            src={imgUrl(s.branding.logo)}
                            alt={s.name}
                            className="w-11 h-11 rounded-lg object-contain border border-slate-100 bg-slate-50 p-1 flex-shrink-0"
                          />
                        ) : (
                          <div
                            className="w-11 h-11 rounded-lg text-white font-bold flex items-center justify-center flex-shrink-0 text-sm"
                            style={{ backgroundColor: s.branding?.primaryColor || "#10283F" }}
                          >
                            {s.name?.charAt(0)?.toUpperCase() || "P"}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-sm text-slate-900 truncate group-hover:text-primary">
                            {s.name}
                          </p>
                          <p className="text-[11px] font-mono text-slate-400 truncate">
                            {s.slug}
                            {s.address?.city ? ` · ${s.address.city}` : ""}
                          </p>
                          {s.branding?.tagline && (
                            <p className="text-xs text-slate-500 truncate mt-0.5">{s.branding.tagline}</p>
                          )}
                        </div>
                        <FaArrowRight className="text-slate-300 group-hover:text-secondary text-xs flex-shrink-0" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link to="/?store=reset" className="btn-outline justify-center">
            <FaArrowLeft className="text-xs" /> {platform.name} Home
          </Link>
          <Link to="/platform" className="btn-primary justify-center">
            <FaShieldAlt className="text-xs" /> {platform.suite.control.name}
          </Link>
        </div>
      </div>
    </div>
  );
}
