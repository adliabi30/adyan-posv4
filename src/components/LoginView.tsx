import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  CloudOff,
  Database,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  RefreshCw,
  ShieldCheck,
  User,
} from 'lucide-react';
import { verifyUserLoginOffline } from '../db/localDb';
import type { Outlet, UserAccount, UserRole } from '../shared/types';

interface LoginViewProps {
  outlet: Outlet;
  users: UserAccount[];
  isEffectiveOnline: boolean;
  isSimulatedOffline: boolean;
  pendingQueueCount: number;
  onToggleOffline: () => void;
  onLoginSuccess: (user: UserAccount, accessToken: string, isOfflineSession: boolean) => void;
}

const ROLE_LABELS: Record<UserRole, string> = {
  OWNER: 'Pemilik',
  ADMIN: 'Admin Toko',
  CASHIER: 'Kasir',
};

const AdyanLogoMark: React.FC<{ size?: 'md' | 'lg' }> = ({ size = 'md' }) => (
  <svg
    viewBox="0 0 36 36"
    className={size === 'lg' ? 'h-10 w-10 shrink-0' : 'h-8 w-8 shrink-0'}
    aria-hidden="true"
  >
    <rect width="36" height="36" rx="8" fill="#A51E25" />
    <path
      d="M18 7L8.5 28H13.6L15.4 23.6H20.6L22.4 28H27.5L18 7ZM16.8 19.6L18 16.4L19.2 19.6H16.8Z"
      fill="#FFFFFF"
    />
  </svg>
);

