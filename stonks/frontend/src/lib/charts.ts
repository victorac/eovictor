import type { PerformanceSnapshot } from "../types/performance";

export type PerfWindow = "1M" | "3M" | "6M" | "1Y" | "ALL";

export const PERF_WINDOWS: { key: PerfWindow; label: string }[] = [
  { key: "1M", label: "1M" },
  { key: "3M", label: "3M" },
  { key: "6M", label: "6M" },
  { key: "1Y", label: "1A" },
  { key: "ALL", label: "Tudo" },
];

export function getCutoff(w: PerfWindow): string {
  if (w === "ALL") return "1900-01-01";
  const d = new Date();
  if (w === "1M") d.setMonth(d.getMonth() - 1);
  else if (w === "3M") d.setMonth(d.getMonth() - 3);
  else if (w === "6M") d.setMonth(d.getMonth() - 6);
  else d.setFullYear(d.getFullYear() - 1);
  return d.toISOString().slice(0, 10);
}

export const CHART_TOOLTIP_STYLE = {
  background: "#1e293b",
  border: "1px solid #334155",
  borderRadius: 8,
} as const;

export const SERIES_COLORS = [
  "#10b981", // emerald
  "#f97316", // orange
  "#a855f7", // purple
  "#f43f5e", // rose
  "#eab308", // yellow
  "#06b6d4", // cyan
];

export function normalize(
  snapshots: PerformanceSnapshot[],
  cutoff: string,
): Map<string, number> {
  const result = new Map<string, number>();
  const filtered = snapshots.filter((s) => s.date >= cutoff);
  if (!filtered.length) return result;
  const getValue = (s: PerformanceSnapshot) => s.total_value ?? s.market_value;
  const base = getValue(filtered[0]);
  if (!base) return result;
  for (const s of filtered) {
    result.set(s.date, parseFloat((((getValue(s) ?? 0) / base - 1) * 100).toFixed(2)));
  }
  return result;
}

export function mergeSnapshots(
  userSeries: Map<string, number>,
  agentSeries: { id: number; name: string; data: Map<string, number> }[],
): Record<string, number | string>[] {
  const allDates = new Set<string>([
    ...userSeries.keys(),
    ...agentSeries.flatMap((a) => [...a.data.keys()]),
  ]);
  const sorted = [...allDates].sort();
  return sorted.map((date) => {
    const row: Record<string, number | string> = { date };
    if (userSeries.has(date)) row["user"] = userSeries.get(date)!;
    for (const a of agentSeries) {
      if (a.data.has(date)) row[`agent_${a.id}`] = a.data.get(date)!;
    }
    return row;
  });
}
