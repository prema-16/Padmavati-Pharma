import { VeyoraMark } from "../brand/PlatformLogo";

export default function Spinner({ size = "md", label = "Loading...", fullScreen = false }) {
  const ringSizes = {
    sm: "h-5 w-5 border-2",
    md: "h-10 w-10 border-[3px]",
    lg: "h-14 w-14 border-4",
  };
  const ringClass = ringSizes[size] || ringSizes.md;

  const content = (
    <div className="flex flex-col items-center justify-center gap-3 w-full py-12" role="status" aria-live="polite">
      <div className="relative flex items-center justify-center">
        <div className={`${ringClass} border-primary/15 border-t-primary border-r-secondary rounded-full animate-spin`} />
        {size === "lg" && (
          <div className="absolute inset-0 flex items-center justify-center scale-75 opacity-90">
            <VeyoraMark size="xs" />
          </div>
        )}
      </div>
      {label && size !== "sm" && (
        <span className="text-xs font-medium text-slate-500 tracking-wide">{label}</span>
      )}
    </div>
  );

  if (fullScreen) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        {content}
      </div>
    );
  }

  return content;
}
