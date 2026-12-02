import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import type {
  AuditLog,
  BootstrapResponse,
  CashierShift,
  Category,
  Customer,
  Expense,
  Outlet,
  Product,
  ProductUnit,
  Receivable,
  ReceivablePayment,
  Sale,
  StockBalance,
  StockMovement,
  SyncConflictLog,
  SyncPushItem,
  SyncPushResultItem,
  UserAccount,
  UserRole,
} from './src/shared/types.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const OUTLET_ID = '22222222-2222-4222-8222-222222222222';

// --- Password / PIN Hashing Helpers ---
function hashPinScrypt(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pin, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPinScrypt(pin: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  const candidate = crypto.scryptSync(pin, salt, 32);
  const storedBuf = Buffer.from(hashHex, 'hex');
  if (candidate.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(candidate, storedBuf);
}

function createOfflinePinDigest(pin: string, salt: string): string {
  return crypto.createHash('sha256').update(`${salt}:${pin}`).digest('hex');
}

function signSessionToken(payload: { userId: string; role: UserRole; outletId: string }): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({
      ...payload,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24,
    }),
  ).toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${signature}`;
}

function verifySessionToken(
  token: string,
): { userId: string; role: UserRole; outletId: string } | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${header}.${body}`)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      userId: string;
      role: UserRole;
      outletId: string;
      exp: number;
    };
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return { userId: parsed.userId, role: parsed.role, outletId: parsed.outletId };
  } catch {
    return null;
  }
}

// --- In-Memory Cloud Database Store (PostgreSQL Simulation) ---
interface ServerUserRecord extends UserAccount {
  pin_scrypt: string;
}

let serverSeq = 100;
const nextSeq = () => {
  serverSeq += 1;
  return serverSeq;
};

const nowIso = () => new Date().toISOString();
const hoursAgoIso = (hours: number) => new Date(Date.now() - hours * 3600 * 1000).toISOString();
const daysAgoDate = (days: number) =>
  new Date(Date.now() - days * 86400 * 1000).toISOString().slice(0, 10);
const daysAheadDate = (days: number) =>
  new Date(Date.now() + days * 86400 * 1000).toISOString().slice(0, 10);

const outlet: Outlet = {
  id: OUTLET_ID,
  tenant_id: TENANT_ID,
  name: 'Toko Berkah Sembako — Outlet Utama',
  address: 'Jl. Raya Pasar Minggu No. 42, Jakarta Selatan',
  phone: '0812-8890-4412',
  allow_negative_stock: true,
  created_at: hoursAgoIso(720),
};

const makeUser = (
  id: string,
  name: string,
  username: string,
  role: UserRole,
  pin: string,
): ServerUserRecord => {
  const offlineSalt = crypto.randomBytes(8).toString('hex');
  return {
    id,
    tenant_id: TENANT_ID,
    outlet_id: role === 'OWNER' ? null : OUTLET_ID,
    name,
    username,
    role,
    is_active: true,
    pin_scrypt: hashPinScrypt(pin),
    offline_pin_salt: offlineSalt,
    offline_pin_digest: createOfflinePinDigest(pin, offlineSalt),
    updated_at: hoursAgoIso(240),
  };
};

// Default prototype supervisor PIN is "1234" (hashed via scrypt; editable in Pengaturan & RBAC)
const users: ServerUserRecord[] = [
  makeUser('33333333-3333-4333-8333-333333333301', 'Hendra Wijaya', 'owner', 'OWNER', '1234'),
  makeUser('33333333-3333-4333-8333-333333333302', 'Siti Rahma', 'admin', 'ADMIN', '1234'),
  makeUser('33333333-3333-4333-8333-333333333303', 'Budi Santoso', 'kasir1', 'CASHIER', '0000'),
];

const categories: Category[] = [
  { id: 'cat-1', tenant_id: TENANT_ID, name: 'Beras & Pokok', updated_at: hoursAgoIso(200) },
  { id: 'cat-2', tenant_id: TENANT_ID, name: 'Minyak & Bumbu', updated_at: hoursAgoIso(200) },
  { id: 'cat-3', tenant_id: TENANT_ID, name: 'Minuman', updated_at: hoursAgoIso(200) },
  { id: 'cat-4', tenant_id: TENANT_ID, name: 'Mi & Snack', updated_at: hoursAgoIso(200) },
  { id: 'cat-5', tenant_id: TENANT_ID, name: 'Kebutuhan Rumah', updated_at: hoursAgoIso(200) },
];