export const LoginView: React.FC<LoginViewProps> = ({
  outlet,
  users,
  isEffectiveOnline,
  isSimulatedOffline,
  pendingQueueCount,
  onToggleOffline,
  onLoginSuccess,
}) => {
  const [username, setUsername] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pinInputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = username.trim();
    if (!cleanUser || pin.length < 4) {
      setError('Masukkan username dan PIN minimal 4 digit.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      if (isEffectiveOnline) {
        const res = await fetch('/api/v1/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: cleanUser, pin }),
        });

        // If server explicitly rejects credentials, stop and display error
        if (res.status === 400 || res.status === 401 || res.status === 403) {
          const errData = (await res.json()) as { error?: string };
          setError(errData.error ?? 'Username atau PIN salah.');
          return;
        }

        if (res.ok) {
          const data = (await res.json()) as {
            access_token?: string;
            user?: UserAccount;
          };
          if (data.access_token && data.user) {
            onLoginSuccess(data.user, data.access_token, false);
            return;
          }
        }
      }

      // Offline mode or unreachable API fallback using salted SHA-256 verifier in IndexedDB
      const offlineUser = await verifyUserLoginOffline(cleanUser, pin, users);
      if (offlineUser) {
        onLoginSuccess(offlineUser, '', true);
        return;
      }

      setError(
        isEffectiveOnline
          ? 'Username atau PIN salah.'
          : 'Username atau PIN tidak cocok dengan data tersimpan di perangkat.',
      );
    } catch {
      // Network failure during fetch -> attempt offline verification against IndexedDB
      const offlineUser = await verifyUserLoginOffline(cleanUser, pin, users);
      if (offlineUser) {
        onLoginSuccess(offlineUser, '', true);
        return;
      }
      setError('Gagal terhubung ke server dan verifikasi lokal tidak cocok.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSelectQuickUser = (u: UserAccount) => {
    setUsername(u.username);
    setPin('');
    setError(null);
    pinInputRef.current?.focus();
  };

  return (
    <div className="grid min-h-screen bg-[#F4F4F2] text-[#171717] lg:grid-cols-12">
      {/* Left Brand Showcase Panel — ADYAN Charcoal #171717 */}
      <section className="flex flex-col justify-between bg-[#171717] p-6 text-white sm:p-10 lg:col-span-5 lg:p-12">
        <div>
          <div className="flex items-center gap-3">
            <AdyanLogoMark size="lg" />
            <div>
              <p className="text-base font-bold tracking-tight text-white">ADYAN POS</p>
              <p className="text-xs text-[#9E9E9E]">PT Adyan Solusi Digital Asia</p>
            </div>
          </div>

          <div className="mt-10 max-w-md lg:mt-14">
            <div className="h-1 w-12 bg-[#A51E25]" />
            <h1 className="mt-5 text-2xl font-extrabold leading-snug tracking-tight text-white [text-wrap:balance] sm:text-3xl">
              Sistem Kasir Ritel Cepat, Stok Akurat, Tetap Jalan Saat Offline.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-[#E0E0E0]">
              Masuk dengan akun kasir, admin toko, atau pemilik untuk mengelola transaksi harian,
              mutasi stok, dan piutang pelanggan secara real-time.
            </p>
          </div>

          <div className="mt-10 space-y-5 border-t border-white/10 pt-8">
            <div className="flex items-start gap-3">
              <Database className="mt-0.5 h-4 w-4 shrink-0 text-[#009688]" />
              <div>
                <p className="text-xs font-bold text-white">Komit Lokal Instan (IndexedDB)</p>
                <p className="mt-0.5 text-xs text-[#9E9E9E]">
                  Checkout tetap diproses di perangkat meski koneksi internet toko terputus.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-[#FF8A00]" />
              <div>
                <p className="text-xs font-bold text-white">Sinkronisasi Cloud Otomatis</p>
                <p className="mt-0.5 text-xs text-[#9E9E9E]">
                  Antrean transaksi dikirim otomatis dengan proteksi idempotensi saat online.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#A51E25]" />
              <div>
                <p className="text-xs font-bold text-white">Kontrol Akses Berbasis Peran</p>
                <p className="mt-0.5 text-xs text-[#9E9E9E]">
                  Pembatasan HPP, laporan laba kotor, serta otorisasi PIN untuk void &amp; diskon.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-10 border-t border-white/10 pt-5 text-xs text-[#9E9E9E]">
          <p className="font-semibold text-white">{outlet.name}</p>
          <p className="mt-0.5">
            {outlet.address} · {outlet.phone}
          </p>
        </div>
      </section>

      {/* Right Login Card Workspace — Abu Terang #F4F4F2 + Putih #FFFFFF */}
      <main className="flex items-center justify-center p-6 sm:p-10 lg:col-span-7">
        <div className="w-full max-w-md rounded-xl border border-[#E0E0E0] bg-white p-6 sm:p-8">
          <div className="flex items-start justify-between gap-3 border-b border-[#E0E0E0] pb-5">
            <div>
              <h2 className="text-xl font-extrabold tracking-tight text-[#171717]">
                Masuk ke Sesi Kasir
              </h2>
              <p className="mt-1 text-xs text-[#424242]">
                Masukkan username dan PIN staf untuk membuka terminal kasir.
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleOffline}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                isEffectiveOnline
                  ? 'border-[#009688]/40 bg-[#009688]/10 text-[#171717] hover:bg-[#009688]/15'
                  : 'border-[#FF8A00]/50 bg-[#FF8A00]/15 text-[#171717] hover:bg-[#FF8A00]/20'
              }`}
              title={
                isSimulatedOffline
                  ? 'Klik untuk kembali ke mode Online'
                  : 'Klik untuk uji login dalam mode Offline'
              }
            >
              {isEffectiveOnline ? (
                <Cloud className="h-3.5 w-3.5 text-[#009688]" />
              ) : (
                <CloudOff className="h-3.5 w-3.5 text-[#FF8A00]" />
              )}
              <span>{isEffectiveOnline ? 'Online' : 'Offline'}</span>
            </button>
          </div>

          {pendingQueueCount > 0 && (
            <div className="mt-4 flex items-center gap-2 rounded-lg border border-[#FF8A00]/45 bg-[#FF8A00]/12 px-3 py-2 text-xs text-[#171717]">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#FF8A00]" />
              <span>
                Terdapat <strong className="font-mono tabular-nums">{pendingQueueCount}</strong>{' '}
                antrean transaksi lokal menunggu sinkronisasi.
              </span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="login-username"
                className="block text-xs font-semibold text-[#424242]"
              >
                Username Pengguna
              </label>
              <div className="relative mt-1.5">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9E9E9E]" />
                <input
                  id="login-username"
                  type="text"
                  autoComplete="username"
                  autoFocus
                  required
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    setError(null);
                  }}
                  placeholder="Contoh: owner, admin, atau kasir1"
                  className="w-full rounded-lg border border-[#E0E0E0] bg-[#F4F4F2] py-2.5 pl-9 pr-3 text-sm text-[#171717] placeholder:text-[#9E9E9E] focus:border-[#A51E25] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-pin"
                className="block text-xs font-semibold text-[#424242]"
              >
                PIN Akses (4–6 Digit)
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9E9E9E]" />
                <input
                  ref={pinInputRef}
                  id="login-pin"
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  autoComplete="current-password"
                  required
                  maxLength={16}
                  value={pin}
                  onChange={(e) => {
                    setPin(e.target.value);
                    setError(null);
                  }}
                  placeholder="••••"
                  className="w-full rounded-lg border border-[#E0E0E0] bg-[#F4F4F2] py-2.5 pl-9 pr-10 font-mono text-sm tracking-widest text-[#171717] placeholder:text-[#9E9E9E] focus:border-[#A51E25] focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((s) => !s)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#9E9E9E] hover:text-[#171717]"
                  aria-label={showPin ? 'Sembunyikan PIN' : 'Lihat PIN'}
                >
                  {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="flex items-center gap-2 rounded-lg border border-[#E53935]/40 bg-[#E53935]/10 px-3 py-2 text-xs font-semibold text-[#A51E25]">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#E53935]" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#A51E25] px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-[#8A181E] disabled:opacity-50"
            >
              <LogIn className="h-4 w-4" />
              {submitting ? 'Memverifikasi...' : 'Masuk ke Sistem'}
            </button>
          </form>

          {/* Quick Account Picker for Prototype Evaluation */}
          <div className="mt-6 border-t border-[#E0E0E0] pt-5">
            <p className="text-xs font-bold text-[#171717]">Pilih Cepat Akun Outlet (Demo)</p>
            <p className="mt-0.5 text-[11px] text-[#424242]">
              PIN bawaan: Pemilik &amp; Admin <span className="font-mono font-bold">1234</span> ·
              Kasir <span className="font-mono font-bold">0000</span>
            </p>
            <div className="mt-3 space-y-2">
              {users.map((u) => {
                const selected = username.trim().toLowerCase() === u.username.toLowerCase();
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => handleSelectQuickUser(u)}
                    className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                      selected
                        ? 'border-[#A51E25] bg-[#F4F4F2]'
                        : 'border-[#E0E0E0] bg-white hover:bg-[#F4F4F2]'
                    }`}
                  >
                    <div>
                      <p className="font-bold text-[#171717]">{u.name}</p>
                      <p className="text-[11px] text-[#424242]">
                        @{u.username} · {ROLE_LABELS[u.role]}
                      </p>
                    </div>
                    <span className="font-mono text-[11px] font-semibold text-[#2D3E50]">
                      Pilih
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
