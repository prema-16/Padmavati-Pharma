/**
 * Centralized Veyora Platform Brand Configuration.
 *
 * Single source of truth for platform identity, product suite naming,
 * color palette, typography, and neutral unconfigured tenant defaults.
 * Individual pharmacy tenant branding is resolved independently via
 * TenantBrandContext and must never mutate PLATFORM_BRAND.
 */

export const PLATFORM_BRAND = Object.freeze({
  name: "Veyora",
  monogram: "V",
  wordmark: Object.freeze({
    primary: "Veyora",
    secondary: "",
  }),
  tagline: "Pharmacy, Connected.",
  shortDescription:
    "Multi-tenant pharmacy operations platform uniting catalog control, B2B wholesale workflows, and independent pharmacy storefronts.",
  colors: Object.freeze({
    primary: "#10283F",
    primaryDark: "#0B1D2E",
    primaryMid: "#183856",
    primaryLight: "#EAF0F6",
    accent: "#0D9488",
    accentBright: "#14B8A6",
    accentDark: "#0F766E",
    accentLight: "#E6F7F5",
    white: "#FFFFFF",
    surface: "#F8FAFC",
    border: "#E2E8F0",
  }),
  suite: Object.freeze({
    manage: Object.freeze({
      id: "manage",
      name: "Veyora Manage",
      shortName: "Manage",
      subtitle: "Pharmacy management",
      description: "Inventory, orders, catalog pricing, and staff operations for connected pharmacies.",
    }),
    store: Object.freeze({
      id: "store",
      name: "Veyora Store",
      shortName: "Store",
      subtitle: "Pharmacy storefront",
      description: "Tenant-branded digital storefront preserving each pharmacy's independent identity.",
    }),
    control: Object.freeze({
      id: "control",
      name: "Veyora Control",
      shortName: "Control",
      subtitle: "Super Admin",
      description: "Super-admin workspace for onboarding tenants, monitoring platform health, and governing access.",
    }),
  }),
  footerAttribution: "Powered by Veyora",
});

/**
 * Neutral default profile used when no specific pharmacy tenant store
 * configuration is active in the current storefront session.
 * Contains zero legacy Padmavati copy or hardcoded production contact details.
 */
export const DEFAULT_TENANT_PROFILE = Object.freeze({
  isConfigured: false,
  name: "Your Pharmacy Storefront",
  shortName: "Pharmacy Store",
  slug: "",
  tagline: "Configure your pharmacy storefront name, logo, colors, and contact details independently.",
  establishedLabel: "Multi-Tenant Pharmacy Storefront",
  branding: Object.freeze({
    logo: "",
    favicon: "",
    primaryColor: PLATFORM_BRAND.colors.primary,
    secondaryColor: PLATFORM_BRAND.colors.accent,
    tagline: "Licensed wholesale and retail medicine fulfillment",
  }),
  contact: Object.freeze({
    email: "",
    phone: "",
    whatsapp: "",
    hours: "Mon – Sat · Standard pharmacy business hours",
  }),
  address: Object.freeze({
    street: "",
    city: "",
    state: "",
    zipCode: "",
    country: "",
  }),
});

/**
 * Formats a concise document title using Veyora suite conventions.
 * Keeps platform shell titles consistent while respecting active tenant names on storefronts.
 */
export function buildPageTitle(pageTitle, { suite = "store", tenantName = "" } = {}) {
  const cleanPage = typeof pageTitle === "string" ? pageTitle.trim() : "";

  if (suite === "manage") {
    const scope = tenantName ? `${tenantName} · ${PLATFORM_BRAND.suite.manage.name}` : PLATFORM_BRAND.suite.manage.name;
    return cleanPage ? `${cleanPage} | ${scope}` : scope;
  }

  if (suite === "control") {
    return cleanPage ? `${cleanPage} | ${PLATFORM_BRAND.suite.control.name}` : PLATFORM_BRAND.suite.control.name;
  }

  if (suite === "platform") {
    return cleanPage ? `${cleanPage} | ${PLATFORM_BRAND.name}` : `${PLATFORM_BRAND.name} — ${PLATFORM_BRAND.tagline}`;
  }

  // Storefront route title: uses configured pharmacy identity when present, cleanly referencing Veyora Store
  const storefrontLabel = tenantName && tenantName !== DEFAULT_TENANT_PROFILE.name
    ? `${tenantName} · ${PLATFORM_BRAND.suite.store.name}`
    : PLATFORM_BRAND.suite.store.name;

  return cleanPage ? `${cleanPage} | ${storefrontLabel}` : storefrontLabel;
}
