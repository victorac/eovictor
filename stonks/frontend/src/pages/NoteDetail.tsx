import { useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ExternalLink, ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import api from "../api/client";
import { t, brl, fmtDate } from "../lib/i18n";

interface ConsolidatedOp {
  ticker: string;
  asset_name: string | null;
  category: string;
  market_type: string | null;
  quantity: number;
  unit_price: number;
  gross_value: number;
  allocated_cost: number;
  individual_ids: number[];
}

interface RawOp {
  id: number;
  ticker: string;
  category: string;
  market_type: string | null;
  quantity: number;
  unit_price: number | null;
  total_value: number | null;
  allocated_cost: number;
}

interface NoteDetail {
  id: number;
  note_number: string | null;
  trade_date: string;
  broker: string;
  gross_value: number;
  clearing_fee: number;
  emolument: number;
  iss: number;
  other_fees: number;
  total_fees: number;
  operations: ConsolidatedOp[];
  raw_operations: RawOp[];
}

export default function NoteDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [showRaw, setShowRaw] = useState(false);
  const [deleteAsk, setDeleteAsk] = useState(false);

  const { data: note, isLoading, isError } = useQuery<NoteDetail>({
    queryKey: ["note", id],
    queryFn: () => api.get(`/notes/${id}`).then((r) => r.data),
    enabled: !!id,
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/notes/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["operations"] });
      qc.invalidateQueries({ queryKey: ["summary"] });
      qc.invalidateQueries({ queryKey: ["positions"] });
      navigate("/?tab=operations");
    },
  });

  if (isLoading)
    return (
      <div className="max-w-3xl mx-auto px-6 py-6">
        <p className="text-slate-400 text-sm">{t("msg.loading")}</p>
      </div>
    );
  if (isError || !note)
    return (
      <div className="max-w-3xl mx-auto px-6 py-6">
        <p className="text-red-400 text-sm">Nota não encontrada.</p>
      </div>
    );

  return (
    <div className="max-w-3xl mx-auto px-6 py-6 space-y-6">
      {/* header */}
      <div className="flex items-center gap-3">
        <button onClick={() => navigate(-1)} className="text-slate-400 hover:text-slate-200 transition-colors">
          <ArrowLeft size={20} />
        </button>
        <div>
          <h1 className="text-xl font-semibold">
            Nota {note.note_number ? `#${note.note_number}` : "—"}
          </h1>
          <p className="text-sm text-slate-400 mt-0.5">
            {note.broker} · {fmtDate(note.trade_date)}
          </p>
        </div>
      </div>

      {/* fees summary */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
        <p className="text-xs text-slate-400 mb-3 uppercase tracking-wide">Resumo financeiro</p>
        <div className="grid grid-cols-3 gap-x-10 gap-y-4 text-sm">
          {(
            [
              ["Valor bruto negociado", brl(note.gross_value)],
              [t("label.clearingFee"), brl(note.clearing_fee)],
              [t("label.emolument"), brl(note.emolument)],
              [t("label.iss"), brl(note.iss)],
              [t("label.otherFees"), brl(note.other_fees)],
              [t("label.totalFees"), brl(note.total_fees)],
            ] as [string, string][]
          ).map(([label, value]) => (
            <div key={label}>
              <p className="text-xs text-slate-500 mb-0.5">{label}</p>
              <p className="text-slate-200 font-medium">{value}</p>
            </div>
          ))}
        </div>
      </div>

      {/* consolidated operations */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 pt-4 pb-3 border-b border-slate-800 flex items-center justify-between">
          <p className="text-sm font-semibold">
            {note.operations.length} {note.operations.length === 1 ? "ativo" : "ativos"}
          </p>
          <button
            onClick={() => setShowRaw((v) => !v)}
            className="flex items-center gap-1 text-xs text-slate-500 hover:text-slate-300 transition-colors"
          >
            {showRaw ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            {showRaw ? "Ver consolidado" : "Ver individual"}
          </button>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-slate-400 border-b border-slate-800 text-xs">
              <th className="px-5 pb-3 pt-3 font-medium">{t("label.ticker")}</th>
              <th className="px-4 pb-3 pt-3 font-medium">C/V</th>
              <th className="px-4 pb-3 pt-3 font-medium">Mercado</th>
              <th className="px-4 pb-3 pt-3 font-medium text-right">{t("label.quantity")}</th>
              <th className="px-4 pb-3 pt-3 font-medium text-right">{t("label.unitPrice")}</th>
              <th className="px-4 pb-3 pt-3 font-medium text-right">Valor bruto</th>
              <th className="px-4 pb-3 pt-3 font-medium text-right">{t("label.allocatedCost")}</th>
              <th className="pb-3 pt-3 pr-4 w-8" />
            </tr>
          </thead>
          <tbody>
            {(showRaw ? note.raw_operations : note.operations).map((row, i) => {
              const isCons = !showRaw;
              const cons = isCons ? (row as ConsolidatedOp) : null;
              const raw = !isCons ? (row as RawOp) : null;
              const isBuy = (cons?.category ?? raw?.category) === "BUY";
              const ticker = cons?.ticker ?? raw?.ticker ?? "";
              const qty = cons?.quantity ?? raw?.quantity ?? 0;
              const price = cons?.unit_price ?? raw?.unit_price ?? null;
              const gross = cons?.gross_value ?? raw?.total_value ?? null;
              const alloc = cons?.allocated_cost ?? raw?.allocated_cost ?? 0;
              const mkt = cons?.market_type ?? raw?.market_type;
              const opId = raw?.id;

              return (
                <tr key={i} className="border-b border-slate-800/50 hover:bg-slate-800/30">
                  <td className="px-5 py-2.5">
                    <Link to={`/assets/${ticker}`} className="font-medium hover:text-sky-400 transition-colors">
                      {ticker}
                    </Link>
                  </td>
                  <td className={`px-4 py-2.5 font-medium ${isBuy ? "text-emerald-400" : "text-red-400"}`}>
                    {isBuy ? "C" : "V"}
                  </td>
                  <td className="px-4 py-2.5 text-slate-400 text-xs">
                    {mkt === "DAY_TRADE" ? "Day Trade" : "Swing"}
                  </td>
                  <td className="px-4 py-2.5 text-right">{qty.toLocaleString("pt-BR")}</td>
                  <td className="px-4 py-2.5 text-right">{price != null ? brl(price) : "—"}</td>
                  <td className="px-4 py-2.5 text-right">{gross != null ? brl(gross) : "—"}</td>
                  <td className="px-4 py-2.5 text-right text-slate-400">{brl(alloc)}</td>
                  <td className="py-2.5 pr-4 text-right">
                    {opId ? (
                      <Link to={`/operations/${opId}`} className="text-slate-600 hover:text-sky-400">
                        <ExternalLink size={13} />
                      </Link>
                    ) : cons && cons.individual_ids.length === 1 ? (
                      <Link to={`/operations/${cons.individual_ids[0]}`} className="text-slate-600 hover:text-sky-400">
                        <ExternalLink size={13} />
                      </Link>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* delete */}
      <div className="flex justify-end">
        {!deleteAsk ? (
          <button
            onClick={() => setDeleteAsk(true)}
            className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-red-400 transition-colors"
          >
            <Trash2 size={13} /> Excluir nota e operações
          </button>
        ) : (
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-400">
              Excluirá {note.raw_operations.length} operações. Confirmar?
            </span>
            <button
              onClick={() => deleteMutation.mutate()}
              disabled={deleteMutation.isPending}
              className="text-xs text-red-400 hover:text-red-300 font-medium"
            >
              Excluir
            </button>
            <button onClick={() => setDeleteAsk(false)} className="text-xs text-slate-500">
              Cancelar
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
