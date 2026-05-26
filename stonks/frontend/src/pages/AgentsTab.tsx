import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Bot, Play, Pencil, Trash2, Plus, X, Loader } from "lucide-react";
import api from "../api/client";
import { brl, fmtDate } from "../lib/i18n";
import type { Agent } from "../types/agent";

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: "Ativo",
  PAUSED: "Pausado",
  RUNNING: "Executando",
  INITIALIZING: "Inicializando",
};

const STATUS_COLORS: Record<string, string> = {
  ACTIVE: "bg-emerald-900 text-emerald-300",
  PAUSED: "bg-slate-700 text-slate-300",
  RUNNING: "bg-sky-900 text-sky-300",
  INITIALIZING: "bg-yellow-900 text-yellow-300",
};

interface AgentFormData {
  name: string;
  description: string;
  objectives: string;
  initial_capital: number;
  status: string;
}

const EMPTY_FORM: AgentFormData = {
  name: "",
  description: "",
  objectives: "",
  initial_capital: 100000,
  status: "ACTIVE",
};

function AgentFormModal({
  agent,
  onClose,
}: {
  agent: Agent | null;
  onClose: () => void;
}) {
  const isNew = agent === null;
  const qc = useQueryClient();
  const [form, setForm] = useState<AgentFormData>(
    agent
      ? {
          name: agent.name,
          description: agent.description ?? "",
          objectives: agent.objectives,
          initial_capital: agent.initial_capital,
          status: agent.status,
        }
      : EMPTY_FORM,
  );

  const save = useMutation({
    mutationFn: () =>
      isNew
        ? api
            .post("/agents/", {
              name: form.name,
              description: form.description || null,
              objectives: form.objectives,
              initial_capital: form.initial_capital,
            })
            .then((r) => r.data)
        : api
            .patch(`/agents/${agent!.id}`, {
              name: form.name,
              description: form.description || null,
              objectives: form.objectives,
              status: form.status,
            })
            .then((r) => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["agents"] });
      onClose();
    },
  });

  function field(key: keyof AgentFormData, value: string | number) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-lg shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-700">
          <h2 className="text-sm font-semibold text-slate-100">
            {isNew ? "Novo agente" : "Editar agente"}
          </h2>
          <button
            onClick={onClose}
            className="text-slate-500 hover:text-slate-300 transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label className="block text-xs text-slate-400 mb-1">Nome</label>
            <input
              className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
              value={form.name}
              onChange={(e) => field("name", e.target.value)}
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">
              Descrição
            </label>
            <input
              className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
              value={form.description}
              onChange={(e) => field("description", e.target.value)}
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">
              Objetivos
            </label>
            <textarea
              rows={5}
              className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-500 resize-none"
              value={form.objectives}
              onChange={(e) => field("objectives", e.target.value)}
            />
          </div>

          {isNew && (
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Capital inicial (R$)
              </label>
              <input
                type="number"
                min={0}
                step={1000}
                className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
                value={form.initial_capital}
                onChange={(e) =>
                  field("initial_capital", parseFloat(e.target.value) || 0)
                }
              />
            </div>
          )}

          {!isNew && (
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Status
              </label>
              <select
                className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
                value={form.status}
                onChange={(e) => field("status", e.target.value)}
              >
                <option value="ACTIVE">Ativo</option>
                <option value="PAUSED">Pausado</option>
              </select>
            </div>
          )}

          {save.error && (
            <p className="text-xs text-red-400">
              {(save.error as Error).message}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 px-5 py-4 border-t border-slate-700">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm text-slate-400 hover:text-slate-200 transition-colors"
          >
            Cancelar
          </button>
          <button
            onClick={() => save.mutate()}
            disabled={
              save.isPending || !form.name.trim() || !form.objectives.trim()
            }
            className="px-4 py-2 text-sm font-medium bg-sky-600 hover:bg-sky-500 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg transition-colors"
          >
            {save.isPending ? "Salvando…" : "Salvar"}
          </button>
        </div>
      </div>
    </div>
  );
}

