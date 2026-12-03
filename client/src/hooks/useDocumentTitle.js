import { useEffect } from "react";
import { buildPageTitle } from "../config/brand";
import { useTenantBrand } from "../context/TenantBrandContext";

/**
 * Sets document.title using Veyora suite branding while respecting active tenant names.
 */
export function useDocumentTitle(pageTitle, suite = "store") {
  const { tenant } = useTenantBrand();
  const tenantName = tenant.isConfigured ? tenant.name : "";

  useEffect(() => {
    document.title = buildPageTitle(pageTitle, { suite, tenantName });
  }, [pageTitle, suite, tenantName]);
}
