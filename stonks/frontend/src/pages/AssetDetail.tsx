import { useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ExternalLink } from "lucide-react";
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
import api from "../api/client";
import { useView } from "../hooks/useView";
import { fmtBrlShort, fmtDate as fmtDateGlobal } from "../lib/i18n";
import { CHART_TOOLTIP_STYLE } from "../lib/charts";

// ─── types ────────────────────────────────────────────────────────────────────

interface AssetSnapshot {
  quantity: number;
  average_cost: number;
  total_cost: number;
}

interface BaseStep {
  date: string;
  operation_id: number;
  before: AssetSnapshot;
  after: AssetSnapshot;
}

interface BuyStep extends BaseStep {
  kind: "buy";
  quantity: number;
  unit_price: number;
  gross_value: number;
  allocated_cost: number;
  net_value: number;
}

interface SellStep extends BaseStep {
  kind: "sell";
  quantity: number;
  unit_price: number;
  gross_value: number;
  cost_sold: number;
}

interface SplitStep extends BaseStep {
  kind: "split";
  added_quantity: number;
  ratio: number;
}

interface BonificationStep extends BaseStep {
  kind: "bonification";
  bonus_quantity: number;
  unit_price: number;
  added_cost: number;
}

interface SpinOffStep extends BaseStep {
  kind: "spinoff_source" | "spinoff_target" | "merger_source" | "merger_target";
  quantity: number;
  transferred_cost: number;
  related_asset_ticker: string | null;
  value_transfer_pct?: number;
  ratio?: number | null;
}

interface RedemptionStep extends BaseStep {
  kind: "redemption" | "fractional_auction";
  quantity: number;
  unit_price: number;
  gross_value: number;
  cost_sold: number;
}

type Step =
  | BuyStep
  | SellStep
  | SplitStep
  | BonificationStep
  | SpinOffStep
  | RedemptionStep;

interface AssetHistory {
  asset: { ticker: string; name: string | null; asset_type: string };
  current: AssetSnapshot;
  steps: Step[];
}

// ─── helpers ─────────────────────────────────────────────────────────────────

const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const fmt6 = (v: number) =>
  v.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  });
const fmtDate = (d: string) =>
  new Date(d + "T12:00:00").toLocaleDateString("pt-BR");

const TYPE_BADGE: Record<string, string> = {
  ACAO: "bg-sky-500/20 text-sky-400",
  FII: "bg-emerald-500/20 text-emerald-400",
  ETF: "bg-purple-500/20 text-purple-400",
  BDR: "bg-orange-500/20 text-orange-400",
};

// ─── step cards ───────────────────────────────────────────────────────────────

function Snapshot({ s, label }: { s: AssetSnapshot; label: string }) {
  return (
    <div className="text-xs">
      <p className="text-slate-500 mb-0.5">{label}</p>
      <p className="text-slate-300">
        {s.quantity.toLocaleString("pt-BR")} ações · PM {fmt6(s.average_cost)} ·
        Total {brl(s.total_cost)}
      </p>
    </div>
  );
}

function Arrow() {
  return <span className="text-slate-600 text-xs">→</span>;
}

function OpLink({ id, showLink }: { id: number; showLink: boolean }) {
  if (!showLink) return <span className="ml-auto" />;
  return (
    <Link
      to={`/operations/${id}`}
      className="ml-auto text-slate-600 hover:text-sky-400"
    >
      <ExternalLink size={13} />
    </Link>
  );
}

function SnapRow({
  before,
  after,
}: {
  before: AssetSnapshot;
  after: AssetSnapshot;
}) {
  return (
    <div className="flex items-center gap-2 pt-1 border-t border-slate-800">
      <Snapshot s={before} label="Antes" />
      <Arrow />
      <Snapshot s={after} label="Depois" />
    </div>
  );
}

