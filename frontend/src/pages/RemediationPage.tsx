import { useState } from "react";
import { Check, Copy, ShieldCheck, Terminal } from "lucide-react";
import type { EvaluationDetail, EvaluationSummary } from "../types/verifyOps";
import { StatusBadge } from "../components/common/StatusBadge";

interface RemediationPageProps {
  evaluations: EvaluationSummary[];
  selectedReport: string | null;
  onSelectReport: (report: string) => void;
  detail: EvaluationDetail | null;
}

export function RemediationPage({
  evaluations,
  selectedReport,
  onSelectReport,
  detail,
}: RemediationPageProps) {
  const [copied, setCopied] = useState(false);
  const latestAction = detail?.actions[detail.actions.length - 1];
  const recommended = latestAction?.recommended_action ?? "restart";
  const pendingApproval = [...(detail?.approvals ?? [])].reverse().find((a) => !a.used);
  const approvePlan = pendingApproval ? `evaluation\\${pendingApproval.file}` : "evaluation\\<approval-file>.approval";
  const cliCommands = `python -B -m remediation.runbook evaluation\\${selectedReport ?? "<report>"} --action ${recommended}
python -B -m remediation.runbook evaluation\\${selectedReport ?? "<report>"} --action ${recommended} --approve --plan ${approvePlan}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(cliCommands);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Human-in-the-Loop Remediation Centre</h2>
            <StatusBadge tone="warning">Human Approval Required</StatusBadge>
          </div>
          <p className="text-xs text-slate-500">
            All actions require an expiring, single-use CLI approval file bound to the report SHA-256 and container ID.
          </p>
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

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {/* Approval Card */}
        <div className="rounded-xl border border-emerald-200 bg-white p-5 space-y-4 shadow-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Proposed Remediation Action
            </div>
            <StatusBadge tone={pendingApproval ? "warning" : latestAction ? "healthy" : "neutral"}>
              {pendingApproval ? "Pending CLI Approval" : latestAction ? latestAction.execution : "Not run"}
            </StatusBadge>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-slate-500">Recommended Action</div>
              <div className="mt-1 font-mono text-sm font-semibold text-emerald-700">{recommended}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-slate-500">Target Container</div>
              <div className="mt-1 font-mono text-slate-900">
                {latestAction?.target_version?.slice(0, 12) ?? "verify-ops-api"}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5">
            <div className="font-semibold text-slate-600">Safety Pre-Execution Checks</div>
            <ul className="list-disc pl-4 text-slate-700 space-y-1">
              <li>Report SHA-256 integrity verified against `.approval` token</li>
              <li>Target container ID matches live `docker compose ps -q`</li>
              <li>Approval token is single-use and expires after 10 minutes</li>
            </ul>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-slate-600">
                <Terminal className="h-3.5 w-3.5 text-emerald-600" />
                CLI Approval Commands
              </div>
              <button
                onClick={handleCopy}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:border-emerald-300 hover:text-emerald-700"
              >
                {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                {copied ? "Copied!" : "Copy"}
              </button>
            </div>
            <pre className="overflow-x-auto font-mono text-[11px] text-slate-800 select-all">
{cliCommands}
            </pre>
          </div>
        </div>

        {/* Execution History */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">Execution &amp; Approval Audit History</h3>
          {detail && detail.actions.length > 0 ? (
            <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
              {detail.actions.map((act, idx) => (
                <div key={idx} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">
                      {act.action ?? "check"} · {act.execution}
                    </span>
                    <StatusBadge tone={act.verification.verdict === "recovered" ? "healthy" : "warning"}>
                      {act.verification.verdict}
                    </StatusBadge>
                  </div>
                  <div className="text-slate-500">
                    Operator: {act.operator ?? "unknown"} · {new Date(act.time).toLocaleString()}
                  </div>
                  <div className="text-slate-700">{act.diagnosis.reason}</div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500">No remediation actions recorded for this experiment yet.</p>
          )}
        </div>
      </div>
    </div>
  );
}
