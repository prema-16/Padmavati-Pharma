const TONES = {
  navy: "bg-primary-light text-primary border-primary/10",
  teal: "bg-secondary-light text-secondary-dark border-secondary/20",
  amber: "bg-amber-50 text-amber-700 border-amber-200/70",
  slate: "bg-slate-100 text-slate-700 border-slate-200/80",
};

export default function StatCard({
  icon: Icon,
  label,
  value,
  meta = null,
  tone = "navy",
}) {
  const toneClass = TONES[tone] || TONES.navy;

  return (
    <div className="bg-white rounded-xl border border-slate-200/90 shadow-saas-sm p-5 flex items-start justify-between gap-4 hover:border-slate-300 transition-colors">
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 truncate">
          {label}
        </p>
        <p className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight tabular-nums mt-1.5">
          {value}
        </p>
        {meta && (
          <p className="text-xs font-medium text-slate-500 mt-1.5 truncate">
            {meta}
          </p>
        )}
      </div>
      {Icon && (
        <div className={`w-11 h-11 rounded-lg border flex items-center justify-center flex-shrink-0 ${toneClass}`}>
          <Icon className="text-lg" />
        </div>
      )}
    </div>
  );
}
