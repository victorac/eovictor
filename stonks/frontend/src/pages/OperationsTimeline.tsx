import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ExternalLink,
  Link2,
  Link2Off,
  ChevronDown,
  ChevronUp,
  Download,
  Trash2,
  Square,
  CheckSquare,
  AlertTriangle,
  X,
} from "lucide-react";
import api from "../api/client";
import { t, brl, fmtDate } from "../lib/i18n";
import { CATEGORY_BADGE } from "../lib/badges";
import { downloadExcel } from "../lib/downloadExcel";
import { AddOperationForm } from "../components/AddOperationForm";
import { ImportButtons } from "../components/ImportButtons";
import { Spinner } from "../components/Spinner";
import type { Operation } from "../types/operation";
import type { AgentOperation } from "../types/agent";

// ── constants ─────────────────────────────────────────────────────────────────

const SOURCE_ICON: Record<string, React.ReactNode> = {
  BROKERAGE_NOTE: <ExternalLink size={11} className="inline -mt-0.5 mr-0.5" />,
  OPERATIONS_FILE: <ExternalLink size={11} className="inline -mt-0.5 mr-0.5" />,
  MANUAL: null,
};

// ── helpers ───────────────────────────────────────────────────────────────────

function groupByDate(ops: Operation[]): Map<string, Operation[]> {
  const map = new Map<string, Operation[]>();
  for (const op of ops) {
    if (!map.has(op.operation_date)) map.set(op.operation_date, []);
    map.get(op.operation_date)!.push(op);
  }
  return map;
}

function groupAgentOpsByDate(ops: AgentOperation[]): Map<string, AgentOperation[]> {
  const map = new Map<string, AgentOperation[]>();
  for (const op of ops) {
    if (!map.has(op.operation_date)) map.set(op.operation_date, []);
    map.get(op.operation_date)!.push(op);
  }
  return map;
}

function fuzzyFilterTicker(ops: Operation[], query: string): Operation[] {
  if (!query) return ops;
  const q = query.toUpperCase();
  const exact = ops.filter((op) => op.ticker === q);
  if (exact.length) return exact;
  const sub = ops.filter((op) => op.ticker.includes(q));
  if (sub.length) return sub;
  return ops.filter((op) => {
    let qi = 0;
    for (let ti = 0; ti < op.ticker.length && qi < q.length; ti++) {
      if (op.ticker[ti] === q[qi]) qi++;
    }
    return qi === q.length;
  });
}

function fuzzyFilterAgentTicker(ops: AgentOperation[], query: string): AgentOperation[] {
  if (!query) return ops;
  const q = query.toUpperCase();
  const exact = ops.filter((op) => op.ticker === q);
  if (exact.length) return exact;
  const sub = ops.filter((op) => op.ticker.includes(q));
  if (sub.length) return sub;
  return ops.filter((op) => {
    let qi = 0;
    for (let ti = 0; ti < op.ticker.length && qi < q.length; ti++) {
      if (op.ticker[ti] === q[qi]) qi++;
    }
    return qi === q.length;
  });
}

// ── sub-components ────────────────────────────────────────────────────────────

