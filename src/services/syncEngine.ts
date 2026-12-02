import type {
  BootstrapResponse,
  SyncPullResponse,
  SyncPushItem,
  SyncPushResponse,
  SyncQueueItem,
  UserAccount,
  UserRole,
} from '../shared/types';
import {
  applyPullChangesLocal,
  readLocalSnapshot,
  updateQueueItemsLocal,
  writeBootstrapToLocal,
} from '../db/localDb';

const BACKOFF_SECONDS = [5, 15, 45, 120, 300];
const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const OUTLET_ID = '22222222-2222-4222-8222-222222222222';

function isGitHubPagesStaticHost(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hostname.endsWith('github.io');
}

async function createPrototypePinDigest(pin: string, salt: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const enc = new TextEncoder().encode(`${salt}:${pin}`);
    const buf = await crypto.subtle.digest('SHA-256', enc);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return `${salt}:${pin}`;
}

async function buildPrototypeBootstrap(): Promise<BootstrapResponse> {
  const now = new Date().toISOString();
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3600 * 1000).toISOString();
  const daysAgo = (d: number) => new Date(Date.now() - d * 86400 * 1000).toISOString().slice(0, 10);
  const daysAhead = (d: number) => new Date(Date.now() + d * 86400 * 1000).toISOString().slice(0, 10);

  const makeProtoUser = async (
    id: string,
    name: string,
    username: string,
    role: UserRole,
    pin: string,
  ): Promise<UserAccount> => {
    const salt = `proto-salt-${username}`;
    const digest = await createPrototypePinDigest(pin, salt);
    return {
      id,
      tenant_id: TENANT_ID,
      outlet_id: role === 'OWNER' ? null : OUTLET_ID,
      name,
      username,
      role,
      is_active: true,
      offline_pin_salt: salt,
      offline_pin_digest: digest,
      updated_at: hoursAgo(240),
    };
  };

  const users = await Promise.all([
    makeProtoUser('33333333-3333-4333-8333-333333333301', 'Hendra Wijaya', 'owner', 'OWNER', '1234'),
    makeProtoUser('33333333-3333-4333-8333-333333333302', 'Siti Rahma', 'admin', 'ADMIN', '1234'),
    makeProtoUser('33333333-3333-4333-8333-333333333303', 'Budi Santoso', 'kasir1', 'CASHIER', '0000'),
  ]);

  const products: BootstrapResponse['products'] = [
    {
      id: 'prod-beras-pandan',
      tenant_id: TENANT_ID,
      category_id: 'cat-1',
      sku: 'BRS-001',
      name: 'Beras Pandan Wangi Premium',
      base_unit: 'kg',
      cost_price: 13200,
      min_stock: 25,
      is_active: true,
      server_seq: 101,
      updated_at: hoursAgo(48),
      deleted_at: null,
    },
    {
      id: 'prod-gula-gulaku',
      tenant_id: TENANT_ID,
      category_id: 'cat-1',
      sku: 'GLP-002',
      name: 'Gula Pasir Kristal Putih',
      base_unit: 'kg',
      cost_price: 15500,
      min_stock: 15,
      is_active: true,
      server_seq: 102,
      updated_at: hoursAgo(48),
      deleted_at: null,
    },
    {
      id: 'prod-minyak-bimoli',
      tenant_id: TENANT_ID,
      category_id: 'cat-2',
      sku: 'MYK-004',
      name: 'Minyak Goreng Bimoli 2L',
      base_unit: 'pcs',
      cost_price: 33500,
      min_stock: 12,
      is_active: true,
      server_seq: 103,
      updated_at: hoursAgo(48),
      deleted_at: null,
    },
    {
      id: 'prod-indomie-goreng',
      tenant_id: TENANT_ID,
      category_id: 'cat-4',
      sku: 'MIE-006',
      name: 'Indomie Mi Goreng Spesial',
      base_unit: 'pcs',
      cost_price: 2750,
      min_stock: 40,
      is_active: true,
      server_seq: 104,
      updated_at: hoursAgo(48),
      deleted_at: null,
    },
    {
      id: 'prod-aqua-600',
      tenant_id: TENANT_ID,
      category_id: 'cat-3',
      sku: 'MNM-007',
      name: 'Air Mineral Aqua 600ml',
      base_unit: 'pcs',
      cost_price: 2400,
      min_stock: 24,
      is_active: true,
      server_seq: 105,
      updated_at: hoursAgo(48),
      deleted_at: null,
    },
    {
      id: 'prod-rinso-770',
      tenant_id: TENANT_ID,
      category_id: 'cat-5',
      sku: 'RNS-010',
      name: 'Rinso Anti Noda 770g',
      base_unit: 'pcs',
      cost_price: 22500,
      min_stock: 6,
      is_active: true,
      server_seq: 106,
      updated_at: hoursAgo(48),
      deleted_at: null,
    },
  ];

  const initialQty: Record<string, number> = {
    'prod-beras-pandan': 82.5,
    'prod-gula-gulaku': 34,
    'prod-minyak-bimoli': 28,
    'prod-indomie-goreng': 145,
    'prod-aqua-600': 72,
    'prod-rinso-770': 5,
  };

  return {
    outlet: {
      id: OUTLET_ID,
      tenant_id: TENANT_ID,
      name: 'Toko Berkah Sembako — Outlet Utama (Prototype)',
      address: 'Jl. Raya Pasar Minggu No. 42, Jakarta Selatan',
      phone: '0812-8890-4412',
      allow_negative_stock: true,
      created_at: hoursAgo(720),
    },
    users,
    categories: [
      { id: 'cat-1', tenant_id: TENANT_ID, name: 'Beras & Pokok', updated_at: hoursAgo(200) },
      { id: 'cat-2', tenant_id: TENANT_ID, name: 'Minyak & Bumbu', updated_at: hoursAgo(200) },
      { id: 'cat-3', tenant_id: TENANT_ID, name: 'Minuman', updated_at: hoursAgo(200) },
      { id: 'cat-4', tenant_id: TENANT_ID, name: 'Mi & Snack', updated_at: hoursAgo(200) },
      { id: 'cat-5', tenant_id: TENANT_ID, name: 'Kebutuhan Rumah', updated_at: hoursAgo(200) },
    ],
    products,
    product_units: [
      {
        id: 'u-beras-kg',
        product_id: 'prod-beras-pandan',
        unit_name: 'Kg (Eceran)',
        conversion_factor: 1,
        sell_price: 15500,
        barcode: '899100100101',
        is_default: true,
        server_seq: 101,
        updated_at: hoursAgo(48),
        deleted_at: null,
      },
      {
        id: 'u-beras-5kg',
        product_id: 'prod-beras-pandan',
        unit_name: 'Karung 5 Kg',
        conversion_factor: 5,
        sell_price: 75000,
        barcode: '899100100105',
        is_default: false,
        server_seq: 101,
        updated_at: hoursAgo(48),
        deleted_at: null,
      },
      {
        id: 'u-gula-kg',
        product_id: 'prod-gula-gulaku',
        unit_name: 'Kg',
        conversion_factor: 1,
        sell_price: 18000,
        barcode: '899100100201',
        is_default: true,
        server_seq: 102,
        updated_at: hoursAgo(48),
        deleted_at: null,
      },
      {
        id: 'u-minyak-pcs',
        product_id: 'prod-minyak-bimoli',
        unit_name: 'Pouch 2L',
        conversion_factor: 1,
        sell_price: 37500,
        barcode: '899269640101',
        is_default: true,
        server_seq: 103,
        updated_at: hoursAgo(48),
        deleted_at: null,
      },
      {
        id: 'u-indomie-pcs',
        product_id: 'prod-indomie-goreng',
        unit_name: 'Bungkus',
        conversion_factor: 1,
        sell_price: 3500,
        barcode: '089686010947',
        is_default: true,
        server_seq: 104,
        updated_at: hoursAgo(48),
        deleted_at: null,
      },
      {
        id: 'u-aqua-pcs',
        product_id: 'prod-aqua-600',
        unit_name: 'Botol',
        conversion_factor: 1,
        sell_price: 3500,
        barcode: '888600810105',
        is_default: true,
        server_seq: 105,
        updated_at: hoursAgo(48),
        deleted_at: null,
      },
      {
        id: 'u-rinso-pcs',
        product_id: 'prod-rinso-770',
        unit_name: 'Bag 770g',
        conversion_factor: 1,
        sell_price: 26500,
        barcode: '899999950101',
        is_default: true,
        server_seq: 106,
        updated_at: hoursAgo(48),
        deleted_at: null,
      },
    ],
    stock_balances: products.map((p, i) => ({
      outlet_id: OUTLET_ID,
      product_id: p.id,
      qty_on_hand: initialQty[p.id] ?? 0,
      server_seq: 110 + i,
      updated_at: hoursAgo(12),
    })),
    stock_movements: [],
    customers: [
      {
        id: 'cust-warung-bu-ani',
        tenant_id: TENANT_ID,
        name: 'Warung Makan Bu Ani',
        phone: '0813-4421-9012',
        address: 'Gg. Mawar No. 14',
        credit_limit: 500000,
        server_seq: 120,
        updated_at: hoursAgo(36),
        deleted_at: null,
      },
      {
        id: 'cust-pak-rt',
        tenant_id: TENANT_ID,
        name: 'Pak Slamet (RT 04)',
        phone: '0856-7712-3301',
        address: 'Jl. Melati Blok C2',
        credit_limit: 300000,
        server_seq: 121,
        updated_at: hoursAgo(36),
        deleted_at: null,
      },
    ],
    sales: [],
    receivables: [
      {
        id: 'rec-proto-1',
        tenant_id: TENANT_ID,
        outlet_id: OUTLET_ID,
        customer_id: 'cust-warung-bu-ani',
        sale_id: 'sale-proto-1',
        receipt_number: 'INV-D01-PROTO-0001',
        principal_amount: 150000,
        paid_amount: 0,
        status: 'UNPAID',
        due_date: daysAhead(7),
        server_seq: 130,
        created_at: hoursAgo(2),
      },
      {
        id: 'rec-proto-2',
        tenant_id: TENANT_ID,
        outlet_id: OUTLET_ID,
        customer_id: 'cust-pak-rt',
        sale_id: 'sale-proto-0',
        receipt_number: 'INV-D01-PROTO-0000',
        principal_amount: 120000,
        paid_amount: 70000,
        status: 'PARTIAL',
        due_date: daysAgo(1),
        server_seq: 131,
        created_at: hoursAgo(168),
      },
    ],
    receivable_payments: [],
    expenses: [],
    cashier_shifts: [
      {
        id: 'shift-proto-1',
        outlet_id: OUTLET_ID,
        user_id: '33333333-3333-4333-8333-333333333303',
        user_name: 'Budi Santoso',
        device_id: 'device-proto-ghpages',
        opening_cash: 300000,
        closing_cash_expected: null,
        closing_cash_actual: null,
        status: 'OPEN',
        opened_at: hoursAgo(3),
        closed_at: null,
        idempotency_key: 'idem-shift-proto-1',
      },
    ],
    conflicts: [],
    audit_logs: [],
    pull_cursor: 140,
  };
}

