import type {
  AuditLog,
  BootstrapResponse,
  CashierShift,
  Category,
  Customer,
  Expense,
  Outlet,
  Product,
  ProductUnit,
  Receivable,
  ReceivablePayment,
  Sale,
  StockBalance,
  StockMovement,
  SyncConflictLog,
  SyncEntityType,
  SyncPullResponse,
  SyncQueueItem,
  UserAccount,
  UserRole,
} from '../shared/types';
import { generateUuid } from '../utils/format';

const DB_NAME = 'adyan_pos_local_v2';
const DB_VERSION = 1;

const STORES = [
  'meta',
  'users',
  'categories',
  'products',
  'product_units',
  'stock_balances',
  'stock_movements',
  'cashier_shifts',
  'customers',
  'sales',
  'receivables',
  'receivable_payments',
  'expenses',
  'conflicts',
  'audit_logs',
  'sync_queue',
] as const;

type StoreName = (typeof STORES)[number];

let dbPromise: Promise<IDBDatabase> | null = null;

function openLocalDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) {
          if (name === 'meta') {
            db.createObjectStore(name, { keyPath: 'key' });
          } else if (name === 'stock_balances') {
            db.createObjectStore(name, { keyPath: 'key' });
          } else {
            db.createObjectStore(name, { keyPath: 'id' });
          }
        }
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
  });
}

const balanceKey = (outletId: string, productId: string) => `${outletId}::${productId}`;

export interface LocalSnapshot {
  outlet: Outlet | null;
  deviceId: string;
  pullCursor: number;
  lastSuccessfulSyncAt: string | null;
  users: UserAccount[];
  categories: Category[];
  products: Product[];
  product_units: ProductUnit[];
  stock_balances: StockBalance[];
  stock_movements: StockMovement[];
  cashier_shifts: CashierShift[];
  customers: Customer[];
  sales: Sale[];
  receivables: Receivable[];
  receivable_payments: ReceivablePayment[];
  expenses: Expense[];
  conflicts: SyncConflictLog[];
  audit_logs: AuditLog[];
  sync_queue: SyncQueueItem[];
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      return await navigator.storage.persist();
    }
  } catch {
    // ignore
  }
  return false;
}

export async function isBootstrapped(): Promise<boolean> {
  const db = await openLocalDb();
  const tx = db.transaction(['meta'], 'readonly');
  const row = await reqToPromise<{ key: string; value: unknown } | undefined>(
    tx.objectStore('meta').get('outlet'),
  );
  return Boolean(row?.value);
}

export async function writeBootstrapToLocal(data: BootstrapResponse): Promise<string> {
  const db = await openLocalDb();
  const existingTx = db.transaction(['meta'], 'readonly');
  const existingDevice = await reqToPromise<{ key: string; value: string } | undefined>(
    existingTx.objectStore('meta').get('device_id'),
  );
  const deviceId = existingDevice?.value ?? generateUuid();

  const tx = db.transaction([...STORES], 'readwrite');
  for (const store of STORES) {
    if (store !== 'sync_queue') {
      tx.objectStore(store).clear();
    }
  }

  const meta = tx.objectStore('meta');
  meta.put({ key: 'outlet', value: data.outlet });
  meta.put({ key: 'device_id', value: deviceId });
  meta.put({ key: 'pull_cursor', value: data.pull_cursor });
  meta.put({ key: 'last_successful_sync_at', value: new Date().toISOString() });

  for (const u of data.users) tx.objectStore('users').put(u);
  for (const c of data.categories) tx.objectStore('categories').put(c);
  for (const p of data.products) tx.objectStore('products').put(p);
  for (const pu of data.product_units) tx.objectStore('product_units').put(pu);
  for (const sb of data.stock_balances) {
    tx.objectStore('stock_balances').put({
      ...sb,
      key: balanceKey(sb.outlet_id, sb.product_id),
    });
  }
  for (const sm of data.stock_movements) tx.objectStore('stock_movements').put(sm);
  for (const cs of data.cashier_shifts) tx.objectStore('cashier_shifts').put(cs);
  for (const cu of data.customers) tx.objectStore('customers').put(cu);
  for (const sa of data.sales) tx.objectStore('sales').put(sa);
  for (const r of data.receivables) tx.objectStore('receivables').put(r);
  for (const rp of data.receivable_payments) tx.objectStore('receivable_payments').put(rp);
  for (const ex of data.expenses) tx.objectStore('expenses').put(ex);
  for (const cf of data.conflicts) tx.objectStore('conflicts').put(cf);
  for (const al of data.audit_logs) tx.objectStore('audit_logs').put(al);

  await txDone(tx);
  return deviceId;
}

