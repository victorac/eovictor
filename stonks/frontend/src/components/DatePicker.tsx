import { useState, useRef, useEffect } from "react";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import TimelineScrubber from "./TimelineScrubber";

interface Snapshot {
  date: string;
  value: number;
}

interface Props {
  value: string;       // YYYY-MM-DD
  onChange: (date: string) => void;
  historyStart: string;
  historyEnd: string;
  snapshots?: Snapshot[];
}

const today = new Date().toISOString().split("T")[0];

function fmtDisplay(d: string) {
  const [y, m, day] = d.split("-");
  const months = ["jan","fev","mar","abr","mai","jun","jul","ago","set","out","nov","dez"];
  return `${day} ${months[parseInt(m) - 1]}. ${y}`;
}

function addDays(d: string, n: number): string {
  const date = new Date(d + "T12:00:00");
  date.setDate(date.getDate() + n);
  return date.toISOString().split("T")[0];
}

function lastWeekday(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
  return d.toISOString().split("T")[0];
}

function yesterday(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toISOString().split("T")[0];
}

function endOfLastMonth(): string {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 0).toISOString().split("T")[0];
}

function endOfLastYear(): string {
  const d = new Date();
  return new Date(d.getFullYear() - 1, 11, 31).toISOString().split("T")[0];
}

const SHORTCUTS = [
  { label: "Hoje", fn: () => today },
  { label: "Ontem", fn: yesterday },
  { label: "Fim do mês anterior", fn: endOfLastMonth },
  { label: "Fim do ano anterior", fn: endOfLastYear },
  { label: "Último pregão", fn: lastWeekday },
];

export default function DatePicker({
  value,
  onChange,
  historyStart,
  historyEnd,
  snapshots,
}: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onMouseDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, []);

  function pick(d: string) {
    onChange(d);
    setOpen(false);
  }

  function prevDay() {
    const prev = addDays(value, -1);
    if (prev >= historyStart) onChange(prev);
  }

  function nextDay() {
    const next = addDays(value, 1);
    if (next <= today) onChange(next);
  }

  return (
    <div ref={ref} className="relative flex items-center gap-1">
      <button
        onClick={prevDay}
        disabled={value <= historyStart}
        title="Dia anterior"
        className="p-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-400 hover:text-slate-200 hover:border-slate-600 disabled:opacity-40 transition-colors"
      >
        <ChevronLeft size={14} />
      </button>

      <button
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center gap-2 border text-sm rounded-lg px-3 py-1.5 transition-colors whitespace-nowrap ${
          open
            ? "bg-slate-800 border-sky-500 text-sky-300"
            : "bg-slate-800 border-slate-700 text-slate-200 hover:border-sky-600"
        }`}
      >
        <Calendar size={14} className="text-slate-400 shrink-0 hidden sm:block" />
        <span className="font-medium">{fmtDisplay(value)}</span>
      </button>

      <button
        onClick={nextDay}
        disabled={value >= today}
        title="Próximo dia"
        className="p-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-400 hover:text-slate-200 hover:border-slate-600 disabled:opacity-40 transition-colors"
      >
        <ChevronRight size={14} />
      </button>

      {open && (
        <div className="fixed inset-x-3 top-14 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl z-50 p-4 space-y-4">
          {/* manual input */}
          <div>
            <label className="block text-xs text-slate-500 mb-1.5">Data manual</label>
            <input
              type="date"
              value={value}
              max={today}
              min={historyStart}
              onChange={(e) => e.target.value && onChange(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 text-sm rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-sky-500"
            />
          </div>

          {/* scrubber */}
          <div>
            <label className="block text-xs text-slate-500 mb-1">Linha do tempo</label>
            <TimelineScrubber
              start={historyStart}
              end={historyEnd}
              value={value}
              onChange={onChange}
              snapshots={snapshots}
            />
          </div>

          {/* shortcuts */}
          <div>
            <label className="block text-xs text-slate-500 mb-2">Atalhos</label>
            <div className="flex flex-wrap gap-2">
              {SHORTCUTS.map((s) => (
                <button
                  key={s.label}
                  onClick={() => pick(s.fn())}
                  className="text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-slate-100 border border-slate-700 transition-colors"
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
