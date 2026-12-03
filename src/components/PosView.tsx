import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Barcode,
  CreditCard,
  History,
  Minus,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShoppingCart,
  Trash2,
  UserCheck,
  Wallet,
} from 'lucide-react';
import type {
  CashierShift,
  Category,
  Customer,
  Outlet,
  Payment,
  PaymentMethod,
  Product,
  ProductUnit,
  Receivable,
  Sale,
  SaleItem,
  StockBalance,
  UserAccount,
} from '../shared/types';
import {
  formatDateTime,
  formatQty,
  formatRupiah,
  generateReceiptNumber,
  generateUuid,
} from '../utils/format';

interface CartLine {
  key: string;
  product: Product;
  unit: ProductUnit;
  qty: number;
  discountAmount: number;
}

interface PosViewProps {
  outlet: Outlet;
  deviceId: string;
  currentUser: UserAccount;
  categories: Category[];
  products: Product[];
  productUnits: ProductUnit[];
  stockBalances: StockBalance[];
  customers: Customer[];
  receivables: Receivable[];
  sales: Sale[];
  activeShift: CashierShift | null;
  onRequestPin: (opts: {
    title: string;
    description: string;
    onAuthorized: (by: UserAccount) => void;
  }) => void;
  onCommitSale: (sale: Sale) => Promise<void>;
  onVoidSale: (saleId: string, reason: string, authorizedBy: UserAccount) => Promise<void>;
  onViewReceipt: (sale: Sale) => void;
  onOpenShiftModal: () => void;
}