export async function readLocalSnapshot(): Promise<LocalSnapshot> {
  const db = await openLocalDb();
  const tx = db.transaction([...STORES], 'readonly');

  const [
    metaRows,
    users,
    categories,
    products,
    product_units,
    rawBalances,
    stock_movements,
    cashier_shifts,
    customers,
    sales,
    receivables,
    receivable_payments,
    expenses,
    conflicts,
    audit_logs,
    sync_queue,
  ] = await Promise.all([
    reqToPromise<Array<{ key: string; value: unknown }>>(tx.objectStore('meta').getAll()),
    reqToPromise<UserAccount[]>(tx.objectStore('users').getAll()),
    reqToPromise<Category[]>(tx.objectStore('categories').getAll()),
    reqToPromise<Product[]>(tx.objectStore('products').getAll()),
    reqToPromise<ProductUnit[]>(tx.objectStore('product_units').getAll()),
    reqToPromise<Array<StockBalance & { key: string }>>(tx.objectStore('stock_balances').getAll()),
    reqToPromise<StockMovement[]>(tx.objectStore('stock_movements').getAll()),
    reqToPromise<CashierShift[]>(tx.objectStore('cashier_shifts').getAll()),
    reqToPromise<Customer[]>(tx.objectStore('customers').getAll()),
    reqToPromise<Sale[]>(tx.objectStore('sales').getAll()),
    reqToPromise<Receivable[]>(tx.objectStore('receivables').getAll()),
    reqToPromise<ReceivablePayment[]>(tx.objectStore('receivable_payments').getAll()),
    reqToPromise<Expense[]>(tx.objectStore('expenses').getAll()),
    reqToPromise<SyncConflictLog[]>(tx.objectStore('conflicts').getAll()),
    reqToPromise<AuditLog[]>(tx.objectStore('audit_logs').getAll()),
    reqToPromise<SyncQueueItem[]>(tx.objectStore('sync_queue').getAll()),
  ]);

  const metaMap = new Map(metaRows.map((m) => [m.key, m.value]));
  const stock_balances: StockBalance[] = rawBalances.map(({ key: _k, ...rest }) => rest);

  // Sort newest first for logs/transactions
  sales.sort((a, b) => b.device_created_at.localeCompare(a.device_created_at));
  stock_movements.sort((a, b) => b.device_created_at.localeCompare(a.device_created_at));
  expenses.sort((a, b) => b.device_created_at.localeCompare(a.device_created_at));
  receivables.sort((a, b) => b.created_at.localeCompare(a.created_at));
  cashier_shifts.sort((a, b) => b.opened_at.localeCompare(a.opened_at));
  conflicts.sort((a, b) => b.created_at.localeCompare(a.created_at));
  audit_logs.sort((a, b) => b.device_created_at.localeCompare(a.device_created_at));
  sync_queue.sort((a, b) => a.created_at.localeCompare(b.created_at));

  return {
    outlet: (metaMap.get('outlet') as Outlet) ?? null,
    deviceId: (metaMap.get('device_id') as string) ?? 'device-local',
    pullCursor: Number(metaMap.get('pull_cursor') ?? 0),
    lastSuccessfulSyncAt: (metaMap.get('last_successful_sync_at') as string | null) ?? null,
    users,
    categories,
    products: products.filter((p) => !p.deleted_at),
    product_units: product_units.filter((u) => !u.deleted_at),
    stock_balances,
    stock_movements,
    cashier_shifts,
    customers: customers.filter((c) => !c.deleted_at),
    sales,
    receivables,
    receivable_payments,
    expenses,
    conflicts,
    audit_logs,
    sync_queue,
  };
}