function SourceChip({ op }: { op: Operation }) {
  const label = t(`source.${op.source_type}`);
  if (op.source_type === "BROKERAGE_NOTE" && op.brokerage_note_id) {
    return (
      <Link
        to={`/notes/${op.brokerage_note_id}`}
        className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-sky-400 transition-colors"
      >
        {SOURCE_ICON[op.source_type]}
        {label}
      </Link>
    );
  }
  if (op.source_type === "OPERATIONS_FILE" && op.operations_file_id) {
    return (
      <Link
        to={`/operations-files/${op.operations_file_id}`}
        className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-sky-400 transition-colors"
      >
        {SOURCE_ICON[op.source_type]}
        {label}
      </Link>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs text-slate-600">
      {SOURCE_ICON[op.source_type] ?? null}
      {label}
    </span>
  );
}

function OperationCard({
  op,
  isNew,
  onUnlink,
  selected,
  onToggleSelect,
}: {
  op: Operation;
  isNew: boolean;
  onUnlink: (id: number) => void;
  selected: boolean;
  onToggleSelect: (id: number) => void;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div
      className={`bg-slate-900 border rounded-xl px-4 py-3 transition-all ${
        isNew
          ? "border-sky-500/50 shadow-sky-500/10 shadow-md"
          : op.warning
            ? "border-yellow-500/40"
            : op.linked_operation_id
              ? "border-slate-700/50"
              : "border-slate-800"
      }`}
    >
      <div className="flex items-center gap-3 flex-wrap">
        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full shrink-0 ${CATEGORY_BADGE[op.category] ?? "bg-slate-500/15 text-slate-400"}`}>
          {t(`category.${op.category}`)}
        </span>
        <Link to={`/assets/${op.ticker}`} className="font-semibold text-slate-100 hover:text-sky-400 transition-colors">
          {op.ticker}
        </Link>
        {op.related_asset_ticker && (
          <span className="text-xs text-slate-500">→ {op.related_asset_ticker}</span>
        )}
        {op.asset_name && (
          <span className="text-xs text-slate-500 truncate max-w-40">{op.asset_name}</span>
        )}
        <span className="flex-1" />
        {op.warning && (
          <span title={op.warning} className="text-yellow-500/80 flex items-center gap-1 text-xs">
            <AlertTriangle size={12} />
          </span>
        )}
        {op.total_value != null && (
          <span className="text-sm font-medium text-slate-200">{brl(op.total_value)}</span>
        )}
        <SourceChip op={op} />
        <Link to={`/operations/${op.id}`} className="text-slate-600 hover:text-sky-400 ml-1" title="Edit">
          <ExternalLink size={13} />
        </Link>
        <button onClick={() => setExpanded((e) => !e)} className="text-slate-600 hover:text-slate-400">
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
        <button
            onClick={() => onToggleSelect(op.id)}
            className={`transition-colors ${selected ? "text-red-400" : "text-slate-700 hover:text-slate-500"}`}
            title="Selecionar para excluir"
          >
            {selected ? <CheckSquare size={13} /> : <Square size={13} />}
          </button>
      </div>

      <div className="flex items-center gap-4 mt-1.5 text-xs text-slate-500 flex-wrap">
        <span>{op.quantity.toLocaleString("pt-BR")} un.</span>
        {op.unit_price != null && <span>× {brl(op.unit_price)}</span>}
        {op.ratio != null && <span className="text-slate-600">proporção {op.ratio}</span>}
        {op.value_transfer_pct != null && <span className="text-slate-600">{op.value_transfer_pct}% custo</span>}
        {op.market_type && <span className="text-slate-600">{t(`market.${op.market_type}`)}</span>}
        {op.linked_operation_id && (
          <span className="flex items-center gap-1 text-emerald-600">
            <Link2 size={10} /> {t("msg.linked")}
            <button onClick={() => onUnlink(op.id)} className="ml-1 text-slate-600 hover:text-red-400" title={t("action.unlink")}>
              <Link2Off size={10} />
            </button>
          </span>
        )}
        {op.warning && <span className="text-yellow-500/70 text-xs">{op.warning}</span>}
      </div>

      {expanded && (
        <div className="mt-3 pt-3 border-t border-slate-800 grid grid-cols-2 gap-x-8 gap-y-2 text-xs">
          <div>
            <p className="text-slate-500 mb-0.5">Direção</p>
            <p className="text-slate-300">{t(`direction.${op.direction}`)}</p>
          </div>
          {op.linked_operation_id && (
            <div>
              <p className="text-slate-500 mb-0.5">{t("msg.linked")}</p>
              <Link to={`/operations/${op.linked_operation_id}`} className="text-emerald-400 hover:text-emerald-300 transition-colors">
                Op. #{op.linked_operation_id}
              </Link>
            </div>
          )}
          {op.allocated_cost > 0 && (
            <div>
              <p className="text-slate-500 mb-0.5">{t("label.allocatedCost")}</p>
              <p className="text-slate-300">{brl(op.allocated_cost)}</p>
            </div>
          )}
          {op.net_value != null && (
            <div>
              <p className="text-slate-500 mb-0.5">{t("label.netValue")}</p>
              <p className="text-slate-300">{brl(op.net_value)}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AgentOperationRow({ op }: { op: AgentOperation }) {
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl px-4 py-3">
      <div className="flex items-center gap-3 flex-wrap">
        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full shrink-0 ${CATEGORY_BADGE[op.category] ?? "bg-slate-500/15 text-slate-400"}`}>
          {t(`category.${op.category}`)}
        </span>
        <Link to={`/assets/${op.ticker}`} className="font-semibold text-slate-100 hover:text-sky-400 transition-colors">
          {op.ticker}
        </Link>
        <span className="flex-1" />
        {op.total_value != null && (
          <span className="text-sm font-medium text-slate-200">{brl(op.total_value)}</span>
        )}
      </div>
      <div className="flex items-center gap-4 mt-1.5 text-xs text-slate-500">
        <span>{op.quantity.toLocaleString("pt-BR")} un.</span>
        {op.unit_price != null && <span>× {brl(op.unit_price)}</span>}
      </div>
    </div>
  );
}

