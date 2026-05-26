import { useState, useRef, useEffect, useMemo } from "react";
import MarkdownBody from "../components/MarkdownBody";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import {
  ExternalLink,
  Settings,
  User,
  Bot,
  LogOut,
  LogIn,
  Download,
  Loader,
  Check,
} from "lucide-react";
import DatePicker from "../components/DatePicker";
import Logo from "../components/Logo";
import OperationsTimeline from "./OperationsTimeline";
import CompareTab from "./CompareTab";
import AgentsTab from "./AgentsTab";
import PerformanceChart from "../components/PerformanceChart";
import ReturnTreemap from "../components/ReturnTreemap";
import RunTimeline from "../components/RunTimeline";
import type { RunLog } from "../components/RunTimeline";
import api from "../api/client";
import { useAuth } from "../hooks/useAuth";
import { useView } from "../hooks/useView";
import { downloadExcel } from "../lib/downloadExcel";
import { brl, brlCompact, fmtDate, t } from "../lib/i18n";
import { getWebReferences } from "../lib/webRefs";
import { TYPE_BADGE, CATEGORY_BADGE } from "../lib/badges";
import { SERIES_COLORS } from "../lib/charts";
import type { Position, Summary, AnalysisRecord } from "../types/portfolio";
import type { PerformanceData } from "../types/performance";
import type { Agent, AgentOperation } from "../types/agent";

// ─── helpers ─────────────────────────────────────────────────────────────────

const STORAGE_KEY = "portfolio_current_date";

function isMarketOpen(): boolean {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    weekday: "short",
    hour: "numeric",
    minute: "numeric",
    hour12: false,
  }).formatToParts(now);
  const weekday = parts.find((p) => p.type === "weekday")?.value ?? "";
  const hour = parseInt(parts.find((p) => p.type === "hour")?.value ?? "0", 10);
  const minute = parseInt(
    parts.find((p) => p.type === "minute")?.value ?? "0",
    10,
  );
  const totalMin = hour * 60 + minute;
  const isWeekday = !["Sat", "Sun"].includes(weekday);
  return isWeekday && totalMin >= 600 && totalMin <= 1050; // 10:00–17:30
}

const MARKET_REFETCH_INTERVAL = isMarketOpen() ? 5 * 60 * 1000 : false;

function fmtRefreshTime(iso: string): string {
  const d = new Date(iso);
  const todayStr = new Date().toISOString().split("T")[0];
  const dateStr = d.toISOString().split("T")[0];
  // Format in São Paulo local time
  const timeStr = d.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  });
  if (dateStr === todayStr) return `hoje às ${timeStr}`;
  return `${fmtDate(dateStr)} às ${timeStr}`;
}
const today = new Date().toISOString().split("T")[0];

function getInitialDate(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && saved <= today) return saved;
  } catch (e) {
    void e;
  }
  return today;
}

function computePeriod(
  window: string,
  asOf: string,
): { from: string; to: string } {
  const d = new Date(asOf + "T12:00:00");
  if (window === "30d") {
    const from = new Date(d);
    from.setDate(from.getDate() - 30);
    return { from: from.toISOString().split("T")[0], to: asOf };
  }
  if (window === "last_month") {
    const y = d.getMonth() === 0 ? d.getFullYear() - 1 : d.getFullYear();
    const m = d.getMonth() === 0 ? 11 : d.getMonth() - 1;
    return {
      from: new Date(y, m, 1).toISOString().split("T")[0],
      to: new Date(y, m + 1, 0).toISOString().split("T")[0],
    };
  }
  return {
    from: new Date(d.getFullYear(), d.getMonth(), 1)
      .toISOString()
      .split("T")[0],
    to: asOf,
  };
}

// ─── user menu ────────────────────────────────────────────────────────────────

