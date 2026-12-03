import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Database,
  KeyRound,
  RefreshCw,
  Shield,
} from 'lucide-react';
import type {
  Sale,
  SyncConflictLog,
  SyncQueueItem,
  UserAccount,
  UserRole,
} from '../shared/types';
import { formatDateTime, formatRupiah } from '../utils/format';

interface CloudSnapshot {
  server_seq: number;
  sales_count: number;
  completed_sales_count: number;
  gross_sales: number;
  total_expenses: number;
  open_receivables: number;
  stock_movements_count: number;
  unresolved_conflicts_count: number;
  conflicts: SyncConflictLog[];
}

interface SyncEngineViewProps {
  mode: 'SYNC' | 'SETTINGS';
  deviceId: string;
  pullCursor: number;
  lastSuccessfulSyncAt: string | null;
  isSimulatedOffline: boolean;
  isSyncing: boolean;
  syncQueue: SyncQueueItem[];
  localSales: Sale[];
  localGrossSales: number;
  localExpensesTotal: number;
  localOpenReceivables: number;
  localMovementsCount: number;
  users: UserAccount[];
  currentUser: UserAccount;
  token: string;
  onToggleOffline: () => void;
  onTriggerSync: () => Promise<void>;
  onSwitchUser: (user: UserAccount) => Promise<void>;
  onResetLocalDemo: () => Promise<void>;
  onRefreshLocal: () => Promise<void>;
}

const roleLabels: Record<UserRole, string> = {
  OWNER: 'Pemilik (Owner)',
  ADMIN: 'Admin Toko',
  CASHIER: 'Kasir',
};