function FilterBar({
  ticker,
  setTicker,
  categories,
  allCategories,
  setCategories,
  sources,
  setSources,
  showSources,
}: {
  ticker: string;
  setTicker: (v: string) => void;
  categories: string[];
  allCategories: string[];
  setCategories: (v: string[]) => void;
  sources: string[];
  setSources: (v: string[]) => void;
  showSources: boolean;
}) {
  function toggleCat(cat: string) {
    setCategories(categories.includes(cat) ? categories.filter((c) => c !== cat) : [...categories, cat]);
  }
  function toggleSrc(src: string) {
    setSources(sources.includes(src) ? sources.filter((s) => s !== src) : [...sources, src]);
  }

  return (
    <div className={`flex flex-col gap-3 w-full ${showSources ? "sm:grid sm:grid-cols-4 sm:items-start" : ""}`}>
      <input
        type="text"
        value={ticker}
        onChange={(e) => setTicker(e.target.value.toUpperCase())}
        placeholder="Filtrar por ticker…"
        className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-sky-500"
      />
      <div className={`flex flex-col gap-1 ${showSources ? "sm:col-span-3" : ""}`}>
        <div className="flex flex-wrap gap-1.5">
          {allCategories.map((cat) => (
            <button
              key={cat}
              onClick={() => toggleCat(cat)}
              className={`text-xs px-2 py-0.5 rounded-full border transition-colors ${
                categories.includes(cat)
                  ? "border-sky-500 text-sky-400 bg-sky-500/10"
                  : "border-slate-700 text-slate-500 hover:border-slate-500"
              }`}
            >
              {t(`category.${cat}`)}
            </button>
          ))}
        </div>
        {showSources && allCategories.length > 0 && <div className="h-0.5 rounded-4xl bg-slate-400/30 w-full mt-1" />}
        {showSources && (
          <div className="space-x-2">
            {(["BROKERAGE_NOTE", "OPERATIONS_FILE", "MANUAL"] as const).map((src) => (
              <button
                key={src}
                onClick={() => toggleSrc(src)}
                className={`text-xs px-2 py-0.5 rounded-full border transition-colors ${
                  sources.includes(src)
                    ? "border-emerald-500 text-emerald-400 bg-emerald-500/10"
                    : "border-slate-700 text-slate-500 hover:border-slate-500"
                }`}
              >
                {t(`source.${src}`)}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ── main component ────────────────────────────────────────────────────────────

export default function OperationsTimeline({ agentId }: { agentId?: number }) {
  const qc = useQueryClient();
  const [searchParams] = useSearchParams();
  const [newIds, setNewIds] = useState<Set<number>>(new Set());
  const [ticker, setTicker] = useState("");
  const [categories, setCategories] = useState<string[]>([]);
  const [sources, setSources] = useState<string[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [deleteAsk, setDeleteAsk] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);

  const highlightParam = searchParams.get("highlight");
  const highlightSet = highlightParam ? new Set(highlightParam.split(",").map(Number)) : newIds;

  // User operations queries
  const { data: allOperations = [] } = useQuery<Operation[]>({
    queryKey: ["operations", sources],
    queryFn: () => {
      const sp = new URLSearchParams();
      sources.forEach((s) => sp.append("source_type", s));
      return api.get(`/operations/?${sp.toString()}`).then((r) => r.data);
    },
    enabled: !agentId,
  });

  const { data: queriedOperations = [], isLoading: userOpsLoading } = useQuery<Operation[]>({
    queryKey: ["operations", categories, sources],
    queryFn: () => {
      const sp = new URLSearchParams();
      categories.forEach((c) => sp.append("category", c));
      sources.forEach((s) => sp.append("source_type", s));
      return api.get(`/operations/?${sp.toString()}`).then((r) => r.data);
    },
    enabled: !agentId,
  });

  // Agent operations queries
  const { data: allAgentOperations = [] } = useQuery<AgentOperation[]>({
    queryKey: ["agent-operations-all", agentId],
    queryFn: () => api.get(`/agents/${agentId}/operations`).then((r) => r.data),
    enabled: !!agentId,
  });

  const { data: queriedAgentOperations = [], isLoading: agentOpsLoading } = useQuery<AgentOperation[]>({
    queryKey: ["agent-operations", agentId, categories],
    queryFn: () => {
      const sp = new URLSearchParams();
      categories.forEach((c) => sp.append("category", c));
      return api.get(`/agents/${agentId}/operations?${sp.toString()}`).then((r) => r.data);
    },
    enabled: !!agentId,
  });

  const allCategories = useMemo(() => {
    const set = new Set<string>();
    if (agentId) {
      for (const op of allAgentOperations) set.add(op.category);
    } else {
      for (const op of allOperations) set.add(op.category);
    }
    return [...set];
  }, [agentId, allOperations, allAgentOperations]);

  const operations = fuzzyFilterTicker(queriedOperations, ticker);
  const agentOps = fuzzyFilterAgentTicker(queriedAgentOperations, ticker);
  const isLoading = agentId ? agentOpsLoading : userOpsLoading;

  const unlinkMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/operations/${id}/link`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["operations"] }),
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: (ids: number[]) => Promise.all(ids.map((id) => api.delete(`/operations/${id}`))),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["operations"] });
      qc.invalidateQueries({ queryKey: ["summary"] });
      qc.invalidateQueries({ queryKey: ["positions"] });
      setSelectedIds(new Set());
      setDeleteAsk(false);
    },
  });

  function toggleSelect(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleImported(ids: number[]) {
    setNewIds(new Set(ids));
    qc.invalidateQueries({ queryKey: ["operations"] });
    qc.invalidateQueries({ queryKey: ["summary"] });
    qc.invalidateQueries({ queryKey: ["positions"] });
  }

  // ── agent mode render ─────────────────────────────────────────────────────────

  if (agentId !== undefined) {
    const grouped = groupAgentOpsByDate(agentOps);
    const sortedDates = [...grouped.keys()].sort((a, b) => (a < b ? 1 : -1));

    return (
      <div className="overflow-y-auto" style={{ maxHeight: "calc(100vh - 11rem)" }}>
        {/* sticky toolbar */}
        <div className="sticky top-0 z-10 bg-slate-950 pb-4">
          <FilterBar
            ticker={ticker}
            setTicker={setTicker}
            categories={categories}
            allCategories={allCategories}
            setCategories={setCategories}
            sources={sources}
            setSources={setSources}
            showSources={false}
          />
        </div>

        {isLoading ? (
          <Spinner message={t("msg.loading")} />
        ) : agentOps.length === 0 ? (
          <p className="text-slate-500 text-sm py-8">{t("msg.noOperations")}</p>
        ) : (
          <div className="space-y-8 px-1 sm:px-4">
            {sortedDates.map((dateStr) => {
              const dayOps = grouped.get(dateStr)!;
              return (
                <div key={dateStr} className="flex gap-4">
                  <div className="w-16 sm:w-24 shrink-0 pt-2">
                    <p className="text-xs font-medium text-slate-400">{fmtDate(dateStr)}</p>
                  </div>
                  <div className="flex gap-3 flex-1 min-w-0">
                    <div className="flex flex-col items-center pt-3 gap-0">
                      <div className="w-2 h-2 rounded-full bg-slate-600 shrink-0" />
                      <div className="flex-1 w-px bg-slate-800" />
                    </div>
                    <div className="flex-1 space-y-2 pb-2 min-w-0">
                      {dayOps.map((op) => (
                        <AgentOperationRow key={op.id} op={op} />
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ── user mode render ──────────────────────────────────────────────────────────

  const grouped = groupByDate(operations);
  const sortedDates = [...grouped.keys()].sort((a, b) => (a < b ? 1 : -1));

  return (
    <div
      className="overflow-y-auto"
      style={{ maxHeight: "calc(100vh - 11rem)" }}
    >
      {/* sticky toolbar */}
      <div className="sticky top-0 z-10 bg-slate-950 pb-4 space-y-3">
        <div className="flex flex-col items-start justify-between gap-4 flex-wrap">
          <div className="flex items-center justify-between shrink-0 w-full flex-wrap gap-2">
            <ImportButtons
              onImported={handleImported}
              onAddClick={() => setShowAddForm((v) => !v)}
              showingAddForm={showAddForm}
            />
            <div className="flex items-center gap-2">
              {selectedIds.size > 0 && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400">
                    {selectedIds.size} selecionada(s)
                  </span>
                  {!deleteAsk ? (
                    <button
                      onClick={() => setDeleteAsk(true)}
                      className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600/30 text-red-400 border border-red-500/30 transition-colors"
                    >
                      <Trash2 size={13} /> Excluir
                    </button>
                  ) : (
                    <>
                      <span className="text-xs text-slate-400">Confirmar?</span>
                      <button
                        onClick={() =>
                          bulkDeleteMutation.mutate([...selectedIds])
                        }
                        disabled={bulkDeleteMutation.isPending}
                        className="text-xs px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white transition-colors disabled:opacity-50"
                      >
                        Excluir {selectedIds.size}
                      </button>
                      <button
                        onClick={() => setDeleteAsk(false)}
                        className="text-xs text-slate-500 hover:text-slate-300"
                      >
                        Cancelar
                      </button>
                    </>
                  )}
                  <button
                    onClick={() => {
                      setSelectedIds(new Set());
                      setDeleteAsk(false);
                    }}
                    className="text-slate-600 hover:text-slate-400"
                    title="Desmarcar todos"
                  >
                    <X size={13} />
                  </button>
                </div>
              )}
              <button
                onClick={() => {
                  const sp = new URLSearchParams();
                  if (ticker) sp.set("ticker", ticker);
                  categories.forEach((c) => sp.append("category", c));
                  sources.forEach((s) => sp.append("source_type", s));
                  const query = sp.toString();
                  downloadExcel(
                    `/operations/export${query ? `?${query}` : ""}`,
                    `operacoes_${new Date().toISOString().slice(0, 10)}.xlsx`,
                  );
                }}
                disabled={operations.length === 0}
                className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <Download size={13} />
                <span className="sm:hidden">Excel</span>
                <span className="hidden sm:inline">Exportar Excel</span>
              </button>
            </div>
          </div>
          {showAddForm && (
            <AddOperationForm
              onClose={() => setShowAddForm(false)}
              onCreated={(ids) => {
                setShowAddForm(false);
                handleImported(ids);
              }}
            />
          )}
          <div className="w-full">
            <FilterBar
              ticker={ticker}
              setTicker={setTicker}
              categories={categories}
              allCategories={allCategories}
              setCategories={setCategories}
              sources={sources}
              setSources={setSources}
              showSources={true}
            />
          </div>
        </div>
      </div>

      {/* timeline */}
      {isLoading ? (
        <Spinner message={t("msg.loading")} />
      ) : operations.length === 0 ? (
        <p className="text-slate-500 text-sm py-8">{t("msg.noOperations")}</p>
      ) : (
        <div className="space-y-8 px-1 sm:px-4">
          {sortedDates.map((dateStr) => {
            const dayOps = grouped.get(dateStr)!;
            return (
              <div key={dateStr} className="flex gap-4">
                <div className="w-16 sm:w-24 shrink-0 pt-2">
                  <p className="text-xs font-medium text-slate-400">
                    {fmtDate(dateStr)}
                  </p>
                </div>
                <div className="flex gap-3 flex-1 min-w-0">
                  <div className="flex flex-col items-center pt-3 gap-0">
                    <div className="w-2 h-2 rounded-full bg-slate-600 shrink-0" />
                    <div className="flex-1 w-px bg-slate-800" />
                  </div>
                  <div className="flex-1 space-y-2 pb-2 min-w-0">
                    {dayOps.map((op) => (
                      <OperationCard
                        key={op.id}
                        op={op}
                        isNew={highlightSet.has(op.id)}
                        selected={selectedIds.has(op.id)}
                        onToggleSelect={toggleSelect}
                        onUnlink={(id) => unlinkMutation.mutate(id)}
                      />
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