const products: Product[] = [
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
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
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
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
    deleted_at: null,
  },
  {
    id: 'prod-telur-ayam',
    tenant_id: TENANT_ID,
    category_id: 'cat-1',
    sku: 'TLR-003',
    name: 'Telur Ayam Negeri Segar',
    base_unit: 'kg',
    cost_price: 25500,
    min_stock: 10,
    is_active: true,
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(24),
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
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
    deleted_at: null,
  },
  {
    id: 'prod-kecap-bango',
    tenant_id: TENANT_ID,
    category_id: 'cat-2',
    sku: 'KCP-005',
    name: 'Kecap Manis Bango 520ml',
    base_unit: 'pcs',
    cost_price: 21000,
    min_stock: 8,
    is_active: true,
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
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
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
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
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
    deleted_at: null,
  },
  {
    id: 'prod-kapal-api',
    tenant_id: TENANT_ID,
    category_id: 'cat-3',
    sku: 'KOP-008',
    name: 'Kopi Kapal Api Special Mix',
    base_unit: 'pcs',
    cost_price: 1350,
    min_stock: 30,
    is_active: true,
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
    deleted_at: null,
  },
  {
    id: 'prod-teh-pucuk',
    tenant_id: TENANT_ID,
    category_id: 'cat-3',
    sku: 'MNM-009',
    name: 'Teh Pucuk Harum 350ml',
    base_unit: 'pcs',
    cost_price: 3100,
    min_stock: 24,
    is_active: true,
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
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
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
    deleted_at: null,
  },
  {
    id: 'prod-gas-3kg',
    tenant_id: TENANT_ID,
    category_id: 'cat-5',
    sku: 'GAS-011',
    name: 'Isi Ulang Gas LPG 3 Kg',
    base_unit: 'tabung',
    cost_price: 18500,
    min_stock: 5,
    is_active: true,
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(12),
    deleted_at: null,
  },
  {
    id: 'prod-sunlight-650',
    tenant_id: TENANT_ID,
    category_id: 'cat-5',
    sku: 'SNL-012',
    name: 'Sunlight Jeruk Nipis 650ml',
    base_unit: 'pcs',
    cost_price: 13800,
    min_stock: 8,
    is_active: true,
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
    deleted_at: null,
  },
];

const productUnits: ProductUnit[] = [
  {
    id: 'u-beras-kg',
    product_id: 'prod-beras-pandan',
    unit_name: 'Kg (Eceran)',
    conversion_factor: 1,
    sell_price: 15500,
    barcode: '899100100101',
    is_default: true,
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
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
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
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
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
    deleted_at: null,
  },
  {
    id: 'u-telur-kg',
    product_id: 'prod-telur-ayam',
    unit_name: 'Kg',
    conversion_factor: 1,
    sell_price: 29000,
    barcode: '899100100301',
    is_default: true,
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(24),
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
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
    deleted_at: null,
  },
  {
    id: 'u-minyak-dus',
    product_id: 'prod-minyak-bimoli',
    unit_name: 'Dus (6 Pouch)',
    conversion_factor: 6,
    sell_price: 219000,
    barcode: '899269640106',
    is_default: false,
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
    deleted_at: null,
  },
  {
    id: 'u-kecap-pcs',
    product_id: 'prod-kecap-bango',
    unit_name: 'Pouch',
    conversion_factor: 1,
    sell_price: 24500,
    barcode: '899999900501',
    is_default: true,
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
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
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
    deleted_at: null,
  },
  {
    id: 'u-indomie-dus',
    product_id: 'prod-indomie-goreng',
    unit_name: 'Dus (40 Pcs)',
    conversion_factor: 40,
    sell_price: 124000,
    barcode: '089686010940',
    is_default: false,
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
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
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
    deleted_at: null,
  },
  {
    id: 'u-aqua-dus',
    product_id: 'prod-aqua-600',
    unit_name: 'Dus (24 Botol)',
    conversion_factor: 24,
    sell_price: 68000,
    barcode: '888600810124',
    is_default: false,
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
    deleted_at: null,
  },
  {
    id: 'u-kopi-pcs',
    product_id: 'prod-kapal-api',
    unit_name: 'Sachet',
    conversion_factor: 1,
    sell_price: 2000,
    barcode: '899100210101',
    is_default: true,
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
    deleted_at: null,
  },
  {
    id: 'u-kopi-renteng',
    product_id: 'prod-kapal-api',
    unit_name: 'Renteng (10 Sachet)',
    conversion_factor: 10,
    sell_price: 16500,
    barcode: '899100210110',
    is_default: false,
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
    deleted_at: null,
  },
  {
    id: 'u-teh-pcs',
    product_id: 'prod-teh-pucuk',
    unit_name: 'Botol',
    conversion_factor: 1,
    sell_price: 4000,
    barcode: '899600130101',
    is_default: true,
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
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
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
    deleted_at: null,
  },
  {
    id: 'u-gas-tabung',
    product_id: 'prod-gas-3kg',
    unit_name: 'Tabung',
    conversion_factor: 1,
    sell_price: 22000,
    barcode: '899100900301',
    is_default: true,
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(12),
    deleted_at: null,
  },
  {
    id: 'u-sunlight-pcs',
    product_id: 'prod-sunlight-650',
    unit_name: 'Pouch 650ml',
    conversion_factor: 1,
    sell_price: 16500,
    barcode: '899999960101',
    is_default: true,
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(48),
    deleted_at: null,
  },
];

