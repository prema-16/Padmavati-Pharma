import test from "node:test";
import assert from "node:assert/strict";
import { PLATFORM_BRAND, DEFAULT_TENANT_PROFILE, buildPageTitle } from "../src/config/brand.js";
import { sanitizeBrandColor, sanitizeBrandUrl, resolveTenantBranding, extractPreviewSlugFromSearch } from "../src/utils/tenantBrand.js";

test("PLATFORM_BRAND defines centralized Veyora identity without legacy Padmavati, PD Nexora, or trademark symbols", () => {
  assert.equal(PLATFORM_BRAND.name, "Veyora");
  assert.equal(PLATFORM_BRAND.monogram, "V");
  assert.equal(PLATFORM_BRAND.tagline, "Pharmacy, Connected.");
  assert.equal(PLATFORM_BRAND.colors.primary, "#10283F");
  assert.equal(PLATFORM_BRAND.colors.accent, "#0D9488");
  assert.equal(PLATFORM_BRAND.colors.white, "#FFFFFF");

  assert.equal(PLATFORM_BRAND.suite.manage.name, "Veyora Manage");
  assert.equal(PLATFORM_BRAND.suite.store.name, "Veyora Store");
  assert.equal(PLATFORM_BRAND.suite.control.name, "Veyora Control");

  const serialized = JSON.stringify({ PLATFORM_BRAND, DEFAULT_TENANT_PROFILE });
  assert.equal(/padmavati/i.test(serialized), false);
  assert.equal(/pd\s*nexora/i.test(serialized), false);
  assert.equal(/[®™]/.test(serialized), false);
});

test("DEFAULT_TENANT_PROFILE starts unconfigured with no hardcoded pharmacy contact info", () => {
  assert.equal(DEFAULT_TENANT_PROFILE.isConfigured, false);
  assert.equal(DEFAULT_TENANT_PROFILE.contact.email, "");
  assert.equal(DEFAULT_TENANT_PROFILE.contact.phone, "");
  assert.equal(DEFAULT_TENANT_PROFILE.address.street, "");
});

test("resolveTenantBranding isolates custom pharmacy branding without altering PLATFORM_BRAND", () => {
  const customPharmacy = {
    name: "Sunrise Meds",
    slug: "sunrise-meds",
    status: "active",
    drugLicenseNumber: "DL-PUNE-2044",
    branding: {
      logo: "https://cdn.example.invalid/logo.png",
      primaryColor: "#7C3AED",
      secondaryColor: "#059669",
      tagline: "24/7 Wholesale Fulfillment in Pune",
    },
    contact: {
      email: "orders@sunrise-meds.invalid",
      phone: "+91 9000011111",
    },
    address: {
      street: "42 MG Road",
      city: "Pune",
      state: "Maharashtra",
      zipCode: "411001",
    },
  };

  const resolved = resolveTenantBranding(customPharmacy);
  assert.equal(resolved.isConfigured, true);
  assert.equal(resolved.name, "Sunrise Meds");
  assert.equal(resolved.branding.primaryColor, "#7C3AED");
  assert.equal(resolved.branding.secondaryColor, "#059669");
  assert.equal(resolved.branding.logo, "https://cdn.example.invalid/logo.png");
  assert.equal(resolved.contact.email, "orders@sunrise-meds.invalid");
  assert.match(resolved.formattedAddress, /42 MG Road, Pune/);

  // Platform identity must remain untouched
  assert.equal(PLATFORM_BRAND.name, "Veyora");
  assert.equal(PLATFORM_BRAND.colors.primary, "#10283F");
});

