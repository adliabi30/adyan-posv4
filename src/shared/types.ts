export type UserRole = 'OWNER' | 'ADMIN' | 'CASHIER';

export type MovementType =
  | 'INITIAL'
  | 'PURCHASE_IN'
  | 'SALE_OUT'
  | 'VOID_IN'
  | 'ADJUSTMENT_IN'
  | 'ADJUSTMENT_OUT'
  | 'OPNAME';

export type PaymentMethod = 'CASH' | 'TRANSFER' | 'QRIS_STATIC' | 'RECEIVABLE';

export type SaleStatus = 'COMPLETED' | 'VOIDED';

export type ReceivableStatus = 'UNPAID' | 'PARTIAL' | 'PAID' | 'VOIDED';

export type SyncQueueStatus = 'PENDING' | 'SYNCING' | 'SYNCED' | 'FAILED';

export type SyncEntityType =
  | 'SALE'
  | 'VOID_SALE'
  | 'STOCK_MOVEMENT'
  | 'EXPENSE'
  | 'RECEIVABLE_PAYMENT'
  | 'SHIFT'
  | 'PRODUCT'
  | 'CUSTOMER';

export interface Outlet {
  id: string;
  tenant_id: string;
  name: string;
  address: string;
  phone: string;
  allow_negative_stock: boolean;
  created_at: string;
}

export interface UserAccount {
  id: string;
  tenant_id: string;
  outlet_id: string | null;
  name: string;
  username: string;
  role: UserRole;
  is_active: boolean;
  offline_pin_salt?: string;
  offline_pin_digest?: string;
  updated_at: string;
}

export interface Category {
  id: string;
  tenant_id: string;
  name: string;
  updated_at: string;
}

export interface Product {
  id: string;
  tenant_id: string;
  category_id: string;
  sku: string;
  name: string;
  base_unit: string;
  cost_price: number; // Moving Average Cost per base_unit
  min_stock: number;
  is_active: boolean;
  server_seq: number;
  updated_at: string;
  deleted_at: string | null;
}

export interface ProductUnit {
  id: string;
  product_id: string;
  unit_name: string;
  conversion_factor: number;
  sell_price: number;
  barcode: string;
  is_default: boolean;
  server_seq: number;
  updated_at: string;
  deleted_at: string | null;
}

export interface StockMovement {
  id: string;
  tenant_id: string;
  outlet_id: string;
  product_id: string;
  device_id: string;
  user_id: string;
  movement_type: MovementType;
  qty_delta: number;
  balance_before?: number;
  balance_after?: number;
  unit_cost: number | null;
  reference_type: 'SALE' | 'PURCHASE' | 'OPNAME' | 'VOID' | 'INITIAL';
  reference_id: string;
  notes: string;
  idempotency_key: string;
  device_created_at: string;
  server_received_at: string | null;
}

export interface StockBalance {
  outlet_id: string;
  product_id: string;
  qty_on_hand: number;
  server_seq: number;
  updated_at: string;
}

export interface CashierShift {
  id: string;
  outlet_id: string;
  user_id: string;
  user_name: string;
  device_id: string;
  opening_cash: number;
  closing_cash_expected: number | null;
  closing_cash_actual: number | null;
  status: 'OPEN' | 'CLOSED';
  opened_at: string;
  closed_at: string | null;
  idempotency_key: string;
}

export interface Customer {
  id: string;
  tenant_id: string;
  name: string;
  phone: string;
  address: string;
  credit_limit: number;
  server_seq: number;
  updated_at: string;
  deleted_at: string | null;
}

export interface SaleItem {
  id: string;
  sale_id: string;
  product_id: string;
  product_unit_id: string;
  product_name_snapshot: string;
  unit_name_snapshot: string;
  conversion_factor: number;
  qty: number;
  unit_price: number;
  unit_cost: number;
  discount_amount: number;
  line_total: number;
}

export interface Payment {
  id: string;
  sale_id: string;
  method: PaymentMethod;
  amount: number;
  cash_received: number | null;
  change_amount: number | null;
  reference_note: string | null;
}

