import { Link } from "react-router-dom";
import { FaPhone, FaEnvelope, FaMapMarkerAlt, FaShieldAlt, FaCheckCircle, FaLayerGroup } from "react-icons/fa";
import { useTenantBrand } from "../../context/TenantBrandContext";
import PlatformLogo from "../brand/PlatformLogo";
import TenantLogo from "../brand/TenantLogo";

export default function Footer() {
  const { platform, tenant } = useTenantBrand();
  const hasTenantContact = Boolean(
    tenant.isConfigured && (tenant.formattedAddress || tenant.contact.phone || tenant.contact.email)
  );

  return (
    <footer className="bg-primary-dark text-slate-300 border-t border-white/10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14 sm:py-16 grid grid-cols-1 md:grid-cols-12 gap-10">
        <div className="md:col-span-5 space-y-4">
          {tenant.isConfigured ? (
            <TenantLogo size="md" variant="light" showSublabel={true} />
          ) : (
            <PlatformLogo size="md" variant="light" />
          )}
          <p className="text-sm text-slate-300/90 leading-relaxed max-w-sm">
            {tenant.isConfigured ? tenant.tagline : platform.shortDescription}
          </p>
          <p className="text-xs font-semibold text-accent-bright tracking-wide">
            {platform.tagline}
          </p>
        </div>

        <div className="md:col-span-2">
          <h4 className="text-white font-semibold text-xs uppercase tracking-wider mb-4">Navigation</h4>
          <ul className="space-y-2.5 text-sm">
            {[
              [tenant.isConfigured ? "Home" : "Platform Overview", "/"],
              ["Product Catalog", "/products"],
              [tenant.isConfigured ? "About Store" : "Architecture", "/about"],
              [tenant.isConfigured ? "Contact Store" : "Partner Inquiry", "/contact"],
            ].map(([label, href]) => (
              <li key={href}>
                <Link to={href} className="text-slate-300 hover:text-accent-bright transition-colors min-h-0">
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div className="md:col-span-2">
          <h4 className="text-white font-semibold text-xs uppercase tracking-wider mb-4">
            {tenant.isConfigured ? "Buyer Portal" : "Product Suite"}
          </h4>
          <ul className="space-y-2.5 text-sm">
            {tenant.isConfigured ? (
              <>
                <li>
                  <Link to="/cart" className="text-slate-300 hover:text-accent-bright transition-colors min-h-0">
                    Wholesale Cart
                  </Link>
                </li>
                <li>
                  <Link to="/my-orders" className="text-slate-300 hover:text-accent-bright transition-colors min-h-0">
                    My Orders
                  </Link>
                </li>
                <li>
                  <Link to="/wishlist" className="text-slate-300 hover:text-accent-bright transition-colors min-h-0">
                    Saved Wishlist
                  </Link>
                </li>
                <li>
                  <Link to="/profile" className="text-slate-300 hover:text-accent-bright transition-colors min-h-0">
                    Account &amp; Profile
                  </Link>
                </li>
              </>
            ) : (
              <>
                <li>
                  <Link to="/admin/dashboard" className="text-slate-300 hover:text-accent-bright transition-colors min-h-0">
                    {platform.suite.manage.name}
                  </Link>
                </li>
                <li>
                  <Link to="/products" className="text-slate-300 hover:text-accent-bright transition-colors min-h-0">
                    {platform.suite.store.name}
                  </Link>
                </li>
                <li>
                  <Link to="/platform" className="text-slate-300 hover:text-accent-bright transition-colors min-h-0">
                    {platform.suite.control.name}
                  </Link>
                </li>
                <li>
                  <Link to="/login" className="text-slate-300 hover:text-accent-bright transition-colors min-h-0">
                    Account Sign In
                  </Link>
                </li>
              </>
            )}
          </ul>
        </div>

        <div className="md:col-span-3">
          <h4 className="text-white font-semibold text-xs uppercase tracking-wider mb-4">
            {hasTenantContact ? "Storefront Contact" : "Tenant Architecture"}
          </h4>
          {hasTenantContact ? (
            <div className="space-y-3 text-sm text-slate-300">
              {tenant.formattedAddress && (
                <div className="flex items-start gap-2.5">
                  <FaMapMarkerAlt className="text-accent-bright mt-0.5 flex-shrink-0" />
                  <span>{tenant.formattedAddress}</span>
                </div>
              )}
              {tenant.contact.phone && (
                <div className="flex items-center gap-2.5">
                  <FaPhone className="text-accent-bright flex-shrink-0" />
                  <span>{tenant.contact.phone}</span>
                </div>
              )}
              {tenant.contact.email && (
                <div className="flex items-center gap-2.5">
                  <FaEnvelope className="text-accent-bright flex-shrink-0" />
                  <span className="truncate">{tenant.contact.email}</span>
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-slate-300/80 leading-relaxed">
              Connected pharmacies present their independent address, license badge, colors, and buyer support directly inside their storefront layer.
            </p>
          )}
        </div>
      </div>

      <div className="border-t border-white/10 px-4 sm:px-6 py-5">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-xs text-slate-400">
            <span>
              &copy; {new Date().getFullYear()} {tenant.isConfigured ? `${tenant.name} · ` : ""}
              <strong className="text-white font-semibold">{platform.name}</strong>
            </span>
          </div>
          <div className="flex flex-wrap justify-center gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 bg-white/5 border border-white/10 px-3 py-1 rounded-md text-slate-200">
              <FaShieldAlt className="text-accent-bright" /> Tenant Isolated
            </span>
            <span className="inline-flex items-center gap-1.5 bg-white/5 border border-white/10 px-3 py-1 rounded-md text-slate-200">
              <FaCheckCircle className="text-accent-bright" /> Compliant B2B
            </span>
            <span className="inline-flex items-center gap-1.5 bg-white/5 border border-white/10 px-3 py-1 rounded-md text-slate-200">
              <FaLayerGroup className="text-accent-bright" /> Multi-Storefront
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
