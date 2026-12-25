import React, { useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { Modal } from './Modal';

export type AuthModalMode = 'login' | 'setup' | 'change' | null;

interface AdminAuthModalProps {
  mode: AuthModalMode;
  usesEnvPasscode: boolean;
  onClose: () => void;
  onSetup: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  onLogin: (username: string, password: string) => Promise<{ ok: boolean; error?: string; needsSetup?: boolean }>;
  onChangePassword: (oldPassword: string, newPassword: string) => Promise<{ ok: boolean; error?: string }>;
}

export const AdminAuthModal: React.FC<AdminAuthModalProps> = ({
  mode,
  usesEnvPasscode,
  onClose,
  onSetup,
  onLogin,
  onChangePassword,
}) => {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [oldPassword, setOldPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const resetFields = () => {
    setPassword('');
    setConfirmPassword('');
    setOldPassword('');
    setError('');
  };

  const handleClose = () => {
    resetFields();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'setup') {
        if (password.length < 8) {
          setError('Password minimal 8 karakter.');
          return;
        }
        if (password !== confirmPassword) {
          setError('Konfirmasi password tidak cocok.');
          return;
        }
        const res = await onSetup(username.trim(), password);
        if (!res.ok) {
          setError(res.error || 'Gagal membuat akun Admin.');
          return;
        }
        resetFields();
      } else if (mode === 'login') {
        const res = await onLogin(username.trim(), password);
        if (!res.ok) {
          setError(res.error || 'Login gagal.');
          return;
        }
        resetFields();
      } else if (mode === 'change') {
        if (password.length < 8) {
          setError('Password baru minimal 8 karakter.');
          return;
        }
        if (password !== confirmPassword) {
          setError('Konfirmasi password baru tidak cocok.');
          return;
        }
        const res = await onChangePassword(oldPassword, password);
        if (!res.ok) {
          setError(res.error || 'Gagal mengubah password.');
          return;
        }
        resetFields();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const title =
    mode === 'setup'
      ? 'Buat Akun Admin Pertama Kali'
      : mode === 'change'
        ? 'Ganti Password Admin'
        : 'Masuk sebagai Manager (Admin)';

  return (
    <Modal open={mode !== null} title={title} onClose={handleClose} maxWidth="max-w-md">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 leading-relaxed">
          {mode === 'setup' ? (
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          ) : (
            <Lock className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
          )}
          <p>
            {mode === 'setup' &&
              'Belum ada password Admin yang diatur. Buat akun pengurus Anda sekarang — kredensial akan di-hash di server menggunakan scrypt dan dikunci otomatis setelah disimpan.'}
            {mode === 'login' &&
              'Autentikasi diverifikasi langsung di server. Token sesi hanya disimpan di memori tab ini.'}
            {mode === 'change' &&
              (usesEnvPasscode
                ? 'Password dikelola melalui environment variable ADMIN_PASSCODE di panel Secrets server.'
                : 'Masukkan password lama dan password baru minimal 8 karakter.')}
          </p>
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
            {error}
          </div>
        )}

        {(mode === 'setup' || mode === 'login') && (
          <div>
            <label htmlFor="admin-username" className="block text-xs font-semibold text-slate-700 mb-1">
              Username
            </label>
            <input
              id="admin-username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              required
              className="w-full min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
            />
          </div>
        )}

        {mode === 'change' && !usesEnvPasscode && (
          <div>
            <label htmlFor="admin-old-pass" className="block text-xs font-semibold text-slate-700 mb-1">
              Password Lama
            </label>
            <input
              id="admin-old-pass"
              type="password"
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
              autoComplete="current-password"
              required
              className="w-full min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
            />
          </div>
        )}

        {!(mode === 'change' && usesEnvPasscode) && (
          <div>
            <label htmlFor="admin-new-pass" className="block text-xs font-semibold text-slate-700 mb-1">
              {mode === 'login' ? 'Password' : 'Password Baru (min. 8 karakter)'}
            </label>
            <input
              id="admin-new-pass"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
              minLength={mode === 'login' ? 1 : 8}
              className="w-full min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
            />
          </div>
        )}

        {(mode === 'setup' || (mode === 'change' && !usesEnvPasscode)) && (
          <div>
            <label htmlFor="admin-confirm-pass" className="block text-xs font-semibold text-slate-700 mb-1">
              Konfirmasi Password
            </label>
            <input
              id="admin-confirm-pass"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              required
              minLength={8}
              className="w-full min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
            />
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Batal
          </button>
          {!(mode === 'change' && usesEnvPasscode) && (
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-red-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
            >
              {submitting
                ? 'Memproses...'
                : mode === 'setup'
                  ? 'Simpan & Masuk'
                  : mode === 'change'
                    ? 'Simpan Password'
                    : 'Masuk'}
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
};
