import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
  ResponsiveContainer,
  Rectangle,
  type BarShapeProps,
} from "recharts";
import { CHART_TOOLTIP_STYLE } from "../lib/charts";

interface Props {
  data: { ticker: string; return_pct: number }[];
}

const CustomRectangle = (props: BarShapeProps) => {
  const fill = props.payload.return_pct >= 0 ? "#10b981" : "#f43f5e";
  return <Rectangle {...props} fill={fill} fillOpacity={0.85} />;
};

export default function ReturnBarChart({ data }: Props) {
  const sorted = [...data].sort((a, b) => b.return_pct - a.return_pct);
  if (!sorted.length) return null;

  return (
    <div className="bg-slate-800/50 border border-slate-700 rounded-xl p-4">
      <p className="text-xs font-medium text-slate-400 uppercase tracking-wide mb-3">
        Retorno por ativo (preço atual vs. custo médio)
      </p>
      <ResponsiveContainer
        width="100%"
        height={Math.max(100, sorted.length * 36)}
      >
        <BarChart
          data={sorted}
          layout="vertical"
          margin={{ top: 0, right: 48, bottom: 0, left: 8 }}
        >
          <XAxis
            type="number"
            tickFormatter={(v) =>
              `${v > 0 ? "+" : ""}${(v as number).toFixed(1)}%`
            }
            tick={{ fill: "#94a3b8", fontSize: 11 }}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            type="category"
            dataKey="ticker"
            tick={{ fill: "#cbd5e1", fontSize: 12, fontWeight: 500 }}
            tickLine={false}
            axisLine={false}
            width={52}
          />
          <ReferenceLine x={0} stroke="#475569" strokeWidth={1} />
          <Tooltip
            contentStyle={CHART_TOOLTIP_STYLE}
            itemStyle={{ color: "#94a3b8" }}
            formatter={(value) => [
              `${Number(value) > 0 ? "+" : ""}${Number(value).toFixed(2)}%`,
              "Retorno",
            ]}
            cursor={{ fill: "rgba(255,255,255,0.04)" }}
          />
          <Bar
            dataKey="return_pct"
            radius={[0, 3, 3, 0]}
            barSize={18}
            shape={CustomRectangle}
          ></Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
