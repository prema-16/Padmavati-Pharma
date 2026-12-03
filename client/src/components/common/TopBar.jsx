import { FaMapMarkerAlt, FaPhone, FaEnvelope, FaWhatsapp, FaNetworkWired } from "react-icons/fa";
import { useTenantBrand } from "../../context/TenantBrandContext";

export default function TopBar() {
  const { platform, tenant } = useTenantBrand();
  const hasContactDetails = Boolean(
    tenant.isConfigured && (tenant.formattedAddress || tenant.contact.phone || tenant.contact.email)
  );

  return (
    <div className="bg-primary text-white text-xs sm:text-sm py-2 px-4 hidden md:block border-b border-white/10">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 font-medium min-w-0">
          {hasContactDetails && tenant.formattedAddress ? (
            <>
              <FaMapMarkerAlt className="text-accent-bright flex-shrink-0" />
              <span className="text-slate-200 truncate">{tenant.formattedAddress}</span>
            </>
          ) : (
            <>
              <FaNetworkWired className="text-accent-bright flex-shrink-0" />
              <span className="text-slate-200">
                <strong className="text-white">{platform.name}</strong> · {platform.tagline}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-5 flex-shrink-0">
          {hasContactDetails ? (
            <>
              {tenant.contact.phone && (
                <a
                  href={`tel:${tenant.contact.phone}`}
                  className="flex items-center gap-1.5 text-slate-200 hover:text-accent-bright transition-colors"
                >
                  <FaPhone className="text-accent-bright text-xs" />
                  <span>{tenant.contact.phone}</span>
                </a>
              )}
              {tenant.contact.whatsapp && (
                <a
                  href={`https://wa.me/${tenant.contact.whatsapp.replace(/[^0-9]/g, "")}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1.5 text-slate-200 hover:text-accent-bright transition-colors"
                >
                  <FaWhatsapp className="text-accent-bright text-sm" />
                  <span>WhatsApp</span>
                </a>
              )}
              {tenant.contact.email && (
                <a
                  href={`mailto:${tenant.contact.email}`}
                  className="flex items-center gap-1.5 text-slate-200 hover:text-accent-bright transition-colors"
                >
                  <FaEnvelope className="text-accent-bright text-xs" />
                  <span>{tenant.contact.email}</span>
                </a>
              )}
            </>
          ) : (
            <span className="text-xs font-medium text-teal-200">
              {platform.suite.store.name} · Tenant-configurable storefront
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
