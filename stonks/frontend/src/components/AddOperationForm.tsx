import { useState } from "react";
import { Loader } from "lucide-react";
import axios from "axios";
import api from "../api/client";
import { t } from "../lib/i18n";
import type { AddFormState } from "../types/operation";

const TRADE_CATEGORIES = new Set(["BUY", "SELL"]);
const CORPORATE_PAIR_CATEGORIES = new Set(["SPINOFF", "MERGER"]);
const CORPORATE_SINGLE_CATEGORIES = new Set(["BONIFICATION", "SPLIT"]);
const INCOME_CATEGORIES = new Set([
  "DIVIDEND",
  "JCP",
  "INCOME",
  "REDEMPTION",
  "OTHER",
  "FRACTIONAL_AUCTION",
]);

const ALL_CATEGORIES = [
  "BUY",
  "SELL",
  "DIVIDEND",
  "JCP",
  "INCOME",
  "REDEMPTION",
  "BONIFICATION",
  "SPLIT",
  "SPINOFF",
  "MERGER",
  "FRACTIONAL_AUCTION",
  "OTHER",
];

const today = new Date().toISOString().split("T")[0];

const EMPTY_FORM: AddFormState = {
  operation_date: today,
  ticker: "",
  category: "BUY",
  direction: "DEBIT",
  quantity: "",
  unit_price: "",
  total_value: "",
  market_type: "SWING",
  target_ticker: "",
  ratio: "",
  value_transfer_pct: "",
};