function StepCard({ step, showOpLinks }: { step: Step; showOpLinks: boolean }) {
  if (step.kind === "buy") {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-3">
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400">
            COMPRA
          </span>
          <span className="text-slate-400 text-sm">{fmtDate(step.date)}</span>
          <OpLink id={step.operation_id} showLink={showOpLinks} />
        </div>
        <div className="text-sm space-y-1">
          <p className="text-slate-300">
            <span className="text-slate-500">Qtde</span>{" "}
            {step.quantity.toLocaleString("pt-BR")} ×{" "}
            <span className="text-slate-500">Preço</span> {brl(step.unit_price)}{" "}
            = <span className="text-slate-500">Bruto</span>{" "}
            {brl(step.gross_value)}
          </p>
          <p className="text-slate-300">
            <span className="text-slate-500">+ Taxas</span>{" "}
            {brl(step.allocated_cost)} ={" "}
            <span className="font-medium">Líquido</span> {brl(step.net_value)}
          </p>
        </div>
        <SnapRow before={step.before} after={step.after} />
        {step.before.quantity > 0 && (
          <p className="text-xs text-slate-500">
            Novo PM = ({brl(step.before.total_cost)} + {brl(step.net_value)}) ÷
            ({step.before.quantity} + {step.quantity}) ={" "}
            {fmt6(step.after.average_cost)}
          </p>
        )}
      </div>
    );
  }

  if (step.kind === "sell") {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-3">
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-red-500/15 text-red-400">
            VENDA
          </span>
          <span className="text-slate-400 text-sm">{fmtDate(step.date)}</span>
          <OpLink id={step.operation_id} showLink={showOpLinks} />
        </div>
        <div className="text-sm space-y-1">
          <p className="text-slate-300">
            <span className="text-slate-500">Qtde</span>{" "}
            {step.quantity.toLocaleString("pt-BR")} ×{" "}
            <span className="text-slate-500">PM</span>{" "}
            {fmt6(step.before.average_cost)} ={" "}
            <span className="text-slate-500">Custo baixado</span>{" "}
            {brl(step.cost_sold)}
          </p>
          <p className="text-slate-300">
            <span className="text-slate-500">Receita de venda</span>{" "}
            {brl(step.gross_value)}
          </p>
        </div>
        <SnapRow before={step.before} after={step.after} />
        <p className="text-xs text-slate-500">
          PM mantido após venda parcial — custo baixado proporcionalmente (
          {fmt6(step.before.average_cost)} × {step.quantity})
        </p>
      </div>
    );
  }

  if (step.kind === "split") {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-3">
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-purple-500/15 text-purple-400">
            DESDOBRAMENTO
          </span>
          <span className="text-slate-400 text-sm">{fmtDate(step.date)}</span>
          <OpLink id={step.operation_id} showLink={showOpLinks} />
        </div>
        <div className="text-sm">
          <p className="text-slate-300">
            <span className="text-slate-500">Proporção</span> ×{step.ratio} · +
            {step.added_quantity.toLocaleString("pt-BR")} ações creditadas
          </p>
        </div>
        <SnapRow before={step.before} after={step.after} />
        <p className="text-xs text-slate-500">
          Custo total inalterado ({brl(step.before.total_cost)}) · PM{" "}
          {fmt6(step.before.average_cost)} → {fmt6(step.after.average_cost)}
        </p>
      </div>
    );
  }

  if (step.kind === "bonification") {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-3">
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-yellow-500/15 text-yellow-400">
            BONIFICAÇÃO
          </span>
          <span className="text-slate-400 text-sm">{fmtDate(step.date)}</span>
          <OpLink id={step.operation_id} showLink={showOpLinks} />
        </div>
        <div className="text-sm space-y-1">
          <p className="text-slate-300">
            <span className="text-slate-500">Ações bônus</span>{" "}
            {step.bonus_quantity.toLocaleString("pt-BR")}
            {step.unit_price > 0 ? (
              <>
                {" "}
                · <span className="text-slate-500">custo</span>{" "}
                {brl(step.unit_price)}/ação ·{" "}
                <span className="text-slate-500">total</span>{" "}
                {brl(step.added_cost)}
              </>
            ) : (
              <span className="text-yellow-500 text-xs ml-1">
                (sem custo unitário)
              </span>
            )}
          </p>
        </div>
        <SnapRow before={step.before} after={step.after} />
      </div>
    );
  }

  if (
    step.kind === "spinoff_source" ||
    step.kind === "spinoff_target" ||
    step.kind === "merger_source" ||
    step.kind === "merger_target"
  ) {
    const isSpinoff = step.kind.startsWith("spinoff");
    const isSource = step.kind.endsWith("source");
    const eventLabel = isSpinoff ? "CISÃO" : "INCORPORAÇÃO";
    const roleLabel = isSource ? "Origem" : "Destino";
    const badgeColor = isSource
      ? "bg-orange-500/15 text-orange-400"
      : "bg-emerald-500/15 text-emerald-400";
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-3">
          <span
            className={`text-xs font-semibold px-2.5 py-1 rounded-full ${badgeColor}`}
          >
            {eventLabel} — {roleLabel}
          </span>
          <span className="text-slate-400 text-sm">{fmtDate(step.date)}</span>
          <OpLink id={step.operation_id} showLink={showOpLinks} />
        </div>
        <div className="text-sm space-y-1">
          {isSource && isSpinoff && (
            <>
              <p className="text-slate-300">
                <span className="text-slate-500">Custo cedido</span>{" "}
                {brl(step.transferred_cost)}{" "}
                {step.value_transfer_pct != null && (
                  <span className="text-slate-500">
                    ({step.value_transfer_pct}%)
                  </span>
                )}
                {step.related_asset_ticker && (
                  <span className="text-slate-500">
                    {" "}
                    → {step.related_asset_ticker}
                  </span>
                )}
              </p>
              <p className="text-slate-500 text-xs">
                Posição mantida: {step.quantity.toLocaleString("pt-BR")} ações
              </p>
            </>
          )}
          {isSource && !isSpinoff && (
            <p className="text-slate-300">
              <span className="text-slate-500">Posição transferida</span>{" "}
              {step.quantity.toLocaleString("pt-BR")} ações ·{" "}
              {brl(step.transferred_cost)}
              {step.related_asset_ticker && (
                <span className="text-slate-500">
                  {" "}
                  → {step.related_asset_ticker}
                </span>
              )}
            </p>
          )}
          {!isSource && (
            <p className="text-slate-300">
              <span className="text-slate-500">
                +{step.quantity.toLocaleString("pt-BR")} ações recebidas
              </span>{" "}
              · <span className="text-slate-500">custo recebido</span>{" "}
              {brl(step.transferred_cost)}
              {step.ratio != null && (
                <span className="text-slate-500">
                  {" "}
                  · proporção {step.ratio}
                </span>
              )}
              {step.related_asset_ticker && (
                <span className="text-slate-500">
                  {" "}
                  ← {step.related_asset_ticker}
                </span>
              )}
            </p>
          )}
        </div>
        <SnapRow before={step.before} after={step.after} />
      </div>
    );
  }

  if (step.kind === "redemption" || step.kind === "fractional_auction") {
    const label =
      step.kind === "redemption" ? "REDEMPTION" : "FRACTIONAL AUCTION";
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-3">
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-500/15 text-slate-400">
            {label}
          </span>
          <span className="text-slate-400 text-sm">{fmtDate(step.date)}</span>
          <OpLink id={step.operation_id} showLink={showOpLinks} />
        </div>
        <div className="text-sm">
          <p className="text-slate-300">
            <span className="text-slate-500">Qtde</span>{" "}
            {step.quantity.toLocaleString("pt-BR")} ·{" "}
            <span className="text-slate-500">Custo baixado</span>{" "}
            {brl(step.cost_sold)}
          </p>
        </div>
        <SnapRow before={step.before} after={step.after} />
      </div>
    );
  }

  return null;
}

