import { useState, useEffect, useRef } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Save, Trash2, AlertTriangle, Link2, Unlink, Search, X } from "lucide-react";
import api from "../api/client";
import { t, brl, fmtDate } from "../lib/i18n";

// ── types ─────────────────────────────────────────────────────────────────────

interface LinkedOpSummary {
  id: number;
  ticker: string;
  asset_name: string | null;
  operation_date: string;
  category: string;
  direction: string;
  quantity: number;
  source_type: string;
  brokerage_note_id: number | null;
  operations_file_id: number | null;
}

interface Operation {
  id: number;
  operation_date: string;
  ticker: string;
  asset_name: string | null;
  asset_type: string;
  category: string;
  direction: string;
  quantity: number;
  unit_price: number | null;
  total_value: number | null;
  net_value: number | null;
  source_type: string;
  market_type: string | null;
  allocated_cost: number;
  brokerage_note_id: number | null;
  brokerage_note_number: number | null;
  operations_file_id: number | null;
  linked_operation_id: number | null;
  linked_operation: LinkedOpSummary | null;
  reverse_linked_operation: LinkedOpSummary | null;
  related_asset_ticker: string | null;
  ratio: number | null;
  value_transfer_pct: number | null;
  warning: string | null;
}

const TRADE_CATS = new Set(["BUY", "SELL"]);
const CORPORATE_CATS = new Set([
  "BONIFICATION",
  "SPLIT",
  "SPINOFF",
  "MERGER",
  "FRACTIONAL_AUCTION",
]);
const CORPORATE_PAIR_CATS = new Set(["SPINOFF", "MERGER"]);

const ALL_CATEGORIES = [
  "BUY", "SELL", "DIVIDEND", "JCP", "INCOME", "REDEMPTION",
  "BONIFICATION", "SPLIT", "SPINOFF", "MERGER", "FRACTIONAL_AUCTION", "OTHER",
];

// ── LinkPicker ────────────────────────────────────────────────────────────────

interface LinkPickerProps {
  currentId: number;
  category: string;
  onLink: (otherId: number, currentIsSource: boolean) => void;
  onClose: () => void;
}

function LinkedOpRow({ op, label }: { op: LinkedOpSummary; label?: string }) {
  const dirLabel = op.direction === "DEBIT" ? "Origem" : "Destino";
  const source = op.source_type === "BROKERAGE_NOTE"
    ? `Nota #${op.brokerage_note_id}`
    : op.source_type === "OPERATIONS_FILE"
    ? `Arquivo #${op.operations_file_id}`
    : "Manual";
  return (
    <div className="text-sm">
      {label && <span className="text-xs text-slate-500 mr-1">{label}</span>}
      <Link
        to={`/operations/${op.id}`}
        className="text-sky-400 hover:text-sky-300 font-medium transition-colors"
      >
        #{op.id}
      </Link>
      <span className="text-slate-300 ml-1">
        {op.ticker} · {t(`category.${op.category}`)} · {fmtDate(op.operation_date)} ·{" "}
        <span className={op.direction === "DEBIT" ? "text-orange-400" : "text-emerald-400"}>
          {dirLabel}
        </span>{" "}
        · {op.quantity.toLocaleString("pt-BR")} qtd
      </span>
      <span className="text-slate-600 ml-1 text-xs">{source}</span>
    </div>
  );
}

