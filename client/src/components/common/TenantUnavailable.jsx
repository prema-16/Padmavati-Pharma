import { Link } from "react-router-dom";
import { FaStore, FaShieldAlt, FaPauseCircle, FaArrowLeft } from "react-icons/fa";
import { useTenantBrand } from "../../context/TenantBrandContext";
import PlatformLogo from "../brand/PlatformLogo";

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
    badge: "Select Pharmacy Storefront",
    title: "No active pharmacy storefront selected",
    description:
      "You are viewing the Veyora platform hub. Open a pharmacy's dedicated subdomain or append ?store=<slug> in development to access its storefront.",
  },
};

export default function TenantUnavailable({ error = null, mode = "error" }) {
  const { platform } = useTenantBrand();
  const code =
    mode === "unconfigured"
      ? "UNCONFIGURED_STOREFRONT"
      : error?.code || "TENANT_NOT_FOUND";
  const copy = REASON_COPY[code] || REASON_COPY.TENANT_NOT_FOUND;

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-12 bg-slate-50">
      <div className="max-w-lg w-full card p-7 sm:p-9 text-center">
        <div className="flex justify-center mb-6">
          <PlatformLogo size="md" variant="dark" />
        </div>

        <div className="w-12 h-12 mx-auto mb-4 rounded-xl bg-amber-50 border border-amber-200/80 text-amber-700 flex items-center justify-center">
          {code === "UNCONFIGURED_STOREFRONT" ? (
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
        <p className="text-sm text-slate-500 leading-relaxed mb-7">
          {error?.message || copy.description}
        </p>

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
