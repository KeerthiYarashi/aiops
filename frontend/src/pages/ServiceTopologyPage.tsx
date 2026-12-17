import type { MetricPoint } from "../hooks/useVerifyOpsData";
import type { IncidentsResponse, LogEntry, OverviewResponse, TopologyResponse, TraceSpan } from "../types/verifyOps";
import { ServiceTopologyGraph } from "../components/topology/ServiceTopologyGraph";

interface ServiceTopologyPageProps {
  overview: OverviewResponse | null;
  incidents: IncidentsResponse | null;
  metrics: MetricPoint[];
  logs: LogEntry[];
  topology: TopologyResponse | null;
  traces: TraceSpan[];
  prometheusOnline: boolean;
}

export function ServiceTopologyPage({
  overview,
  incidents,
  metrics,
  logs,
  topology,
  traces,
  prometheusOnline,
}: ServiceTopologyPageProps) {
  return (
    <div className="space-y-4">
      <ServiceTopologyGraph
        overview={overview}
        incidents={incidents}
        metrics={metrics}
        logs={logs}
        prometheusOnline={prometheusOnline}
        topology={topology}
        traces={traces}
        heightClass="h-[560px]"
      />
    </div>
  );
}
