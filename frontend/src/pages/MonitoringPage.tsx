import type { MetricPoint } from "../hooks/useVerifyOpsData";
import type { PrometheusAlert, PrometheusTarget } from "../types/verifyOps";
import { MetricChartCard } from "../components/charts/MetricChartCard";
import { StatusBadge } from "../components/common/StatusBadge";

interface MonitoringPageProps {
  metrics: MetricPoint[];
  alerts: PrometheusAlert[];
  targets: PrometheusTarget[];
  prometheusOnline: boolean;
}

export function MonitoringPage({
  metrics,
  alerts,
  targets,
  prometheusOnline,
}: MonitoringPageProps) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Prometheus Scrape Targets</h2>
            <StatusBadge tone="neutral">Deterministic Telemetry</StatusBadge>
          </div>
          {targets.length > 0 ? (
            <div className="space-y-2">
              {targets.map((target, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                >
                  <div>
                    <div className="font-mono text-slate-900">{target.scrapeUrl}</div>
                    <div className="text-[11px] text-slate-500">job={target.labels.job ?? "unknown"}</div>
                  </div>
                  <StatusBadge tone={target.health === "up" ? "healthy" : "critical"}>
                    {target.health}
                  </StatusBadge>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500">No Prometheus targets reported (check Prometheus container).</p>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Configured Alert Rules</h2>
            <StatusBadge tone="neutral">Deterministic Analysis</StatusBadge>
          </div>
          {alerts.length > 0 ? (
            <div className="space-y-2">
              {alerts.map((alert, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                >
                  <div>
                    <div className="font-medium text-slate-900">{alert.labels.alertname}</div>
                    <div className="text-[11px] text-slate-500">{alert.annotations.summary}</div>
                  </div>
                  <StatusBadge tone={alert.state === "firing" ? "critical" : "warning"}>
                    {alert.state}
                  </StatusBadge>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs font-medium text-emerald-700">All Prometheus alert rules are currently clear (no firing alerts).</p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <MetricChartCard title="API Process CPU" subtitle="process_cpu_seconds_total rate" data={metrics} dataKey="cpu" unit="%" prometheusOnline={prometheusOnline} />
        <MetricChartCard title="API Resident Memory" subtitle="process_resident_memory_bytes" data={metrics} dataKey="memoryMb" unit="MB" prometheusOnline={prometheusOnline} />
        <MetricChartCard title="HTTP Request Rate" subtitle="All endpoints" data={metrics} dataKey="reqRate" unit="req/s" prometheusOnline={prometheusOnline} />
        <MetricChartCard title="HTTP 5xx Error Rate" subtitle="Server failures" data={metrics} dataKey="errRate" unit="err/s" color="#f59e0b" prometheusOnline={prometheusOnline} />
        <MetricChartCard title="Item Read P95 Latency" subtitle="/items/{item_id}" data={metrics} dataKey="p95Ms" unit="ms" prometheusOnline={prometheusOnline} />
        <MetricChartCard title="Catalog Error Rate" subtitle="downstream_calls_total outcome=error" data={metrics} dataKey="catalogErrRate" unit="err/s" color="#f43f5e" prometheusOnline={prometheusOnline} />
      </div>
    </div>
  );
}
