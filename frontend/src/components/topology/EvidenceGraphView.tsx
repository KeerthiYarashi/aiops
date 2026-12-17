import { useMemo, useState } from "react";
import { Background, Controls, MarkerType, ReactFlow, type Edge, type Node } from "@xyflow/react";
import { X } from "lucide-react";
import type { EvidenceGraphNode, EvidenceGraphSnapshot } from "../../types/verifyOps";
import { StatusBadge } from "../common/StatusBadge";

interface EvidenceGraphViewProps {
  snapshots: EvidenceGraphSnapshot[];
}

const COLUMN_X: Record<EvidenceGraphNode["node_type"], number> = {
  service: 40,
  metric: 270,
  anomaly: 270,
  trace_span: 40,
  deployment_event: 40,
  hypothesis: 520,
  diagnostic_probe: 770,
  probe_result: 1000,
};

function colorForNode(node: EvidenceGraphNode): string {
  if (node.node_type === "service") {
    return node.status === "healthy" ? "#16A34A" : "#D97706";
  }
  if (node.node_type === "anomaly") return "#DC2626";
  if (node.node_type === "hypothesis") {
    if (node.status === "supported") return "#16A34A";
    if (node.status === "contradicted") return "#DC2626";
    return "#D97706";
  }
  if (node.node_type === "diagnostic_probe") return "#2563EB";
  if (node.node_type === "probe_result") {
    if (node.status === "ok") return "#16A34A";
    if (node.status === "error" || node.status === "degraded") return "#DC2626";
    return "#64748B";
  }
  return "#CBD5E1";
}

function colorForRelation(relation: string): string {
  if (relation === "SUPPORTS") return "#16A34A";
  if (relation === "CONTRADICTS") return "#DC2626";
  if (relation === "TESTED_BY" || relation === "PRODUCED") return "#2563EB";
  if (relation === "DEPENDS_ON") return "#0284C7";
  return "#64748B";
}