const initialStockQty: Record<string, number> = {
  'prod-beras-pandan': 82.5,
  'prod-gula-gulaku': 34,
  'prod-telur-ayam': 18.5,
  'prod-minyak-bimoli': 28,
  'prod-kecap-bango': 16,
  'prod-indomie-goreng': 145,
  'prod-aqua-600': 72,
  'prod-kapal-api': 95,
  'prod-teh-pucuk': 44,
  'prod-rinso-770': 5, // sengaja di bawah min_stock (6) untuk demo warning
  'prod-gas-3kg': 14,
  'prod-sunlight-650': 20,
};

const stockBalances: StockBalance[] = products.map((p) => ({
  outlet_id: OUTLET_ID,
  product_id: p.id,
  qty_on_hand: initialStockQty[p.id] ?? 0,
  server_seq: nextSeq(),
  updated_at: hoursAgoIso(12),
}));

const stockMovements: StockMovement[] = products.map((p, idx) => ({
  id: `sm-init-${idx + 1}`,
  tenant_id: TENANT_ID,
  outlet_id: OUTLET_ID,
  product_id: p.id,
  device_id: 'server-seed',
  user_id: users[0].id,
  movement_type: 'INITIAL',
  qty_delta: initialStockQty[p.id] ?? 0,
  balance_before: 0,
  balance_after: initialStockQty[p.id] ?? 0,
  unit_cost: p.cost_price,
  reference_type: 'INITIAL',
  reference_id: OUTLET_ID,
  notes: 'Stok awal pembukaan outlet',
  idempotency_key: `idem-init-${idx + 1}`,
  device_created_at: hoursAgoIso(72),
  server_received_at: hoursAgoIso(72),
}));

const customers: Customer[] = [
  {
    id: 'cust-warung-bu-ani',
    tenant_id: TENANT_ID,
    name: 'Warung Makan Bu Ani',
    phone: '0813-4421-9012',
    address: 'Gg. Mawar No. 14',
    credit_limit: 500000,
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(36),
    deleted_at: null,
  },
  {
    id: 'cust-pak-rt',
    tenant_id: TENANT_ID,
    name: 'Pak Slamet (RT 04)',
    phone: '0856-7712-3301',
    address: 'Jl. Melati Blok C2',
    credit_limit: 300000,
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(36),
    deleted_at: null,
  },
  {
    id: 'cust-bu-dewi',
    tenant_id: TENANT_ID,
    name: 'Ibu Dewi Katering',
    phone: '0812-9004-1188',
    address: 'Komplek Griya Asri No. 9',
    credit_limit: 1000000,
    server_seq: nextSeq(),
    updated_at: hoursAgoIso(36),
    deleted_at: null,
  },
];

const cashierShifts: CashierShift[] = [
  {
    id: 'shift-seed-1',
    outlet_id: OUTLET_ID,
    user_id: users[2].id,
    user_name: users[2].name,
    device_id: 'device-demo-web',
    opening_cash: 300000,
    closing_cash_expected: null,
    closing_cash_actual: null,
    status: 'OPEN',
    opened_at: hoursAgoIso(3),
    closed_at: null,
    idempotency_key: 'idem-shift-seed-1',
  },
];