function DeleteConfirmModal({
  agent,
  onClose,
}: {
  agent: Agent;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const del = useMutation({
    mutationFn: () => api.delete(`/agents/${agent.id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["agents"] });
      onClose();
    },
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-sm shadow-2xl p-6 space-y-4">
        <h2 className="text-sm font-semibold text-slate-100">Excluir agente</h2>
        <p className="text-sm text-slate-400">
          Tem certeza que deseja excluir{" "}
          <span className="text-slate-200 font-medium">{agent.name}</span>?
          Todas as operações e histórico serão removidos.
        </p>
        {del.error && (
          <p className="text-xs text-red-400">{(del.error as Error).message}</p>
        )}
        <div className="flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm text-slate-400 hover:text-slate-200 transition-colors"
          >
            Cancelar
          </button>
          <button
            onClick={() => del.mutate()}
            disabled={del.isPending}
            className="px-4 py-2 text-sm font-medium bg-red-700 hover:bg-red-600 disabled:opacity-50 text-white rounded-lg transition-colors"
          >
            {del.isPending ? "Excluindo…" : "Excluir"}
          </button>
        </div>
      </div>
    </div>
  );
}

function AgentCard({ agent }: { agent: Agent }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [runFeedback, setRunFeedback] = useState<"idle" | "started" | "error">(
    "idle",
  );

  const run = useMutation({
    mutationFn: () => api.post(`/agents/${agent.id}/run`).then((r) => r.data),
    onSuccess: () => {
      setRunFeedback("started");
      qc.invalidateQueries({ queryKey: ["agents"] });
      setTimeout(() => setRunFeedback("idle"), 3000);
    },
    onError: () => {
      setRunFeedback("error");
      setTimeout(() => setRunFeedback("idle"), 3000);
    },
  });

  const canRun = agent.status === "ACTIVE" || agent.status === "PAUSED";
  const equity = agent.initial_capital - agent.cash_balance;
  const pnl = agent.cash_balance + equity - agent.initial_capital;

  return (
    <>
      <div className="bg-slate-800/60 border border-slate-700 rounded-xl p-5 space-y-4">
        {/* header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Bot size={16} className="text-sky-400 shrink-0" />
            <span className="font-medium text-slate-100 truncate text-sm">
              {agent.name}
            </span>
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${STATUS_COLORS[agent.status] ?? "bg-slate-700 text-slate-300"}`}
            >
              {STATUS_LABELS[agent.status] ?? agent.status}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => setEditing(true)}
              className="p-1.5 text-slate-500 hover:text-slate-200 transition-colors rounded"
              title="Editar"
            >
              <Pencil size={14} />
            </button>
            <button
              onClick={() => setDeleting(true)}
              className="p-1.5 text-slate-500 hover:text-red-400 transition-colors rounded"
              title="Excluir"
            >
              <Trash2 size={14} />
            </button>
          </div>
        </div>

        {/* description */}
        {agent.description && (
          <p className="text-xs text-slate-400">{agent.description}</p>
        )}

        {/* objectives */}
        <p className="text-xs text-slate-300">{agent.objectives}</p>

        {/* stats */}
        <div className="grid grid-cols-3 gap-3">
          <div>
            <p className="text-[10px] text-slate-500 uppercase tracking-wide">
              Capital inicial
            </p>
            <p className="text-sm font-medium text-slate-200 tabular-nums">
              {brl(agent.initial_capital)}
            </p>
          </div>
          <div>
            <p className="text-[10px] text-slate-500 uppercase tracking-wide">
              Caixa
            </p>
            <p className="text-sm font-medium text-slate-200 tabular-nums">
              {brl(agent.cash_balance)}
            </p>
          </div>
          <div>
            <p className="text-[10px] text-slate-500 uppercase tracking-wide">
              P&L (caixa)
            </p>
            <p
              className={`text-sm font-medium tabular-nums ${pnl >= 0 ? "text-emerald-400" : "text-red-400"}`}
            >
              {pnl >= 0 ? "+" : ""}
              {brl(pnl)}
            </p>
          </div>
        </div>

        {/* footer */}
        <div className="flex items-center justify-between pt-1 border-t border-slate-700">
          <p className="text-xs text-slate-500">
            {agent.last_run_at
              ? `Última execução: ${fmtDate(agent.last_run_at.slice(0, 10))}`
              : "Nunca executado"}
          </p>
          <button
            onClick={() => run.mutate()}
            disabled={run.isPending || !canRun || runFeedback === "started"}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-sky-700 hover:bg-sky-600 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg transition-colors"
          >
            {run.isPending ? (
              <Loader size={12} className="animate-spin" />
            ) : (
              <Play size={12} />
            )}
            {runFeedback === "started"
              ? "Iniciado!"
              : runFeedback === "error"
                ? "Erro"
                : "Rebalancear"}
          </button>
        </div>
      </div>

      {editing && (
        <AgentFormModal agent={agent} onClose={() => setEditing(false)} />
      )}
      {deleting && (
        <DeleteConfirmModal agent={agent} onClose={() => setDeleting(false)} />
      )}
    </>
  );
}

export default function AgentsTab() {
  const [creating, setCreating] = useState(false);

  const { data: agents = [], isLoading } = useQuery<Agent[]>({
    queryKey: ["agents"],
    queryFn: () => api.get("/agents/").then((r) => r.data),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-200">
          Agentes ({agents.length})
        </h2>
        <button
          onClick={() => setCreating(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-sky-700 hover:bg-sky-600 text-white rounded-lg transition-colors"
        >
          <Plus size={13} />
          Novo agente
        </button>
      </div>

      {isLoading && (
        <p className="text-sm text-slate-500">Carregando agentes…</p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {agents.map((a) => (
          <AgentCard key={a.id} agent={a} />
        ))}
      </div>

      {creating && (
        <AgentFormModal agent={null} onClose={() => setCreating(false)} />
      )}
    </div>
  );
}
