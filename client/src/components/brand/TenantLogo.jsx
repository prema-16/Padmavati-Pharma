import { useTenantBrand } from "../../context/TenantBrandContext";
import { imgUrl } from "../../services/imageHelper";
import PlatformLogo from "./PlatformLogo";

/**
 * Renders the active pharmacy storefront identity independently from Veyora.
 * When a pharmacy configures a custom logo/colors, those display strictly on the
 * storefront layer while preserving a separate "Powered by Veyora" platform cue.
 */
export default function TenantLogo({ size = "md", variant = "dark", showSublabel = true }) {
  const { platform, tenant } = useTenantBrand();

  if (!tenant.isConfigured) {
    return (
      <PlatformLogo
        size={size}
        variant={variant}
        suiteProduct="store"
        showTagline={false}
      />
    );
  }

  const isLight = variant === "light";
  const boxSize = size === "sm" ? "w-8 h-8 text-xs" : size === "lg" ? "w-11 h-11 text-base" : "w-9 h-9 text-sm";
  const initials = tenant.name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

  return (
    <div className="inline-flex items-center gap-2.5 min-w-0">
      {tenant.branding.logo ? (
        <img
          src={imgUrl(tenant.branding.logo)}
          alt={tenant.name}
          className={`${boxSize} rounded-xl object-contain bg-white border border-slate-200 p-1 flex-shrink-0`}
        />
      ) : (
        <span
          className={`${boxSize} rounded-xl font-bold text-white flex items-center justify-center flex-shrink-0 shadow-sm`}
          style={{ backgroundColor: tenant.branding.primaryColor }}
          aria-hidden="true"
        >
          {initials || "RX"}
        </span>
      )}
      <div className="flex flex-col min-w-0">
        <span
          className={`font-bold tracking-tight leading-tight truncate ${
            size === "sm" ? "text-sm sm:text-base" : "text-base sm:text-lg"
          } ${isLight ? "text-white" : "text-primary"}`}
        >
          {tenant.name}
        </span>
        {showSublabel && (
          <span className={`text-[10px] font-medium leading-none mt-0.5 truncate ${isLight ? "text-teal-200" : "text-slate-400"}`}>
            {platform.suite.store.name}
          </span>
        )}
      </div>
    </div>
  );
}
