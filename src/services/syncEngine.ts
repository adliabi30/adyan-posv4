import type {
  BootstrapResponse,
  SyncPullResponse,
  SyncPushItem,
  SyncPushResponse,
  SyncQueueItem,
} from '../shared/types';
import {
  applyPullChangesLocal,
  readLocalSnapshot,
  updateQueueItemsLocal,
  writeBootstrapToLocal,
} from '../db/localDb';

const BACKOFF_SECONDS = [5, 15, 45, 120, 300];

export function computeNextRetryIso(retryCount: number): string {
  const idx = Math.min(retryCount, BACKOFF_SECONDS.length - 1);
  const delayMs = BACKOFF_SECONDS[idx] * 1000;
  return new Date(Date.now() + delayMs).toISOString();
}

export async function bootstrapFromServer(): Promise<BootstrapResponse> {
  const res = await fetch('/api/v1/sync/bootstrap');
  if (!res.ok) {
    throw new Error(`Bootstrap gagal (${res.status})`);
  }
  const data = (await res.json()) as BootstrapResponse;
  await writeBootstrapToLocal(data);
  return data;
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
  let conflictsDetected = 0;
  const errors: string[] = [];

  if (dueItems.length > 0) {
    // Mark SYNCING locally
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
          conflictsDetected += r.warnings.length;
          return {
            ...orig,
            status: 'SYNCED',
            last_error: `Konflik: ${r.warnings.map((w) => w.conflict_type).join(', ')}`,
            next_retry_at: null,
          };
        }
        // REJECTED_PERMANENT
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

  // Pull delta changes using monotonic server_seq cursor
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
