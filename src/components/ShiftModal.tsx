import React, { useMemo, useState } from 'react';
import { Wallet, X } from 'lucide-react';
import type { CashierShift, Expense, ReceivablePayment, Sale } from '../shared/types';
import { formatDateTime, formatRupiah } from '../utils/format';

interface ShiftModalProps {
  isOpen: boolean;
  activeShift: CashierShift | null;
  sales: Sale[];
  expenses: Expense[];
  receivablePayments: ReceivablePayment[];
  onOpenShift: (openingCash: number) => Promise<void>;
  onCloseShift: (shift: CashierShift, expectedCash: number, actualCash: number) => Promise<void>;
  onClose: () => void;
}

export const ShiftModal: React.FC<ShiftModalProps> = ({
  isOpen,
  activeShift,
  sales,
  expenses,
  receivablePayments,
  onOpenShift,
  onCloseShift,
  onClose,
}) => {
  const [openingCashInput, setOpeningCashInput] = useState('300000');
  const [actualCashInput, setActualCashInput] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const shiftSummary = useMemo(() => {
    if (!activeShift) return null;
    const shiftSales = sales.filter(
      (s) => s.shift_id === activeShift.id && s.status === 'COMPLETED',
    );
    const cashSalesTotal = shiftSales.reduce(
      (acc, s) =>
        acc +
        s.payments
          .filter((p) => p.method === 'CASH')
          .reduce((pAcc, p) => pAcc + p.amount, 0),
      0,
    );
    const nonCashSalesTotal = shiftSales.reduce(
      (acc, s) =>
        acc +
        s.payments
          .filter((p) => p.method === 'TRANSFER' || p.method === 'QRIS_STATIC')
          .reduce((pAcc, p) => pAcc + p.amount, 0),
      0,
    );
    const kasbonTotal = shiftSales.reduce(
      (acc, s) =>
        acc +
        s.payments
          .filter((p) => p.method === 'RECEIVABLE')
          .reduce((pAcc, p) => pAcc + p.amount, 0),
      0,
    );

    const cashDrawerExpenses = expenses
      .filter((e) => e.shift_id === activeShift.id && e.from_cash_drawer)
      .reduce((acc, e) => acc + e.amount, 0);

    const cashPaymentsDuringShift = receivablePayments
      .filter((rp) => rp.method === 'CASH' && rp.device_created_at >= activeShift.opened_at)
      .reduce((acc, rp) => acc + rp.amount, 0);

    const expectedCash =
      activeShift.opening_cash + cashSalesTotal + cashPaymentsDuringShift - cashDrawerExpenses;

    return {
      txCount: shiftSales.length,
      cashSalesTotal,
      nonCashSalesTotal,
      kasbonTotal,
      cashPaymentsDuringShift,
      cashDrawerExpenses,
      expectedCash,
    };
  }, [activeShift, sales, expenses, receivablePayments]);

  if (!isOpen) return null;

  const handleOpen = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onOpenShift(Math.max(0, Number(openingCashInput) || 0));
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShift || !shiftSummary) return;
    setSubmitting(true);
    try {
      const actual = Math.max(0, Number(actualCashInput) || 0);
      await onCloseShift(activeShift, shiftSummary.expectedCash, actual);
      setActualCashInput('');
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const parsedActual = Number(actualCashInput || 0);
  const variance = shiftSummary ? parsedActual - shiftSummary.expectedCash : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#171717]/60 p-4">
      <div className="w-full max-w-md rounded-xl border border-[#E0E0E0] bg-white p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#2D3E50]/10 text-[#2D3E50]">
              <Wallet className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#171717]">
                {activeShift ? 'Tutup Shift & Rekonsiliasi Laci Kas' : 'Buka Shift Kasir Baru'}
              </h3>
              <p className="text-xs text-[#424242]">
                {activeShift
                  ? `Dibuka ${formatDateTime(activeShift.opened_at)} · ${activeShift.user_name}`
                  : 'Catat modal awal laci kas sebelum mulai transaksi'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#9E9E9E] hover:bg-[#F4F4F2] hover:text-[#171717]"
            aria-label="Tutup modal shift"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!activeShift ? (
          <form onSubmit={handleOpen} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#424242]">
                Modal Awal Laci Kas (Rp)
              </label>
              <input
                type="number"
                min={0}
                step={1000}
                value={openingCashInput}
                onChange={(e) => setOpeningCashInput(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#E0E0E0] bg-[#F4F4F2] px-3.5 py-2.5 font-mono text-base font-semibold tabular-nums text-[#171717] focus:border-[#171717] focus:bg-white focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[#E0E0E0] px-4 py-2 text-sm font-medium text-[#424242] hover:bg-[#F4F4F2]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-[#171717] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2D3E50] disabled:opacity-50"
              >
                {submitting ? 'Menyimpan...' : 'Buka Shift Sekarang'}
              </button>
            </div>
          </form>
        ) : (
          shiftSummary && (
            <form onSubmit={handleCloseShift} className="mt-5 space-y-4">
              <div className="divide-y divide-[#E0E0E0] rounded-lg border border-[#E0E0E0] bg-[#F4F4F2] px-4 py-2 text-xs tabular-nums">
                <div className="flex justify-between py-2">
                  <span className="text-[#424242]">Modal Awal Laci</span>
                  <span className="font-mono font-medium text-[#171717]">
                    {formatRupiah(activeShift.opening_cash)}
                  </span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-[#424242]">
                    Penjualan Tunai ({shiftSummary.txCount} struk)
                  </span>
                  <span className="font-mono font-semibold text-[#009688]">
                    +{formatRupiah(shiftSummary.cashSalesTotal)}
                  </span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-[#424242]">Cicilan Kasbon Tunai</span>
                  <span className="font-mono font-semibold text-[#009688]">
                    +{formatRupiah(shiftSummary.cashPaymentsDuringShift)}
                  </span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-[#424242]">Pengeluaran dari Laci Kas</span>
                  <span className="font-mono font-semibold text-[#E53935]">
                    -{formatRupiah(shiftSummary.cashDrawerExpenses)}
                  </span>
                </div>
                <div className="flex justify-between py-2.5 text-sm font-bold">
                  <span className="text-[#171717]">Ekspektasi Tunai di Laci</span>
                  <span className="font-mono text-[#171717]">
                    {formatRupiah(shiftSummary.expectedCash)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-[#424242] tabular-nums">
                <span>Non-Tunai (QRIS/Transfer): {formatRupiah(shiftSummary.nonCashSalesTotal)}</span>
                <span>Kasbon: {formatRupiah(shiftSummary.kasbonTotal)}</span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#424242]">
                  Hitung Uang Fisik Aktual di Laci (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={actualCashInput}
                  onChange={(e) => setActualCashInput(e.target.value)}
                  placeholder={String(shiftSummary.expectedCash)}
                  className="mt-1.5 w-full rounded-lg border border-[#E0E0E0] bg-white px-3.5 py-2.5 font-mono text-base font-semibold tabular-nums text-[#171717] focus:border-[#A51E25] focus:outline-none"
                />
                {actualCashInput !== '' && (
                  <p
                    className={`mt-1.5 font-mono text-xs font-semibold tabular-nums ${
                      variance === 0
                        ? 'text-[#009688]'
                        : variance > 0
                          ? 'text-[#FF8A00]'
                          : 'text-[#E53935]'
                    }`}
                  >
                    Selisih laci: {variance >= 0 ? '+' : ''}
                    {formatRupiah(variance)} {variance === 0 ? '(Cocok 100%)' : ''}
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-[#E0E0E0] px-4 py-2 text-sm font-medium text-[#424242] hover:bg-[#F4F4F2]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting || actualCashInput === ''}
                  className="rounded-lg bg-[#A51E25] px-4 py-2 text-sm font-semibold text-white hover:bg-[#8A181E] disabled:opacity-50"
                >
                  {submitting ? 'Menyimpan...' : 'Tutup Shift'}
                </button>
              </div>
            </form>
          )
        )}
      </div>
    </div>
  );
};
