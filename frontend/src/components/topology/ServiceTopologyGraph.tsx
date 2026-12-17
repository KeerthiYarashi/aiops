import { useCallback, useMemo, useState } from "react";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  type ReactFlowInstance,
} from "@xyflow/react";
import {
  Activity,
  Box,
  Database,
  Gauge,
  RotateCcw,
  Server,
  X,
  Zap,
} from "lucide-react";
import type { MetricPoint } from "../../hooks/useVerifyOpsData";
import type {
  IncidentsResponse,
  LogEntry,
  OverviewResponse,
  ServiceHealthStatus,
  TopologyResponse,
  TraceSpan,
} from "../../types/verifyOps";
import { StatusBadge } from "../common/StatusBadge";

export interface TopologyServiceConfig {
  id: string;
  name: string;
  role: string;
  endpoint: string;
  position: { x: number; y: number };
  icon: "zap" | "server" | "database" | "box" | "activity";
  upstream: string[];
  downstream: string[];
}

export interface TopologyEdgeConfig {
  id: string;
  source: string;
  target: string;
  label: string;
  dashed?: boolean;
}

const TOPOLOGY_SERVICES: TopologyServiceConfig[] = [
  {
    id: "locust",
    name: "Locust Traffic",
    role: "Load Generator",
    endpoint: "locust:8089 → api:8000",
    position: { x: 20, y: 140 },
    icon: "zap",
    upstream: [],
    downstream: ["api"],
  },
  {
    id: "api",
    name: "FastAPI Service",
    role: "Core API Gateway",
    endpoint: "POST/GET /items, /ready, /metrics",
    position: { x: 270, y: 140 },
    icon: "server",
    upstream: ["locust", "prometheus"],
    downstream: ["redis", "catalog-service"],
  },
  {
    id: "redis",
    name: "Redis Cache",
    role: "In-Memory Cache Store",
    endpoint: "redis://redis:6379/0",
    position: { x: 540, y: 40 },
    icon: "database",
    upstream: ["api"],
    downstream: [],
  },
  {
    id: "catalog-service",
    name: "Catalog Dependency",
    role: "Downstream Check",
    endpoint: "check_catalog() in main.py",
    position: { x: 540, y: 240 },
    icon: "box",
    upstream: ["api"],
    downstream: [],
  },
  {
    id: "prometheus",
    name: "Prometheus",
    role: "Metrics Scraper (5s)",
    endpoint: "http://prometheus:9090",
    position: { x: 270, y: 310 },
    icon: "activity",
    upstream: [],
    downstream: ["api"],
  },
];

const TOPOLOGY_EDGES: TopologyEdgeConfig[] = [
  { id: "locust-api", source: "locust", target: "api", label: "HTTP /items" },
  { id: "api-redis", source: "api", target: "redis", label: "GET / SET item:*" },
  { id: "api-catalog", source: "api", target: "catalog-service", label: "check_catalog()" },
  { id: "prom-api", source: "prometheus", target: "api", label: "GET /metrics (5s)", dashed: true },
];

type NodeData = {
  id: string;
  name: string;
  role: string;
  status: ServiceHealthStatus | "unknown";
  metricLine: string;
  errorCount: number;
  impacted: boolean;
  icon: TopologyServiceConfig["icon"];
  selected: boolean;
};

function statusColor(status: ServiceHealthStatus | "unknown"): string {
  if (status === "down") return "#DC2626";
  if (status === "degraded") return "#D97706";
  if (status === "healthy") return "#16A34A";
  return "#64748B";
}

function NodeIcon({ icon, className }: { icon: TopologyServiceConfig["icon"]; className?: string }) {
  if (icon === "zap") return <Zap className={className} />;
  if (icon === "database") return <Database className={className} />;
  if (icon === "box") return <Box className={className} />;
  if (icon === "activity") return <Activity className={className} />;
  return <Server className={className} />;
}