export const SyncEngineView: React.FC<SyncEngineViewProps> = ({
  mode,
  deviceId,
  pullCursor,
  lastSuccessfulSyncAt,
  isSimulatedOffline,
  isSyncing,
  syncQueue,
  localSales,
  localGrossSales,
  localExpensesTotal,
  localOpenReceivables,
  localMovementsCount,
  users,
  currentUser,
  token,
  onToggleOffline,
  onTriggerSync,
  onSwitchUser,
  onResetLocalDemo,
  onRefreshLocal,
}) => {
  const [cloudSnap, setCloudSnap] = useState<CloudSnapshot | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [pinEditUserId, setPinEditUserId] = useState(users[0]?.id ?? '');
  const [newPinInput, setNewPinInput] = useState('');
  const [pinMsg, setPinMsg] = useState<string | null>(null);

  const loadCloudSnapshot = async () => {
    if (isSimulatedOffline || !navigator.onLine) {
      setCloudError('Mode Offline aktif — tidak dapat mengambil snapshot server.');
      return;
    }
    try {
      setCloudError(null);
      const res = await fetch('/api/v1/cloud/snapshot');
      if (!res.ok) throw new Error('Gagal memuat snapshot server');
      setCloudSnap((await res.json()) as CloudSnapshot);
    } catch (e) {
      setCloudError(e instanceof Error ? e.message : 'Error');
    }
  };

  useEffect(() => {
    if (mode === 'SYNC') {
      void loadCloudSnapshot();
    }
  }, [mode, isSimulatedOffline, lastSuccessfulSyncAt]);

  const handleResolveConflict = async (conflictId: string) => {
    if (isSimulatedOffline || !token) return;
    const res = await fetch('/api/v1/cloud/resolve-conflict', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ conflict_id: conflictId }),
    });
    if (res.ok) {
      await onTriggerSync();
      await loadCloudSnapshot();
    }
  };

  const handleUpdatePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinMsg(null);
    try {
      const res = await fetch('/api/v1/auth/update-pin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ target_user_id: pinEditUserId, new_pin: newPinInput }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setPinMsg(data.error ?? 'Gagal mengubah PIN');
        return;
      }
      setNewPinInput('');
      setPinMsg('PIN berhasil diperbarui di server (scrypt) dan akan tersinkron ke perangkat.');
      await onRefreshLocal();
    } catch {
      setPinMsg('Tidak dapat terhubung ke server.');
    }
  };

  const pendingCount = syncQueue.filter((q) => q.status === 'PENDING' || q.status === 'FAILED').length;
  const isParityMatched =
    cloudSnap !== null &&
    cloudSnap.gross_sales === localGrossSales &&
    cloudSnap.total_expenses === localExpensesTotal &&
    cloudSnap.open_receivables === localOpenReceivables &&
    pendingCount === 0;

  if (mode === 'SETTINGS') {
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Role Switcher for Testing RBAC */}
          <div className="rounded-xl border border-[#E0E0E0] bg-white p-5 lg:col-span-6">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-[#A51E25]" />
              <h3 className="text-sm font-bold text-[#171717]">Simulasi Peran Pengguna (RBAC)</h3>
            </div>
            <p className="mt-1 text-xs text-[#424242]">
              {currentUser.role === 'OWNER'
                ? 'Sebagai Pemilik, Anda dapat berpindah peran langsung untuk menguji pembatasan akses HPP, Void, Diskon, dan Laporan Laba Kotor.'
                : 'Untuk berpindah ke akun dengan hak akses lebih tinggi, silakan gunakan tombol Keluar dan masuk melalui halaman Login.'}
            </p>
            <div className="mt-4 space-y-2.5">
              {users.map((u) => {
                const active = u.id === currentUser.id;
                const canSwitch = !active && currentUser.role === 'OWNER';
                return (
                  <div
                    key={u.id}
                    className={`flex items-center justify-between rounded-lg border p-3 ${
                      active
                        ? 'border-[#A51E25] bg-[#F4F4F2]'
                        : 'border-[#E0E0E0] bg-white'
                    }`}
                  >
                    <div>
                      <p className="text-xs font-bold text-[#171717]">{u.name}</p>
                      <p className="text-[11px] text-[#424242]">
                        @{u.username} · {roleLabels[u.role]}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!canSwitch}
                      onClick={() => void onSwitchUser(u)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                        active
                          ? 'bg-[#A51E25] text-white'
                          : canSwitch
                            ? 'border border-[#E0E0E0] bg-white text-[#171717] hover:bg-[#F4F4F2]'
                            : 'border border-[#E0E0E0] bg-[#F4F4F2] text-[#9E9E9E] cursor-not-allowed'
                      }`}
                    >
                      {active ? 'Aktif' : currentUser.role === 'OWNER' ? 'Masuk Sebagai' : 'Terkunci'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* PIN Management (Owner only) */}
          <div className="rounded-xl border border-[#E0E0E0] bg-white p-5 lg:col-span-6">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#A51E25]" />
              <h3 className="text-sm font-bold text-[#171717]">Kelola PIN Otorisasi Staf</h3>
            </div>
            <p className="mt-1 text-xs text-[#424242]">
              Hanya Pemilik (Owner) yang dapat memperbarui PIN supervisor (disimpan dengan hash scrypt di server).
            </p>
            {currentUser.role !== 'OWNER' ? (
              <p className="mt-4 rounded-lg border border-[#FF8A00]/45 bg-[#FF8A00]/12 p-3 text-xs font-medium text-[#171717]">
                Pindah ke akun Pemilik (Hendra Wijaya) untuk mengubah PIN staf.
              </p>
            ) : (
              <form onSubmit={handleUpdatePin} className="mt-4 space-y-3 text-xs">
                <div>
                  <label className="font-semibold text-[#424242]">Pilih Pengguna</label>
                  <select
                    value={pinEditUserId}
                    onChange={(e) => setPinEditUserId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 text-xs text-[#171717] focus:outline-none"
                  >
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({roleLabels[u.role]})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-[#424242]">PIN Baru (4–6 digit angka)</label>
                  <input
                    type="password"
                    inputMode="numeric"
                    required
                    pattern="\d{4,6}"
                    value={newPinInput}
                    onChange={(e) => setNewPinInput(e.target.value.replace(/\D/g, ''))}
                    placeholder="Contoh: 5678"
                    className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 font-mono text-sm text-[#171717] focus:border-[#171717] focus:outline-none"
                  />
                </div>
                {pinMsg && <p className="text-xs font-medium text-[#009688]">{pinMsg}</p>}
                <button
                  type="submit"
                  disabled={isSimulatedOffline}
                  className="rounded-lg bg-[#171717] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2D3E50] disabled:opacity-40"
                >
                  Simpan PIN ke Server
                </button>
              </form>
            )}

            <div className="mt-6 border-t border-[#E0E0E0] pt-4">
              <p className="text-xs font-semibold text-[#171717]">Reset Data Lokal (IndexedDB)</p>
              <p className="mt-0.5 text-[11px] text-[#424242]">
                Mengunduh ulang data awal bersih dari server via{' '}
                <span className="font-mono">/api/v1/sync/bootstrap</span>.
              </p>
              <button
                type="button"
                disabled={isSimulatedOffline}
                onClick={() => void onResetLocalDemo()}
                className="mt-2.5 rounded-lg border border-[#E53935]/40 bg-[#E53935]/10 px-3 py-1.5 text-xs font-semibold text-[#A51E25] hover:bg-[#E53935]/15 disabled:opacity-40"
              >
                Bootstrap Ulang Database Lokal
              </button>
            </div>
          </div>
        </div>

        {/* RBAC Matrix Reference */}
        <div className="rounded-xl border border-[#E0E0E0] bg-white p-5">
          <h3 className="text-sm font-bold text-[#171717]">Matriks Hak Akses Aktif</h3>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E0E0E0] bg-[#F4F4F2] text-[#424242]">
                  <th className="px-4 py-2.5 font-semibold">Modul / Aktivitas</th>
                  <th className="px-4 py-2.5 font-semibold">Pemilik (Owner)</th>
                  <th className="px-4 py-2.5 font-semibold">Admin Toko</th>
                  <th className="px-4 py-2.5 font-semibold">Kasir (Cashier)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E0E0E0] text-[#424242]">
                <tr>
                  <td className="px-4 py-2 font-medium text-[#171717]">Tampilan Dashboard Awal</td>
                  <td className="px-4 py-2 font-semibold text-[#009688]">Dashboard Pemilik</td>
                  <td className="px-4 py-2 font-semibold text-[#2D3E50]">Dashboard Admin</td>
                  <td className="px-4 py-2 font-semibold text-[#A51E25]">Terminal Kasir &amp; Shift</td>
                </tr>
                <tr>
                  <td className="px-4 py-2 font-medium text-[#171717]">Akses Harga Modal / HPP &amp; Stok</td>
                  <td className="px-4 py-2 font-semibold text-[#009688]">Penuh</td>
                  <td className="px-4 py-2 font-semibold text-[#009688]">Penuh</td>
                  <td className="px-4 py-2 font-semibold text-[#E53935]">Menu Tersembunyi</td>
                </tr>
                <tr>
                  <td className="px-4 py-2 font-medium text-[#171717]">
                    Laporan Laba Kotor &amp; Audit Sensitif
                  </td>
                  <td className="px-4 py-2 font-semibold text-[#009688]">Penuh</td>
                  <td className="px-4 py-2 font-semibold text-[#E53935]">Disembunyikan</td>
                  <td className="px-4 py-2 font-semibold text-[#FF8A00]">
                    Ringkasan Shift Sendiri
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-2 font-medium text-[#171717]">
                    Void Transaksi &amp; Diskon &gt; Rp 5.000
                  </td>
                  <td className="px-4 py-2 font-semibold text-[#009688]">Penuh</td>
                  <td className="px-4 py-2 font-semibold text-[#2D3E50]">Dengan PIN</td>
                  <td className="px-4 py-2 font-semibold text-[#FF8A00]">Wajib PIN Supervisor</td>
                </tr>
                <tr>
                  <td className="px-4 py-2 font-medium text-[#171717]">
                    Sinkronisasi Cloud &amp; Kelola PIN Staf
                  </td>
                  <td className="px-4 py-2 font-semibold text-[#009688]">Penuh</td>
                  <td className="px-4 py-2 font-semibold text-[#E53935]">Disembunyikan</td>
                  <td className="px-4 py-2 font-semibold text-[#E53935]">Disembunyikan</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // SYNC ENGINE VIEW
  return (
    <div className="space-y-5">
      {/* Control Banner */}
      <div className="flex flex-col gap-4 rounded-xl border border-[#E0E0E0] bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            {isSimulatedOffline ? (
              <CloudOff className="h-5 w-5 text-[#FF8A00]" />
            ) : (
              <Cloud className="h-5 w-5 text-[#009688]" />
            )}
            <h3 className="text-base font-bold text-[#171717]">
              {isSimulatedOffline
                ? 'Simulasi Offline Aktif — Seluruh Transaksi Masuk Antrean Lokal'
                : 'Terhubung ke Cloud Server (/api/v1/sync)'}
            </h3>
          </div>
          <p className="mt-1 font-mono text-xs text-[#424242] tabular-nums">
            Device ID: {deviceId.slice(0, 8)} · Cursor server_seq: {pullCursor} · Terakhir Sync:{' '}
            {formatDateTime(lastSuccessfulSyncAt)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleOffline}
            className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold whitespace-nowrap ${
              isSimulatedOffline
                ? 'border-[#009688]/40 bg-[#009688]/10 text-[#171717] hover:bg-[#009688]/15'
                : 'border-[#E53935]/40 bg-[#E53935]/10 text-[#A51E25] hover:bg-[#E53935]/15'
            }`}
          >
            {isSimulatedOffline ? (
              <>
                <Cloud className="h-4 w-4 text-[#009688]" />
                Sambungkan Internet
              </>
            ) : (
              <>
                <CloudOff className="h-4 w-4 text-[#E53935]" />
                Putuskan Internet (Uji Offline)
              </>
            )}
          </button>

          <button
            type="button"
            disabled={isSimulatedOffline || isSyncing}
            onClick={() => void onTriggerSync()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#171717] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2D3E50] disabled:opacity-45 whitespace-nowrap"
          >
            <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
            {isSyncing ? 'Menyinkronkan...' : `Sync Sekarang (${pendingCount} Antrean)`}
          </button>
        </div>
      </div>

      {/* Local IndexedDB vs Cloud Server Parity Check */}
      <div className="rounded-xl border border-[#E0E0E0] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-[#A51E25]" />
            <h3 className="text-sm font-bold text-[#171717]">
              Verifikasi Paritas Data: IndexedDB Lokal vs Cloud Server
            </h3>
          </div>
          {isParityMatched ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#009688]">
              <CheckCircle2 className="h-4 w-4" />
              Identik 100% (Tersinkron Penuh)
            </span>
          ) : (
            <span className="text-xs font-semibold text-[#FF8A00]">
              {isSimulatedOffline
                ? 'Menunggu koneksi kembali online'
                : pendingCount > 0
                  ? `${pendingCount} item belum tersinkron`
                  : 'Memeriksa paritas...'}
            </span>
          )}
        </div>

        {cloudError ? (
          <p className="mt-3 text-xs text-[#424242]">{cloudError}</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-[#E0E0E0] bg-[#F4F4F2] text-[#424242]">
                  <th className="px-4 py-2.5 font-semibold">Metrik Finansial &amp; Ledger</th>
                  <th className="px-4 py-2.5 text-right font-semibold">
                    Database Lokal (IndexedDB)
                  </th>
                  <th className="px-4 py-2.5 text-right font-semibold">Cloud Server (API)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E0E0E0]">
                <tr>
                  <td className="px-4 py-2.5 font-medium text-[#424242]">Total Struk Penjualan</td>
                  <td className="px-4 py-2.5 text-right font-mono font-bold text-[#171717]">
                    {localSales.length}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono font-bold text-[#171717]">
                    {cloudSnap?.sales_count ?? '—'}
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-2.5 font-medium text-[#424242]">Total Omzet Selesai</td>
                  <td className="px-4 py-2.5 text-right font-mono font-bold text-[#171717]">
                    {formatRupiah(localGrossSales)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono font-bold text-[#171717]">
                    {cloudSnap ? formatRupiah(cloudSnap.gross_sales) : '—'}
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-2.5 font-medium text-[#424242]">Sisa Piutang (Kasbon)</td>
                  <td className="px-4 py-2.5 text-right font-mono font-bold text-[#171717]">
                    {formatRupiah(localOpenReceivables)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono font-bold text-[#171717]">
                    {cloudSnap ? formatRupiah(cloudSnap.open_receivables) : '—'}
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-2.5 font-medium text-[#424242]">Total Pengeluaran</td>
                  <td className="px-4 py-2.5 text-right font-mono font-bold text-[#171717]">
                    {formatRupiah(localExpensesTotal)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono font-bold text-[#171717]">
                    {cloudSnap ? formatRupiah(cloudSnap.total_expenses) : '—'}
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-2.5 font-medium text-[#424242]">
                    Catatan Mutasi Stok (Ledger)
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono font-bold text-[#171717]">
                    {localMovementsCount}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono font-bold text-[#171717]">
                    {cloudSnap?.stock_movements_count ?? '—'}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Conflict Logs */}
      {cloudSnap && cloudSnap.conflicts.length > 0 && (
        <div className="rounded-xl border border-[#E53935]/40 bg-white p-5">
          <div className="flex items-center gap-2 text-[#A51E25]">
            <AlertTriangle className="h-4 w-4 text-[#E53935]" />
            <h3 className="text-sm font-bold">
              Log Konflik Sinkronisasi ({cloudSnap.unresolved_conflicts_count} Belum Diselesaikan)
            </h3>
          </div>
          <div className="mt-3 divide-y divide-[#E0E0E0] text-xs">
            {cloudSnap.conflicts.map((cf) => (
              <div key={cf.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div>
                  <p className="font-bold text-[#171717]">
                    {cf.conflict_type} · {String(cf.details.product_name ?? cf.entity_id)}
                  </p>
                  <p className="font-mono text-[11px] text-[#424242]">
                    Struk: {String(cf.details.receipt_number ?? '-')} · Saldo Akhir:{' '}
                    {String(cf.details.resulting_balance ?? '-')} · {formatDateTime(cf.created_at)}
                  </p>
                </div>
                {cf.resolved_at ? (
                  <span className="text-xs font-semibold text-[#009688]">Selesai Direkonsiliasi</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleResolveConflict(cf.id)}
                    className="rounded-lg border border-[#E0E0E0] px-3 py-1.5 text-xs font-semibold text-[#171717] hover:bg-[#F4F4F2]"
                  >
                    Tandai Selesai
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SyncQueue Table */}
      <div className="rounded-xl border border-[#E0E0E0] bg-white">
        <div className="border-b border-[#E0E0E0] px-4 py-3">
          <h3 className="text-sm font-bold text-[#171717]">
            Antrean Sinkronisasi Lokal (SyncQueue — {syncQueue.length} Total)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr className="border-b border-[#E0E0E0] bg-[#F4F4F2] text-[#424242]">
                <th className="px-4 py-3 font-semibold">Waktu Dibuat</th>
                <th className="px-4 py-3 font-semibold">Entitas</th>
                <th className="px-4 py-3 font-semibold">Idempotency Key</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Retry</th>
                <th className="px-4 py-3 font-semibold">Keterangan / Backoff</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E0E0E0]">
              {syncQueue.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-[#424242]">
                    Antrean sinkronisasi lokal kosong. Buat transaksi atau mutasi baru (coba dalam mode offline!).
                  </td>
                </tr>
              ) : (
                [...syncQueue]
                  .reverse()
                  .slice(0, 40)
                  .map((q) => (
                    <tr key={q.id} className="hover:bg-[#F4F4F2]/70">
                      <td className="px-4 py-2.5 font-mono text-[11px] text-[#424242] whitespace-nowrap">
                        {formatDateTime(q.created_at)}
                      </td>
                      <td className="px-4 py-2.5 font-mono font-bold text-[#171717]">
                        {q.entity_type}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-[#9E9E9E]">
                        {q.idempotency_key.slice(0, 14)}…
                      </td>
                      <td className="px-4 py-2.5 font-mono font-bold">
                        <span
                          className={
                            q.status === 'SYNCED'
                              ? 'text-[#009688]'
                              : q.status === 'FAILED'
                                ? 'text-[#E53935]'
                                : 'text-[#FF8A00]'
                          }
                        >
                          {q.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-[#171717]">
                        {q.retry_count}
                      </td>
                      <td className="px-4 py-2.5 text-[#424242]">
                        {q.last_error
                          ? q.last_error
                          : q.status === 'SYNCED'
                            ? 'Terkirim & terverifikasi server'
                            : 'Menunggu pengiriman batch'}
                      </td>
                    </tr>
                  ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
