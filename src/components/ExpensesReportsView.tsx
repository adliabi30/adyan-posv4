import React, { useMemo, useState } from 'react';
import { BarChart3, Lock, Plus, ReceiptText } from 'lucide-react';
import type {
  AuditLog,
  CashierShift,
  Expense,
  Outlet,
  ReceivablePayment,
  Sale,
  UserAccount,
} from '../shared/types';
import { formatDateTime, formatQty, formatRupiah, generateUuid } from '../utils/format';

interface ExpensesReportsViewProps {
  mode: 'EXPENSES' | 'REPORTS';
  outlet: Outlet;
  currentUser: UserAccount;
  activeShift: CashierShift | null;
  cashierShifts: CashierShift[];
  sales: Sale[];
  expenses: Expense[];
  receivablePayments: ReceivablePayment[];
  auditLogs: AuditLog[];
  onCommitExpense: (expense: Expense) => Promise<void>;
}

const EXPENSE_CATEGORIES = [
  'Kantong Plastik & Kemasan',
  'Listrik & Air',
  'Bensin & Ongkos Kirim',
  'Gaji Harian / Konsumsi',
  'Perawatan Toko',
  'Lain-lain',
];

export const ExpensesReportsView: React.FC<ExpensesReportsViewProps> = ({
  mode,
  outlet,
  currentUser,
  activeShift,
  cashierShifts,
  sales,
  expenses,
  receivablePayments,
  auditLogs,
  onCommitExpense,
}) => {
  const [expCategory, setExpCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [expAmount, setExpAmount] = useState('');
  const [expNotes, setExpNotes] = useState('');
  const [expFromDrawer, setExpFromDrawer] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const isCashier = currentUser.role === 'CASHIER';
  const canSeeGrossProfit = currentUser.role === 'OWNER' || currentUser.role === 'ADMIN';

  const scopedExpenses = useMemo(() => {
    if (!isCashier) return expenses;
    return expenses.filter((e) => e.user_id === currentUser.id);
  }, [currentUser.id, expenses, isCashier]);

  const scopedShifts = useMemo(() => {
    if (!isCashier) return cashierShifts;
    return cashierShifts.filter((s) => s.user_id === currentUser.id);
  }, [cashierShifts, currentUser.id, isCashier]);

  const metrics = useMemo(() => {
    const relevantSales = isCashier
      ? sales.filter((s) => s.cashier_id === currentUser.id)
      : sales;

    const completed = relevantSales.filter((s) => s.status === 'COMPLETED');
    const grossOmzet = completed.reduce((acc, s) => acc + s.grand_total, 0);

    let totalCogs = 0;
    let cashIn = 0;
    let nonCashIn = 0;
    let kasbonCreated = 0;
    const productStats = new Map<string, { name: string; qty: number; revenue: number }>();

    for (const s of completed) {
      for (const it of s.items) {
        totalCogs += it.qty * it.unit_cost;
        const prev = productStats.get(it.product_id) ?? {
          name: it.product_name_snapshot,
          qty: 0,
          revenue: 0,
        };
        prev.qty += it.qty * it.conversion_factor;
        prev.revenue += it.line_total;
        productStats.set(it.product_id, prev);
      }
      for (const p of s.payments) {
        if (p.method === 'CASH') cashIn += p.amount;
        else if (p.method === 'RECEIVABLE') kasbonCreated += p.amount;
        else nonCashIn += p.amount;
      }
    }

    const totalExpenses = scopedExpenses.reduce((acc, e) => acc + e.amount, 0);
    const totalReceivableCash = isCashier
      ? 0
      : receivablePayments.reduce((acc, rp) => acc + rp.amount, 0);
    const netCashFlow = cashIn + nonCashIn + totalReceivableCash - totalExpenses;
    const grossProfit = grossOmzet - totalCogs;

    const topProducts = Array.from(productStats.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);

    return {
      txCount: completed.length,
      voidCount: relevantSales.filter((s) => s.status === 'VOIDED').length,
      grossOmzet,
      grossProfit,
      cashIn,
      nonCashIn,
      kasbonCreated,
      totalExpenses,
      netCashFlow,
      topProducts,
    };
  }, [sales, scopedExpenses, receivablePayments, currentUser.id, isCashier]);

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(expAmount);
    if (!Number.isFinite(amount) || amount <= 0) return;
    setSubmitting(true);
    try {
      const expense: Expense = {
        id: generateUuid(),
        outlet_id: outlet.id,
        shift_id: activeShift?.id ?? null,
        user_id: currentUser.id,
        user_name: currentUser.name,
        category_name: expCategory,
        amount,
        notes: expNotes.trim() || expCategory,
        from_cash_drawer: expFromDrawer,
        idempotency_key: generateUuid(),
        device_created_at: new Date().toISOString(),
        server_received_at: null,
      };
      await onCommitExpense(expense);
      setExpAmount('');
      setExpNotes('');
    } finally {
      setSubmitting(false);
    }
  };

  if (mode === 'EXPENSES') {
    return (
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <form
          onSubmit={handleAddExpense}
          className="self-start rounded-xl border border-[#E0E0E0] bg-white p-5 lg:col-span-4"
        >
          <div className="flex items-center gap-2">
            <ReceiptText className="h-4 w-4 text-[#A51E25]" />
            <h3 className="text-sm font-bold text-[#171717]">Catat Pengeluaran Operasional</h3>
          </div>
          <p className="mt-1 text-xs text-[#424242]">
            Langsung memotong arus kas bersih harian &amp; saldo laci kas jika dicentang.
          </p>

          <div className="mt-4 space-y-3 text-xs">
            <div>
              <label className="font-semibold text-[#424242]">Kategori Biaya</label>
              <select
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 text-xs text-[#171717] focus:outline-none"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-semibold text-[#424242]">Nominal (Rp)</label>
              <input
                type="number"
                required
                min={100}
                step={500}
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                placeholder="25000"
                className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 font-mono text-sm font-bold text-[#171717] focus:border-[#171717] focus:outline-none"
              />
            </div>
            <div>
              <label className="font-semibold text-[#424242]">Catatan</label>
              <input
                type="text"
                required
                value={expNotes}
                onChange={(e) => setExpNotes(e.target.value)}
                placeholder="Mis. Beli plastik kresek 2 pack"
                className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 text-xs text-[#171717] focus:border-[#171717] focus:outline-none"
              />
            </div>
            <label className="flex items-center gap-2 pt-1 text-xs text-[#424242]">
              <input
                type="checkbox"
                checked={expFromDrawer}
                onChange={(e) => setExpFromDrawer(e.target.checked)}
                className="h-4 w-4 rounded border-[#E0E0E0] accent-[#A51E25]"
              />
              Ambil uang tunai dari Laci Kasir Shift Aktif
            </label>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="mt-5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#A51E25] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#8A181E] disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            {submitting ? 'Menyimpan...' : 'Simpan Pengeluaran'}
          </button>
        </form>

        <div className="rounded-xl border border-[#E0E0E0] bg-white lg:col-span-8">
          <div className="flex items-center justify-between border-b border-[#E0E0E0] px-4 py-3">
            <h3 className="text-sm font-bold text-[#171717]">
              {isCashier ? 'Riwayat Pengeluaran Laci Anda' : 'Riwayat Pengeluaran Toko'}
            </h3>
            <span className="font-mono text-xs font-bold tabular-nums text-[#E53935]">
              Total: {formatRupiah(metrics.totalExpenses)}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E0E0E0] bg-[#F4F4F2] text-[#424242]">
                  <th className="px-4 py-3 font-semibold">Waktu</th>
                  <th className="px-4 py-3 font-semibold">Kategori &amp; Catatan</th>
                  <th className="px-4 py-3 font-semibold">Sumber Dana</th>
                  <th className="px-4 py-3 font-semibold">Dicatat Oleh</th>
                  <th className="px-4 py-3 text-right font-semibold">Nominal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E0E0E0] tabular-nums">
                {scopedExpenses.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-[#424242]">
                      Belum ada pengeluaran tercatat.
                    </td>
                  </tr>
                ) : (
                  scopedExpenses.map((e) => (
                    <tr key={e.id} className="hover:bg-[#F4F4F2]/70">
                      <td className="px-4 py-3 font-mono text-[11px] text-[#9E9E9E] whitespace-nowrap">
                        {formatDateTime(e.device_created_at)}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-bold text-[#171717]">{e.category_name}</p>
                        <p className="text-[#424242]">{e.notes}</p>
                      </td>
                      <td className="px-4 py-3 text-[#424242]">
                        {e.from_cash_drawer ? 'Laci Kasir' : 'Kas Luar / Pemilik'}
                      </td>
                      <td className="px-4 py-3 text-[#424242]">{e.user_name}</td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-[#E53935]">
                        -{formatRupiah(e.amount)}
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
  }

  // REPORTS VIEW
  return (
    <div className="space-y-5">
      {!canSeeGrossProfit && (
        <div className="flex items-center gap-2 rounded-xl border border-[#FF8A00]/45 bg-[#FF8A00]/12 px-4 py-3 text-xs font-medium text-[#171717]">
          <Lock className="h-4 w-4 shrink-0 text-[#FF8A00]" />
          Mode Kasir: Menampilkan ringkasan transaksi dan laci kasir shift Anda sendiri. Data HPP, Laba Kotor, dan Audit Log hanya tersedia untuk Pemilik.
        </div>
      )}

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#E0E0E0] bg-white p-4">
          <p className="text-xs font-medium text-[#424242]">
            {isCashier ? 'Total Penjualan Shift Anda' : 'Total Omzet Penjualan'}
          </p>
          <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-[#A51E25]">
            {formatRupiah(metrics.grossOmzet)}
          </p>
          <p className="mt-1 text-xs text-[#9E9E9E] tabular-nums">
            {metrics.txCount} struk selesai · {metrics.voidCount} void
          </p>
        </div>

        {canSeeGrossProfit ? (
          <div className="rounded-xl border border-[#E0E0E0] bg-white p-4">
            <p className="text-xs font-medium text-[#424242]">Estimasi Laba Kotor</p>
            <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-[#009688]">
              {formatRupiah(metrics.grossProfit)}
            </p>
            <p className="mt-1 text-xs text-[#9E9E9E]">
              Berdasarkan snapshot HPP (MAC) saat transaksi
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-[#E0E0E0] bg-white p-4">
            <p className="text-xs font-medium text-[#424242]">Modal Awal Shift Aktif</p>
            <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-[#009688]">
              {activeShift ? formatRupiah(activeShift.opening_cash) : 'Belum Buka'}
            </p>
            <p className="mt-1 text-xs text-[#9E9E9E]">
              {activeShift ? `Shift ${activeShift.user_name}` : 'Buka shift dari tombol di atas'}
            </p>
          </div>
        )}

        <div className="rounded-xl border border-[#E0E0E0] bg-white p-4">
          <p className="text-xs font-medium text-[#424242]">Komposisi Pembayaran</p>
          <p className="mt-1 font-mono text-sm font-bold tabular-nums text-[#2D3E50]">
            Tunai: {formatRupiah(metrics.cashIn)}
          </p>
          <p className="mt-0.5 font-mono text-xs text-[#424242] tabular-nums">
            QRIS/TF: {formatRupiah(metrics.nonCashIn)} · Kasbon: {formatRupiah(metrics.kasbonCreated)}
          </p>
        </div>

        <div className="rounded-xl border border-[#E0E0E0] bg-white p-4">
          <p className="text-xs font-medium text-[#424242]">
            {isCashier ? 'Kas Bersih Shift Anda' : 'Arus Kas Bersih (Net Cash)'}
          </p>
          <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-[#171717]">
            {formatRupiah(metrics.netCashFlow)}
          </p>
          <p className="mt-1 font-mono text-xs text-[#E53935] tabular-nums">
            Pengeluaran: -{formatRupiah(metrics.totalExpenses)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Top Products */}
        <div className="rounded-xl border border-[#E0E0E0] bg-white lg:col-span-6">
          <div className="flex items-center gap-2 border-b border-[#E0E0E0] px-4 py-3">
            <BarChart3 className="h-4 w-4 text-[#A51E25]" />
            <h3 className="text-sm font-bold text-[#171717]">
              {isCashier ? 'Produk Terjual di Shift Anda' : 'Produk Terlaris'}
            </h3>
          </div>
          <div className="divide-y divide-[#E0E0E0] p-4">
            {metrics.topProducts.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#424242]">Belum ada data penjualan.</p>
            ) : (
              metrics.topProducts.map((tp, idx) => (
                <div key={tp.name} className="flex items-center justify-between py-2.5 text-xs">
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-[11px] font-bold text-[#9E9E9E]">
                      0{idx + 1}.
                    </span>
                    <span className="font-semibold text-[#171717]">{tp.name}</span>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <p className="font-bold text-[#171717]">{formatRupiah(tp.revenue)}</p>
                    <p className="text-[11px] text-[#424242]">{formatQty(tp.qty)} unit dasar</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Shift & Audit Summary */}
        <div className="space-y-5 lg:col-span-6">
          <div className="rounded-xl border border-[#E0E0E0] bg-white p-4">
            <h3 className="text-sm font-bold text-[#171717]">
              {isCashier ? 'Riwayat Shift Anda' : 'Riwayat Shift Kasir'}
            </h3>
            <div className="mt-3 divide-y divide-[#E0E0E0] text-xs tabular-nums">
              {scopedShifts.length === 0 ? (
                <p className="py-4 text-[#424242]">Belum ada riwayat shift untuk akun Anda.</p>
              ) : (
                scopedShifts.map((sh) => {
                  const diff =
                    sh.closing_cash_actual !== null && sh.closing_cash_expected !== null
                      ? sh.closing_cash_actual - sh.closing_cash_expected
                      : null;
                  return (
                    <div key={sh.id} className="py-2.5 first:pt-0 last:pb-0">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[#171717]">
                          {sh.user_name} ·{' '}
                          <span
                            className={
                              sh.status === 'OPEN' ? 'text-[#009688]' : 'text-[#9E9E9E]'
                            }
                          >
                            {sh.status === 'OPEN' ? 'Aktif' : 'Ditutup'}
                          </span>
                        </span>
                        <span className="font-mono text-[#424242]">
                          Modal {formatRupiah(sh.opening_cash)}
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] text-[#9E9E9E]">
                        Buka: {formatDateTime(sh.opened_at)}
                        {sh.closed_at ? ` · Tutup: ${formatDateTime(sh.closed_at)}` : ''}
                        {diff !== null ? ` · Selisih: ${formatRupiah(diff)}` : ''}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {!isCashier && (
            <div className="rounded-xl border border-[#E0E0E0] bg-white p-4">
              <h3 className="text-sm font-bold text-[#171717]">Audit Log Aksi Sensitif</h3>
              <div className="mt-3 divide-y divide-[#E0E0E0] text-xs">
                {auditLogs.length === 0 ? (
                  <p className="py-4 text-[#424242]">
                    Belum ada log aksi sensitif (Void / Override).
                  </p>
                ) : (
                  auditLogs.slice(0, 6).map((al) => (
                    <div key={al.id} className="py-2">
                      <p className="font-semibold text-[#171717]">
                        {al.action} · <span className="font-normal text-[#424242]">{al.user_name}</span>
                      </p>
                      <p className="font-mono text-[11px] text-[#9E9E9E]">
                        {formatDateTime(al.device_created_at)} ·{' '}
                        {String(al.metadata.receipt_number ?? al.target_id)}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
