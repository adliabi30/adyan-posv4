import React, { useState } from 'react';
import { Lock, ShieldCheck, X } from 'lucide-react';
import { verifyPinOffline } from '../db/localDb';
import type { UserAccount, UserRole } from '../shared/types';

interface PinModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  minRole?: UserRole;
  users: UserAccount[];
  isOnline: boolean;
  onVerified: (authorizedBy: UserAccount) => void;
  onClose: () => void;
}

export const PinModal: React.FC<PinModalProps> = ({
  isOpen,
  title,
  description,
  minRole = 'ADMIN',
  users,
  isOnline,
  onVerified,
  onClose,
}) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pin.length < 4) {
      setError('Masukkan minimal 4 digit PIN.');
      return;
    }
    setSubmitting(true);
    setError(null);

    try {
      if (isOnline) {
        const res = await fetch('/api/v1/auth/pin-verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin, min_role: minRole }),
        });
        const data = (await res.json()) as {
          valid?: boolean;
          authorized_by?: UserAccount;
          error?: string;
        };
        if (res.ok && data.valid && data.authorized_by) {
          setPin('');
          onVerified(data.authorized_by);
          return;
        }
        setError(data.error ?? 'PIN supervisor salah.');
      } else {
        const matched = await verifyPinOffline(pin, users, minRole);
        if (matched) {
          setPin('');
          onVerified(matched);
          return;
        }
        setError('PIN supervisor salah atau tidak berwenang (verifikasi lokal offline).');
      }
    } catch {
      const matched = await verifyPinOffline(pin, users, minRole);
      if (matched) {
        setPin('');
        onVerified(matched);
        return;
      }
      setError('Gagal memverifikasi PIN.');
    } finally {
      setSubmitting(false);
    }
  };

  const appendDigit = (d: string) => {
    if (pin.length < 6) {
      setPin((p) => p + d);
      setError(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#171717]/60 p-4">
      <div className="w-full max-w-sm rounded-xl border border-[#E0E0E0] bg-white p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#A51E25]/10 text-[#A51E25]">
              <Lock className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#171717]">{title}</h3>
              <p className="text-xs text-[#424242]">
                {minRole === 'OWNER'
                  ? 'Memerlukan otorisasi Pemilik'
                  : 'Memerlukan otorisasi Admin / Pemilik'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#9E9E9E] hover:bg-[#F4F4F2] hover:text-[#171717]"
            aria-label="Tutup dialog PIN"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-sm text-[#424242]">{description}</p>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              maxLength={6}
              value={pin}
              onChange={(e) => {
                setPin(e.target.value.replace(/\D/g, ''));
                setError(null);
              }}
              placeholder="••••"
              className="w-full rounded-lg border border-[#E0E0E0] bg-[#F4F4F2] px-4 py-3 text-center font-mono text-2xl tracking-[0.5em] text-[#171717] focus:border-[#A51E25] focus:bg-white focus:outline-none"
            />
            {error && <p className="mt-1.5 text-xs font-semibold text-[#E53935]">{error}</p>}
          </div>

          <div className="grid grid-cols-3 gap-2">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
              <button
                key={digit}
                type="button"
                onClick={() => appendDigit(digit)}
                className="h-11 rounded-lg border border-[#E0E0E0] bg-white font-mono text-base font-semibold text-[#171717] hover:bg-[#F4F4F2] active:bg-[#E0E0E0]"
              >
                {digit}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setPin('')}
              className="h-11 rounded-lg border border-[#E0E0E0] bg-[#F4F4F2] text-xs font-semibold text-[#424242] hover:bg-[#E0E0E0]"
            >
              Bersihkan
            </button>
            <button
              type="button"
              onClick={() => appendDigit('0')}
              className="h-11 rounded-lg border border-[#E0E0E0] bg-white font-mono text-base font-semibold text-[#171717] hover:bg-[#F4F4F2] active:bg-[#E0E0E0]"
            >
              0
            </button>
            <button
              type="button"
              onClick={() => setPin((p) => p.slice(0, -1))}
              className="h-11 rounded-lg border border-[#E0E0E0] bg-[#F4F4F2] text-xs font-semibold text-[#424242] hover:bg-[#E0E0E0]"
            >
              Hapus
            </button>
          </div>

          <p className="text-center text-xs text-[#424242]">
            PIN uji coba default Owner &amp; Admin:{' '}
            <span className="font-mono font-semibold text-[#171717]">1234</span>
          </p>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#E0E0E0] px-4 py-2 text-sm font-medium text-[#424242] hover:bg-[#F4F4F2] whitespace-nowrap shrink-0"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-lg bg-[#A51E25] px-4 py-2 text-sm font-semibold text-white hover:bg-[#8A181E] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="h-4 w-4" />
              {submitting ? 'Memeriksa...' : 'Otorisasi'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