export function EvidenceGraphView({ snapshots }: EvidenceGraphViewProps) {
  const [stepIdx, setStepIdx] = useState<number>(Math.max(0, snapshots.length - 1));
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const safeIdx = Math.min(stepIdx, Math.max(0, snapshots.length - 1));
  const snapshot = snapshots[safeIdx];

  const { nodes, edges } = useMemo(() => {
    if (!snapshot) return { nodes: [], edges: [] };
    const laneCounters: Record<string, number> = {};
    const rfNodes: Node[] = snapshot.nodes.map((n) => {
      const col = n.node_type === "metric" || n.node_type === "anomaly" ? "metric_col" : n.node_type;
      const idx = laneCounters[col] ?? 0;
      laneCounters[col] = idx + 1;
      const border = colorForNode(n);
      return {
        id: n.id,
        position: { x: COLUMN_X[n.node_type] ?? 260, y: 20 + idx * 72 },
        data: {
          label: `${n.label}${n.status ? ` [${n.status}]` : ""}`,
        },
        style: {
          background: "#FFFFFF",
          color: "#0F172A",
          border: `1.5px solid ${border}`,
          borderRadius: 8,
          padding: "6px 10px",
          fontSize: 11,
          width: 200,
          boxShadow: "0 1px 2px rgba(15, 23, 42, 0.06)",
        },
      };
    });

    const rfEdges: Edge[] = snapshot.edges.map((e, i) => {
      const stroke = colorForRelation(e.relation);
      return {
        id: `${e.source}-${e.target}-${e.relation}-${i}`,
        source: e.source,
        target: e.target,
        label: e.relation,
        type: "smoothstep",
        animated: e.relation === "TESTED_BY" || e.relation === "PRODUCED",
        style: { stroke, strokeWidth: 1.5 },
        labelStyle: { fill: stroke, fontSize: 9, fontWeight: 600 },
        labelBgStyle: { fill: "#FFFFFF", fillOpacity: 0.92 },
        markerEnd: { type: MarkerType.ArrowClosed, color: stroke },
      };
    });

    return { nodes: rfNodes, edges: rfEdges };
  }, [snapshot]);

  if (!snapshot) return null;

  const selectedNode = snapshot.nodes.find((n) => n.id === selectedNodeId) ?? null;
  const relatedEdges = selectedNode
    ? snapshot.edges.filter((e) => e.source === selectedNode.id || e.target === selectedNode.id)
    : [];

  const graphStats = useMemo(() => {
    const degreeMap: Record<string, number> = {};
    for (const edge of snapshot.edges) {
      degreeMap[edge.source] = (degreeMap[edge.source] ?? 0) + 1;
      degreeMap[edge.target] = (degreeMap[edge.target] ?? 0) + 1;
    }
    const hotNodes = [...snapshot.nodes]
      .map((node) => ({ node, degree: degreeMap[node.id] ?? 0 }))
      .sort((a, b) => b.degree - a.degree)
      .slice(0, 6);

    return {
      nodes: snapshot.nodes.length,
      edges: snapshot.edges.length,
      hypotheses: snapshot.nodes.filter((n) => n.node_type === "hypothesis").length,
      probes: snapshot.nodes.filter((n) => n.node_type === "diagnostic_probe").length,
      hotNodes,
    };
  }, [snapshot]);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Incident Evidence Graph (NetworkX + React Flow)</h3>
          <p className="text-[11px] text-slate-500">
            Step {snapshot.step}: {snapshot.label} · Uncertainty Entropy: {snapshot.entropy}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {snapshots.map((snap, idx) => (
            <button
              key={snap.step}
              onClick={() => setStepIdx(idx)}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                safeIdx === idx
                  ? "border-emerald-600 bg-emerald-50 text-emerald-700"
                  : "border-slate-200 bg-slate-50 text-slate-600 hover:text-slate-900"
              }`}
            >
              Step {snap.step}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-[10px]">
        <StatusBadge tone="healthy">Healthy / Supported</StatusBadge>
        <StatusBadge tone="warning">Degraded / Unresolved</StatusBadge>
        <StatusBadge tone="critical">Anomaly / Contradicted</StatusBadge>
        <StatusBadge tone="lime">Selected Probe</StatusBadge>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <div className="lg:col-span-3 space-y-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Graph Stats
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded border border-slate-200 bg-white px-2.5 py-1.5">
                <div className="text-[10px] text-slate-500">Nodes</div>
                <div className="font-mono font-semibold text-slate-900">{graphStats.nodes}</div>
              </div>
              <div className="rounded border border-slate-200 bg-white px-2.5 py-1.5">
                <div className="text-[10px] text-slate-500">Edges</div>
                <div className="font-mono font-semibold text-slate-900">{graphStats.edges}</div>
              </div>
              <div className="rounded border border-slate-200 bg-white px-2.5 py-1.5">
                <div className="text-[10px] text-slate-500">Hypotheses</div>
                <div className="font-mono font-semibold text-amber-600">{graphStats.hypotheses}</div>
              </div>
              <div className="rounded border border-slate-200 bg-white px-2.5 py-1.5">
                <div className="text-[10px] text-slate-500">Probes</div>
                <div className="font-mono font-semibold text-blue-600">{graphStats.probes}</div>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Load-Bearing Entities
            </div>
            <div className="space-y-1.5">
              {graphStats.hotNodes.map(({ node, degree }) => (
                <button
                  key={node.id}
                  onClick={() => setSelectedNodeId(node.id)}
                  className={`flex w-full items-center justify-between rounded border px-2.5 py-1.5 text-left text-[11px] transition-colors ${
                    selectedNodeId === node.id
                      ? "border-emerald-500 bg-emerald-50 text-slate-900"
                      : "border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-slate-900"
                  }`}
                >
                  <span className="truncate font-mono">{node.label}</span>
                  <span className="ml-2 shrink-0 font-mono text-[10px] text-emerald-700">{degree} deg</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="relative h-[420px] w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-50 lg:col-span-9">
          <ReactFlow nodes={nodes} edges={edges} fitView onNodeClick={(_, n) => setSelectedNodeId(n.id)}>
            <Background color="#CBD5E1" gap={20} />
            <Controls />
          </ReactFlow>

          {selectedNode && (
            <div className="absolute top-3 right-3 bottom-3 z-20 w-80 overflow-y-auto rounded-xl border border-slate-200 bg-white/95 p-4 text-xs shadow-xl backdrop-blur">
              <div className="flex items-start justify-between border-b border-slate-200 pb-2">
                <div>
                  <div className="font-semibold text-slate-900">{selectedNode.label}</div>
                  <div className="font-mono text-[10px] text-blue-600">{selectedNode.node_type}</div>
                </div>
                <button onClick={() => setSelectedNodeId(null)} className="text-slate-500 hover:text-slate-900">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-3 space-y-2">
                <div><span className="text-slate-500">Provenance:</span> <span className="font-mono text-slate-900">{selectedNode.provenance}</span></div>
                <div><span className="text-slate-500">Timestamp:</span> <span className="font-mono text-slate-900">{selectedNode.timestamp || "—"}</span></div>
                {selectedNode.status && <div><span className="text-slate-500">Status:</span> <span className="font-medium text-emerald-700">{selectedNode.status}</span></div>}
                {selectedNode.summary && (
                  <div className="rounded border border-slate-200 bg-slate-50 p-2 text-slate-800">{selectedNode.summary}</div>
                )}
                <div>
                  <div className="mb-1 font-semibold text-slate-600">Relationships ({relatedEdges.length})</div>
                  <div className="space-y-1 font-mono text-[10px]">
                    {relatedEdges.map((edge, i) => (
                      <div key={i} className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-slate-600">
                        {edge.source} —[{edge.relation}]→ {edge.target}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
