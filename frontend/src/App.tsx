import { useState } from "react";
import { Sidebar } from "./components/layout/Sidebar";
import { TopHeader } from "./components/layout/TopHeader";
import { useVerifyOpsData } from "./hooks/useVerifyOpsData";
import { DiagnosisPage } from "./pages/DiagnosisPage";
import { IncidentsPage } from "./pages/IncidentsPage";
import { MonitoringPage } from "./pages/MonitoringPage";
import { OverviewPage } from "./pages/OverviewPage";
import { RecoveryPage } from "./pages/RecoveryPage";
import { RemediationPage } from "./pages/RemediationPage";
import { ServiceTopologyPage } from "./pages/ServiceTopologyPage";
import { SettingsPage } from "./pages/SettingsPage";
import type { PageId, TimeRangeKey } from "./types/verifyOps";

export function App() {
  const [activePage, setActivePage] = useState<PageId>("overview");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [environment, setEnvironment] = useState<"Local" | "AWS">("Local");
  const [timeRange, setTimeRange] = useState<TimeRangeKey>("15m");

  const data = useVerifyOpsData(timeRange);

  const LIFECYCLE_STEPS: { num: number; label: string; page: PageId }[] = [
    { num: 1, label: "Overview", page: "overview" },
    { num: 2, label: "Detection", page: "monitoring" },
    { num: 3, label: "Diagnosis", page: "diagnosis" },
    { num: 4, label: "Evidence Graph", page: "diagnosis" },
    { num: 5, label: "Active Investigation", page: "diagnosis" },
    { num: 6, label: "LLM Reasoning", page: "diagnosis" },
    { num: 7, label: "Remediation", page: "remediation" },
    { num: 8, label: "Recovery", page: "recovery" },
    { num: 9, label: "Benchmarks", page: "recovery" },
  ];

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 text-slate-900">
      <Sidebar
        activePage={activePage}
        onNavigate={setActivePage}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        backendOnline={data.backendOnline}
        prometheusOnline={data.prometheusOnline}
        environment={environment}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopHeader
          activePage={activePage}
          availability={data.overview?.summary.availability ?? 0}
          activeIncidents={data.overview?.active_incidents ?? 0}
          environment={environment}
          onEnvironmentChange={setEnvironment}
          timeRange={timeRange}
          onTimeRangeChange={setTimeRange}
          lastUpdated={data.lastUpdated}
          onRefresh={data.refreshAll}
          onOpenIncidents={() => setActivePage("incidents")}
        />

        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-200 bg-white px-5 py-2 text-[11px]">
          <span className="mr-1 shrink-0 font-semibold uppercase tracking-wider text-slate-400">
            Incident Lifecycle:
          </span>
          {LIFECYCLE_STEPS.map((step, idx) => {
            const isCurrent = activePage === step.page;
            return (
              <div key={step.num} className="flex shrink-0 items-center gap-1.5">
                <button
                  onClick={() => setActivePage(step.page)}
                  className={`rounded-md border px-2 py-0.5 font-medium transition-colors ${
                    isCurrent
                      ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                      : "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:text-slate-900"
                  }`}
                >
                  {step.num}. {step.label}
                </button>
                {idx < LIFECYCLE_STEPS.length - 1 && <span className="text-slate-300">→</span>}
              </div>
            );
          })}
        </div>

        <main className="flex-1 overflow-y-auto p-6">
          {!data.backendOnline && (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
              Cannot reach the Verify Ops FastAPI backend. Start the stack (`docker compose --profile traffic up -d`) or run `uvicorn main:app --port 8002`.
            </div>
          )}

          {activePage === "overview" && (
            <OverviewPage
              overview={data.overview}
              incidents={data.incidents}
              evaluations={data.evaluations}
              deployments={data.deployments}
              metrics={data.metrics}
              logs={data.logs}
              topology={data.topology}
              traces={data.traces}
              prometheusOnline={data.prometheusOnline}
              onSelectReport={data.setSelectedReport}
              onNavigate={setActivePage}
            />
          )}

          {activePage === "topology" && (
            <ServiceTopologyPage
              overview={data.overview}
              incidents={data.incidents}
              metrics={data.metrics}
              logs={data.logs}
              topology={data.topology}
              traces={data.traces}
              prometheusOnline={data.prometheusOnline}
            />
          )}

          {activePage === "monitoring" && (
            <MonitoringPage
              metrics={data.metrics}
              alerts={data.alerts}
              targets={data.targets}
              prometheusOnline={data.prometheusOnline}
            />
          )}

          {activePage === "incidents" && (
            <IncidentsPage
              incidents={data.incidents}
              evaluations={data.evaluations}
              logs={data.logs}
              onSelectReport={data.setSelectedReport}
              onNavigate={setActivePage}
            />
          )}

          {activePage === "diagnosis" && (
            <DiagnosisPage
              evaluations={data.evaluations}
              selectedReport={data.selectedReport}
              onSelectReport={data.setSelectedReport}
              detail={data.evaluationDetail}
              logs={data.logs}
              traces={data.traces}
              onNavigate={setActivePage}
            />
          )}

          {activePage === "remediation" && (
            <RemediationPage
              evaluations={data.evaluations}
              selectedReport={data.selectedReport}
              onSelectReport={data.setSelectedReport}
              detail={data.evaluationDetail}
            />
          )}

          {activePage === "recovery" && (
            <RecoveryPage
              evaluations={data.evaluations}
              selectedReport={data.selectedReport}
              onSelectReport={data.setSelectedReport}
              detail={data.evaluationDetail}
              replay={data.replay}
              ablation={data.ablation}
            />
          )}

          {activePage === "settings" && (
            <SettingsPage
              backendOnline={data.backendOnline}
              prometheusOnline={data.prometheusOnline}
              environment={environment}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
