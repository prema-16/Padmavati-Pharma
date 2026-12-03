import { Link } from "react-router-dom";
import { FaArrowLeft } from "react-icons/fa";

export default function PageHeader({
  eyebrow = null,
  title,
  subtitle = null,
  backTo = null,
  backLabel = "Back",
  actions = null,
  className = "",
}) {
  return (
    <div className={`flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6 sm:mb-8 ${className}`}>
      <div className="min-w-0">
        {backTo && (
          <Link
            to={backTo}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-primary mb-2 transition-colors min-h-0"
          >
            <FaArrowLeft className="text-[10px]" /> {backLabel}
          </Link>
        )}
        {eyebrow && (
          <p className="text-[11px] font-bold uppercase tracking-wider text-secondary mb-1">
            {eyebrow}
          </p>
        )}
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight truncate">
          {title}
        </h1>
        {subtitle && (
          <p className="text-sm text-slate-500 mt-1 max-w-2xl">
            {subtitle}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2.5 flex-shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
}