export const PosView: React.FC<PosViewProps> = ({
  outlet,
  deviceId,
  currentUser,
  categories,
  products,
  productUnits,
  stockBalances,
  customers,
  receivables,
  sales,
  activeShift,
  onRequestPin,
  onCommitSale,
  onVoidSale,
  onViewReceipt,
  onOpenShiftModal,
}) => {
  const [search, setSearch] = useState('');
  const [activeCat, setActiveCat] = useState<string>('ALL');
  const [selectedUnitByProduct, setSelectedUnitByProduct] = useState<Record<string, string>>({});
  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartDiscount, setCartDiscount] = useState(0);
  const [cartDiscountAuthorized, setCartDiscountAuthorized] = useState(false);

  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [customerQuery, setCustomerQuery] = useState('');
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);

  const [paymentMode, setPaymentMode] = useState<'CASH' | 'NON_CASH' | 'TEMPO'>('CASH');
  const [nonCashType, setNonCashType] = useState<'QRIS_STATIC' | 'TRANSFER'>('QRIS_STATIC');
  const [cashReceivedInput, setCashReceivedInput] = useState('');
  const [tempoCashPartInput, setTempoCashPartInput] = useState('0');
  const [paymentNote, setPaymentNote] = useState('');
  const [rightTab, setRightTab] = useState<'CART' | 'HISTORY'>('CART');
  const [submitting, setSubmitting] = useState(false);

  const [voidTarget, setVoidTarget] = useState<Sale | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const searchInputRef = useRef<HTMLInputElement>(null);

  const balanceMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const b of stockBalances) {
      if (b.outlet_id === outlet.id) m.set(b.product_id, b.qty_on_hand);
    }
    return m;
  }, [stockBalances, outlet.id]);

  const unitsByProduct = useMemo(() => {
    const m = new Map<string, ProductUnit[]>();
    for (const u of productUnits) {
      const list = m.get(u.product_id) ?? [];
      list.push(u);
      m.set(u.product_id, list);
    }
    return m;
  }, [productUnits]);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories],
  );

  const customerOutstandingMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of receivables) {
      if (r.status === 'UNPAID' || r.status === 'PARTIAL') {
        m.set(r.customer_id, (m.get(r.customer_id) ?? 0) + (r.principal_amount - r.paid_amount));
      }
    }
    return m;
  }, [receivables]);

  const posKpis = useMemo(() => {
    const relevantSales =
      currentUser.role === 'CASHIER'
        ? sales.filter((s) => s.cashier_id === currentUser.id)
        : sales;
    const completed = relevantSales.filter((s) => s.status === 'COMPLETED');
    const omzet = completed.reduce((acc, s) => acc + s.grand_total, 0);
    const totalOpenKasbon = receivables
      .filter((r) => r.status === 'UNPAID' || r.status === 'PARTIAL')
      .reduce((acc, r) => acc + (r.principal_amount - r.paid_amount), 0);
    const lowStockCount = products.filter((p) => {
      if (!p.is_active) return false;
      const qty = balanceMap.get(p.id) ?? 0;
      return qty <= p.min_stock;
    }).length;
    return {
      omzet,
      txCompleted: completed.length,
      txVoided: relevantSales.filter((s) => s.status === 'VOIDED').length,
      totalOpenKasbon,
      lowStockCount,
    };
  }, [balanceMap, currentUser.id, currentUser.role, products, receivables, sales]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (!p.is_active) return false;
      if (activeCat !== 'ALL' && p.category_id !== activeCat) return false;
      if (!q) return true;
      const units = unitsByProduct.get(p.id) ?? [];
      const matchesBarcode = units.some((u) => u.barcode.toLowerCase().includes(q));
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        matchesBarcode
      );
    });
  }, [products, activeCat, search, unitsByProduct]);

  const filteredCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) => c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q),
    );
  }, [customers, customerQuery]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId],
  );

  const getActiveUnit = (product: Product): ProductUnit | undefined => {
    const units = unitsByProduct.get(product.id) ?? [];
    const chosenId = selectedUnitByProduct[product.id];
    return units.find((u) => u.id === chosenId) ?? units.find((u) => u.is_default) ?? units[0];
  };

  const addToCart = (product: Product, explicitUnit?: ProductUnit) => {
    const unit = explicitUnit ?? getActiveUnit(product);
    if (!unit) return;
    const key = `${product.id}::${unit.id}`;
    setCart((prev) => {
      const idx = prev.findIndex((line) => line.key === key);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: Math.round((next[idx].qty + 1) * 1000) / 1000 };
        return next;
      }
      return [...prev, { key, product, unit, qty: 1, discountAmount: 0 }];
    });
    setRightTab('CART');
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && search.trim()) {
      e.preventDefault();
      const q = search.trim().toLowerCase();
      for (const p of products) {
        const units = unitsByProduct.get(p.id) ?? [];
        const matchedUnit = units.find((u) => u.barcode.toLowerCase() === q);
        if (matchedUnit) {
          addToCart(p, matchedUnit);
          setSearch('');
          return;
        }
        if (p.sku.toLowerCase() === q) {
          addToCart(p);
          setSearch('');
          return;
        }
      }
      if (filteredProducts.length === 1) {
        addToCart(filteredProducts[0]);
        setSearch('');
      }
    }
  };

  const subtotal = useMemo(
    () =>
      cart.reduce(
        (acc, line) =>
          acc + Math.max(0, Math.round(line.qty * line.unit.sell_price - line.discountAmount)),
        0,
      ),
    [cart],
  );
  const grandTotal = Math.max(0, subtotal - cartDiscount);
  const cashReceivedNum = Number(cashReceivedInput || 0);
  const cashChange = paymentMode === 'CASH' ? Math.max(0, cashReceivedNum - grandTotal) : 0;

  const tempoCashPart = Math.min(grandTotal, Math.max(0, Number(tempoCashPartInput || 0)));
  const tempoDebtPart = Math.max(0, grandTotal - tempoCashPart);

  const handleDiscountChange = (valStr: string) => {
    const val = Math.max(0, Number(valStr) || 0);
    if (currentUser.role === 'CASHIER' && val > 5000 && !cartDiscountAuthorized) {
      onRequestPin({
        title: 'Otorisasi Diskon Manual',
        description: `Diskon keranjang ${formatRupiah(val)} melebihi batas Kasir (maks Rp 5.000). Masukkan PIN Admin/Pemilik.`,
        onAuthorized: () => {
          setCartDiscountAuthorized(true);
          setCartDiscount(val);
        },
      });
      return;
    }
    setCartDiscount(val);
  };

  const executeCommitSale = async () => {
    if (cart.length === 0) return;
    setSubmitting(true);
    try {
      const saleId = generateUuid();
      const nowIso = new Date().toISOString();
      const receiptNumber = generateReceiptNumber(sales.length);

      const items: SaleItem[] = cart.map((line) => ({
        id: generateUuid(),
        sale_id: saleId,
        product_id: line.product.id,
        product_unit_id: line.unit.id,
        product_name_snapshot: line.product.name,
        unit_name_snapshot: line.unit.unit_name,
        conversion_factor: line.unit.conversion_factor,
        qty: line.qty,
        unit_price: line.unit.sell_price,
        unit_cost: Math.round(line.product.cost_price * line.unit.conversion_factor),
        discount_amount: line.discountAmount,
        line_total: Math.max(
          0,
          Math.round(line.qty * line.unit.sell_price - line.discountAmount),
        ),
      }));

      const payments: Payment[] = [];
      if (paymentMode === 'CASH') {
        const received = cashReceivedNum >= grandTotal ? cashReceivedNum : grandTotal;
        payments.push({
          id: generateUuid(),
          sale_id: saleId,
          method: 'CASH',
          amount: grandTotal,
          cash_received: received,
          change_amount: Math.max(0, received - grandTotal),
          reference_note: null,
        });
      } else if (paymentMode === 'NON_CASH') {
        payments.push({
          id: generateUuid(),
          sale_id: saleId,
          method: nonCashType as PaymentMethod,
          amount: grandTotal,
          cash_received: null,
          change_amount: null,
          reference_note:
            paymentNote.trim() || (nonCashType === 'QRIS_STATIC' ? 'QRIS Statis' : 'Transfer Bank'),
        });
      } else {
        if (tempoCashPart > 0) {
          payments.push({
            id: generateUuid(),
            sale_id: saleId,
            method: 'CASH',
            amount: tempoCashPart,
            cash_received: tempoCashPart,
            change_amount: 0,
            reference_note: 'Bayar sebagian saat kasbon',
          });
        }
        if (tempoDebtPart > 0) {
          payments.push({
            id: generateUuid(),
            sale_id: saleId,
            method: 'RECEIVABLE',
            amount: tempoDebtPart,
            cash_received: null,
            change_amount: null,
            reference_note: paymentNote.trim() || 'Kasbon tempo 7 hari',
          });
        }
      }

      const sale: Sale = {
        id: saleId,
        tenant_id: outlet.tenant_id,
        outlet_id: outlet.id,
        shift_id: activeShift?.id ?? null,
        cashier_id: currentUser.id,
        cashier_name: currentUser.name,
        customer_id: selectedCustomer?.id ?? null,
        customer_name: selectedCustomer?.name ?? null,
        device_id: deviceId,
        receipt_number: receiptNumber,
        subtotal,
        discount_total: cartDiscount,
        grand_total: grandTotal,
        status: 'COMPLETED',
        void_reason: null,
        void_authorized_by: null,
        idempotency_key: generateUuid(),
        device_created_at: nowIso,
        server_received_at: null,
        items,
        payments,
      };

      await onCommitSale(sale);
      setCart([]);
      setCartDiscount(0);
      setCartDiscountAuthorized(false);
      setCashReceivedInput('');
      setTempoCashPartInput('0');
      setPaymentNote('');
      setPaymentMode('CASH');
      onViewReceipt(sale);
      searchInputRef.current?.focus();
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    if (paymentMode === 'CASH' && cashReceivedInput !== '' && cashReceivedNum < grandTotal) {
      return;
    }
    if (paymentMode === 'TEMPO') {
      if (!selectedCustomer) return;
      const existingDebt = customerOutstandingMap.get(selectedCustomer.id) ?? 0;
      const nextDebt = existingDebt + tempoDebtPart;
      if (selectedCustomer.credit_limit > 0 && nextDebt > selectedCustomer.credit_limit) {
        onRequestPin({
          title: 'Limit Kasbon Terlampaui',
          description: `Total piutang ${selectedCustomer.name} akan menjadi ${formatRupiah(nextDebt)} (melebihi batas ${formatRupiah(selectedCustomer.credit_limit)}). Otorisasi Admin/Pemilik diperlukan.`,
          onAuthorized: () => {
            void executeCommitSale();
          },
        });
        return;
      }
    }
    await executeCommitSale();
  };

  const handleStartVoid = (sale: Sale) => {
    setVoidTarget(sale);
    setVoidReason('');
  };

  const handleConfirmVoid = (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidTarget || !voidReason.trim()) return;
    const target = voidTarget;
    const reason = voidReason.trim();
    setVoidTarget(null);
    onRequestPin({
      title: 'Konfirmasi Void Transaksi',
      description: `Batalkan struk ${target.receipt_number} (${formatRupiah(target.grand_total)}) dan kembalikan stok ke ledger?`,
      onAuthorized: (authUser) => {
        void onVoidSale(target.id, reason, authUser);
      },
    });
  };

  const shiftSales = useMemo(() => {
    const scoped =
      currentUser.role === 'CASHIER'
        ? sales.filter((s) => s.cashier_id === currentUser.id)
        : sales;
    return scoped.slice(0, 20);
  }, [currentUser.id, currentUser.role, sales]);

  return (
    <div className="space-y-4">
      {/* Role-Scoped POS Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-[#E0E0E0] bg-white px-4 py-3">
          <p className="text-[11px] font-medium text-[#424242]">
            {currentUser.role === 'CASHIER' ? 'Penjualan Shift Anda' : 'Omzet Penjualan'}
          </p>
          <p className="mt-1 font-mono text-lg font-extrabold tabular-nums text-[#A51E25]">
            {formatRupiah(posKpis.omzet)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#9E9E9E] tabular-nums">
            {posKpis.txCompleted} selesai · {posKpis.txVoided} void
          </p>
        </div>

        <div className="rounded-xl border border-[#E0E0E0] bg-white px-4 py-3">
          <p className="text-[11px] font-medium text-[#424242]">Katalog Produk Aktif</p>
          <p className="mt-1 font-mono text-lg font-extrabold tabular-nums text-[#2D3E50]">
            {products.filter((p) => p.is_active).length} Item
          </p>
          <p className="mt-0.5 text-[11px] text-[#9E9E9E] tabular-nums">
            {categories.length} kategori · multi-satuan
          </p>
        </div>

        {currentUser.role === 'CASHIER' ? (
          <div className="rounded-xl border border-[#E0E0E0] bg-white px-4 py-3">
            <p className="text-[11px] font-medium text-[#424242]">Laci Kasir Shift Anda</p>
            <p
              className={`mt-1 font-mono text-lg font-extrabold tabular-nums ${
                activeShift ? 'text-[#009688]' : 'text-[#FF8A00]'
              }`}
            >
              {activeShift ? formatRupiah(activeShift.opening_cash) : 'Belum Buka'}
            </p>
            <p className="mt-0.5 text-[11px] text-[#9E9E9E]">
              {activeShift ? 'Modal awal shift aktif' : 'Klik Buka Shift sebelum transaksi'}
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-[#E0E0E0] bg-white px-4 py-3">
            <p className="text-[11px] font-medium text-[#424242]">Piutang Kasbon Aktif</p>
            <p className="mt-1 font-mono text-lg font-extrabold tabular-nums text-[#171717]">
              {formatRupiah(posKpis.totalOpenKasbon)}
            </p>
            <p className="mt-0.5 text-[11px] font-semibold text-[#FF8A00] tabular-nums">
              {receivables.filter((r) => r.status === 'UNPAID' || r.status === 'PARTIAL').length} nota belum lunas
            </p>
          </div>
        )}

        <div className="rounded-xl border border-[#E0E0E0] bg-white px-4 py-3">
          <p className="text-[11px] font-medium text-[#424242]">Peringatan Stok</p>
          <p
            className={`mt-1 font-mono text-lg font-extrabold tabular-nums ${
              posKpis.lowStockCount > 0 ? 'text-[#FF8A00]' : 'text-[#009688]'
            }`}
          >
            {posKpis.lowStockCount} Barang
          </p>
          <p className="mt-0.5 text-[11px] text-[#9E9E9E]">
            {posKpis.lowStockCount > 0 ? 'Stok menipis / kosong' : 'Semua stok aman'}
          </p>
        </div>
      </div>

      {/* Main Split POS Terminal */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left 7 cols: Instant Product Catalog */}
        <div className="flex flex-col rounded-xl border border-[#E0E0E0] bg-white lg:col-span-7">
          <div className="border-b border-[#E0E0E0] p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9E9E9E]" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="Cari nama barang, SKU, atau scan barcode (Tekan Enter)..."
                  className="w-full rounded-lg border border-[#E0E0E0] bg-[#F4F4F2] py-2.5 pl-10 pr-4 text-sm text-[#171717] placeholder:text-[#9E9E9E] focus:border-[#A51E25] focus:bg-white focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  const sampleCodes = [
                    '089686010947',
                    '899100100101',
                    '899269640101',
                    '899100900301',
                  ];
                  const code = sampleCodes[Math.floor(Math.random() * sampleCodes.length)];
                  for (const p of products) {
                    const u = (unitsByProduct.get(p.id) ?? []).find((x) => x.barcode === code);
                    if (u) {
                      addToCart(p, u);
                      return;
                    }
                  }
                }}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#E0E0E0] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#171717] hover:bg-[#F4F4F2] whitespace-nowrap shrink-0"
                title="Simulasi scan barcode scanner USB/Bluetooth"
              >
                <Barcode className="h-4 w-4 text-[#A51E25]" />
                Simulasi Scan
              </button>
            </div>

            <div className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setActiveCat('ALL')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  activeCat === 'ALL'
                    ? 'bg-[#2D3E50] text-white'
                    : 'bg-[#F4F4F2] text-[#424242] hover:bg-[#E0E0E0]'
                }`}
              >
                Semua ({products.length})
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCat(cat.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    activeCat === cat.id
                      ? 'bg-[#2D3E50] text-white'
                      : 'bg-[#F4F4F2] text-[#424242] hover:bg-[#E0E0E0]'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          </div>

          {/* Product Grid */}
          <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
            {filteredProducts.length === 0 ? (
              <div className="col-span-full py-12 text-center">
                <p className="text-sm font-semibold text-[#171717]">Produk tidak ditemukan</p>
                <p className="mt-1 text-xs text-[#424242]">
                  Ubah kata kunci pencarian atau pilih kategori lain.
                </p>
              </div>
            ) : (
              filteredProducts.map((product) => {
                const units = unitsByProduct.get(product.id) ?? [];
                const activeUnit = getActiveUnit(product);
                const qtyOnHand = balanceMap.get(product.id) ?? 0;
                const isLow = qtyOnHand > 0 && qtyOnHand <= product.min_stock;
                const isNegativeOrZero = qtyOnHand <= 0;

                return (
                  <div
                    key={product.id}
                    className="flex flex-col justify-between rounded-lg border border-[#E0E0E0] bg-white p-3.5 transition-colors hover:border-[#2D3E50]"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs text-[#424242]">
                          {categoryMap.get(product.category_id) ?? 'Umum'} ·{' '}
                          <span className="font-mono text-[#9E9E9E]">{product.sku}</span>
                        </p>
                      </div>
                      <h4 className="mt-1 line-clamp-2 text-sm font-bold text-[#171717]">
                        {product.name}
                      </h4>

                      {units.length > 1 && (
                        <div className="mt-2.5 flex flex-wrap gap-1">
                          {units.map((u) => (
                            <button
                              key={u.id}
                              type="button"
                              onClick={() =>
                                setSelectedUnitByProduct((prev) => ({
                                  ...prev,
                                  [product.id]: u.id,
                                }))
                              }
                              className={`rounded border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${
                                activeUnit?.id === u.id
                                  ? 'border-[#171717] bg-[#171717] text-white'
                                  : 'border-[#E0E0E0] bg-[#F4F4F2] text-[#424242] hover:bg-[#E0E0E0]'
                              }`}
                            >
                              {u.unit_name}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="mt-3 border-t border-[#E0E0E0]/70 pt-2.5">
                      <div className="flex items-end justify-between gap-2">
                        <div>
                          <p className="font-mono text-base font-bold tabular-nums text-[#171717]">
                            {activeUnit ? formatRupiah(activeUnit.sell_price) : '—'}
                          </p>
                          <p
                            className={`mt-0.5 font-mono text-[11px] tabular-nums ${
                              isNegativeOrZero
                                ? 'font-semibold text-[#E53935]'
                                : isLow
                                  ? 'font-semibold text-[#FF8A00]'
                                  : 'text-[#424242]'
                            }`}
                          >
                            Stok: {formatQty(qtyOnHand)} {product.base_unit}
                            {isNegativeOrZero
                              ? ' (Kosong · Boleh Jual)'
                              : isLow
                                ? ' (Menipis)'
                                : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => addToCart(product)}
                          className="inline-flex h-9 items-center gap-1 rounded-lg bg-[#171717] px-3 text-xs font-semibold text-white hover:bg-[#2D3E50] active:scale-[0.98] whitespace-nowrap shrink-0"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Tambah
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right 5 cols: Cart & Checkout Terminal */}
        <div className="flex flex-col rounded-xl border border-[#E0E0E0] bg-white lg:col-span-5">
          {/* Shift & Tab Header */}
          <div className="flex items-center justify-between gap-2 border-b border-[#E0E0E0] px-4 py-3">
            <div className="flex items-center gap-1 rounded-lg bg-[#F4F4F2] p-1">
              <button
                type="button"
                onClick={() => setRightTab('CART')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  rightTab === 'CART'
                    ? 'bg-white text-[#171717] border border-[#E0E0E0]'
                    : 'text-[#424242]'
                }`}
              >
                <ShoppingCart className="h-3.5 w-3.5 text-[#A51E25]" />
                Keranjang ({cart.length})
              </button>
              <button
                type="button"
                onClick={() => setRightTab('HISTORY')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  rightTab === 'HISTORY'
                    ? 'bg-white text-[#171717] border border-[#E0E0E0]'
                    : 'text-[#424242]'
                }`}
              >
                <History className="h-3.5 w-3.5 text-[#2D3E50]" />
                Riwayat ({shiftSales.length})
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenShiftModal}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                activeShift
                  ? 'border-[#009688]/40 bg-[#009688]/10 text-[#171717] hover:bg-[#009688]/15'
                  : 'border-[#FF8A00]/50 bg-[#FF8A00]/12 text-[#171717] hover:bg-[#FF8A00]/20'
              }`}
            >
              <Wallet
                className={`h-3.5 w-3.5 ${activeShift ? 'text-[#009688]' : 'text-[#FF8A00]'}`}
              />
              {activeShift ? 'Shift Aktif · Tutup' : 'Buka Shift'}
            </button>
          </div>

          {rightTab === 'HISTORY' ? (
            <div className="max-h-[680px] flex-1 divide-y divide-[#E0E0E0] overflow-y-auto p-4">
              {shiftSales.length === 0 ? (
                <p className="py-12 text-center text-sm text-[#424242]">
                  Belum ada transaksi tercatat.
                </p>
              ) : (
                shiftSales.map((s) => (
                  <div key={s.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#171717]">
                            {s.receipt_number}
                          </span>
                          <span
                            className={`text-[11px] font-semibold ${
                              s.status === 'VOIDED' ? 'text-[#E53935]' : 'text-[#009688]'
                            }`}
                          >
                            · {s.status === 'VOIDED' ? 'VOID' : 'SELESAI'}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#424242]">
                          {formatDateTime(s.device_created_at)} · {s.cashier_name}
                          {s.customer_name ? ` · ${s.customer_name}` : ''}
                        </p>
                      </div>
                      <p
                        className={`font-mono text-sm font-bold tabular-nums ${
                          s.status === 'VOIDED' ? 'text-[#9E9E9E] line-through' : 'text-[#171717]'
                        }`}
                      >
                        {formatRupiah(s.grand_total)}
                      </p>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onViewReceipt(s)}
                        className="inline-flex items-center gap-1 rounded border border-[#E0E0E0] px-2.5 py-1 text-[11px] font-semibold text-[#171717] hover:bg-[#F4F4F2]"
                      >
                        <Printer className="h-3 w-3 text-[#2D3E50]" />
                        Lihat Struk
                      </button>
                      {s.status === 'COMPLETED' && (
                        <button
                          type="button"
                          onClick={() => handleStartVoid(s)}
                          className="inline-flex items-center gap-1 rounded border border-[#E53935]/40 bg-[#E53935]/10 px-2.5 py-1 text-[11px] font-semibold text-[#A51E25] hover:bg-[#E53935]/15"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Void Transaksi
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : (
            <div className="flex flex-1 flex-col justify-between p-4">
              <div className="space-y-4">
                {/* Customer Picker (< 1s local search) */}
                <div className="relative">
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <UserCheck className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9E9E9E]" />
                      <input
                        type="text"
                        value={
                          selectedCustomer
                            ? `${selectedCustomer.name} (${selectedCustomer.phone})`
                            : customerQuery
                        }
                        onFocus={() => setShowCustomerDropdown(true)}
                        onChange={(e) => {
                          setSelectedCustomerId('');
                          setCustomerQuery(e.target.value);
                          setShowCustomerDropdown(true);
                        }}
                        placeholder="Pelanggan Umum (atau cari nama/HP untuk Kasbon)..."
                        className="w-full rounded-lg border border-[#E0E0E0] bg-[#F4F4F2] py-2 pl-9 pr-8 text-xs text-[#171717] placeholder:text-[#9E9E9E] focus:border-[#171717] focus:bg-white focus:outline-none"
                      />
                    </div>
                    {selectedCustomer && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCustomerId('');
                          setCustomerQuery('');
                        }}
                        className="rounded-lg border border-[#E0E0E0] px-2.5 py-2 text-xs text-[#424242] hover:bg-[#F4F4F2]"
                      >
                        Reset
                      </button>
                    )}
                  </div>

                  {selectedCustomer && (
                    <p className="mt-1 font-mono text-[11px] text-[#424242] tabular-nums">
                      Sisa Piutang: {formatRupiah(customerOutstandingMap.get(selectedCustomer.id) ?? 0)}
                      {selectedCustomer.credit_limit > 0
                        ? ` · Limit: ${formatRupiah(selectedCustomer.credit_limit)}`
                        : ''}
                    </p>
                  )}

                  {showCustomerDropdown && !selectedCustomer && (
                    <div className="absolute z-20 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-[#E0E0E0] bg-white">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCustomerId('');
                          setCustomerQuery('');
                          setShowCustomerDropdown(false);
                        }}
                        className="flex w-full items-center justify-between px-3 py-2 text-left text-xs text-[#424242] hover:bg-[#F4F4F2]"
                      >
                        <span>Pelanggan Umum (Tunai / Non-Tunai)</span>
                      </button>
                      {filteredCustomers.map((c) => {
                        const debt = customerOutstandingMap.get(c.id) ?? 0;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setSelectedCustomerId(c.id);
                              setShowCustomerDropdown(false);
                            }}
                            className="flex w-full items-center justify-between border-t border-[#E0E0E0] px-3 py-2 text-left text-xs hover:bg-[#F4F4F2]"
                          >
                            <div>
                              <p className="font-semibold text-[#171717]">{c.name}</p>
                              <p className="text-[11px] text-[#424242]">{c.phone}</p>
                            </div>
                            {debt > 0 && (
                              <span className="font-mono text-[11px] font-semibold text-[#FF8A00] tabular-nums">
                                Kasbon {formatRupiah(debt)}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Cart Items */}
                <div className="max-h-[260px] divide-y divide-[#E0E0E0] overflow-y-auto rounded-lg border border-[#E0E0E0] px-3">
                  {cart.length === 0 ? (
                    <div className="py-10 text-center">
                      <p className="text-sm font-medium text-[#424242]">Keranjang masih kosong</p>
                      <p className="mt-1 text-xs text-[#9E9E9E]">
                        Pilih produk di sebelah kiri atau scan barcode untuk memulai transaksi.
                      </p>
                    </div>
                  ) : (
                    cart.map((line) => {
                      const currentBalance = balanceMap.get(line.product.id) ?? 0;
                      const neededBase = line.qty * line.unit.conversion_factor;
                      const exceedsLocal = neededBase > currentBalance;

                      return (
                        <div key={line.key} className="py-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-bold text-[#171717]">
                                {line.product.name}
                              </p>
                              <p className="text-[11px] text-[#424242] tabular-nums">
                                {line.unit.unit_name} · {formatRupiah(line.unit.sell_price)}
                                {exceedsLocal && (
                                  <span className="ml-1.5 font-semibold text-[#FF8A00]">
                                    (Stok lokal {formatQty(currentBalance)})
                                  </span>
                                )}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setCart((prev) => prev.filter((x) => x.key !== line.key))
                              }
                              className="p-1 text-[#9E9E9E] hover:text-[#E53935]"
                              aria-label="Hapus item"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <div className="mt-2 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setCart((prev) =>
                                    prev
                                      .map((x) =>
                                        x.key === line.key
                                          ? { ...x, qty: Math.round((x.qty - 1) * 1000) / 1000 }
                                          : x,
                                      )
                                      .filter((x) => x.qty > 0),
                                  )
                                }
                                className="flex h-7 w-7 items-center justify-center rounded border border-[#E0E0E0] bg-[#F4F4F2] text-[#171717] hover:bg-[#E0E0E0]"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <input
                                type="number"
                                min="0.001"
                                step={line.product.base_unit === 'kg' ? '0.25' : '1'}
                                value={line.qty}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  if (!Number.isFinite(val) || val <= 0) return;
                                  setCart((prev) =>
                                    prev.map((x) => (x.key === line.key ? { ...x, qty: val } : x)),
                                  );
                                }}
                                className="h-7 w-16 rounded border border-[#E0E0E0] text-center font-mono text-xs font-semibold tabular-nums text-[#171717] focus:border-[#171717] focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setCart((prev) =>
                                    prev.map((x) =>
                                      x.key === line.key
                                        ? { ...x, qty: Math.round((x.qty + 1) * 1000) / 1000 }
                                        : x,
                                    ),
                                  )
                                }
                                className="flex h-7 w-7 items-center justify-center rounded border border-[#E0E0E0] bg-[#F4F4F2] text-[#171717] hover:bg-[#E0E0E0]"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            </div>

                            <p className="font-mono text-xs font-bold tabular-nums text-[#171717]">
                              {formatRupiah(
                                Math.max(
                                  0,
                                  Math.round(line.qty * line.unit.sell_price - line.discountAmount),
                                ),
                              )}
                            </p>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Totals & Payment Section */}
              <div className="mt-4 space-y-3 border-t border-[#E0E0E0] pt-3">
                <div className="space-y-1.5 text-xs tabular-nums">
                  <div className="flex items-center justify-between text-[#424242]">
                    <span>Subtotal</span>
                    <span className="font-mono font-semibold text-[#171717]">
                      {formatRupiah(subtotal)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[#424242]">
                    <span>Diskon Keranjang (Rp)</span>
                    <input
                      type="number"
                      min={0}
                      step={500}
                      value={cartDiscount || ''}
                      onChange={(e) => handleDiscountChange(e.target.value)}
                      placeholder="0"
                      className="w-28 rounded border border-[#E0E0E0] px-2 py-1 text-right font-mono text-xs font-semibold text-[#171717] focus:border-[#171717] focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center justify-between pt-1 text-base font-extrabold text-[#171717]">
                    <span>Grand Total</span>
                    <span className="font-mono text-lg text-[#A51E25]">
                      {formatRupiah(grandTotal)}
                    </span>
                  </div>
                </div>

                {/* Payment Method Tabs */}
                <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-[#F4F4F2] p-1">
                  <button
                    type="button"
                    onClick={() => setPaymentMode('CASH')}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold whitespace-nowrap ${
                      paymentMode === 'CASH'
                        ? 'border border-[#E0E0E0] bg-white text-[#171717]'
                        : 'text-[#424242]'
                    }`}
                  >
                    <Banknote className="h-3.5 w-3.5 text-[#009688]" />
                    Tunai
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMode('NON_CASH')}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold whitespace-nowrap ${
                      paymentMode === 'NON_CASH'
                        ? 'border border-[#E0E0E0] bg-white text-[#171717]'
                        : 'text-[#424242]'
                    }`}
                  >
                    <CreditCard className="h-3.5 w-3.5 text-[#2D3E50]" />
                    QRIS / TF
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMode('TEMPO')}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold whitespace-nowrap ${
                      paymentMode === 'TEMPO'
                        ? 'border border-[#E0E0E0] bg-white text-[#171717]'
                        : 'text-[#424242]'
                    }`}
                  >
                    <Wallet className="h-3.5 w-3.5 text-[#FF8A00]" />
                    Kasbon
                  </button>
                </div>

                {paymentMode === 'CASH' && (
                  <div className="space-y-2 rounded-lg border border-[#E0E0E0] bg-[#F4F4F2] p-3">
                    <div className="flex flex-wrap gap-1.5">
                      {[grandTotal, 20000, 50000, 100000, 200000].map((preset, i) => (
                        <button
                          key={`${preset}-${i}`}
                          type="button"
                          disabled={grandTotal === 0}
                          onClick={() => setCashReceivedInput(String(preset))}
                          className="rounded border border-[#E0E0E0] bg-white px-2.5 py-1 font-mono text-[11px] font-semibold text-[#171717] hover:bg-[#E0E0E0]/40 disabled:opacity-40 tabular-nums"
                        >
                          {i === 0 ? 'Uang Pas' : formatRupiah(preset)}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <label className="text-xs font-semibold text-[#424242]">Uang Diterima</label>
                      <input
                        type="number"
                        min={0}
                        value={cashReceivedInput}
                        onChange={(e) => setCashReceivedInput(e.target.value)}
                        placeholder={String(grandTotal)}
                        className="w-36 rounded-lg border border-[#E0E0E0] bg-white px-3 py-1.5 text-right font-mono text-sm font-bold tabular-nums text-[#171717] focus:border-[#171717] focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className="font-medium text-[#424242]">Kembalian</span>
                      <span className="font-mono text-sm font-bold text-[#009688]">
                        {formatRupiah(cashChange)}
                      </span>
                    </div>
                    {cashReceivedInput !== '' && cashReceivedNum < grandTotal && (
                      <p className="text-xs font-semibold text-[#E53935]">
                        Uang diterima kurang {formatRupiah(grandTotal - cashReceivedNum)}.
                      </p>
                    )}
                  </div>
                )}

                {paymentMode === 'NON_CASH' && (
                  <div className="space-y-2 rounded-lg border border-[#E0E0E0] bg-[#F4F4F2] p-3">
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setNonCashType('QRIS_STATIC')}
                        className={`flex-1 rounded-md border py-1.5 text-xs font-semibold ${
                          nonCashType === 'QRIS_STATIC'
                            ? 'border-[#2D3E50] bg-[#2D3E50] text-white'
                            : 'border-[#E0E0E0] bg-white text-[#424242]'
                        }`}
                      >
                        QRIS Statis
                      </button>
                      <button
                        type="button"
                        onClick={() => setNonCashType('TRANSFER')}
                        className={`flex-1 rounded-md border py-1.5 text-xs font-semibold ${
                          nonCashType === 'TRANSFER'
                            ? 'border-[#2D3E50] bg-[#2D3E50] text-white'
                            : 'border-[#E0E0E0] bg-white text-[#424242]'
                        }`}
                      >
                        Transfer Bank
                      </button>
                    </div>
                    <input
                      type="text"
                      value={paymentNote}
                      onChange={(e) => setPaymentNote(e.target.value)}
                      placeholder="Catatan referensi (opsional, mis. BCA a.n. Budi)..."
                      className="w-full rounded-lg border border-[#E0E0E0] bg-white px-3 py-1.5 text-xs text-[#171717] focus:border-[#171717] focus:outline-none"
                    />
                  </div>
                )}

                {paymentMode === 'TEMPO' && (
                  <div className="space-y-2 rounded-lg border border-[#E0E0E0] bg-[#F4F4F2] p-3 text-xs">
                    {!selectedCustomer ? (
                      <div className="flex items-center gap-2 text-[#171717]">
                        <AlertTriangle className="h-4 w-4 shrink-0 text-[#FF8A00]" />
                        <span>
                          Pilih pelanggan terlebih dahulu di atas untuk mencatat kasbon/tempo.
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#424242]">
                            Bayar Tunai Sebagian (DP)
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={grandTotal}
                            value={tempoCashPartInput}
                            onChange={(e) => setTempoCashPartInput(e.target.value)}
                            className="w-32 rounded border border-[#E0E0E0] bg-white px-2.5 py-1 text-right font-mono font-bold tabular-nums text-[#171717] focus:outline-none"
                          />
                        </div>
                        <div className="flex items-center justify-between font-semibold text-[#171717] tabular-nums">
                          <span>Sisa Masuk Kasbon (Tempo 7 Hari)</span>
                          <span className="font-mono text-[#FF8A00]">
                            {formatRupiah(tempoDebtPart)}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  disabled={
                    submitting ||
                    cart.length === 0 ||
                    (paymentMode === 'CASH' &&
                      cashReceivedInput !== '' &&
                      cashReceivedNum < grandTotal) ||
                    (paymentMode === 'TEMPO' && !selectedCustomer)
                  }
                  onClick={handleCheckout}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#A51E25] px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-[#8A181E] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {submitting
                    ? 'Menyimpan Lokal...'
                    : `Bayar & Simpan (${formatRupiah(grandTotal)})`}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Void Reason Dialog */}
      {voidTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#171717]/60 p-4">
          <form
            onSubmit={handleConfirmVoid}
            className="w-full max-w-sm rounded-xl border border-[#E0E0E0] bg-white p-6"
          >
            <h3 className="text-base font-bold text-[#171717]">
              Void Struk {voidTarget.receipt_number}
            </h3>
            <p className="mt-1 text-xs text-[#424242]">
              Stok barang akan dikembalikan lewat catatan mutasi{' '}
              <span className="font-mono">VOID_IN</span> tanpa menghapus histori transaksi.
            </p>
            <div className="mt-4">
              <label className="block text-xs font-semibold text-[#424242]">
                Alasan Void Wajib Diisi
              </label>
              <input
                type="text"
                required
                autoFocus
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="Mis. Salah input jumlah / pelanggan batal beli"
                className="mt-1.5 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 text-sm text-[#171717] focus:border-[#A51E25] focus:outline-none"
              />
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVoidTarget(null)}
                className="rounded-lg border border-[#E0E0E0] px-4 py-2 text-xs font-semibold text-[#424242] hover:bg-[#F4F4F2]"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#A51E25] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8A181E]"
              >
                Lanjut ke PIN Supervisor
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
