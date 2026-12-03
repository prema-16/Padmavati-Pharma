const mongoose = require("mongoose");
const Store = require("../models/Store");
const logger = require("./logger");

// Reserved system slugs that can NEVER be registered or resolved as a pharmacy tenant
const RESERVED_SLUGS = new Set([
  "admin",
  "superadmin",
  "api",
  "app",
  "billing",
  "platform",
  "health",
  "system",
  "auth",
  "null",
  "undefined",
  "root",
  "static",
  "public",
]);

// Legacy Padmavati storefront auto-mapping removed in Stage 2.7 clean-platform initialization.
const DEFAULT_PADMAVATI_LEGACY_HOSTS = [];

// Backend API hosts that represent shared infrastructure and MUST NEVER auto-resolve a tenant
const DEFAULT_SHARED_BACKEND_HOSTS = [
  "padmavati-pharma.onrender.com",
  "onrender.com",
  "localhost",
  "127.0.0.1",
];

// In-memory LRU-like tenant cache: key -> { store, cachedAt, expiresAt }
// 30 seconds TTL for fast resolution while keeping store status changes responsive
const TENANT_CACHE = new Map();
const CACHE_TTL_MS = 30000;
const MAX_CACHE_ENTRIES = 500;

class TenantError extends Error {
  constructor(message, statusCode = 400, code = "TENANT_ERROR") {
    super(message);
    this.name = "TenantError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * Normalizes slug to lowercased NFKC string
 */
function normalizeSlug(slug) {
  if (typeof slug !== "string") return "";
  return slug.trim().toLowerCase().normalize("NFKC");
}

/**
 * Validates slug syntax
 * 3-50 chars, lowercase letters, numbers, non-consecutive hyphens
 */
function isValidSlug(slug) {
  if (!slug || typeof slug !== "string") return false;
  const normalized = normalizeSlug(slug);
  if (normalized.length < 3 || normalized.length > 50) return false;
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(normalized);
}

/**
 * Checks if a slug is a reserved system keyword
 */
function isReservedSlug(slug) {
  if (!slug) return false;
  return RESERVED_SLUGS.has(normalizeSlug(slug));
}

/**
 * Validates 24-character hexadecimal MongoDB ObjectId
 */
function isValidObjectId(id) {
  if (!id || typeof id !== "string") return false;
  return /^[0-9a-fA-F]{24}$/.test(id.trim());
}

/**
 * Extracts clean hostname from URL string, Origin, Referer, or Host header.
 * Strips protocol, port, and trailing DNS root dots.
 */
function extractHostname(rawUrlOrHost) {
  if (!rawUrlOrHost || typeof rawUrlOrHost !== "string") return null;
  const trimmed = rawUrlOrHost.trim();
  try {
    let hostname = "";
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
      const parsed = new URL(trimmed);
      hostname = parsed.hostname.toLowerCase();
    } else {
      // Bare host:port or host (handle IPv6 [::1]:port properly)
      let withoutPort = trimmed;
      if (withoutPort.startsWith("[")) {
        const closingBracketIndex = withoutPort.indexOf("]");
        if (closingBracketIndex !== -1) {
          withoutPort = withoutPort.slice(1, closingBracketIndex);
        }
      } else {
        withoutPort = withoutPort.split(":")[0];
      }
      hostname = withoutPort.toLowerCase();
    }
    // Strip trailing DNS root dots (e.g. 'www.citychemists.in.' -> 'www.citychemists.in')
    return hostname.replace(/\.+$/, "") || null;
  } catch {
    return null;
  }
}

/**
 * Legacy Padmavati host allowlist disabled in Stage 2.7 (clean-platform start).
 * Retained as an empty set exporter only so older callers remain signature-compatible.
 */
function getPadmavatiLegacyHosts() {
  return new Set(DEFAULT_PADMAVATI_LEGACY_HOSTS);
}

/**
 * Returns set of shared backend API hostnames
 */
function getSharedBackendHosts() {
  const envHosts = process.env.SHARED_BACKEND_API_HOSTS
    ? process.env.SHARED_BACKEND_API_HOSTS.split(",").map((h) => h.trim().toLowerCase().replace(/\.+$/, "")).filter(Boolean)
    : [];
  return new Set([...DEFAULT_SHARED_BACKEND_HOSTS, ...envHosts]);
}

/**
 * Tenant Cache Management
 *
 * Implements defensive deep-cloning on store and retrieval so callers
 * cannot mutate the shared in-memory cache across requests.
 */
function getCachedTenant(key) {
  const entry = TENANT_CACHE.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    TENANT_CACHE.delete(key);
    return null;
  }
  // Return a deep clone with restored ObjectId _id so downstream aggregations match live DB docs
  const cloned = JSON.parse(JSON.stringify(entry.store));
  if (cloned && typeof cloned._id === "string" && mongoose.Types.ObjectId.isValid(cloned._id)) {
    cloned._id = new mongoose.Types.ObjectId(cloned._id);
  }
  return cloned;
}

