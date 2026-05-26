export interface Operation {
  id: number;
  operation_date: string;
  ticker: string;
  asset_name: string | null;
  asset_type: string;
  category: string;
  direction: string;
  quantity: number;
  unit_price: number | null;
  total_value: number | null;
  net_value: number | null;
  source_type: string;
  market_type: string | null;
  allocated_cost: number;
  brokerage_note_id: number | null;
  operations_file_id: number | null;
  linked_operation_id: number | null;
  related_asset_ticker: string | null;
  ratio: number | null;
  value_transfer_pct: number | null;
  warning: string | null;
  linked_operation: {
    id: number;
    source_type: string;
    brokerage_note_id: number | null;
    operations_file_id: number | null;
  } | null;
}

export interface AddFormState {
  operation_date: string;
  ticker: string;
  category: string;
  direction: string;
  quantity: string;
  unit_price: string;
  total_value: string;
  market_type: string;
  target_ticker: string;
  ratio: string;
  value_transfer_pct: string;
}
