import { useRef, useState } from "react";
import { Upload, Plus, Loader, X } from "lucide-react";
import axios from "axios";
import api from "../api/client";
import { t } from "../lib/i18n";

export function ImportButtons({
  onImported,
  onAddClick,
  showingAddForm,
}: {
  onImported: (ids: number[]) => void;
  onAddClick: () => void;
  showingAddForm: boolean;
}) {
  const noteRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleNote(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    setStatus(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await api.post("/notes/import", form);
      const ids: number[] = res.data.operation_ids ?? [];
      setStatus(`${ids.length} ${t("msg.importSuccess")}`);
      onImported(ids);
    } catch (err: unknown) {
      setStatus(
        axios.isAxiosError(err) ? err.response?.data?.detail : "Erro ao importar nota.",
      );
    } finally {
      setLoading(false);
      e.target.value = "";
    }
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    setStatus(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await api.post("/operations-files/import", form);
      const ids: number[] = res.data.operation_ids ?? [];
      setStatus(`${ids.length} ${t("msg.importSuccess")}`);
      onImported(ids);
    } catch (err: unknown) {
      setStatus(
        axios.isAxiosError(err) ? err.response?.data?.detail : "Erro ao importar arquivo.",
      );
    } finally {
      setLoading(false);
      e.target.value = "";
    }
  }

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <input ref={noteRef} type="file" accept=".pdf" className="hidden" onChange={handleNote} />
      <input ref={fileRef} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={handleFile} />

      <button
        onClick={() => noteRef.current?.click()}
        disabled={loading}
        title={t("action.importNote")}
        className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
      >
        <Upload size={13} />
        <span className="sm:hidden">Nota</span>
        <span className="hidden sm:inline">{t("action.importNote")}</span>
      </button>

      <button
        onClick={() => fileRef.current?.click()}
        disabled={loading}
        title={t("action.importFile")}
        className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
      >
        <Upload size={13} />
        <span className="sm:hidden">Arquivo</span>
        <span className="hidden sm:inline">{t("action.importFile")}</span>
      </button>

      <button
        onClick={onAddClick}
        title="Adicionar operação"
        className={`flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap ${
          showingAddForm
            ? "bg-sky-600 border-sky-600 text-white"
            : "bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700"
        }`}
      >
        <Plus size={13} />
        <span className="sm:hidden">Adicionar</span>
        <span className="hidden sm:inline">Adicionar operação</span>
      </button>

      {loading && <Loader size={14} className="animate-spin text-slate-400" />}

      {status && (
        <span className="text-xs text-emerald-400 flex items-center gap-1">
          {status}
          <button onClick={() => setStatus(null)} className="text-slate-500 hover:text-slate-300">
            <X size={12} />
          </button>
        </span>
      )}
    </div>
  );
}
