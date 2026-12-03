import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Cloud,
  CloudOff,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  RefreshCw,
  Shield,
  ShoppingCart,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { ExpensesReportsView } from './components/ExpensesReportsView';
import { InventoryView } from './components/InventoryView';
import { LoginView } from './components/LoginView';
import { PinModal } from './components/PinModal';
import { PosView } from './components/PosView';
import { ReceiptModal } from './components/ReceiptModal';
import { ReceivablesView } from './components/ReceivablesView';
import { RoleDashboardView } from './components/RoleDashboardView';
import { ShiftModal } from './components/ShiftModal';
import { SyncEngineView } from './components/SyncEngineView';
import {
  clearAllLocalData,
  commitCustomerLocalAtomic,
  commitExpenseLocalAtomic,
  commitProductLocalAtomic,
  commitReceivablePaymentLocalAtomic,
  commitSaleLocalAtomic,
  commitShiftLocalAtomic,
  commitStockMovementLocalAtomic,
  isBootstrapped,
  readLocalSnapshot,
  requestPersistentStorage,
  voidSaleLocalAtomic,
  type LocalSnapshot,
} from './db/localDb';
import { bootstrapFromServer, runHybridSyncCycle } from './services/syncEngine';
import type {
  CashierShift,
  Customer,
  Expense,
  Product,
  ProductUnit,
  ReceivablePayment,
  Sale,
  StockMovement,
  UserAccount,
  UserRole,
} from './shared/types';
import { generateUuid } from './utils/format';

type NavTab =
  | 'DASHBOARD'
  | 'POS'
  | 'INVENTORY'
  | 'RECEIVABLES'
  | 'EXPENSES'
  | 'REPORTS'
  | 'SYNC'
  | 'SETTINGS';

interface PinPromptState {
  isOpen: boolean;
  title: string;
  description: string;
  minRole?: UserRole;
  onAuthorized: (authorizedBy: UserAccount) => void;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'DASHBOARD', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'POS', label: 'Kasir & Checkout', icon: ShoppingCart },
  { id: 'INVENTORY', label: 'Stok & Kulakan', icon: Package },
  { id: 'RECEIVABLES', label: 'Pelanggan & Kasbon', icon: Users },
  { id: 'EXPENSES', label: 'Pengeluaran Kas', icon: Wallet },
  { id: 'REPORTS', label: 'Laporan & Audit', icon: BarChart3 },
  { id: 'SYNC', label: 'Sinkronisasi Cloud', icon: RefreshCw },
  { id: 'SETTINGS', label: 'Peran & PIN Staf', icon: Shield },
];

const ALLOWED_TABS_BY_ROLE: Record<UserRole, NavTab[]> = {
  OWNER: ['DASHBOARD', 'REPORTS', 'INVENTORY', 'RECEIVABLES', 'EXPENSES', 'POS', 'SYNC', 'SETTINGS'],
  ADMIN: ['DASHBOARD', 'INVENTORY', 'RECEIVABLES', 'EXPENSES', 'POS'],
  CASHIER: ['POS', 'EXPENSES', 'REPORTS'],
};

function getDefaultTabForRole(role: UserRole): NavTab {
  return role === 'CASHIER' ? 'POS' : 'DASHBOARD';
}

function getNavLabelForRole(tab: NavTab, role: UserRole): string {
  if (tab === 'DASHBOARD') {
    return role === 'OWNER' ? 'Dashboard Pemilik' : 'Dashboard Admin';
  }
  if (tab === 'REPORTS' && role === 'CASHIER') {
    return 'Ringkasan Shift';
  }
  return NAV_ITEMS.find((item) => item.id === tab)?.label ?? 'ADYAN POS';
}

const ROLE_LABELS: Record<UserRole, string> = {
  OWNER: 'Pemilik',
  ADMIN: 'Admin Toko',
  CASHIER: 'Kasir',
};

