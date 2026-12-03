const {
  resolveTenant,
  extractHostname,
  getSharedBackendHosts,
  TenantError,
} = require("../utils/tenantResolution");
const logger = require("../utils/logger");

/**
 * Checks whether debug tenant headers should be emitted in the response.
 * Disabled by default in production; enabled in dev/test or when explicitly opt-in.
 */
function shouldExposeTenantDebugHeaders() {
  if (process.env.EXPOSE_TENANT_DEBUG_HEADERS === "true") return true;
  if (process.env.EXPOSE_TENANT_DEBUG_HEADERS === "false") return false;
  return process.env.NODE_ENV !== "production";
}

/**
 * Checks if a request targets an explicitly exempt platform administration or infrastructure route.
 * Uses normalized originalUrl to prevent sub-router path confusion and requires exact slash boundaries.
 */
function isPlatformRoute(req) {
  const rawUrl = req.originalUrl || req.url || "";
  const pathname = rawUrl.split("?")[0].replace(/\/+$/, "") || "/";

  // Top-level root endpoint (API welcome info)
  if (pathname === "/") {
    return true;
  }

  // Exact match or strict slash boundary prefix
  const exemptPrefixes = ["/api/health", "/api/platform", "/api/superadmin"];
  return exemptPrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

/**
 * Extracts candidate selectors from Express request object.
 * Resolves trusted effective host: prefers Origin, then Referer, then Express-validated req.hostname.
 */
function extractSelectors(req) {
  const id = req.headers["x-store-id"];
  const slug = req.headers["x-store-slug"];
  const pathSlug = req.params?.storeSlug;

  // Prefer browser-attested storefront Origin, then Referer, then Express-validated req.hostname (trust proxy aware)
  const host =
    req.headers["origin"] ||
    req.headers["referer"] ||
    req.hostname ||
    req.headers["host"];

  return { id, slug, pathSlug, host };
}

/**
 * Safely binds tenant context properties to the Express request object with immutability guards.
 */
function bindTenantContext(req, res, store) {
  if (!store) return;

  // Make req.store and req.storeId non-writable to prevent accidental downstream overwrites
  Object.defineProperty(req, "store", {
    value: store,
    writable: false,
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(req, "storeId", {
    value: store._id,
    writable: false,
    configurable: true,
    enumerable: true,
  });

  if (shouldExposeTenantDebugHeaders()) {
    res.setHeader("X-Store-Id", store._id.toString());
    res.setHeader("X-Store-Slug", store.slug);
  }
}

/**
 * Mandatory Tenant Context Middleware
 *
 * Fails closed if tenant context is missing, invalid, conflicting, or inactive.
 * Sets req.store and req.storeId.
 */
async function requireTenantContext(req, res, next) {
  // If route is an explicitly isolated platform route, skip tenant resolution
  if (isPlatformRoute(req)) {
    return next();
  }

  const selectors = extractSelectors(req);

  try {
    const store = await resolveTenant(selectors);

    if (!store) {
      return res.status(400).json({
        success: false,
        message:
          "Missing or unresolvable pharmacy tenant identifier. Requests must provide X-Store-Slug, X-Store-Id, or a recognized storefront origin.",
        code: "MISSING_TENANT_CONTEXT",
      });
    }

    // Bind immutable tenant context to request
    bindTenantContext(req, res, store);

    return next();
  } catch (err) {
    if (err instanceof TenantError) {
      return res.status(err.statusCode).json({
        success: false,
        message: err.message,
        code: err.code,
      });
    }

    logger.error("Unhandled error during tenant resolution", {
      error: err.message,
      stack: err.stack,
      selectors,
    });

    return res.status(500).json({
      success: false,
      message: "An internal server error occurred while resolving pharmacy tenant.",
      code: "TENANT_RESOLUTION_ERROR",
    });
  }
}

/**
 * Optional Tenant Context Middleware
 *
 * Attempts resolution if tenant hints are present.
 * If selectors are present and invalid/conflicting/suspended, fails closed.
 * If NO selectors are present, proceeds with req.store = null.
 */
async function resolveOptionalTenantContext(req, res, next) {
  if (isPlatformRoute(req)) {
    req.store = null;
    req.storeId = null;
    return next();
  }

  const selectors = extractSelectors(req);
  const cleanHost = selectors.host ? extractHostname(selectors.host) : null;
  const hasHostSelector = Boolean(cleanHost && !getSharedBackendHosts().has(cleanHost));
  const hasExplicitSelector = Boolean(
    selectors.id || selectors.slug || selectors.pathSlug || req.headers["origin"] || req.headers["referer"] || hasHostSelector
  );

  if (!hasExplicitSelector) {
    req.store = null;
    req.storeId = null;
    return next();
  }

  try {
    const store = await resolveTenant(selectors);
    if (store) {
      bindTenantContext(req, res, store);
    } else {
      req.store = null;
      req.storeId = null;
    }

    return next();
  } catch (err) {
    if (err instanceof TenantError) {
      return res.status(err.statusCode).json({
        success: false,
        message: err.message,
        code: err.code,
      });
    }

    return res.status(500).json({
      success: false,
      message: "An internal server error occurred while resolving pharmacy tenant.",
      code: "TENANT_RESOLUTION_ERROR",
    });
  }
}

module.exports = {
  requireTenantContext,
  resolveOptionalTenantContext,
  isPlatformRoute,
  extractSelectors,
  shouldExposeTenantDebugHeaders,
};
