import { Treemap, ResponsiveContainer, Tooltip } from "recharts";
import { brl } from "../lib/i18n";
import { CHART_TOOLTIP_STYLE } from "../lib/charts";

interface DataItem {
  ticker: string;
  return_pct: number;
  market_value: number;
}

interface CellProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  name?: string;
  return_pct?: number;
  depth?: number;
}

function TreemapCell({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  name = "",
  return_pct = 0,
  depth = 0,
}: CellProps) {
  if (depth !== 1 || width < 4 || height < 4) return null;
  const isGain = return_pct >= 0;
  const stroke = isGain ? "#10b981" : "#f43f5e";
  const fill = isGain ? "#10b981" : "#f43f5e";
  const showText = width > 44 && height > 26;
  const showPct = height > 42;

  return (
    <g>
      <rect
        x={x + 1}
        y={y + 1}
        width={Math.max(0, width - 2)}
        height={Math.max(0, height - 2)}
        rx={3}
        style={{
          fill,
          fillOpacity: 0.18,
          stroke,
          strokeOpacity: 0.55,
          strokeWidth: 1,
        }}
      />
      {showText && (
        <text
          x={x + width / 2}
          y={y + height / 2 + (showPct ? -7 : 0)}
          textAnchor="middle"
          dominantBaseline="central"
          style={{ fill: "#f1f5f9", fontSize: 12, fontWeight: 600 }}
        >
          {name}
        </text>
      )}
      {showText && showPct && (
        <text
          x={x + width / 2}
          y={y + height / 2 + 9}
          textAnchor="middle"
          dominantBaseline="central"
          style={{ fill: stroke, fontSize: 11 }}
        >
          {return_pct > 0 ? "+" : ""}
          {return_pct.toFixed(1)}%
        </text>
      )}
    </g>
  );
}

export default function ReturnTreemap({ data }: { data: DataItem[] }) {
  if (!data.length) return null;

  const treeData = data.map((d) => ({
    name: d.ticker,
    size: d.market_value,
    return_pct: d.return_pct,
  }));

  return (
    <div className="bg-slate-800/50 border border-slate-700 rounded-xl p-4">
      <p className="text-xs font-medium text-slate-400 uppercase tracking-wide mb-3">
        Retorno por ativo (tamanho = peso na carteira)
      </p>
      <ResponsiveContainer width="100%" height={180}>
        <Treemap
          data={treeData}
          dataKey="size"
          aspectRatio={4 / 3}
          isAnimationActive={false}
          content={<TreemapCell />}
        >
          <Tooltip
            contentStyle={CHART_TOOLTIP_STYLE}
            content={({ payload }) => {
              if (!payload?.length) return null;
              const d = payload[0].payload as (typeof treeData)[number];
              const isGain = d.return_pct >= 0;
              return (
                <div className="px-3 py-2 text-sm" style={CHART_TOOLTIP_STYLE}>
                  <p className="font-semibold text-slate-200 mb-1">{d.name}</p>
                  <p className={isGain ? "text-emerald-400" : "text-red-400"}>
                    {d.return_pct > 0 ? "+" : ""}
                    {d.return_pct.toFixed(2)}%
                  </p>
                  <p className="text-slate-400">{brl(d.size)}</p>
                </div>
              );
            }}
          />
        </Treemap>
      </ResponsiveContainer>
    </div>
  );
}
