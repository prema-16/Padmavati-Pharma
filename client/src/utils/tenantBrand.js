import { DEFAULT_TENANT_PROFILE } from "../config/brand.js";

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const SAFE_RELATIVE_PATH_RE = /^\/(?!\/)[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=%-]+$/;
const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/i;

/**
 * Sanitizes hex color strings before binding to storefront CSS custom properties.
 */
export function sanitizeBrandColor(value, fallback) {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

/**
 * Sanitizes tenant logo/favicon URLs to block javascript:, vbscript:, HTML, or active SVG script vectors.
 */
export function sanitizeBrandUrl(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";

  if (SAFE_DATA_IMAGE_RE.test(trimmed)) return trimmed;
  if (SAFE_RELATIVE_PATH_RE.test(trimmed)) return trimmed;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.href;
    }
    return "";
  } catch {
    return "";
  }
}

/**
 * Resolves an independent pharmacy tenant branding profile from server-resolved Store metadata
 * without mutating the centralized Veyora platform brand configuration.
 * Suspended, archived, or unverified stores fail closed to the neutral unconfigured profile.
 */
export function resolveTenantBranding(rawStore) {
  if (!rawStore || typeof rawStore !== "object" || !rawStore.name) {
    return {
      ...DEFAULT_TENANT_PROFILE,
      isConfigured: false,
      unavailableReason: null,
    };
  }

  if (rawStore.status && rawStore.status !== "active") {
    return {
      ...DEFAULT_TENANT_PROFILE,
      isConfigured: false,
      unavailableReason: rawStore.status,
    };
  }

  const primaryColor = sanitizeBrandColor(
    rawStore.branding?.primaryColor,
    DEFAULT_TENANT_PROFILE.branding.primaryColor
  );
  const secondaryColor = sanitizeBrandColor(
    rawStore.branding?.secondaryColor,
    DEFAULT_TENANT_PROFILE.branding.secondaryColor
  );
  const safeLogo = sanitizeBrandUrl(rawStore.branding?.logo);
  const safeFavicon = sanitizeBrandUrl(rawStore.branding?.favicon);

  const address = {
    street: typeof rawStore.address?.street === "string" ? rawStore.address.street.trim() : "",
    city: typeof rawStore.address?.city === "string" ? rawStore.address.city.trim() : "",
    state: typeof rawStore.address?.state === "string" ? rawStore.address.state.trim() : "",
    zipCode: typeof rawStore.address?.zipCode === "string" ? rawStore.address.zipCode.trim() : "",
    country: typeof rawStore.address?.country === "string" ? rawStore.address.country.trim() : "",
  };

  const formattedAddress = [address.street, address.city, address.state, address.zipCode, address.country]
    .filter(Boolean)
    .join(", ");

  const cleanTagline =
    typeof rawStore.branding?.tagline === "string" && rawStore.branding.tagline.trim()
      ? rawStore.branding.tagline.trim()
      : DEFAULT_TENANT_PROFILE.branding.tagline;

  return {
    isConfigured: true,
    isPreview: Boolean(rawStore._previewMode),
    unavailableReason: null,
    name: String(rawStore.name).trim(),
    shortName: rawStore.shortName ? String(rawStore.shortName).trim() : String(rawStore.name).trim(),
    slug: typeof rawStore.slug === "string" ? rawStore.slug.trim() : "",
    legalBusinessName: typeof rawStore.legalBusinessName === "string" ? rawStore.legalBusinessName.trim() : "",
    drugLicenseNumber: typeof rawStore.drugLicenseNumber === "string" ? rawStore.drugLicenseNumber.trim() : "",
    tagline: cleanTagline,
    branding: {
      logo: safeLogo,
      favicon: safeFavicon,
      primaryColor,
      secondaryColor,
      tagline: cleanTagline,
    },
    contact: {
      email: typeof rawStore.contact?.email === "string" ? rawStore.contact.email.trim() : "",
      phone: typeof rawStore.contact?.phone === "string" ? rawStore.contact.phone.trim() : "",
      whatsapp:
        typeof rawStore.contact?.whatsapp === "string"
          ? rawStore.contact.whatsapp.trim()
          : typeof rawStore.contact?.phone === "string"
            ? rawStore.contact.phone.trim()
            : "",
      hours:
        typeof rawStore.contact?.hours === "string" && rawStore.contact.hours.trim()
          ? rawStore.contact.hours.trim()
          : DEFAULT_TENANT_PROFILE.contact.hours,
    },
    address,
    formattedAddress,
    settings: {
      currency: typeof rawStore.settings?.currency === "string" ? rawStore.settings.currency.trim() : "INR",
      minOrderAmount: typeof rawStore.settings?.minOrderAmount === "number" ? rawStore.settings.minOrderAmount : 0,
    },
  };
}

/**
 * Extracts optional development/preview ?store=<slug> parameter from query string.
 */
export function extractPreviewSlugFromSearch(search = "") {
  if (typeof search !== "string" || !search) return "";
  try {
    const params = new URLSearchParams(search);
    const raw = params.get("store");
    if (!raw || typeof raw !== "string") return "";
    return raw.trim().toLowerCase().normalize("NFKC");
  } catch {
    return "";
  }
}
