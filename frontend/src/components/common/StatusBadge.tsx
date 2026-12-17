import type { ReactNode } from "react";

interface StatusBadgeProps {
  tone: "healthy" | "warning" | "critical" | "neutral" | "lime";
  children: ReactNode;
}

const TONE_CLASSES: Record<StatusBadgeProps["tone"], string> = {
  healthy: "bg-emerald-50 text-emerald-700 border-emerald-200",
  lime: "bg-blue-50 text-blue-700 border-blue-200",
  warning: "bg-amber-50 text-amber-700 border-amber-200",
  critical: "bg-rose-50 text-rose-700 border-rose-200",
  neutral: "bg-slate-100 text-slate-700 border-slate-200",
};

export function StatusBadge({ tone, children }: StatusBadgeProps) {
  const dotColor =
    tone === "healthy"
      ? "bg-emerald-600"
      : tone === "lime"
      ? "bg-blue-600"
      : tone === "warning"
      ? "bg-amber-500"
      : tone === "critical"
      ? "bg-rose-600"
      : "bg-slate-400";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium tracking-wide ${TONE_CLASSES[tone]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
      {children}
    </span>
  );
}