export interface Sale {
  id: string;
  tenant_id: string;
  outlet_id: string;
  shift_id: string | null;
  cashier_id: string;
  cashier_name: string;
  customer_id: string | null;
  customer_name: string | null;
  device_id: string;
  receipt_number: string;
  subtotal: number;
  discount_total: number;
  grand_total: number;
  status: SaleStatus;
  void_reason: string | null;
  void_authorized_by: string | null;
  idempotency_key: string;
  device_created_at: string;
  server_received_at: string | null;
  items: SaleItem[];
  payments: Payment[];
}

export interface Receivable {
  id: string;
  tenant_id: string;
  outlet_id: string;
  customer_id: string;
  sale_id: string;
  receipt_number: string;
  principal_amount: number;
  paid_amount: number;
  status: ReceivableStatus;
  due_date: string | null;
  server_seq: number;
  created_at: string;
}

export interface ReceivablePayment {
  id: string;
  receivable_id: string;
  received_by: string;
  amount: number;
  method: 'CASH' | 'TRANSFER' | 'QRIS_STATIC';
  notes: string;
  idempotency_key: string;
  device_created_at: string;
  server_received_at: string | null;
}

export interface Expense {
  id: string;
  outlet_id: string;
  shift_id: string | null;
  user_id: string;
  user_name: string;
  category_name: string;
  amount: number;
  notes: string;
  from_cash_drawer: boolean;
  idempotency_key: string;
  device_created_at: string;
  server_received_at: string | null;
}

export interface SyncConflictLog {
  id: string;
  outlet_id: string;
  device_id: string;
  entity_type: string;
  entity_id: string;
  conflict_type: 'NEGATIVE_STOCK' | 'CREDIT_LIMIT_EXCEEDED' | 'STALE_MASTER_UPDATE';
  details: Record<string, unknown>;
  resolved_at: string | null;
  resolved_by: string | null;
  created_at: string;
}

export interface AuditLog {
  id: string;
  outlet_id: string;
  user_id: string;
  user_name: string;
  action: string;
  target_id: string;
  metadata: Record<string, unknown>;
  device_created_at: string;
}

export interface SyncQueueItem {
  id: string;
  entity_type: SyncEntityType;
  entity_id: string;
  idempotency_key: string;
  payload_json: string;
  status: SyncQueueStatus;
  retry_count: number;
  next_retry_at: string | null;
  last_error: string | null;
  created_at: string;
}

export interface BootstrapResponse {
  outlet: Outlet;
  users: UserAccount[];
  categories: Category[];
  products: Product[];
  product_units: ProductUnit[];
  stock_balances: StockBalance[];
  stock_movements: StockMovement[];
  customers: Customer[];
  sales: Sale[];
  receivables: Receivable[];
  receivable_payments: ReceivablePayment[];
  expenses: Expense[];
  cashier_shifts: CashierShift[];
  conflicts: SyncConflictLog[];
  audit_logs: AuditLog[];
  pull_cursor: number;
}

export interface SyncPushItem {
  queue_id: string;
  entity_type: SyncEntityType;
  entity_id: string;
  idempotency_key: string;
  device_created_at: string;
  payload: unknown;
}

export interface SyncPushRequest {
  device_id: string;
  outlet_id: string;
  items: SyncPushItem[];
}

export interface SyncPushResultItem {
  queue_id: string;
  status: 'SYNCED' | 'DUPLICATE_IGNORED' | 'SYNCED_WITH_CONFLICT' | 'REJECTED_PERMANENT';
  warnings: Array<{
    conflict_type: string;
    product_id?: string;
    product_name?: string;
    resulting_balance?: number;
  }>;
  error_code?: string;
  message?: string;
}

export interface SyncPushResponse {
  server_received_at: string;
  results: SyncPushResultItem[];
}

export interface SyncPullResponse {
  next_cursor: number;
  has_more: boolean;
  changes: {
    products: Product[];
    product_units: ProductUnit[];
    customers: Customer[];
    stock_balances: StockBalance[];
    receivables: Receivable[];
    conflicts: SyncConflictLog[];
  };
  conflicts_unresolved_count: number;
}
