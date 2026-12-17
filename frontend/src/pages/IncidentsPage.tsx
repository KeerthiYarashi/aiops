import { useMemo, useState } from "react";
import type { EvaluationSummary, IncidentsResponse, LogEntry, PageId } from "../types/verifyOps";
import { StatusBadge } from "../components/common/StatusBadge";

interface IncidentsPageProps {
  incidents: IncidentsResponse | null;
  evaluations: EvaluationSummary[];
  logs: LogEntry[];
  onSelectReport: (report: string) => void;
  onNavigate: (page: PageId) => void;
}

export function IncidentsPage({
  incidents,
  evaluations,
  logs,
  onSelectReport,
  onNavigate,
}: IncidentsPageProps) {
  const [search, setSearch] = useState("");
  const [serviceFilter, setServiceFilter] = useState("all");

  const filteredEvaluations = useMemo(() => {
    return evaluations.filter((ev) => {
      const matchesSearch =
        ev.report.toLowerCase().includes(search.toLowerCase()) ||
        ev.fault.toLowerCase().includes(search.toLowerCase()) ||
        (ev.top_ranked ?? "").toLowerCase().includes(search.toLowerCase());
      const matchesService =
        serviceFilter === "all" || ev.fault.includes(serviceFilter) || (ev.top_ranked ?? "").includes(serviceFilter);
      return matchesSearch && matchesService;
    });
  }, [evaluations, search, serviceFilter]);

  const errorLogs = useMemo(
    () => logs.filter((l) => l.outcome === "error" || (l.status ?? 0) >= 500).slice(0, 15),
    [logs]
  );

  return (
    <div className="space-y-6">
      {/* Live Findings */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Live Dependency Detector Findings</h2>
            <p className="text-xs text-slate-500">Polled from `/incidents` (Prometheus error counter deltas every 5s)</p>
          </div>
          <StatusBadge tone={incidents?.detector_status === "watching" ? "healthy" : "warning"}>
            {incidents?.detector_status ?? "unknown"}
          </StatusBadge>
        </div>

        {incidents && incidents.incidents.length > 0 ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {incidents.incidents.slice(0, 8).map((inc, i) => (
              <div key={i} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-amber-700">
                    {inc.candidates.map((c) => `${c.dependency}: +${c.new_errors} errors`).join(" · ")}
                  </span>
                  <span className="text-slate-500">{new Date(inc.detected_at).toLocaleTimeString()}</span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-500">No live findings recorded since API startup.</p>
        )}
      </div>

      {/* Saved Fault Incidents */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-900">Recorded Fault Incidents ({filteredEvaluations.length})</h2>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search report or fault..."
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:border-emerald-500 focus:outline-none"
            />
            <select
              value={serviceFilter}
              onChange={(e) => setServiceFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900"
            >
              <option value="all">All Faults</option>
              <option value="catalog">Catalog</option>
              <option value="redis">Redis</option>
              <option value="cpu">CPU</option>
              <option value="memory">Memory</option>
              <option value="app-outage">App Outage</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 pr-4">Report</th>
                <th className="py-2 pr-4">Fault</th>
                <th className="py-2 pr-4">Earliest Signal</th>
                <th className="py-2 pr-4">Ranked Root</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredEvaluations.map((ev) => {
                const lastAction = ev.actions[ev.actions.length - 1];
                return (
                  <tr key={ev.report} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-4 font-mono text-slate-900">{ev.report}</td>
                    <td className="py-2.5 pr-4 text-slate-700">{ev.fault}</td>
                    <td className="py-2.5 pr-4 font-mono text-slate-500">{ev.earliest ?? "—"}</td>
                    <td className="py-2.5 pr-4 font-mono font-medium text-emerald-700">{ev.top_ranked ?? "—"}</td>
                    <td className="py-2.5 pr-4">
                      <StatusBadge tone={lastAction?.verification.verdict === "recovered" ? "healthy" : "neutral"}>
                        {lastAction ? lastAction.verification.verdict : "recorded"}
                      </StatusBadge>
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        onClick={() => {
                          onSelectReport(ev.report);
                          onNavigate("diagnosis");
                        }}
                        className="font-medium text-emerald-700 hover:underline"
                      >
                        Diagnose →
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Error Logs */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">Recent Error Logs (`logs/app.jsonl`)</h2>
        {errorLogs.length > 0 ? (
          <div className="max-h-60 space-y-1.5 overflow-y-auto font-mono text-xs">
            {errorLogs.map((log, i) => (
              <div key={i} className="rounded border border-rose-200 bg-rose-50 px-3 py-1.5 text-rose-700">
                [{log.timestamp}] {log.event} · {log.endpoint ?? log.operation ?? ""} · status={log.status ?? log.outcome}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-500">No error entries in recent application logs.</p>
        )}
      </div>
    </div>
  );
}