export function computeNextRetryIso(retryCount: number): string {
  const idx = Math.min(retryCount, BACKOFF_SECONDS.length - 1);
  const delayMs = BACKOFF_SECONDS[idx] * 1000;
  return new Date(Date.now() + delayMs).toISOString();
}

export async function bootstrapFromServer(): Promise<BootstrapResponse> {
  try {
    const res = await fetch('/api/v1/sync/bootstrap');
    if (!res.ok) {
      if (isGitHubPagesStaticHost() || res.status === 404) {
        const fallbackData = await buildPrototypeBootstrap();
        await writeBootstrapToLocal(fallbackData);
        return fallbackData;
      }
      throw new Error(`Bootstrap gagal (${res.status})`);
    }
    const data = (await res.json()) as BootstrapResponse;
    await writeBootstrapToLocal(data);
    return data;
  } catch (err) {
    if (isGitHubPagesStaticHost()) {
      const fallbackData = await buildPrototypeBootstrap();
      await writeBootstrapToLocal(fallbackData);
      return fallbackData;
    }
    throw err;
  }
}

export async function runHybridSyncCycle(params: {
  token: string;
  isSimulatedOffline: boolean;
}): Promise<{
  pushed: number;
  conflictsDetected: number;
  pulledChanges: number;
  errors: string[];
}> {
  if (params.isSimulatedOffline || !navigator.onLine) {
    throw new Error('Perangkat sedang offline');
  }

  const snapshot = await readLocalSnapshot();
  if (!snapshot.outlet) {
    throw new Error('Data outlet lokal belum diinisialisasi');
  }

  const now = Date.now();
  const dueItems = snapshot.sync_queue
    .filter((q) => {
      if (q.status === 'PENDING') return true;
      if (q.status === 'FAILED') {
        if (q.last_error?.startsWith('PERMANENT:')) return false;
        if (!q.next_retry_at) return true;
        return new Date(q.next_retry_at).getTime() <= now;
      }
      return false;
    })
    .slice(0, 50);

  let pushed = 0;
  const conflictsDetected = 0;
  const errors: string[] = [];

  if (isGitHubPagesStaticHost()) {
    if (dueItems.length > 0) {
      const syncedItems: SyncQueueItem[] = dueItems.map((orig) => ({
        ...orig,
        status: 'SYNCED',
        last_error: 'Mode Prototype (GitHub Pages)',
        next_retry_at: null,
      }));
      await updateQueueItemsLocal(syncedItems);
      pushed = dueItems.length;
    }
    const emptyPull: SyncPullResponse = {
      next_cursor: snapshot.pullCursor,
      has_more: false,
      changes: {
        products: [],
        product_units: [],
        customers: [],
        stock_balances: [],
        receivables: [],
        conflicts: [],
      },
      conflicts_unresolved_count: 0,
    };
    await applyPullChangesLocal(emptyPull, new Date().toISOString());
    return { pushed, conflictsDetected, pulledChanges: 0, errors };
  }

  if (dueItems.length > 0) {
    const syncingMarked: SyncQueueItem[] = dueItems.map((it) => ({
      ...it,
      status: 'SYNCING',
    }));
    await updateQueueItemsLocal(syncingMarked);

    const pushPayload: SyncPushItem[] = dueItems.map((q) => ({
      queue_id: q.id,
      entity_type: q.entity_type,
      entity_id: q.entity_id,
      idempotency_key: q.idempotency_key,
      device_created_at: q.created_at,
      payload: JSON.parse(q.payload_json),
    }));

    try {
      const res = await fetch('/api/v1/sync/push', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.token}`,
          'X-Device-Id': snapshot.deviceId,
          'X-Outlet-Id': snapshot.outlet.id,
        },
        body: JSON.stringify({
          device_id: snapshot.deviceId,
          outlet_id: snapshot.outlet.id,
          items: pushPayload,
        }),
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const pushResult = (await res.json()) as SyncPushResponse;
      const resultMap = new Map(pushResult.results.map((r) => [r.queue_id, r]));

      const updatedQueue: SyncQueueItem[] = dueItems.map((orig) => {
        const r = resultMap.get(orig.id);
        if (!r) return orig;
        if (r.status === 'SYNCED' || r.status === 'DUPLICATE_IGNORED') {
          pushed += 1;
          return { ...orig, status: 'SYNCED', last_error: null, next_retry_at: null };
        }
        if (r.status === 'SYNCED_WITH_CONFLICT') {
          pushed += 1;
          return {
            ...orig,
            status: 'SYNCED',
            last_error: `Konflik: ${r.warnings.map((w) => w.conflict_type).join(', ')}`,
            next_retry_at: null,
          };
        }
        errors.push(`${orig.entity_type}: ${r.message ?? r.error_code}`);
        return {
          ...orig,
          status: 'FAILED',
          retry_count: orig.retry_count + 1,
          next_retry_at: null,
          last_error: `PERMANENT: ${r.message ?? r.error_code}`,
        };
      });

      await updateQueueItemsLocal(updatedQueue);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error';
      const failedItems: SyncQueueItem[] = dueItems.map((orig) => {
        const nextRetryCount = orig.retry_count + 1;
        return {
          ...orig,
          status: 'FAILED',
          retry_count: nextRetryCount,
          next_retry_at: computeNextRetryIso(nextRetryCount - 1),
          last_error: msg,
        };
      });
      await updateQueueItemsLocal(failedItems);
      throw err;
    }
  }

  const pullRes = await fetch(
    `/api/v1/sync/pull?outlet_id=${encodeURIComponent(snapshot.outlet.id)}&cursor=${snapshot.pullCursor}`,
    {
      headers: {
        Authorization: `Bearer ${params.token}`,
        'X-Device-Id': snapshot.deviceId,
        'X-Outlet-Id': snapshot.outlet.id,
      },
    },
  );
  if (!pullRes.ok) {
    throw new Error(`Pull gagal (${pullRes.status})`);
  }
  const pullData = (await pullRes.json()) as SyncPullResponse;
  await applyPullChangesLocal(pullData, new Date().toISOString());

  const pulledChanges =
    pullData.changes.products.length +
    pullData.changes.product_units.length +
    pullData.changes.customers.length +
    pullData.changes.stock_balances.length +
    pullData.changes.receivables.length;

  return { pushed, conflictsDetected, pulledChanges, errors };
}
