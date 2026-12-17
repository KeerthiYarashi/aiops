import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  GitBranch,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import type { PageId } from "../../types/verifyOps";

interface SidebarProps {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  backendOnline: boolean;
  prometheusOnline: boolean;
  environment: "Local" | "AWS";
}

const NAV_ITEMS: { id: PageId; label: string; icon: typeof LayoutDashboard }[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "topology", label: "Service Topology", icon: GitBranch },
  { id: "monitoring", label: "Monitoring", icon: Activity },
  { id: "incidents", label: "Incidents", icon: AlertTriangle },
  { id: "diagnosis", label: "AI Diagnosis", icon: Bot },
  { id: "remediation", label: "Remediation", icon: Wrench },
  { id: "recovery", label: "Recovery & Evaluation", icon: CheckCircle2 },
  { id: "settings", label: "Settings", icon: Settings },
];

export function Sidebar({
  activePage,
  onNavigate,
  collapsed,
  onToggleCollapse,
  backendOnline,
  prometheusOnline,
  environment,
}: SidebarProps) {
  return (
    <aside
      className={`flex h-screen flex-col border-r border-slate-200 bg-white transition-all duration-200 ${
        collapsed ? "w-16" : "w-60"
      }`}
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-3.5">
        {!collapsed && (
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700">
              <ShieldAlert className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-bold tracking-widest text-slate-900">VERIFY OPS</div>
              <div className="text-[10px] text-slate-500">Incident Command Centre</div>
            </div>
          </div>
        )}
        <button
          onClick={onToggleCollapse}
          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-2 py-3">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors ${
                active
                  ? "border border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
              title={collapsed ? item.label : undefined}
            >
              <Icon className={`h-4 w-4 shrink-0 ${active ? "text-emerald-700" : "text-slate-500"}`} />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-slate-200 p-2.5 text-[11px]">
        {!collapsed ? (
          <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Backend API</span>
              <span className={backendOnline ? "font-medium text-emerald-700" : "font-medium text-rose-600"}>
                {backendOnline ? "Online" : "Offline"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Prometheus</span>
              <span className={prometheusOnline ? "font-medium text-emerald-700" : "font-medium text-amber-600"}>
                {prometheusOnline ? "Scraping" : "Unavailable"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Environment</span>
              <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                {environment}
              </span>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2">
            <span className={`h-2 w-2 rounded-full ${backendOnline ? "bg-emerald-600" : "bg-rose-600"}`} />
            <span className={`h-2 w-2 rounded-full ${prometheusOnline ? "bg-emerald-600" : "bg-amber-500"}`} />
          </div>
        )}
      </div>
    </aside>
  );
}
