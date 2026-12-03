import { PLATFORM_BRAND } from "../../config/brand";

/**
 * Geometric "V" monogram and architectural wordmark for Veyora.
 * Preserves crisp geometric identity across light and deep-navy surfaces
 * without fabricated trademark glyphs.
 */
export function VeyoraMark({ size = "md", variant = "dark" }) {
  const dimensions = {
    xs: "w-7 h-7",
    sm: "w-8 h-8",
    md: "w-9 h-9",
    lg: "w-11 h-11",
    xl: "w-12 h-12",
  }[size] || "w-9 h-9";

  const isLightSurface = variant === "dark";
  const boxFill = isLightSurface ? "#10283F" : "#0F2A44";
  const boxStroke = isLightSurface ? "none" : "rgba(255,255,255,0.18)";

  return (
    <span
      className={`inline-flex items-center justify-center rounded-lg flex-shrink-0 ${dimensions}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 40 40" className="w-full h-full" fill="none" xmlns="http://www.w3.org/2000/svg">
        <rect
          x="0.75"
          y="0.75"
          width="38.5"
          height="38.5"
          rx="9.25"
          fill={boxFill}
          stroke={boxStroke}
          strokeWidth="1.5"
        />
        {/* Architectural Veyora geometric chevron */}
        <path
          d="M10.5 11.5H15.2L20 23.6L24.8 11.5H29.5L22.3 29H17.7L10.5 11.5Z"
          fill="#FFFFFF"
        />
        {/* Connectivity pulse accent */}
        <circle cx="30.5" cy="9.5" r="2.75" fill={PLATFORM_BRAND.colors.accentBright} />
      </svg>
    </span>
  );
}

export default function PlatformLogo({
  size = "md",
  variant = "dark",
  suiteProduct = null,
  showTagline = false,
  className = "",
}) {
  const suiteInfo = suiteProduct ? PLATFORM_BRAND.suite[suiteProduct] : null;
  const isLightText = variant === "light";

  const textSize = {
    xs: "text-sm",
    sm: "text-[15px]",
    md: "text-lg",
    lg: "text-xl",
    xl: "text-2xl",
  }[size] || "text-lg";

  return (
    <div className={`inline-flex items-center gap-2.5 select-none min-w-0 ${className}`}>
      <VeyoraMark size={size} variant={variant} />
      <div className="flex flex-col min-w-0">
        <div className="flex items-center gap-2">
          <span
            className={`font-bold tracking-tight leading-none ${textSize} ${
              isLightText ? "text-white" : "text-primary"
            }`}
          >
            {PLATFORM_BRAND.wordmark.primary}
            {PLATFORM_BRAND.wordmark.secondary ? (
              <>
                {" "}
                <span className={isLightText ? "text-accent-bright font-semibold" : "text-secondary font-semibold"}>
                  {PLATFORM_BRAND.wordmark.secondary}
                </span>
              </>
            ) : null}
          </span>
          {suiteInfo && (
            <span
              className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded leading-none ${
                isLightText
                  ? "bg-accent-bright/15 text-teal-200 border border-accent-bright/30"
                  : "bg-secondary-light text-secondary-dark border border-secondary/20"
              }`}
            >
              {suiteInfo.shortName}
            </span>
          )}
        </div>
        {showTagline && (
          <span
            className={`text-[11px] font-medium mt-1 truncate ${
              isLightText ? "text-slate-300" : "text-slate-500"
            }`}
          >
            {PLATFORM_BRAND.tagline}
          </span>
        )}
      </div>
    </div>
  );
}
