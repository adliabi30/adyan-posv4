import React, { useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  ClipboardList,
  Lock,
  PackagePlus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  Category,
  MovementType,
  Outlet,
  Product,
  ProductUnit,
  StockBalance,
  StockMovement,
  UserAccount,
} from '../shared/types';
import { formatDateTime, formatQty, formatRupiah, generateUuid } from '../utils/format';

interface InventoryViewProps {
  outlet: Outlet;
  deviceId: string;
  currentUser: UserAccount;
  categories: Category[];
  products: Product[];
  productUnits: ProductUnit[];
  stockBalances: StockBalance[];
  stockMovements: StockMovement[];
  onCommitStockMovement: (mv: StockMovement) => Promise<void>;
  onCommitProduct: (
    product: Product,
    units: ProductUnit[],
    initialQty?: number,
  ) => Promise<void>;
}

const movementLabels: Record<MovementType, string> = {
  INITIAL: 'Stok Awal',
  PURCHASE_IN: 'Kulakan Masuk',
  SALE_OUT: 'Penjualan',
  VOID_IN: 'Retur / Void',
  ADJUSTMENT_IN: 'Penyesuaian (+)',
  ADJUSTMENT_OUT: 'Rusak / Hilang (-)',
  OPNAME: 'Stok Opname',
};

