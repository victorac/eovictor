import { useState } from "react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ResponsiveContainer,
} from "recharts";
import { brl, fmtDate, fmtBrlShort } from "../lib/i18n";
import {
  getCutoff,
  PERF_WINDOWS,
  CHART_TOOLTIP_STYLE,
  type PerfWindow,
} from "../lib/charts";

export interface PerformanceSnapshot {
  date: string;
  total_cost: number;
  market_value?: number;
  total_value?: number;
}

interface Props {
  snapshots: PerformanceSnapshot[];
  /** Dashed horizontal reference line (e.g. initial capital) */
  referenceValue?: number;
  /** Dashed vertical reference line (e.g. current date) */
  referenceDate?: string;
  height?: number;
}

export default function PerformanceChart({
  snapshots,
  referenceValue,
  referenceDate,
  height = 220,
}: Props) {
  const [window, setWindow] = useState<PerfWindow>("ALL");

  const cutoff = getCutoff(window);
  const filtered = snapshots.filter((s) => s.date >= cutoff);

  const chartData = filtered.map((s) => ({
    label: fmtDate(s.date),
    date: s.date,
    value: s.total_value ?? s.market_value ?? s.total_cost,
    cost: s.total_cost,
  }));

  const latest = chartData[chartData.length - 1];
  const isGain =
    referenceValue != null
      ? (latest?.value ?? 0) >= referenceValue
      : (latest?.value ?? 0) >= (latest?.cost ?? 0);
  const color = isGain ? "#10b981" : "#f43f5e";

  // Snap to nearest snapshot — categorical XAxis needs an exact label match
  const refLabel = (() => {
    if (!referenceDate || chartData.length === 0) return null;
    const refMs = new Date(referenceDate + "T12:00:00").getTime();
    return chartData.reduce((best, cur) => {
      const bMs = new Date(best.date + "T12:00:00").getTime();
      const cMs = new Date(cur.date + "T12:00:00").getTime();
      return Math.abs(cMs - refMs) < Math.abs(bMs - refMs) ? cur : best;
    }).label;
  })();

  if (chartData.length < 2) return null;

  return (
    <div className="bg-slate-800/50 border border-slate-700 rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-slate-400 uppercase tracking-wide">
          Evolução do patrimônio
        </p>
        <div className="flex gap-1">
          {PERF_WINDOWS.map((w) => (
            <button
              key={w.key}
              onClick={() => setWindow(w.key)}
              className={`px-2.5 py-1 text-xs rounded transition-colors ${
                window === w.key
                  ? "bg-sky-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {w.label}
            </button>
          ))}
        </div>
      </div>

      <ResponsiveContainer width="100%" height={height}>
        <AreaChart
          data={chartData}
          margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
        >
          <defs>
            <linearGradient id="perfGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={color} stopOpacity={0.25} />
              <stop offset="95%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
          <XAxis
            dataKey="label"
            tick={{ fill: "#94a3b8", fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            interval="preserveStartEnd"
          />
          <YAxis
            tickFormatter={fmtBrlShort}
            tick={{ fill: "#94a3b8", fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            width={72}
          />
          <Tooltip
            contentStyle={CHART_TOOLTIP_STYLE}
            labelStyle={{ color: "#94a3b8", fontSize: 11 }}
            formatter={(value) => brl(Number(value))}
          />
          {referenceValue != null && (
            <Area
              type="monotone"
              dataKey={() => referenceValue}
              stroke="#69778a"
              strokeDasharray="4 3"
              strokeWidth={1.5}
              fill="transparent"
              dot={false}
              legendType="none"
              name="Capital inicial"
            />
          )}
          {refLabel && (
            <ReferenceLine
              x={refLabel}
              stroke="#38bdf8"
              strokeDasharray="4 2"
              strokeWidth={1.5}
            />
          )}
          <Area
            type="monotone"
            dataKey="value"
            stroke={color}
            strokeWidth={2}
            fill="url(#perfGrad)"
            dot={false}
            name="Patrimônio"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
