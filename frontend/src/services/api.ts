import type {
  AblationResponse,
  ActiveInvestigationResponse,
  DeploymentEntry,
  EvaluationDetail,
  EvaluationSummary,
  IncidentsResponse,
  LiveDiagnosisResponse,
  LogEntry,
  OverviewResponse,
  PrometheusAlert,
  PrometheusMatrixResult,
  PrometheusResponse,
  PrometheusTarget,
  ReplayResponse,
  TimeRangeKey,
  TopologyResponse,
  TraceSpan,
} from "../types/verifyOps";

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, "") ?? "";

async function fetchJson<T>(path: string, timeoutMs = 6000): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} on ${path}`);
    }
    return (await response.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

export function rangeToSeconds(range: TimeRangeKey): number {
  if (range === "5m") return 300;
  if (range === "1h") return 3600;
  return 900;
}

export const verifyOpsApi = {
  getOverview: () => fetchJson<OverviewResponse>("/api/overview"),
  getIncidents: () => fetchJson<IncidentsResponse>("/incidents"),
  getEvaluations: () => fetchJson<{ evaluations: EvaluationSummary[] }>("/evaluations"),
  getEvaluationDetail: (reportName: string) =>
    fetchJson<EvaluationDetail>(`/api/evaluations/${encodeURIComponent(reportName)}`),
  getLogs: (limit = 80) => fetchJson<{ logs: LogEntry[] }>(`/api/logs?limit=${limit}`),
  getDeployments: () => fetchJson<{ deployments: DeploymentEntry[] }>("/api/deployments"),
  getReplay: () => fetchJson<ReplayResponse>("/api/replay"),
  getAblation: () => fetchJson<AblationResponse>("/api/ablation"),
  getTopology: () => fetchJson<TopologyResponse>("/api/topology"),
  getTraces: (limit = 25) => fetchJson<{ traces: TraceSpan[] }>(`/api/traces?limit=${limit}`),
  runDiagnosis: async (reportName: string): Promise<LiveDiagnosisResponse> => {
    const response = await fetch(`${API_BASE}/api/diagnose/${encodeURIComponent(reportName)}`, {
      method: "POST",
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} running diagnosis`);
    }
    return (await response.json()) as LiveDiagnosisResponse;
  },
  runInvestigation: async (reportName: string, maxProbes = 3): Promise<ActiveInvestigationResponse> => {
    const response = await fetch(
      `${API_BASE}/api/investigate/${encodeURIComponent(reportName)}?max_probes=${maxProbes}`,
      { method: "POST" }
    );
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} running active investigation`);
    }
    return (await response.json()) as ActiveInvestigationResponse;
  },
  queryPrometheusRange: (query: string, range: TimeRangeKey, step = "15s") => {
    const end = Math.floor(Date.now() / 1000);
    const start = end - rangeToSeconds(range);
    const params = new URLSearchParams({
      query,
      start: String(start),
      end: String(end),
      step,
    });
    return fetchJson<PrometheusResponse<PrometheusMatrixResult>>(
      `/api/prometheus/query_range?${params.toString()}`
    );
  },
  getPrometheusAlerts: () =>
    fetchJson<{ status: string; data?: { alerts?: PrometheusAlert[] } }>("/api/prometheus/alerts"),
  getPrometheusTargets: () =>
    fetchJson<{ status: string; data?: { activeTargets?: PrometheusTarget[] } }>("/api/prometheus/targets"),
  eventsUrl: `${API_BASE}/api/events`,
};
