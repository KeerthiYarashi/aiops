import { StatusBadge } from "../components/common/StatusBadge";

interface SettingsPageProps {
  backendOnline: boolean;
  prometheusOnline: boolean;
  environment: "Local" | "AWS";
}

const INTEGRATIONS = [
  { name: "FastAPI Control Layer", endpoint: "/api/overview, /incidents, /evaluations", status: "Active" },
  { name: "Prometheus HTTP API Proxy", endpoint: "/api/prometheus/query_range, /alerts, /targets", status: "Active" },
  { name: "OpenTelemetry SDK & Topology", endpoint: "/api/topology, /api/traces (live span discovery)", status: "Active" },
  { name: "LangGraph Diagnosis API", endpoint: "POST /api/diagnose/{report} (Ollama / Bedrock / Gemini / Statistical)", status: "Active" },
  { name: "CLI Approval Gate", endpoint: "remediation/runbook.py (.approval SHA-256 tokens)", status: "Active" },
  { name: "Git Diff Correlation", endpoint: "git log/diff correlation inside agent/diagnose.py", status: "Active" },
  { name: "Ablation Benchmark API", endpoint: "GET /api/ablation & python -m evaluation.ablation", status: "Active" },
];

export function SettingsPage({ backendOnline, prometheusOnline, environment }: SettingsPageProps) {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">Platform Connections ({environment})</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
            <span className="font-medium text-slate-700">FastAPI Backend</span>
            <StatusBadge tone={backendOnline ? "healthy" : "critical"}>{backendOnline ? "Online" : "Offline"}</StatusBadge>
          </div>
          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
            <span className="font-medium text-slate-700">Prometheus Proxy</span>
            <StatusBadge tone={prometheusOnline ? "healthy" : "warning"}>{prometheusOnline ? "Connected" : "Unavailable"}</StatusBadge>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <h3 className="mb-3 text-sm font-semibold text-slate-900">Integration Matrix</h3>
        <div className="space-y-2">
          {INTEGRATIONS.map((item) => (
            <div key={item.name} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs">
              <div>
                <div className="font-medium text-slate-900">{item.name}</div>
                <div className="font-mono text-[11px] text-slate-500">{item.endpoint}</div>
              </div>
              <StatusBadge tone={item.status === "Active" ? "healthy" : "neutral"}>{item.status}</StatusBadge>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
