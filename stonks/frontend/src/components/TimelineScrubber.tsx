import { useState, useEffect, useRef } from "react";

interface Snapshot {
  date: string;
  value: number;
}

interface Props {
  start: string; // YYYY-MM-DD
  end: string;   // YYYY-MM-DD
  value: string; // YYYY-MM-DD
  onChange: (date: string) => void;
  snapshots?: Snapshot[];
}

function dateMs(d: string) {
  return new Date(d + "T12:00:00").getTime();
}

function fmtShort(d: string) {
  return new Date(d + "T12:00:00").toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

// SVG viewBox is 1000 wide × 80 tall.
// The track sits at the BOTTOM of the viewBox (y = 72–80).
// The sparkline fills upward from y=72 to its peak.
const SVG_H = 80;
const TRACK_Y = 72;

function buildSparkline(
  snapshots: Snapshot[],
  startMs: number,
  endMs: number,
): { linePath: string; areaPath: string } {
  const inRange = snapshots.filter((s) => {
    const ms = dateMs(s.date);
    return ms >= startMs && ms <= endMs && s.value > 0;
  });
  if (inRange.length < 2) return { linePath: "", areaPath: "" };

  const vals = inRange.map((s) => s.value);
  const minVal = Math.min(...vals);
  const maxVal = Math.max(...vals);
  const range = maxVal - minVal || 1;
  const span = endMs - startMs;

  const pts = inRange.map((s) => {
    const x = ((dateMs(s.date) - startMs) / span) * 1000;
    const y = TRACK_Y - ((s.value - minVal) / range) * (TRACK_Y - 4);
    return { x, y };
  });

  const linePath = pts
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");
  const first = pts[0];
  const last = pts[pts.length - 1];
  const areaPath = `${linePath} L${last.x.toFixed(1)},${TRACK_Y} L${first.x.toFixed(1)},${TRACK_Y} Z`;

  return { linePath, areaPath };
}

const DEBOUNCE_MS = 250;

export default function TimelineScrubber({ start, end, value, onChange, snapshots }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const startMs = dateMs(start);
  const endMs = dateMs(end);
  const span = endMs > startMs ? endMs - startMs : 1;

  function valueToPct(d: string) {
    return Math.max(0, Math.min(1, (dateMs(d) - startMs) / span));
  }

  // localPct drives the handle position continuously (pixel-perfect during drag)
  // localDate drives the label (day-quantized)
  const [localPct, setLocalPct] = useState(() => valueToPct(value));
  const [localDate, setLocalDate] = useState(value);

  // Sync both when the prop changes while not dragging (shortcuts, prev/next, manual)
  useEffect(() => {
    if (!dragging.current) {
      setLocalDate(value);
      setLocalPct(valueToPct(value));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const hasSparkline = !!snapshots && snapshots.length >= 2;
  const { linePath, areaPath } = hasSparkline
    ? buildSparkline(snapshots!, startMs, endMs)
    : { linePath: "", areaPath: "" };

  function msToDate(ms: number): string {
    return new Date(Math.round(ms)).toISOString().split("T")[0];
  }

  function applyPointer(clientX: number) {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    setLocalPct(ratio); // smooth, continuous handle movement
    const newDate = msToDate(startMs + ratio * span);
    setLocalDate(newDate); // day-quantized label
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => onChange(newDate), DEBOUNCE_MS);
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    dragging.current = true;
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
    applyPointer(e.clientX);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragging.current) return;
    applyPointer(e.clientX);
  }

  function onPointerUp() {
    dragging.current = false;
    // fire immediately on release so the final date is never delayed
    clearTimeout(debounceRef.current);
    onChange(localDate);
  }

  const zoneHeight = hasSparkline ? 48 : 8;

  return (
    <div className="px-1 py-3 select-none">
      <div
        ref={trackRef}
        className="relative cursor-pointer"
        style={{ height: `${zoneHeight}px` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        {/* sparkline SVG — non-interactive, behind track */}
        {hasSparkline && (
          <svg
            className="absolute inset-0 w-full pointer-events-none"
            style={{ height: `${zoneHeight}px` }}
            viewBox={`0 0 1000 ${SVG_H}`}
            preserveAspectRatio="none"
          >
            <defs>
              <linearGradient id="sparkAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.35" />
                <stop offset="100%" stopColor="#22d3ee" stopOpacity="0.05" />
              </linearGradient>
            </defs>
            {areaPath && <path d={areaPath} fill="url(#sparkAreaGrad)" />}
            {linePath && (
              <path
                d={linePath}
                fill="none"
                stroke="#22d3ee"
                strokeWidth="3"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}
          </svg>
        )}

        {/* track background bar */}
        <div
          className="absolute left-0 right-0 h-1 rounded-full pointer-events-none"
          style={{ bottom: 0, background: "rgba(30,41,59,0.75)" }}
        />

        {/* filled portion */}
        <div
          className="absolute h-1 bg-sky-700 rounded-full pointer-events-none"
          style={{ left: 0, width: `${localPct * 100}%`, bottom: 0 }}
        />

        {/* handle */}
        <div
          className="absolute -translate-x-1/2 w-4.5 h-4.5 bg-sky-400 rounded-full border-2 border-slate-950 shadow-md cursor-grab active:cursor-grabbing pointer-events-none"
          style={{ left: `${localPct * 100}%`, bottom: "-6.5px" }}
        />
      </div>

      <div className="flex justify-between text-xs text-slate-500 mt-3">
        <span>{fmtShort(start)}</span>
        <span className="text-sky-300 font-medium">{fmtShort(localDate)}</span>
        <span>{fmtShort(end)}</span>
      </div>
    </div>
  );
}
