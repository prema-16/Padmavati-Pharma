import { FaShieldAlt, FaLayerGroup, FaStore, FaChartLine, FaCheckCircle, FaLock } from "react-icons/fa";
import { useTenantBrand } from "../context/TenantBrandContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { Link } from "react-router-dom";

export default function About() {
  const { platform, tenant } = useTenantBrand();
  useDocumentTitle(tenant.isConfigured ? "About Store" : "Architecture", tenant.isConfigured ? "store" : "platform");

  return (
    <div className="bg-white">
      <div className="bg-primary-dark bg-architectural-grid text-white py-14 sm:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <p className="text-xs font-bold uppercase tracking-wider text-accent-bright mb-2">
            {tenant.isConfigured ? platform.suite.store.name : platform.name}
          </p>
          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight mb-3">
            {tenant.isConfigured ? `About ${tenant.name}` : `Platform Architecture`}
          </h1>
          <p className="text-slate-300 text-sm sm:text-lg max-w-2xl">
            {tenant.isConfigured ? tenant.tagline : platform.shortDescription}
          </p>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14 sm:py-20 space-y-16">
        <div className="grid lg:grid-cols-2 gap-12 items-start">
          <div className="space-y-5">
            <span className="badge-info">
              {tenant.isConfigured ? "Independent Tenant Storefront" : "Multi-Tenant SaaS Design"}
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              {tenant.isConfigured
                ? `Dedicated Digital Storefront for ${tenant.name}`
                : `Separation between platform infrastructure and individual pharmacy brands`}
            </h2>
            <p className="text-slate-600 leading-7 text-sm sm:text-base">
              {tenant.isConfigured
                ? `${tenant.name} uses ${platform.suite.store.name} to deliver wholesale product discovery, GST-itemized cart workflows, and transparent fulfillment updates directly to licensed buyers.`
                : `${platform.name} cleanly separates platform administration (${platform.suite.control.name}), pharmacy team operations (${platform.suite.manage.name}), and buyer storefronts (${platform.suite.store.name}).`}
            </p>
            <p className="text-slate-500 leading-7 text-sm sm:text-base">
              Every pharmacy starts isolated—preserving its own logo, colors, drug license credentials, inventory catalog, and buyer relationships.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            {[
              { icon: FaStore, title: platform.suite.store.name, desc: platform.suite.store.description },
              { icon: FaChartLine, title: platform.suite.manage.name, desc: platform.suite.manage.description },
              { icon: FaShieldAlt, title: platform.suite.control.name, desc: platform.suite.control.description },
              { icon: FaLock, title: "Fail-Closed Tenant Guard", desc: "Suspended, archived, or unverified tenants never expose active branding." },
            ].map(({ icon: Icon, title, desc }) => (
              <div key={title} className="bg-slate-50 border border-slate-200/80 rounded-xl p-5">
                <Icon className="text-secondary text-lg mb-2.5" />
                <h3 className="font-bold text-slate-900 text-sm mb-1">{title}</h3>
                <p className="text-xs text-slate-500 leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-primary-light/60 border border-primary/10 rounded-2xl p-8 sm:p-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="max-w-xl">
            <h3 className="font-bold text-xl text-primary mb-2 flex items-center gap-2">
              <FaLayerGroup className="text-secondary" /> Clean Multi-Tenant Foundation
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Security validation prevents cross-tenant localStorage leakage and enforces server-verified super-admin boundaries on all platform operations.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 flex-shrink-0">
            <Link to="/products" className="btn-primary">Browse Catalog</Link>
            <Link to="/contact" className="btn-outline">Partner Inquiry</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
