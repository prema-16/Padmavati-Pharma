import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import {
  FaShieldAlt, FaTag, FaFileInvoiceDollar,
  FaPills, FaMapMarkerAlt, FaPhone, FaEnvelope, FaClock, FaStore,
  FaCheckCircle, FaArrowRight, FaPalette, FaLock, FaBoxes, FaTags,
} from "react-icons/fa";
import api from "../services/api";
import { imgUrl } from "../services/imageHelper";
import { useTenantBrand } from "../context/TenantBrandContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import PlatformLogo from "../components/brand/PlatformLogo";
import TenantLogo from "../components/brand/TenantLogo";
import AppShellPreview from "../components/ui/AppShellPreview";
import StatusBadge from "../components/ui/StatusBadge";

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Provision Isolated Tenant",
    desc: "Register pharmacy details and establish a scoped management workspace cleanly separated from other operators.",
  },
  {
    step: "02",
    title: "Configure Storefront Brand",
    desc: "Upload custom pharmacy logo, select brand colors, publish contact details, and configure catalog categories.",
  },
  {
    step: "03",
    title: "Fulfill B2B Orders",
    desc: "Licensed buyers browse your branded storefront, submit GST-itemized orders, and track dispatch progress.",
  },
];

function StorefrontHome({ platform, tenant }) {
  const [categories, setCategories] = useState([]);
  const [featured, setFeatured] = useState([]);
  const [catalogLoading, setCatalogLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setCatalogLoading(true);
    Promise.all([
      api.get("/categories").catch(() => ({ data: { categories: [] } })),
      api.get("/products/featured").catch(() => ({ data: { products: [] } })),
    ])
      .then(([catRes, featRes]) => {
        if (cancelled) return;
        setCategories(catRes.data?.categories || []);
        setFeatured((featRes.data?.products || []).slice(0, 4));
      })
      .finally(() => {
        if (!cancelled) setCatalogLoading(false);
      });
    return () => { cancelled = true; };
  }, [tenant.slug]);

  const hasStoreContact = Boolean(
    tenant.formattedAddress || tenant.contact.phone || tenant.contact.email
  );

  return (
    <div>
      {/* Tenant Storefront Hero — styled with tenant primary & accent palette */}
      <section
        className="bg-architectural-grid text-white py-12 sm:py-20 relative overflow-hidden"
        style={{ backgroundColor: tenant.branding.primaryColor }}
      >
        <div
          className="absolute -top-24 -right-24 w-96 h-96 rounded-full opacity-30 blur-3xl pointer-events-none"
          style={{ backgroundColor: tenant.branding.secondaryColor }}
        />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 relative grid lg:grid-cols-[1.2fr_0.8fr] gap-8 lg:gap-12 items-center">
          <div>
            <div className="inline-flex items-center gap-2 bg-white/10 border border-white/15 rounded-lg px-3 py-1.5 text-xs font-semibold text-teal-200 mb-5">
              <FaShieldAlt style={{ color: tenant.branding.secondaryColor }} />
              <span>{platform.suite.store.name}</span>
            </div>
            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight leading-tight mb-4">
              {tenant.name}
            </h1>
            <p className="text-white/80 text-base sm:text-lg mb-8 leading-relaxed max-w-xl">
              {tenant.tagline}
            </p>
            <div className="flex flex-col xs:flex-row gap-3">
              <Link
                to="/products"
                className="px-6 py-3.5 text-sm sm:text-base rounded-lg font-semibold text-white inline-flex items-center justify-center gap-2 shadow-saas-sm hover:opacity-95 transition-all"
                style={{ backgroundColor: tenant.branding.secondaryColor }}
              >
                <FaPills /> Browse Catalog
              </Link>
              <Link
                to="/register"
                className="border border-white/30 text-white font-semibold px-6 py-3.5 rounded-lg hover:bg-white/10 transition-all text-center text-sm sm:text-base"
              >
                Buyer Registration →
              </Link>
            </div>
          </div>

          <div className="bg-white/10 backdrop-blur-md border border-white/15 rounded-xl p-6 text-white shadow-saas-lg">
            <div className="mb-4 pb-4 border-b border-white/15">
              <TenantLogo size="md" variant="light" showSublabel={true} />
            </div>
            {hasStoreContact ? (
              <div className="space-y-3 text-sm text-white/90 mb-5">
                {tenant.formattedAddress && (
                  <div className="flex items-start gap-3">
                    <FaMapMarkerAlt className="mt-1 flex-shrink-0" style={{ color: tenant.branding.secondaryColor }} />
                    <span>{tenant.formattedAddress}</span>
                  </div>
                )}
                {tenant.contact.phone && (
                  <a href={`tel:${tenant.contact.phone}`} className="flex items-center gap-3 hover:opacity-80 transition-opacity min-h-0">
                    <FaPhone className="flex-shrink-0" style={{ color: tenant.branding.secondaryColor }} />
                    <span>{tenant.contact.phone}</span>
                  </a>
                )}
                {tenant.contact.email && (
                  <a href={`mailto:${tenant.contact.email}`} className="flex items-center gap-3 hover:opacity-80 transition-opacity min-h-0">
                    <FaEnvelope className="flex-shrink-0" style={{ color: tenant.branding.secondaryColor }} />
                    <span className="truncate">{tenant.contact.email}</span>
                  </a>
                )}
              </div>
            ) : (
              <p className="text-sm text-white/85 mb-4 leading-relaxed">{tenant.tagline}</p>
            )}
            <div className="flex items-center gap-3 text-xs text-white/75 mb-5">
              <FaClock className="flex-shrink-0" style={{ color: tenant.branding.secondaryColor }} />
              <span>{tenant.contact.hours}</span>
            </div>
            <Link to="/contact" className="btn-storefront w-full py-2.5 border border-white/25">
              Contact Storefront
            </Link>
          </div>
        </div>
      </section>

      {/* Tenant Categories Strip */}
      <section className="py-14 bg-white border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider mb-1" style={{ color: tenant.branding.secondaryColor }}>
                Catalog Categories
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">Shop Pharmaceutical Inventory</h2>
            </div>
            <Link to="/products" className="text-sm font-semibold text-primary hover:text-secondary inline-flex items-center gap-1.5 min-h-0">
              Full Catalog <FaArrowRight className="text-xs" />
            </Link>
          </div>
          {catalogLoading ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="h-28 bg-slate-100 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : categories.length === 0 ? (
            <div className="card p-6 text-center text-sm text-slate-500">
              No active categories published yet for {tenant.name}.{" "}
              <Link to="/products" className="font-semibold text-primary hover:underline">Browse all products</Link>.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
              {categories.slice(0, 6).map((c) => (
                <Link
                  key={c._id}
                  to={`/products?category=${encodeURIComponent(c._id)}`}
                  className="bg-slate-50/70 border border-slate-200/80 rounded-xl p-4 text-center hover:border-secondary hover:bg-white hover:shadow-saas-md transition-all group"
                >
                  <div className="w-10 h-10 bg-white border border-slate-200 rounded-lg flex items-center justify-center mx-auto mb-3 group-hover:bg-primary group-hover:border-primary transition-all">
                    <FaTags className="text-base text-primary group-hover:text-white transition-all" />
                  </div>
                  <h3 className="font-semibold text-sm text-slate-900 truncate">{c.name}</h3>
                  <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    {c.productCount || 0} item{c.productCount === 1 ? "" : "s"}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Featured Inventory */}
      {featured.length > 0 && (
        <section className="py-14 bg-slate-50 border-b border-slate-200/80">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <div className="flex items-end justify-between gap-4 mb-8">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider mb-1" style={{ color: tenant.branding.secondaryColor }}>
                  Verified Formulations
                </p>
                <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">Featured Catalog</h2>
              </div>
              <Link to="/products" className="text-sm font-semibold text-primary hover:text-secondary inline-flex items-center gap-1.5 min-h-0">
                View All <FaArrowRight className="text-xs" />
              </Link>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {featured.map((p) => (
                <Link
                  key={p._id}
                  to={`/products/${p._id}`}
                  className="card overflow-hidden hover:border-slate-300 hover:shadow-saas-md transition-all flex flex-col"
                >
                  <div className="h-36 bg-slate-50 border-b border-slate-100 flex items-center justify-center p-3">
                    {p.image ? (
                      <img src={imgUrl(p.image)} alt={p.name} className="w-full h-full object-contain" />
                    ) : (
                      <FaPills className="text-3xl text-slate-300" />
                    )}
                  </div>
                  <div className="p-4 flex-1 flex flex-col">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-secondary truncate mb-1">
                      {p.category?.name || "Catalog"}
                    </p>
                    <h3 className="font-semibold text-sm text-slate-900 line-clamp-2 mb-1">{p.name}</h3>
                    <p className="text-xs text-slate-500 truncate mb-2">{p.manufacturer}</p>
                    <div className="mt-auto flex items-baseline gap-2 tabular-nums">
                      <span className="font-bold text-primary">₹{p.distributorPrice}</span>
                      <span className="text-xs text-slate-400 line-through">₹{p.mrp}</span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

export default function Home() {
  const { platform, tenant } = useTenantBrand();
  useDocumentTitle(tenant.isConfigured ? "Home" : "Overview", tenant.isConfigured ? "store" : "platform");

  if (tenant.isConfigured) {
    return <StorefrontHome platform={platform} tenant={tenant} />;
  }

  return (
    <div className="bg-white">
      {/* 1. Impactful SaaS Hero */}
      <section className="bg-primary-dark bg-architectural-grid text-white pt-14 pb-24 sm:pt-20 sm:pb-32 relative overflow-hidden">
        <div className="absolute top-0 right-1/4 w-[480px] h-[480px] rounded-full bg-secondary/15 blur-3xl pointer-events-none" />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 relative">
          <div className="max-w-3xl mx-auto text-center">
            <div className="inline-flex items-center gap-2 bg-white/10 border border-white/15 rounded-full px-3.5 py-1.5 text-xs font-semibold text-teal-200 mb-6">
              <span className="w-2 h-2 rounded-full bg-accent-bright" />
              <span>Multi-Tenant Pharmacy SaaS Platform</span>
            </div>

            <h1 className="text-3xl sm:text-5xl lg:text-6xl font-bold tracking-tight leading-[1.1] mb-6">
              Pharmacy,{" "}
              <span className="text-accent-bright">Connected.</span>
            </h1>

            <p className="text-slate-300 text-base sm:text-xl leading-relaxed mb-8 max-w-2xl mx-auto">
              Unify B2B pharmaceutical inventory operations, order fulfillment, and white-label digital storefronts under one modern, tenant-isolated SaaS foundation.
            </p>

            <div className="flex flex-col xs:flex-row items-center justify-center gap-3.5 mb-8">
              <Link to="/register" className="btn-secondary w-full xs:w-auto px-7 py-3.5 text-sm sm:text-base">
                Create Partner Account <FaArrowRight className="text-xs" />
              </Link>
              <Link
                to="/products"
                className="w-full xs:w-auto px-7 py-3.5 rounded-lg border border-white/25 bg-white/5 hover:bg-white/10 text-white font-semibold text-sm sm:text-base transition-all inline-flex items-center justify-center gap-2"
              >
                Explore Live Catalog
              </Link>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5"><FaCheckCircle className="text-accent-bright" /> Clean Tenant Isolation</span>
              <span className="inline-flex items-center gap-1.5"><FaCheckCircle className="text-accent-bright" /> Batch &amp; Expiry Visibility</span>
              <span className="inline-flex items-center gap-1.5"><FaCheckCircle className="text-accent-bright" /> Independent Storefront Branding</span>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Floating Interactive Product Showcase Stage */}
      <section className="-mt-14 sm:-mt-20 px-4 sm:px-6 relative z-10 pb-16 sm:pb-24">
        <div className="max-w-6xl mx-auto">
          <AppShellPreview />
        </div>
      </section>

      {/* 3. Asymmetric Bento Product Suite */}
      <section className="py-16 sm:py-24 bg-slate-50 border-y border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="max-w-2xl mb-12">
            <p className="text-xs font-bold uppercase tracking-wider text-secondary mb-2">
              {platform.name} Suite
            </p>
            <h2 className="text-3xl sm:text-4xl font-bold text-slate-900 tracking-tight mb-3">
              Three focused surfaces, zero operational overlap.
            </h2>
            <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
              Dedicated workspaces for pharmacy operators, retail &amp; institutional buyers, and platform super-administrators.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Large Primary Bento — Manage */}
            <div className="lg:col-span-7 bg-primary text-white rounded-2xl p-7 sm:p-9 flex flex-col justify-between relative overflow-hidden shadow-saas-md">
              <div className="absolute -right-12 -bottom-12 w-56 h-56 rounded-full bg-secondary/20 blur-2xl pointer-events-none" />
              <div className="relative">
                <div className="flex items-center justify-between gap-4 mb-6">
                  <PlatformLogo size="sm" variant="light" suiteProduct="manage" />
                  <span className="text-xs font-semibold text-teal-200 bg-white/10 border border-white/10 px-2.5 py-1 rounded-md">
                    Operations Hub
                  </span>
                </div>
                <h3 className="text-2xl font-bold tracking-tight mb-3">
                  {platform.suite.manage.name}
                </h3>
                <p className="text-slate-300 text-sm sm:text-base leading-relaxed max-w-xl mb-6">
                  Built for distributors and pharmacy teams to govern product catalogs, monitor 30-day expiry thresholds, advance orders cleanly, and audit staff roles.
                </p>
              </div>
              <div className="relative grid sm:grid-cols-3 gap-3 pt-4 border-t border-white/15">
                {[
                  ["Catalog Control", "Pricing, MRP & GST%"],
                  ["Stock Alerts", "Low inventory watchlists"],
                  ["Order States", "Confirmation to delivery"],
                ].map(([k, v]) => (
                  <div key={k} className="bg-white/5 border border-white/10 rounded-lg p-3">
                    <p className="text-xs font-bold text-accent-bright">{k}</p>
                    <p className="text-[11px] text-slate-300 mt-0.5">{v}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Right Stack — Store & Control */}
            <div className="lg:col-span-5 flex flex-col gap-5">
              <div className="flex-1 bg-white rounded-2xl border border-slate-200/90 p-7 shadow-saas-sm flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <span className="w-10 h-10 rounded-xl bg-secondary-light border border-secondary/20 flex items-center justify-center">
                      <FaStore className="text-secondary text-base" />
                    </span>
                    <span className="badge-info">{platform.suite.store.shortName}</span>
                  </div>
                  <h3 className="text-xl font-bold text-slate-900 mb-2">{platform.suite.store.name}</h3>
                  <p className="text-slate-600 text-sm leading-relaxed">
                    Every pharmacy operates an autonomous digital storefront with its own logo, colors, contact details, and customer portal.
                  </p>
                </div>
                <Link to="/products" className="text-sm font-semibold text-primary hover:text-secondary inline-flex items-center gap-1.5 mt-5 min-h-0">
                  Browse Storefront UI <FaArrowRight className="text-xs" />
                </Link>
              </div>

              <div className="flex-1 bg-white rounded-2xl border border-slate-200/90 p-7 shadow-saas-sm flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <span className="w-10 h-10 rounded-xl bg-primary-light border border-primary/15 flex items-center justify-center">
                      <FaShieldAlt className="text-primary text-base" />
                    </span>
                    <span className="badge-primary">{platform.suite.control.shortName}</span>
                  </div>
                  <h3 className="text-xl font-bold text-slate-900 mb-2">{platform.suite.control.name}</h3>
                  <p className="text-slate-600 text-sm leading-relaxed">
                    Super-Admin oversight console gated by dedicated platform credentials, displaying tenant status and platform metrics without tenant leakage.
                  </p>
                </div>
                <Link to="/platform" className="text-sm font-semibold text-primary hover:text-secondary inline-flex items-center gap-1.5 mt-5 min-h-0">
                  Open Governance Console <FaArrowRight className="text-xs" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4 & 5. Operations + Inventory & Order Pipeline Deep-Dive */}
      <section className="py-16 sm:py-24 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-20">
          {/* Row 1: Operations & Compliance */}
          <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-secondary mb-2">
                Pharmacy Operations
              </p>
              <h2 className="text-2xl sm:text-4xl font-bold text-slate-900 tracking-tight mb-4">
                Built around licensed B2B pharmacy workflows.
              </h2>
              <p className="text-slate-600 text-sm sm:text-base leading-relaxed mb-6">
                From drug license capture during buyer registration to automated GST slab calculations and role-gated team actions, every screen maps cleanly to real pharmaceutical wholesale operations.
              </p>
              <div className="grid sm:grid-cols-2 gap-4">
                {[
                  { icon: FaFileInvoiceDollar, title: "Itemized GST Billing", desc: "Supports 0%, 5%, 12%, 18%, and 28% tax brackets." },
                  { icon: FaLock, title: "Granular Access Control", desc: "Distinct roles for Owners, Staff, and Customers." },
                  { icon: FaBoxes, title: "Batch & Expiry Surveillance", desc: "Flags products within 30 days of expiration." },
                  { icon: FaTag, title: "Distributor vs MRP Margins", desc: "Clear wholesale pricing transparency at every step." },
                ].map(({ icon: Icon, title, desc }) => (
                  <div key={title} className="p-4 rounded-xl border border-slate-200/80 bg-slate-50/70">
                    <Icon className="text-secondary text-base mb-2" />
                    <h4 className="font-bold text-sm text-slate-900 mb-1">{title}</h4>
                    <p className="text-xs text-slate-500 leading-relaxed">{desc}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Clean Order Lifecycle React Component Showcase */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-saas-sm space-y-5">
              <div className="flex items-center justify-between border-b border-slate-200 pb-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Fulfillment Lifecycle</p>
                  <p className="text-base font-bold text-slate-900 mt-0.5">Order Pipeline Tracking</p>
                </div>
                <StatusBadge status="Shipped" />
              </div>

              <div className="space-y-2.5">
                {[
                  { stage: "Pending", detail: "Order placed with drug-licensed buyer validation", badge: "Pending" },
                  { stage: "Confirmed & Packed", detail: "Inventory checked, GST calculated, dispatch queued", badge: "Packed" },
                  { stage: "Shipped & Delivered", detail: "Tracking reference logged with buyer audit trail", badge: "Delivered" },
                ].map((row) => (
                  <div key={row.stage} className="bg-white border border-slate-200/80 rounded-xl p-4 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-bold text-slate-900">{row.stage}</p>
                      <p className="text-xs text-slate-500 mt-0.5">{row.detail}</p>
                    </div>
                    <StatusBadge status={row.badge} />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 6. Independent Storefront Separation Showcase */}
          <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
            <div className="order-2 lg:order-1 bg-primary-dark text-white rounded-2xl p-6 sm:p-8 border border-slate-800 shadow-saas-md space-y-5">
              <div className="flex items-center justify-between border-b border-white/10 pb-4">
                <span className="text-xs font-bold uppercase tracking-wider text-teal-300">
                  Tenant Brand Isolation
                </span>
                <FaPalette className="text-accent-bright" />
              </div>
              <div className="grid sm:grid-cols-2 gap-3.5">
                <div className="rounded-xl bg-white/5 border border-white/10 p-4">
                  <p className="text-xs font-bold text-white mb-1">Platform Layer</p>
                  <p className="text-[11px] text-slate-300 mb-3">Fixed Deep Navy &amp; Teal system UI on Manage &amp; Control.</p>
                  <div className="flex gap-1.5">
                    <span className="h-3 flex-1 rounded bg-primary-soft border border-white/20" />
                    <span className="h-3 flex-1 rounded bg-accent-bright" />
                  </div>
                </div>
                <div className="rounded-xl bg-white/5 border border-white/10 p-4">
                  <p className="text-xs font-bold text-white mb-1">Pharmacy Storefront</p>
                  <p className="text-[11px] text-slate-300 mb-3">Custom logo, store name, hex palette &amp; buyer contact.</p>
                  <div className="flex gap-1.5">
                    <span className="h-3 flex-1 rounded bg-indigo-500" />
                    <span className="h-3 flex-1 rounded bg-emerald-500" />
                  </div>
                </div>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Sanitized hex color bindings and strict URL scheme allowlists keep every pharmacy storefront distinct without modifying platform identity.
              </p>
            </div>

            <div className="order-1 lg:order-2">
              <p className="text-xs font-bold uppercase tracking-wider text-secondary mb-2">
                {platform.suite.store.name}
              </p>
              <h2 className="text-2xl sm:text-4xl font-bold text-slate-900 tracking-tight mb-4">
                Your pharmacy brand upfront. {platform.name} underneath.
              </h2>
              <p className="text-slate-600 text-sm sm:text-base leading-relaxed mb-6">
                Pharmacies keep their own name, crest, colors, drug license details, and customer relationships. Platform identity stays cleanly bounded in admin and governance consoles.
              </p>
              <ul className="space-y-3 text-sm text-slate-700">
                {[
                  "Tenant-configurable logo crest, header colors, and storefront contact blocks",
                  "Zero cross-tenant identity carryover across browser sessions",
                  "Responsive mobile-first catalog cards, cart stepper, and checkout",
                ].map((pt) => (
                  <li key={pt} className="flex items-start gap-2.5">
                    <FaCheckCircle className="text-secondary mt-1 flex-shrink-0" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* 7. Benefits & 3-Step Workflow */}
      <section className="py-16 sm:py-24 bg-slate-50 border-t border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <p className="text-xs font-bold uppercase tracking-wider text-secondary mb-2">How It Works</p>
            <h2 className="text-3xl font-bold text-slate-900 tracking-tight">
              From tenant onboarding to structured fulfillment
            </h2>
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            {WORKFLOW_STEPS.map((s) => (
              <div key={s.step} className="bg-white border border-slate-200/90 rounded-2xl p-7 shadow-saas-sm">
                <span className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-primary text-white font-bold text-sm tabular-nums mb-5">
                  {s.step}
                </span>
                <h3 className="text-lg font-bold text-slate-900 mb-2">{s.title}</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 8. Partner Onboarding CTA */}
      <section className="py-16 sm:py-20 px-4 sm:px-6 bg-white">
        <div className="max-w-6xl mx-auto bg-primary-dark bg-architectural-grid rounded-2xl sm:rounded-3xl p-8 sm:p-14 text-white flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8 shadow-saas-lg relative overflow-hidden">
          <div className="max-w-xl relative">
            <p className="text-xs font-bold uppercase tracking-wider text-accent-bright mb-2">
              {platform.tagline}
            </p>
            <h2 className="text-2xl sm:text-4xl font-bold tracking-tight mb-3">
              Ready to modernize your pharmacy operations?
            </h2>
            <p className="text-slate-300 text-sm sm:text-base leading-relaxed">
              Explore the buyer catalog, sign into your management workspace, or review tenant readiness inside {platform.suite.control.name}.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 relative flex-shrink-0 w-full lg:w-auto">
            <Link to="/register" className="btn-secondary px-6 py-3.5 flex-1 sm:flex-none">
              Partner Sign Up <FaArrowRight className="text-xs" />
            </Link>
            <Link
              to="/contact"
              className="px-6 py-3.5 rounded-lg border border-white/25 text-white font-semibold text-sm hover:bg-white/10 transition-all text-center flex-1 sm:flex-none"
            >
              Contact Team
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