function LinkPicker({ currentId, category, onLink, onClose }: LinkPickerProps) {
  const [ticker, setTicker] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // When linking corporate events, show both SPINOFF and MERGER — B3 sometimes assigns
  // different labels to each side of the same event (e.g. ITUB4=Cisão, XPBR31=Incorporação).
  const searchCategories = CORPORATE_PAIR_CATS.has(category)
    ? Array.from(CORPORATE_PAIR_CATS)
    : [category];

  const { data: results = [], isFetching } = useQuery<Operation[]>({
    queryKey: ["operations-search", searchCategories, ticker],
    queryFn: () =>
      api
        .get("/operations/", {
          params: {
            category: searchCategories,
            ...(ticker.trim() ? { ticker: ticker.trim().toUpperCase() } : {}),
          },
        })
        .then((r) => r.data),
    enabled: true,
  });

  const filtered = results.filter((o) => o.id !== currentId);

  return (
    <div className="mt-2 bg-slate-800 border border-slate-700 rounded-lg overflow-hidden">
      {/* search input */}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-700">
        <Search size={14} className="text-slate-500 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={ticker}
          onChange={(e) => setTicker(e.target.value)}
          placeholder="Filtrar por ticker…"
          className="flex-1 bg-transparent text-sm text-slate-200 placeholder:text-slate-600 outline-none"
        />
        <button onClick={onClose} className="text-slate-500 hover:text-slate-300">
          <X size={14} />
        </button>
      </div>

      {/* results */}
      <div className="max-h-72 overflow-y-auto divide-y divide-slate-700/50">
        {isFetching && filtered.length === 0 && (
          <p className="px-3 py-3 text-xs text-slate-500">Buscando…</p>
        )}
        {!isFetching && filtered.length === 0 && (
          <p className="px-3 py-3 text-xs text-slate-500">Nenhuma operação encontrada.</p>
        )}
        {filtered.map((o) => {
          const dirLabel = o.direction === "DEBIT" ? "Origem" : "Destino";
          const source =
            o.source_type === "BROKERAGE_NOTE"
              ? `Nota #${o.brokerage_note_id}`
              : o.source_type === "OPERATIONS_FILE"
              ? `Arquivo #${o.operations_file_id}`
              : "Manual";
          return (
            <div key={o.id} className="px-3 py-2.5 hover:bg-slate-700/50">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-slate-200 text-sm font-medium">{o.ticker}</span>
                  <span className="text-slate-400 text-xs ml-2">
                    {fmtDate(o.operation_date)} ·{" "}
                    <span className={o.direction === "DEBIT" ? "text-orange-400" : "text-emerald-400"}>
                      {dirLabel}
                    </span>{" "}
                    · {o.quantity.toLocaleString("pt-BR")} qtd
                    {o.linked_operation_id && (
                      <span className="ml-1 text-slate-600">(já vinculada)</span>
                    )}
                  </span>
                  <span className="block text-xs text-slate-600">{source}</span>
                </div>
                {/* link buttons */}
                <div className="flex flex-col gap-1 shrink-0">
                  <button
                    onClick={() => onLink(o.id, true)}
                    className="text-xs px-2 py-0.5 rounded bg-orange-500/20 hover:bg-orange-500/30 text-orange-300 transition-colors whitespace-nowrap"
                    title="Esta operação cede custo (ativo cedente / incorporada)"
                  >
                    Esta cede custo
                  </button>
                  <button
                    onClick={() => onLink(o.id, false)}
                    className="text-xs px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 transition-colors whitespace-nowrap"
                    title="Esta operação recebe ações (ativo resultante / incorporadora)"
                  >
                    Esta recebe ações
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── component ─────────────────────────────────────────────────────────────────

export default function OperationDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const {
    data: op,
    isLoading,
    isError,
  } = useQuery<Operation>({
    queryKey: ["operation", id],
    queryFn: () => api.get(`/operations/${id}`).then((r) => r.data),
    enabled: !!id,
  });

  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<Partial<Operation>>({});
  const [deleteAsk, setDeleteAsk] = useState(false);
  const [linkPickerOpen, setLinkPickerOpen] = useState(false);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["operation", id] });
    qc.invalidateQueries({ queryKey: ["operations"] });
    qc.invalidateQueries({ queryKey: ["summary"] });
    qc.invalidateQueries({ queryKey: ["positions"] });
  };

  const updateMutation = useMutation({
    mutationFn: (body: Partial<Operation>) => api.patch(`/operations/${id}`, body),
    onSuccess: () => { invalidate(); setEditing(false); },
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/operations/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["operations"] });
      qc.invalidateQueries({ queryKey: ["summary"] });
      qc.invalidateQueries({ queryKey: ["positions"] });
      navigate(-1);
    },
  });

  const linkMutation = useMutation({
    mutationFn: ({ otherId, currentIsSource }: { otherId: number; currentIsSource: boolean }) =>
      api.post(`/operations/${id}/link`, {
        other_id: otherId,
        current_is_source: currentIsSource,
      }),
    onSuccess: () => { invalidate(); setLinkPickerOpen(false); },
  });

  const unlinkMutation = useMutation({
    mutationFn: () => api.delete(`/operations/${id}/link`),
    onSuccess: () => invalidate(),
  });

  if (isLoading)
    return (
      <div className="max-w-xl mx-auto px-6 py-6">
        <p className="text-slate-400 text-sm">{t("msg.loading")}</p>
      </div>
    );
  if (isError || !op)
    return (
      <div className="max-w-xl mx-auto px-6 py-6">
        <p className="text-red-400 text-sm">Operação não encontrada.</p>
      </div>
    );

  const isTrade = TRADE_CATS.has(op.category);
  const isCorporate = CORPORATE_CATS.has(op.category);
  const isCorporatePair = CORPORATE_PAIR_CATS.has(op.category);

  // The effective linked op: either linked_operation (target→source) or reverse_linked_operation (source←target)
  const linkedOp = op.linked_operation ?? op.reverse_linked_operation;
  const isLinked = linkedOp != null;

  function startEdit() {
    setForm({
      ticker: op?.ticker,
      operation_date: op!.operation_date,
      category: op!.category,
      direction: op!.direction,
      quantity: op!.quantity,
      unit_price: op!.unit_price ?? undefined,
      total_value: op!.total_value ?? undefined,
      market_type: op!.market_type ?? undefined,
      allocated_cost: op!.allocated_cost,
      ratio: op!.ratio ?? undefined,
      value_transfer_pct: op!.value_transfer_pct ?? undefined,
    });
    setEditing(true);
  }

  function handleSave() {
    updateMutation.mutate(form);
  }

  function updatePriceFields(patch: Partial<Operation>) {
    const merged = { ...form, ...patch };
    const qty = merged.quantity ?? 0;
    const price = merged.unit_price ?? 0;
    const hasPrice = merged.unit_price != null;
    merged.total_value = hasPrice ? qty * price : undefined;
    setForm(merged);
  }

  const f = <T,>(key: keyof Operation): T =>
    editing ? (form[key] as T) : (op[key] as T);

  const inp = "bg-slate-800 border border-slate-700 rounded px-2 py-1 text-slate-200 text-sm";

  return (
    <div className="max-w-xl mx-auto px-6 py-6 space-y-6">
      {/* header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate(-1)}
            className="text-slate-400 hover:text-slate-200 transition-colors"
          >
            <ArrowLeft size={20} />
          </button>
          <div>
            <h1 className="text-xl font-semibold flex items-center gap-2">
              {t(`category.${op.category}`)} · {op.ticker}
              {op.warning && (
                <span
                  title={op.warning}
                  className="text-yellow-500 flex items-center gap-1 text-sm font-normal"
                >
                  <AlertTriangle size={14} />
                </span>
              )}
            </h1>
            <p className="text-sm text-slate-400 mt-0.5">
              {t(`source.${op.source_type}`)}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {!editing && (
            <button
              onClick={startEdit}
              className="text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors"
            >
              {t("action.edit")}
            </button>
          )}
          {editing && (
            <>
              <button
                onClick={handleSave}
                disabled={updateMutation.isPending}
                className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white transition-colors disabled:opacity-50"
              >
                <Save size={12} /> {t("action.save")}
              </button>
              <button
                onClick={() => setEditing(false)}
                className="text-xs px-3 py-1.5 rounded-lg bg-slate-800 text-slate-400 border border-slate-700"
              >
                {t("action.cancel")}
              </button>
            </>
          )}
        </div>
      </div>

      {/* warning banner */}
      {op.warning && (
        <div className="flex items-start gap-2 bg-yellow-500/10 border border-yellow-500/30 rounded-lg px-4 py-3 text-sm text-yellow-400">
          <AlertTriangle size={15} className="shrink-0 mt-0.5" />
          <span className="flex-1">{op.warning}</span>
          {!editing && (
            <button
              onClick={startEdit}
              className="shrink-0 text-xs px-2.5 py-1 rounded bg-yellow-500/20 hover:bg-yellow-500/30 text-yellow-300 transition-colors"
            >
              Corrigir
            </button>
          )}
        </div>
      )}

      {/* card */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="grid grid-cols-2 gap-x-10 gap-y-5 text-sm">
          {/* ticker */}
          <div>
            <p className="text-xs text-slate-500 mb-1">{t("label.ticker")}</p>
            {editing ? (
              <input
                type="text"
                value={f<string>("ticker")}
                onChange={(e) => setForm({ ...form, ticker: e.target.value })}
                className={inp}
              />
            ) : (
              <p className="text-slate-200 font-medium">{op.ticker}</p>
            )}
          </div>

          {/* date */}
          <div>
            <p className="text-xs text-slate-500 mb-1">{t("label.date")}</p>
            {editing ? (
              <input
                type="date"
                value={f<string>("operation_date")}
                onChange={(e) => setForm({ ...form, operation_date: e.target.value })}
                className={inp}
              />
            ) : (
              <p className="text-slate-200 font-medium">{fmtDate(op.operation_date)}</p>
            )}
          </div>

          {/* category */}
          <div>
            <p className="text-xs text-slate-500 mb-1">Categoria</p>
            {editing ? (
              <select
                value={f<string>("category")}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className={inp}
              >
                {ALL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {t(`category.${c}`)}
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-slate-200 font-medium">{t(`category.${op.category}`)}</p>
            )}
          </div>

          {/* direction */}
          <div>
            <p className="text-xs text-slate-500 mb-1">Direção</p>
            {editing ? (
              <select
                value={f<string>("direction")}
                onChange={(e) => setForm({ ...form, direction: e.target.value })}
                className={inp}
              >
                <option value="CREDIT">{t("direction.CREDIT")}</option>
                <option value="DEBIT">{t("direction.DEBIT")}</option>
              </select>
            ) : (
              <p className={`font-medium ${op.direction === "DEBIT" ? "text-orange-400" : "text-emerald-400"}`}>
                {t(`direction.${op.direction}`)}
                {isCorporatePair && (
                  <span className="text-slate-500 font-normal ml-1 text-xs">
                    ({op.direction === "DEBIT" ? "Origem" : "Destino"})
                  </span>
                )}
              </p>
            )}
          </div>

          {/* quantity */}
          <div>
            <p className="text-xs text-slate-500 mb-1">{t("label.quantity")}</p>
            {editing ? (
              <input
                type="number"
                step="0.000001"
                value={f<number>("quantity")}
                onChange={(e) => updatePriceFields({ quantity: parseFloat(e.target.value) })}
                className={`${inp} w-32`}
              />
            ) : (
              <p className="text-slate-200 font-medium">
                {op.quantity.toLocaleString("pt-BR")}
              </p>
            )}
          </div>

          {/* unit price — trades and BONIFICATION (cost per share must be entered) */}
          {(!isCorporate || op.category === "BONIFICATION") && (
            <div>
              <p className="text-xs text-slate-500 mb-1">{t("label.unitPrice")}</p>
              {editing ? (
                <input
                  type="number"
                  step="0.000001"
                  value={f<number | undefined>("unit_price") ?? ""}
                  onChange={(e) =>
                    updatePriceFields({ unit_price: e.target.value ? parseFloat(e.target.value) : undefined })
                  }
                  className={`${inp} w-32`}
                />
              ) : (
                <p className="text-slate-200 font-medium">
                  {op.unit_price != null ? brl(op.unit_price) : "—"}
                </p>
              )}
            </div>
          )}

          {/* total value — derived from quantity × unit_price, read-only in edit mode */}
          <div>
            <p className="text-xs text-slate-500 mb-1">{t("label.totalValue")}</p>
            {editing ? (
              <p className="text-slate-400 font-medium py-1">
                {form.total_value != null ? brl(form.total_value) : "—"}
              </p>
            ) : (
              <p className="text-slate-200 font-medium">
                {op.total_value != null ? brl(op.total_value) : "—"}
              </p>
            )}
          </div>

          {/* trade-specific fields */}
          {isTrade && (
            <>
              <div>
                <p className="text-xs text-slate-500 mb-1">Mercado</p>
                {editing ? (
                  <select
                    value={f<string | undefined>("market_type") ?? "SWING"}
                    onChange={(e) => setForm({ ...form, market_type: e.target.value })}
                    className={inp}
                  >
                    <option value="SWING">{t("market.SWING")}</option>
                    <option value="DAY_TRADE">{t("market.DAY_TRADE")}</option>
                  </select>
                ) : (
                  <p className="text-slate-200 font-medium">
                    {op.market_type ? t(`market.${op.market_type}`) : "—"}
                  </p>
                )}
              </div>
              <div>
                <p className="text-xs text-slate-500 mb-1">{t("label.allocatedCost")}</p>
                {editing && !op.brokerage_note_id ? (
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.allocated_cost ?? 0}
                    onChange={(e) => setForm({ ...form, allocated_cost: parseFloat(e.target.value) || 0 })}
                    className={`${inp} w-32`}
                  />
                ) : (
                  <p className={editing ? "text-slate-400 font-medium py-1" : "text-slate-200 font-medium"}>
                    {brl(editing ? (form.allocated_cost ?? 0) : op.allocated_cost)}
                  </p>
                )}
              </div>
              {op.net_value != null && (
                <div>
                  <p className="text-xs text-slate-500 mb-1">{t("label.netValue")}</p>
                  <p className="text-slate-200 font-medium">{brl(op.net_value)}</p>
                </div>
              )}
            </>
          )}

          {/* corporate pair fields (SPINOFF / MERGER) */}
          {isCorporatePair && (
            <>
              <div>
                <p className="text-xs text-slate-500 mb-1">{t("label.relatedAsset")}</p>
                {op.related_asset_ticker ? (
                  <Link
                    to={`/assets/${op.related_asset_ticker}`}
                    className="text-sky-400 hover:text-sky-300 font-medium transition-colors"
                  >
                    {op.related_asset_ticker}
                  </Link>
                ) : (
                  <p className="text-slate-500">—</p>
                )}
              </div>

              <div>
                <p className="text-xs text-slate-500 mb-1">{t("label.ratio")}</p>
                {editing ? (
                  <input
                    type="number"
                    step="0.000001"
                    value={f<number | undefined>("ratio") ?? ""}
                    onChange={(e) =>
                      setForm({ ...form, ratio: e.target.value ? parseFloat(e.target.value) : undefined })
                    }
                    className={`${inp} w-32`}
                  />
                ) : (
                  <p className="text-slate-200 font-medium">
                    {op.ratio != null ? op.ratio : "—"}
                  </p>
                )}
              </div>

              {op.category === "SPINOFF" && (
                <div>
                  <p className="text-xs text-slate-500 mb-1">{t("label.valueTransferPct")}</p>
                  {editing ? (
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        step="0.0001"
                        min="0"
                        max="100"
                        value={f<number | undefined>("value_transfer_pct") ?? ""}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            value_transfer_pct: e.target.value ? parseFloat(e.target.value) : undefined,
                          })
                        }
                        className={`${inp} w-24`}
                      />
                      <span className="text-slate-400 text-sm">%</span>
                    </div>
                  ) : (
                    <p className="text-slate-200 font-medium">
                      {op.value_transfer_pct != null ? `${op.value_transfer_pct}%` : "—"}
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          {/* ratio for BONIFICATION / SPLIT */}
          {(op.category === "BONIFICATION" || op.category === "SPLIT") && (
            <div>
              <p className="text-xs text-slate-500 mb-1">{t("label.ratio")}</p>
              {editing ? (
                <input
                  type="number"
                  step="0.000001"
                  value={f<number | undefined>("ratio") ?? ""}
                  onChange={(e) =>
                    setForm({ ...form, ratio: e.target.value ? parseFloat(e.target.value) : undefined })
                  }
                  className={`${inp} w-32`}
                />
              ) : (
                <p className="text-slate-200 font-medium">
                  {op.ratio != null ? op.ratio : "—"}
                </p>
              )}
            </div>
          )}

          {/* source links */}
          {op.brokerage_note_id && (
            <div>
              <p className="text-xs text-slate-500 mb-1">{t("label.brokerageNote")}</p>
              <Link
                to={`/notes/${op.brokerage_note_id}`}
                className="text-sky-400 hover:text-sky-300 font-medium transition-colors"
              >
                {op.brokerage_note_number}
              </Link>
            </div>
          )}
          {op.operations_file_id && (
            <div>
              <p className="text-xs text-slate-500 mb-1">{t("source.OPERATIONS_FILE")}</p>
              <Link
                to={`/operations-files/${op.operations_file_id}`}
                className="text-sky-400 hover:text-sky-300 font-medium transition-colors"
              >
                Arquivo #{op.operations_file_id}
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* linked operation — separate card for SPINOFF/MERGER */}
      {isCorporatePair && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium text-slate-300 flex items-center gap-1.5">
              <Link2 size={14} className="text-slate-500" />
              Operação vinculada
            </p>
            <div className="flex items-center gap-2">
              {isLinked && (
                <button
                  onClick={() => unlinkMutation.mutate()}
                  disabled={unlinkMutation.isPending}
                  className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-red-500/20 text-slate-400 hover:text-red-400 border border-slate-700 transition-colors disabled:opacity-50"
                >
                  <Unlink size={11} /> Desvincular
                </button>
              )}
              {!linkPickerOpen && (
                <button
                  onClick={() => setLinkPickerOpen(true)}
                  className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-sky-600/20 hover:bg-sky-600/30 text-sky-400 border border-sky-600/30 transition-colors"
                >
                  <Link2 size={11} /> {isLinked ? "Alterar vínculo" : "Vincular"}
                </button>
              )}
            </div>
          </div>

          {/* linked op info */}
          {linkedOp ? (
            <LinkedOpRow
              op={linkedOp}
              label={op.linked_operation ? undefined : "vinculada por"}
            />
          ) : (
            !linkPickerOpen && (
              <p className="text-sm text-slate-600">Nenhuma operação vinculada.</p>
            )
          )}

          {/* search picker */}
          {linkPickerOpen && (
            <LinkPicker
              currentId={Number(id)}
              category={op.category}
              onLink={(otherId, currentIsSource) =>
                linkMutation.mutate({ otherId, currentIsSource })
              }
              onClose={() => setLinkPickerOpen(false)}
            />
          )}

          {linkMutation.isError && (
            <p className="text-xs text-red-400">
              Erro ao vincular. Verifique as direções das operações.
            </p>
          )}
        </div>
      )}

      {/* delete */}
      <div className="flex justify-end">
          {!deleteAsk ? (
            <button
              onClick={() => setDeleteAsk(true)}
              className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-red-400 transition-colors"
            >
              <Trash2 size={13} /> Excluir operação
            </button>
          ) : (
            <div className="flex items-center gap-3">
              <span className="text-xs text-slate-400">Confirmar exclusão?</span>
              <button
                onClick={() => deleteMutation.mutate()}
                disabled={deleteMutation.isPending}
                className="text-xs text-red-400 hover:text-red-300 font-medium"
              >
                Excluir
              </button>
              <button
                onClick={() => setDeleteAsk(false)}
                className="text-xs text-slate-500"
              >
                Cancelar
              </button>
            </div>
          )}
        </div>
    </div>
  );
}
