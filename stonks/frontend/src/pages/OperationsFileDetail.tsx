import { useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ExternalLink, Trash2, Link2 } from "lucide-react";
import api from "../api/client";
import { t, brl, fmtDate } from "../lib/i18n";

interface FileOperation {
  id: number;
  operation_date: string;
  ticker: string;
  category: string;
  direction: string;
  quantity: number;
  unit_price: number | null;
  total_value: number | null;
  linked_operation_id: number | null;
}

interface OpsFileDetail {
  id: number;
  original_filename: string;
  uploaded_at: string;
  operation_count: number;
  institution: string | null;
  operations: FileOperation[];
}

export default function OperationsFileDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [deleteAsk, setDeleteAsk] = useState(false);

  const { data: file, isLoading, isError } = useQuery<OpsFileDetail>({
    queryKey: ["operations-file", id],
    queryFn: () => api.get(`/operations-files/${id}`).then((r) => r.data),
    enabled: !!id,
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/operations-files/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["operations"] });
      qc.invalidateQueries({ queryKey: ["summary"] });
      qc.invalidateQueries({ queryKey: ["positions"] });
      navigate(-1);
    },
  });

  if (isLoading)
    return (
      <div className="max-w-5xl mx-auto px-6 py-6">
        <p className="text-slate-400 text-sm">{t("msg.loading")}</p>
      </div>
    );
  if (isError || !file)
    return (
      <div className="max-w-5xl mx-auto px-6 py-6">
        <p className="text-red-400 text-sm">Arquivo não encontrado.</p>
      </div>
    );

  return (
    <div className="max-w-5xl mx-auto px-6 py-6 space-y-6">
      {/* header */}
      <div className="flex items-center gap-3">
        <button onClick={() => navigate(-1)} className="text-slate-400 hover:text-slate-200 transition-colors">
          <ArrowLeft size={20} />
        </button>
        <div>
          <h1 className="text-xl font-semibold">{file.original_filename}</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            {file.institution ?? t("source.OPERATIONS_FILE")} ·{" "}
            {new Date(file.uploaded_at).toLocaleDateString("pt-BR")} ·{" "}
            {file.operation_count} {t("label.operations")}
          </p>
        </div>
      </div>

      {/* operations table */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 pt-4 pb-3 border-b border-slate-800">
          <p className="text-sm font-semibold">{file.operations.length} {t("label.operations")}</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-400 border-b border-slate-800 text-xs">
                <th className="px-4 pb-3 pt-3 font-medium">{t("label.date")}</th>
                <th className="px-4 pb-3 pt-3 font-medium">{t("label.ticker")}</th>
                <th className="px-4 pb-3 pt-3 font-medium">Categoria</th>
                <th className="px-4 pb-3 pt-3 font-medium text-right">{t("label.quantity")}</th>
                <th className="px-4 pb-3 pt-3 font-medium text-right">{t("label.unitPrice")}</th>
                <th className="px-4 pb-3 pt-3 font-medium text-right">{t("label.totalValue")}</th>
                <th className="px-4 pb-3 pt-3 font-medium text-center">Vínculo</th>
                <th className="pb-3 pt-3 pr-4 w-8" />
              </tr>
            </thead>
            <tbody>
              {file.operations.map((op) => (
                <tr key={op.id} className="border-b border-slate-800/50 hover:bg-slate-800/30">
                  <td className="px-4 py-2.5 text-slate-400 text-xs">{fmtDate(op.operation_date)}</td>
                  <td className="px-4 py-2.5">
                    <Link to={`/assets/${op.ticker}`} className="font-medium hover:text-sky-400 transition-colors">
                      {op.ticker}
                    </Link>
                  </td>
                  <td className="px-4 py-2.5 text-slate-300 text-xs">{t(`category.${op.category}`)}</td>
                  <td className="px-4 py-2.5 text-right">{op.quantity.toLocaleString("pt-BR")}</td>
                  <td className="px-4 py-2.5 text-right text-slate-400">
                    {op.unit_price != null ? brl(op.unit_price) : "—"}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {op.total_value != null ? brl(op.total_value) : "—"}
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    {op.linked_operation_id ? (
                      <Link
                        to={`/operations/${op.linked_operation_id}`}
                        className="text-emerald-500 hover:text-emerald-400 inline-flex items-center gap-1 text-xs"
                      >
                        <Link2 size={11} /> #{op.linked_operation_id}
                      </Link>
                    ) : (
                      <span className="text-slate-600 text-xs">—</span>
                    )}
                  </td>
                  <td className="py-2.5 pr-4 text-right">
                    <Link to={`/operations/${op.id}`} className="text-slate-600 hover:text-sky-400">
                      <ExternalLink size={13} />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* delete file */}
      <div className="flex justify-end">
        {!deleteAsk ? (
          <button
            onClick={() => setDeleteAsk(true)}
            className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-red-400 transition-colors"
          >
            <Trash2 size={13} /> Excluir arquivo e operações
          </button>
        ) : (
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-400">
              Isto excluirá {file.operation_count} operações. Confirmar?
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
