import { createContext, useContext, useEffect, useMemo, useState, useCallback, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import axios from "axios";
import { DEFAULT_TENANT_PROFILE, PLATFORM_BRAND } from "../config/brand";
import {
  sanitizeBrandColor,
  sanitizeBrandUrl,
  resolveTenantBranding,
  extractPreviewSlugFromSearch,
} from "../utils/tenantBrand";
import { BASE_URL, setActiveTenantSlug } from "../services/api";
import { imgUrl } from "../services/imageHelper";
import { clearCrossTenantSession, syncStaffStoreContext } from "../redux/slices/authSlice";
import { resetCart } from "../redux/slices/cartSlice";

export { sanitizeBrandColor, sanitizeBrandUrl, resolveTenantBranding };

const LEGACY_TENANT_STORAGE_KEYS = ["pd_nexora_tenant_config", "veyora_tenant_config"];

const TenantBrandContext = createContext({
  platform: PLATFORM_BRAND,
  tenant: DEFAULT_TENANT_PROFILE,
  tenantLoading: false,
  tenantError: null,
  setTenantConfig: () => { },
  resetTenantConfig: () => { },
  refreshTenantConfig: () => { },
});

/**
 * Resolves and holds strictly in-memory server-authoritative pharmacy tenant metadata.
 * Refuses to persist tenant configuration in localStorage or global window properties
 * so one pharmacy's branding and session can never bleed into another.
 */
export function TenantBrandProvider({ initialStore = null, children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { user, token } = useSelector((s) => s.auth);

  const urlPreviewSlug = extractPreviewSlugFromSearch(location.search);
  const [sessionPreviewSlug, setSessionPreviewSlug] = useState(() => urlPreviewSlug);
  const [rawTenant, setRawTenant] = useState(() => initialStore || null);
  const [tenantLoading, setTenantLoading] = useState(() => !initialStore);
  const [tenantError, setTenantError] = useState(null);
  const [reloadSeq, setReloadSeq] = useState(0);

  const defaultFaviconRef = useRef(null);
  const previousSlugRef = useRef("");
  const lastFetchedTargetRef = useRef(null);
  const pathnameRef = useRef(location.pathname);
  pathnameRef.current = location.pathname;
  const searchRef = useRef(location.search);
  searchRef.current = location.search;
  const hashRef = useRef(location.hash);
  hashRef.current = location.hash;
  const authSnapshotRef = useRef({ user, token });
  authSnapshotRef.current = { user, token };

  // Purge any previously persisted tenant storage entry on mount
  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        LEGACY_TENANT_STORAGE_KEYS.forEach((key) => window.localStorage.removeItem(key));
      } catch {
        // Ignore storage restrictions
      }
    }
  }, []);

  // Synchronize URL ?store=<slug> transitions into in-memory preview slug without losing SPA navigation
  useEffect(() => {
    if (!urlPreviewSlug) return;
    if (urlPreviewSlug === "reset" || urlPreviewSlug === "none") {
      setSessionPreviewSlug("");
      setActiveTenantSlug("");
      setRawTenant(null);
      setTenantError(null);
      lastFetchedTargetRef.current = null;
      if (authSnapshotRef.current.user?.userType === "customer") {
        dispatch(clearCrossTenantSession());
        dispatch(resetCart());
      }
      const nextParams = new URLSearchParams(location.search);
      nextParams.delete("store");
      const cleanQs = nextParams.toString();
      navigate(`${location.pathname}${cleanQs ? `?${cleanQs}` : ""}`, { replace: true });
      return;
    }
    if (urlPreviewSlug !== sessionPreviewSlug) {
      setSessionPreviewSlug(urlPreviewSlug);
      setActiveTenantSlug(urlPreviewSlug);
      lastFetchedTargetRef.current = null;
    }
  }, [urlPreviewSlug, sessionPreviewSlug, dispatch, navigate, location.pathname, location.search]);

  // Keep ?store=<slug> in URL during SPA navigation when preview-mode tenant is active so refreshes preserve storefront
  useEffect(() => {
    if (!sessionPreviewSlug || urlPreviewSlug) return;
    if (location.pathname.startsWith("/platform") || location.pathname.startsWith("/activate-owner")) return;
    const params = new URLSearchParams(location.search);
    if (!params.get("store")) {
      params.set("store", sessionPreviewSlug);
      navigate(`${location.pathname}?${params.toString()}${location.hash || ""}`, { replace: true });
    }
  }, [sessionPreviewSlug, urlPreviewSlug, location.pathname, location.search, location.hash, navigate]);

  const reconcileSessionForStore = useCallback(
    (resolvedStore) => {
      const nextSlug = resolvedStore?.slug || "";
      const prevSlug = previousSlugRef.current;

      if (prevSlug && nextSlug && prevSlug !== nextSlug) {
        dispatch(resetCart());
      }
      if (nextSlug) {
        previousSlugRef.current = nextSlug;
      }

      const { token: activeToken, user: activeUser } = authSnapshotRef.current;
      if (!activeToken || !activeUser || !resolvedStore) return;

      if (activeUser.userType === "staff") {
        dispatch(syncStaffStoreContext(resolvedStore.slug));
        return;
      }

      // Customer sessions are strictly pinned to the store they authenticated against
      if (!activeUser.storeSlug || activeUser.storeSlug !== resolvedStore.slug) {
        dispatch(clearCrossTenantSession());
        dispatch(resetCart());
      }
    },
    [dispatch]
  );

  // Hydrate tenant metadata directly from trusted backend endpoint
  useEffect(() => {
    if (initialStore) {
      setTenantLoading(false);
      setTenantError(null);
      setRawTenant(initialStore);
      return;
    }

    const effectiveSlug = urlPreviewSlug && urlPreviewSlug !== "reset" && urlPreviewSlug !== "none"
      ? urlPreviewSlug
      : sessionPreviewSlug;
    const targetKey = effectiveSlug ? `slug:${effectiveSlug}` : "host:default";

    // Avoid re-fetching on ordinary internal route changes once resolved for this target
    if (lastFetchedTargetRef.current === targetKey && reloadSeq === 0) {
      return;
    }

    let cancelled = false;

    // Clear prior tenant branding immediately while resolving next tenant
    setRawTenant(null);
    setTenantError(null);
    setTenantLoading(true);
    setActiveTenantSlug(effectiveSlug);

    const endpoint = effectiveSlug
      ? `${BASE_URL}/stores/${encodeURIComponent(effectiveSlug)}/config`
      : `${BASE_URL}/storefront/config`;

    axios
      .get(endpoint, { timeout: 12000 })
      .then((res) => {
        if (cancelled) return;
        lastFetchedTargetRef.current = targetKey;
        const resolvedStore = res.data?.store || null;
        setRawTenant(resolvedStore);
        setTenantError(null);
        reconcileSessionForStore(resolvedStore);
      })
      .catch((err) => {
        if (cancelled) return;
        lastFetchedTargetRef.current = targetKey;
        const status = err.response?.status;
        const code = err.response?.data?.code;
        const message = err.response?.data?.message;

        // Recover authenticated staff store context cleanly when reloading /admin/* on shared hosts
        const activeAuth = authSnapshotRef.current;
        if (
          status === 400 &&
          code === "MISSING_TENANT_CONTEXT" &&
          !effectiveSlug &&
          pathnameRef.current.startsWith("/admin") &&
          activeAuth.token &&
          activeAuth.user?.userType === "staff" &&
          activeAuth.user?.storeSlug
        ) {
          const staffSlug = String(activeAuth.user.storeSlug).trim().toLowerCase();
          lastFetchedTargetRef.current = null;
          setSessionPreviewSlug(staffSlug);
          setActiveTenantSlug(staffSlug);
          return;
        }

        // Shared root marketing host without tenant selector is not a storefront error
        if (status === 400 && code === "MISSING_TENANT_CONTEXT" && !effectiveSlug) {
          setRawTenant(null);
          setTenantError(null);
          if (activeAuth.user?.userType === "customer") {
            dispatch(clearCrossTenantSession());
            dispatch(resetCart());
          }
          return;
        }

        if (status && code) {
          setRawTenant(null);
          setTenantError({ status, code, message });
          if (activeAuth.user?.userType === "customer") {
            dispatch(clearCrossTenantSession());
            dispatch(resetCart());
          }
          return;
        }

        setRawTenant(null);
        setTenantError(
          effectiveSlug
            ? {
              status: 503,
              code: "TENANT_UNAVAILABLE",
              message: "Unable to verify pharmacy storefront availability.",
            }
            : null
        );
      })
      .finally(() => {
        if (!cancelled) setTenantLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [initialStore, urlPreviewSlug, sessionPreviewSlug, reloadSeq, reconcileSessionForStore, dispatch]);

  const tenant = useMemo(() => resolveTenantBranding(rawTenant), [rawTenant]);

  // Apply independent storefront CSS custom properties & favicon without touching platform brand
  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    root.style.setProperty("--tenant-primary", tenant.branding.primaryColor);
    root.style.setProperty("--tenant-accent", tenant.branding.secondaryColor);

    const iconLink = document.querySelector('link[rel="icon"]');
    if (iconLink) {
      if (defaultFaviconRef.current === null) {
        defaultFaviconRef.current = iconLink.getAttribute("href") || "";
      }
      const rawIcon = tenant.branding.favicon || tenant.branding.logo;
      const nextFavicon = tenant.isConfigured
        ? imgUrl(rawIcon) || defaultFaviconRef.current
        : defaultFaviconRef.current;
      if (nextFavicon) {
        iconLink.setAttribute("href", nextFavicon);
      }
    }
  }, [tenant]);

  const setTenantConfig = useCallback(
    (nextStore) => {
      if (!nextStore || (nextStore.status && nextStore.status !== "active")) {
        setSessionPreviewSlug("");
        setActiveTenantSlug("");
        lastFetchedTargetRef.current = null;
        setTenantError(null);
        setRawTenant(null);
        return;
      }
      const nextSlug = typeof nextStore?.slug === "string" ? nextStore.slug.trim().toLowerCase() : "";
      setSessionPreviewSlug(nextSlug);
      setActiveTenantSlug(nextSlug);
      lastFetchedTargetRef.current = nextSlug ? `slug:${nextSlug}` : null;
      setTenantError(null);
      setRawTenant(nextStore);
      reconcileSessionForStore(nextStore);
    },
    [reconcileSessionForStore]
  );

  const resetTenantConfig = useCallback(() => {
    setSessionPreviewSlug("");
    setActiveTenantSlug("");
    lastFetchedTargetRef.current = null;
    setTenantError(null);
    setRawTenant(null);
    dispatch(resetCart());

    const currentSearch = searchRef.current || "";
    if (extractPreviewSlugFromSearch(currentSearch)) {
      const nextParams = new URLSearchParams(currentSearch);
      nextParams.delete("store");
      const cleanQs = nextParams.toString();
      navigate(`${pathnameRef.current}${cleanQs ? `?${cleanQs}` : ""}${hashRef.current || ""}`, {
        replace: true,
      });
    }
  }, [dispatch, navigate]);

  const refreshTenantConfig = useCallback(
    (overrideSlug = null) => {
      if (typeof overrideSlug === "string" && overrideSlug.trim()) {
        const normalized = overrideSlug.trim().toLowerCase();
        setSessionPreviewSlug(normalized);
        setActiveTenantSlug(normalized);

        const currentSearch = searchRef.current || "";
        const currentUrlSlug = extractPreviewSlugFromSearch(currentSearch);
        if (
          currentUrlSlug &&
          currentUrlSlug !== normalized &&
          !pathnameRef.current.startsWith("/platform") &&
          !pathnameRef.current.startsWith("/activate-owner")
        ) {
          const nextParams = new URLSearchParams(currentSearch);
          nextParams.set("store", normalized);
          navigate(`${pathnameRef.current}?${nextParams.toString()}${hashRef.current || ""}`, {
            replace: true,
          });
        }
      }
      lastFetchedTargetRef.current = null;
      setReloadSeq((n) => n + 1);
    },
    [navigate]
  );

  const value = useMemo(
    () => ({
      platform: PLATFORM_BRAND,
      tenant,
      tenantLoading,
      tenantError,
      setTenantConfig,
      resetTenantConfig,
      refreshTenantConfig,
    }),
    [tenant, tenantLoading, tenantError, setTenantConfig, resetTenantConfig, refreshTenantConfig]
  );

  return <TenantBrandContext.Provider value={value}>{children}</TenantBrandContext.Provider>;
}

export function useTenantBrand() {
  return useContext(TenantBrandContext);
}
