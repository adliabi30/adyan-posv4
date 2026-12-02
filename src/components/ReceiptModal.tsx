import React, { useState } from 'react';
import { Check, Copy, Printer, X } from 'lucide-react';
import type { Outlet, Sale } from '../shared/types';
import { formatDateTime, formatQty, formatRupiah } from '../utils/format';

interface ReceiptModalProps {
  sale: Sale | null;
  outlet: Outlet | null;
  isSynced: boolean;
  onClose: () => void;
}

const methodLabel: Record<string, string> = {
  CASH: 'Tunai',
  TRANSFER: 'Transfer Bank',
  QRIS_STATIC: 'QRIS Statis',
  RECEIVABLE: 'Kasbon / Tempo',
};

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  sale,
  outlet,
  isSynced,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);

  if (!sale) return null;

  const handleCopyText = async () => {
    const lines = [
      outlet?.name ?? 'ADYAN POS',
      outlet?.address ?? '',
      '--------------------------------',
      `No: ${sale.receipt_number}`,
      `Tgl: ${formatDateTime(sale.device_created_at)}`,
      `Kasir: ${sale.cashier_name}`,
      ...(sale.customer_name ? [`Pelanggan: ${sale.customer_name}`] : []),
      ...(sale.status === 'VOIDED' ? ['*** TRANSAKSI DIBATALKAN (VOID) ***'] : []),
      '--------------------------------',
      ...sale.items.map(
        (it) =>
          `${it.product_name_snapshot}\n  ${formatQty(it.qty)} ${it.unit_name_snapshot} x ${formatRupiah(it.unit_price)} = ${formatRupiah(it.line_total)}`,
      ),
      '--------------------------------',
      `Subtotal: ${formatRupiah(sale.subtotal)}`,
      ...(sale.discount_total > 0 ? [`Diskon: -${formatRupiah(sale.discount_total)}`] : []),
      `TOTAL: ${formatRupiah(sale.grand_total)}`,
      ...sale.payments.map(
        (p) =>
          `${methodLabel[p.method] ?? p.method}: ${formatRupiah(p.amount)}${p.change_amount && p.change_amount > 0 ? ` (Kembali ${formatRupiah(p.change_amount)})` : ''}`,
      ),
      '--------------------------------',
      'Terima kasih telah berbelanja!',
    ];
    try {
      await navigator.clipboard.writeText(lines.filter(Boolean).join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard denial
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#171717]/60 p-4">
      <div className="flex max-h-[92vh] w-full max-w-md flex-col rounded-xl border border-[#E0E0E0] bg-white">
        <div className="flex items-center justify-between border-b border-[#E0E0E0] px-5 py-3.5">
          <div>
            <h3 className="text-sm font-bold text-[#171717]">Pratinjau Struk Thermal 58mm</h3>
            <p className="text-xs text-[#424242]">
              {sale.receipt_number} ·{' '}
              <span className={isSynced ? 'font-semibold text-[#009688]' : 'font-semibold text-[#FF8A00]'}>
                {isSynced ? 'Tersinkron ke Cloud' : 'Tersimpan Lokal (Menunggu Sync)'}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#9E9E9E] hover:bg-[#F4F4F2] hover:text-[#171717]"
            aria-label="Tutup struk"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto bg-[#F4F4F2] p-5">
          <div
            id="thermal-receipt-print"
            className="mx-auto w-full max-w-[300px] border border-[#E0E0E0] bg-white p-4 font-mono text-xs text-[#171717]"
          >
            <div className="text-center">
              <p className="text-sm font-bold uppercase tracking-tight">
                {outlet?.name ?? 'ADYAN POS'}
              </p>
              <p className="mt-0.5 text-[11px] text-[#424242]">{outlet?.address}</p>
              <p className="text-[11px] text-[#424242]">Telp: {outlet?.phone}</p>
            </div>

            <div className="my-2.5 border-t border-dashed border-[#E0E0E0]" />

            <div className="space-y-0.5 text-[11px] tabular-nums">
              <div className="flex justify-between">
                <span>No. Struk</span>
                <span className="font-semibold">{sale.receipt_number}</span>
              </div>
              <div className="flex justify-between">
                <span>Waktu</span>
                <span>{formatDateTime(sale.device_created_at)}</span>
              </div>
              <div className="flex justify-between">
                <span>Kasir</span>
                <span>{sale.cashier_name}</span>
              </div>
              {sale.customer_name && (
                <div className="flex justify-between">
                  <span>Pelanggan</span>
                  <span>{sale.customer_name}</span>
                </div>
              )}
            </div>

            {sale.status === 'VOIDED' && (
              <div className="my-2 border border-[#E53935] bg-[#E53935]/10 px-2 py-1 text-center text-[11px] font-bold text-[#A51E25]">
                TRANSAKSI VOID: {sale.void_reason}
              </div>
            )}

            <div className="my-2.5 border-t border-dashed border-[#E0E0E0]" />

            <div className="space-y-2 text-[11px] tabular-nums">
              {sale.items.map((item) => (
                <div key={item.id}>
                  <p className="font-semibold text-[#171717]">{item.product_name_snapshot}</p>
                  <div className="flex justify-between text-[#424242]">
                    <span>
                      {formatQty(item.qty)} {item.unit_name_snapshot} x {formatRupiah(item.unit_price)}
                    </span>
                    <span className="font-semibold text-[#171717]">
                      {formatRupiah(item.line_total)}
                    </span>
                  </div>
                  {item.discount_amount > 0 && (
                    <div className="flex justify-between text-[10px] text-[#E53935]">
                      <span>Diskon item</span>
                      <span>-{formatRupiah(item.discount_amount)}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="my-2.5 border-t border-dashed border-[#E0E0E0]" />

            <div className="space-y-1 text-[11px] tabular-nums">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{formatRupiah(sale.subtotal)}</span>
              </div>
              {sale.discount_total > 0 && (
                <div className="flex justify-between text-[#E53935]">
                  <span>Diskon Keranjang</span>
                  <span>-{formatRupiah(sale.discount_total)}</span>
                </div>
              )}
              <div className="flex justify-between pt-1 text-sm font-bold text-[#171717]">
                <span>TOTAL</span>
                <span>{formatRupiah(sale.grand_total)}</span>
              </div>
            </div>

            <div className="my-2.5 border-t border-dashed border-[#E0E0E0]" />

            <div className="space-y-1 text-[11px] tabular-nums">
              {sale.payments.map((p) => (
                <React.Fragment key={p.id}>
                  <div className="flex justify-between">
                    <span>{methodLabel[p.method] ?? p.method}</span>
                    <span>{formatRupiah(p.amount)}</span>
                  </div>
                  {p.cash_received !== null && (
                    <div className="flex justify-between text-[#424242]">
                      <span>Uang Diterima</span>
                      <span>{formatRupiah(p.cash_received)}</span>
                    </div>
                  )}
                  {p.change_amount !== null && p.change_amount > 0 && (
                    <div className="flex justify-between font-semibold text-[#171717]">
                      <span>Kembalian</span>
                      <span>{formatRupiah(p.change_amount)}</span>
                    </div>
                  )}
                </React.Fragment>
              ))}
            </div>

            <div className="my-2.5 border-t border-dashed border-[#E0E0E0]" />
            <p className="text-center text-[10px] text-[#9E9E9E]">
              Terima kasih telah berbelanja. Simpan struk sebagai bukti transaksi.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E0E0E0] px-5 py-3.5">
          <button
            type="button"
            onClick={handleCopyText}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E0E0E0] bg-white px-3 py-2 text-xs font-semibold text-[#171717] hover:bg-[#F4F4F2] whitespace-nowrap shrink-0"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-[#009688]" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-[#424242]" />
            )}
            {copied ? 'Tersalin' : 'Salin Struk'}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E0E0E0] bg-white px-3.5 py-2 text-xs font-semibold text-[#171717] hover:bg-[#F4F4F2] whitespace-nowrap shrink-0"
            >
              <Printer className="h-3.5 w-3.5 text-[#2D3E50]" />
              Cetak
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-[#A51E25] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8A181E] whitespace-nowrap shrink-0"
            >
              Transaksi Baru
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
