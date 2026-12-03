import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Cloud,
  CloudOff,
  KeyRound,
  Package,
  RefreshCw,
  Shield,
  ShoppingCart,
  Users,
  Wallet,
} from 'lucide-react';
import type {
  AuditLog,
  CashierShift,
  Customer,
  Expense,
  Outlet,
  Product,
  Receivable,
  ReceivablePayment,
  Sale,
  StockBalance,
  StockMovement,
  SyncConflictLog,
  UserAccount,
} from '../shared/types';
import { formatDateTime, formatQty, formatRupiah } from '../utils/format';

export type DashboardTargetTab =
  | 'POS'
  | 'INVENTORY'
  | 'RECEIVABLES'
  | 'EXPENSES'
  | 'REPORTS'
  | 'SYNC'
  | 'SETTINGS';

interface RoleDashboardViewProps {
  currentUser: UserAccount;
  outlet: Outlet;
  products: Product[];
  stockBalances: StockBalance[];
  stockMovements: StockMovement[];
  customers: Customer[];
  receivables: Receivable[];
  receivablePayments: ReceivablePayment[];
  sales: Sale[];
  expenses: Expense[];
  cashierShifts: CashierShift[];
  auditLogs: AuditLog[];
  conflicts: SyncConflictLog[];
  activeShift: CashierShift | null;
  pendingQueueCount: number;
  isEffectiveOnline: boolean;
  lastSuccessfulSyncAt: string | null;
  onNavigate: (tab: DashboardTargetTab) => void;
  onOpenShiftModal: () => void;
}