export const InventoryView: React.FC<InventoryViewProps> = ({
  outlet,
  deviceId,
  currentUser,
  categories,
  products,
  productUnits,
  stockBalances,
  stockMovements,
  onCommitStockMovement,
  onCommitProduct,
}) => {
  const [tab, setTab] = useState<'CATALOG' | 'LEDGER'>('CATALOG');
  const [search, setSearch] = useState('');
  const [ledgerProductFilter, setLedgerProductFilter] = useState<string>('ALL');

  const [showProductModal, setShowProductModal] = useState(false);
  const [prodName, setProdName] = useState('');
  const [prodSku, setProdSku] = useState('');
  const [prodCategory, setProdCategory] = useState(categories[0]?.id ?? 'cat-1');
  const [prodBaseUnit, setProdBaseUnit] = useState('pcs');
  const [prodCost, setProdCost] = useState('0');
  const [prodSell, setProdSell] = useState('0');
  const [prodBarcode, setProdBarcode] = useState('');
  const [prodMinStock, setProdMinStock] = useState('5');
  const [prodInitStock, setProdInitStock] = useState('0');

  const [movementModal, setMovementModal] = useState<{
    product: Product;
    mode: 'PURCHASE' | 'ADJUST';
  } | null>(null);
  const [mvType, setMvType] = useState<MovementType>('PURCHASE_IN');
  const [mvQty, setMvQty] = useState('');
  const [mvUnitCost, setMvUnitCost] = useState('');
  const [mvNotes, setMvNotes] = useState('');

  const canSeeHpp = currentUser.role === 'OWNER' || currentUser.role === 'ADMIN';
  const canEditStockAndCatalog = currentUser.role === 'OWNER' || currentUser.role === 'ADMIN';

  const balanceMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const b of stockBalances) {
      if (b.outlet_id === outlet.id) m.set(b.product_id, b.qty_on_hand);
    }
    return m;
  }, [stockBalances, outlet.id]);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories],
  );

  const unitsByProduct = useMemo(() => {
    const m = new Map<string, ProductUnit[]>();
    for (const u of productUnits) {
      const list = m.get(u.product_id) ?? [];
      list.push(u);
      m.set(u.product_id, list);
    }
    return m;
  }, [productUnits]);

  const productMap = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products],
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q),
    );
  }, [products, search]);

  const filteredMovements = useMemo(() => {
    return stockMovements.filter(
      (m) => ledgerProductFilter === 'ALL' || m.product_id === ledgerProductFilter,
    );
  }, [stockMovements, ledgerProductFilter]);

  const handleSaveNewProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditStockAndCatalog || !prodName.trim()) return;
    const productId = generateUuid();
    const now = new Date().toISOString();
    const newProduct: Product = {
      id: productId,
      tenant_id: outlet.tenant_id,
      category_id: prodCategory,
      sku: prodSku.trim() || `SKU-${Date.now().toString().slice(-4)}`,
      name: prodName.trim(),
      base_unit: prodBaseUnit.trim() || 'pcs',
      cost_price: Math.max(0, Number(prodCost) || 0),
      min_stock: Math.max(0, Number(prodMinStock) || 0),
      is_active: true,
      server_seq: 0,
      updated_at: now,
      deleted_at: null,
    };
    const defaultUnit: ProductUnit = {
      id: generateUuid(),
      product_id: productId,
      unit_name: prodBaseUnit.trim() || 'pcs',
      conversion_factor: 1,
      sell_price: Math.max(0, Number(prodSell) || 0),
      barcode: prodBarcode.trim() || `899${Date.now().toString().slice(-9)}`,
      is_default: true,
      server_seq: 0,
      updated_at: now,
      deleted_at: null,
    };
    await onCommitProduct(newProduct, [defaultUnit], Math.max(0, Number(prodInitStock) || 0));
    setShowProductModal(false);
    setProdName('');
    setProdSku('');
    setProdCost('0');
    setProdSell('0');
    setProdBarcode('');
    setProdInitStock('0');
  };

  const openMovementDialog = (product: Product, mode: 'PURCHASE' | 'ADJUST') => {
    setMovementModal({ product, mode });
    setMvType(mode === 'PURCHASE' ? 'PURCHASE_IN' : 'ADJUSTMENT_OUT');
    setMvQty('');
    setMvUnitCost(String(product.cost_price));
    setMvNotes('');
  };

  const handleSaveMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!movementModal || !canEditStockAndCatalog) return;
    const rawQty = Number(mvQty);
    if (!Number.isFinite(rawQty) || rawQty <= 0) return;

    const { product, mode } = movementModal;
    const delta =
      mode === 'PURCHASE' || mvType === 'ADJUSTMENT_IN'
        ? rawQty
        : mvType === 'OPNAME'
          ? rawQty - (balanceMap.get(product.id) ?? 0)
          : -rawQty;

    const mv: StockMovement = {
      id: generateUuid(),
      tenant_id: outlet.tenant_id,
      outlet_id: outlet.id,
      product_id: product.id,
      device_id: deviceId,
      user_id: currentUser.id,
      movement_type: mode === 'PURCHASE' ? 'PURCHASE_IN' : mvType,
      qty_delta: Math.round(delta * 1000) / 1000,
      unit_cost: mode === 'PURCHASE' ? Math.max(0, Number(mvUnitCost) || 0) : null,
      reference_type: mode === 'PURCHASE' ? 'PURCHASE' : 'OPNAME',
      reference_id: generateUuid(),
      notes: mvNotes.trim() || (mode === 'PURCHASE' ? 'Kulakan barang masuk' : 'Penyesuaian stok'),
      idempotency_key: generateUuid(),
      device_created_at: new Date().toISOString(),
      server_received_at: null,
    };

    await onCommitStockMovement(mv);
    setMovementModal(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 rounded-xl border border-[#E0E0E0] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-1 self-start rounded-lg bg-[#F4F4F2] p-1">
          <button
            type="button"
            onClick={() => setTab('CATALOG')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
              tab === 'CATALOG'
                ? 'border border-[#E0E0E0] bg-white text-[#171717]'
                : 'text-[#424242]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#A51E25]" />
            Master Produk &amp; Saldo Stok
          </button>
          <button
            type="button"
            onClick={() => setTab('LEDGER')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
              tab === 'LEDGER'
                ? 'border border-[#E0E0E0] bg-white text-[#171717]'
                : 'text-[#424242]'
            }`}
          >
            <ClipboardList className="h-3.5 w-3.5 text-[#2D3E50]" />
            Kartu Stok Ledger ({stockMovements.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          {!canSeeHpp && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#171717]">
              <Lock className="h-3.5 w-3.5 text-[#FF8A00]" />
              Mode Kasir: Harga Modal (HPP) &amp; edit stok disembunyikan
            </span>
          )}
          {canEditStockAndCatalog && (
            <button
              type="button"
              onClick={() => setShowProductModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#171717] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#2D3E50] whitespace-nowrap shrink-0"
            >
              <PackagePlus className="h-4 w-4" />
              Tambah Produk
            </button>
          )}
        </div>
      </div>

      {tab === 'CATALOG' ? (
        <div className="rounded-xl border border-[#E0E0E0] bg-white">
          <div className="border-b border-[#E0E0E0] p-4">
            <div className="relative max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9E9E9E]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter nama produk atau SKU..."
                className="w-full rounded-lg border border-[#E0E0E0] bg-[#F4F4F2] py-2 pl-9 pr-3 text-xs text-[#171717] placeholder:text-[#9E9E9E] focus:border-[#171717] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E0E0E0] bg-[#F4F4F2] text-[#424242]">
                  <th className="px-4 py-3 font-semibold">SKU &amp; Produk</th>
                  <th className="px-4 py-3 font-semibold">Kategori</th>
                  <th className="px-4 py-3 font-semibold">Satuan &amp; Harga Jual</th>
                  {canSeeHpp && <th className="px-4 py-3 text-right font-semibold">HPP (MAC)</th>}
                  <th className="px-4 py-3 text-right font-semibold">Saldo Stok</th>
                  {canEditStockAndCatalog && (
                    <th className="px-4 py-3 text-right font-semibold">Mutasi Stok</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E0E0E0]">
                {filteredProducts.map((p) => {
                  const units = unitsByProduct.get(p.id) ?? [];
                  const qty = balanceMap.get(p.id) ?? 0;
                  const isLow = qty > 0 && qty <= p.min_stock;
                  const isNeg = qty <= 0;

                  return (
                    <tr key={p.id} className="hover:bg-[#F4F4F2]/70">
                      <td className="px-4 py-3">
                        <p className="font-bold text-[#171717]">{p.name}</p>
                        <p className="font-mono text-[11px] text-[#9E9E9E]">{p.sku}</p>
                      </td>
                      <td className="px-4 py-3 text-[#424242]">
                        {categoryMap.get(p.category_id) ?? 'Umum'}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        <div className="space-y-0.5">
                          {units.map((u) => (
                            <p key={u.id} className="text-[#424242]">
                              <span className="font-medium">{u.unit_name}:</span>{' '}
                              <span className="font-mono font-semibold text-[#171717]">
                                {formatRupiah(u.sell_price)}
                              </span>
                            </p>
                          ))}
                        </div>
                      </td>
                      {canSeeHpp && (
                        <td className="px-4 py-3 text-right font-mono font-medium tabular-nums text-[#424242]">
                          {formatRupiah(p.cost_price)} / {p.base_unit}
                        </td>
                      )}
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        <span
                          className={`font-bold ${
                            isNeg
                              ? 'text-[#E53935]'
                              : isLow
                                ? 'text-[#FF8A00]'
                                : 'text-[#171717]'
                          }`}
                        >
                          {formatQty(qty)} {p.base_unit}
                        </span>
                        <p className="text-[11px] text-[#9E9E9E]">Min: {formatQty(p.min_stock)}</p>
                      </td>
                      {canEditStockAndCatalog && (
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openMovementDialog(p, 'PURCHASE')}
                              className="inline-flex items-center gap-1 rounded border border-[#009688]/40 bg-[#009688]/10 px-2.5 py-1 text-[11px] font-semibold text-[#171717] hover:bg-[#009688]/20 whitespace-nowrap"
                            >
                              <ArrowDownToLine className="h-3 w-3 text-[#009688]" />
                              Kulakan
                            </button>
                            <button
                              type="button"
                              onClick={() => openMovementDialog(p, 'ADJUST')}
                              className="rounded border border-[#E0E0E0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#171717] hover:bg-[#F4F4F2] whitespace-nowrap"
                            >
                              Opname
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-[#E0E0E0] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E0E0E0] p-4">
            <p className="text-xs text-[#424242]">
              Riwayat mutasi <span className="font-mono font-semibold text-[#171717]">append-only</span> (tidak dapat diubah/dihapus).
            </p>
            <select
              value={ledgerProductFilter}
              onChange={(e) => setLedgerProductFilter(e.target.value)}
              className="rounded-lg border border-[#E0E0E0] bg-[#F4F4F2] px-3 py-1.5 text-xs font-medium text-[#171717] focus:outline-none"
            >
              <option value="ALL">Semua Produk</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E0E0E0] bg-[#F4F4F2] text-[#424242]">
                  <th className="px-4 py-3 font-semibold">Waktu Perangkat</th>
                  <th className="px-4 py-3 font-semibold">Produk</th>
                  <th className="px-4 py-3 font-semibold">Jenis Mutasi</th>
                  <th className="px-4 py-3 text-right font-semibold">Sebelum</th>
                  <th className="px-4 py-3 text-right font-semibold">Perubahan</th>
                  <th className="px-4 py-3 text-right font-semibold">Sesudah</th>
                  <th className="px-4 py-3 font-semibold">Catatan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E0E0E0] tabular-nums">
                {filteredMovements.slice(0, 80).map((m) => {
                  const prod = productMap.get(m.product_id);
                  return (
                    <tr key={m.id} className="hover:bg-[#F4F4F2]/70">
                      <td className="px-4 py-2.5 font-mono text-[11px] text-[#424242] whitespace-nowrap">
                        {formatDateTime(m.device_created_at)}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-[#171717]">
                        {prod?.name ?? m.product_id}
                      </td>
                      <td className="px-4 py-2.5 text-[#424242]">
                        {movementLabels[m.movement_type] ?? m.movement_type}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-[#9E9E9E]">
                        {m.balance_before !== undefined ? formatQty(m.balance_before) : '—'}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono font-bold ${
                          m.qty_delta >= 0 ? 'text-[#009688]' : 'text-[#E53935]'
                        }`}
                      >
                        {m.qty_delta >= 0 ? '+' : ''}
                        {formatQty(m.qty_delta)} {prod?.base_unit ?? ''}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold text-[#171717]">
                        {m.balance_after !== undefined ? formatQty(m.balance_after) : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-[#424242]">{m.notes}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Tambah Produk */}
      {showProductModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#171717]/60 p-4">
          <form
            onSubmit={handleSaveNewProduct}
            className="w-full max-w-md rounded-xl border border-[#E0E0E0] bg-white p-6"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#171717]">Tambah Produk Baru</h3>
              <button
                type="button"
                onClick={() => setShowProductModal(false)}
                className="p-1 text-[#9E9E9E] hover:text-[#171717]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="font-semibold text-[#424242]">Nama Produk</label>
                <input
                  type="text"
                  required
                  value={prodName}
                  onChange={(e) => setProdName(e.target.value)}
                  placeholder="Mis. Tepung Terigu Segitiga Biru 1kg"
                  className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 text-sm text-[#171717] focus:border-[#171717] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-[#424242]">Kategori</label>
                  <select
                    value={prodCategory}
                    onChange={(e) => setProdCategory(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 text-xs text-[#171717] focus:outline-none"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-[#424242]">Satuan Dasar</label>
                  <input
                    type="text"
                    required
                    value={prodBaseUnit}
                    onChange={(e) => setProdBaseUnit(e.target.value)}
                    placeholder="pcs / kg / dus"
                    className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 text-xs text-[#171717] focus:outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-[#424242]">SKU (Opsional)</label>
                  <input
                    type="text"
                    value={prodSku}
                    onChange={(e) => setProdSku(e.target.value)}
                    placeholder="TPG-013"
                    className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 font-mono text-xs text-[#171717] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="font-semibold text-[#424242]">Barcode</label>
                  <input
                    type="text"
                    value={prodBarcode}
                    onChange={(e) => setProdBarcode(e.target.value)}
                    placeholder="Otomatis jika kosong"
                    className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 font-mono text-xs text-[#171717] focus:outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-[#424242]">Harga Modal / HPP (Rp)</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={prodCost}
                    onChange={(e) => setProdCost(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 font-mono text-xs text-[#171717] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="font-semibold text-[#424242]">Harga Jual (Rp)</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={prodSell}
                    onChange={(e) => setProdSell(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 font-mono text-xs text-[#171717] focus:outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-[#424242]">Stok Awal</label>
                  <input
                    type="number"
                    min={0}
                    step="0.001"
                    value={prodInitStock}
                    onChange={(e) => setProdInitStock(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 font-mono text-xs text-[#171717] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="font-semibold text-[#424242]">Peringatan Stok Min</label>
                  <input
                    type="number"
                    min={0}
                    step="0.001"
                    value={prodMinStock}
                    onChange={(e) => setProdMinStock(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 font-mono text-xs text-[#171717] focus:outline-none"
                  />
                </div>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowProductModal(false)}
                className="rounded-lg border border-[#E0E0E0] px-4 py-2 text-xs font-semibold text-[#424242]"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#A51E25] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8A181E]"
              >
                Simpan Produk
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Kulakan / Stok Opname */}
      {movementModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#171717]/60 p-4">
          <form
            onSubmit={handleSaveMovement}
            className="w-full max-w-sm rounded-xl border border-[#E0E0E0] bg-white p-6"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-[#171717]">
                  {movementModal.mode === 'PURCHASE' ? 'Catat Kulakan Masuk' : 'Penyesuaian / Opname'}
                </h3>
                <p className="text-xs text-[#424242]">
                  {movementModal.product.name} · Saldo kini:{' '}
                  <span className="font-mono font-semibold text-[#171717]">
                    {formatQty(balanceMap.get(movementModal.product.id) ?? 0)}{' '}
                    {movementModal.product.base_unit}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMovementModal(null)}
                className="p-1 text-[#9E9E9E] hover:text-[#171717]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              {movementModal.mode === 'ADJUST' && (
                <div>
                  <label className="font-semibold text-[#424242]">Jenis Penyesuaian</label>
                  <select
                    value={mvType}
                    onChange={(e) => setMvType(e.target.value as MovementType)}
                    className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 text-xs text-[#171717] focus:outline-none"
                  >
                    <option value="ADJUSTMENT_OUT">Barang Rusak / Hilang (-)</option>
                    <option value="ADJUSTMENT_IN">Koreksi Tambah (+)</option>
                    <option value="OPNAME">Set Saldo Fisik Opname (=)</option>
                  </select>
                </div>
              )}

              <div>
                <label className="font-semibold text-[#424242]">
                  {mvType === 'OPNAME'
                    ? `Total Stok Fisik Aktual (${movementModal.product.base_unit})`
                    : `Jumlah (${movementModal.product.base_unit})`}
                </label>
                <input
                  type="number"
                  required
                  min="0.001"
                  step="0.001"
                  autoFocus
                  value={mvQty}
                  onChange={(e) => setMvQty(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 font-mono text-sm font-bold text-[#171717] focus:border-[#171717] focus:outline-none"
                />
              </div>

              {movementModal.mode === 'PURCHASE' && (
                <div>
                  <label className="font-semibold text-[#424242]">
                    Harga Beli per {movementModal.product.base_unit} (Update HPP MAC)
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={mvUnitCost}
                    onChange={(e) => setMvUnitCost(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 font-mono text-sm font-bold text-[#171717] focus:border-[#171717] focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="font-semibold text-[#424242]">Alasan / Catatan</label>
                <input
                  type="text"
                  required={movementModal.mode === 'ADJUST'}
                  value={mvNotes}
                  onChange={(e) => setMvNotes(e.target.value)}
                  placeholder={
                    movementModal.mode === 'PURCHASE'
                      ? 'Mis. Nota supplier PT Sumber Makmur'
                      : 'Wajib diisi, mis. Kemasan sobek / opname mingguan'
                  }
                  className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 text-xs text-[#171717] focus:border-[#171717] focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMovementModal(null)}
                className="rounded-lg border border-[#E0E0E0] px-4 py-2 text-xs font-semibold text-[#424242]"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#A51E25] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8A181E]"
              >
                Simpan Mutasi
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
