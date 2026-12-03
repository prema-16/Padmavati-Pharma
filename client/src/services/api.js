import axios from "axios";

// Runtime API base resolved from build-time VITE_API_URL or same-origin /api proxy
export const BASE_URL = import.meta.env.VITE_API_URL || "/api";

// Strictly in-memory store slug selector for dev/preview mode (never persisted in localStorage or window)
let activeStoreSlug = "";

export function setActiveTenantSlug(slug) {
  activeStoreSlug = typeof slug === "string" ? slug.trim().toLowerCase() : "";
}

export function getActiveTenantSlug() {
  return activeStoreSlug;
}

const api = axios.create({
  baseURL: BASE_URL,
  timeout: 15000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  const reqUrl = String(config.url || "");
  const isPlatformEndpoint =
    reqUrl.startsWith("/platform") || reqUrl.includes("/api/platform");

  if (!isPlatformEndpoint) {
    const queryStoreSlug =
      typeof window !== "undefined"
        ? (new URLSearchParams(window.location.search).get("store") || "").trim().toLowerCase()
        : "";
    const safeQuerySlug =
      queryStoreSlug && queryStoreSlug !== "reset" && queryStoreSlug !== "none"
        ? queryStoreSlug
        : "";
    const previewSlug = activeStoreSlug || safeQuerySlug;
    if (previewSlug && !config.headers["X-Store-Slug"]) {
      config.headers["X-Store-Slug"] = previewSlug;
    }
  }

  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem("token");
      localStorage.removeItem("user");
      if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
        const search = window.location.search || "";
        window.location.href = `/login${search}`;
      }
    }
    return Promise.reject(err);
  }
);

export default api;