export const RoleDashboardView: React.FC<RoleDashboardViewProps> = ({
  currentUser,
  outlet,
  products,
  stockBalances,
  stockMovements,
  customers,
  receivables,
  receivablePayments,
  sales,
  expenses,
  cashierShifts,
  auditLogs,
  conflicts,
  activeShift,
  pendingQueueCount,
  isEffectiveOnline,
  lastSuccessfulSyncAt,
  onNavigate,
  onOpenShiftModal,
}) => {
  const isOwner = currentUser.role === 'OWNER';

  const analytics = useMemo(() => {
    const balanceMap = new Map<string, number>();
    for (const b of stockBalances) {
      if (b.outlet_id === outlet.id) balanceMap.set(b.product_id, b.qty_on_hand);
    }

    const activeProducts = products.filter((p) => p.is_active);
    const lowStockProducts = activeProducts
      .map((p) => ({
        product: p,
        qty: balanceMap.get(p.id) ?? 0,
      }))
      .filter((row) => row.qty <= row.product.min_stock)
      .sort((a, b) => a.qty - b.qty);

    const inventoryCostValue = activeProducts.reduce((acc, p) => {
      const qty = Math.max(0, balanceMap.get(p.id) ?? 0);
      return acc + qty * p.cost_price;
    }, 0);

    const completedSales = sales.filter((s) => s.status === 'COMPLETED');
    const voidedCount = sales.filter((s) => s.status === 'VOIDED').length;
    const grossOmzet = completedSales.reduce((acc, s) => acc + s.grand_total, 0);

    let totalCogs = 0;
    let cashIn = 0;
    let nonCashIn = 0;
    let kasbonCreated = 0;

    const productMarginMap = new Map<
      string,
      { name: string; revenue: number; cost: number; qty: number }
    >();
    const staffPerfMap = new Map<
      string,
      { name: string; txCount: number; omzet: number }
    >();

    for (const s of completedSales) {
      const prevStaff = staffPerfMap.get(s.cashier_id) ?? {
        name: s.cashier_name,
        txCount: 0,
        omzet: 0,
      };
      prevStaff.txCount += 1;
      prevStaff.omzet += s.grand_total;
      staffPerfMap.set(s.cashier_id, prevStaff);

      for (const it of s.items) {
        const itemCost = it.qty * it.unit_cost;
        totalCogs += itemCost;
        const prevProd = productMarginMap.get(it.product_id) ?? {
          name: it.product_name_snapshot,
          revenue: 0,
          cost: 0,
          qty: 0,
        };
        prevProd.revenue += it.line_total;
        prevProd.cost += itemCost;
        prevProd.qty += it.qty * it.conversion_factor;
        productMarginMap.set(it.product_id, prevProd);
      }

      for (const p of s.payments) {
        if (p.method === 'CASH') cashIn += p.amount;
        else if (p.method === 'RECEIVABLE') kasbonCreated += p.amount;
        else nonCashIn += p.amount;
      }
    }

    const grossProfit = grossOmzet - totalCogs;
    const grossMarginPct = grossOmzet > 0 ? Math.round((grossProfit / grossOmzet) * 1000) / 10 : 0;

    const totalExpenses = expenses.reduce((acc, e) => acc + e.amount, 0);
    const totalReceivableCash = receivablePayments.reduce((acc, rp) => acc + rp.amount, 0);
    const netCashFlow = cashIn + nonCashIn + totalReceivableCash - totalExpenses;

    const openReceivablesList = receivables
      .filter((r) => r.status === 'UNPAID' || r.status === 'PARTIAL')
      .map((r) => {
        const cust = customers.find((c) => c.id === r.customer_id);
        return {
          receivable: r,
          customerName: cust?.name ?? 'Pelanggan',
          remaining: Math.max(0, r.principal_amount - r.paid_amount),
        };
      })
      .sort((a, b) => b.remaining - a.remaining);

    const openReceivablesTotal = openReceivablesList.reduce((acc, x) => acc + x.remaining, 0);
    const unresolvedConflicts = conflicts.filter((c) => !c.resolved_at);

    const productMap = new Map(products.map((p) => [p.id, p]));
    const recentMovements = stockMovements.slice(0, 6).map((m) => ({
      movement: m,
      productName: productMap.get(m.product_id)?.name ?? 'Produk',
    }));

    return {
      activeProductCount: activeProducts.length,
      lowStockProducts,
      inventoryCostValue,
      completedCount: completedSales.length,
      voidedCount,
      grossOmzet,
      grossProfit,
      grossMarginPct,
      cashIn,
      nonCashIn,
      kasbonCreated,
      totalExpenses,
      netCashFlow,
      openReceivablesList,
      openReceivablesTotal,
      unresolvedConflicts,
      staffLeaderboard: Array.from(staffPerfMap.values()).sort((a, b) => b.omzet - a.omzet),
      topMarginProducts: Array.from(productMarginMap.values())
        .sort((a, b) => b.revenue - b.cost - (a.revenue - a.cost))
        .slice(0, 5),
      recentMovements,
    };
  }, [
    conflicts,
    customers,
    expenses,
    outlet.id,
    products,
    receivablePayments,
    receivables,
    sales,
    stockBalances,
    stockMovements,
  ]);

  // ============================================================================
  // OWNER DASHBOARD — Eksekutif Profitabilitas, Audit, & Kesehatan Cloud Sync
  // ============================================================================
  if (isOwner) {
    return (
      <div className="space-y-6">
        {/* Owner Context Strip */}
        <section className="flex flex-col justify-between gap-4 rounded-xl border border-[#E0E0E0] bg-white p-5 sm:flex-row sm:items-center">
          <div>
            <p className="text-xs font-semibold text-[#A51E25]">
              Ringkasan Eksekutif Pemilik · {outlet.name}
            </p>
            <h2 className="mt-1 text-xl font-extrabold tracking-tight text-[#171717]">
              Selamat datang, {currentUser.name}
            </h2>
            <p className="mt-1 text-xs text-[#424242]">
              Pantau profitabilitas toko, eksposur kasbon, jejak audit sensitif, dan paritas sinkronisasi cloud.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('REPORTS')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#A51E25] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#8A181E]"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              Laporan Laba &amp; Audit
            </button>
            <button
              type="button"
              onClick={() => onNavigate('POS')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E0E0E0] bg-white px-4 py-2 text-xs font-semibold text-[#171717] whitespace-nowrap transition-colors hover:bg-[#F4F4F2]"
            >
              <ShoppingCart className="h-3.5 w-3.5 text-[#2D3E50]" />
              Buka Kasir
            </button>
          </div>
        </section>

        {/* Owner Executive KPI Strip */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-[#E0E0E0] bg-white p-4">
            <p className="text-xs font-medium text-[#424242]">Omzet Penjualan Bruto</p>
            <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-[#A51E25]">
              {formatRupiah(analytics.grossOmzet)}
            </p>
            <p className="mt-1 text-xs text-[#9E9E9E] tabular-nums">
              {analytics.completedCount} struk selesai · {analytics.voidedCount} void
            </p>
          </div>

          <div className="rounded-xl border border-[#E0E0E0] bg-white p-4">
            <p className="text-xs font-medium text-[#424242]">Estimasi Laba Kotor (Margin)</p>
            <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-[#009688]">
              {formatRupiah(analytics.grossProfit)}
            </p>
            <p className="mt-1 font-mono text-xs font-semibold text-[#424242] tabular-nums">
              Margin {analytics.grossMarginPct}% dari HPP terjual
            </p>
          </div>

          <div className="rounded-xl border border-[#E0E0E0] bg-white p-4">
            <p className="text-xs font-medium text-[#424242]">Arus Kas Bersih Toko</p>
            <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-[#171717]">
              {formatRupiah(analytics.netCashFlow)}
            </p>
            <p className="mt-1 font-mono text-xs text-[#E53935] tabular-nums">
              Biaya operasional: -{formatRupiah(analytics.totalExpenses)}
            </p>
          </div>

          <div className="rounded-xl border border-[#E0E0E0] bg-white p-4">
            <p className="text-xs font-medium text-[#424242]">Piutang Kasbon &amp; Stok Kritis</p>
            <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-[#FF8A00]">
              {formatRupiah(analytics.openReceivablesTotal)}
            </p>
            <p className="mt-1 text-xs text-[#424242] tabular-nums">
              {analytics.openReceivablesList.length} nota belum lunas ·{' '}
              <span className="font-semibold text-[#E53935]">
                {analytics.lowStockProducts.length} SKU menipis
              </span>
            </p>
          </div>
        </section>

        {/* Owner Two-Column Analytics & Governance */}
        <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left 7 cols: Profit Leaders & Cashier Performance */}
          <div className="space-y-5 lg:col-span-7">
            <div className="rounded-xl border border-[#E0E0E0] bg-white">
              <div className="flex items-center justify-between border-b border-[#E0E0E0] px-5 py-3.5">
                <h3 className="text-sm font-bold text-[#171717]">
                  Produk Kontributor Laba Kotor Tertinggi
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigate('INVENTORY')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#A51E25] hover:underline whitespace-nowrap"
                >
                  Atur HPP &amp; Margin
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-[#E0E0E0] bg-[#F4F4F2] text-[#424242]">
                      <th className="px-5 py-2.5 font-semibold">Nama Produk</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Terjual</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Omzet</th>
                      <th className="px-5 py-2.5 text-right font-semibold">Laba Kotor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E0E0E0]">
                    {analytics.topMarginProducts.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-5 py-8 text-center text-[#424242]">
                          Belum ada transaksi penjualan selesai untuk dihitung marginnya.
                        </td>
                      </tr>
                    ) : (
                      analytics.topMarginProducts.map((tp) => {
                        const profit = tp.revenue - tp.cost;
                        return (
                          <tr key={tp.name} className="hover:bg-[#F4F4F2]/70">
                            <td className="px-5 py-3 font-semibold text-[#171717]">{tp.name}</td>
                            <td className="px-4 py-3 text-right font-mono text-[#424242]">
                              {formatQty(tp.qty)} unit
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-[#171717]">
                              {formatRupiah(tp.revenue)}
                            </td>
                            <td className="px-5 py-3 text-right font-mono font-bold text-[#009688]">
                              +{formatRupiah(profit)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-xl border border-[#E0E0E0] bg-white p-5">
              <div className="flex items-center justify-between border-b border-[#E0E0E0] pb-3">
                <h3 className="text-sm font-bold text-[#171717]">
                  Kinerja Penjualan per Staf &amp; Komposisi Pembayaran
                </h3>
                <span className="font-mono text-xs text-[#424242] tabular-nums">
                  Tunai {formatRupiah(analytics.cashIn)} · Non-Tunai {formatRupiah(analytics.nonCashIn)}
                </span>
              </div>
              <div className="mt-3 divide-y divide-[#E0E0E0] text-xs tabular-nums">
                {analytics.staffLeaderboard.length === 0 ? (
                  <p className="py-5 text-center text-[#424242]">
                    Belum ada transaksi staf pada periode ini.
                  </p>
                ) : (
                  analytics.staffLeaderboard.map((st) => (
                    <div key={st.name} className="flex items-center justify-between py-2.5">
                      <div>
                        <p className="font-bold text-[#171717]">{st.name}</p>
                        <p className="text-[11px] text-[#424242]">{st.txCount} struk selesai</p>
                      </div>
                      <span className="font-mono font-bold text-[#A51E25]">
                        {formatRupiah(st.omzet)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Right 5 cols: Governance, Cloud Sync & Audit Log */}
          <div className="space-y-5 lg:col-span-5">
            <div className="rounded-xl border border-[#E0E0E0] bg-white p-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {isEffectiveOnline ? (
                    <Cloud className="h-4 w-4 text-[#009688]" />
                  ) : (
                    <CloudOff className="h-4 w-4 text-[#FF8A00]" />
                  )}
                  <h3 className="text-sm font-bold text-[#171717]">
                    Status Sinkronisasi &amp; Konflik Cloud
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('SYNC')}
                  className="text-xs font-semibold text-[#2D3E50] hover:underline whitespace-nowrap"
                >
                  Detail Sync
                </button>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 text-xs tabular-nums">
                <div className="rounded-lg border border-[#E0E0E0] bg-[#F4F4F2] p-3">
                  <p className="text-[#424242]">Antrean Lokal</p>
                  <p className="mt-1 font-mono text-lg font-extrabold text-[#171717]">
                    {pendingQueueCount} item
                  </p>
                </div>
                <div className="rounded-lg border border-[#E0E0E0] bg-[#F4F4F2] p-3">
                  <p className="text-[#424242]">Konflik Stok Minus</p>
                  <p
                    className={`mt-1 font-mono text-lg font-extrabold ${
                      analytics.unresolvedConflicts.length > 0 ? 'text-[#E53935]' : 'text-[#009688]'
                    }`}
                  >
                    {analytics.unresolvedConflicts.length} kasus
                  </p>
                </div>
              </div>
              <p className="mt-3 text-[11px] text-[#424242]">
                Sinkronisasi terakhir: <span className="font-mono">{formatDateTime(lastSuccessfulSyncAt)}</span>
              </p>
            </div>

            <div className="rounded-xl border border-[#E0E0E0] bg-white p-5">
              <div className="flex items-center justify-between border-b border-[#E0E0E0] pb-3">
                <div className="flex items-center gap-2">
                  <Shield className="h-4 w-4 text-[#A51E25]" />
                  <h3 className="text-sm font-bold text-[#171717]">
                    Audit Aksi Sensitif Terbaru
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('SETTINGS')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#2D3E50] hover:underline whitespace-nowrap"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  PIN &amp; Peran
                </button>
              </div>
              <div className="mt-3 divide-y divide-[#E0E0E0] text-xs">
                {auditLogs.length === 0 ? (
                  <p className="py-5 text-center text-[#424242]">
                    Tidak ada aktivitas void atau override PIN tercatat.
                  </p>
                ) : (
                  auditLogs.slice(0, 5).map((al) => (
                    <div key={al.id} className="py-2.5">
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
          </div>
        </section>
      </div>
    );
  }

  // ============================================================================
  // ADMIN TOKO DASHBOARD — Operasional Gudang, Kulakan, & Penagihan Kasbon
  // ============================================================================
  return (
    <div className="space-y-6">
      {/* Admin Operations Context Strip */}
      <section className="flex flex-col justify-between gap-4 rounded-xl border border-[#E0E0E0] bg-white p-5 sm:flex-row sm:items-center">
        <div>
          <p className="text-xs font-semibold text-[#2D3E50]">
            Pusat Operasional &amp; Gudang Admin Toko · {outlet.name}
          </p>
          <h2 className="mt-1 text-xl font-extrabold tracking-tight text-[#171717]">
            Halo, {currentUser.name}
          </h2>
          <p className="mt-1 text-xs text-[#424242]">
            Kelola ketersediaan stok kulakan, penagihan piutang pelanggan, serta monitoring shift kasir harian.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('INVENTORY')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#A51E25] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#8A181E]"
          >
            <Package className="h-3.5 w-3.5" />
            Stok &amp; Kulakan
          </button>
          <button
            type="button"
            onClick={() => onNavigate('RECEIVABLES')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E0E0E0] bg-white px-4 py-2 text-xs font-semibold text-[#171717] whitespace-nowrap transition-colors hover:bg-[#F4F4F2]"
          >
            <Users className="h-3.5 w-3.5 text-[#2D3E50]" />
            Kelola Kasbon
          </button>
        </div>
      </section>

      {/* Admin Warehouse & Operations KPI Strip */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#E0E0E0] bg-white p-4">
          <p className="text-xs font-medium text-[#424242]">Stok Kritis Perlu Kulakan</p>
          <p
            className={`mt-1 font-mono text-2xl font-extrabold tabular-nums ${
              analytics.lowStockProducts.length > 0 ? 'text-[#E53935]' : 'text-[#009688]'
            }`}
          >
            {analytics.lowStockProducts.length} SKU
          </p>
          <p className="mt-1 text-xs text-[#9E9E9E] tabular-nums">
            Dari total {analytics.activeProductCount} produk aktif
          </p>
        </div>

        <div className="rounded-xl border border-[#E0E0E0] bg-white p-4">
          <p className="text-xs font-medium text-[#424242]">Nilai Persediaan Gudang (HPP)</p>
          <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-[#2D3E50]">
            {formatRupiah(analytics.inventoryCostValue)}
          </p>
          <p className="mt-1 text-xs text-[#9E9E9E] tabular-nums">
            {stockMovements.length} catatan mutasi stok tercatat
          </p>
        </div>

        <div className="rounded-xl border border-[#E0E0E0] bg-white p-4">
          <p className="text-xs font-medium text-[#424242]">Tagihan Kasbon Belum Lunas</p>
          <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-[#FF8A00]">
            {formatRupiah(analytics.openReceivablesTotal)}
          </p>
          <p className="mt-1 text-xs text-[#424242] tabular-nums">
            {analytics.openReceivablesList.length} nota aktif · {customers.length} pelanggan
          </p>
        </div>

        <div className="rounded-xl border border-[#E0E0E0] bg-white p-4">
          <p className="text-xs font-medium text-[#424242]">Status Shift &amp; Kas Operasional</p>
          <p className="mt-1 text-lg font-extrabold text-[#171717]">
            {activeShift ? `Aktif: ${activeShift.user_name}` : 'Belum Ada Shift'}
          </p>
          <p className="mt-1 font-mono text-xs text-[#424242] tabular-nums">
            {activeShift
              ? `Modal ${formatRupiah(activeShift.opening_cash)}`
              : 'Klik Buka Shift di kanan atas'}
            {' · '}Biaya {formatRupiah(analytics.totalExpenses)}
          </p>
        </div>
      </section>

      {/* Admin Two-Column Workspace */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left 7 cols: Priority Restock & Recent Stock Movements */}
        <div className="space-y-5 lg:col-span-7">
          <div className="rounded-xl border border-[#E0E0E0] bg-white">
            <div className="flex items-center justify-between border-b border-[#E0E0E0] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <AlertTriangle
                  className={`h-4 w-4 ${
                    analytics.lowStockProducts.length > 0 ? 'text-[#E53935]' : 'text-[#009688]'
                  }`}
                />
                <h3 className="text-sm font-bold text-[#171717]">
                  Daftar Prioritas Restock Barang
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('INVENTORY')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#A51E25] hover:underline whitespace-nowrap"
              >
                Input Kulakan
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[#E0E0E0] bg-[#F4F4F2] text-[#424242]">
                    <th className="px-5 py-2.5 font-semibold">SKU &amp; Nama Barang</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Sisa Stok</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Batas Min</th>
                    <th className="px-5 py-2.5 text-right font-semibold">HPP / Satuan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E0E0E0]">
                  {analytics.lowStockProducts.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-5 py-8 text-center text-[#009688] font-medium">
                        Semua stok produk berada di atas batas minimum aman.
                      </td>
                    </tr>
                  ) : (
                    analytics.lowStockProducts.slice(0, 6).map(({ product, qty }) => (
                      <tr key={product.id} className="hover:bg-[#F4F4F2]/70">
                        <td className="px-5 py-3">
                          <p className="font-semibold text-[#171717]">{product.name}</p>
                          <p className="font-mono text-[11px] text-[#9E9E9E]">{product.sku}</p>
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-[#E53935]">
                          {formatQty(qty)} {product.base_unit}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-[#424242]">
                          {formatQty(product.min_stock)} {product.base_unit}
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-[#171717]">
                          {formatRupiah(product.cost_price)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-[#E0E0E0] bg-white p-5">
            <div className="flex items-center justify-between border-b border-[#E0E0E0] pb-3">
              <h3 className="text-sm font-bold text-[#171717]">Mutasi Gudang Terakhir</h3>
              <button
                type="button"
                onClick={() => onNavigate('INVENTORY')}
                className="text-xs font-semibold text-[#2D3E50] hover:underline whitespace-nowrap"
              >
                Lihat Kartu Stok
              </button>
            </div>
            <div className="mt-3 divide-y divide-[#E0E0E0] text-xs tabular-nums">
              {analytics.recentMovements.length === 0 ? (
                <p className="py-5 text-center text-[#424242]">Belum ada mutasi stok tercatat.</p>
              ) : (
                analytics.recentMovements.map(({ movement, productName }) => (
                  <div key={movement.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <p className="font-semibold text-[#171717]">{productName}</p>
                      <p className="text-[11px] text-[#424242]">
                        {movement.movement_type} · {formatDateTime(movement.device_created_at)}
                      </p>
                    </div>
                    <span
                      className={`font-mono font-bold ${
                        movement.qty_delta >= 0 ? 'text-[#009688]' : 'text-[#A51E25]'
                      }`}
                    >
                      {movement.qty_delta >= 0 ? '+' : ''}
                      {formatQty(movement.qty_delta)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Right 5 cols: Kasbon Collection & Shift/Expense Actions */}
        <div className="space-y-5 lg:col-span-5">
          <div className="rounded-xl border border-[#E0E0E0] bg-white p-5">
            <div className="flex items-center justify-between border-b border-[#E0E0E0] pb-3">
              <h3 className="text-sm font-bold text-[#171717]">Piutang Kasbon Terbesar</h3>
              <button
                type="button"
                onClick={() => onNavigate('RECEIVABLES')}
                className="text-xs font-semibold text-[#A51E25] hover:underline whitespace-nowrap"
              >
                Tagih / Cicil
              </button>
            </div>
            <div className="mt-3 divide-y divide-[#E0E0E0] text-xs tabular-nums">
              {analytics.openReceivablesList.length === 0 ? (
                <p className="py-5 text-center text-[#424242]">
                  Tidak ada piutang pelanggan yang belum lunas.
                </p>
              ) : (
                analytics.openReceivablesList.slice(0, 5).map(({ receivable, customerName, remaining }) => (
                  <div key={receivable.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <p className="font-bold text-[#171717]">{customerName}</p>
                      <p className="font-mono text-[11px] text-[#424242]">
                        {receivable.receipt_number} · Tempo {receivable.due_date}
                      </p>
                    </div>
                    <span className="font-mono font-bold text-[#FF8A00]">
                      {formatRupiah(remaining)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl border border-[#E0E0E0] bg-white p-5">
            <div className="flex items-center justify-between border-b border-[#E0E0E0] pb-3">
              <h3 className="text-sm font-bold text-[#171717]">Pengeluaran &amp; Shift Kasir</h3>
              <button
                type="button"
                onClick={() => onNavigate('EXPENSES')}
                className="text-xs font-semibold text-[#2D3E50] hover:underline whitespace-nowrap"
              >
                Catat Biaya
              </button>
            </div>
            <div className="mt-3 divide-y divide-[#E0E0E0] text-xs tabular-nums">
              {cashierShifts.slice(0, 3).map((sh) => (
                <div key={sh.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <p className="font-semibold text-[#171717]">
                      {sh.user_name} ·{' '}
                      <span className={sh.status === 'OPEN' ? 'text-[#009688]' : 'text-[#9E9E9E]'}>
                        {sh.status === 'OPEN' ? 'Aktif' : 'Ditutup'}
                      </span>
                    </p>
                    <p className="font-mono text-[11px] text-[#9E9E9E]">
                      {formatDateTime(sh.opened_at)}
                    </p>
                  </div>
                  <span className="font-mono text-[#424242]">{formatRupiah(sh.opening_cash)}</span>
                </div>
              ))}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onOpenShiftModal}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E0E0E0] bg-white px-3 py-2 text-xs font-semibold text-[#171717] hover:bg-[#F4F4F2]"
              >
                <Wallet className="h-3.5 w-3.5 text-[#009688]" />
                {activeShift ? 'Kelola Shift' : 'Buka Shift'}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('POS')}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#171717] px-3 py-2 text-xs font-semibold text-white hover:bg-[#2D3E50]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Bantu Kasir
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
