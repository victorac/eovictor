import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, X, Plus, Save, LogOut } from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import api from "../api/client";

interface Profile {
  full_name: string;
  cpf: string;
  account: string;
  address: string;
  extra: string[];
}

const EMPTY: Profile = { full_name: "", cpf: "", account: "", address: "", extra: [] };

const inp =
  "w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-500 placeholder:text-slate-600";

export default function Settings() {
  const { logout } = useAuth();
  const qc = useQueryClient();

  const { data: saved, isLoading } = useQuery<Profile>({
    queryKey: ["profile"],
    queryFn: () => api.get("/settings/profile").then((r) => r.data),
  });

  const [form, setForm] = useState<Profile | null>(null);
  const [newExtra, setNewExtra] = useState("");
  const [saved_, setSaved_] = useState(false);

  const profile = form ?? saved ?? EMPTY;

  function set<K extends keyof Profile>(k: K, v: Profile[K]) {
    setForm({ ...profile, [k]: v });
  }

  function addExtra() {
    const v = newExtra.trim();
    if (!v || profile.extra.includes(v)) return;
    set("extra", [...profile.extra, v]);
    setNewExtra("");
  }

  function removeExtra(i: number) {
    set("extra", profile.extra.filter((_, idx) => idx !== i));
  }

  const saveMut = useMutation({
    mutationFn: (p: Profile) => api.put("/settings/profile", p).then((r) => r.data),
    onSuccess: (data) => {
      qc.setQueryData(["profile"], data);
      setForm(null);
      setSaved_(true);
      setTimeout(() => setSaved_(false), 2500);
    },
  });

  if (isLoading) {
    return (
      <div className="max-w-2xl mx-auto px-6 py-6">
        <p className="text-slate-400 text-sm">Carregando…</p>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto px-6 py-6 space-y-6">
      {/* top bar */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link to="/" className="text-slate-400 hover:text-slate-200">
            <ArrowLeft size={18} />
          </Link>
          <span className="text-sky-400 font-semibold text-lg">Configurações</span>
        </div>
        <button
          onClick={logout}
          className="flex items-center gap-1.5 text-sm text-slate-400 hover:text-red-400 transition-colors"
        >
          <LogOut size={15} /> Sair
        </button>
      </div>

      {/* sensitive profile card */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-100">Dados privados para redação</h2>
          <p className="text-sm text-slate-500 mt-1">
            Estes valores são removidos do PDF antes de ser enviado à IA para análise.
          </p>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Nome completo</label>
            <input
              type="text"
              value={profile.full_name}
              onChange={(e) => set("full_name", e.target.value)}
              placeholder="João da Silva Pereira"
              className={inp}
            />
            <p className="text-xs text-slate-600 mt-1">
              Também redige variações sem acentos e nome abreviado (primeiro + último).
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">CPF</label>
              <input
                type="text"
                value={profile.cpf}
                onChange={(e) => set("cpf", e.target.value)}
                placeholder="123.456.789-00"
                className={inp}
              />
              <p className="text-xs text-slate-600 mt-1">
                Redige qualquer formato (com ou sem pontuação).
              </p>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">Conta</label>
              <input
                type="text"
                value={profile.account}
                onChange={(e) => set("account", e.target.value)}
                placeholder="0001/12345-6"
                className={inp}
              />
              <p className="text-xs text-slate-600 mt-1">
                Redige com separadores flexíveis.
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Endereço</label>
            <textarea
              value={profile.address}
              onChange={(e) => set("address", e.target.value)}
              rows={2}
              placeholder="Rua das Flores, 123, São Paulo – SP, 01310-100"
              className={`${inp} resize-none`}
            />
            <p className="text-xs text-slate-600 mt-1">
              Redige o endereço completo e o CEP separadamente.
            </p>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Outros valores a redigir</label>
            <div className="flex flex-wrap gap-2 mb-2">
              {profile.extra.map((v, i) => (
                <span
                  key={i}
                  className="flex items-center gap-1 bg-slate-800 border border-slate-700 text-sm text-slate-200 rounded-full px-3 py-0.5"
                >
                  {v}
                  <button
                    onClick={() => removeExtra(i)}
                    className="text-slate-500 hover:text-red-400 ml-0.5"
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newExtra}
                onChange={(e) => setNewExtra(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addExtra())}
                placeholder="email, telefone, etc."
                className={`${inp} flex-1`}
              />
              <button
                onClick={addExtra}
                disabled={!newExtra.trim()}
                className="flex items-center gap-1 bg-slate-700 hover:bg-slate-600 disabled:opacity-40 text-sm text-slate-200 px-3 py-2 rounded-lg"
              >
                <Plus size={14} /> Adicionar
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-4 pt-1">
          <button
            onClick={() => saveMut.mutate(profile)}
            disabled={saveMut.isPending}
            className="flex items-center gap-2 bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-sm font-medium px-5 py-2 rounded-lg transition-colors"
          >
            <Save size={14} />
            {saveMut.isPending ? "Salvando…" : "Salvar"}
          </button>
          {saved_ && <span className="text-sm text-emerald-400">Salvo!</span>}
          {saveMut.isError && <span className="text-sm text-red-400">Erro ao salvar</span>}
        </div>
      </div>
    </div>
  );
}
