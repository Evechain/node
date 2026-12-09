import { LoaderCircle } from "lucide-react";

type EvechainLoaderProps = { label?: string; fullScreen?: boolean };

export default function EvechainLoader({ label = "Loading page…", fullScreen = true }: EvechainLoaderProps) {
  return (
    <div
      className={fullScreen
        ? "flex min-h-[56vh] w-full flex-col items-center justify-center gap-3 px-6 py-12"
        : "inline-flex items-center gap-2"}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <LoaderCircle size={22} strokeWidth={1.8} className="animate-spin text-slate-400" aria-hidden="true"/>
      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</span>
    </div>
  );
}
