export interface Position {
  ticker: string;
  name: string | null;
  asset_type: string;
  quantity: number;
  average_cost: number;
  total_cost: number;
  market_price: number | null;
  market_value: number | null;
  return_pct: number | null;
}

export interface Summary {
  total_invested: number;
  positions_count: number;
  total_dividends_received: number;
}

export interface AnalysisRecord {
  id: number;
  status: "PENDING" | "COMPLETED" | "FAILED";
  created_at: string;
  completed_at: string | null;
  analysis: string | null;
  raw_response: string | null;
  error: string | null;
}