const sales: Sale[] = [
  {
    id: 'sale-seed-1',
    tenant_id: TENANT_ID,
    outlet_id: OUTLET_ID,
    shift_id: 'shift-seed-1',
    cashier_id: users[2].id,
    cashier_name: users[2].name,
    customer_id: 'cust-warung-bu-ani',
    customer_name: 'Warung Makan Bu Ani',
    device_id: 'device-demo-web',
    receipt_number: 'INV-D01-261202-0001',
    subtotal: 294000,
    discount_total: 0,
    grand_total: 294000,
    status: 'COMPLETED',
    void_reason: null,
    void_authorized_by: null,
    idempotency_key: 'idem-sale-seed-1',
    device_created_at: hoursAgoIso(2),
    server_received_at: hoursAgoIso(2),
    items: [
      {
        id: 'si-seed-1',
        sale_id: 'sale-seed-1',
        product_id: 'prod-beras-pandan',
        product_unit_id: 'u-beras-5kg',
        product_name_snapshot: 'Beras Pandan Wangi Premium',
        unit_name_snapshot: 'Karung 5 Kg',
        conversion_factor: 5,
        qty: 1,
        unit_price: 75000,
        unit_cost: 66000,
        discount_amount: 0,
        line_total: 75000,
      },
      {
        id: 'si-seed-2',
        sale_id: 'sale-seed-1',
        product_id: 'prod-minyak-bimoli',
        product_unit_id: 'u-minyak-dus',
        product_name_snapshot: 'Minyak Goreng Bimoli 2L',
        unit_name_snapshot: 'Dus (6 Pouch)',
        conversion_factor: 6,
        qty: 1,
        unit_price: 219000,
        unit_cost: 201000,
        discount_amount: 0,
        line_total: 219000,
      },
    ],
    payments: [
      {
        id: 'pay-seed-1',
        sale_id: 'sale-seed-1',
        method: 'CASH',
        amount: 144000,
        cash_received: 150000,
        change_amount: 6000,
        reference_note: 'Bayar sebagian tunai',
      },
      {
        id: 'pay-seed-2',
        sale_id: 'sale-seed-1',
        method: 'RECEIVABLE',
        amount: 150000,
        cash_received: null,
        change_amount: null,
        reference_note: 'Kasbon tempo 7 hari',
      },
    ],
  },
  {
    id: 'sale-seed-2',
    tenant_id: TENANT_ID,
    outlet_id: OUTLET_ID,
    shift_id: 'shift-seed-1',
    cashier_id: users[2].id,
    cashier_name: users[2].name,
    customer_id: null,
    customer_name: null,
    device_id: 'device-demo-web',
    receipt_number: 'INV-D01-261202-0002',
    subtotal: 63500,
    discount_total: 0,
    grand_total: 63500,
    status: 'COMPLETED',
    void_reason: null,
    void_authorized_by: null,
    idempotency_key: 'idem-sale-seed-2',
    device_created_at: hoursAgoIso(1),
    server_received_at: hoursAgoIso(1),
    items: [
      {
        id: 'si-seed-3',
        sale_id: 'sale-seed-2',
        product_id: 'prod-indomie-goreng',
        product_unit_id: 'u-indomie-pcs',
        product_name_snapshot: 'Indomie Mi Goreng Spesial',
        unit_name_snapshot: 'Bungkus',
        conversion_factor: 1,
        qty: 5,
        unit_price: 3500,
        unit_cost: 2750,
        discount_amount: 0,
        line_total: 17500,
      },
      {
        id: 'si-seed-4',
        sale_id: 'sale-seed-2',
        product_id: 'prod-gas-3kg',
        product_unit_id: 'u-gas-tabung',
        product_name_snapshot: 'Isi Ulang Gas LPG 3 Kg',
        unit_name_snapshot: 'Tabung',
        conversion_factor: 1,
        qty: 1,
        unit_price: 22000,
        unit_cost: 18500,
        discount_amount: 0,
        line_total: 22000,
      },
      {
        id: 'si-seed-5',
        sale_id: 'sale-seed-2',
        product_id: 'prod-teh-pucuk',
        product_unit_id: 'u-teh-pcs',
        product_name_snapshot: 'Teh Pucuk Harum 350ml',
        unit_name_snapshot: 'Botol',
        conversion_factor: 1,
        qty: 6,
        unit_price: 4000,
        unit_cost: 3100,
        discount_amount: 0,
        line_total: 24000,
      },
    ],
    payments: [
      {
        id: 'pay-seed-3',
        sale_id: 'sale-seed-2',
        method: 'QRIS_STATIC',
        amount: 63500,
        cash_received: null,
        change_amount: null,
        reference_note: 'QRIS Toko Berkah',
      },
    ],
  },
];

const receivables: Receivable[] = [
  {
    id: 'rec-seed-1',
    tenant_id: TENANT_ID,
    outlet_id: OUTLET_ID,
    customer_id: 'cust-warung-bu-ani',
    sale_id: 'sale-seed-1',
    receipt_number: 'INV-D01-261202-0001',
    principal_amount: 150000,
    paid_amount: 0,
    status: 'UNPAID',
    due_date: daysAheadDate(7),
    server_seq: nextSeq(),
    created_at: hoursAgoIso(2),
  },
  {
    id: 'rec-seed-2',
    tenant_id: TENANT_ID,
    outlet_id: OUTLET_ID,
    customer_id: 'cust-pak-rt',
    sale_id: 'sale-hist-0',
    receipt_number: 'INV-D01-261125-0018',
    principal_amount: 120000,
    paid_amount: 70000,
    status: 'PARTIAL',
    due_date: daysAgoDate(1), // jatuh tempo lewat 1 hari untuk demo overdue alert
    server_seq: nextSeq(),
    created_at: hoursAgoIso(168),
  },
];

const receivablePayments: ReceivablePayment[] = [
  {
    id: 'rp-seed-1',
    receivable_id: 'rec-seed-2',
    received_by: users[2].id,
    amount: 70000,
    method: 'CASH',
    notes: 'Cicilan pertama Pak Slamet',
    idempotency_key: 'idem-rp-seed-1',
    device_created_at: hoursAgoIso(48),
    server_received_at: hoursAgoIso(48),
  },
];

const expenses: Expense[] = [
  {
    id: 'exp-seed-1',
    outlet_id: OUTLET_ID,
    shift_id: 'shift-seed-1',
    user_id: users[2].id,
    user_name: users[2].name,
    category_name: 'Kantong Plastik & Kemasan',
    amount: 25000,
    notes: 'Beli kresek HD ukuran sedang 2 pack',
    from_cash_drawer: true,
    idempotency_key: 'idem-exp-seed-1',
    device_created_at: hoursAgoIso(2),
    server_received_at: hoursAgoIso(2),
  },
];

const conflicts: SyncConflictLog[] = [];
const auditLogs: AuditLog[] = [];
const processedIdempotencyKeys = new Map<string, SyncPushResultItem>();

function sanitizeUser(u: ServerUserRecord): UserAccount {
  return {
    id: u.id,
    tenant_id: u.tenant_id,
    outlet_id: u.outlet_id,
    name: u.name,
    username: u.username,
    role: u.role,
    is_active: u.is_active,
    offline_pin_salt: u.offline_pin_salt,
    offline_pin_digest: u.offline_pin_digest,
    updated_at: u.updated_at,
  };
}

