import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudUpload,
  Copy,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Modal } from './Modal';
import { getGasCodeV7 } from '../lib/gasSync';
import { copyToClipboard, formatDateTimeID } from '../lib/format';
import type { GasConfig } from '../types';

interface CloudSyncModalProps {
  open: boolean;
  config: GasConfig;
  isAdmin: boolean;
  centralSource: 'env' | 'admin' | 'none';
  hasServerToken: boolean;
  pendingCount: number;
  syncing: boolean;
  pulling: boolean;
  onClose: () => void;
  onSaveUrl: (url: string) => Promise<void> | void;
  onSyncNow: (url: string, syncToken: string) => Promise<void>;
  onPullLive: (url: string, syncToken: string) => Promise<void>;
  onOpenLegacyImport?: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const CloudSyncModal: React.FC<CloudSyncModalProps> = ({
  open,
  config,
  isAdmin,
  centralSource,
  hasServerToken,
  pendingCount,
  syncing,
  pulling,
  onClose,
  onSaveUrl,
  onSyncNow,
  onPullLive,
  onOpenLegacyImport,
  onNotify,
}) => {
  const [url, setUrl] = useState(config.url);
  const [syncToken, setSyncToken] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [savingUrl, setSavingUrl] = useState(false);
  const gasCode = useMemo(() => getGasCodeV7(), []);

  React.useEffect(() => {
    if (open) setUrl(config.url);
  }, [open, config.url]);

  const isConnected = Boolean(config.url.trim());

  const isValidUrl = (val: string) => {
    try {
      const u = new URL(val.trim());
      return u.protocol === 'https:' && u.hostname === 'script.google.com' && u.pathname.endsWith('/exec');
    } catch {
      return false;
    }
  };

  const handleSave = async () => {
    if (!isAdmin) return;
    if (!isValidUrl(url)) {
      onNotify('URL wajib https://script.google.com/.../exec', 'error');
      return;
    }
    setSavingUrl(true);
    try {
      await onSaveUrl(url.trim());
    } finally {
      setSavingUrl(false);
    }
  };

  const handleClear = async () => {
    if (!isAdmin) return;
    setSavingUrl(true);
    try {
      await onSaveUrl('');
      setUrl('');
    } finally {
      setSavingUrl(false);
    }
  };

  const handleCopyCode = async () => {
    const ok = await copyToClipboard(gasCode);
    onNotify(ok ? 'Kode Code.gs v9.0 berhasil disalin.' : 'Gagal menyalin kode.', ok ? 'success' : 'error');
  };

  return (
    <Modal
      open={open}
      title="Sinkronisasi Cloud — Satu Akun Pusat"
      onClose={onClose}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        {/* Status Koneksi Akun Pusat */}
        <div
          className={`flex items-start gap-3 rounded-xl border p-3.5 text-xs leading-relaxed ${
            isConnected
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
              : 'border-amber-200 bg-amber-50 text-amber-950'
          }`}
        >
          {isConnected ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
          ) : (
            <Lock className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          )}
          <div className="space-y-1 min-w-0">
            <p className="font-bold">
              {isConnected
                ? 'Terhubung ke 1 Akun Pusat Google Drive & Spreadsheet'
                : 'Akun Pusat Google Drive & Spreadsheet Belum Diatur'}
            </p>
            <p className={isConnected ? 'text-emerald-900' : 'text-amber-900'}>
              {isConnected
                ? centralSource === 'env'
                  ? 'Seluruh pengguna & perangkat otomatis menyinkronkan data dan foto ke satu akun koperasi dari pengaturan awal server (Admin dapat menggantinya kapan saja di bawah).'
                  : 'Seluruh pengguna & perangkat otomatis menyinkronkan data dan foto ke satu akun pusat yang sudah dihubungkan Admin — tanpa perlu memasukkan URL lagi.'
                : isAdmin
                  ? 'Atur URL Web App Google Apps Script satu kali di bawah ini. Setelah disimpan, semua perangkat kasir dan petugas langsung tersambung ke satu akun yang sama.'
                  : 'Minta Admin mengatur koneksi Google Drive & Spreadsheet pusat satu kali. Setelah itu Anda cukup menekan Kirim Data.'}
            </p>
            {isConnected && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[11px] font-semibold">
                <span>
                  Sumber:{' '}
                  {centralSource === 'env'
                    ? 'Pengaturan Server'
                    : centralSource === 'admin'
                      ? 'Akun Pusat Admin'
                      : 'Tersinkron'}
                </span>
                <span>•</span>
                <span>{hasServerToken ? 'Token keamanan aktif di server' : 'Proxy server aktif'}</span>
              </div>
            )}
          </div>
        </div>

        {/* Ringkasan Antrean */}
        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
            <span className="text-[11px] text-slate-500 block">Antrean menunggu kirim</span>
            <strong className="text-sm font-extrabold tabular-nums text-slate-900">
              {pendingCount} item
            </strong>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
            <span className="text-[11px] text-slate-500 block">Sinkron terakhir perangkat ini</span>
            <strong className="text-xs font-bold text-slate-900">
              {formatDateTimeID(config.lastSync)}
            </strong>
          </div>
        </div>