function buildQueueItem(
  entityType: SyncEntityType,
  entityId: string,
  idempotencyKey: string,
  payload: unknown,
  createdAt: string,
): SyncQueueItem {
  return {
    id: generateUuid(),
    entity_type: entityType,
    entity_id: entityId,
    idempotency_key: idempotencyKey,
    payload_json: JSON.stringify(payload),
    status: 'PENDING',
    retry_count: 0,
    next_retry_at: null,
    last_error: null,
    created_at: createdAt,
  };
}

// --- ACID Local-First Commits ---

export async function commitSaleLocalAtomic(sale: Sale): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(
    ['sales', 'stock_balances', 'stock_movements', 'receivables', 'sync_queue'],
    'readwrite',
  );

  tx.objectStore('sales').put(sale);

  const balStore = tx.objectStore('stock_balances');
  const movStore = tx.objectStore('stock_movements');

  for (const item of sale.items) {
    const k = balanceKey(sale.outlet_id, item.product_id);
    const existingBal = await reqToPromise<(StockBalance & { key: string }) | undefined>(
      balStore.get(k),
    );
    const before = existingBal ? Number(existingBal.qty_on_hand) : 0;
    const qtyDelta = -(Number(item.qty) * Number(item.conversion_factor));
    const after = Math.round((before + qtyDelta) * 1000) / 1000;

    balStore.put({
      key: k,
      outlet_id: sale.outlet_id,
      product_id: item.product_id,
      qty_on_hand: after,
      server_seq: existingBal?.server_seq ?? 0,
      updated_at: sale.device_created_at,
    });

    const movement: StockMovement = {
      id: generateUuid(),
      tenant_id: sale.tenant_id,
      outlet_id: sale.outlet_id,
      product_id: item.product_id,
      device_id: sale.device_id,
      user_id: sale.cashier_id,
      movement_type: 'SALE_OUT',
      qty_delta: qtyDelta,
      balance_before: before,
      balance_after: after,
      unit_cost: item.unit_cost,
      reference_type: 'SALE',
      reference_id: sale.id,
      notes: `Penjualan ${sale.receipt_number}`,
      idempotency_key: `${sale.idempotency_key}-${item.id}`,
      device_created_at: sale.device_created_at,
      server_received_at: null,
    };
    movStore.put(movement);
  }

  const receivablePayment = sale.payments.find((p) => p.method === 'RECEIVABLE');
  if (receivablePayment && sale.customer_id && receivablePayment.amount > 0) {
    const dueDate = new Date(Date.now() + 7 * 86400 * 1000).toISOString().slice(0, 10);
    const receivable: Receivable = {
      id: generateUuid(),
      tenant_id: sale.tenant_id,
      outlet_id: sale.outlet_id,
      customer_id: sale.customer_id,
      sale_id: sale.id,
      receipt_number: sale.receipt_number,
      principal_amount: receivablePayment.amount,
      paid_amount: 0,
      status: 'UNPAID',
      due_date: dueDate,
      server_seq: 0,
      created_at: sale.device_created_at,
    };
    tx.objectStore('receivables').put(receivable);
  }

  tx.objectStore('sync_queue').put(
    buildQueueItem('SALE', sale.id, sale.idempotency_key, sale, sale.device_created_at),
  );

  await txDone(tx);
}

