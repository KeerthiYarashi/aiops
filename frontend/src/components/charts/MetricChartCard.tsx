import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { MetricPoint } from "../../hooks/useVerifyOpsData";

interface MetricChartCardProps {
  title: string;
  subtitle: string;
  data: MetricPoint[];
  dataKey: keyof MetricPoint;
  unit: string;
  color?: string;
  prometheusOnline: boolean;
}

export function MetricChartCard({
  title,
  subtitle,
  data,
  dataKey,
  unit,
  color = "#16A34A",
  prometheusOnline,
}: MetricChartCardProps) {
  const hasValues = data.some((d) => d[dataKey] !== null && d[dataKey] !== undefined);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          <p className="text-xs text-slate-500">{subtitle}</p>
        </div>
        <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-mono text-emerald-700">
          {unit}
        </span>
      </div>

      {!prometheusOnline ? (
        <div className="flex h-44 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 text-center text-xs text-slate-500">
          Prometheus is unreachable. Start Docker Compose (`api` + `prometheus`) to stream live telemetry.
        </div>
      ) : !hasValues ? (
        <div className="flex h-44 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 text-center text-xs text-slate-500">
          Waiting for metric samples in the selected window...
        </div>
      ) : (
        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
              <defs>
                <linearGradient id={`grad-${String(dataKey)}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={color} stopOpacity={0.25} />
                  <stop offset="95%" stopColor={color} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="time" stroke="#64748B" fontSize={10} tickLine={false} minTickGap={24} />
              <YAxis stroke="#64748B" fontSize={10} tickLine={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#FFFFFF",
                  border: "1px solid #CBD5E1",
                  borderRadius: "8px",
                  fontSize: "12px",
                  color: "#0F172A",
                }}
                formatter={(value: number | string) => [`${value} ${unit}`, title]}
              />
              <Area
                type="monotone"
                dataKey={dataKey}
                stroke={color}
                strokeWidth={2}
                fillOpacity={1}
                fill={`url(#grad-${String(dataKey)})`}
                connectNulls
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
