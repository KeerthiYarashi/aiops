import { useMemo, useState } from "react";
import { Background, Controls, MarkerType, ReactFlow, type Edge, type Node } from "@xyflow/react";
import { Check, Copy, X } from "lucide-react";
import type { DiagnosisResult, EvaluationDetail, PageId } from "../../types/verifyOps";
import { StatusBadge } from "../common/StatusBadge";

interface CausalConnectionGraphProps {
  detail: EvaluationDetail;
  diagnosis?: DiagnosisResult;
  reportName?: string;
  onNavigate?: (page: PageId) => void;
}

interface CausalNodeMeta {
  title: string;
  category: string;
  detail: string;
  tone: "healthy" | "warning" | "critical" | "lime" | "neutral";
  cliCommand?: string;
}

export function CausalConnectionGraph({
  detail,
  diagnosis,
  reportName,
  onNavigate,
}: CausalConnectionGraphProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const { nodes, edges, metaMap } = useMemo(() => {
    const rfNodes: Node[] = [];
    const rfEdges: Edge[] = [];
    const meta: Record<string, CausalNodeMeta> = {};

    const addNode = (
      id: string,
      x: number,
      y: number,
      label: string,
      border: string,
      info: CausalNodeMeta
    ) => {
      rfNodes.push({
        id,
        position: { x, y },
        data: { label },
        style: {
          background: "#FFFFFF",
          color: "#0F172A",
          border: `1.5px solid ${border}`,
          borderRadius: 10,
          padding: "7px 11px",
          fontSize: 11,
          width: 195,
          boxShadow: "0 1px 2px rgba(15, 23, 42, 0.06)",
        },
      });
      meta[id] = info;
    };

    const addEdge = (source: string, target: string, label: string, color: string, animated = false) => {
      rfEdges.push({
        id: `${source}->${target}-${label}`,
        source,
        target,
        label,
        type: "smoothstep",
        animated,
        style: { stroke: color, strokeWidth: 1.6 },
        labelStyle: { fill: color, fontSize: 9, fontWeight: 600 },
        labelBgStyle: { fill: "#FFFFFF", fillOpacity: 0.92 },
        markerEnd: { type: MarkerType.ArrowClosed, color },
      });
    };

    // Column 1: Signals / Context (x = 20)
    let col1Y = 20;
    const symptomId = "signal-earliest";
    addNode(
      symptomId,
      20,
      col1Y,
      `Earliest Symptom: ${detail.earliest_signal ?? "unknown"}`,
      "#D97706",
      {
        title: detail.earliest_signal ?? "unknown",
        category: "Earliest Anomaly Signal",
        detail: `First metric crossing statistical MAD/CUSUM threshold during injected fault '${detail.fault}'.`,
        tone: "warning",
      }
    );
    col1Y += 86;

    const topLog = diagnosis?.log_patterns?.[0];
    if (topLog) {
      const logId = "signal-logs";
      addNode(logId, 20, col1Y, `Log Pattern: ${topLog.pattern} (×${topLog.count})`, "#64748B", {
        title: topLog.pattern,
        category: "Compressed Log Pattern",
        detail: `Observed ${topLog.count} matching log entries in the incident window.`,
        tone: "neutral",
      });
      col1Y += 86;
    }

    const topGit = diagnosis?.git_changes?.[0];
    if (topGit) {
      const gitId = "signal-git";
      addNode(gitId, 20, col1Y, `Git: ${topGit.commit} · ${topGit.subject.slice(0, 22)}`, "#2563EB", {
        title: `${topGit.commit}: ${topGit.subject}`,
        category: "Recent Code Change",
        detail: `Files: ${topGit.files.join(", ") || "—"}`,
        tone: "neutral",
      });
    }

    // Column 2: Ranked Candidates / Hypotheses (x = 290)
    const leadingRoot = diagnosis?.root ?? detail.candidates[0]?.metric ?? "unknown";
    const candidates = detail.candidates.slice(0, 4);
    candidates.forEach((cand, idx) => {
      const candId = `cand-${cand.metric}`;
      const isLeading = cand.metric === leadingRoot;
      const border = isLeading ? "#16A34A" : idx === 1 ? "#D97706" : "#CBD5E1";
      addNode(
        candId,
        290,
        20 + idx * 78,
        `${isLeading ? "★ " : ""}#${idx + 1} ${cand.metric} (${cand.score.toFixed(3)})`,
        border,
        {
          title: cand.metric,
          category: isLeading ? "Leading Root Cause" : "Alternative Candidate",
          detail: `Statistical rank #${idx + 1} with combined score ${cand.score.toFixed(3)}.`,
          tone: isLeading ? "healthy" : "warning",
        }
      );

      addEdge(
        symptomId,
        candId,
        isLeading ? "RANKED_TOP" : "EVALUATED",
        isLeading ? "#16A34A" : "#64748B",
        isLeading
      );
      if (topLog && isLeading) {
        addEdge("signal-logs", candId, "CORROBORATES", "#16A34A");
      }
      if (topGit && isLeading) {
        addEdge("signal-git", candId, "CONTEXT", "#2563EB");
      }
    });

    // Column 3: LLM / Reasoning & Impact (x = 560)
    const leadingNodeId = `cand-${leadingRoot}`;
    const hasLeadingNode = rfNodes.some((n) => n.id === leadingNodeId);
    const sourceRootId = hasLeadingNode ? leadingNodeId : symptomId;

    let col3Y = 20;
    const reasonId = "llm-diagnosis";
    addNode(
      reasonId,
      560,
      col3Y,
      diagnosis
        ? `${diagnosis.source.toUpperCase()}: ${leadingRoot} (${Math.round((diagnosis.confidence ?? 0.7) * 100)}%)`
        : `Pending LangGraph Run: ${leadingRoot}`,
      "#2563EB",
      {
        title: `Diagnosis (${diagnosis?.source ?? "statistical"})`,
        category: "LangGraph Reasoning",
        detail: diagnosis?.reason ?? "Click 'Run LangGraph Diagnosis' to synthesize evidence-grounded reasoning.",
        tone: "lime",
      }
    );
    addEdge(sourceRootId, reasonId, diagnosis ? "EXPLAINED_BY" : "NEXT_STEP", "#2563EB", Boolean(diagnosis));
    col3Y += 86;

    const blastItems = diagnosis?.blast_radius ?? [];
    if (blastItems.length > 0) {
      const blastId = "impact-blast";
      addNode(blastId, 560, col3Y, `Blast Radius: ${blastItems.slice(0, 3).join(", ")}`, "#DC2626", {
        title: "Downstream Blast Radius",
        category: "Impact Propagation",
        detail: `Downstream metrics/services impacted: ${blastItems.join(", ")}`,
        tone: "critical",
      });
      addEdge(sourceRootId, blastId, "IMPACTS", "#DC2626", true);
      col3Y += 86;
    }

    if (diagnosis?.counterfactual) {
      const cfId = "impact-counterfactual";
      addNode(cfId, 560, col3Y, `Refuted Alternative: ${detail.candidates[1]?.metric ?? "other"}`, "#D97706", {
        title: "Counterfactual Refutation",
        category: "Why Not Other Candidates",
        detail: diagnosis.counterfactual,
        tone: "warning",
      });
      addEdge(reasonId, cfId, "REFUTES", "#D97706");
      col3Y += 86;
    }

    if (diagnosis?.recommended_action) {
      const actId = "action-recommended";
      const reportFile = reportName ?? "<report.json>";
      const dryRunCmd = `python -B -m remediation.runbook evaluation\\${reportFile} --action ${diagnosis.recommended_action}`;
      const pendingApproval = [...(detail.approvals ?? [])]
        .reverse()
        .find((a) => !a.used && a.action === diagnosis.recommended_action);
      const approvePlan = pendingApproval ? `evaluation\\${pendingApproval.file}` : "evaluation\\<approval-file>.approval";
      const approveCmd = `${dryRunCmd} --approve --plan ${approvePlan}`;
      addNode(actId, 560, col3Y, `Action: ${diagnosis.recommended_action}`, "#16A34A", {
        title: diagnosis.recommended_action,
        category: "Human-Gated Remediation",
        detail: `Recommended runbook action '${diagnosis.recommended_action}' (requires CLI approval).`,
        tone: "healthy",
        cliCommand: `${dryRunCmd}\n${approveCmd}`,
      });
      addEdge(reasonId, actId, "RECOMMENDS", "#16A34A");
    }

    return { nodes: rfNodes, edges: rfEdges, metaMap: meta };
  }, [detail, diagnosis, reportName]);

  const selectedMeta = selectedId ? metaMap[selectedId] : null;

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Causal &amp; LLM Reasoning Graph
          </h3>
          <p className="text-[11px] text-slate-500">
            Visualizes how earliest symptoms, log/git context, ranked candidates, blast radius, and LangGraph reasoning connect. Click any node to inspect.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[10px]">
          <StatusBadge tone="warning">Symptom / Refuted</StatusBadge>
          <StatusBadge tone="healthy">Leading Root / Action</StatusBadge>
          <StatusBadge tone="lime">LangGraph Reasoning</StatusBadge>
          <StatusBadge tone="critical">Blast Radius</StatusBadge>
        </div>
      </div>

      <div className="relative h-[340px] w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          fitView
          onNodeClick={(_, n) => {
            setSelectedId(n.id);
            setCopied(false);
          }}
        >
          <Background color="#CBD5E1" gap={20} />
          <Controls />
        </ReactFlow>
      </div>

      {selectedMeta && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-2.5">
          <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-2">
            <div>
              <div className="font-semibold text-slate-900">{selectedMeta.title}</div>
              <div className="text-[10px] font-medium text-blue-600">{selectedMeta.category}</div>
            </div>
            <button
              onClick={() => setSelectedId(null)}
              className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
              aria-label="Close node inspector"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="leading-relaxed text-slate-700">{selectedMeta.detail}</p>

          {selectedMeta.cliCommand && (
            <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-600">
                  CLI Dry-Run / Approval Preview Command
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleCopy(selectedMeta.cliCommand!)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-emerald-300 hover:text-emerald-700"
                  >
                    {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                    {copied ? "Copied!" : "Copy Command"}
                  </button>
                  {onNavigate && (
                    <button
                      onClick={() => onNavigate("remediation")}
                      className="rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                    >
                      Open Remediation Centre →
                    </button>
                  )}
                </div>
              </div>
              <pre className="overflow-x-auto rounded bg-slate-50 p-2 font-mono text-[11px] text-slate-900 select-all">
                {selectedMeta.cliCommand}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
