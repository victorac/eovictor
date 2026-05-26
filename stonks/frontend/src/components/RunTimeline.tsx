import { useState, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import MarkdownBody from "./MarkdownBody";
import { brl, fmtDate } from "../lib/i18n";
import { getWebReferences } from "../lib/webRefs";
import api from "../api/client";

export interface RunLog {
  id: number;
  agent_id: number;
  run_at: string;
  summary: string;
  operations_created: number;
  error: string | null;
  prompt: string | null;
  raw_response: string | null;
  model_used: string | null;
  total_input_tokens: number | null;
  total_output_tokens: number | null;
  realized_pnl: number | null;
}

interface RunOperation {
  ticker: string;
  asset_name: string;
  category: string;
  quantity: number;
  unit_price: number | null;
  total_value: number | null;
}

function RunOperations({
  agentId,
  runId,
  enabled,
}: {
  agentId: number;
  runId: number;
  enabled: boolean;
}) {
  const { data, isLoading } = useQuery<RunOperation[]>({
    queryKey: ["agent-run-ops", agentId, runId],
    queryFn: async () => {
      const res = await api.get(`/agents/${agentId}/runs/${runId}/operations`);
      return res.data;
    },
    enabled,
    staleTime: Infinity,
  });

  if (isLoading)
    return (
      <p className="text-xs text-slate-500 mt-2">Carregando operações...</p>
    );
  if (!data?.length) return null;

  return (
    <div className="mt-3 space-y-1.5">
      {data.map((op, i) => (
        <div key={i} className="flex items-center gap-2 text-xs flex-wrap">
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
              op.category === "BUY"
                ? "bg-emerald-900 text-emerald-300"
                : "bg-red-900 text-red-300"
            }`}
          >
            {op.category === "BUY" ? "Compra" : "Venda"}
          </span>
          <a
            href={`/assets/${op.ticker}`}
            className="font-mono font-medium text-sky-400 hover:text-sky-300 transition-colors"
          >
            {op.ticker}
          </a>
          <span className="text-slate-400 truncate">{op.asset_name}</span>
          <span className="ml-auto tabular-nums text-slate-300 whitespace-nowrap">
            {op.quantity} × {op.unit_price != null ? brl(op.unit_price) : "—"} ={" "}
            <span className="font-medium">
              {op.total_value != null ? brl(op.total_value) : "—"}
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}

interface Props {
  runLogs: RunLog[];
}

const MAX_REFS = 8;

export default function RunTimeline({ runLogs }: Props) {
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [showAllRefs, setShowAllRefs] = useState<Set<number>>(new Set());
  const toggle = useCallback((id: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);
  const toggleRefs = useCallback((id: number) => {
    setShowAllRefs((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  if (!runLogs.length) {
    return (
      <p className="text-sm text-slate-500">Nenhuma execução registrada.</p>
    );
  }

  return (
    <div>
      {runLogs.map((log, i) => {
        const isOpen = expanded.has(log.id);
        const isLast = i === runLogs.length - 1;
        const allRefs = isOpen ? getWebReferences(log.raw_response) : [];
        const refsExpanded = showAllRefs.has(log.id);
        const webRefs = refsExpanded ? allRefs : allRefs.slice(0, MAX_REFS);

        const dotCls = log.error
          ? "bg-red-400"
          : log.realized_pnl == null || log.operations_created === 0
            ? "bg-slate-600"
            : log.realized_pnl >= 0
              ? "bg-emerald-400"
              : "bg-red-400";

        const opsLabel = log.error
          ? "Erro na execução"
          : log.operations_created > 0
            ? `${log.operations_created} ${log.operations_created > 1 ? "operações" : "operação"} realizada${log.operations_created > 1 ? "s" : ""}`
            : "Nenhuma alteração na carteira";

        return (
          <div key={log.id} className="flex gap-4">
            {/* spine */}
            <div className="flex flex-col items-center shrink-0 w-3">
              <div
                className={`w-3 h-3 rounded-full mt-1.5 shrink-0 ring-2 ring-slate-900 ${dotCls}`}
              />
              {!isLast && (
                <div className="w-px flex-1 min-h-6 bg-slate-700 mt-1" />
              )}
            </div>

            {/* content */}
            <div className="flex-1 pb-6 min-w-0">
              {/* header row */}
              <div className="flex items-center justify-between gap-2 mb-1 flex-wrap">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-medium text-slate-200">
                    {fmtDate(log.run_at.slice(0, 10))}
                  </span>
                  <span
                    className={
                      log.error
                        ? "text-red-400"
                        : log.operations_created > 0
                          ? "text-emerald-400"
                          : "text-slate-500"
                    }
                  >
                    {opsLabel}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  {log.operations_created > 0 &&
                    log.realized_pnl != null &&
                    log.realized_pnl !== 0 && (
                      <span
                        className={`text-xs font-medium tabular-nums ${
                          log.realized_pnl >= 0
                            ? "text-emerald-400"
                            : "text-red-400"
                        }`}
                      >
                        {log.realized_pnl >= 0 ? "+" : ""}
                        {brl(log.realized_pnl)}
                      </span>
                    )}
                  {log.total_input_tokens != null && (
                    <span className="text-xs text-slate-500 tabular-nums">
                      {log.total_input_tokens.toLocaleString()} in /{" "}
                      {log.total_output_tokens?.toLocaleString()} out tokens
                    </span>
                  )}
                </div>
              </div>

              {/* body */}
              {log.error ? (
                <p className="text-xs text-red-400">{log.error}</p>
              ) : log.summary ? (
                <div>
                  <button
                    onClick={() => toggle(log.id)}
                    className="text-xs text-slate-500 hover:text-slate-300 transition-colors mb-1"
                  >
                    {isOpen ? "▲ Ocultar análise" : "▼ Ver análise do agente"}
                  </button>
                  {isOpen && (
                    <div className="mt-2 pl-3 border-l border-slate-700">
                      <MarkdownBody>{log.summary}</MarkdownBody>

                      {log.operations_created > 0 && (
                        <RunOperations
                          agentId={log.agent_id}
                          runId={log.id}
                          enabled={isOpen}
                        />
                      )}

                      {allRefs.length > 0 && (
                        <div className="mt-3">
                          <p className="text-xs font-medium text-slate-400 mb-1">
                            Fontes
                          </p>
                          <ul className="space-y-0.5">
                            {webRefs.map((ref, j) => (
                              <li key={j}>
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
                          {allRefs.length > MAX_REFS && (
                            <button
                              onClick={() => toggleRefs(log.id)}
                              className="mt-1 text-xs text-slate-500 hover:text-slate-300 transition-colors"
                            >
                              {refsExpanded
                                ? "Ver menos"
                                : `+${allRefs.length - MAX_REFS} mais`}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