function setCachedTenant(key, store) {
  if (TENANT_CACHE.size >= MAX_CACHE_ENTRIES) {
    // Delete oldest entry
    const oldestKey = TENANT_CACHE.keys().next().value;
    if (oldestKey) TENANT_CACHE.delete(oldestKey);
  }
  // Convert Mongoose document to plain JSON object before caching
  const plainStore = store.toObject ? store.toObject() : { ...store };
  TENANT_CACHE.set(key, {
    store: JSON.parse(JSON.stringify(plainStore)),
    cachedAt: Date.now(),
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

function invalidateTenantCache(keyOrId) {
  if (!keyOrId) return;
  const str = keyOrId.toString();
  for (const [k, entry] of TENANT_CACHE.entries()) {
    if (
      k === str ||
      entry.store?._id?.toString() === str ||
      entry.store?.slug === str ||
      entry.store?.customDomain?.domain === str
    ) {
      TENANT_CACHE.delete(k);
    }
  }
}

function clearTenantCache() {
  TENANT_CACHE.clear();
}

/**
 * Resolves a Store document from a single selector source (ID, Slug, or Hostname)
 */
async function resolveSingleSource({ id, slug, host, pathSlug }) {
  // 1. By ID
  if (id) {
    if (!isValidObjectId(id)) {
      throw new TenantError("Invalid tenant ID format. Must be a 24-character hexadecimal ID.", 400, "INVALID_TENANT_ID");
    }
    const cacheKey = `id:${id}`;
    const cached = getCachedTenant(cacheKey);
    if (cached) return cached;

    const store = await Store.findById(id);
    if (store) setCachedTenant(cacheKey, store);
    return store;
  }

  // 2. By Path Slug or Header Slug
  const candidateSlug = slug || pathSlug;
  if (candidateSlug) {
    const normalized = normalizeSlug(candidateSlug);
    if (isReservedSlug(normalized)) {
      throw new TenantError(`Reserved slug '${normalized}' cannot be used as a pharmacy tenant.`, 400, "RESERVED_TENANT_SLUG");
    }
    if (!isValidSlug(normalized)) {
      throw new TenantError(`Invalid tenant slug format: '${candidateSlug}'.`, 400, "INVALID_TENANT_SLUG");
    }

    const cacheKey = `slug:${normalized}`;
    const cached = getCachedTenant(cacheKey);
    if (cached) return cached;

    const store = await Store.findOne({ slug: normalized });
    if (store) setCachedTenant(cacheKey, store);
    return store;
  }

  // 3. By Storefront Hostname
  if (host) {
    const cleanHost = extractHostname(host);
    if (!cleanHost) return null;

    // A. Explicit shared backend host guard: Never resolve a tenant on shared API infrastructure
    const sharedHosts = getSharedBackendHosts();
    if (sharedHosts.has(cleanHost)) {
      // Hitting the backend host directly without tenant headers/slugs
      return null;
    }

    // Legacy Padmavati host / isTenantOne auto-resolution disabled in Stage 2.7:
    // Storefronts resolve strictly via verified custom domains, *.platform subdomains, or explicit slug/id selectors.

    // C. Check verified custom domain
    const domainCacheKey = `domain:${cleanHost}`;
    const cachedDomain = getCachedTenant(domainCacheKey);
    if (cachedDomain) return cachedDomain;

    const customStore = await Store.findOne({
      "customDomain.domain": cleanHost,
    });

    if (customStore) {
      if (!customStore.customDomain?.isVerified) {
        throw new TenantError(
          `Custom domain '${cleanHost}' is not verified for this pharmacy.`,
          404,
          "UNVERIFIED_CUSTOM_DOMAIN"
        );
      }
      setCachedTenant(domainCacheKey, customStore);
      return customStore;
    }

    // D. Check development *.localhost subdomain: <slug>.localhost
    if (cleanHost.endsWith(".localhost")) {
      const localSubdomain = cleanHost.slice(0, -".localhost".length);
      if (localSubdomain && !localSubdomain.includes(".")) {
        if (isReservedSlug(localSubdomain)) {
          throw new TenantError(`Reserved subdomain '${localSubdomain}' is not a pharmacy tenant.`, 400, "RESERVED_SUBDOMAIN");
        }
        if (isValidSlug(localSubdomain)) {
          const localCacheKey = `slug:${localSubdomain}`;
          const cachedLocal = getCachedTenant(localCacheKey);
          if (cachedLocal) return cachedLocal;

          const localStore = await Store.findOne({ slug: localSubdomain });
          if (localStore) {
            setCachedTenant(localCacheKey, localStore);
            return localStore;
          }
        }
      }
    }

    // E. Check platform subdomain: <slug>.platform.domain
    const platformDomain = (process.env.PLATFORM_DOMAIN || "saasplatform.com").toLowerCase();
    if (cleanHost.endsWith(`.${platformDomain}`)) {
      const subdomain = cleanHost.replace(`.${platformDomain}`, "");
      if (subdomain && !subdomain.includes(".")) {
        if (isReservedSlug(subdomain)) {
          throw new TenantError(`Reserved subdomain '${subdomain}' is not a pharmacy tenant.`, 400, "RESERVED_SUBDOMAIN");
        }
        if (isValidSlug(subdomain)) {
          const subCacheKey = `slug:${subdomain}`;
          const cachedSub = getCachedTenant(subCacheKey);
          if (cachedSub) return cachedSub;

          const subStore = await Store.findOne({ slug: subdomain });
          if (subStore) {
            setCachedTenant(subCacheKey, subStore);
            return subStore;
          }
        }
      }
    }

    // E. Unrecognized storefront host: Fail closed with 404
    throw new TenantError(
      `Pharmacy tenant not found for requested storefront host '${cleanHost}'.`,
      404,
      "TENANT_NOT_FOUND"
    );
  }

  return null;
}

/**
 * Validates store operational status
 */
function assertStoreOperational(store) {
  if (!store) {
    throw new TenantError("Pharmacy tenant not found.", 404, "TENANT_NOT_FOUND");
  }

  if (store.status === "archived") {
    throw new TenantError("Pharmacy tenant not found.", 404, "TENANT_ARCHIVED");
  }

  if (store.status === "suspended") {
    throw new TenantError(
      "This pharmacy account has been suspended. Please contact platform administration.",
      403,
      "TENANT_SUSPENDED"
    );
  }

  if (store.status === "pending_verification") {
    throw new TenantError(
      "This pharmacy account is pending verification and cannot process requests at this time.",
      403,
      "TENANT_PENDING_VERIFICATION"
    );
  }

  if (store.status !== "active") {
    throw new TenantError(
      `This pharmacy account is currently unavailable (status: ${store.status}).`,
      403,
      "TENANT_UNAVAILABLE"
    );
  }
}

/**
 * Main Tenant Resolution Engine
 *
 * Inspects all provided selectors (id, slug, host, pathSlug).
 * Detects conflicts: if multiple selectors point to different stores, throws 400 Conflict.
 * Validates operational status.
 */
async function resolveTenant(selectors = {}) {
  const { id, slug, host, pathSlug } = selectors;

  // Track all resolved store candidates to detect conflicts
  const candidateStores = [];
  const selectorSources = [];

  if (id) {
    const storeById = await resolveSingleSource({ id });
    if (!storeById) {
      throw new TenantError(`Pharmacy tenant with ID '${id}' not found.`, 404, "TENANT_NOT_FOUND");
    }
    candidateStores.push(storeById);
    selectorSources.push(`X-Store-Id: ${id}`);
  }

  if (slug) {
    const storeBySlug = await resolveSingleSource({ slug });
    if (!storeBySlug) {
      throw new TenantError(`Pharmacy tenant with slug '${slug}' not found.`, 404, "TENANT_NOT_FOUND");
    }
    candidateStores.push(storeBySlug);
    selectorSources.push(`X-Store-Slug: ${slug}`);
  }

  if (pathSlug) {
    const storeByPath = await resolveSingleSource({ pathSlug });
    if (!storeByPath) {
      throw new TenantError(`Pharmacy tenant with path slug '${pathSlug}' not found.`, 404, "TENANT_NOT_FOUND");
    }
    candidateStores.push(storeByPath);
    selectorSources.push(`Path: /stores/${pathSlug}`);
  }

  if (host) {
    const storeByHost = await resolveSingleSource({ host });
    if (storeByHost) {
      candidateStores.push(storeByHost);
      selectorSources.push(`Host: ${host}`);
    }
  }

  // 1. If no store was found from any source
  if (candidateStores.length === 0) {
    return null;
  }

  // 2. CONFLICT CHECK: All resolved candidates MUST have the exact same _id
  const firstStoreId = candidateStores[0]._id.toString();
  for (let i = 1; i < candidateStores.length; i++) {
    const nextStoreId = candidateStores[i]._id.toString();
    if (firstStoreId !== nextStoreId) {
      logger.warn("Tenant selector conflict detected", {
        sources: selectorSources,
        storeA: firstStoreId,
        storeB: nextStoreId,
      });
      throw new TenantError(
        `Conflicting tenant identifiers provided: multiple selectors resolved to different pharmacy tenants (${selectorSources.join(", ")}).`,
        400,
        "TENANT_CONFLICT"
      );
    }
  }

  // 3. Operational status check
  const resolvedStore = candidateStores[0];
  assertStoreOperational(resolvedStore);

  return resolvedStore;
}

module.exports = {
  resolveTenant,
  resolveSingleSource,
  assertStoreOperational,
  normalizeSlug,
  isValidSlug,
  isReservedSlug,
  isValidObjectId,
  extractHostname,
  getPadmavatiLegacyHosts,
  getSharedBackendHosts,
  invalidateTenantCache,
  clearTenantCache,
  RESERVED_SLUGS,
  TenantError,
};
