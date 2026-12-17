import { Bell, RefreshCw, User } from "lucide-react";
import type { PageId, TimeRangeKey } from "../../types/verifyOps";
import { StatusBadge } from "../common/StatusBadge";

interface TopHeaderProps {
  activePage: PageId;
  availability: number;
  activeIncidents: number;
  environment: "Local" | "AWS";
  onEnvironmentChange: (env: "Local" | "AWS") => void;
  timeRange: TimeRangeKey;
  onTimeRangeChange: (range: TimeRangeKey) => void;
  lastUpdated: string;
  onRefresh: () => void;
  onOpenIncidents: () => void;
}

const PAGE_TITLES: Record<PageId, string> = {
  overview: "Incident Command Centre",
  topology: "Service Topology",
  monitoring: "Live Monitoring",
  incidents: "Incident Management",
  diagnosis: "AI Incident Diagnosis & Active Investigation",
  remediation: "Remediation Centre",
  recovery: "Recovery & Evaluation",
  settings: "Settings & Integrations",
};

export function TopHeader({
  activePage,
  availability,
  activeIncidents,
  environment,
  onEnvironmentChange,
  timeRange,
  onTimeRangeChange,
  lastUpdated,
  onRefresh,
  onOpenIncidents,
}: TopHeaderProps) {
  const healthTone = availability >= 99 ? "healthy" : availability >= 50 ? "warning" : "critical";

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-2.5">
      <div>
        <div className="text-[11px] text-slate-500">Verify Ops · {environment} Environment</div>
        <h1 className="text-base font-semibold text-slate-900">{PAGE_TITLES[activePage]}</h1>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <StatusBadge tone={healthTone}>
          System {availability}% · {activeIncidents} {activeIncidents === 1 ? "finding" : "findings"}
        </StatusBadge>

        <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
          {(["Local", "AWS"] as const).map((env) => (
            <button
              key={env}
              onClick={() => onEnvironmentChange(env)}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                environment === env ? "bg-emerald-600 text-white" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {env}
            </button>
          ))}
        </div>

        <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
          {(["5m", "15m", "1h"] as const).map((range) => (
            <button
              key={range}
              onClick={() => onTimeRangeChange(range)}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                timeRange === range ? "bg-white text-emerald-700 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {range}
            </button>
          ))}
        </div>

        <button
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-600 hover:border-emerald-300 hover:text-slate-900"
          title={`Last updated: ${lastUpdated}`}
        >
          <RefreshCw className="h-3 w-3 text-emerald-600" />
          <span>{lastUpdated}</span>
        </button>

        <button
          onClick={onOpenIncidents}
          className="relative rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:border-emerald-300 hover:text-slate-900"
          title={`View ${activeIncidents} live incident findings`}
          aria-label="View live incident findings"
        >
          <Bell className="h-3.5 w-3.5" />
          {activeIncidents > 0 && (
            <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-600 text-[10px] font-bold text-white">
              {activeIncidents}
            </span>
          )}
        </button>

        <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-700">
          <User className="h-3.5 w-3.5 text-emerald-600" />
          <span>Operator</span>
        </div>
      </div>
    </header>
  );
}
