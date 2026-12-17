import { useState } from "react";
import { ArrowRight, Bot, CheckCircle2, GitMerge, Play, ShieldAlert } from "lucide-react";
import { verifyOpsApi } from "../services/api";
import type {
  ActiveInvestigationResponse,
  EvaluationDetail,
  EvaluationSummary,
  LiveDiagnosisResponse,
  LogEntry,
  PageId,
  TraceSpan,
} from "../types/verifyOps";
import { StatusBadge } from "../components/common/StatusBadge";
import { CausalConnectionGraph } from "../components/topology/CausalConnectionGraph";
import { EvidenceGraphView } from "../components/topology/EvidenceGraphView";

interface DiagnosisPageProps {
  evaluations: EvaluationSummary[];
  selectedReport: string | null;
  onSelectReport: (report: string) => void;
  detail: EvaluationDetail | null;
  logs: LogEntry[];
  traces: TraceSpan[];
  onNavigate: (page: PageId) => void;
}

const WORKFLOW_STAGES = [
  "Incident Trigger",
  "Evidence Collection",
  "Anomaly Analysis",
  "Root-Cause Ranking",
  "AI Investigation",
  "Diagnosis Result",
];

export function DiagnosisPage({
  evaluations,
  selectedReport,
  onSelectReport,
  detail,
  logs,
  traces,
  onNavigate,
}: DiagnosisPageProps) {
  const [liveResult, setLiveResult] = useState<LiveDiagnosisResponse | null>(null);
  const [investigation, setInvestigation] = useState<ActiveInvestigationResponse | null>(null);
  const [running, setRunning] = useState(false);
  const [investigating, setInvestigating] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);

  const recordedDiagnosis = detail?.actions[detail.actions.length - 1]?.diagnosis;
  const activeDiagnosis =
    liveResult && liveResult.report === selectedReport ? liveResult.diagnosis : recordedDiagnosis;
  const activeInvestigation =
    investigation && investigation.report === selectedReport ? investigation : null;

  const handleRunLangGraph = async () => {
    if (!selectedReport) return;
    setRunning(true);
    setRunError(null);
    try {
      const response = await verifyOpsApi.runDiagnosis(selectedReport);
      setLiveResult(response);
    } catch (error) {
      setRunError(error instanceof Error ? error.message : "Failed to run LangGraph diagnosis");
    } finally {
      setRunning(false);
    }
  };

  const handleRunInvestigation = async () => {
    if (!selectedReport) return;
    setInvestigating(true);
    setRunError(null);
    try {
      const response = await verifyOpsApi.runInvestigation(selectedReport, 3);
      setInvestigation(response);
    } catch (error) {
      setRunError(error instanceof Error ? error.message : "Failed to run Active Investigation");
    } finally {
      setInvestigating(false);
    }
  };

  const incidentLogs = detail
    ? logs.filter((entry) => {
        const ts = Date.parse(entry.timestamp) / 1000;
        return Number.isFinite(ts) && ts >= detail.injected_at && ts <= detail.cleared_at;
      })
    : [];

  const leadingCause =
    activeInvestigation?.final_diagnosis.root ??
    activeDiagnosis?.root ??
    detail?.candidates[0]?.metric ??
    "unknown";

  const rejectedAlternatives = activeInvestigation
    ? activeInvestigation.hypotheses
        .filter((h) => h.status === "contradicted" || h.updated_rank > 1)
        .slice(0, 3)
        .map((h) => `${h.metric} (${h.status})`)
    : (detail?.candidates.slice(1, 3).map((c) => `${c.metric} (${c.score.toFixed(3)})`) ?? []);

  const decisionStatus = activeInvestigation
    ? activeInvestigation.final_diagnosis.status
    : activeDiagnosis
    ? "diagnosed (run active probes to validate)"
    : "ranked (awaiting AI / probe validation)";

  const recommendedStep =
    activeInvestigation?.initial_diagnosis.recommended_action ??
    activeDiagnosis?.recommended_action ??
    "Inspect service logs & dependency health";

  return (
    <div className="space-y-5">
      {/* Report selector + Live LangGraph Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900">LangGraph AI &amp; Active Investigation</h2>
            <StatusBadge tone="lime">AI Reasoning</StatusBadge>
            <StatusBadge tone="neutral">Deterministic Analysis</StatusBadge>
            <StatusBadge tone="healthy">Read-Only Probe</StatusBadge>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Run the live LangGraph diagnosis graph or Active Investigation probes on any saved fault report.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedReport ?? ""}
            onChange={(e) => {
              onSelectReport(e.target.value);
              setRunError(null);
            }}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900"
          >
            {evaluations.map((ev) => (
              <option key={ev.report} value={ev.report}>
                {ev.fault} · {ev.report}
              </option>
            ))}
          </select>

          <button
            onClick={handleRunLangGraph}
            disabled={!selectedReport || running}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? "Running LangGraph..." : "Run LangGraph Diagnosis"}
          </button>

          <button
            onClick={handleRunInvestigation}
            disabled={!selectedReport || investigating}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-600 bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
          >
            <GitMerge className="h-3.5 w-3.5" />
            {investigating ? "Investigating..." : "Run Active Investigation"}
          </button>
        </div>
      </div>

      {runError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700">
          {runError}
        </div>
      )}

      {/* Visual Workflow Pipeline */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          {WORKFLOW_STAGES.map((stage, idx) => (
            <div key={stage} className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs font-medium text-slate-800">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                <span>{stage}</span>
              </div>
              {idx < WORKFLOW_STAGES.length - 1 && <ArrowRight className="h-3.5 w-3.5 text-slate-400" />}
            </div>
          ))}
        </div>
      </div>

      {/* Unified Incident Decision Panel */}
      {detail && (
        <div className="rounded-xl border border-emerald-200 bg-white p-5 space-y-3 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900">Unified Incident Decision Panel</h3>
              <StatusBadge tone="neutral">Deterministic + AI Separation</StatusBadge>
            </div>
            <StatusBadge
              tone={
                activeInvestigation?.final_diagnosis.status === "supported"
                  ? "healthy"
                  : activeInvestigation?.final_diagnosis.status === "contradicted"
                  ? "critical"
                  : "warning"
              }
            >
              Status: {decisionStatus}
            </StatusBadge>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 text-xs">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-slate-500">Suspected Root Cause</div>
              <div className="mt-1 font-mono font-semibold text-emerald-700">
                {leadingCause} ({detail.fault})
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-slate-500">Next Recommended Step</div>
              <div className="mt-1 font-semibold text-slate-900">{recommendedStep}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-slate-500">Action Risk &amp; Governance</div>
              <div className="mt-1 font-medium text-amber-700">
                Read-Only Probes Auto · Remediation Requires Human Approval
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 text-xs">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
              <div className="font-semibold text-slate-600">Supporting Evidence</div>
              <p className="text-slate-800">
                {activeInvestigation?.final_diagnosis.reason ??
                  activeDiagnosis?.reason ??
                  `Top statistical candidate '${leadingCause}' ranked #1 from Prometheus window.`}
              </p>
              <p className="font-mono text-[11px] text-emerald-700">
                {activeInvestigation
                  ? activeInvestigation.investigation_log.map((s) => `${s.probe_id}: ${s.status}`).join(" · ") ||
                    "No probes run"
                  : `Evidence: ${activeDiagnosis?.evidence.join(", ") || detail.candidates[0]?.metric || "—"}`}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
              <div className="font-semibold text-slate-600">Rejected / Lower-Ranked Alternatives</div>
              <p className="font-mono text-amber-700">
                {rejectedAlternatives.length > 0 ? rejectedAlternatives.join(", ") : "None"}
              </p>
              {activeDiagnosis?.counterfactual && (
                <p className="text-[11px] text-slate-600">{activeDiagnosis.counterfactual}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {detail ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <div className="xl:col-span-2 space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Bot className="h-4 w-4 text-emerald-600" />
                  Root-Cause Investigation Result
                  <StatusBadge tone="lime">AI Reasoning</StatusBadge>
                </div>
                <div className="flex items-center gap-2">
                  {activeDiagnosis?.confidence != null && (
                    <StatusBadge tone="lime">
                      Confidence {Math.round(activeDiagnosis.confidence * 100)}%
                    </StatusBadge>
                  )}
                  <StatusBadge tone={activeDiagnosis ? "healthy" : "neutral"}>
                    {activeDiagnosis ? `source: ${activeDiagnosis.source}` : "Click Run LangGraph Diagnosis"}
                  </StatusBadge>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-slate-500">Injected Fault</div>
                  <div className="mt-1 font-semibold text-slate-900">{detail.fault}</div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-slate-500">Earliest Symptom</div>
                  <div className="mt-1 font-mono font-medium text-amber-700">{detail.earliest_signal ?? "—"}</div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-slate-500">Diagnosed Root Cause</div>
                  <div className="mt-1 font-mono font-semibold text-emerald-700">
                    {activeDiagnosis?.root ?? detail.candidates[0]?.metric ?? "—"}
                  </div>
                </div>
              </div>

              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs">
                <div className="mb-1 font-semibold text-slate-600">LLM Explanation</div>
                <p className="text-slate-800 leading-relaxed">
                  {activeDiagnosis?.reason ??
                    "Click 'Run LangGraph Diagnosis' above to execute the evidence-grounded LangGraph workflow."}
                </p>
              </div>

              {activeDiagnosis?.blast_radius && activeDiagnosis.blast_radius.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  <span className="flex items-center gap-1 text-slate-600">
                    <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
                    Blast Radius:
                  </span>
                  {activeDiagnosis.blast_radius.map((impact) => (
                    <StatusBadge key={impact} tone="warning">
                      {impact}
                    </StatusBadge>
                  ))}
                </div>
              )}

              {activeDiagnosis?.counterfactual && (
                <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/50 p-3 text-xs">
                  <div className="mb-1 font-semibold text-slate-600">Counterfactual Refutation</div>
                  <p className="text-amber-800">{activeDiagnosis.counterfactual}</p>
                </div>
              )}

              {activeDiagnosis?.log_patterns && activeDiagnosis.log_patterns.length > 0 && (
                <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div className="mb-1.5 font-semibold text-slate-600">Compressed Log Patterns</div>
                  <div className="flex flex-wrap gap-2">
                    {activeDiagnosis.log_patterns.map((lp) => (
                      <StatusBadge key={lp.pattern} tone="neutral">
                        {lp.pattern} × {lp.count}
                      </StatusBadge>
                    ))}
                  </div>
                </div>
              )}

              {activeDiagnosis?.git_changes && activeDiagnosis.git_changes.length > 0 && (
                <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div className="mb-1.5 font-semibold text-slate-600">Code-Aware Git Correlation</div>
                  <div className="space-y-1">
                    {activeDiagnosis.git_changes.map((c) => (
                      <div key={c.commit} className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                        <span className="font-semibold text-blue-700">{c.commit}</span>
                        <span className="flex-1 truncate text-slate-900">{c.subject}</span>
                        <span className="text-slate-500">{c.files.slice(0, 2).join(", ")}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-4 flex items-center justify-between text-xs">
                <span className="text-slate-600">
                  Evidence cited:{" "}
                  <span className="font-mono font-medium text-emerald-700">
                    {activeDiagnosis?.evidence?.join(", ") || detail.candidates[0]?.metric}
                  </span>
                </span>
                <button
                  onClick={() => onNavigate("remediation")}
                  className="font-semibold text-emerald-700 hover:underline"
                >
                  Go to Remediation Centre →
                </button>
              </div>
            </div>

            {/* Hypothesis Testing Table */}
            {activeDiagnosis?.hypotheses && activeDiagnosis.hypotheses.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <h3 className="mb-3 text-sm font-semibold text-slate-900">Hypothesis Comparison</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pr-4">Hypothesis</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2 pr-4">Supporting Evidence</th>
                        <th className="py-2">Downstream Impact</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {activeDiagnosis.hypotheses.map((h) => (
                        <tr key={h.metric}>
                          <td className="py-2 pr-4 font-mono text-slate-900">{h.metric}</td>
                          <td className="py-2 pr-4">
                            <StatusBadge tone={h.status === "leading" ? "healthy" : "neutral"}>
                              {h.status}
                            </StatusBadge>
                          </td>
                          <td className="py-2 pr-4 text-slate-600">{h.supporting_evidence}</td>
                          <td className="py-2 font-mono text-slate-500">
                            {h.downstream_impact.join(", ") || "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Causal & LLM Reasoning Graph */}
            <CausalConnectionGraph
              detail={detail}
              diagnosis={activeDiagnosis}
              reportName={selectedReport ?? undefined}
              onNavigate={onNavigate}
            />

            {/* OpenTelemetry Recent Traces + Incident Logs */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  OpenTelemetry Trace Spans ({traces.length})
                </h3>
                {traces.length > 0 ? (
                  <div className="max-h-44 space-y-1.5 overflow-y-auto font-mono text-[11px]">
                    {traces.slice(0, 10).map((span) => (
                      <div
                        key={span.span_id}
                        className="flex items-center justify-between rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5"
                      >
                        <span className={span.status === "error" ? "text-rose-600 font-medium" : "text-slate-800"}>
                          {span.source} → {span.target ?? span.name}
                        </span>
                        <span className="text-slate-500">{span.duration_ms}ms</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">Send traffic to `/items` to record live OpenTelemetry spans.</p>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Incident Window Logs
                </h3>
                {incidentLogs.length > 0 ? (
                  <div className="max-h-44 space-y-1.5 overflow-y-auto font-mono text-[11px]">
                    {incidentLogs.slice(0, 10).map((log, i) => (
                      <div key={i} className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-slate-800">
                        {log.event} · status={log.status ?? log.outcome ?? "—"}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">No matching log lines in current `logs/app.jsonl` window.</p>
                )}
              </div>
            </div>
          </div>

          {/* Ranked Candidates */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">Candidate Root Causes</h3>
              <StatusBadge tone="neutral">Deterministic</StatusBadge>
            </div>
            <div className="space-y-2.5">
              {detail.candidates.map((cand, idx) => (
                <div key={cand.metric} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-slate-900">
                      #{idx + 1} {cand.metric}
                    </span>
                    <span className="font-mono font-semibold text-emerald-700">score {cand.score.toFixed(3)}</span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full bg-emerald-600"
                      style={{ width: `${Math.min(100, Math.round(cand.score * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-xs text-slate-500 shadow-xs">
          Select an experiment report to inspect diagnosis details.
        </div>
      )}

      {activeInvestigation && (
        <div className="space-y-4">
          <div className="rounded-xl border border-blue-200 bg-white p-5 space-y-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Graph-Guided Active Investigation ({activeInvestigation.final_diagnosis.probes_executed} probes · {activeInvestigation.final_diagnosis.duration_ms} ms)
                  </h3>
                  <StatusBadge tone="healthy">Read-Only Probes</StatusBadge>
                </div>
                <p className="text-xs text-slate-500">
                  Stop reason: {activeInvestigation.final_diagnosis.stop_reason} · {activeInvestigation.final_diagnosis.uncertainty_note}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge tone="lime">
                  Entropy {activeInvestigation.final_diagnosis.uncertainty_before} → {activeInvestigation.final_diagnosis.uncertainty_after}
                </StatusBadge>
                <StatusBadge tone={activeInvestigation.final_diagnosis.status === "supported" ? "healthy" : "warning"}>
                  Final: {activeInvestigation.final_diagnosis.root ?? "unresolved"} ({activeInvestigation.final_diagnosis.status})
                </StatusBadge>
              </div>
            </div>

            {/* Live Investigation Timeline */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Live Investigation Timeline
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {[
                  `1. Hypotheses (${activeInvestigation.hypotheses.length})`,
                  "2. Probe Selected",
                  `3. Probe Executed (${activeInvestigation.final_diagnosis.probes_executed})`,
                  "4. Result Received",
                  "5. Evidence Updated",
                  `6. Decision: ${activeInvestigation.final_diagnosis.status}`,
                ].map((stage, i, arr) => (
                  <div key={stage} className="flex items-center gap-2">
                    <span className="rounded-md border border-blue-200 bg-white px-2.5 py-1 font-medium text-slate-800">
                      {stage}
                    </span>
                    {i < arr.length - 1 && <ArrowRight className="h-3.5 w-3.5 text-slate-400" />}
                  </div>
                ))}
              </div>
            </div>

            {activeInvestigation.investigation_log.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Probe Selection &amp; Execution Results
                </div>
                {activeInvestigation.investigation_log.map((step) => (
                  <div key={step.step} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-blue-700">
                        Step {step.step}: {step.probe_id}
                      </span>
                      <StatusBadge tone={step.status === "ok" ? "healthy" : step.status === "unavailable" ? "neutral" : "critical"}>
                        {step.status} · {step.latency_ms}ms
                      </StatusBadge>
                    </div>
                    <div className="text-slate-600">{step.selection_reason}</div>
                    <div className="font-medium text-slate-900">{step.evidence_summary}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
              Note: Active Investigation executes live read-only probes against the currently running system; if this report is an archived fault, live probe results reflect current system health rather than historical fault state.
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Hypothesis</th>
                    <th className="py-2 pr-3">Rank (Init → Final)</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Supporting</th>
                    <th className="py-2">Contradicting</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {activeInvestigation.hypotheses.map((h) => (
                    <tr key={h.hypothesis_id}>
                      <td className="py-2 pr-3 font-mono text-slate-900">{h.metric}</td>
                      <td className="py-2 pr-3 font-mono font-medium text-blue-700">
                        #{h.initial_rank} → #{h.updated_rank} ({h.score})
                      </td>
                      <td className="py-2 pr-3">
                        <StatusBadge
                          tone={h.status === "supported" ? "healthy" : h.status === "contradicted" ? "critical" : "warning"}
                        >
                          {h.status}
                        </StatusBadge>
                      </td>
                      <td className="py-2 pr-3 text-slate-600">{h.supporting_evidence.join(" | ") || "—"}</td>
                      <td className="py-2 text-rose-600">{h.contradicting_evidence.join(" | ") || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <EvidenceGraphView snapshots={activeInvestigation.graph_snapshots} />
        </div>
      )}
    </div>
  );
}
