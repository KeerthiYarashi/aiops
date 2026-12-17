import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  Cpu,
  HardDrive,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { MetricPoint } from "../hooks/useVerifyOpsData";
import type {
  DeploymentEntry,
  EvaluationSummary,
  IncidentsResponse,
  LogEntry,
  OverviewResponse,
  PageId,
  TopologyResponse,
  TraceSpan,
} from "../types/verifyOps";
import { StatusBadge } from "../components/common/StatusBadge";
import { ServiceTopologyGraph } from "../components/topology/ServiceTopologyGraph";

interface OverviewPageProps {
  overview: OverviewResponse | null;
  incidents: IncidentsResponse | null;
  evaluations: EvaluationSummary[];
  deployments: DeploymentEntry[];
  metrics: MetricPoint[];
  logs: LogEntry[];
  topology: TopologyResponse | null;
  traces: TraceSpan[];
  prometheusOnline: boolean;
  onSelectReport: (report: string) => void;
  onNavigate: (page: PageId) => void;
}

export function OverviewPage({
  overview,
  incidents,
  evaluations,
  deployments,
  metrics,
  logs,
  topology,
  traces,
  prometheusOnline,
  onSelectReport,
  onNavigate,
}: OverviewPageProps) {
  const latestMetric = metrics[metrics.length - 1];
  const latestWithAction = evaluations.find((e) => e.actions.length > 0);
  const latestAction = latestWithAction?.actions[latestWithAction.actions.length - 1];
  const summary = overview?.summary ?? { total: 3, healthy: 0, degraded: 0, down: 0, availability: 0 };

  const timelineEvents = [
    ...(incidents?.incidents.slice(0, 3).map((inc) => ({
      time: inc.detected_at,
      tag: "DETECT",
      tone: "warning" as const,
      title: `Live error spike: ${inc.candidates.map((c) => `${c.dependency} (+${c.new_errors})`).join(", ")}`,
    })) ?? []),
    ...evaluations
      .filter((e) => e.actions.length > 0)
      .slice(0, 5)
      .flatMap((e) =>
        e.actions.slice(-2).map((act) => ({
          time: act.time,
          tag: act.verification.verdict === "recovered" ? "VERIFIED" : "ACTION",
          tone: (act.verification.verdict === "recovered" ? "healthy" : "warning") as "healthy" | "warning",
          title: `${e.fault}: ${act.action ?? "check"} (${act.execution}) → ${act.verification.verdict}`,
        }))
      ),
    ...deployments.slice(0, 3).map((d) => ({
      time: d.timestamp,
      tag: "DEPLOY",
      tone: "lime" as const,
      title: `${d.service} deployed revision ${d.revision}`,
    })),
  ]
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
    .slice(0, 8);

  const systemTone =
    summary.down > 0 ? "critical" : summary.degraded > 0 ? "warning" : overview ? "healthy" : "neutral";
  const systemLabel =
    summary.down > 0 ? "Degraded / Down" : summary.degraded > 0 ? "Degraded" : overview ? "Healthy" : "Offline";

  return (
    <div className="space-y-4">
      {/* 1. Six-Card KPI Strip */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <KpiCard
          label="System Health"
          value={systemLabel}
          sub={`${summary.healthy}/${summary.total} services · ${summary.availability.toFixed(0)}%`}
          tone={systemTone}
          icon={ShieldCheck}
          ringPct={overview ? summary.availability : undefined}
        />
        <KpiCard
          label="Active Incidents"
          value={overview?.active_incidents ?? 0}
          sub={`Detector: ${incidents?.detector_status?.replaceAll("_", " ") ?? "—"}`}
          tone={(overview?.active_incidents ?? 0) > 0 ? "warning" : "healthy"}
          icon={AlertTriangle}
        />
        <KpiCard
          label="CPU Utilization"
          value={latestMetric?.cpu != null ? `${latestMetric.cpu}%` : "—"}
          sub={prometheusOnline ? "API process rate" : "Prometheus offline"}
          tone={
            (latestMetric?.cpu ?? 0) > 80
              ? "critical"
              : (latestMetric?.cpu ?? 0) > 50
              ? "warning"
              : "healthy"
          }
          icon={Cpu}
          ringPct={latestMetric?.cpu != null ? Math.min(100, Math.max(0, latestMetric.cpu)) : undefined}
        />
        <KpiCard
          label="Memory Utilization"
          value={latestMetric?.memoryMb != null ? `${latestMetric.memoryMb} MB` : "—"}
          sub={prometheusOnline ? "Resident RSS" : "Prometheus offline"}
          tone="neutral"
          icon={HardDrive}
        />
        <KpiCard
          label="Request Error Rate"
          value={latestMetric?.errRate != null ? `${latestMetric.errRate}/s` : "—"}
          sub={prometheusOnline ? "HTTP 5xx rate" : "Prometheus offline"}
          tone={(latestMetric?.errRate ?? 0) > 0 ? "critical" : "healthy"}
          icon={Activity}
        />
        <KpiCard
          label="Recovery Status"
          value={latestAction?.verification.verdict ?? "No checks"}
          sub={
            latestAction?.verification.sla_score != null
              ? `${latestWithAction?.fault ?? ""} · SLA ${Math.round(latestAction.verification.sla_score * 100)}%`
              : latestWithAction
              ? latestWithAction.fault
              : "Run runbook to verify"
          }
          tone={
            latestAction?.verification.verdict === "recovered"
              ? "healthy"
              : latestAction
              ? "warning"
              : "neutral"
          }
          icon={CheckCircle2}
          ringPct={
            latestAction?.verification.sla_score != null
              ? Math.round(latestAction.verification.sla_score * 100)
              : latestAction?.verification.verdict === "recovered"
              ? 100
              : undefined
          }
        />
      </div>

      {/* 2. Prominent Horizontal AI Root-Cause Insight Banner */}
      <div className="rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-50/70 via-white to-blue-50/50 px-5 py-3.5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-100 text-emerald-700">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-emerald-800">
                  AI Root-Cause Insight
                </span>
                <StatusBadge tone={latestAction ? "lime" : "neutral"}>
                  {latestAction ? `Recorded · ${latestAction.diagnosis.source}` : "Awaiting runbook"}
                </StatusBadge>
                {latestWithAction && (
                  <span className="font-mono text-[11px] text-slate-500">
                    {latestWithAction.report}
                  </span>
                )}
              </div>
              {latestAction && latestWithAction ? (
                <p className="text-xs text-slate-700">
                  Leading root cause:{" "}
                  <strong className="font-mono text-emerald-700">{latestAction.diagnosis.root ?? "unknown"}</strong> —{" "}
                  {latestAction.diagnosis.reason}{" "}
                  <span className="text-slate-500">
                    (Evidence: {latestAction.diagnosis.evidence.join(", ") || "—"} · Recommended:{" "}
                    {latestAction.recommended_action ?? latestAction.action ?? "inspect"})
                  </span>
                </p>
              ) : (
                <p className="text-xs text-slate-600">
                  No recorded LangGraph diagnosis yet. Trigger a fault experiment and run{" "}
                  <code className="text-slate-900">remediation.runbook</code> to populate root-cause insights.
                </p>
              )}
            </div>
          </div>

          <button
            onClick={() => {
              if (latestWithAction) onSelectReport(latestWithAction.report);
              onNavigate("diagnosis");
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Bot className="h-3.5 w-3.5" />
            Investigate in Graph →
          </button>
        </div>
      </div>

      {/* 3. Main Three-Column War Room Layout */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* LEFT: Live Incident Board */}
        <div className="xl:col-span-3 flex flex-col rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h3 className="text-sm font-semibold text-slate-900">Live Incident Board</h3>
            <button onClick={() => onNavigate("incidents")} className="text-[11px] font-medium text-emerald-700 hover:underline">
              All →
            </button>
          </div>
          <div className="flex-1 space-y-2.5 overflow-y-auto p-3 max-h-[455px]">
            {incidents && incidents.incidents.length > 0 && (
              <div className="space-y-2">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-700">
                  Live Findings
                </div>
                {incidents.incidents.slice(0, 3).map((inc, idx) => (
                  <button
                    key={idx}
                    onClick={() => onNavigate("incidents")}
                    className="w-full rounded-lg border border-amber-200 bg-amber-50/50 p-2.5 text-left text-xs hover:border-emerald-300"
                  >
                    <div className="flex items-center justify-between">
                      <StatusBadge tone="warning">Live Spike</StatusBadge>
                      <span className="text-[10px] text-slate-500">
                        {new Date(inc.detected_at).toLocaleTimeString()}
                      </span>
                    </div>
                    <div className="mt-1.5 font-mono text-[11px] text-slate-900">
                      {inc.candidates.map((c) => `${c.dependency} (+${c.new_errors})`).join(", ")}
                    </div>
                  </button>
                ))}
              </div>
            )}

            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Recent Experiments ({evaluations.length})
            </div>
            {evaluations.slice(0, 6).map((ev) => {
              const lastAct = ev.actions[ev.actions.length - 1];
              const recovered = lastAct?.verification.verdict === "recovered";
              return (
                <button
                  key={ev.report}
                  onClick={() => {
                    onSelectReport(ev.report);
                    onNavigate("diagnosis");
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-left text-xs transition-colors hover:border-emerald-300 hover:bg-emerald-50/30"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{ev.fault}</span>
                    <StatusBadge tone={recovered ? "healthy" : lastAct ? "warning" : "neutral"}>
                      {recovered ? "verified" : lastAct ? lastAct.verification.verdict : "recorded"}
                    </StatusBadge>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                    <span className="font-mono">{ev.top_ranked ?? "—"}</span>
                    <span className="text-[10px] font-medium text-emerald-700">Open in Evidence Graph →</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* CENTRE: Large Service Dependency Map */}
        <div className="xl:col-span-6">
          <ServiceTopologyGraph
            overview={overview}
            incidents={incidents}
            metrics={metrics}
            logs={logs}
            prometheusOnline={prometheusOnline}
            topology={topology}
            traces={traces}
            heightClass="h-[430px]"
          />
        </div>

        {/* RIGHT: Incident Timeline */}
        <div className="xl:col-span-3 flex flex-col rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <div className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-emerald-600" />
              <h3 className="text-sm font-semibold text-slate-900">Incident Timeline</h3>
            </div>
            <span className="text-[10px] font-medium uppercase tracking-wider text-emerald-700">Recorded</span>
          </div>
          <div className="flex-1 space-y-2.5 overflow-y-auto p-3 max-h-[455px]">
            {timelineEvents.length > 0 ? (
              timelineEvents.map((ev, i) => (
                <div key={i} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <StatusBadge tone={ev.tone}>{ev.tag}</StatusBadge>
                    <span className="text-[10px] text-slate-500">
                      {new Date(ev.time).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-800">{ev.title}</p>
                </div>
              ))
            ) : (
              <p className="text-xs text-slate-500">No recorded timeline events yet.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  tone,
  icon: Icon,
  ringPct,
}: {
  label: string;
  value: string | number;
  sub: string;
  tone: "healthy" | "warning" | "critical" | "neutral" | "lime";
  icon: typeof Cpu;
  ringPct?: number;
}) {
  const valueColor =
    tone === "healthy"
      ? "text-emerald-700"
      : tone === "lime"
      ? "text-blue-700"
      : tone === "warning"
      ? "text-amber-600"
      : tone === "critical"
      ? "text-rose-600"
      : "text-slate-900";

  const strokeColor =
    tone === "healthy"
      ? "#16A34A"
      : tone === "lime"
      ? "#2563EB"
      : tone === "warning"
      ? "#D97706"
      : tone === "critical"
      ? "#DC2626"
      : "#64748B";

  const clampedPct = ringPct != null ? Math.min(100, Math.max(0, ringPct)) : null;
  const radius = 15;
  const circumference = 2 * Math.PI * radius;
  const dashOffset =
    clampedPct != null ? circumference - (clampedPct / 100) * circumference : circumference;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
      <div className="flex items-center justify-between text-[11px] text-slate-500">
        <span>{label}</span>
        <Icon className={`h-3.5 w-3.5 ${valueColor}`} />
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className={`truncate text-lg font-semibold capitalize ${valueColor}`}>{value}</div>
          <div className="mt-0.5 truncate text-[10px] text-slate-500">{sub}</div>
        </div>
        {clampedPct != null && (
          <div className="relative flex h-10 w-10 shrink-0 items-center justify-center">
            <svg className="h-10 w-10 -rotate-90" viewBox="0 0 36 36">
              <circle
                cx="18"
                cy="18"
                r={radius}
                fill="none"
                stroke="#E2E8F0"
                strokeWidth="3"
              />
              <circle
                cx="18"
                cy="18"
                r={radius}
                fill="none"
                stroke={strokeColor}
                strokeWidth="3"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                strokeLinecap="round"
              />
            </svg>
            <span className="absolute font-mono text-[9px] font-semibold text-slate-900">
              {Math.round(clampedPct)}%
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