function upsertBalance(productId: string, delta: number): { before: number; after: number } {
  let bal = stockBalances.find((b) => b.outlet_id === OUTLET_ID && b.product_id === productId);
  if (!bal) {
    bal = {
      outlet_id: OUTLET_ID,
      product_id: productId,
      qty_on_hand: 0,
      server_seq: nextSeq(),
      updated_at: nowIso(),
    };
    stockBalances.push(bal);
  }
  const before = Number(bal.qty_on_hand);
  const after = Math.round((before + delta) * 1000) / 1000;
  bal.qty_on_hand = after;
  bal.server_seq = nextSeq();
  bal.updated_at = nowIso();
  return { before, after };
}

function processPushItem(item: SyncPushItem, deviceId: string): SyncPushResultItem {
  if (!item.queue_id || !item.idempotency_key || !item.entity_type || !item.payload) {
    return {
      queue_id: item.queue_id || 'unknown',
      status: 'REJECTED_PERMANENT',
      warnings: [],
      error_code: 'INVALID_SCHEMA',
      message: 'Missing required push fields',
    };
  }

  const prev = processedIdempotencyKeys.get(item.idempotency_key);
  if (prev) {
    return {
      queue_id: item.queue_id,
      status: 'DUPLICATE_IGNORED',
      warnings: prev.warnings,
    };
  }

  const receivedAt = nowIso();
  const warnings: SyncPushResultItem['warnings'] = [];

  if (item.entity_type === 'SALE') {
    const sale = item.payload as Sale;
    if (!sale.id || !Array.isArray(sale.items) || sale.items.length === 0) {
      return {
        queue_id: item.queue_id,
        status: 'REJECTED_PERMANENT',
        warnings: [],
        error_code: 'INVALID_SALE',
        message: 'Sale must contain items',
      };
    }

    const computedSub = sale.items.reduce((acc, it) => acc + Number(it.line_total || 0), 0);
    if (Math.abs(computedSub - Number(sale.discount_total || 0) - Number(sale.grand_total)) > 1) {
      return {
        queue_id: item.queue_id,
        status: 'REJECTED_PERMANENT',
        warnings: [],
        error_code: 'TOTAL_MISMATCH',
        message: 'grand_total mismatch',
      };
    }

    const existingSale = sales.find((s) => s.id === sale.id);
    if (!existingSale) {
      sales.unshift({
        ...sale,
        server_received_at: receivedAt,
      });
    }

    for (const line of sale.items) {
      const baseQtyDelta = -(Number(line.qty) * Number(line.conversion_factor));
      const { before, after } = upsertBalance(line.product_id, baseQtyDelta);

      stockMovements.unshift({
        id: crypto.randomUUID(),
        tenant_id: TENANT_ID,
        outlet_id: OUTLET_ID,
        product_id: line.product_id,
        device_id: deviceId,
        user_id: sale.cashier_id,
        movement_type: 'SALE_OUT',
        qty_delta: baseQtyDelta,
        balance_before: before,
        balance_after: after,
        unit_cost: line.unit_cost,
        reference_type: 'SALE',
        reference_id: sale.id,
        notes: `Penjualan ${sale.receipt_number}`,
        idempotency_key: `${item.idempotency_key}-${line.id}`,
        device_created_at: sale.device_created_at,
        server_received_at: receivedAt,
      });

      if (after < 0) {
        const prod = products.find((p) => p.id === line.product_id);
        warnings.push({
          conflict_type: 'NEGATIVE_STOCK',
          product_id: line.product_id,
          product_name: prod?.name ?? line.product_name_snapshot,
          resulting_balance: after,
        });
        conflicts.unshift({
          id: crypto.randomUUID(),
          outlet_id: OUTLET_ID,
          device_id: deviceId,
          entity_type: 'SALE',
          entity_id: sale.id,
          conflict_type: 'NEGATIVE_STOCK',
          details: {
            receipt_number: sale.receipt_number,
            product_id: line.product_id,
            product_name: prod?.name ?? line.product_name_snapshot,
            resulting_balance: after,
          },
          resolved_at: null,
          resolved_by: null,
          created_at: receivedAt,
        });
      }
    }

    // Check receivable payment component
    const receivablePayment = sale.payments.find((p) => p.method === 'RECEIVABLE');
    if (receivablePayment && sale.customer_id && receivablePayment.amount > 0) {
      const existingRec = receivables.find((r) => r.sale_id === sale.id);
      if (!existingRec) {
        receivables.unshift({
          id: crypto.randomUUID(),
          tenant_id: TENANT_ID,
          outlet_id: OUTLET_ID,
          customer_id: sale.customer_id,
          sale_id: sale.id,
          receipt_number: sale.receipt_number,
          principal_amount: receivablePayment.amount,
          paid_amount: 0,
          status: 'UNPAID',
          due_date: daysAheadDate(7),
          server_seq: nextSeq(),
          created_at: sale.device_created_at,
        });
      }
    }
  } else if (item.entity_type === 'VOID_SALE') {
    const payload = item.payload as {
      sale_id: string;
      void_reason: string;
      void_authorized_by: string;
      user_id: string;
      user_name: string;
      device_created_at: string;
    };
    const target = sales.find((s) => s.id === payload.sale_id);
    if (!target) {
      return {
        queue_id: item.queue_id,
        status: 'REJECTED_PERMANENT',
        warnings: [],
        error_code: 'SALE_NOT_FOUND',
        message: 'Transaksi tidak ditemukan di server',
      };
    }
    if (target.status !== 'VOIDED') {
      target.status = 'VOIDED';
      target.void_reason = payload.void_reason;
      target.void_authorized_by = payload.void_authorized_by;

      for (const line of target.items) {
        const baseQtyRestore = Number(line.qty) * Number(line.conversion_factor);
        const { before, after } = upsertBalance(line.product_id, baseQtyRestore);
        stockMovements.unshift({
          id: crypto.randomUUID(),
          tenant_id: TENANT_ID,
          outlet_id: OUTLET_ID,
          product_id: line.product_id,
          device_id: deviceId,
          user_id: payload.user_id,
          movement_type: 'VOID_IN',
          qty_delta: baseQtyRestore,
          balance_before: before,
          balance_after: after,
          unit_cost: line.unit_cost,
          reference_type: 'VOID',
          reference_id: target.id,
          notes: `Void ${target.receipt_number}: ${payload.void_reason}`,
          idempotency_key: `${item.idempotency_key}-${line.id}`,
          device_created_at: payload.device_created_at,
          server_received_at: receivedAt,
        });
      }

      const rec = receivables.find((r) => r.sale_id === target.id);
      if (rec) {
        rec.status = 'VOIDED';
        rec.server_seq = nextSeq();
      }

      auditLogs.unshift({
        id: crypto.randomUUID(),
        outlet_id: OUTLET_ID,
        user_id: payload.void_authorized_by,
        user_name: payload.user_name,
        action: 'VOID_SALE',
        target_id: target.id,
        metadata: { receipt_number: target.receipt_number, reason: payload.void_reason },
        device_created_at: payload.device_created_at,
      });
    }
  } else if (item.entity_type === 'STOCK_MOVEMENT') {
    const mv = item.payload as StockMovement;
    const { before, after } = upsertBalance(mv.product_id, Number(mv.qty_delta));
    if (!stockMovements.find((m) => m.id === mv.id)) {
      stockMovements.unshift({
        ...mv,
        balance_before: before,
        balance_after: after,
        server_received_at: receivedAt,
      });
    }

    // Update Moving Average Cost (MAC) on PURCHASE_IN
    if (mv.movement_type === 'PURCHASE_IN' && mv.unit_cost !== null && mv.qty_delta > 0) {
      const prod = products.find((p) => p.id === mv.product_id);
      if (prod) {
        const prevQty = Math.max(0, before);
        const totalValue = prevQty * prod.cost_price + mv.qty_delta * mv.unit_cost;
        const newQty = prevQty + mv.qty_delta;
        prod.cost_price = newQty > 0 ? Math.round(totalValue / newQty) : mv.unit_cost;
        prod.server_seq = nextSeq();
        prod.updated_at = receivedAt;
      }
    }
  } else if (item.entity_type === 'EXPENSE') {
    const exp = item.payload as Expense;
    if (!expenses.find((e) => e.id === exp.id)) {
      expenses.unshift({ ...exp, server_received_at: receivedAt });
    }
  } else if (item.entity_type === 'RECEIVABLE_PAYMENT') {
    const rp = item.payload as ReceivablePayment;
    const rec = receivables.find((r) => r.id === rp.receivable_id);
    if (!rec) {
      return {
        queue_id: item.queue_id,
        status: 'REJECTED_PERMANENT',
        warnings: [],
        error_code: 'RECEIVABLE_NOT_FOUND',
        message: 'Piutang tidak ditemukan',
      };
    }
    if (!receivablePayments.find((x) => x.id === rp.id)) {
      receivablePayments.unshift({ ...rp, server_received_at: receivedAt });
      rec.paid_amount = Math.min(rec.principal_amount, rec.paid_amount + Number(rp.amount));
      rec.status = rec.paid_amount >= rec.principal_amount ? 'PAID' : 'PARTIAL';
      rec.server_seq = nextSeq();
    }
  } else if (item.entity_type === 'SHIFT') {
    const shift = item.payload as CashierShift;
    const idx = cashierShifts.findIndex((s) => s.id === shift.id);
    if (idx >= 0) {
      cashierShifts[idx] = shift;
    } else {
      cashierShifts.unshift(shift);
    }
  } else if (item.entity_type === 'PRODUCT') {
    const payload = item.payload as { product: Product; units: ProductUnit[] };
    const pIdx = products.findIndex((p) => p.id === payload.product.id);
    const updatedProduct: Product = {
      ...payload.product,
      server_seq: nextSeq(),
      updated_at: receivedAt,
    };
    if (pIdx >= 0) {
      products[pIdx] = updatedProduct;
    } else {
      products.unshift(updatedProduct);
      upsertBalance(updatedProduct.id, 0);
    }
    for (const u of payload.units) {
      const uIdx = productUnits.findIndex((x) => x.id === u.id);
      const updatedUnit: ProductUnit = { ...u, server_seq: nextSeq(), updated_at: receivedAt };
      if (uIdx >= 0) {
        productUnits[uIdx] = updatedUnit;
      } else {
        productUnits.push(updatedUnit);
      }
    }
  } else if (item.entity_type === 'CUSTOMER') {
    const cust = item.payload as Customer;
    const idx = customers.findIndex((c) => c.id === cust.id);
    const updatedCust: Customer = { ...cust, server_seq: nextSeq(), updated_at: receivedAt };
    if (idx >= 0) {
      customers[idx] = updatedCust;
    } else {
      customers.unshift(updatedCust);
    }
  }

  const result: SyncPushResultItem = {
    queue_id: item.queue_id,
    status: warnings.length > 0 ? 'SYNCED_WITH_CONFLICT' : 'SYNCED',
    warnings,
  };
  processedIdempotencyKeys.set(item.idempotency_key, result);
  return result;
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  const token = authHeader.slice(7);
  const decoded = verifySessionToken(token);
  if (!decoded) {
    res.status(401).json({ error: 'Invalid or expired session token' });
    return;
  }
  (req as Request & { authUser?: { userId: string; role: UserRole; outletId: string } }).authUser =
    decoded;
  next();
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/v1/health', (_req: Request, res: Response) => {
    res.json({ ok: true, server_time: nowIso(), server_seq: serverSeq });
  });

  // Primary Login endpoint verifying username + scrypt PIN/password hash
  app.post('/api/v1/auth/login', (req: Request, res: Response) => {
    const { username, pin } = req.body as { username?: string; pin?: string };
    if (typeof username !== 'string' || typeof pin !== 'string') {
      res.status(400).json({ error: 'Username dan PIN wajib diisi' });
      return;
    }
    const cleanUsername = username.trim().toLowerCase();
    if (!cleanUsername || pin.length < 4 || pin.length > 16) {
      res.status(400).json({ error: 'Format username atau PIN tidak valid' });
      return;
    }
    const found = users.find(
      (u) => u.is_active && u.username.toLowerCase() === cleanUsername,
    );
    if (!found || !verifyPinScrypt(pin, found.pin_scrypt)) {
      res.status(401).json({ error: 'Username atau PIN salah' });
      return;
    }
    const token = signSessionToken({ userId: found.id, role: found.role, outletId: OUTLET_ID });
    res.json({ access_token: token, user: sanitizeUser(found) });
  });

  // Owner-authorized RBAC role simulation switch endpoint
  app.post('/api/v1/auth/session', requireAuth, (req: Request, res: Response) => {
    const authUser = (
      req as Request & { authUser?: { userId: string; role: UserRole; outletId: string } }
    ).authUser;
    if (!authUser || authUser.role !== 'OWNER') {
      res.status(403).json({
        error: 'Hanya Pemilik (Owner) terautentikasi yang dapat berpindah peran langsung tanpa PIN.',
      });
      return;
    }
    const { user_id } = req.body as { user_id?: string };
    const found = users.find((u) => u.id === user_id && u.is_active);
    if (!found) {
      res.status(404).json({ error: 'User tidak ditemukan' });
      return;
    }
    const token = signSessionToken({ userId: found.id, role: found.role, outletId: OUTLET_ID });
    res.json({ access_token: token, user: sanitizeUser(found) });
  });

  // Server-side PIN verification for Void, Manual Discount Override, etc.
  app.post('/api/v1/auth/pin-verify', (req: Request, res: Response) => {
    const { pin, min_role } = req.body as { pin?: string; min_role?: UserRole };
    if (typeof pin !== 'string' || pin.length < 4 || pin.length > 8) {
      res.status(400).json({ valid: false, error: 'Format PIN tidak valid' });
      return;
    }
    const eligibleRoles: UserRole[] =
      min_role === 'OWNER' ? ['OWNER'] : ['OWNER', 'ADMIN'];

    const matched = users.find(
      (u) => u.is_active && eligibleRoles.includes(u.role) && verifyPinScrypt(pin, u.pin_scrypt),
    );
    if (!matched) {
      res.status(403).json({ valid: false, error: 'PIN supervisor salah atau tidak berwenang' });
      return;
    }
    res.json({ valid: true, authorized_by: sanitizeUser(matched) });
  });

  // Owner-only staff PIN update
  app.post('/api/v1/auth/update-pin', requireAuth, (req: Request, res: Response) => {
    const authUser = (
      req as Request & { authUser?: { userId: string; role: UserRole; outletId: string } }
    ).authUser;
    if (!authUser || authUser.role !== 'OWNER') {
      res.status(403).json({ error: 'Hanya Pemilik (Owner) yang dapat mengubah PIN staf' });
      return;
    }
    const { target_user_id, new_pin } = req.body as { target_user_id?: string; new_pin?: string };
    if (typeof new_pin !== 'string' || !/^\d{4,6}$/.test(new_pin)) {
      res.status(400).json({ error: 'PIN harus 4–6 digit angka' });
      return;
    }
    const target = users.find((u) => u.id === target_user_id);
    if (!target) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan' });
      return;
    }
    const salt = crypto.randomBytes(8).toString('hex');
    target.pin_scrypt = hashPinScrypt(new_pin);
    target.offline_pin_salt = salt;
    target.offline_pin_digest = createOfflinePinDigest(new_pin, salt);
    target.updated_at = nowIso();
    res.json({ ok: true, user: sanitizeUser(target) });
  });

  // Bootstrap initial offline working dataset
  app.get('/api/v1/sync/bootstrap', (_req: Request, res: Response) => {
    const payload: BootstrapResponse = {
      outlet,
      users: users.map(sanitizeUser),
      categories,
      products,
      product_units: productUnits,
      stock_balances: stockBalances,
      stock_movements: stockMovements,
      customers,
      sales,
      receivables,
      receivable_payments: receivablePayments,
      expenses,
      cashier_shifts: cashierShifts,
      conflicts,
      audit_logs: auditLogs,
      pull_cursor: serverSeq,
    };
    res.json(payload);
  });

  // Batch Push Sync Endpoint (idempotent per item)
  app.post('/api/v1/sync/push', requireAuth, (req: Request, res: Response) => {
    const { device_id, items } = req.body as {
      device_id?: string;
      outlet_id?: string;
      items?: SyncPushItem[];
    };
    if (!device_id || !Array.isArray(items) || items.length > 50) {
      res.status(400).json({ error: 'Payload push tidak valid atau melebihi batas 50 item/batch' });
      return;
    }

    const results = items.map((item) => processPushItem(item, device_id));
    res.json({
      server_received_at: nowIso(),
      results,
    });
  });

  // Monotonic Cursor Delta Pull Endpoint
  app.get('/api/v1/sync/pull', requireAuth, (req: Request, res: Response) => {
    const cursor = Number(req.query.cursor ?? 0);
    const safeCursor = Number.isFinite(cursor) ? cursor : 0;

    const changedProducts = products.filter((p) => p.server_seq > safeCursor);
    const changedUnits = productUnits.filter((u) => u.server_seq > safeCursor);
    const changedCustomers = customers.filter((c) => c.server_seq > safeCursor);
    const changedBalances = stockBalances.filter((b) => b.server_seq > safeCursor);
    const changedReceivables = receivables.filter((r) => r.server_seq > safeCursor);

    res.json({
      next_cursor: serverSeq,
      has_more: false,
      changes: {
        products: changedProducts,
        product_units: changedUnits,
        customers: changedCustomers,
        stock_balances: changedBalances,
        receivables: changedReceivables,
        conflicts,
      },
      conflicts_unresolved_count: conflicts.filter((c) => !c.resolved_at).length,
    });
  });

  // Cloud state inspection endpoint (to compare Local IndexedDB vs Cloud Server in Sync Engine view)
  app.get('/api/v1/cloud/snapshot', (_req: Request, res: Response) => {
    const activeSales = sales.filter((s) => s.status === 'COMPLETED');
    const grossSales = activeSales.reduce((acc, s) => acc + s.grand_total, 0);
    const totalExpenses = expenses.reduce((acc, e) => acc + e.amount, 0);
    const openReceivables = receivables
      .filter((r) => r.status === 'UNPAID' || r.status === 'PARTIAL')
      .reduce((acc, r) => acc + (r.principal_amount - r.paid_amount), 0);

    res.json({
      server_seq: serverSeq,
      sales_count: sales.length,
      completed_sales_count: activeSales.length,
      gross_sales: grossSales,
      total_expenses: totalExpenses,
      open_receivables: openReceivables,
      stock_movements_count: stockMovements.length,
      unresolved_conflicts_count: conflicts.filter((c) => !c.resolved_at).length,
      conflicts,
    });
  });

  app.post('/api/v1/cloud/resolve-conflict', requireAuth, (req: Request, res: Response) => {
    const authUser = (
      req as Request & { authUser?: { userId: string; role: UserRole; outletId: string } }
    ).authUser;
    if (!authUser || (authUser.role !== 'OWNER' && authUser.role !== 'ADMIN')) {
      res.status(403).json({ error: 'Hanya Pemilik atau Admin yang dapat menyelesaikan konflik' });
      return;
    }
    const { conflict_id } = req.body as { conflict_id?: string };
    const found = conflicts.find((c) => c.id === conflict_id);
    if (!found) {
      res.status(404).json({ error: 'Konflik tidak ditemukan' });
      return;
    }
    found.resolved_at = nowIso();
    found.resolved_by = authUser.userId;
    res.json({ ok: true, conflict: found });
  });

  // Vite dev middleware or static dist serving
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(3000, '0.0.0.0', () => {
    console.log('ADYAN POS server listening on http://0.0.0.0:3000');
  });
}

startServer().catch((err) => {
  console.error('Failed to start ADYAN POS server:', err);
  process.exit(1);
});