export async function voidSaleLocalAtomic(params: {
  saleId: string;
  reason: string;
  authorizedByUser: UserAccount;
  deviceId: string;
}): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(
    ['sales', 'stock_balances', 'stock_movements', 'receivables', 'audit_logs', 'sync_queue'],
    'readwrite',
  );
  const saleStore = tx.objectStore('sales');
  const existing = await reqToPromise<Sale | undefined>(saleStore.get(params.saleId));
  if (!existing || existing.status === 'VOIDED') {
    await txDone(tx);
    return;
  }

  const now = new Date().toISOString();
  const updatedSale: Sale = {
    ...existing,
    status: 'VOIDED',
    void_reason: params.reason,
    void_authorized_by: params.authorizedByUser.id,
  };
  saleStore.put(updatedSale);

  const balStore = tx.objectStore('stock_balances');
  const movStore = tx.objectStore('stock_movements');
  const idempotencyKey = generateUuid();

  for (const item of existing.items) {
    const k = balanceKey(existing.outlet_id, item.product_id);
    const existingBal = await reqToPromise<(StockBalance & { key: string }) | undefined>(
      balStore.get(k),
    );
    const before = existingBal ? Number(existingBal.qty_on_hand) : 0;
    const qtyRestore = Number(item.qty) * Number(item.conversion_factor);
    const after = Math.round((before + qtyRestore) * 1000) / 1000;

    balStore.put({
      key: k,
      outlet_id: existing.outlet_id,
      product_id: item.product_id,
      qty_on_hand: after,
      server_seq: existingBal?.server_seq ?? 0,
      updated_at: now,
    });

    const movement: StockMovement = {
      id: generateUuid(),
      tenant_id: existing.tenant_id,
      outlet_id: existing.outlet_id,
      product_id: item.product_id,
      device_id: params.deviceId,
      user_id: params.authorizedByUser.id,
      movement_type: 'VOID_IN',
      qty_delta: qtyRestore,
      balance_before: before,
      balance_after: after,
      unit_cost: item.unit_cost,
      reference_type: 'VOID',
      reference_id: existing.id,
      notes: `Void ${existing.receipt_number}: ${params.reason}`,
      idempotency_key: `${idempotencyKey}-${item.id}`,
      device_created_at: now,
      server_received_at: null,
    };
    movStore.put(movement);
  }

  const recStore = tx.objectStore('receivables');
  const allRecs = await reqToPromise<Receivable[]>(recStore.getAll());
  for (const rec of allRecs) {
    if (rec.sale_id === existing.id) {
      recStore.put({ ...rec, status: 'VOIDED' });
    }
  }

  const audit: AuditLog = {
    id: generateUuid(),
    outlet_id: existing.outlet_id,
    user_id: params.authorizedByUser.id,
    user_name: params.authorizedByUser.name,
    action: 'VOID_SALE',
    target_id: existing.id,
    metadata: { receipt_number: existing.receipt_number, reason: params.reason },
    device_created_at: now,
  };
  tx.objectStore('audit_logs').put(audit);

  tx.objectStore('sync_queue').put(
    buildQueueItem(
      'VOID_SALE',
      existing.id,
      idempotencyKey,
      {
        sale_id: existing.id,
        void_reason: params.reason,
        void_authorized_by: params.authorizedByUser.id,
        user_id: params.authorizedByUser.id,
        user_name: params.authorizedByUser.name,
        device_created_at: now,
      },
      now,
    ),
  );

  await txDone(tx);
}

