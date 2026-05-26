export interface Agent {
  id: number;
  name: string;
  description: string | null;
  objectives: string;
  status: string;
  initial_capital: number;
  cash_balance: number;
  created_at: string;
  last_run_at: string | null;
  memory: string | null;
}

export interface AgentOperation {
  id: number;
  operation_date: string;
  ticker: string;
  category: string;
  quantity: number;
  unit_price: number | null;
  total_value: number | null;
}
