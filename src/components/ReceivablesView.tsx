import React, { useMemo, useState } from 'react';
import { Banknote, UserPlus, X } from 'lucide-react';
import type {
  Customer,
  Outlet,
  Receivable,
  ReceivablePayment,
  UserAccount,
} from '../shared/types';
import { formatDateTime, formatRupiah, generateUuid } from '../utils/format';

interface ReceivablesViewProps {
  outlet: Outlet;
  currentUser: UserAccount;
  customers: Customer[];
  receivables: Receivable[];
  receivablePayments: ReceivablePayment[];
  onCommitCustomer: (customer: Customer) => Promise<void>;
  onCommitReceivablePayment: (payment: ReceivablePayment) => Promise<void>;
}

export const ReceivablesView: React.FC<ReceivablesViewProps> = ({
  outlet,
  currentUser,
  customers,
  receivables,
  receivablePayments,
  onCommitCustomer,
  onCommitReceivablePayment,
}) => {
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'OPEN' | 'PAID'>('OPEN');
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custAddress, setCustAddress] = useState('');
  const [custLimit, setCustLimit] = useState('500000');

  const [payTarget, setPayTarget] = useState<Receivable | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'CASH' | 'TRANSFER' | 'QRIS_STATIC'>('CASH');
  const [payNote, setPayNote] = useState('');

  const customerMap = useMemo(
    () => new Map(customers.map((c) => [c.id, c])),
    [customers],
  );

  const todayStr = new Date().toISOString().slice(0, 10);

  const totalOpenReceivables = useMemo(
    () =>
      receivables
        .filter((r) => r.status === 'UNPAID' || r.status === 'PARTIAL')
        .reduce((acc, r) => acc + (r.principal_amount - r.paid_amount), 0),
    [receivables],
  );

  const filteredReceivables = useMemo(() => {
    return receivables.filter((r) => {
      if (filterStatus === 'OPEN') return r.status === 'UNPAID' || r.status === 'PARTIAL';
      if (filterStatus === 'PAID') return r.status === 'PAID';
      return true;
    });
  }, [receivables, filterStatus]);

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!custName.trim()) return;
    const customer: Customer = {
      id: generateUuid(),
      tenant_id: outlet.tenant_id,
      name: custName.trim(),
      phone: custPhone.trim() || '-',
      address: custAddress.trim() || '-',
      credit_limit: Math.max(0, Number(custLimit) || 0),
      server_seq: 0,
      updated_at: new Date().toISOString(),
      deleted_at: null,
    };
    await onCommitCustomer(customer);
    setShowAddCustomer(false);
    setCustName('');
    setCustPhone('');
    setCustAddress('');
  };

  const openPayDialog = (rec: Receivable) => {
    const remaining = rec.principal_amount - rec.paid_amount;
    setPayTarget(rec);
    setPayAmount(String(remaining));
    setPayMethod('CASH');
    setPayNote('');
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    const remaining = payTarget.principal_amount - payTarget.paid_amount;
    const amount = Math.min(remaining, Math.max(1, Number(payAmount) || 0));
    const payment: ReceivablePayment = {
      id: generateUuid(),
      receivable_id: payTarget.id,
      received_by: currentUser.id,
      amount,
      method: payMethod,
      notes: payNote.trim() || 'Cicilan piutang kasbon',
      idempotency_key: generateUuid(),
      device_created_at: new Date().toISOString(),
      server_received_at: null,
    };
    await onCommitReceivablePayment(payment);
    setPayTarget(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 rounded-xl border border-[#E0E0E0] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#424242]">Total Sisa Piutang (Kasbon Aktif)</p>
          <p className="mt-0.5 font-mono text-2xl font-extrabold tabular-nums text-[#A51E25]">
            {formatRupiah(totalOpenReceivables)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-[#F4F4F2] p-1">
            {[
              { id: 'OPEN', label: 'Belum Lunas' },
              { id: 'PAID', label: 'Lunas' },
              { id: 'ALL', label: 'Semua' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilterStatus(item.id as 'ALL' | 'OPEN' | 'PAID')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                  filterStatus === item.id
                    ? 'border border-[#E0E0E0] bg-white text-[#171717]'
                    : 'text-[#424242]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowAddCustomer(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#171717] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#2D3E50] whitespace-nowrap"
          >
            <UserPlus className="h-4 w-4" />
            Tambah Pelanggan
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Receivables Table */}
        <div className="rounded-xl border border-[#E0E0E0] bg-white lg:col-span-8">
          <div className="border-b border-[#E0E0E0] px-4 py-3">
            <h3 className="text-sm font-bold text-[#171717]">Daftar Kasbon &amp; Tempo Pelanggan</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E0E0E0] bg-[#F4F4F2] text-[#424242]">
                  <th className="px-4 py-3 font-semibold">Pelanggan &amp; Struk</th>
                  <th className="px-4 py-3 font-semibold">Jatuh Tempo</th>
                  <th className="px-4 py-3 text-right font-semibold">Total Tempo</th>
                  <th className="px-4 py-3 text-right font-semibold">Terbayar</th>
                  <th className="px-4 py-3 text-right font-semibold">Sisa</th>
                  <th className="px-4 py-3 text-right font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E0E0E0] tabular-nums">
                {filteredReceivables.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-[#424242]">
                      Tidak ada catatan piutang pada filter ini.
                    </td>
                  </tr>
                ) : (
                  filteredReceivables.map((rec) => {
                    const cust = customerMap.get(rec.customer_id);
                    const remaining = Math.max(0, rec.principal_amount - rec.paid_amount);
                    const isOverdue =
                      (rec.status === 'UNPAID' || rec.status === 'PARTIAL') &&
                      rec.due_date &&
                      rec.due_date < todayStr;

                    return (
                      <tr key={rec.id} className="hover:bg-[#F4F4F2]/70">
                        <td className="px-4 py-3">
                          <p className="font-bold text-[#171717]">{cust?.name ?? 'Pelanggan'}</p>
                          <p className="font-mono text-[11px] text-[#9E9E9E]">
                            {rec.receipt_number} · {cust?.phone ?? '-'}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`font-mono text-xs font-semibold ${
                              isOverdue
                                ? 'text-[#E53935]'
                                : rec.status === 'PAID'
                                  ? 'text-[#009688]'
                                  : 'text-[#171717]'
                            }`}
                          >
                            {rec.due_date ?? '—'}
                          </span>
                          <p className="text-[11px] text-[#424242]">
                            {rec.status === 'VOIDED'
                              ? 'Dibatalkan (Void)'
                              : rec.status === 'PAID'
                                ? 'Lunas'
                                : isOverdue
                                  ? 'Lewat Jatuh Tempo'
                                  : rec.status === 'PARTIAL'
                                    ? 'Cicilan Sebagian'
                                    : 'Belum Dibayar'}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-[#424242]">
                          {formatRupiah(rec.principal_amount)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-[#009688]">
                          {formatRupiah(rec.paid_amount)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-[#171717]">
                          {formatRupiah(remaining)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {(rec.status === 'UNPAID' || rec.status === 'PARTIAL') && (
                            <button
                              type="button"
                              onClick={() => openPayDialog(rec)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#A51E25] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#8A181E] whitespace-nowrap"
                            >
                              <Banknote className="h-3.5 w-3.5" />
                              Bayar Cicilan
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Customers & Recent Payment History */}
        <div className="space-y-5 lg:col-span-4">
          <div className="rounded-xl border border-[#E0E0E0] bg-white p-4">
            <h3 className="text-sm font-bold text-[#171717]">
              Pelanggan Terdaftar ({customers.length})
            </h3>
            <div className="mt-3 divide-y divide-[#E0E0E0]">
              {customers.map((c) => {
                const openDebt = receivables
                  .filter(
                    (r) =>
                      r.customer_id === c.id && (r.status === 'UNPAID' || r.status === 'PARTIAL'),
                  )
                  .reduce((acc, r) => acc + (r.principal_amount - r.paid_amount), 0);

                return (
                  <div key={c.id} className="py-2.5 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-[#171717]">{c.name}</p>
                        <p className="text-[11px] text-[#424242]">
                          {c.phone} · {c.address}
                        </p>
                      </div>
                      <div className="text-right font-mono text-[11px] tabular-nums">
                        <p className={`font-bold ${openDebt > 0 ? 'text-[#FF8A00]' : 'text-[#424242]'}`}>
                          {formatRupiah(openDebt)}
                        </p>
                        <p className="text-[#9E9E9E]">Limit {formatRupiah(c.credit_limit)}</p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-xl border border-[#E0E0E0] bg-white p-4">
            <h3 className="text-sm font-bold text-[#171717]">Riwayat Pelunasan Terbaru</h3>
            <div className="mt-3 divide-y divide-[#E0E0E0] text-xs">
              {receivablePayments.length === 0 ? (
                <p className="py-4 text-[#424242]">Belum ada pembayaran cicilan.</p>
              ) : (
                receivablePayments.slice(0, 8).map((rp) => (
                  <div key={rp.id} className="flex items-center justify-between py-2">
                    <div>
                      <p className="font-medium text-[#171717]">{rp.notes}</p>
                      <p className="font-mono text-[11px] text-[#9E9E9E]">
                        {formatDateTime(rp.device_created_at)} · {rp.method}
                      </p>
                    </div>
                    <span className="font-mono font-bold tabular-nums text-[#009688]">
                      +{formatRupiah(rp.amount)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Modal Tambah Pelanggan */}
      {showAddCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#171717]/60 p-4">
          <form
            onSubmit={handleSaveCustomer}
            className="w-full max-w-sm rounded-xl border border-[#E0E0E0] bg-white p-6"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#171717]">Tambah Pelanggan Baru</h3>
              <button
                type="button"
                onClick={() => setShowAddCustomer(false)}
                className="p-1 text-[#9E9E9E] hover:text-[#171717]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="font-semibold text-[#424242]">Nama Pelanggan / Warung</label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 text-sm text-[#171717] focus:border-[#171717] focus:outline-none"
                />
              </div>
              <div>
                <label className="font-semibold text-[#424242]">Nomor HP / WhatsApp</label>
                <input
                  type="text"
                  required
                  value={custPhone}
                  onChange={(e) => setCustPhone(e.target.value)}
                  placeholder="0812-xxxx-xxxx"
                  className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 font-mono text-xs text-[#171717] focus:outline-none"
                />
              </div>
              <div>
                <label className="font-semibold text-[#424242]">Alamat / Catatan</label>
                <input
                  type="text"
                  value={custAddress}
                  onChange={(e) => setCustAddress(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 text-xs text-[#171717] focus:outline-none"
                />
              </div>
              <div>
                <label className="font-semibold text-[#424242]">Batas Limit Kasbon (Rp)</label>
                <input
                  type="number"
                  min={0}
                  step={50000}
                  value={custLimit}
                  onChange={(e) => setCustLimit(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 font-mono text-xs text-[#171717] focus:outline-none"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddCustomer(false)}
                className="rounded-lg border border-[#E0E0E0] px-4 py-2 text-xs font-semibold text-[#424242]"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#A51E25] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8A181E]"
              >
                Simpan Pelanggan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Pembayaran Cicilan */}
      {payTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#171717]/60 p-4">
          <form
            onSubmit={handleSavePayment}
            className="w-full max-w-sm rounded-xl border border-[#E0E0E0] bg-white p-6"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-[#171717]">Catat Cicilan / Pelunasan</h3>
                <p className="text-xs text-[#424242]">
                  {customerMap.get(payTarget.customer_id)?.name} · Sisa:{' '}
                  <span className="font-mono font-bold text-[#A51E25]">
                    {formatRupiah(payTarget.principal_amount - payTarget.paid_amount)}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="p-1 text-[#9E9E9E] hover:text-[#171717]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="font-semibold text-[#424242]">Nominal Pembayaran (Rp)</label>
                <input
                  type="number"
                  required
                  min={1}
                  max={payTarget.principal_amount - payTarget.paid_amount}
                  autoFocus
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 font-mono text-base font-bold text-[#171717] focus:border-[#171717] focus:outline-none"
                />
              </div>
              <div>
                <label className="font-semibold text-[#424242]">Metode Bayar</label>
                <select
                  value={payMethod}
                  onChange={(e) =>
                    setPayMethod(e.target.value as 'CASH' | 'TRANSFER' | 'QRIS_STATIC')
                  }
                  className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 text-xs text-[#171717] focus:outline-none"
                >
                  <option value="CASH">Tunai (Masuk Laci Kas)</option>
                  <option value="TRANSFER">Transfer Bank</option>
                  <option value="QRIS_STATIC">QRIS Statis</option>
                </select>
              </div>
              <div>
                <label className="font-semibold text-[#424242]">Catatan</label>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="Mis. Lunas tunai di kasir"
                  className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 text-xs text-[#171717] focus:outline-none"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="rounded-lg border border-[#E0E0E0] px-4 py-2 text-xs font-semibold text-[#424242]"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#A51E25] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8A181E]"
              >
                Simpan Pembayaran
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