test("tenant switching cleanly replaces previous tenant details with zero cross-tenant bleed", () => {
  const storeA = {
    name: "Alpha Pharma",
    slug: "alpha-pharma",
    status: "active",
    branding: {
      logo: "/uploads/alpha.png",
      primaryColor: "#2563EB",
      secondaryColor: "#10B981",
      tagline: "Alpha Tagline",
    },
    contact: { email: "alpha@example.invalid", phone: "+91 1111111111" },
    address: { city: "Nashik", state: "Maharashtra" },
  };
  const storeB = {
    name: "Beta Chemist",
    slug: "beta-chemist",
    status: "active",
    branding: {},
    contact: { email: "beta@example.invalid" },
  };

  const a = resolveTenantBranding(storeA);
  const b = resolveTenantBranding(storeB);
  assert.equal(a.name, "Alpha Pharma");
  assert.equal(b.name, "Beta Chemist");
  assert.equal(b.branding.logo, "");
  assert.equal(b.branding.primaryColor, PLATFORM_BRAND.colors.primary);
  assert.equal(b.contact.phone, "");
  assert.equal(b.formattedAddress, "");
});

test("resolveTenantBranding fails closed on suspended, archived, pending, missing, or unavailable stores", () => {
  for (const status of ["suspended", "archived", "pending_verification"]) {
    const blocked = resolveTenantBranding({
      name: "Suspended Pharmacy",
      slug: "suspended-pharma",
      status,
      branding: { primaryColor: "#DC2626", logo: "https://cdn.example.invalid/x.png" },
      contact: { email: "leak@example.invalid", phone: "9999999999" },
    });
    assert.equal(blocked.isConfigured, false);
    assert.equal(blocked.unavailableReason, status);
    assert.equal(blocked.name, DEFAULT_TENANT_PROFILE.name);
    assert.equal(blocked.branding.logo, "");
    assert.equal(blocked.contact.email, "");
  }

  const missing = resolveTenantBranding(null);
  assert.equal(missing.isConfigured, false);
  assert.equal(missing.unavailableReason, null);
});

test("sanitizeBrandColor and sanitizeBrandUrl neutralize malformed colors and unsafe URL schemes", () => {
  assert.equal(sanitizeBrandColor("#0D9488", "#10283F"), "#0D9488");
  assert.equal(sanitizeBrandColor("javascript:alert(1)", "#10283F"), "#10283F");
  assert.equal(sanitizeBrandColor("red", "#10283F"), "#10283F");
  assert.equal(sanitizeBrandColor("#123", "#10283F"), "#10283F");

  assert.equal(sanitizeBrandUrl("https://cdn.example.invalid/logo.png"), "https://cdn.example.invalid/logo.png");
  assert.equal(sanitizeBrandUrl("/uploads/store-logo.png"), "/uploads/store-logo.png");
  assert.equal(sanitizeBrandUrl("data:image/png;base64,iVBORw0KGgo="), "data:image/png;base64,iVBORw0KGgo=");
  assert.equal(sanitizeBrandUrl("javascript:alert(document.cookie)"), "");
  assert.equal(sanitizeBrandUrl("data:image/svg+xml,<svg onload=alert(1)>"), "");
  assert.equal(sanitizeBrandUrl("//evil.example.invalid/logo.png"), "");
});

test("buildPageTitle formats suite and tenant page titles consistently", () => {
  assert.equal(buildPageTitle("Home", { suite: "store" }), "Home | Veyora Store");
  assert.equal(
    buildPageTitle("Catalog", { suite: "store", tenantName: "Sunrise Meds" }),
    "Catalog | Sunrise Meds · Veyora Store"
  );
  assert.equal(
    buildPageTitle("Dashboard", { suite: "manage", tenantName: "Sunrise Meds" }),
    "Dashboard | Sunrise Meds · Veyora Manage"
  );
  assert.equal(buildPageTitle("Governance Console", { suite: "control" }), "Governance Console | Veyora Control");
});

test("extractPreviewSlugFromSearch normalizes preview slug query safely without mutating globals", () => {
  assert.equal(extractPreviewSlugFromSearch("?store=Pharmacy-Alpha"), "pharmacy-alpha");
  assert.equal(extractPreviewSlugFromSearch("?foo=1&store=%20beta-chemists%20"), "beta-chemists");
  assert.equal(extractPreviewSlugFromSearch(""), "");
  assert.equal(extractPreviewSlugFromSearch("?page=2"), "");
});