function UserMenu({ agents }: { agents: Agent[] }) {
  const { isAuthenticated, email, logout } = useAuth();
  const { activeAgent, setActiveAgent } = useView();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node))
        setOpen(false);
    }
    if (open) document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  const displayName = activeAgent
    ? activeAgent.name
    : (email.split("@")[0] ?? email);

  const ownLabel = email.split("@")[0] ?? email;

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className={`flex items-center gap-2 px-3 h-8 rounded-full transition-colors ${
          activeAgent
            ? "bg-sky-950 hover:bg-sky-900 text-sky-300 border border-sky-700/60 w-full"
            : "bg-slate-800 hover:bg-slate-700 text-slate-300 max-w-44"
        }`}
      >
        {activeAgent ? (
          <>
            <div
              className="w-2 h-2 rounded-full shrink-0"
              style={{
                backgroundColor:
                  SERIES_COLORS[
                    agents.findIndex((a) => a.id === activeAgent.id) %
                      SERIES_COLORS.length
                  ],
              }}
            />
            <Bot size={13} className="shrink-0" />
          </>
        ) : (
          <User size={14} className="shrink-0" />
        )}
        <span className="text-sm truncate">{displayName}</span>
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-64 bg-slate-900 border border-slate-800 rounded-xl shadow-xl overflow-hidden z-50">
          {/* Own account row (only for authenticated users) */}
          {isAuthenticated && (
            <button
              onClick={() => {
                setActiveAgent(null);
                setOpen(false);
              }}
              className="flex items-center gap-2.5 w-full px-4 py-2.5 text-sm text-slate-300 hover:bg-slate-800 transition-colors"
            >
              {!activeAgent ? (
                <Check size={12} className="text-sky-400 shrink-0" />
              ) : (
                <span className="w-3 shrink-0" />
              )}
              {ownLabel}
            </button>
          )}
          {/* Agents section */}
          {agents.length > 0 && (
            <>
              <div
                className={`px-4 py-1.5 text-xs text-slate-600 font-medium ${isAuthenticated ? "border-t border-slate-800/60" : ""}`}
              >
                Agentes
              </div>
              {agents.map((agent, idx) => (
                <button
                  key={agent.id}
                  onClick={() => {
                    setActiveAgent(agent);
                    setOpen(false);
                  }}
                  className="flex items-center gap-2.5 w-full px-4 py-2 text-sm text-slate-300 hover:bg-slate-800 transition-colors"
                >
                  {activeAgent?.id === agent.id ? (
                    <Check size={12} className="text-sky-400 shrink-0" />
                  ) : (
                    <div
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{
                        backgroundColor:
                          SERIES_COLORS[idx % SERIES_COLORS.length],
                      }}
                    />
                  )}
                  <span className="truncate flex-1 text-left">
                    {agent.name}
                  </span>
                </button>
              ))}
            </>
          )}
          {/* Account actions */}
          <div className="border-t border-slate-800">
            {isAuthenticated && (
              <Link
                to="/settings"
                onClick={() => setOpen(false)}
                className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-slate-300 hover:bg-slate-800 transition-colors"
              >
                <Settings size={14} /> Configurações
              </Link>
            )}
            {!isAuthenticated ? (
              <Link
                to="/login"
                onClick={() => setOpen(false)}
                className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-slate-300 hover:bg-slate-800 transition-colors"
              >
                <LogIn size={14} /> Entrar
              </Link>
            ) : (
              <button
                onClick={() => {
                  setOpen(false);
                  logout();
                }}
                className="flex items-center gap-2.5 w-full px-4 py-2.5 text-sm text-slate-400 hover:bg-slate-800 hover:text-red-400 transition-colors"
              >
                <LogOut size={14} /> Sair
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── shared ui ────────────────────────────────────────────────────────────────

function TickerLink({ ticker }: { ticker: string }) {
  return (
    <Link
      to={`/assets/${ticker}`}
      className="font-medium hover:text-sky-400 transition-colors"
    >
      {ticker}
    </Link>
  );
}

// ─── main tab ────────────────────────────────────────────────────────────────

const PERIOD_WINDOWS = [
  { key: "mtd", label: "Mês atual" },
  { key: "30d", label: "Últimos 30 dias" },
  { key: "last_month", label: "Mês anterior" },
];

interface RecentOp {
  id: number;
  operation_date: string;
  ticker: string;
  category: string;
  quantity: number;
  total_value: number | null;
}

function EventRow({ op, asLink }: { op: RecentOp; asLink?: boolean }) {
  return (
    <div className="flex items-center gap-3 py-2.5 border-b border-slate-800/50">
      <span
        className={`text-xs font-semibold px-2 py-0.5 rounded-full shrink-0 ${CATEGORY_BADGE[op.category] ?? "bg-slate-500/15 text-slate-400"}`}
      >
        {t(`category.${op.category}`)}
      </span>
      <span className="shrink-0 font-medium text-sm">
        {asLink ? <TickerLink ticker={op.ticker} /> : op.ticker}
      </span>
      <span className="text-slate-400 text-xs flex-1 hidden sm:block">
        {op.quantity.toLocaleString("pt-BR")} un.
      </span>
      <span className="flex-1 sm:hidden" />
      <span className="text-sm text-slate-200 shrink-0">
        {op.total_value != null ? brl(op.total_value) : "—"}
      </span>
      <span className="text-xs text-slate-500 hidden sm:block w-20 text-right">
        {fmtDate(op.operation_date)}
      </span>
      {asLink && (
        <Link
          to={`/operations/${op.id}`}
          className="text-slate-600 hover:text-sky-400"
        >
          <ExternalLink size={13} />
        </Link>
      )}
    </div>
  );
}

function MainTab({
  summary,
  performance,
  currentDate,
  activeAgent,
}: {
  summary: Summary | undefined;
  performance: PerformanceData | undefined;
  currentDate: string;
  activeAgent: Agent | null;
}) {
  const [periodWindow, setPeriodWindow] = useState("mtd");
  const period = computePeriod(periodWindow, currentDate);

  const { data: recentOps = [] } = useQuery<RecentOp[]>({
    queryKey: ["operations", period.from, period.to],
    queryFn: () =>
      api
        .get(`/operations/?from_date=${period.from}&to_date=${period.to}`)
        .then((r) => r.data),
    enabled: !activeAgent,
  });

  const { data: agentPerformance } = useQuery<PerformanceData>({
    queryKey: ["agent-performance", activeAgent?.id],
    queryFn: () =>
      api
        .get(`/agents/${activeAgent!.id}/portfolio/performance?interval=weekly`)
        .then((r) => r.data),
    enabled: !!activeAgent,
    refetchInterval: MARKET_REFETCH_INTERVAL,
    staleTime: 5 * 60 * 1000,
  });

  const { data: agentRecentOps = [] } = useQuery<AgentOperation[]>({
    queryKey: ["agent-operations-recent", activeAgent?.id],
    queryFn: () =>
      api.get(`/agents/${activeAgent!.id}/operations`).then((r) => r.data),
    enabled: !!activeAgent,
  });

  // ── agent mode ───────────────────────────────────────────────────────────────

  if (activeAgent) {
    const agentSnapshots = agentPerformance?.snapshots ?? [];
    const latestSnap = agentSnapshots[agentSnapshots.length - 1];
    const totalValue =
      latestSnap?.total_value ??
      latestSnap?.market_value ??
      activeAgent.cash_balance;
    const returnPct =
      activeAgent.initial_capital > 0
        ? (totalValue / activeAgent.initial_capital - 1) * 100
        : null;
    const isGain = returnPct !== null && returnPct >= 0;

    const kpis = [
      {
        label: "Capital inicial",
        value: brlCompact(activeAgent.initial_capital),
        color: "text-sky-400",
      },
      {
        label: "Valor atual",
        value: brlCompact(totalValue),
        color: "text-slate-200",
      },
      {
        label: "Saldo em caixa",
        value: brlCompact(activeAgent.cash_balance),
        color: "text-yellow-400",
      },
      {
        label: "Retorno total",
        value:
          returnPct != null
            ? `${isGain ? "+" : ""}${returnPct.toFixed(2)}%`
            : "—",
        color:
          returnPct != null
            ? isGain
              ? "text-emerald-400"
              : "text-red-400"
            : "text-slate-400",
      },
    ];

    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {kpis.map((c) => (
            <div
              key={c.label}
              className="bg-slate-900 border border-slate-800 rounded-xl p-4 sm:p-5"
            >
              <p className="text-slate-400 text-sm mb-1">{c.label}</p>
              <p className={`text-xl sm:text-2xl font-bold ${c.color}`}>
                {c.value}
              </p>
            </div>
          ))}
        </div>

        <PerformanceChart
          snapshots={agentSnapshots}
          referenceDate={currentDate}
          referenceValue={activeAgent.initial_capital}
          height={180}
        />

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
          <h2 className="text-base font-semibold mb-4">Movimentações</h2>
          {agentRecentOps.length === 0 ? (
            <p className="text-slate-500 text-sm py-4 text-center">
              Nenhuma movimentação registrada
            </p>
          ) : (
            agentRecentOps
              .slice(0, 20)
              .map((op) => <EventRow key={op.id} op={op} asLink={false} />)
          )}
        </div>
      </div>
    );
  }

  // ── user mode ────────────────────────────────────────────────────────────────

  const snapshots = performance?.snapshots ?? [];
  const latestSnap = snapshots[snapshots.length - 1];
  const latestMarketValue =
    latestSnap?.market_value ?? latestSnap?.total_cost ?? 0;
  const totalInvested = summary?.total_invested ?? 0;
  let returnPct = null;
  if (latestMarketValue > 0) {
    returnPct =
      totalInvested > 0 ? (latestMarketValue / totalInvested - 1) * 100 : null;
  }
  const isGain = returnPct !== null && returnPct >= 0;

  const kpis = [
    {
      label: "Total investido",
      value: brlCompact(totalInvested),
      color: "text-sky-400",
    },
    {
      label: "Ativos em carteira",
      value: String(summary?.positions_count ?? "—"),
      color: "text-emerald-400",
    },
    {
      label: "Proventos recebidos",
      value: brlCompact(summary?.total_dividends_received ?? 0),
      color: "text-yellow-400",
    },
    {
      label: "Retorno total",
      value:
        returnPct != null
          ? `${isGain ? "+" : ""}${returnPct.toFixed(2)}%`
          : "—",
      color:
        returnPct != null
          ? isGain
            ? "text-emerald-400"
            : "text-red-400"
          : "text-slate-400",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {kpis.map((c) => (
          <div
            key={c.label}
            className="bg-slate-900 border border-slate-800 rounded-xl p-4 sm:p-5"
          >
            <p className="text-slate-400 text-sm mb-1">{c.label}</p>
            <p className={`text-xl sm:text-2xl font-bold ${c.color}`}>
              {c.value}
            </p>
          </div>
        ))}
      </div>

      <PerformanceChart
        snapshots={snapshots}
        referenceDate={currentDate}
        height={180}
      />

      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
        <div className="flex items-start justify-between gap-2 mb-4 flex-wrap">
          <h2 className="text-base font-semibold">Movimentações</h2>
          <div className="flex gap-1 flex-wrap">
            {PERIOD_WINDOWS.map((w) => (
              <button
                key={w.key}
                onClick={() => setPeriodWindow(w.key)}
                className={`text-xs px-3 py-1.5 rounded-lg transition-colors ${
                  periodWindow === w.key
                    ? "bg-sky-500/20 text-sky-400"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-800"
                }`}
              >
                {w.label}
              </button>
            ))}
          </div>
        </div>
        {recentOps.length === 0 ? (
          <p className="text-slate-500 text-sm py-4 text-center">
            Nenhuma movimentação neste período
          </p>
        ) : (
          recentOps.map((op) => <EventRow key={op.id} op={op} asLink={true} />)
        )}
      </div>
    </div>
  );
}

// ─── portfolio tab ────────────────────────────────────────────────────────────

function PortfolioPositionsTable({
  positions,
  cashBalance,
}: {
  positions: Position[];
  cashBalance?: number;
}) {
  const subtotal = positions.reduce(
    (sum, p) => sum + (p.market_value ?? p.total_cost),
    0,
  );

  return (
    <div className="overflow-x-auto -mx-5 px-5">
      <table className="w-full text-sm min-w-120">
        <thead>
          <tr className="text-left text-slate-400 border-b border-slate-800">
            <th className="pb-3 font-medium">Ticker</th>
            <th className="pb-3 font-medium">Tipo</th>
            <th className="pb-3 font-medium text-right">Qtde</th>
            <th className="pb-3 font-medium text-right">P. Médio</th>
            <th className="pb-3 font-medium text-right">Preço atual</th>
            <th className="pb-3 font-medium text-right">Total</th>
          </tr>
        </thead>
        <tbody>
          {positions.map((p) => (
            <tr
              key={p.ticker}
              className="border-b border-slate-800/50 hover:bg-slate-800/30"
            >
              <td className="py-2.5">
                <TickerLink ticker={p.ticker} />
              </td>
              <td className="py-2.5">
                <span
                  className={`text-xs px-2 py-0.5 rounded-full ${TYPE_BADGE[p.asset_type] ?? "bg-slate-700 text-slate-400"}`}
                >
                  {t(`assetType.${p.asset_type}`)}
                </span>
              </td>
              <td className="py-2.5 text-right">
                {p.quantity.toLocaleString("pt-BR")}
              </td>
              <td className="py-2.5 text-right text-slate-400">
                {brl(p.average_cost)}
              </td>
              <td className="py-2.5 text-right">
                {p.market_price != null ? (
                  <span
                    className={
                      p.return_pct != null && p.return_pct >= 0
                        ? "text-emerald-400"
                        : "text-red-400"
                    }
                  >
                    {brl(p.market_price)}
                    <span className="text-xs ml-1 opacity-75">
                      ({p.return_pct != null && p.return_pct > 0 ? "+" : ""}
                      {p.return_pct?.toFixed(1)}%)
                    </span>
                  </span>
                ) : (
                  <span className="text-slate-500">—</span>
                )}
              </td>
              <td className="py-2.5 text-right font-medium">
                {p.market_value != null
                  ? brl(p.market_value)
                  : brl(p.total_cost)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-slate-700">
          <tr>
            <td
              colSpan={5}
              className="pt-3 pb-1 text-xs text-slate-500 uppercase tracking-wide"
            >
              Total em ativos
            </td>
            <td className="pt-3 pb-1 text-right font-medium text-slate-300">
              {brl(subtotal)}
            </td>
          </tr>
          {cashBalance != null && (
            <>
              <tr>
                <td
                  colSpan={5}
                  className="py-1 text-xs text-slate-500 uppercase tracking-wide"
                >
                  Caixa
                </td>
                <td className="py-1 text-right font-medium text-yellow-400">
                  {brl(cashBalance)}
                </td>
              </tr>
              <tr className="border-t border-slate-700">
                <td
                  colSpan={5}
                  className="pt-2 text-xs text-slate-400 uppercase tracking-wide font-semibold"
                >
                  Total
                </td>
                <td className="pt-2 text-right font-semibold text-slate-100">
                  {brl(subtotal + cashBalance)}
                </td>
              </tr>
            </>
          )}
        </tfoot>
      </table>
    </div>
  );
}

function PortfolioTab({
  positions,
  currentDate,
  agentId,
  agentCash,
}: {
  positions: Position[];
  currentDate: string;
  agentId?: number;
  agentCash?: number;
}) {
  const qc = useQueryClient();
  const { isAuthenticated } = useAuth();
  const [exporting, setExporting] = useState(false);
  const [panelClosed, setPanelClosed] = useState(false);
  const [aiStarting, setAiStarting] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [showAllAnalysisRefs, setShowAllAnalysisRefs] = useState(false);
  const [expandedHistoryId, setExpandedHistoryId] = useState<number | null>(
    null,
  );

  // ── all hooks unconditionally ─────────────────────────────────────────────────

  const { data: agentPositions = [] } = useQuery<Position[]>({
    queryKey: ["agent-positions", agentId],
    queryFn: () =>
      api.get(`/agents/${agentId}/portfolio/positions`).then((r) => r.data),
    enabled: !!agentId,
    refetchInterval: MARKET_REFETCH_INTERVAL,
    staleTime: 5 * 60 * 1000,
  });

  const { data: runLogs = [] } = useQuery<RunLog[]>({
    queryKey: ["agent-runs", agentId],
    queryFn: () => api.get(`/agents/${agentId}/runs`).then((r) => r.data),
    enabled: !!agentId,
  });

  const { data: lastRefresh } = useQuery<{
    refreshed_at?: string;
    rows_updated?: number;
  }>({
    queryKey: ["prices-last-refresh"],
    queryFn: () => api.get("/prices/last-refresh").then((r) => r.data),
    staleTime: 60_000,
  });

  const refreshPrices = useMutation({
    mutationFn: () => api.post("/prices/refresh"),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["positions", currentDate] });
      qc.invalidateQueries({ queryKey: ["performance"] });
      qc.invalidateQueries({ queryKey: ["summary", currentDate] });
      qc.invalidateQueries({ queryKey: ["prices-last-refresh"] });
    },
  });

  const { data: analysisList = [] } = useQuery<AnalysisRecord[]>({
    queryKey: ["portfolio-analyses"],
    queryFn: () => api.get("/portfolio/ai-analysis").then((r) => r.data),
    enabled: !agentId,
  });

  const latestAnalysis = analysisList[0] ?? null;
  const pollId =
    latestAnalysis?.status === "PENDING" ? latestAnalysis.id : null;

  const { data: polledAnalysis } = useQuery<AnalysisRecord>({
    queryKey: ["portfolio-analysis", pollId],
    queryFn: () =>
      api.get(`/portfolio/ai-analysis/${pollId}`).then((r) => r.data),
    enabled: pollId !== null && !agentId,
    refetchInterval: (q) => (q.state.data?.status === "PENDING" ? 3000 : false),
  });

  useEffect(() => {
    if (polledAnalysis && polledAnalysis.status !== "PENDING") {
      qc.invalidateQueries({ queryKey: ["portfolio-analyses"] });
    }
  }, [polledAnalysis, qc]);

  // ── agent mode render ─────────────────────────────────────────────────────────

  if (agentId !== undefined) {
    const displayPositions = agentPositions;
    const treemapData = displayPositions
      .filter((p) => p.return_pct != null && p.market_value != null)
      .map((p) => ({
        ticker: p.ticker,
        return_pct: p.return_pct!,
        market_value: p.market_value!,
      }));

    return (
      <div className="space-y-4">
        {treemapData.length > 0 && <ReturnTreemap data={treemapData} />}

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
          <h2 className="text-base font-semibold text-slate-200 mb-4">
            Carteira
          </h2>
          {displayPositions.length > 0 ? (
            <>
              {lastRefresh?.refreshed_at && (
                <p className="text-[11px] text-slate-600 mb-3">
                  Preços atualizados: {fmtRefreshTime(lastRefresh.refreshed_at)}
                </p>
              )}
              <PortfolioPositionsTable
                positions={displayPositions}
                cashBalance={agentCash}
              />
            </>
          ) : (
            <p className="text-slate-500 text-sm">
              Aguardando primeira execução do agente
            </p>
          )}
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
          <h2 className="text-base font-semibold text-slate-200 mb-4">
            Histórico de execuções
          </h2>
          <RunTimeline runLogs={runLogs} />
        </div>
      </div>
    );
  }

  // ── user mode ─────────────────────────────────────────────────────────────────

  async function handleAiAnalysis() {
    setAiStarting(true);
    try {
      await api.post("/portfolio/ai-analysis");
      await qc.invalidateQueries({ queryKey: ["portfolio-analyses"] });
      setPanelClosed(false);
    } catch {
      // swallow
    } finally {
      setAiStarting(false);
    }
  }

  async function handleExport() {
    setExporting(true);
    try {
      const todayStr = new Date().toISOString().split("T")[0];
      await downloadExcel(
        `/portfolio/export?as_of=${currentDate}`,
        `carteira_${currentDate === todayStr ? "hoje" : currentDate}.xlsx`,
      );
    } finally {
      setExporting(false);
    }
  }

  const displayAnalysis: AnalysisRecord | null =
    polledAnalysis ?? latestAnalysis;
  const isPending = displayAnalysis?.status === "PENDING";
  const hasAnalysisToday = analysisList.some(
    (a) => a.created_at.slice(0, 10) === today,
  );
  const newAnalysisLabel = isPending
    ? "Analisando…"
    : hasAnalysisToday
      ? "Nova análise"
      : "Análise IA";

  if (!positions.length) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-10 flex items-center justify-center">
        <p className="text-slate-500 text-sm">Sem posições nesta data</p>
      </div>
    );
  }

  const treemapData = positions
    .filter((p) => p.return_pct != null && p.market_value != null)
    .map((p) => ({
      ticker: p.ticker,
      return_pct: p.return_pct!,
      market_value: p.market_value!,
    }));

  const pastAnalyses = analysisList.slice(1);

  return (
    <div className="space-y-4">
      {treemapData.length > 0 && <ReturnTreemap data={treemapData} />}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
        <div className="flex items-start justify-between gap-2 mb-4 flex-wrap">
          <h2 className="text-base font-semibold text-slate-200">Carteira</h2>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => refreshPrices.mutate()}
              disabled={refreshPrices.isPending}
              title="Atualizar preços de mercado"
              className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors disabled:opacity-50"
            >
              {refreshPrices.isPending ? (
                <Loader size={13} className="animate-spin" />
              ) : (
                "↻ "
              )}
              Atualizar preços
            </button>
            <button
              onClick={handleExport}
              disabled={exporting}
              className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors disabled:opacity-50"
            >
              {exporting ? (
                <Loader size={13} className="animate-spin" />
              ) : (
                <Download size={13} />
              )}
              Exportar Excel
            </button>
          </div>
        </div>
        {lastRefresh?.refreshed_at && (
          <p className="text-[11px] text-slate-600 mb-3">
            Preços atualizados: {fmtRefreshTime(lastRefresh.refreshed_at)}
          </p>
        )}
        <PortfolioPositionsTable positions={positions} />

        {/* AI analysis section */}
        <div className="mt-5 pt-4 border-t border-slate-800">
          <div className="flex items-center justify-between">
            {displayAnalysis ? (
              <button
                onClick={() => setPanelClosed((v) => !v)}
                className="text-xs text-slate-500 hover:text-slate-400 flex items-center gap-1.5"
              >
                {panelClosed ? "▶" : "▼"} Análise IA
                {displayAnalysis.completed_at && (
                  <span className="text-slate-600 ml-1">
                    {fmtDate(displayAnalysis.completed_at.slice(0, 10))}
                  </span>
                )}
              </button>
            ) : (
              <span className="text-xs text-slate-600">Análise IA</span>
            )}
            <button
              onClick={handleAiAnalysis}
              disabled={aiStarting || isPending || !isAuthenticated}
              title={
                !isAuthenticated
                  ? "Faça login para usar a análise IA"
                  : undefined
              }
              className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-sky-600/20 hover:bg-sky-600/30 text-sky-400 border border-sky-600/30 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {aiStarting || isPending ? (
                <Loader size={13} className="animate-spin" />
              ) : (
                "✦ "
              )}
              {newAnalysisLabel}
            </button>
          </div>

          {displayAnalysis && !panelClosed && (
            <div className="mt-3">
              {isPending ? (
                <div className="flex items-center gap-2 text-sm text-slate-400">
                  <Loader size={14} className="animate-spin" />
                  Pesquisando sua carteira…
                </div>
              ) : displayAnalysis.status === "COMPLETED" &&
                displayAnalysis.analysis ? (
                <>
                  <MarkdownBody>{displayAnalysis.analysis}</MarkdownBody>
                  {(() => {
                    const allRefs = getWebReferences(
                      displayAnalysis.raw_response,
                    );
                    const refs = showAllAnalysisRefs
                      ? allRefs
                      : allRefs.slice(0, 8);
                    return allRefs.length > 0 ? (
                      <div className="mt-3 pt-3 border-t border-slate-800/60">
                        <p className="text-xs font-medium text-slate-400 mb-1">
                          Fontes
                        </p>
                        <ul className="space-y-0.5">
                          {refs.map((ref, i) => (
                            <li key={i}>
                              <a
                                href={ref.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs text-sky-500 hover:text-sky-300 transition-colors line-clamp-1"
                              >
                                {ref.title}
                              </a>
                            </li>
                          ))}
                        </ul>
                        {allRefs.length > 8 && (
                          <button
                            onClick={() => setShowAllAnalysisRefs((v) => !v)}
                            className="mt-1 text-xs text-slate-500 hover:text-slate-300 transition-colors"
                          >
                            {showAllAnalysisRefs
                              ? "Ver menos"
                              : `+${allRefs.length - 8} mais`}
                          </button>
                        )}
                      </div>
                    ) : null;
                  })()}
                </>
              ) : displayAnalysis.status === "FAILED" ? (
                <p className="text-xs text-red-400">
                  Não foi possível gerar a análise. Tente novamente.
                </p>
              ) : null}
            </div>
          )}

          {pastAnalyses.length > 0 && (
            <div className="mt-4 pt-3 border-t border-slate-800/60">
              <button
                onClick={() => setHistoryOpen((v) => !v)}
                className="text-xs text-slate-600 hover:text-slate-400 flex items-center gap-1"
              >
                {historyOpen ? "▼" : "▶"} Análises anteriores (
                {pastAnalyses.length})
              </button>
              {historyOpen && (
                <div className="mt-2 space-y-1.5">
                  {pastAnalyses.map((a) => (
                    <div
                      key={a.id}
                      className="border border-slate-800 rounded-lg overflow-hidden"
                    >
                      <button
                        onClick={() =>
                          setExpandedHistoryId(
                            expandedHistoryId === a.id ? null : a.id,
                          )
                        }
                        className="w-full flex items-center justify-between px-3 py-2 text-xs text-slate-400 hover:text-slate-300 hover:bg-slate-800/50"
                      >
                        <span>{fmtDate(a.created_at.slice(0, 10))}</span>
                        <span
                          className={
                            a.status === "COMPLETED"
                              ? "text-emerald-400"
                              : a.status === "FAILED"
                                ? "text-red-400"
                                : "text-amber-400"
                          }
                        >
                          {a.status === "COMPLETED"
                            ? "Concluída"
                            : a.status === "FAILED"
                              ? "Falhou"
                              : "Processando…"}
                        </span>
                      </button>
                      {expandedHistoryId === a.id && a.analysis && (
                        <div className="px-3 pb-3 border-t border-slate-800">
                          <MarkdownBody>{a.analysis}</MarkdownBody>
                          {(() => {
                            const refs = getWebReferences(a.raw_response);
                            return refs.length > 0 ? (
                              <div className="mt-3 pt-3 border-t border-slate-800/60">
                                <p className="text-xs font-medium text-slate-400 mb-1">
                                  Fontes
                                </p>
                                <ul className="space-y-0.5">
                                  {refs.map((ref, i) => (
                                    <li key={i}>
                                      <a
                                        href={ref.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-xs text-sky-500 hover:text-sky-300 transition-colors line-clamp-1"
                                      >
                                        {ref.title}
                                      </a>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            ) : null;
                          })()}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── dashboard shell ──────────────────────────────────────────────────────────

const TABS = [
  { key: "main", label: "Resumo" },
  { key: "portfolio", label: "Carteira" },
  { key: "operations", label: "Operações" },
  { key: "compare", label: "Comparar" },
];

export default function Dashboard() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get("tab") ?? "main";
  function setTab(t: string) {
    setSearchParams({ tab: t }, { replace: true });
  }

  const { activeAgent, setActiveAgent } = useView();
  const { isAuthenticated, isAdmin, loading: authLoading } = useAuth();
  const [currentDate, setCurrentDate] = useState(getInitialDate);
  function handleDateChange(d: string) {
    setCurrentDate(d);
    try {
      localStorage.setItem(STORAGE_KEY, d);
    } catch (e) {
      void e;
    }
  }

  const { data: agents = [] } = useQuery<Agent[]>({
    queryKey: ["agents"],
    queryFn: () => api.get("/agents/").then((r) => r.data),
  });

  // Unauthenticated visitors always see the first agent's view
  useEffect(() => {
    if (
      !authLoading &&
      !isAuthenticated &&
      agents.length > 0 &&
      activeAgent === null
    ) {
      setActiveAgent(agents[0]);
    }
  }, [authLoading, isAuthenticated, agents, activeAgent, setActiveAgent]);

  // Clear stale stored agent if it no longer exists
  useEffect(() => {
    if (
      activeAgent &&
      agents.length > 0 &&
      !agents.find((a) => a.id === activeAgent.id)
    ) {
      setActiveAgent(null);
    }
  }, [agents, activeAgent, setActiveAgent]);

  const { data: performance } = useQuery<PerformanceData>({
    queryKey: ["performance"],
    queryFn: () =>
      api.get("/portfolio/performance?interval=weekly").then((r) => r.data),
    enabled: !activeAgent,
    refetchInterval: MARKET_REFETCH_INTERVAL,
    staleTime: 5 * 60 * 1000,
  });

  const sparklineSnapshots = useMemo(
    () =>
      (performance?.snapshots ?? []).map((s) => ({
        date: s.date,
        value: s.total_value ?? s.market_value ?? s.total_cost,
      })),
    [performance],
  );

  const { data: summary } = useQuery<Summary>({
    queryKey: ["summary", currentDate],
    queryFn: () =>
      api.get(`/portfolio/summary?as_of=${currentDate}`).then((r) => r.data),
    enabled: !activeAgent,
    refetchInterval: MARKET_REFETCH_INTERVAL,
    staleTime: 5 * 60 * 1000,
  });

  const { data: positions = [] } = useQuery<Position[]>({
    queryKey: ["positions", currentDate],
    queryFn: () =>
      api.get(`/portfolio/positions?as_of=${currentDate}`).then((r) => r.data),
    enabled: tab === "portfolio" && !activeAgent,
    refetchInterval: MARKET_REFETCH_INTERVAL,
    staleTime: 5 * 60 * 1000,
  });

  const scrubberStart = performance?.start ?? today;
  const scrubberEnd = performance?.end ?? today;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-5">
      {/* top bar */}
      <div className="flex items-center justify-between">
        <Logo />
        <div className="flex items-center gap-2">
          {!activeAgent && (
            <DatePicker
              value={currentDate}
              onChange={handleDateChange}
              historyStart={scrubberStart}
              historyEnd={scrubberEnd}
              snapshots={sparklineSnapshots}
            />
          )}
          <UserMenu agents={agents} />
        </div>
      </div>

      {/* tabs */}
      <div className="flex gap-1 border-b border-slate-800 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-3 sm:px-4 py-2 sm:py-2.5 text-sm font-medium transition-colors border-b-2 -mb-px whitespace-nowrap shrink-0 ${
              tab === t.key
                ? "border-sky-500 text-sky-400"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            {t.label}
          </button>
        ))}
        {isAdmin && (
          <button
            onClick={() => setTab("agents")}
            className={`px-3 sm:px-4 py-2 sm:py-2.5 text-sm font-medium transition-colors border-b-2 -mb-px whitespace-nowrap shrink-0 ${
              tab === "agents"
                ? "border-sky-500 text-sky-400"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            Agentes
          </button>
        )}
      </div>

      {/* tab content */}
      <div>
        {tab === "main" && (
          <MainTab
            summary={summary}
            performance={performance}
            currentDate={currentDate}
            activeAgent={activeAgent}
          />
        )}
        {tab === "portfolio" && (
          <PortfolioTab
            positions={positions}
            currentDate={currentDate}
            agentId={activeAgent?.id}
            agentCash={activeAgent?.cash_balance}
          />
        )}
        {tab === "operations" && (
          <OperationsTimeline agentId={activeAgent?.id} />
        )}
        {tab === "compare" && <CompareTab />}
        {tab === "agents" && isAdmin && <AgentsTab />}
      </div>
    </div>
  );
}
