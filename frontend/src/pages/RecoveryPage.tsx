import { useMemo } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { AblationResponse, EvaluationDetail, EvaluationSummary, ReplayResponse } from "../types/verifyOps";
import { StatusBadge } from "../components/common/StatusBadge";

interface RecoveryPageProps {
  evaluations: EvaluationSummary[];
  selectedReport: string | null;
  onSelectReport: (report: string) => void;
  detail: EvaluationDetail | null;
  replay: ReplayResponse | null;
  ablation: AblationResponse | null;
}

export function RecoveryPage({
  evaluations,
  selectedReport,
  onSelectReport,
  detail,
  replay,
  ablation,
}: RecoveryPageProps) {
  const lastAction = detail?.actions[detail.actions.length - 1];

  const timelineData = useMemo(() => {
    if (!detail) return [];
    const primaryKey = detail.expected_metric in detail.samples ? detail.expected_metric : Object.keys(detail.samples)[0];
    const primary = detail.samples[primaryKey] ?? [];
    const httpErrs = detail.samples.http_errors ?? [];
    return primary.map((val, idx) => ({
      sample: idx,
      primary: val ?? 0,
      httpErrors: httpErrs[idx] ?? 0,
    }));
  }, [detail]);

  return (
    <div className="space-y-6">
      {/* Replay Verification Benchmark */}
      <div className="rounded-xl border border-emerald-200 bg-white p-5 shadow-xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Recovery Verification Replay (`evaluation.replay_recovery`)</h2>
              <StatusBadge tone="neutral">Deterministic Probes</StatusBadge>
            </div>
            <p className="text-xs text-slate-500">
              Compares naive error-rate-only recovery checks against Verify Ops application read/write + readiness + Prometheus probes.
            </p>
          </div>
          {replay && (
            <div className="flex items-center gap-2">
              <StatusBadge tone="critical">Error-Rate False Recoveries: {replay.baseline_false_recoveries}</StatusBadge>
              <StatusBadge tone="healthy">Verify Ops False Recoveries: {replay.verified_false_recoveries}</StatusBadge>
            </div>
          )}
        </div>

        {replay && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Scenario Fixture</th>
                  <th className="py-2 pr-4">Error-Rate-Only Baseline</th>
                  <th className="py-2 pr-4">Verify Ops Probe Verdict</th>
                  <th className="py-2">Assessment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {replay.cases.map((row) => (
                  <tr key={row.name}>
                    <td className="py-2 pr-4 font-medium text-slate-900">{row.name}</td>
                    <td className="py-2 pr-4 font-mono text-amber-700">{row.error_rate_baseline}</td>
                    <td className="py-2 pr-4 font-mono font-medium text-emerald-700">{row.verified_verdict}</td>
                    <td className="py-2">
                      <StatusBadge tone={row.false_positive ? "critical" : "healthy"}>
                        {row.false_positive ? "False recovery caught" : "Accurate"}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Selected Experiment Timeline */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Saved Experiment Signal Replay</h3>
            <p className="text-xs text-slate-500">Baseline → Fault Injection → Recovery across captured Prometheus samples</p>
          </div>
          <select
            value={selectedReport ?? ""}
            onChange={(e) => onSelectReport(e.target.value)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900"
          >
            {evaluations.map((ev) => (
              <option key={ev.report} value={ev.report}>
                {ev.fault} · {ev.report}
              </option>
            ))}
          </select>
        </div>

        {detail && (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <div className="xl:col-span-2 h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={timelineData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="sample" stroke="#64748B" fontSize={10} />
                  <YAxis stroke="#64748B" fontSize={10} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#FFFFFF",
                      border: "1px solid #CBD5E1",
                      borderRadius: "8px",
                      fontSize: "12px",
                      color: "#0F172A",
                    }}
                  />
                  <Line type="monotone" dataKey="primary" name={detail.expected_metric} stroke="#16A34A" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="httpErrors" name="http_errors" stroke="#D97706" strokeWidth={1.5} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>

            <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
              <div className="font-semibold text-slate-900">Verification Verdict</div>
              <StatusBadge tone={lastAction?.verification.verdict === "recovered" ? "healthy" : "neutral"}>
                {lastAction ? lastAction.verification.verdict : "No action run"}
              </StatusBadge>
              {lastAction && (
                <div className="space-y-1 pt-2 text-slate-600">
                  <div>Write status: <span className="font-mono text-slate-900">{lastAction.verification.write_status ?? "—"}</span></div>
                  <div>Read status: <span className="font-mono text-slate-900">{lastAction.verification.read_status ?? "—"}</span></div>
                  <div>Redis ready: <span className="font-mono text-slate-900">{lastAction.verification.readiness_status ?? "—"}</span></div>
                  <div>Command-only recovery: <span className="font-mono text-slate-900">{String(lastAction.command_only_recovery ?? false)}</span></div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Ablation & Accuracy Benchmark */}
      {ablation && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Root-Cause Ablation Benchmark ({ablation.total_reports} Experiments · {ablation.fault_types} Fault Types)
              </h2>
              <p className="text-xs text-slate-500">
                Quantitative comparison of Earliest-Alert baseline vs. Verify Ops Dependency Ranker &amp; Validated LangGraph
              </p>
            </div>
            <StatusBadge tone="lime">0 Baseline False Alerts</StatusBadge>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Method</th>
                  <th className="py-2 pr-4">Correct / Total</th>
                  <th className="py-2 pr-4">Accuracy</th>
                  <th className="py-2">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {ablation.methods.map((row) => (
                  <tr key={row.method}>
                    <td className="py-2 pr-4 font-medium text-slate-900">{row.method}</td>
                    <td className="py-2 pr-4 font-mono font-medium text-blue-700">
                      {row.correct} / {row.total}
                    </td>
                    <td className="py-2 pr-4 font-mono font-semibold text-emerald-700">{row.accuracy_pct}%</td>
                    <td className="py-2 text-slate-600">{row.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