export async function commitStockMovementLocalAtomic(movement: StockMovement): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(['products', 'stock_balances', 'stock_movements', 'sync_queue'], 'readwrite');

  const balStore = tx.objectStore('stock_balances');
  const prodStore = tx.objectStore('products');
  const k = balanceKey(movement.outlet_id, movement.product_id);
  const existingBal = await reqToPromise<(StockBalance & { key: string }) | undefined>(
    balStore.get(k),
  );
  const before = existingBal ? Number(existingBal.qty_on_hand) : 0;
  const after = Math.round((before + Number(movement.qty_delta)) * 1000) / 1000;

  balStore.put({
    key: k,
    outlet_id: movement.outlet_id,
    product_id: movement.product_id,
    qty_on_hand: after,
    server_seq: existingBal?.server_seq ?? 0,
    updated_at: movement.device_created_at,
  });

  if (movement.movement_type === 'PURCHASE_IN' && movement.unit_cost !== null && movement.qty_delta > 0) {
    const prod = await reqToPromise<Product | undefined>(prodStore.get(movement.product_id));
    if (prod) {
      const prevQty = Math.max(0, before);
      const totalVal = prevQty * prod.cost_price + movement.qty_delta * movement.unit_cost;
      const newQty = prevQty + movement.qty_delta;
      prodStore.put({
        ...prod,
        cost_price: newQty > 0 ? Math.round(totalVal / newQty) : movement.unit_cost,
        updated_at: movement.device_created_at,
      });
    }
  }

  tx.objectStore('stock_movements').put({
    ...movement,
    balance_before: before,
    balance_after: after,
  });

  tx.objectStore('sync_queue').put(
    buildQueueItem(
      'STOCK_MOVEMENT',
      movement.id,
      movement.idempotency_key,
      movement,
      movement.device_created_at,
    ),
  );

  await txDone(tx);
}

export async function commitReceivablePaymentLocalAtomic(
  payment: ReceivablePayment,
): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(['receivables', 'receivable_payments', 'sync_queue'], 'readwrite');
  const recStore = tx.objectStore('receivables');
  const rec = await reqToPromise<Receivable | undefined>(recStore.get(payment.receivable_id));
  if (rec) {
    const paid = Math.min(rec.principal_amount, rec.paid_amount + Number(payment.amount));
    recStore.put({
      ...rec,
      paid_amount: paid,
      status: paid >= rec.principal_amount ? 'PAID' : 'PARTIAL',
    });
  }
  tx.objectStore('receivable_payments').put(payment);
  tx.objectStore('sync_queue').put(
    buildQueueItem(
      'RECEIVABLE_PAYMENT',
      payment.id,
      payment.idempotency_key,
      payment,
      payment.device_created_at,
    ),
  );
  await txDone(tx);
}

export async function commitExpenseLocalAtomic(expense: Expense): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(['expenses', 'sync_queue'], 'readwrite');
  tx.objectStore('expenses').put(expense);
  tx.objectStore('sync_queue').put(
    buildQueueItem('EXPENSE', expense.id, expense.idempotency_key, expense, expense.device_created_at),
  );
  await txDone(tx);
}

export async function commitShiftLocalAtomic(shift: CashierShift): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(['cashier_shifts', 'sync_queue'], 'readwrite');
  tx.objectStore('cashier_shifts').put(shift);
  tx.objectStore('sync_queue').put(
    buildQueueItem(
      'SHIFT',
      shift.id,
      generateUuid(),
      shift,
      shift.closed_at ?? shift.opened_at,
    ),
  );
  await txDone(tx);
}

export async function commitProductLocalAtomic(
  product: Product,
  units: ProductUnit[],
  initialStockQty?: number,
  outletId?: string,
  userId?: string,
  deviceId?: string,
): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(
    ['products', 'product_units', 'stock_balances', 'stock_movements', 'sync_queue'],
    'readwrite',
  );
  tx.objectStore('products').put(product);
  for (const u of units) {
    tx.objectStore('product_units').put(u);
  }
  if (typeof initialStockQty === 'number' && outletId && userId && deviceId) {
    const k = balanceKey(outletId, product.id);
    const existingBal = await reqToPromise<(StockBalance & { key: string }) | undefined>(
      tx.objectStore('stock_balances').get(k),
    );
    if (!existingBal) {
      tx.objectStore('stock_balances').put({
        key: k,
        outlet_id: outletId,
        product_id: product.id,
        qty_on_hand: initialStockQty,
        server_seq: 0,
        updated_at: product.updated_at,
      });
      if (initialStockQty > 0) {
        const mv: StockMovement = {
          id: generateUuid(),
          tenant_id: product.tenant_id,
          outlet_id: outletId,
          product_id: product.id,
          device_id: deviceId,
          user_id: userId,
          movement_type: 'INITIAL',
          qty_delta: initialStockQty,
          balance_before: 0,
          balance_after: initialStockQty,
          unit_cost: product.cost_price,
          reference_type: 'INITIAL',
          reference_id: product.id,
          notes: 'Stok awal produk baru',
          idempotency_key: generateUuid(),
          device_created_at: product.updated_at,
          server_received_at: null,
        };
        tx.objectStore('stock_movements').put(mv);
      }
    }
  }
  tx.objectStore('sync_queue').put(
    buildQueueItem(
      'PRODUCT',
      product.id,
      generateUuid(),
      { product, units },
      product.updated_at,
    ),
  );
  await txDone(tx);
}