        {/* Aksi Sinkron Satu Klik untuk Semua Pengguna */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={syncing || !isConnected}
            onClick={() => void onSyncNow(isAdmin ? url.trim() : '', syncToken.trim())}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-45"
          >
            <CloudUpload className="w-4 h-4" />
            {syncing ? 'Mengirim ke Akun Pusat...' : 'Kirim Data ke Akun Pusat'}
          </button>
          <button
            type="button"
            disabled={pulling || !isConnected}
            onClick={() => void onPullLive(isAdmin ? url.trim() : '', syncToken.trim())}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-45"
          >
            <RefreshCw className={`w-4 h-4 ${pulling ? 'animate-spin' : ''}`} />
            {pulling ? 'Menarik Data Pusat...' : 'Tarik Data Live dari Sheets'}
          </button>
        </div>

        {isAdmin && onOpenLegacyImport && (
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenLegacyImport();
            }}
            className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-950 hover:bg-amber-100 transition-colors"
          >
            <Sparkles className="w-4 h-4 text-red-700" />
            Import Data Lama (Excel / CSV / Gambar) dengan AI
          </button>
        )}

        {/* Pengaturan Koneksi — Khusus Admin */}
        {isAdmin ? (
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-red-700" />
                <h4 className="text-xs font-bold text-slate-900">
                  Pengaturan Akun Pusat Google (Khusus Admin)
                </h4>
              </div>
              {centralSource === 'env' && (
                <span className="text-[10px] font-bold text-slate-700 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md">
                  Default Server (dapat diubah)
                </span>
              )}
              {centralSource === 'admin' && (
                <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                  Diatur oleh Admin
                </span>
              )}
            </div>

            <div className="space-y-2.5">
              <div>
                <label htmlFor="gas-url-input" className="block text-xs font-semibold text-slate-700 mb-1">
                  URL Web App Google Apps Script (/exec) — Otomatis dipakai semua pengguna
                </label>
                <input
                  id="gas-url-input"
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="w-full min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
                />
              </div>

              {!hasServerToken && (
                <div>
                  <label htmlFor="gas-token-input" className="block text-xs font-semibold text-slate-700 mb-1">
                    Sync Token Manual (opsional — disarankan disimpan di Secrets server GAS_SYNC_TOKEN)
                  </label>
                  <input
                    id="gas-token-input"
                    type="password"
                    value={syncToken}
                    onChange={(e) => setSyncToken(e.target.value)}
                    placeholder="Kosongkan jika skrip Apps Script tanpa token"
                    autoComplete="off"
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={savingUrl}
                  onClick={() => void handleSave()}
                  className="min-h-[38px] rounded-lg bg-red-700 px-4 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-50"
                >
                  {savingUrl ? 'Menyimpan...' : 'Simpan & Aktifkan untuk Semua Pengguna'}
                </button>
                {isConnected && (
                  <button
                    type="button"
                    disabled={savingUrl}
                    onClick={() => void handleClear()}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Lepas Koneksi
                  </button>
                )}
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-2 text-[11px] text-slate-600">
              <p className="font-bold text-slate-800">Langkah setup 1x untuk satu akun koperasi:</p>
              <ol className="list-decimal list-inside space-y-1 leading-relaxed">
                <li>
                  Buka Google Sheets milik akun pusat koperasi → <strong>Ekstensi → Apps Script</strong>.
                </li>
                <li>
                  Tempel kode <strong>Code.gs v9.0</strong> di bawah, lalu <strong>Terapkan → Deployment baru → Aplikasi web</strong> (Jalankan sebagai: <strong>Saya</strong>, Akses: <strong>Siapa saja</strong>).
                </li>
                <li>
                  Salin URL <code className="font-mono">/exec</code> ke kolom di atas lalu simpan. Semua HP &amp; laptop petugas otomatis tersinkron ke akun tersebut.
                </li>
              </ol>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCode((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  {showCode ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  {showCode ? 'Sembunyikan Kode Code.gs' : 'Lihat Kode Code.gs v9.0'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyCode()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Salin Kode
                </button>
              </div>
              {showCode && (
                <textarea
                  readOnly
                  rows={8}
                  value={gasCode}
                  className="w-full rounded-xl border border-slate-200 bg-slate-900 p-3 font-mono text-[10px] leading-relaxed text-emerald-300"
                />
              )}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex items-center gap-2 text-xs text-slate-600">
            <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span>
              Koneksi akun pusat Google Drive & Spreadsheet dikelola oleh <strong>Admin</strong>. Seluruh foto KTP/KK, absensi, close shift, dan transaksi dari perangkat Anda otomatis terkirim ke satu akun koperasi yang sama.
            </span>
          </div>
        )}
      </div>
    </Modal>
  );
};
