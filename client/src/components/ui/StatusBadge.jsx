const STATUS_STYLES = {
  Pending: { pill: "bg-amber-50 text-amber-800 border-amber-200/80", dot: "bg-amber-500" },
  Confirmed: { pill: "bg-sky-50 text-sky-800 border-sky-200/80", dot: "bg-sky-500" },
  Packed: { pill: "bg-primary-light text-primary border-primary/20", dot: "bg-primary" },
  Shipped: { pill: "bg-secondary-light text-secondary-dark border-secondary/25", dot: "bg-secondary" },
  Delivered: { pill: "bg-emerald-50 text-emerald-700 border-emerald-200/80", dot: "bg-emerald-500" },
  Cancelled: { pill: "bg-red-50 text-red-700 border-red-200/80", dot: "bg-red-500" },
  Active: { pill: "bg-emerald-50 text-emerald-700 border-emerald-200/80", dot: "bg-emerald-500" },
  active: { pill: "bg-emerald-50 text-emerald-700 border-emerald-200/80", dot: "bg-emerald-500" },
  Inactive: { pill: "bg-slate-100 text-slate-600 border-slate-200", dot: "bg-slate-400" },
  suspended: { pill: "bg-amber-50 text-amber-800 border-amber-200/80", dot: "bg-amber-500" },
  pending_verification: { pill: "bg-slate-100 text-slate-700 border-slate-200", dot: "bg-slate-400" },
  Approved: { pill: "bg-emerald-50 text-emerald-700 border-emerald-200/80", dot: "bg-emerald-500" },
  Paid: { pill: "bg-emerald-50 text-emerald-700 border-emerald-200/80", dot: "bg-emerald-500" },
  Failed: { pill: "bg-red-50 text-red-700 border-red-200/80", dot: "bg-red-500" },
  owner: { pill: "bg-primary-light text-primary border-primary/20", dot: "bg-primary" },
  staff: { pill: "bg-secondary-light text-secondary-dark border-secondary/25", dot: "bg-secondary" },
  customer: { pill: "bg-slate-100 text-slate-700 border-slate-200", dot: "bg-slate-500" },
};

export default function StatusBadge({ status, className = "" }) {
  const key = status || "Pending";
  const cfg = STATUS_STYLES[key] || {
    pill: "bg-slate-100 text-slate-700 border-slate-200",
    dot: "bg-slate-400",
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-md border leading-tight ${cfg.pill} ${className}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${cfg.dot}`} aria-hidden="true" />
      <span className="capitalize">{String(key).replace(/_/g, " ")}</span>
    </span>
  );
}
