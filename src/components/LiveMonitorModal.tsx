import React from 'react';
import { Activity, MapPin, Radio, Users } from 'lucide-react';
import type { AttendanceRecord, AuditLog, LoginLog } from '../types';
import type { LiveConnectionStatus, LiveOnlineUser } from '../lib/liveSync';
import { formatDateTimeID } from '../lib/format';
import { Modal } from './Modal';

interface LiveMonitorModalProps {
  open: boolean;
  onClose: () => void;
  liveStatus: LiveConnectionStatus;
  liveTimeLabel: string;
  onlineUsers: LiveOnlineUser[];
  auditLogs: AuditLog[];
  attendance: AttendanceRecord[];
  loginLogs: LoginLog[];
}

export const LiveMonitorModal: React.FC<LiveMonitorModalProps> = ({
  open,
  onClose,
  liveStatus,
  liveTimeLabel,
  onlineUsers,
  auditLogs,
  attendance,
  loginLogs,
}) => {
  return (
    <Modal
      open={open}
      title="Aktivitas & Kehadiran Realtime"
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

        {/* Online Users */}
        <div className="space-y-2">
          <h4 className="text-xs font-bold text-slate-900 inline-flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-emerald-700" />
            Pengguna Aktif Sekarang ({onlineUsers.length})
          </h4>
          {onlineUsers.length === 0 ? (
            <p className="text-xs text-slate-500 rounded-xl border border-slate-200 p-3">
              Menunggu koneksi perangkat...
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {onlineUsers.map((u) => (
                <div
                  key={u.clientId}
                  className="rounded-xl border border-emerald-200 bg-emerald-50/50 px-3 py-2 flex items-center gap-2.5"
                >
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">{u.userName}</p>
                    <p className="text-[11px] text-slate-600 truncate">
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
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900 inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-red-700" />
                Absensi &amp; Login Terbaru
              </span>
              <span className="text-[11px] text-slate-500 tabular-nums">
                {attendance.length} absen · {loginLogs.length} login
              </span>
            </div>
            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {attendance.slice(0, 6).map((a) => (
                <div key={a.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">{a.employeeName}</p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {a.timestampText || formatDateTimeID(a.timestampISO)} · {a.location}
                    </p>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-700 shrink-0">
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
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900 inline-flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-slate-800" />
                Semua Aktivitas Live
              </span>
              <span className="text-[11px] text-slate-500 tabular-nums">{auditLogs.length} log</span>
            </div>
            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {auditLogs.slice(0, 20).map((a) => (
                <div key={a.id} className="px-3.5 py-2.5 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 truncate">{a.action}</span>
                    <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
                      {formatDateTimeID(a.date)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 break-words">{a.detail}</p>
                  <p className="text-[10px] text-slate-500">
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