const AdyanLogoMark: React.FC = () => (
  <svg
    viewBox="0 0 36 36"
    className="h-8 w-8 shrink-0"
    aria-hidden="true"
  >
    <rect width="36" height="36" rx="8" fill="#A51E25" />
    <path
      d="M18 7L8.5 28H13.6L15.4 23.6H20.6L22.4 28H27.5L18 7ZM16.8 19.6L18 16.4L19.2 19.6H16.8Z"
      fill="#FFFFFF"
    />
  </svg>
);

export default function App() {
  const [snapshot, setSnapshot] = useState<LocalSnapshot | null>(null);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  // Bearer token stored strictly in React memory — never in localStorage/sessionStorage
  const [token, setToken] = useState<string>('');
  const [activeTab, setActiveTab] = useState<NavTab>('POS');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [isInitializing, setIsInitializing] = useState(true);
  const [initError, setInitError] = useState<string | null>(null);

  const [browserOnline, setBrowserOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [isSimulatedOffline, setIsSimulatedOffline] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const [receiptSale, setReceiptSale] = useState<Sale | null>(null);
  const [showShiftModal, setShowShiftModal] = useState(false);
  const [pinPrompt, setPinPrompt] = useState<PinPromptState>({
    isOpen: false,
    title: '',
    description: '',
    onAuthorized: () => {},
  });

  const isEffectiveOnline = browserOnline && !isSimulatedOffline;
  const syncLockRef = useRef(false);

  const fetchSessionTokenAsOwner = useCallback(
    async (userId: string, ownerToken: string): Promise<string> => {
      if (!ownerToken) return '';
      try {
        const res = await fetch('/api/v1/auth/session', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ownerToken}`,
          },
          body: JSON.stringify({ user_id: userId }),
        });
        if (!res.ok) return '';
        const data = (await res.json()) as { access_token?: string };
        return data.access_token ?? '';
      } catch {
        return '';
      }
    },
    [],
  );

  const refreshLocal = useCallback(async () => {
    const snap = await readLocalSnapshot();
    setSnapshot(snap);
    setCurrentUser((prev) => {
      if (!prev) return null;
      return snap.users.find((u) => u.id === prev.id) ?? null;
    });
    return snap;
  }, []);

  const initApp = useCallback(async () => {
    setIsInitializing(true);
    setInitError(null);
    try {
      await requestPersistentStorage();
      const ready = await isBootstrapped();
      if (!ready) {
        await bootstrapFromServer();
      }
      await refreshLocal();
    } catch (err) {
      setInitError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat database lokal ADYAN POS.',
      );
    } finally {
      setIsInitializing(false);
    }
  }, [refreshLocal]);

  useEffect(() => {
    void initApp();
  }, [initApp]);

  useEffect(() => {
    const handleOnline = () => setBrowserOnline(true);
    const handleOffline = () => setBrowserOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const handleTriggerSync = useCallback(async () => {
    if (!isEffectiveOnline || syncLockRef.current || !currentUser) return;
    if (!token) {
      setSyncNotice({
        type: 'warning',
        text: 'Sesi dimulai saat offline — silakan Keluar dan Masuk kembali untuk sinkronisasi cloud.',
      });
      return;
    }

    syncLockRef.current = true;
    setIsSyncing(true);
    try {
      const result = await runHybridSyncCycle({
        token,
        isSimulatedOffline,
      });
      await refreshLocal();

      if (result.conflictsDetected > 0) {
        setSyncNotice({
          type: 'warning',
          text: `${result.pushed} antrean tersinkron dengan ${result.conflictsDetected} konflik stok minus (cek menu Sinkronisasi Cloud).`,
        });
      } else if (result.errors.length > 0) {
        setSyncNotice({
          type: 'error',
          text: `Sebagian data ditolak server: ${result.errors[0]}`,
        });
      } else if (result.pushed > 0 || result.pulledChanges > 0) {
        setSyncNotice({
          type: 'success',
          text: `Sinkronisasi selesai: ${result.pushed} item terkirim, ${result.pulledChanges} pembaruan ditarik.`,
        });
      }
    } catch (err) {
      await refreshLocal();
      setSyncNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal sinkronisasi ke cloud.',
      });
    } finally {
      syncLockRef.current = false;
      setIsSyncing(false);
    }
  }, [currentUser, isEffectiveOnline, isSimulatedOffline, refreshLocal, token]);

  // Automatic background sync when online, authenticated with token & queue has pending/due items
  useEffect(() => {
    if (!isEffectiveOnline || !snapshot || !currentUser || !token) return;
    const hasPending = snapshot.sync_queue.some(
      (q) =>
        q.status === 'PENDING' ||
        (q.status === 'FAILED' &&
          !q.last_error?.startsWith('PERMANENT:') &&
          (!q.next_retry_at || new Date(q.next_retry_at).getTime() <= Date.now())),
    );
    if (!hasPending) return;

    const timer = window.setTimeout(() => {
      void handleTriggerSync();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [currentUser, handleTriggerSync, isEffectiveOnline, snapshot, token]);

  // Periodic retry interval (every 12s)
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (!isEffectiveOnline || !snapshot || !currentUser || !token) return;
      const hasDue = snapshot.sync_queue.some(
        (q) =>
          q.status === 'PENDING' ||
          (q.status === 'FAILED' &&
            !q.last_error?.startsWith('PERMANENT:') &&
            (!q.next_retry_at || new Date(q.next_retry_at).getTime() <= Date.now())),
      );
      if (hasDue) {
        void handleTriggerSync();
      }
    }, 12000);
    return () => window.clearInterval(interval);
  }, [currentUser, handleTriggerSync, isEffectiveOnline, snapshot, token]);

  const handleToggleOffline = () => {
    setIsSimulatedOffline((prev) => {
      const next = !prev;
      if (currentUser) {
        setSyncNotice({
          type: next ? 'warning' : 'success',
          text: next
            ? 'Mode Simulasi Offline aktif — semua transaksi tetap diproses instan di IndexedDB lokal.'
            : 'Koneksi dipulihkan — menyinkronkan antrean lokal ke cloud...',
        });
      }
      return next;
    });
  };

  const handleLoginSuccess = (
    user: UserAccount,
    accessToken: string,
    isOfflineSession: boolean,
  ) => {
    setCurrentUser(user);
    setToken(accessToken);
    setActiveTab(getDefaultTabForRole(user.role));
    setSyncNotice({
      type: isOfflineSession ? 'warning' : 'success',
      text: isOfflineSession
        ? `Masuk offline sebagai ${user.name} (${ROLE_LABELS[user.role]}). Transaksi tersimpan aman di perangkat.`
        : `Selamat datang, ${user.name} (${ROLE_LABELS[user.role]}).`,
    });
  };

  const handleLogout = () => {
    setCurrentUser(null);
    setToken('');
    setActiveTab('POS');
    setMobileMenuOpen(false);
    setSyncNotice(null);
  };

  const handleSwitchUser = async (user: UserAccount) => {
    if (!currentUser || currentUser.role !== 'OWNER') {
      setSyncNotice({
        type: 'warning',
        text: 'Gunakan tombol Keluar untuk masuk sebagai akun lain dengan Username & PIN.',
      });
      return;
    }
    if (isEffectiveOnline) {
      const tok = await fetchSessionTokenAsOwner(user.id, token);
      if (!tok) {
        setSyncNotice({
          type: 'error',
          text: 'Gagal otorisasi pergantian peran di server. Silakan masuk ulang melalui halaman Login.',
        });
        return;
      }
      setToken(tok);
    }
    setCurrentUser(user);
    setActiveTab(getDefaultTabForRole(user.role));
    setSyncNotice({
      type: 'success',
      text: `Beralih akun aktif ke ${user.name} (${ROLE_LABELS[user.role]}).`,
    });
  };

  const handleResetLocalDemo = async () => {
    await clearAllLocalData();
    await bootstrapFromServer();
    await refreshLocal();
    setCurrentUser(null);
    setToken('');
    setActiveTab('POS');
  };

  // --- Atomic Local-First Action Handlers ---
  const handleCommitSale = async (sale: Sale) => {
    await commitSaleLocalAtomic(sale);
    await refreshLocal();
    setReceiptSale(sale);
  };

  const handleVoidSale = async (
    saleId: string,
    reason: string,
    authorizedBy: UserAccount,
  ) => {
    if (!snapshot) return;
    await voidSaleLocalAtomic({
      saleId,
      reason,
      authorizedByUser: authorizedBy,
      deviceId: snapshot.deviceId,
    });
    await refreshLocal();
    setSyncNotice({
      type: 'warning',
      text: 'Transaksi dibatalkan (VOID) dan stok telah dikembalikan ke gudang lokal.',
    });
  };

  const handleCommitStockMovement = async (mv: StockMovement) => {
    await commitStockMovementLocalAtomic(mv);
    await refreshLocal();
  };

  const handleCommitProduct = async (
    product: Product,
    units: ProductUnit[],
    initialQty?: number,
  ) => {
    if (!snapshot?.outlet || !currentUser) return;
    await commitProductLocalAtomic(
      product,
      units,
      initialQty,
      snapshot.outlet.id,
      currentUser.id,
      snapshot.deviceId,
    );
    await refreshLocal();
  };

  const handleCommitCustomer = async (customer: Customer) => {
    await commitCustomerLocalAtomic(customer);
    await refreshLocal();
  };

  const handleCommitReceivablePayment = async (payment: ReceivablePayment) => {
    await commitReceivablePaymentLocalAtomic(payment);
    await refreshLocal();
  };

  const handleCommitExpense = async (expense: Expense) => {
    await commitExpenseLocalAtomic(expense);
    await refreshLocal();
  };

  const activeShift = useMemo(() => {
    if (!snapshot || !currentUser) return null;
    return (
      snapshot.cashier_shifts.find(
        (s) => s.status === 'OPEN' && s.user_id === currentUser.id,
      ) ??
      snapshot.cashier_shifts.find((s) => s.status === 'OPEN') ??
      null
    );
  }, [currentUser, snapshot]);

  const handleOpenShift = async (openingCash: number) => {
    if (!snapshot?.outlet || !currentUser) return;
    const shift: CashierShift = {
      id: generateUuid(),
      outlet_id: snapshot.outlet.id,
      user_id: currentUser.id,
      user_name: currentUser.name,
      device_id: snapshot.deviceId,
      opening_cash: openingCash,
      closing_cash_expected: null,
      closing_cash_actual: null,
      status: 'OPEN',
      opened_at: new Date().toISOString(),
      closed_at: null,
      idempotency_key: generateUuid(),
    };
    await commitShiftLocalAtomic(shift);
    await refreshLocal();
    setShowShiftModal(false);
  };

  const handleCloseShift = async (
    shift: CashierShift,
    expectedCash: number,
    actualCash: number,
  ) => {
    const closed: CashierShift = {
      ...shift,
      closed_at: new Date().toISOString(),
      closing_cash_expected: expectedCash,
      closing_cash_actual: actualCash,
      status: 'CLOSED',
    };
    await commitShiftLocalAtomic(closed);
    await refreshLocal();
    setShowShiftModal(false);
  };

  // Metrics for Sync Parity & Header Badges
  const pendingQueueCount = useMemo(() => {
    if (!snapshot) return 0;
    return snapshot.sync_queue.filter(
      (q) => q.status === 'PENDING' || q.status === 'FAILED' || q.status === 'SYNCING',
    ).length;
  }, [snapshot]);

  const unresolvedConflictsCount = useMemo(() => {
    if (!snapshot) return 0;
    return snapshot.conflicts.filter((c) => !c.resolved_at).length;
  }, [snapshot]);

  const localParityTotals = useMemo(() => {
    if (!snapshot) {
      return { grossSales: 0, expensesTotal: 0, openReceivables: 0 };
    }
    const grossSales = snapshot.sales
      .filter((s) => s.status === 'COMPLETED')
      .reduce((acc, s) => acc + s.grand_total, 0);
    const expensesTotal = snapshot.expenses.reduce((acc, e) => acc + e.amount, 0);
    const openReceivables = snapshot.receivables
      .filter((r) => r.status === 'UNPAID' || r.status === 'PARTIAL')
      .reduce((acc, r) => acc + (r.principal_amount - r.paid_amount), 0);
    return { grossSales, expensesTotal, openReceivables };
  }, [snapshot]);

  const receiptIsSynced = useMemo(() => {
    if (!receiptSale || !snapshot) return false;
    const qItem = snapshot.sync_queue.find(
      (q) => q.entity_type === 'SALE' && q.entity_id === receiptSale.id,
    );
    if (!qItem) return Boolean(receiptSale.server_received_at);
    return qItem.status === 'SYNCED';
  }, [receiptSale, snapshot]);

  if (isInitializing) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F4F2] p-6">
        <div className="w-full max-w-sm rounded-xl border border-[#E0E0E0] bg-white p-6 text-center">
          <div className="mx-auto flex justify-center">
            <AdyanLogoMark />
          </div>
          <h1 className="mt-4 text-base font-bold text-[#171717]">
            Menyiapkan ADYAN POS...
          </h1>
          <p className="mt-1 text-xs text-[#424242]">
            Menginisialisasi penyimpanan lokal IndexedDB dan menyinkronkan katalog outlet.
          </p>
        </div>
      </div>
    );
  }

  if (initError || !snapshot || !snapshot.outlet) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F4F2] p-6">
        <div className="w-full max-w-md rounded-xl border border-[#E53935]/40 bg-white p-6">
          <div className="flex items-center gap-2 text-[#A51E25]">
            <AlertTriangle className="h-5 w-5" />
            <h1 className="text-sm font-bold">Gagal Inisialisasi Aplikasi</h1>
          </div>
          <p className="mt-2 text-xs text-[#424242]">
            {initError ?? 'Data outlet lokal belum tersedia.'}
          </p>
          <button
            type="button"
            onClick={() => void initApp()}
            className="mt-4 rounded-lg bg-[#171717] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2D3E50]"
          >
            Coba Muat Ulang
          </button>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <LoginView
        outlet={snapshot.outlet}
        users={snapshot.users}
        isEffectiveOnline={isEffectiveOnline}
        isSimulatedOffline={isSimulatedOffline}
        pendingQueueCount={pendingQueueCount}
        onToggleOffline={handleToggleOffline}
        onLoginSuccess={handleLoginSuccess}
      />
    );
  }

  const allowedTabs = ALLOWED_TABS_BY_ROLE[currentUser.role];
  const safeActiveTab: NavTab = allowedTabs.includes(activeTab)
    ? activeTab
    : getDefaultTabForRole(currentUser.role);
  const roleNavItems = allowedTabs.map((tabId) => {
    const base = NAV_ITEMS.find((item) => item.id === tabId)!;
    return {
      ...base,
      label: getNavLabelForRole(tabId, currentUser.role),
    };
  });
  const activePageTitle = getNavLabelForRole(safeActiveTab, currentUser.role);

  return (
    <div className="flex min-h-screen bg-[#F4F4F2] text-[#171717]">
      {/* Desktop Sidebar — ADYAN Charcoal #171717 */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-[#2D3E50]/30 bg-[#171717] text-white lg:flex">
        <div className="flex h-14 items-center gap-3 border-b border-white/10 px-4">
          <AdyanLogoMark />
          <div className="min-w-0">
            <p className="truncate text-sm font-bold tracking-tight text-white">
              ADYAN POS
            </p>
            <p className="truncate text-[11px] text-[#9E9E9E]">
              Mode {ROLE_LABELS[currentUser.role]}
            </p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {roleNavItems.map((item) => {
            const Icon = item.icon;
            const active = safeActiveTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-xs font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[#A51E25] text-white'
                    : 'text-[#E0E0E0] hover:bg-[#2D3E50]/70 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.id === 'SYNC' && (pendingQueueCount > 0 || unresolvedConflictsCount > 0) && (
                  <span className="tabular-nums text-[11px] font-bold text-[#FF8A00]">
                    {pendingQueueCount + unresolvedConflictsCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-3 text-xs">
          <div className="rounded-lg border border-white/10 bg-[#2D3E50]/35 p-3">
            <p className="text-[11px] text-[#9E9E9E]">Akun Aktif</p>
            <p className="mt-0.5 truncate font-semibold text-white">{currentUser.name}</p>
            <p className="text-[11px] text-[#E0E0E0]">
              {ROLE_LABELS[currentUser.role]} · @{currentUser.username}
            </p>
            <div className="mt-2.5 flex gap-1.5">
              {currentUser.role === 'OWNER' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('SETTINGS')}
                  className="flex-1 rounded-md border border-white/15 bg-[#171717] px-2 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#2D3E50]"
                >
                  Peran / PIN
                </button>
              )}
              <button
                type="button"
                onClick={handleLogout}
                className={`inline-flex items-center justify-center gap-1 rounded-md border border-[#A51E25]/60 bg-[#A51E25]/20 px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#A51E25] ${
                  currentUser.role === 'OWNER' ? '' : 'w-full'
                }`}
                title="Keluar ke halaman Login"
              >
                <LogOut className="h-3 w-3" />
                Keluar
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#171717]/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col bg-[#171717] text-white">
            <div className="flex h-14 items-center justify-between border-b border-white/10 px-4">
              <div className="flex items-center gap-2.5">
                <AdyanLogoMark />
                <div>
                  <p className="text-sm font-bold text-white">ADYAN POS</p>
                  <p className="text-[11px] text-[#9E9E9E]">Mode {ROLE_LABELS[currentUser.role]}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1.5 text-[#9E9E9E] hover:bg-[#2D3E50] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {roleNavItems.map((item) => {
                const Icon = item.icon;
                const active = safeActiveTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-xs font-semibold whitespace-nowrap ${
                      active
                        ? 'bg-[#A51E25] text-white'
                        : 'text-[#E0E0E0] hover:bg-[#2D3E50]/70 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'SYNC' && pendingQueueCount > 0 && (
                      <span className="tabular-nums text-[11px] font-bold text-[#FF8A00]">
                        {pendingQueueCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-white/10 p-3">
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#A51E25] px-3 py-2 text-xs font-semibold text-white hover:bg-[#8A181E]"
              >
                <LogOut className="h-3.5 w-3.5" />
                Keluar ({currentUser.username})
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[#E0E0E0] bg-white px-4 lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-[#E0E0E0] p-2 text-[#424242] hover:bg-[#F4F4F2] lg:hidden"
              aria-label="Buka menu navigasi"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-bold text-[#A51E25]">
                {activePageTitle}
              </h1>
              <p className="truncate text-[11px] text-[#424242]">
                {ROLE_LABELS[currentUser.role]} · {snapshot.outlet.name} · {snapshot.outlet.phone}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowShiftModal(true)}
              className={`hidden items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors sm:inline-flex ${
                activeShift
                  ? 'border-[#009688]/40 bg-[#009688]/10 text-[#171717] hover:bg-[#009688]/15'
                  : 'border-[#FF8A00]/45 bg-[#FF8A00]/12 text-[#171717] hover:bg-[#FF8A00]/20'
              }`}
            >
              <Wallet
                className={`h-3.5 w-3.5 ${activeShift ? 'text-[#009688]' : 'text-[#FF8A00]'}`}
              />
              {activeShift ? 'Shift Aktif' : 'Buka Shift'}
            </button>

            <button
              type="button"
              onClick={handleToggleOffline}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                isEffectiveOnline
                  ? 'border-[#009688]/40 bg-[#009688]/10 text-[#171717] hover:bg-[#009688]/15'
                  : 'border-[#FF8A00]/50 bg-[#FF8A00]/15 text-[#171717] hover:bg-[#FF8A00]/20'
              }`}
              title="Klik untuk simulasi putus/sambung jaringan"
            >
              {isEffectiveOnline ? (
                <Cloud className="h-3.5 w-3.5 text-[#009688]" />
              ) : (
                <CloudOff className="h-3.5 w-3.5 text-[#FF8A00]" />
              )}
              <span>{isEffectiveOnline ? 'Online' : 'Offline Mode'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (isEffectiveOnline) {
                  void handleTriggerSync();
                } else if (currentUser.role === 'OWNER') {
                  setActiveTab('SYNC');
                } else {
                  setSyncNotice({
                    type: 'warning',
                    text: 'Perangkat sedang offline — antrean transaksi tersimpan aman di lokal dan akan otomatis tersinkron saat online.',
                  });
                }
              }}
              disabled={isSyncing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E0E0E0] bg-white px-3 py-1.5 text-xs font-semibold text-[#171717] whitespace-nowrap transition-colors hover:bg-[#F4F4F2] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#2D3E50] ${isSyncing ? 'animate-spin' : ''}`}
              />
              <span className="hidden md:inline">Sync</span>
              <span
                className={`tabular-nums font-bold ${
                  pendingQueueCount > 0 ? 'text-[#A51E25]' : 'text-[#171717]'
                }`}
              >
                {pendingQueueCount}
              </span>
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E0E0E0] bg-white px-3 py-1.5 text-xs font-semibold text-[#A51E25] whitespace-nowrap transition-colors hover:bg-[#A51E25]/10"
              title="Keluar ke halaman Login"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Keluar</span>
            </button>
          </div>
        </header>

        {syncNotice && (
          <div className="border-b border-[#E0E0E0] bg-white px-4 py-2 lg:px-6">
            <div className="flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2">
                {syncNotice.type === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#009688]" />
                ) : (
                  <AlertTriangle
                    className={`h-4 w-4 shrink-0 ${
                      syncNotice.type === 'warning' ? 'text-[#FF8A00]' : 'text-[#E53935]'
                    }`}
                  />
                )}
                <span className="font-medium text-[#171717]">{syncNotice.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setSyncNotice(null)}
                className="text-[#9E9E9E] hover:text-[#171717]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 p-4 lg:p-6">
          {safeActiveTab === 'DASHBOARD' &&
            (currentUser.role === 'OWNER' || currentUser.role === 'ADMIN') && (
              <RoleDashboardView
                currentUser={currentUser}
                outlet={snapshot.outlet}
                products={snapshot.products}
                stockBalances={snapshot.stock_balances}
                stockMovements={snapshot.stock_movements}
                customers={snapshot.customers}
                receivables={snapshot.receivables}
                receivablePayments={snapshot.receivable_payments}
                sales={snapshot.sales}
                expenses={snapshot.expenses}
                cashierShifts={snapshot.cashier_shifts}
                auditLogs={snapshot.audit_logs}
                conflicts={snapshot.conflicts}
                activeShift={activeShift}
                pendingQueueCount={pendingQueueCount}
                isEffectiveOnline={isEffectiveOnline}
                lastSuccessfulSyncAt={snapshot.lastSuccessfulSyncAt}
                onNavigate={(target) => {
                  if (allowedTabs.includes(target)) {
                    setActiveTab(target);
                  }
                }}
                onOpenShiftModal={() => setShowShiftModal(true)}
              />
            )}

          {safeActiveTab === 'POS' && (
            <PosView
              outlet={snapshot.outlet}
              deviceId={snapshot.deviceId}
              currentUser={currentUser}
              categories={snapshot.categories}
              products={snapshot.products}
              productUnits={snapshot.product_units}
              stockBalances={snapshot.stock_balances}
              customers={snapshot.customers}
              receivables={snapshot.receivables}
              sales={snapshot.sales}
              activeShift={activeShift}
              onRequestPin={(opts) =>
                setPinPrompt({
                  isOpen: true,
                  title: opts.title,
                  description: opts.description,
                  minRole: 'ADMIN',
                  onAuthorized: (by) => {
                    setPinPrompt((prev) => ({ ...prev, isOpen: false }));
                    opts.onAuthorized(by);
                  },
                })
              }
              onCommitSale={handleCommitSale}
              onVoidSale={handleVoidSale}
              onViewReceipt={(sale) => setReceiptSale(sale)}
              onOpenShiftModal={() => setShowShiftModal(true)}
            />
          )}

          {safeActiveTab === 'INVENTORY' &&
            (currentUser.role === 'OWNER' || currentUser.role === 'ADMIN') && (
              <InventoryView
                outlet={snapshot.outlet}
                deviceId={snapshot.deviceId}
                currentUser={currentUser}
                categories={snapshot.categories}
                products={snapshot.products}
                productUnits={snapshot.product_units}
                stockBalances={snapshot.stock_balances}
                stockMovements={snapshot.stock_movements}
                onCommitStockMovement={handleCommitStockMovement}
                onCommitProduct={handleCommitProduct}
              />
            )}

          {safeActiveTab === 'RECEIVABLES' &&
            (currentUser.role === 'OWNER' || currentUser.role === 'ADMIN') && (
              <ReceivablesView
                outlet={snapshot.outlet}
                currentUser={currentUser}
                customers={snapshot.customers}
                receivables={snapshot.receivables}
                receivablePayments={snapshot.receivable_payments}
                onCommitCustomer={handleCommitCustomer}
                onCommitReceivablePayment={handleCommitReceivablePayment}
              />
            )}

          {(safeActiveTab === 'EXPENSES' ||
            (safeActiveTab === 'REPORTS' &&
              (currentUser.role === 'OWNER' || currentUser.role === 'CASHIER'))) && (
            <ExpensesReportsView
              mode={safeActiveTab === 'EXPENSES' ? 'EXPENSES' : 'REPORTS'}
              outlet={snapshot.outlet}
              currentUser={currentUser}
              activeShift={activeShift}
              cashierShifts={snapshot.cashier_shifts}
              sales={snapshot.sales}
              expenses={snapshot.expenses}
              receivablePayments={snapshot.receivable_payments}
              auditLogs={snapshot.audit_logs}
              onCommitExpense={handleCommitExpense}
            />
          )}

          {(safeActiveTab === 'SYNC' || safeActiveTab === 'SETTINGS') &&
            currentUser.role === 'OWNER' && (
              <SyncEngineView
                mode={safeActiveTab === 'SYNC' ? 'SYNC' : 'SETTINGS'}
                deviceId={snapshot.deviceId}
                pullCursor={snapshot.pullCursor}
                lastSuccessfulSyncAt={snapshot.lastSuccessfulSyncAt}
                isSimulatedOffline={isSimulatedOffline}
                isSyncing={isSyncing}
                syncQueue={snapshot.sync_queue}
                localSales={snapshot.sales}
                localGrossSales={localParityTotals.grossSales}
                localExpensesTotal={localParityTotals.expensesTotal}
                localOpenReceivables={localParityTotals.openReceivables}
                localMovementsCount={snapshot.stock_movements.length}
                users={snapshot.users}
                currentUser={currentUser}
                token={token}
                onToggleOffline={handleToggleOffline}
                onTriggerSync={handleTriggerSync}
                onSwitchUser={handleSwitchUser}
                onResetLocalDemo={handleResetLocalDemo}
                onRefreshLocal={async () => {
                  await refreshLocal();
                }}
              />
            )}
        </main>
      </div>

      {/* Modals */}
      <PinModal
        isOpen={pinPrompt.isOpen}
        title={pinPrompt.title}
        description={pinPrompt.description}
        minRole={pinPrompt.minRole}
        users={snapshot.users}
        isOnline={isEffectiveOnline}
        onVerified={pinPrompt.onAuthorized}
        onClose={() => setPinPrompt((prev) => ({ ...prev, isOpen: false }))}
      />

      <ReceiptModal
        sale={receiptSale}
        outlet={snapshot.outlet}
        isSynced={receiptIsSynced}
        onClose={() => setReceiptSale(null)}
      />

      <ShiftModal
        isOpen={showShiftModal}
        activeShift={activeShift}
        sales={snapshot.sales}
        expenses={snapshot.expenses}
        receivablePayments={snapshot.receivable_payments}
        onOpenShift={handleOpenShift}
        onCloseShift={handleCloseShift}
        onClose={() => setShowShiftModal(false)}
      />
    </div>
  );
}
