export interface PerformanceSnapshot {
  date: string;
  total_cost: number;
  market_value?: number;
  total_value?: number;
  cash_balance?: number;
}

export interface PerformanceData {
  snapshots: PerformanceSnapshot[];
  start: string | null;
  end: string | null;
  initial_capital?: number;
}
