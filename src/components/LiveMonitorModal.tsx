import React, { useState } from 'react';
import {
  Activity,
  Loader2,
  LogOut,
  MapPin,
  Radio,
  ShieldAlert,
  Smartphone,
  Users,
} from 'lucide-react';
import type { ActiveShift, AttendanceRecord, AuditLog, LoginLog } from '../types';
import type {
  LiveConnectionStatus,
  LiveOnlineUser,
  PublicAccountSession,
} from '../lib/liveSync';
import { formatDateTimeID, formatRp } from '../lib/format';
import { Modal } from './Modal';

interface LiveMonitorModalProps {
  open: boolean;
  onClose: () => void;
  liveStatus: LiveConnectionStatus;
  liveTimeLabel: string;
  onlineUsers: LiveOnlineUser[];
  activeShift: ActiveShift | null;
  activeSessions: PublicAccountSession[];
  auditLogs: AuditLog[];
  attendance: AttendanceRecord[];
  loginLogs: LoginLog[];
  onForceLogoutAccount: (
    accountKey: string,
    reason?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onForceCloseShift: (params: {
    reason?: string;
    fisik?: number;
  }) => Promise<{ ok: boolean; error?: string }>;
}

export const LiveMonitorModal: React.FC<LiveMonitorModalProps> = ({
  open,
  onClose,
  liveStatus,
  liveTimeLabel,
  onlineUsers,
  activeShift,
  activeSessions,
  auditLogs,
  attendance,
  loginLogs,
  onForceLogoutAccount,
  onForceCloseShift,
}) => {
  const [confirmLogoutKey, setConfirmLogoutKey] = useState<string | null>(null);
  const [logoutReason, setLogoutReason] = useState('');
  const [busyLogoutKey, setBusyLogoutKey] = useState<string | null>(null);

  const [showForceClose, setShowForceClose] = useState(false);
  const [closeReason, setCloseReason] = useState('');
  const [closeFisikInput, setCloseFisikInput] = useState('');
  const [busyForceClose, setBusyForceClose] = useState(false);

  const [actionError, setActionError] = useState('');

  const handleConfirmLogout = async (accountKey: string) => {
    setActionError('');
    setBusyLogoutKey(accountKey);
    try {
      const res = await onForceLogoutAccount(
        accountKey,
        logoutReason.trim() || undefined
      );
      if (!res.ok) {
        setActionError(res.error || 'Gagal mengeluarkan akun.');
        return;
      }
      setConfirmLogoutKey(null);
      setLogoutReason('');
    } finally {
      setBusyLogoutKey(null);
    }
  };

  const handleConfirmForceClose = async () => {
    setActionError('');
    setBusyForceClose(true);
    try {
      const trimmedFisik = closeFisikInput.trim();
      const parsedFisik =
        trimmedFisik !== '' && Number.isFinite(Number(trimmedFisik))
          ? Math.max(0, Number(trimmedFisik))
          : undefined;
      const res = await onForceCloseShift({
        reason: closeReason.trim() || undefined,
        fisik: parsedFisik,
      });
      if (!res.ok) {
        setActionError(res.error || 'Gagal menutup shift paksa.');
        return;
      }
      setShowForceClose(false);
      setCloseReason('');
      setCloseFisikInput('');
    } finally {
      setBusyForceClose(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Aktivitas, Sesi & Prioritas Admin"
      onClose={onClose}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 font-bold ${
              liveStatus === 'connected'
                ? 'text-emerald-700'
                : liveStatus === 'offline'
                  ? 'text-slate-600'
                  : 'text-amber-700'
            }`}
          >
            <Radio className="w-4 h-4" />
            {liveStatus === 'connected'
              ? `Terhubung Live (${onlineUsers.length} perangkat aktif)`
              : liveStatus === 'offline'
                ? 'Mode Offline (data tersinkron otomatis saat online)'
                : 'Menghubungkan saluran realtime...'}
          </span>
          <span className="text-slate-500 tabular-nums">
            Update terakhir: <strong className="text-slate-800">{liveTimeLabel}</strong>
          </span>
        </div>

        {actionError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
            {actionError}
          </div>
        )}

        {/* Active Shift Admin Priority Control */}
        {activeShift && (
          <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-3.5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <p className="text-xs font-bold text-amber-950 inline-flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 text-amber-700" />
                  Shift Aktif · Prioritas Admin
                </p>
                <p className="text-xs text-amber-900">
                  Petugas: <strong>{activeShift.openedBy}</strong> · Dibuka{' '}
                  {formatDateTimeID(activeShift.openedAt)} · Modal Awal{' '}
                  <strong>{formatRp(activeShift.modalAwal)}</strong>
                </p>
              </div>
              {!showForceClose && (
                <button
                  type="button"
                  onClick={() => {
                    setActionError('');
                    setShowForceClose(true);
                  }}
                  className="rounded-lg bg-red-800 px-3 py-2 text-xs font-semibold text-white hover:bg-red-900 shrink-0"
                >
                  Tutup Shift Paksa (Admin)
                </button>
              )}
            </div>

            {showForceClose && (
              <div className="rounded-lg border border-amber-200 bg-white p-3 space-y-2.5">
                <p className="text-xs text-slate-700 leading-relaxed">
                  Tutup shift <strong>{activeShift.openedBy}</strong> sekarang dan keluarkan
                  perangkatnya secara otomatis dari aplikasi.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-slate-600">
                      Alasan Penutupan (Opsional)
                    </span>
                    <input
                      type="text"
                      value={closeReason}
                      onChange={(e) => setCloseReason(e.target.value)}
                      placeholder="Contoh: Petugas lupa close shift / darurat"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-red-700 focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-slate-600">
                      Kas Fisik Laci (Opsional, kosong = sesuai sistem)
                    </span>
                    <input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      value={closeFisikInput}
                      onChange={(e) => setCloseFisikInput(e.target.value)}
                      placeholder="Otomatis hitung target kas"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 tabular-nums focus:border-red-700 focus:outline-none"
                    />
                  </label>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={busyForceClose}
                    onClick={() => {
                      setShowForceClose(false);
                      setCloseReason('');
                      setCloseFisikInput('');
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={busyForceClose}
                    onClick={() => void handleConfirmForceClose()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-red-800 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-900 disabled:opacity-50"
                  >
                    {busyForceClose && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Konfirmasi Tutup Shift Paksa
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Single-Device Account Sessions */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-slate-900 inline-flex items-center gap-1.5">
              <Smartphone className="w-3.5 h-3.5 text-red-700" />
              Akun Sedang Login (1 Akun = 1 Perangkat) · {activeSessions.length}
            </h4>
          </div>
          {activeSessions.length === 0 ? (
            <p className="text-xs text-slate-500 rounded-xl border border-slate-200 p-3">
              Tidak ada sesi akun yang sedang terkunci di perangkat saat ini.
            </p>
          ) : (
            <div className="space-y-2">
              {activeSessions.map((sess) => {
                const isConfirming = confirmLogoutKey === sess.accountKey;
                const isBusy = busyLogoutKey === sess.accountKey;
                return (
                  <div
                    key={sess.accountKey}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              sess.isOnline ? 'bg-emerald-600' : 'bg-slate-400'
                            }`}
                          />
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {sess.userName}
                          </p>
                          <span className="text-[11px] font-medium text-slate-500">
                            {sess.isOnline ? 'Online' : 'Offline'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600">
                          {sess.position} · {sess.shift} · {sess.deviceLabel} ({sess.deviceTag})
                        </p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          Login: {formatDateTimeID(sess.loggedInAt)}
                        </p>
                      </div>
                      {!isConfirming && (
                        <button
                          type="button"
                          onClick={() => {
                            setActionError('');
                            setConfirmLogoutKey(sess.accountKey);
                            setLogoutReason('');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 shrink-0"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          Keluarkan Akun
                        </button>
                      )}
                    </div>

                    {isConfirming && (
                      <div className="rounded-lg border border-red-200 bg-red-50/70 p-2.5 space-y-2">
                        <input
                          type="text"
                          value={logoutReason}
                          onChange={(e) => setLogoutReason(e.target.value)}
                          placeholder="Alasan pengeluaran akun (opsional)"
                          className="w-full rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-red-700 focus:outline-none"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setConfirmLogoutKey(null);
                              setLogoutReason('');
                            }}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleConfirmLogout(sess.accountKey)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-red-800 px-3 py-1 text-xs font-semibold text-white hover:bg-red-900 disabled:opacity-50"
                          >
                            {isBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                            Ya, Keluarkan
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Online Users */}
        <div className="space-y-2">
          <h4 className="text-xs font-bold text-slate-900 inline-flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-emerald-700" />
            Perangkat Terhubung Realtime ({onlineUsers.length})
          </h4>
          {onlineUsers.length === 0 ? (
            <p className="text-xs text-slate-500 rounded-xl border border-slate-200 p-3">
              Menunggu koneksi perangkat...
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {onlineUsers.map((u) => (
                <div
                  key={u.clientId}
                  className="rounded-xl border border-emerald-200/90 bg-emerald-50/40 px-3.5 py-2.5 flex items-center gap-2.5"
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-600 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">{u.userName}</p>
                    <p className="text-xs text-slate-600 truncate">
                      {u.position} · {u.shift}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {/* Live Attendance + Logins */}
          <div className="rounded-xl border border-slate-200/90 overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-slate-100 bg-slate-50/80 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900 inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-red-700" />
                Absensi &amp; Login Terbaru
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                {attendance.length} absen · {loginLogs.length} login
              </span>
            </div>
            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {attendance.slice(0, 6).map((a) => (
                <div key={a.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">{a.employeeName}</p>
                    <p className="text-xs text-slate-500 truncate">
                      {a.timestampText || formatDateTimeID(a.timestampISO)} · {a.location}
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-emerald-700 shrink-0">
                    {a.status}
                  </span>
                </div>
              ))}
              {attendance.length === 0 && (
                <p className="p-4 text-xs text-slate-500 text-center">Belum ada absensi tercatat.</p>
              )}
            </div>
          </div>

          {/* All User Activity Feed */}
          <div className="rounded-xl border border-slate-200/90 overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-slate-100 bg-slate-50/80 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900 inline-flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-slate-800" />
                Semua Aktivitas Live
              </span>
              <span className="text-xs text-slate-500 tabular-nums">{auditLogs.length} log</span>
            </div>
            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {auditLogs.slice(0, 20).map((a) => (
                <div key={a.id} className="px-3.5 py-2.5 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 truncate">{a.action}</span>
                    <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                      {formatDateTimeID(a.date)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 break-words">{a.detail}</p>
                  <p className="text-[11px] text-slate-500">
                    Oleh <strong>{a.userName || a.role}</strong>
                    {a.shiftLabel ? ` · ${a.shiftLabel}` : ''}
                  </p>
                </div>
              ))}
              {auditLogs.length === 0 && (
                <p className="p-4 text-xs text-slate-500 text-center">Belum ada aktivitas tercatat.</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
};