function ServiceNode({ data }: NodeProps<Node<NodeData>>) {
  const color = statusColor(data.status);
  const ringClass = data.selected
    ? "ring-2 ring-emerald-500"
    : data.impacted
    ? "ring-1 ring-amber-400"
    : "";

  return (
    <div
      className={`min-w-[190px] rounded-xl border bg-white px-3.5 py-2.5 shadow-sm transition-all ${ringClass}`}
      style={{ borderColor: data.status === "healthy" ? "#CBD5E1" : color }}
    >
      <Handle type="target" position={Position.Left} className="!h-2 !w-2 !border-white !bg-emerald-600" />
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50"
            style={{ color }}
          >
            <NodeIcon icon={data.icon} className="h-3.5 w-3.5" />
          </div>
          <div>
            <div className="text-xs font-semibold text-slate-900">{data.name}</div>
            <div className="text-[10px] text-slate-500">{data.role}</div>
          </div>
        </div>
        <span
          className="h-2.5 w-2.5 rounded-full"
          style={{ backgroundColor: color, boxShadow: `0 0 8px ${color}44` }}
          title={data.status}
        />
      </div>

      <div className="mt-2 flex items-center justify-between border-t border-slate-200 pt-1.5 text-[10px]">
        <span className="font-mono text-slate-500">{data.metricLine}</span>
        {data.errorCount > 0 ? (
          <span className="font-semibold text-rose-600">+{data.errorCount} err</span>
        ) : data.impacted ? (
          <span className="font-semibold text-amber-600">blast radius</span>
        ) : (
          <span className="font-medium text-emerald-700">{data.status}</span>
        )}
      </div>
      <Handle type="source" position={Position.Right} className="!h-2 !w-2 !border-white !bg-blue-600" />
    </div>
  );
}

const NODE_TYPES = { service: ServiceNode };

interface ServiceTopologyGraphProps {
  overview: OverviewResponse | null;
  incidents: IncidentsResponse | null;
  metrics: MetricPoint[];
  logs: LogEntry[];
  prometheusOnline: boolean;
  topology?: TopologyResponse | null;
  traces?: TraceSpan[];
  heightClass?: string;
}

