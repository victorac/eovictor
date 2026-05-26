import { useState } from "react";
import { useAuth } from "../hooks/useAuth";
import {
  useQuery,
  useQueries,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import {
  LineChart,
  Line,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Rectangle,
  type BarShapeProps,
} from "recharts";
import api from "../api/client";
import { brl, fmtDate } from "../lib/i18n";
import {
  getCutoff,
  PERF_WINDOWS,
  CHART_TOOLTIP_STYLE,
  SERIES_COLORS,
  normalize,
  mergeSnapshots,
  type PerfWindow,
} from "../lib/charts";
import type { Agent } from "../types/agent";
import type {
  PerformanceData,
  PerformanceSnapshot,
} from "../types/performance";
import type { Position } from "../types/portfolio";

// ── helpers ──────────────────────────────────────────────────────────────────

type ChartMode = "return" | "value";

function mergeAbsoluteSnapshots(
  agentSeries: {
    id: number;
    snapshots: PerformanceSnapshot[];
    cutoff: string;
  }[],
): Record<string, number | string>[] {
  const allDates = new Set<string>();
  for (const { snapshots, cutoff } of agentSeries) {
    snapshots
      .filter((s) => s.date >= cutoff)
      .forEach((s) => allDates.add(s.date));
  }
  const sorted = [...allDates].sort();
  return sorted.map((date) => {
    const row: Record<string, number | string> = { date };
    for (const { id, snapshots, cutoff } of agentSeries) {
      const snap = snapshots.find((s) => s.date === date && s.date >= cutoff);
      if (snap) row[`agent_${id}`] = snap.total_value ?? snap.market_value ?? 0;
    }
    return row;
  });
}

function fmtPct(v: number) {
  return `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;
}

// ── agent summary cards ───────────────────────────────────────────────────────

function AgentCard({
  agent,
  color,
  perfData,
}: {
  agent: Agent;
  color: string;
  perfData: PerformanceData | undefined;
}) {
  const snapshots = perfData?.snapshots ?? [];
  const latest = snapshots[snapshots.length - 1];
  const currentValue =
    latest?.total_value ?? latest?.market_value ?? agent.cash_balance;
  const returnPct =
    agent.initial_capital > 0
      ? (currentValue / agent.initial_capital - 1) * 100
      : null;
  const isGain = returnPct !== null && returnPct >= 0;
  const isInitializing = agent.status === "INITIALIZING";

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: color }}
          />
          <span className="font-semibold text-sm text-slate-200 truncate">
            {agent.name}
          </span>
        </div>
        <span
          className={`text-xs px-1.5 py-0.5 rounded shrink-0 ${
            isInitializing
              ? "bg-amber-500/20 text-amber-400"
              : agent.status === "ACTIVE"
                ? "bg-emerald-500/20 text-emerald-400"
                : "bg-slate-700 text-slate-400"
          }`}
        >
          {isInitializing
            ? "Inicializando…"
            : agent.status === "ACTIVE"
              ? "Ativo"
              : "Pausado"}
        </span>
      </div>

      {agent.description && (
        <p className="text-xs text-slate-500 leading-relaxed">
          {agent.description}
        </p>
      )}

      <div className="grid grid-cols-2 gap-2">
        <div>
          <p className="text-xs text-slate-500">Capital inicial</p>
          <p className="text-sm font-medium text-slate-300">
            {brl(agent.initial_capital)}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Valor atual</p>
          <p className="text-sm font-medium text-slate-300">
            {brl(currentValue)}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Retorno</p>
          <p
            className={`text-sm font-semibold ${returnPct === null ? "text-slate-400" : isGain ? "text-emerald-400" : "text-red-400"}`}
          >
            {returnPct !== null ? fmtPct(returnPct) : "—"}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Caixa</p>
          <p className="text-sm font-medium text-yellow-400">
            {brl(agent.cash_balance)}
          </p>
        </div>
      </div>

      {agent.last_run_at && (
        <p className="text-xs text-slate-600 mt-auto">
          Última análise: {fmtDate(agent.last_run_at.slice(0, 10))}
        </p>
      )}
    </div>
  );
}

// ── return comparison bar chart ───────────────────────────────────────────────

const CustomRectangle = (props: BarShapeProps) => {
  const fill = props.payload.returnPct >= 0 ? props.payload.color : "#f43f5e";
  return <Rectangle {...props} fill={fill} fillOpacity={0.85} />;
};

function ReturnComparisonChart({
  agents,
  perfResults,
}: {
  agents: Array<Agent & { color: string }>;
  perfResults: Array<PerformanceData | undefined>;
}) {
  const data = agents.map((agent, idx) => {
    const snapshots = perfResults[idx]?.snapshots ?? [];
    const latest = snapshots[snapshots.length - 1];
    const currentValue =
      latest?.total_value ?? latest?.market_value ?? agent.cash_balance;
    const returnPct =
      agent.initial_capital > 0
        ? (currentValue / agent.initial_capital - 1) * 100
        : 0;
    return { name: agent.name, returnPct, color: agent.color };
  });

  return (
    <div className="bg-slate-800/50 border border-slate-700 rounded-xl p-4">
      <p className="text-xs font-medium text-slate-400 mb-3">
        Retorno total por agente (%)
      </p>
      <ResponsiveContainer width="100%" height={Math.max(80, data.length * 44)}>
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 0, right: 48, left: 0, bottom: 0 }}
        >
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="#1e293b"
            horizontal={false}
          />
          <XAxis
            type="number"
            tick={{ fontSize: 10, fill: "#64748b" }}
            tickFormatter={(v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}%`}
          />
          <YAxis
            type="category"
            dataKey="name"
            tick={{ fontSize: 11, fill: "#94a3b8" }}
            width={120}
          />
          <Tooltip
            contentStyle={{
              ...CHART_TOOLTIP_STYLE,
              fontSize: 12,
            }}
            itemStyle={{
              color: "#94a3b8",
            }}
            formatter={(v: unknown) => [fmtPct(v as number), "Retorno"]}
          />
          <ReferenceLine x={0} stroke="#334155" />
          <Bar
            dataKey="returnPct"
            radius={[0, 4, 4, 0]}
            shape={CustomRectangle}
          ></Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// ── holdings comparison table ─────────────────────────────────────────────────

function HoldingsTable({
  agents,
  positionResults,
}: {
  agents: Array<Agent & { color: string }>;
  positionResults: Array<Position[] | undefined>;
}) {
  const allTickers = new Set<string>();
  positionResults.forEach((positions) =>
    positions?.forEach((p) => allTickers.add(p.ticker)),
  );

  if (allTickers.size === 0) {
    return (
      <p className="text-slate-500 text-sm py-4 text-center">
        Nenhum agente tem posições ainda
      </p>
    );
  }

  const agentTotals = positionResults.map(
    (positions) =>
      positions?.reduce(
        (sum, p) => sum + (p.market_value ?? p.total_cost),
        0,
      ) ?? 0,
  );

  const tickerRows = [...allTickers].sort();

  return (
    <div className="overflow-x-auto -mx-5 px-5">
      <table className="w-full text-sm min-w-120">
        <thead>
          <tr className="text-left border-b border-slate-800">
            <th className="pb-3 font-medium text-slate-400 pr-4">Ticker</th>
            {agents.map((a) => (
              <th
                key={a.id}
                className="pb-3 font-medium text-right"
                style={{ color: a.color }}
              >
                {a.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {tickerRows.map((ticker) => {
            const cells = positionResults.map((positions) =>
              positions?.find((p) => p.ticker === ticker),
            );
            const anyHolds = cells.some(Boolean);
            if (!anyHolds) return null;
            return (
              <tr
                key={ticker}
                className="border-b border-slate-800/40 hover:bg-slate-800/20"
              >
                <td className="py-2.5 font-medium text-slate-300 pr-4">
                  {ticker}
                </td>
                {cells.map((pos, idx) => (
                  <td key={idx} className="py-2.5 text-right">
                    {pos ? (
                      <div>
                        <div className="text-slate-200">
                          {brl(pos.market_value ?? pos.total_cost)}
                        </div>
                        {agentTotals[idx] > 0 && (
                          <div className="text-xs text-slate-500">
                            {(
                              ((pos.market_value ?? pos.total_cost) /
                                agentTotals[idx]) *
                              100
                            ).toFixed(1)}
                            %
                          </div>
                        )}
                        {pos.return_pct != null && (
                          <div
                            className={`text-xs ${pos.return_pct >= 0 ? "text-emerald-400" : "text-red-400"}`}
                          >
                            {fmtPct(pos.return_pct)}
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="text-slate-700">—</span>
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
        <tfoot className="border-t border-slate-700">
          <tr>
            <td className="pt-3 text-xs text-slate-500 font-medium pr-4">
              Total em ativos
            </td>
            {agentTotals.map((total, idx) => (
              <td
                key={idx}
                className="pt-3 text-right text-xs font-medium text-slate-300"
              >
                {brl(total)}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

// ── main component ────────────────────────────────────────────────────────────

export default function CompareTab() {
  const { isAuthenticated } = useAuth();
  const qc = useQueryClient();

  const [chartMode, setChartMode] = useState<ChartMode>("return");
  const [window, setWindow] = useState<PerfWindow>("ALL");
  // null = "all agents" (default); explicit array = user has made a selection
  const [selectedIds, setSelectedIds] = useState<number[] | null>(null);

  const refreshPrices = useMutation({
    mutationFn: () => api.post("/prices/refresh"),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["performance"] });
      agents.forEach((a) =>
        qc.invalidateQueries({ queryKey: ["agent-performance", a.id] }),
      );
    },
  });

  const { data: agents = [] } = useQuery<Agent[]>({
    queryKey: ["agents"],
    queryFn: () => api.get("/agents/").then((r) => r.data),
    refetchInterval: (query) =>
      query.state.data?.some((a: Agent) => a.status === "INITIALIZING")
        ? 5000
        : false,
  });

  const agentsWithColor = agents.map((agent, idx) => ({
    ...agent,
    color: SERIES_COLORS[idx % SERIES_COLORS.length],
  }));

  const agentIds = new Set(agents.map((a) => a.id));
  // null means "all agents"; explicit array means user has toggled manually
  const effectiveSelectedIds = (
    selectedIds === null ? agents.map((a) => a.id) : selectedIds
  ).filter((id) => agentIds.has(id));

  // Fetch performance for all agents
  const allPerfResults = useQueries({
    queries: agents.map((agent) => ({
      queryKey: ["agent-performance", agent.id],
      queryFn: (): Promise<PerformanceData> =>
        api
          .get(`/agents/${agent.id}/portfolio/performance?interval=weekly`)
          .then((r) => r.data),
      enabled: agent.status !== "INITIALIZING",
    })),
  });

  // Fetch positions for all agents (for holdings table)
  const allPositionResults = useQueries({
    queries: agents.map((agent) => ({
      queryKey: ["agent-positions-current", agent.id],
      queryFn: (): Promise<Position[]> =>
        api.get(`/agents/${agent.id}/portfolio/positions`).then((r) => r.data),
      enabled: agent.status !== "INITIALIZING",
    })),
  });

  // User performance (for logged-in users)
  const { data: userPerformance } = useQuery<PerformanceData>({
    queryKey: ["performance"],
    queryFn: () =>
      api.get("/portfolio/performance?interval=weekly").then((r) => r.data),
    enabled: isAuthenticated,
  });

  function toggleAgent(id: number) {
    setSelectedIds((prev) => {
      const current = prev ?? agents.map((a) => a.id);
      return current.includes(id)
        ? current.filter((x) => x !== id)
        : [...current, id];
    });
  }

  const cutoff = getCutoff(window);

  // Normalized return chart data
  const userNorm = normalize(userPerformance?.snapshots ?? [], cutoff);
  const agentNormSeries = effectiveSelectedIds.map((id) => {
    const idx = agents.findIndex((a) => a.id === id);
    const hist = allPerfResults[idx]?.data;
    return {
      id,
      name: agents[idx]?.name ?? `Agente ${id}`,
      data: normalize(hist?.snapshots ?? [], cutoff),
      color:
        agentsWithColor.find((a) => a.id === id)?.color ??
        SERIES_COLORS[idx % SERIES_COLORS.length],
    };
  });
  const returnChartData = mergeSnapshots(userNorm, agentNormSeries);

  // Absolute value chart data
  const absoluteSeries = effectiveSelectedIds.map((id) => {
    const idx = agents.findIndex((a) => a.id === id);
    const hist = allPerfResults[idx]?.data;
    return { id, snapshots: hist?.snapshots ?? [], cutoff };
  });
  const absoluteChartData = mergeAbsoluteSnapshots(absoluteSeries);

  const hasData =
    chartMode === "return"
      ? userNorm.size > 0 || agentNormSeries.some((s) => s.data.size > 0)
      : absoluteChartData.length > 0;

  const perfDataList = allPerfResults.map((r) => r.data);
  const positionDataList = allPositionResults.map((r) => r.data);

  return (
    <div className="space-y-6">
      {/* Agent summary cards */}
      <div
        className={`grid gap-4 grid-cols-1 ${agents.length === 2 ? "min-[950px]:grid-cols-2" : agents.length >= 3 ? "min-[950px]:grid-cols-3" : ""}`}
      >
        {agentsWithColor.map((agent, idx) => (
          <AgentCard
            key={agent.id}
            agent={agent}
            color={agent.color}
            perfData={perfDataList[idx]}
          />
        ))}
      </div>

      {/* Return comparison bar */}
      {agentsWithColor.length > 0 && (
        <ReturnComparisonChart
          agents={agentsWithColor}
          perfResults={perfDataList}
        />
      )}

      {/* Performance chart */}
      <div className="bg-slate-800/50 border border-slate-700 rounded-xl p-4">
        {/* Toolbar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-1">
            <button
              onClick={() => setChartMode("return")}
              className={`px-3 py-1 text-xs rounded-lg transition-colors ${chartMode === "return" ? "bg-sky-600 text-white" : "text-slate-400 hover:text-slate-200 hover:bg-slate-700"}`}
            >
              Retorno (%)
            </button>
            <button
              onClick={() => setChartMode("value")}
              className={`px-3 py-1 text-xs rounded-lg transition-colors ${chartMode === "value" ? "bg-sky-600 text-white" : "text-slate-400 hover:text-slate-200 hover:bg-slate-700"}`}
            >
              Valor (R$)
            </button>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex gap-1">
              {PERF_WINDOWS.map((w) => (
                <button
                  key={w.key}
                  onClick={() => setWindow(w.key)}
                  className={`px-2 py-0.5 text-xs rounded transition-colors ${window === w.key ? "bg-slate-600 text-white" : "text-slate-400 hover:text-slate-200"}`}
                >
                  {w.label}
                </button>
              ))}
            </div>
            <button
              onClick={() => refreshPrices.mutate()}
              disabled={refreshPrices.isPending}
              className="text-slate-500 hover:text-slate-300 disabled:opacity-40 transition-colors text-xs"
            >
              {refreshPrices.isPending ? "↻…" : "↻"}
            </button>
          </div>
        </div>

        {/* Agent toggles */}
        <div className="flex flex-wrap gap-2 mb-4">
          {agentsWithColor.map((agent) => {
            const isSelected = effectiveSelectedIds.includes(agent.id);
            const isInitializing = agent.status === "INITIALIZING";
            return (
              <button
                key={agent.id}
                onClick={() => !isInitializing && toggleAgent(agent.id)}
                disabled={isInitializing}
                className={`flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border transition-colors ${
                  isInitializing
                    ? "border-slate-700 text-slate-600 cursor-default"
                    : isSelected
                      ? "border-current text-slate-200"
                      : "border-slate-700 text-slate-500 hover:border-slate-500"
                }`}
                style={
                  isSelected && !isInitializing
                    ? { borderColor: agent.color, color: agent.color }
                    : {}
                }
              >
                <div
                  className="w-2 h-2 rounded-full"
                  style={{
                    backgroundColor: isInitializing
                      ? "#475569"
                      : isSelected
                        ? agent.color
                        : "#475569",
                  }}
                />
                {agent.name}
              </button>
            );
          })}
          {isAuthenticated && (
            <span className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border border-sky-500/50 text-sky-400">
              <div className="w-2 h-2 rounded-full bg-sky-400" />
              Minha carteira
            </span>
          )}
        </div>

        {/* Chart */}
        {!hasData ? (
          <div className="h-52 flex items-center justify-center text-xs text-slate-500">
            {effectiveSelectedIds.length === 0
              ? "Selecione agentes para comparar"
              : "Sem dados suficientes"}
          </div>
        ) : chartMode === "return" ? (
          <ResponsiveContainer width="100%" height={260}>
            <LineChart
              data={returnChartData}
              margin={{ top: 4, right: 8, left: 0, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis
                dataKey="date"
                tick={{ fontSize: 10, fill: "#64748b" }}
                tickFormatter={(d: string) => {
                  const [y, m] = d.split("-");
                  return `${m}/${y.slice(2)}`;
                }}
                interval="preserveStartEnd"
              />
              <YAxis
                tick={{ fontSize: 10, fill: "#64748b" }}
                tickFormatter={(v: number) =>
                  `${v > 0 ? "+" : ""}${v.toFixed(1)}%`
                }
                width={60}
              />
              <Tooltip
                contentStyle={{ ...CHART_TOOLTIP_STYLE, fontSize: 12 }}
                formatter={(value: unknown, name: unknown) => {
                  const v = value as number;
                  const n = name as string;
                  return [
                    fmtPct(v),
                    n === "user"
                      ? "Minha carteira"
                      : (agents.find((a) => `agent_${a.id}` === n)?.name ?? n),
                  ] as [string, string];
                }}
                labelFormatter={(label: unknown) => fmtDate(label as string)}
              />
              <Legend
                formatter={(value: string) =>
                  value === "user"
                    ? "Minha carteira"
                    : (agents.find((a) => `agent_${a.id}` === value)?.name ??
                      value)
                }
                wrapperStyle={{ fontSize: 11 }}
              />
              <ReferenceLine
                x={new Date().toISOString().split("T")[0]}
                stroke="#38bdf8"
                strokeDasharray="4 2"
                strokeWidth={1.5}
              />
              {isAuthenticated && userNorm.size > 0 && (
                <Line
                  dataKey="user"
                  stroke="#0ea5e9"
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                />
              )}
              {agentNormSeries.map((series) => (
                <Line
                  key={series.id}
                  dataKey={`agent_${series.id}`}
                  stroke={series.color}
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <ResponsiveContainer width="100%" height={260}>
            <AreaChart
              data={absoluteChartData}
              margin={{ top: 4, right: 8, left: 0, bottom: 0 }}
            >
              <defs>
                {agentsWithColor.map((a) => (
                  <linearGradient
                    key={a.id}
                    id={`grad_${a.id}`}
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="5%" stopColor={a.color} stopOpacity={0.2} />
                    <stop offset="95%" stopColor={a.color} stopOpacity={0} />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis
                dataKey="date"
                tick={{ fontSize: 10, fill: "#64748b" }}
                tickFormatter={(d: string) => {
                  const [y, m] = d.split("-");
                  return `${m}/${y.slice(2)}`;
                }}
                interval="preserveStartEnd"
              />
              <YAxis
                tick={{ fontSize: 10, fill: "#64748b" }}
                tickFormatter={(v: number) => {
                  if (v >= 1_000_000) return `R$${(v / 1_000_000).toFixed(1)}M`;
                  if (v >= 1_000) return `R$${(v / 1_000).toFixed(0)}k`;
                  return `R$${v}`;
                }}
                width={70}
              />
              <Tooltip
                contentStyle={{ ...CHART_TOOLTIP_STYLE, fontSize: 12 }}
                formatter={(value: unknown, name: unknown) => {
                  const n = name as string;
                  return [
                    brl(value as number),
                    agents.find((a) => `agent_${a.id}` === n)?.name ?? n,
                  ] as [string, string];
                }}
                labelFormatter={(label: unknown) => fmtDate(label as string)}
              />
              <Legend
                formatter={(value: string) =>
                  agents.find((a) => `agent_${a.id}` === value)?.name ?? value
                }
                wrapperStyle={{ fontSize: 11 }}
              />
              {agentNormSeries.map((series) => (
                <Area
                  key={series.id}
                  dataKey={`agent_${series.id}`}
                  stroke={series.color}
                  fill={`url(#grad_${series.id})`}
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Holdings comparison */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
        <h2 className="text-base font-semibold text-slate-200 mb-4">
          Posições em carteira
        </h2>
        <HoldingsTable
          agents={agentsWithColor}
          positionResults={positionDataList}
        />
      </div>
    </div>
  );
}
