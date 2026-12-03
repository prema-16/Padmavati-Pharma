import { PLATFORM_BRAND } from "../../config/brand";

/**
 * Consistent Veyora empty-state container for tables, catalogs, carts, and tenant consoles.
 */
export default function EmptyState({
  icon: Icon,
  title,
  description,
  action = null,
  suiteTag = null,
  className = "",
}) {
  return (
    <div className={`text-center py-14 sm:py-20 px-6 ${className}`}>
      <div className="w-16 h-16 mx-auto mb-5 rounded-2xl bg-primary-light border border-primary/10 flex items-center justify-center text-primary">
        {Icon ? <Icon className="text-2xl text-secondary" /> : (
          <span className="text-sm font-bold tracking-wider">{PLATFORM_BRAND.monogram}</span>
        )}
      </div>
      {suiteTag && (
        <span className="inline-block text-[11px] font-bold uppercase tracking-wider text-secondary bg-secondary-light px-2.5 py-1 rounded-full mb-3">
          {suiteTag}
        </span>
      )}
      <h3 className="text-slate-800 font-bold text-lg mb-2">{title}</h3>
      {description && (
        <p className="text-slate-500 text-sm max-w-md mx-auto mb-6 leading-relaxed">{description}</p>
      )}
      {action && <div className="flex justify-center">{action}</div>}
    </div>
  );
}
