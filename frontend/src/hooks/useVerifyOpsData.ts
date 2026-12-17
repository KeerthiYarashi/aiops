import { useCallback, useEffect, useState } from "react";
import { verifyOpsApi } from "../services/api";
import type {
  AblationResponse,
  DeploymentEntry,
  EvaluationDetail,
  EvaluationSummary,
  IncidentsResponse,
  LogEntry,
  OverviewResponse,
  PrometheusAlert,
  PrometheusTarget,
  ReplayResponse,
  TimeRangeKey,
  TopologyResponse,
  TraceSpan,
} from "../types/verifyOps";

export interface MetricPoint {
  time: string;
  ts: number;
  cpu: number | null;
  memoryMb: number | null;
  reqRate: number | null;
  errRate: number | null;
  p95Ms: number | null;
  redisMs: number | null;
  catalogErrRate: number | null;
}

function parseMatrix(
  result: { status: string; data?: { result?: { values: [number, string][] }[] } },
  scale = 1
): Map<number, number> {
  const map = new Map<number, number>();
  const series = result.data?.result?.[0]?.values ?? [];
  for (const [ts, raw] of series) {
    const val = Number(raw);
    if (Number.isFinite(val)) {
      map.set(ts, Number((val * scale).toFixed(3)));
    }
  }
  return map;
}