export async function commitCustomerLocalAtomic(customer: Customer): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(['customers', 'sync_queue'], 'readwrite');
  tx.objectStore('customers').put(customer);
  tx.objectStore('sync_queue').put(
    buildQueueItem('CUSTOMER', customer.id, generateUuid(), customer, customer.updated_at),
  );
  await txDone(tx);
}

export async function updateQueueItemsLocal(items: SyncQueueItem[]): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(['sync_queue'], 'readwrite');
  const store = tx.objectStore('sync_queue');
  for (const item of items) {
    store.put(item);
  }
  await txDone(tx);
}

export async function applyPullChangesLocal(
  pull: SyncPullResponse,
  syncedAtIso: string,
): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(
    ['meta', 'products', 'product_units', 'customers', 'stock_balances', 'receivables', 'conflicts'],
    'readwrite',
  );
  const meta = tx.objectStore('meta');
  meta.put({ key: 'pull_cursor', value: pull.next_cursor });
  meta.put({ key: 'last_successful_sync_at', value: syncedAtIso });

  for (const p of pull.changes.products) tx.objectStore('products').put(p);
  for (const u of pull.changes.product_units) tx.objectStore('product_units').put(u);
  for (const c of pull.changes.customers) tx.objectStore('customers').put(c);
  for (const b of pull.changes.stock_balances) {
    tx.objectStore('stock_balances').put({
      ...b,
      key: balanceKey(b.outlet_id, b.product_id),
    });
  }
  for (const r of pull.changes.receivables) tx.objectStore('receivables').put(r);
  for (const cf of pull.changes.conflicts) tx.objectStore('conflicts').put(cf);

  await txDone(tx);
}

export async function verifyPinOffline(
  pin: string,
  users: UserAccount[],
  minRole: UserRole,
): Promise<UserAccount | null> {
  const eligible = users.filter((u) =>
    minRole === 'OWNER' ? u.role === 'OWNER' : u.role === 'OWNER' || u.role === 'ADMIN',
  );
  const enc = new TextEncoder();
  for (const u of eligible) {
    if (!u.offline_pin_salt || !u.offline_pin_digest) continue;
    const data = enc.encode(`${u.offline_pin_salt}:${pin}`);
    const digestBuf = await crypto.subtle.digest('SHA-256', data);
    const hex = Array.from(new Uint8Array(digestBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    if (hex === u.offline_pin_digest) return u;
  }
  return null;
}

export async function verifyUserLoginOffline(
  username: string,
  pin: string,
  users: UserAccount[],
): Promise<UserAccount | null> {
  const clean = username.trim().toLowerCase();
  const target = users.find((u) => u.is_active && u.username.toLowerCase() === clean);
  if (!target || !target.offline_pin_salt || !target.offline_pin_digest) return null;
  const enc = new TextEncoder();
  const data = enc.encode(`${target.offline_pin_salt}:${pin}`);
  const digestBuf = await crypto.subtle.digest('SHA-256', data);
  const hex = Array.from(new Uint8Array(digestBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return hex === target.offline_pin_digest ? target : null;
}

export async function clearAllLocalData(): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction([...STORES], 'readwrite');
  for (const s of STORES) {
    tx.objectStore(s).clear();
  }
  await txDone(tx);
}