export function ServiceTopologyGraph({
  overview,
  incidents,
  metrics,
  logs,
  prometheusOnline,
  topology = null,
  traces = [],
  heightClass = "h-[430px]",
}: ServiceTopologyGraphProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [rfInstance, setRfInstance] = useState<ReactFlowInstance | null>(null);

  const latestMetric = metrics[metrics.length - 1];

  const { statusMap, errorMap, blastSet } = useMemo(() => {
    const sMap: Record<string, ServiceHealthStatus | "unknown"> = {
      locust: "healthy",
      api: overview ? "healthy" : "unknown",
      redis: "unknown",
      "catalog-service": "unknown",
      prometheus: prometheusOnline ? "healthy" : "degraded",
    };

    for (const svc of overview?.services ?? []) {
      sMap[svc.id] = svc.status;
    }

    const eMap: Record<string, number> = {};
    const latestIncident = incidents?.incidents[0];
    if (latestIncident) {
      for (const c of latestIncident.candidates) {
        eMap[c.dependency] = (eMap[c.dependency] ?? 0) + c.new_errors;
        if (sMap[c.dependency] === "healthy") {
          sMap[c.dependency] = "degraded";
        }
      }
    }

    const bSet = new Set<string>();
    if (sMap.redis !== "healthy" && sMap.redis !== "unknown") bSet.add("api");
    if (sMap["catalog-service"] !== "healthy" && sMap["catalog-service"] !== "unknown") bSet.add("api");

    return { statusMap: sMap, errorMap: eMap, blastSet: bSet };
  }, [overview, incidents, prometheusOnline]);

  const metricLineFor = useCallback(
    (id: string): string => {
      if (id === "api") {
        if (!latestMetric) return "port 8002";
        return `${latestMetric.reqRate ?? 0} req/s · ${latestMetric.p95Ms ?? "—"} ms`;
      }
      if (id === "redis") {
        return latestMetric?.redisMs != null ? `${latestMetric.redisMs} ms avg` : "6379/0";
      }
      if (id === "catalog-service") {
        return latestMetric?.catalogErrRate != null ? `${latestMetric.catalogErrRate} err/s` : "downstream";
      }
      if (id === "prometheus") {
        return prometheusOnline ? "target UP" : "unreachable";
      }
      return "2 users";
    },
    [latestMetric, prometheusOnline]
  );

  const nodes: Node<NodeData>[] = useMemo(
    () =>
      TOPOLOGY_SERVICES.map((svc) => ({
        id: svc.id,
        type: "service",
        position: svc.position,
        data: {
          id: svc.id,
          name: svc.name,
          role: svc.role,
          status: statusMap[svc.id] ?? "unknown",
          metricLine: metricLineFor(svc.id),
          errorCount: errorMap[svc.id] ?? 0,
          impacted: blastSet.has(svc.id),
          icon: svc.icon,
          selected: selectedId === svc.id,
        },
      })),
    [statusMap, metricLineFor, errorMap, blastSet, selectedId]
  );

  const edges: Edge[] = useMemo(
    () =>
      TOPOLOGY_EDGES.map((edge) => {
        const targetStatus = statusMap[edge.target] ?? "healthy";
        const sourceStatus = statusMap[edge.source] ?? "healthy";
        const edgeStatus =
          targetStatus === "down" || sourceStatus === "down"
            ? "down"
            : targetStatus === "degraded" || sourceStatus === "degraded"
            ? "degraded"
            : "healthy";
        const otelEdge = topology?.edges.find(
          (item) => item.source === edge.source && item.target === edge.target
        );
        const errorRatePct =
          otelEdge && otelEdge.calls > 0 ? (otelEdge.errors / otelEdge.calls) * 100 : 0;
        const color = edge.dashed
          ? "#64748B"
          : errorRatePct > 20 || edgeStatus === "down"
          ? "#DC2626"
          : errorRatePct > 5 || edgeStatus === "degraded"
          ? "#D97706"
          : "#16A34A";
        const strokeWidth = edge.dashed
          ? 1.5
          : otelEdge && otelEdge.calls > 20
          ? 3
          : otelEdge && otelEdge.calls > 0
          ? 2.5
          : 2;
        const edgeLabel = otelEdge
          ? `${edge.label} · ${otelEdge.calls} calls · ${otelEdge.avg_ms}ms${
              otelEdge.errors > 0 ? ` · ${errorRatePct.toFixed(1)}% err` : ""
            }`
          : edge.label;
        return {
          id: edge.id,
          source: edge.source,
          target: edge.target,
          label: edgeLabel,
          type: "smoothstep",
          animated: !edge.dashed && (edgeStatus !== "healthy" || errorRatePct > 5),
          style: {
            stroke: color,
            strokeWidth,
            strokeDasharray: edge.dashed ? "5 5" : undefined,
          },
          labelStyle: {
            fill: errorRatePct > 20 ? "#DC2626" : errorRatePct > 5 ? "#D97706" : "#475569",
            fontSize: 10,
          },
          labelBgStyle: { fill: "#FFFFFF", fillOpacity: 0.92 },
          markerEnd: { type: MarkerType.ArrowClosed, color },
        };
      }),
    [statusMap, topology]
  );

  const selectedService = TOPOLOGY_SERVICES.find((s) => s.id === selectedId) ?? null;
  const selectedTraces = useMemo(() => {
    if (!selectedService) return [];
    return traces
      .filter((t) => t.source === selectedService.id || t.target === selectedService.id)
      .slice(0, 6);
  }, [selectedService, traces]);
  const selectedEdges = useMemo(() => {
    if (!selectedService || !topology) return [];
    return topology.edges.filter(
      (e) => e.source === selectedService.id || e.target === selectedService.id
    );
  }, [selectedService, topology]);

  return (
    <div className="relative flex flex-col rounded-xl border border-slate-200 bg-white shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900">Service Dependency Map</h3>
            <StatusBadge tone={topology?.discovery_mode === "opentelemetry" ? "lime" : "neutral"}>
              {topology?.discovery_mode === "opentelemetry" ? "OTel Discovered" : "Configured"}
            </StatusBadge>
          </div>
          <p className="text-[11px] text-slate-500">
            {traces.length > 0
              ? `${traces.length} recent OpenTelemetry spans · Click any node to inspect`
              : "Verify Ops service topology · Click any node to inspect metrics and blast radius"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <StatusBadge tone="healthy">Healthy</StatusBadge>
          <StatusBadge tone="warning">Degraded</StatusBadge>
          <StatusBadge tone="critical">Critical</StatusBadge>
          <button
            onClick={() => rfInstance?.fitView({ duration: 250 })}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700 hover:border-emerald-300"
          >
            <RotateCcw className="h-3 w-3 text-emerald-600" />
            Reset View
          </button>
        </div>
      </div>

      <div className={`relative w-full ${heightClass} bg-slate-50`}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          fitView
          onInit={setRfInstance}
          onNodeClick={(_, node) => setSelectedId(node.id)}
        >
          <Background color="#CBD5E1" gap={20} />
          <Controls />
          <MiniMap />
        </ReactFlow>

        <div className="pointer-events-none absolute bottom-3 left-14 z-10 flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white/95 px-3 py-1.5 text-[10px] text-slate-600 shadow-xs backdrop-blur">
          <span className="font-semibold text-slate-900">Edge Error Rate:</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 bg-emerald-600" />
            ≤ 5%
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 bg-amber-500" />
            &gt; 5%
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 bg-rose-600" />
            &gt; 20%
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 border-t border-dashed border-slate-400" />
            Scrape
          </span>
        </div>

        {selectedService && (
          <div className="absolute top-3 right-3 bottom-3 z-20 w-80 overflow-y-auto rounded-xl border border-slate-200 bg-white/95 p-4 shadow-xl backdrop-blur">
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <div className="text-sm font-semibold text-slate-900">{selectedService.name}</div>
                <div className="font-mono text-[11px] text-slate-500">{selectedService.endpoint}</div>
              </div>
              <button
                onClick={() => setSelectedId(null)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                aria-label="Close service drawer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Status</span>
                <StatusBadge
                  tone={
                    statusMap[selectedService.id] === "healthy"
                      ? "healthy"
                      : statusMap[selectedService.id] === "degraded"
                      ? "warning"
                      : statusMap[selectedService.id] === "down"
                      ? "critical"
                      : "neutral"
                  }
                >
                  {statusMap[selectedService.id]}
                </StatusBadge>
              </div>

              {selectedService.id === "api" && latestMetric && (
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <div>
                    <div className="text-[10px] text-slate-500">CPU / Memory</div>
                    <div className="font-mono text-slate-900">
                      {latestMetric.cpu ?? "—"}% / {latestMetric.memoryMb ?? "—"} MB
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Rate / P95</div>
                    <div className="font-mono text-slate-900">
                      {latestMetric.reqRate ?? 0}/s · {latestMetric.p95Ms ?? "—"}ms
                    </div>
                  </div>
                </div>
              )}

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 space-y-1.5">
                <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                  <Gauge className="h-3.5 w-3.5 text-emerald-600" />
                  Dependencies &amp; Blast Radius
                </div>
                <div>
                  <span className="text-slate-500">Upstream: </span>
                  <span className="font-mono text-slate-900">
                    {selectedService.upstream.length ? selectedService.upstream.join(", ") : "None"}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Downstream: </span>
                  <span className="font-mono text-slate-900">
                    {selectedService.downstream.length ? selectedService.downstream.join(", ") : "None"}
                  </span>
                </div>
                {selectedEdges.length > 0 && (
                  <div className="mt-1.5 space-y-1 border-t border-slate-200 pt-1.5">
                    {selectedEdges.map((edge) => {
                      const errPct = edge.calls > 0 ? (edge.errors / edge.calls) * 100 : 0;
                      return (
                        <div key={edge.id} className="flex items-center justify-between font-mono text-[10px]">
                          <span className="text-slate-500">
                            {edge.source} → {edge.target}
                          </span>
                          <span className={errPct > 5 ? "font-semibold text-rose-600" : "font-semibold text-emerald-700"}>
                            {edge.calls} calls · {edge.avg_ms}ms · {errPct.toFixed(1)}% err
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-semibold text-slate-600">
                  OpenTelemetry Trace Spans ({selectedTraces.length})
                </div>
                {selectedTraces.length > 0 ? (
                  <div className="space-y-1 font-mono text-[10px]">
                    {selectedTraces.map((span) => (
                      <div
                        key={span.span_id}
                        className="flex items-center justify-between rounded border border-slate-200 bg-slate-50 px-2 py-1"
                      >
                        <span className="truncate text-slate-800" title={span.name}>
                          {span.source} → {span.name}
                        </span>
                        <span
                          className={`ml-2 shrink-0 ${
                            span.status === "error" ? "font-semibold text-rose-600" : "font-semibold text-emerald-700"
                          }`}
                        >
                          {span.duration_ms.toFixed(1)}ms · {span.status}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500">No recent spans for this service.</p>
                )}
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-semibold text-slate-600">Recent Related Events</div>
                {logs.slice(0, 4).length > 0 ? (
                  <div className="space-y-1 font-mono text-[10px]">
                    {logs.slice(0, 4).map((l, idx) => (
                      <div key={idx} className="truncate rounded border border-slate-200 bg-slate-50 px-2 py-1 text-slate-600">
                        {l.event} · {l.status ?? l.outcome ?? "ok"}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500">No recent events logged.</p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