export function useVerifyOpsData(timeRange: TimeRangeKey) {
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [incidents, setIncidents] = useState<IncidentsResponse | null>(null);
  const [evaluations, setEvaluations] = useState<EvaluationSummary[]>([]);
  const [selectedReport, setSelectedReport] = useState<string | null>(null);
  const [evaluationDetail, setEvaluationDetail] = useState<EvaluationDetail | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [deployments, setDeployments] = useState<DeploymentEntry[]>([]);
  const [replay, setReplay] = useState<ReplayResponse | null>(null);
  const [ablation, setAblation] = useState<AblationResponse | null>(null);
  const [topology, setTopology] = useState<TopologyResponse | null>(null);
  const [traces, setTraces] = useState<TraceSpan[]>([]);
  const [alerts, setAlerts] = useState<PrometheusAlert[]>([]);
  const [targets, setTargets] = useState<PrometheusTarget[]>([]);
  const [metrics, setMetrics] = useState<MetricPoint[]>([]);
  const [prometheusOnline, setPrometheusOnline] = useState<boolean>(false);
  const [backendOnline, setBackendOnline] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);
  const [lastUpdated, setLastUpdated] = useState<string>("—");

  const refreshCore = useCallback(async () => {
    try {
      const [ov, inc, ev, lg, dp, rp, ab, tp, tr] = await Promise.all([
        verifyOpsApi.getOverview(),
        verifyOpsApi.getIncidents(),
        verifyOpsApi.getEvaluations(),
        verifyOpsApi.getLogs(80),
        verifyOpsApi.getDeployments(),
        verifyOpsApi.getReplay(),
        verifyOpsApi.getAblation().catch(() => null),
        verifyOpsApi.getTopology().catch(() => null),
        verifyOpsApi.getTraces(25).catch(() => ({ traces: [] })),
      ]);
      setOverview(ov);
      setIncidents(inc);
      setEvaluations(ev.evaluations);
      setLogs(lg.logs);
      setDeployments(dp.deployments);
      setReplay(rp);
      if (ab) setAblation(ab);
      if (tp) setTopology(tp);
      setTraces(tr.traces);
      setBackendOnline(true);
      setLastUpdated(new Date().toLocaleTimeString());
      setSelectedReport((prev) => prev ?? ev.evaluations[0]?.report ?? null);
    } catch {
      setBackendOnline(false);
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshPrometheus = useCallback(async () => {
    const step = timeRange === "1h" ? "30s" : "10s";
    try {
      const [cpuR, memR, reqR, errR, p95R, redisR, catErrR, alR, tgR] = await Promise.all([
        verifyOpsApi.queryPrometheusRange('rate(process_cpu_seconds_total{job="verify-ops"}[30s])', timeRange, step),
        verifyOpsApi.queryPrometheusRange('process_resident_memory_bytes{job="verify-ops"}', timeRange, step),
        verifyOpsApi.queryPrometheusRange('sum(rate(http_request_total{job="verify-ops"}[30s]))', timeRange, step),
        verifyOpsApi.queryPrometheusRange('sum(rate(http_request_total{job="verify-ops",http_status=~"5.."}[30s]))', timeRange, step),
        verifyOpsApi.queryPrometheusRange(
          'histogram_quantile(0.95, sum(rate(http_request_duration_seconds_bucket{job="verify-ops",endpoint="/items/{item_id}"}[30s])) by (le))',
          timeRange,
          step
        ),
        verifyOpsApi.queryPrometheusRange(
          'rate(redis_request_duration_seconds_sum{job="verify-ops"}[30s]) / clamp_min(rate(redis_request_duration_seconds_count{job="verify-ops"}[30s]), 1e-6)',
          timeRange,
          step
        ),
        verifyOpsApi.queryPrometheusRange('sum(rate(downstream_calls_total{job="verify-ops",outcome="error"}[30s]))', timeRange, step),
        verifyOpsApi.getPrometheusAlerts(),
        verifyOpsApi.getPrometheusTargets(),
      ]);

      const ok = cpuR.status === "success" || reqR.status === "success";
      setPrometheusOnline(ok);
      setAlerts(alR.data?.alerts ?? []);
      setTargets(tgR.data?.activeTargets ?? []);

      if (ok) {
        const cpuMap = parseMatrix(cpuR, 100);
        const memMap = parseMatrix(memR, 1 / (1024 * 1024));
        const reqMap = parseMatrix(reqR);
        const errMap = parseMatrix(errR);
        const p95Map = parseMatrix(p95R, 1000);
        const redisMap = parseMatrix(redisR, 1000);
        const catMap = parseMatrix(catErrR);

        const timestamps = Array.from(new Set([...cpuMap.keys(), ...reqMap.keys(), ...memMap.keys()])).sort((a, b) => a - b);
        setMetrics(
          timestamps.map((ts) => ({
            ts,
            time: new Date(ts * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
            cpu: cpuMap.get(ts) ?? null,
            memoryMb: memMap.get(ts) ?? null,
            reqRate: reqMap.get(ts) ?? null,
            errRate: errMap.get(ts) ?? 0,
            p95Ms: p95Map.get(ts) ?? null,
            redisMs: redisMap.get(ts) ?? null,
            catalogErrRate: catMap.get(ts) ?? 0,
          }))
        );
      }
    } catch {
      setPrometheusOnline(false);
    }
  }, [timeRange]);

  useEffect(() => {
    refreshCore();
    const id = window.setInterval(refreshCore, 5000);
    return () => window.clearInterval(id);
  }, [refreshCore]);

  useEffect(() => {
    refreshPrometheus();
    const id = window.setInterval(refreshPrometheus, 10000);
    return () => window.clearInterval(id);
  }, [refreshPrometheus]);

  useEffect(() => {
    if (!selectedReport) {
      setEvaluationDetail(null);
      return;
    }
    verifyOpsApi
      .getEvaluationDetail(selectedReport)
      .then(setEvaluationDetail)
      .catch(() => setEvaluationDetail(null));
  }, [selectedReport]);

  return {
    overview,
    incidents,
    evaluations,
    selectedReport,
    setSelectedReport,
    evaluationDetail,
    logs,
    deployments,
    replay,
    ablation,
    topology,
    traces,
    alerts,
    targets,
    metrics,
    prometheusOnline,
    backendOnline,
    loading,
    lastUpdated,
    refreshAll: () => {
      refreshCore();
      refreshPrometheus();
    },
  };
}