export function AddOperationForm({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (ids: number[]) => void;
}) {
  const [form, setForm] = useState<AddFormState>(EMPTY_FORM);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function set(field: keyof AddFormState, value: string) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  const isTrade = TRADE_CATEGORIES.has(form.category);
  const isCorporatePair = CORPORATE_PAIR_CATEGORIES.has(form.category);
  const isCorporateSingle = CORPORATE_SINGLE_CATEGORIES.has(form.category);
  const isIncome = INCOME_CATEGORIES.has(form.category);

  async function handleSubmit(e: React.SyntheticEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      let ids: number[] = [];

      if (isCorporatePair) {
        const body: Record<string, unknown> = {
          operation_date: form.operation_date,
          category: form.category,
          source_ticker: form.ticker.toUpperCase(),
          source_quantity: parseFloat(form.quantity),
          target_ticker: form.target_ticker.toUpperCase(),
          ratio: parseFloat(form.ratio),
        };
        if (form.category === "SPINOFF" && form.value_transfer_pct) {
          body.value_transfer_pct = parseFloat(form.value_transfer_pct);
        }
        const res = await api.post("/operations/corporate-event", body);
        ids = [res.data.source.id, res.data.target.id];
      } else {
        const autoDirection = isTrade
          ? form.category === "BUY"
            ? "DEBIT"
            : "CREDIT"
          : isCorporateSingle
            ? "CREDIT"
            : form.direction;

        const body: Record<string, unknown> = {
          operation_date: form.operation_date,
          ticker: form.ticker.toUpperCase(),
          category: form.category,
          direction: autoDirection,
          quantity: parseFloat(form.quantity),
          market_type: form.market_type,
        };
        if (form.unit_price) body.unit_price = parseFloat(form.unit_price);
        if (form.total_value) body.total_value = parseFloat(form.total_value);
        if (form.ratio) body.ratio = parseFloat(form.ratio);
        const res = await api.post("/operations/", body);
        ids = [res.data.id];
      }

      onCreated(ids);
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err)
          ? (err.response?.data?.detail ?? "Erro ao criar operação.")
          : "Erro ao criar operação.",
      );
    } finally {
      setLoading(false);
    }
  }

  const inp =
    "bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-200 focus:outline-none focus:border-sky-500 w-full";
  const lbl = "block text-xs text-slate-400 mb-1";

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-slate-900 border border-slate-700 rounded-xl p-4 space-y-3"
    >
      {/* row 1: date + category */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div>
          <label className={lbl}>{t("label.date")}</label>
          <input
            type="date"
            className={inp}
            value={form.operation_date}
            onChange={(e) => set("operation_date", e.target.value)}
            required
          />
        </div>
        <div>
          <label className={lbl}>Categoria</label>
          <select
            className={inp}
            value={form.category}
            onChange={(e) => set("category", e.target.value)}
          >
            {ALL_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`category.${c}`)}
              </option>
            ))}
          </select>
        </div>

        {isCorporatePair && (
          <>
            <div>
              <label className={lbl}>{t("label.sourceTicker")}</label>
              <input
                type="text"
                className={inp}
                value={form.ticker}
                onChange={(e) => set("ticker", e.target.value.toUpperCase())}
                required
                placeholder="VALE3"
              />
            </div>
            <div>
              <label className={lbl}>{t("label.targetTicker")}</label>
              <input
                type="text"
                className={inp}
                value={form.target_ticker}
                onChange={(e) => set("target_ticker", e.target.value.toUpperCase())}
                required
                placeholder="VALE5"
              />
            </div>
          </>
        )}

        {!isCorporatePair && (
          <div>
            <label className={lbl}>{t("label.ticker")}</label>
            <input
              type="text"
              className={inp}
              value={form.ticker}
              onChange={(e) => set("ticker", e.target.value.toUpperCase())}
              required
              placeholder="PETR4"
            />
          </div>
        )}

        {isIncome && (
          <div>
            <label className={lbl}>Direção</label>
            <select
              className={inp}
              value={form.direction}
              onChange={(e) => set("direction", e.target.value)}
            >
              <option value="CREDIT">{t("direction.CREDIT")}</option>
              <option value="DEBIT">{t("direction.DEBIT")}</option>
            </select>
          </div>
        )}
      </div>

      {/* row 2: quantity + conditional fields */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div>
          <label className={lbl}>
            {isCorporatePair ? t("label.sourceQuantity") : t("label.quantity")}
          </label>
          <input
            type="number"
            min="0"
            step="any"
            className={inp}
            value={form.quantity}
            onChange={(e) => set("quantity", e.target.value)}
            required
            placeholder={isCorporatePair ? "Qtde. na data" : "100"}
          />
        </div>

        {isCorporatePair && (
          <div>
            <label className={lbl}>{t("label.ratio")}</label>
            <input
              type="number"
              min="0"
              step="any"
              className={inp}
              value={form.ratio}
              onChange={(e) => set("ratio", e.target.value)}
              required
              placeholder="0.1"
            />
          </div>
        )}

        {form.category === "SPINOFF" && (
          <div>
            <label className={lbl}>{t("label.valueTransferPct")}</label>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min="0"
                max="100"
                step="any"
                className={inp}
                value={form.value_transfer_pct}
                onChange={(e) => set("value_transfer_pct", e.target.value)}
                required
                placeholder="30"
              />
              <span className="text-slate-400 text-sm shrink-0">%</span>
            </div>
          </div>
        )}

        {isCorporateSingle && (
          <div>
            <label className={lbl}>{t("label.ratio")} (opcional)</label>
            <input
              type="number"
              min="0"
              step="any"
              className={inp}
              value={form.ratio}
              onChange={(e) => set("ratio", e.target.value)}
              placeholder="ex: 0.1"
            />
          </div>
        )}

        {form.category === "BONIFICATION" && (
          <div>
            <label className={lbl}>{t("label.unitPrice")}</label>
            <input
              type="number"
              min="0"
              step="any"
              className={inp}
              value={form.unit_price}
              onChange={(e) => set("unit_price", e.target.value)}
              placeholder="Valor patrimonial/ação"
            />
          </div>
        )}

        {isTrade && (
          <>
            <div>
              <label className={lbl}>{t("label.unitPrice")}</label>
              <input
                type="number"
                min="0"
                step="any"
                className={inp}
                value={form.unit_price}
                onChange={(e) => set("unit_price", e.target.value)}
                placeholder="Opcional"
              />
            </div>
            <div>
              <label className={lbl}>{t("label.totalValue")}</label>
              <input
                type="number"
                min="0"
                step="any"
                className={inp}
                value={form.total_value}
                onChange={(e) => set("total_value", e.target.value)}
                placeholder="Opcional"
              />
            </div>
            <div>
              <label className={lbl}>Mercado</label>
              <select
                className={inp}
                value={form.market_type}
                onChange={(e) => set("market_type", e.target.value)}
              >
                <option value="SWING">{t("market.SWING")}</option>
                <option value="DAY_TRADE">{t("market.DAY_TRADE")}</option>
              </select>
            </div>
          </>
        )}

        {isIncome && (
          <div>
            <label className={lbl}>{t("label.totalValue")}</label>
            <input
              type="number"
              min="0"
              step="any"
              className={inp}
              value={form.total_value}
              onChange={(e) => set("total_value", e.target.value)}
              placeholder="Opcional"
            />
          </div>
        )}
      </div>

      {error && <p className="text-xs text-red-400">{error}</p>}

      <div className="flex items-center gap-2 justify-end">
        <button
          type="button"
          onClick={onClose}
          className="text-xs px-3 py-1.5 rounded-lg text-slate-400 hover:text-slate-200 border border-slate-700 hover:border-slate-600 transition-colors"
        >
          {t("action.cancel")}
        </button>
        <button
          type="submit"
          disabled={loading}
          className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white transition-colors disabled:opacity-50"
        >
          {loading && <Loader size={12} className="animate-spin" />}
          {t("action.save")}
        </button>
      </div>
    </form>
  );
}