// ─── price chart ─────────────────────────────────────────────────────────────

const PRICE_WINDOWS = [
  { key: "1M", days: 30 },
  { key: "3M", days: 90 },
  { key: "6M", days: 180 },
  { key: "1Y", days: 365 },
  { key: "ALL", days: 1825 },
] as const;

type PriceWindow = (typeof PRICE_WINDOWS)[number]["key"];

interface PricePoint {
  date: string;
  close: number;
}

function PriceChart({
  ticker,
  averageCost,
}: {
  ticker: string;
  averageCost?: number;
}) {
  const [window, setWindow] = useState<PriceWindow>("1Y");
  const days = PRICE_WINDOWS.find((w) => w.key === window)!.days;

  const { data: prices = [] } = useQuery<PricePoint[]>({
    queryKey: ["asset-prices", ticker, days],
    queryFn: () =>
      api.get(`/prices/${ticker}?days=${days}`).then((r) => r.data),
  });

  const chartData = prices.map((p) => ({
    label: fmtDateGlobal(p.date),
    close: p.close,
  }));

  const first = chartData[0]?.close;
  const last = chartData[chartData.length - 1]?.close;
  const periodChange =
    first && last ? (((last - first) / first) * 100).toFixed(1) : null;
  const high = prices.length ? Math.max(...prices.map((p) => p.close)) : null;
  const low = prices.length ? Math.min(...prices.map((p) => p.close)) : null;
  const isGain = last != null && first != null ? last >= first : true;
  const color = isGain ? "#10b981" : "#f43f5e";

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-slate-400 uppercase tracking-wide">
          Preço histórico
        </p>
        <div className="flex gap-1">
          {PRICE_WINDOWS.map((w) => (
            <button
              key={w.key}
              onClick={() => setWindow(w.key)}
              className={`px-2.5 py-1 text-xs rounded transition-colors ${
                window === w.key
                  ? "bg-sky-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {w.key === "1Y" ? "1A" : w.key}
            </button>
          ))}
        </div>
      </div>

      {chartData.length >= 2 ? (
        <>
          <ResponsiveContainer width="100%" height={200}>
            <AreaChart
              data={chartData}
              margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
            >
              <defs>
                <linearGradient id="priceGrad" x1="0" y1="0" x2="0" y2="1">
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
                width={60}
                domain={["auto", "auto"]}
              />
              <Tooltip
                contentStyle={CHART_TOOLTIP_STYLE}
                labelStyle={{ color: "#94a3b8", fontSize: 11 }}
                formatter={(value) =>
                  Number(value).toLocaleString("pt-BR", {
                    style: "currency",
                    currency: "BRL",
                  })
                }
              />
              {averageCost != null && (
                <ReferenceLine
                  y={averageCost}
                  stroke="#94a3b8"
                  strokeDasharray="4 3"
                  strokeWidth={1.5}
                  label={{
                    value: "PM",
                    position: "insideTopRight",
                    fill: "#94a3b8",
                    fontSize: 10,
                  }}
                />
              )}
              <Area
                type="monotone"
                dataKey="close"
                stroke={color}
                strokeWidth={2}
                fill="url(#priceGrad)"
                dot={false}
                name="Preço"
              />
            </AreaChart>
          </ResponsiveContainer>

          <div className="flex gap-4 text-xs">
            {periodChange != null && (
              <div>
                <p className="text-slate-500 mb-0.5">Variação período</p>
                <p
                  className={
                    Number(periodChange) >= 0
                      ? "font-medium text-emerald-400"
                      : "font-medium text-red-400"
                  }
                >
                  {Number(periodChange) > 0 ? "+" : ""}
                  {periodChange}%
                </p>
              </div>
            )}
            {high != null && (
              <div>
                <p className="text-slate-500 mb-0.5">Máxima</p>
                <p className="font-medium text-slate-200">
                  {high.toLocaleString("pt-BR", {
                    style: "currency",
                    currency: "BRL",
                  })}
                </p>
              </div>
            )}
            {low != null && (
              <div>
                <p className="text-slate-500 mb-0.5">Mínima</p>
                <p className="font-medium text-slate-200">
                  {low.toLocaleString("pt-BR", {
                    style: "currency",
                    currency: "BRL",
                  })}
                </p>
              </div>
            )}
          </div>
        </>
      ) : (
        <p className="text-slate-500 text-sm py-4 text-center">
          Sem dados de preço disponíveis
        </p>
      )}
    </div>
  );
}

// ─── page ─────────────────────────────────────────────────────────────────────

export default function AssetDetail() {
  const { ticker } = useParams<{ ticker: string }>();
  const navigate = useNavigate();
  const { activeAgent } = useView();

  const queryParams = activeAgent ? `?agent_id=${activeAgent.id}` : "";

  const { data, isLoading, isError } = useQuery<AssetHistory>({
    queryKey: ["asset-history", ticker, activeAgent?.id ?? null],
    queryFn: () =>
      api.get(`/assets/${ticker}/history${queryParams}`).then((r) => r.data),
    enabled: !!ticker,
  });

  if (isLoading) {
    return (
      <div className="max-w-2xl mx-auto px-6 py-6">
        <p className="text-slate-400">Carregando…</p>
      </div>
    );
  }
  if (isError || !data) {
    return (
      <div className="max-w-2xl mx-auto px-6 py-6">
        <p className="text-red-400">Ativo não encontrado.</p>
      </div>
    );
  }

  const { asset, current, steps } = data;
  const showOpLinks = !activeAgent;

  return (
    <div className="max-w-2xl mx-auto px-6 py-6 space-y-6">
      {/* header */}
      <div className="flex items-center gap-3">
        <button
          onClick={() => navigate(-1)}
          className="text-slate-400 hover:text-slate-200 transition-colors"
        >
          <ArrowLeft size={20} />
        </button>
        <div className="flex items-center gap-3">
          <span className="text-2xl font-bold">{asset.ticker}</span>
          {asset.name && (
            <span className="text-slate-400 text-sm">{asset.name}</span>
          )}
          <span
            className={`text-xs px-2 py-0.5 rounded-full ${TYPE_BADGE[asset.asset_type] ?? "bg-slate-700 text-slate-300"}`}
          >
            {asset.asset_type}
          </span>
          {activeAgent && (
            <span className="text-xs px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-400">
              {activeAgent.name}
            </span>
          )}
        </div>
      </div>

      {/* price chart */}
      <PriceChart
        ticker={asset.ticker}
        averageCost={current.quantity > 0 ? current.average_cost : undefined}
      />

      {/* current position */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
        <p className="text-slate-400 text-xs mb-3 uppercase tracking-wide">
          Posição atual
        </p>
        {current.quantity > 0 ? (
          <div className="grid grid-cols-3 gap-6">
            {[
              [
                "Quantidade",
                current.quantity.toLocaleString("pt-BR") + " ações",
              ],
              ["Preço médio", fmt6(current.average_cost)],
              ["Custo total", brl(current.total_cost)],
            ].map(([label, value]) => (
              <div key={label as string}>
                <p className="text-xs text-slate-500 mb-0.5">{label}</p>
                <p className="text-base font-semibold text-slate-100">
                  {value}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-slate-500 text-sm">Posição zerada</p>
        )}
      </div>

      {/* step-by-step history */}
      <div>
        <p className="text-slate-400 text-xs mb-3 uppercase tracking-wide">
          Histórico · {steps.length} evento{steps.length !== 1 ? "s" : ""}
        </p>
        {steps.length === 0 ? (
          <p className="text-slate-500 text-sm">Nenhum evento registrado.</p>
        ) : (
          <div className="space-y-3">
            {steps.map((step, i) => (
              <StepCard key={i} step={step} showOpLinks={showOpLinks} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
