import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  CloudUpload,
  Download,
  FileSpreadsheet,
  FolderArchive,
  MapPin,
  Package,
  PlayCircle,
  Radio,
  StickyNote,
  StopCircle,
  Users,
} from 'lucide-react';
import type { AppState, AuditLog, TabId } from '../types';
import type { LiveConnectionStatus, LiveOnlineUser } from '../lib/liveSync';
import { formatDateTimeID, formatRp, isSafeHttpUrl, safeNum } from '../lib/format';
import { countPendingSync } from '../lib/gasSync';
import {
  computeEmployeeDailySyncStatus,
  formatFullDateId,
  getShiftRule,
  getWibDateKey,
} from '../lib/schedule';

interface DashboardViewProps {
  state: AppState;
  isAdmin?: boolean;
  allowedTabs?: TabId[];
  positionLabel?: string;
  liveStatus?: LiveConnectionStatus;
  onlineUsers?: LiveOnlineUser[];
  onNavigate: (tab: TabId) => void;
  onOpenSchedule?: () => void;
  onOpenRequests?: () => void;
  onOpenCloudSync: () => void;
  onOpenPhoto?: (src: string, title: string) => void;
  onExportExcel: () => void;
  onExportZip: () => void;
  onExportJson: () => void;
}

type LiveActivityFilter =
  | 'semua'
  | 'absensi'
  | 'pos'
  | 'subsidi'
  | 'gudang'
  | 'sarpras'
  | 'kendaraan'
  | 'shift'
  | 'simpin';

function matchesLiveFilter(a: AuditLog, filter: LiveActivityFilter): boolean {
  if (filter === 'semua') return true;
  const hay = `${a.action} ${a.refId} ${a.detail}`.toLowerCase();
  switch (filter) {
    case 'absensi':
      return hay.includes('absen') || hay.includes('hadir') || hay.includes('att');
    case 'pos':
      return hay.includes('pos') || hay.includes('trx') || hay.includes('checkout');
    case 'subsidi':
      return hay.includes('subsidi') || hay.includes('sub') || hay.includes('lpg') || hay.includes('pupuk');
    case 'gudang':
      return hay.includes('gudang') || hay.includes('stok') || hay.includes('log');
    case 'sarpras':
      return hay.includes('sarpras') || hay.includes('srp') || hay.includes('inspeksi');
    case 'kendaraan':
      return (
        hay.includes('kendaraan') ||
        hay.includes('bbm') ||
        hay.includes('servis') ||
        hay.includes('perawatan') ||
        hay.includes('knd-') ||
        hay.includes('vlog')
      );
    case 'simpin':
      return hay.includes('simpanan') || hay.includes('pinjaman') || hay.includes('smp') || hay.includes('ln');
    case 'shift':
      return (
        hay.includes('shift') ||
        hay.includes('login') ||
        hay.includes('logout') ||
        hay.includes('admin') ||
        hay.includes('arsip')
      );
    default:
      return true;
  }
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  state,
  isAdmin = false,
  allowedTabs = ['dashboard'],
  positionLabel = '',
  liveStatus = 'connected',
  onlineUsers = [],
  onNavigate,
  onOpenSchedule,
  onOpenRequests,
  onOpenCloudSync,
  onOpenPhoto,
  onExportExcel,
  onExportZip,
  onExportJson,
}) => {
  const [activityFilter, setActivityFilter] = useState<LiveActivityFilter>('semua');
  const todayWibKey = getWibDateKey();
  const pendingAdminRequestsCount = (state.adminRequests || []).filter(
    (r) => r.status === 'Menunggu Admin'
  ).length;

  const tabSet = useMemo(() => new Set<TabId>(allowedTabs), [allowedTabs]);
  const canShift = isAdmin || tabSet.has('open-shift') || tabSet.has('close-shift');
  const canPos = isAdmin || tabSet.has('pos');
  const canSubsidi = isAdmin || tabSet.has('subsidi');
  const canGudang = isAdmin || tabSet.has('gudang');
  const canSarpras = isAdmin || tabSet.has('sarpras');
  const canKendaraan = isAdmin || tabSet.has('kendaraan');
  const canSimpin = isAdmin || tabSet.has('simpan-pinjam');
  const canKas = isAdmin || tabSet.has('keuangan');
  const canLaporan = isAdmin || tabSet.has('laporan');

  const totalOmzet = state.transactions.reduce((sum, t) => sum + safeNum(t.total), 0);
  const lowStockCount = state.products.filter((p) => safeNum(p.stock) <= safeNum(p.minStock)).length;
  const inTransitTotal = state.products.reduce((sum, p) => sum + safeNum(p.inTransit), 0);
  const pendingSync = countPendingSync(state);
  const activeShift = state.activeShift;
  const openShiftNote = (activeShift?.catatanPenting || activeShift?.catatan || '').trim();
  const lastCloseWithNote = state.shifts.find((s) => Boolean((s.catatanPenting || '').trim()));

  const filteredActivities = useMemo(
    () => (isAdmin ? state.auditLogs.filter((a) => matchesLiveFilter(a, activityFilter)).slice(0, 20) : []),
    [isAdmin, state.auditLogs, activityFilter]
  );

  const todayScheduleRoster = useMemo(
    () =>
      (state.employees || [])
        .filter((e) => e.active !== false)
        .map((emp) =>
          computeEmployeeDailySyncStatus(emp, todayWibKey, state.attendance, state.loginLogs)
        ),
    [state.employees, todayWibKey, state.attendance, state.loginLogs]
  );
  const scheduledMasukList = todayScheduleRoster.filter((r) => r.schedule.status === 'Masuk');
  const scheduledOffList = todayScheduleRoster.filter((r) => r.schedule.status === 'Off');

  const [showEasyGuide, setShowEasyGuide] = useState<boolean>(!isAdmin);
  const lowStockItems = useMemo(
    () => state.products.filter((p) => safeNum(p.stock) <= safeNum(p.minStock)).slice(0, 5),
    [state.products]
  );
  const lastClosedShift = state.shifts[0] || null;
  const todayMorningHandover = useMemo(
    () =>
      state.shifts.find(
        (s) =>
          s.closeType === 'handover' &&
          Boolean(s.date) &&
          getWibDateKey(s.date) === todayWibKey
      ) || null,
    [state.shifts, todayWibKey]
  );
  const activeLoginTodayMasuk = useMemo(() => {
    const loginName = (state.activeLogin?.name || '').trim().toLowerCase();
    if (!loginName) return false;
    return state.attendance.some(
      (a) =>
        a.employeeName.trim().toLowerCase() === loginName &&
        (a.status === 'Masuk' || a.status === 'Hadir') &&
        Boolean(a.timestampISO) &&
        getWibDateKey(a.timestampISO) === todayWibKey
    );
  }, [state.activeLogin?.name, state.attendance, todayWibKey]);
  const activeLoginHasActivity = useMemo(() => {
    const loginName = (state.activeLogin?.name || '').trim().toLowerCase();
    if (!loginName) return false;
    return (
      state.transactions.some((t) => (t.cashier || '').trim().toLowerCase() === loginName) ||
      state.auditLogs.some(
        (a) =>
          (a.userName || '').trim().toLowerCase() === loginName &&
          Boolean(a.date) &&
          getWibDateKey(a.date) === todayWibKey &&
          !a.action.toLowerCase().includes('login')
      )
    );
  }, [state.activeLogin?.name, state.auditLogs, state.transactions, todayWibKey]);

  const adminAnomalies = useMemo(() => {
    if (!isAdmin) return [] as Array<{ id: string; level: 'high' | 'medium'; title: string; detail: string; actionLabel?: string; onAction?: () => void }>;
    const items: Array<{ id: string; level: 'high' | 'medium'; title: string; detail: string; actionLabel?: string; onAction?: () => void }> = [];
    const nowMs = Date.now();

    if (activeShift?.openedAt) {
      const openHours = (nowMs - new Date(activeShift.openedAt).getTime()) / (60 * 60 * 1000);
      if (Number.isFinite(openHours) && openHours >= 10) {
        items.push({
          id: 'shift-too-long',
          level: 'high',
          title: `Shift terbuka terlalu lama (${Math.floor(openHours)} jam)`,
          detail: `Shift milik ${activeShift.openedBy} belum ditutup sejak ${formatDateTimeID(activeShift.openedAt)}.`,
          actionLabel: 'Periksa Shift',
          onAction: () => onNavigate('close-shift'),
        });
      }
    }

    if (
      lastClosedShift &&
      lastClosedShift.closeType !== 'handover' &&
      Math.abs(safeNum(lastClosedShift.diff)) >= 10000
    ) {
      items.push({
        id: 'shift-cash-diff',
        level: 'high',
        title: `Selisih kas besar pada tutup shift terakhir (${formatRp(lastClosedShift.diff)})`,
        detail: `${lastClosedShift.cashier} · ${formatDateTimeID(lastClosedShift.date)}`,
        actionLabel: 'Lihat Keuangan',
        onAction: () => onNavigate('keuangan'),
      });
    }

    const pendingUnlockReqs = (state.adminRequests || []).filter(
      (r) => r.status === 'Menunggu Admin' && r.actionKind === 'keluarkan_akun'
    );
    if (pendingUnlockReqs.length > 0) {
      items.push({
        id: 'unlock-requests',
        level: 'high',
        title: `${pendingUnlockReqs.length} permintaan keluarkan akun menunggu Admin`,
        detail: pendingUnlockReqs.map((r) => r.targetEmployeeName).join(', '),
        actionLabel: 'Tindak Lanjuti',
        onAction: () => (onOpenRequests ? onOpenRequests() : onNavigate('absensi')),
      });
    }

    const overdueCheckOuts = todayScheduleRoster.filter((row) => {
      if (row.presence !== 'masuk_hadir') return false;
      const lastMasuk = state.attendance.find(
        (a) =>
          a.employeeName.trim().toLowerCase() === row.employee.name.trim().toLowerCase() &&
          (a.status === 'Masuk' || a.status === 'Hadir') &&
          Boolean(a.timestampISO) &&
          getWibDateKey(a.timestampISO) === todayWibKey
      );
      if (!lastMasuk?.timestampISO) return false;
      const hrs = (nowMs - new Date(lastMasuk.timestampISO).getTime()) / (60 * 60 * 1000);
      return Number.isFinite(hrs) && hrs >= 10;
    });
    if (overdueCheckOuts.length > 0) {
      items.push({
        id: 'overdue-checkout',
        level: 'medium',
        title: `${overdueCheckOuts.length} karyawan belum Absen Pulang (>10 jam)`,
        detail: overdueCheckOuts.map((r) => r.employee.name).join(', '),
        actionLabel: 'Cek Absensi',
        onAction: () => onNavigate('absensi'),
      });
    }

    return items;
  }, [activeShift, isAdmin, lastClosedShift, onNavigate, onOpenRequests, state.adminRequests, state.attendance, todayScheduleRoster, todayWibKey]);

  const stats: Array<{
    label: string;
    value: string;
    hint: string;
    tone: string;
    onClick?: () => void;
  }> = [];

  if (canPos || canKas) {
    stats.push({
      label: 'Kas Retail (POS)',
      value: formatRp(state.cashBooks.retail),
      hint: `Omzet tercatat ${formatRp(totalOmzet)}`,
      tone: 'text-emerald-700',
      onClick: canPos ? () => onNavigate('pos') : undefined,
    });
  }
  if (canSimpin || canKas) {
    stats.push({
      label: 'Kas Simpan Pinjam',
      value: formatRp(state.cashBooks.simpin),
      hint: `${state.members.length} anggota aktif`,
      tone: 'text-blue-700',
      onClick: canSimpin ? () => onNavigate('simpan-pinjam') : undefined,
    });
  }
  if (canSubsidi || canKas) {
    stats.push({
      label: 'Kas Subsidi',
      value: formatRp(state.cashBooks.subsidi),
      hint: `${state.subsidyRecords.length} penyaluran`,
      tone: 'text-red-700',
      onClick: canSubsidi ? () => onNavigate('subsidi') : undefined,
    });
  }
  if (canGudang) {
    stats.push({
      label: 'Gudang & In-Transit',
      value: `${lowStockCount} menipis`,
      hint: `${inTransitTotal} unit dalam pengiriman`,
      tone: lowStockCount > 0 ? 'text-amber-700' : 'text-slate-900',
      onClick: () => onNavigate('gudang'),
    });
  }
  if (canSarpras && !isAdmin) {
    const sarprasNeedCheck = state.sarpras.filter((s) => s.kondisi !== 'Baik').length;
    stats.push({
      label: 'Sarana & Prasarana',
      value: `${state.sarpras.length} aset`,
      hint: sarprasNeedCheck > 0 ? `${sarprasNeedCheck} perlu perhatian` : 'Semua aset kondisi baik',
      tone: sarprasNeedCheck > 0 ? 'text-amber-700' : 'text-emerald-700',
      onClick: () => onNavigate('sarpras'),
    });
  }
  if (canKendaraan && !isAdmin) {
    const vehicles = state.vehicles || [];
    const vehicleLogs = state.vehicleLogs || [];
    const dueServiceCount = vehicles.filter(
      (v) =>
        v.status === 'Servis / Perawatan' ||
        v.status === 'Rusak' ||
        (v.servisBerikutnyaKm && safeNum(v.odometerKm) >= safeNum(v.servisBerikutnyaKm))
    ).length;
    stats.push({
      label: 'Armada & Kendaraan',
      value: `${vehicles.length} unit`,
      hint:
        dueServiceCount > 0
          ? `${dueServiceCount} perlu servis · ${vehicleLogs.length} log BBM/servis`
          : `${vehicleLogs.length} catatan BBM & perawatan`,
      tone: dueServiceCount > 0 ? 'text-amber-700' : 'text-emerald-700',
      onClick: () => onNavigate('kendaraan'),
    });
  }
  if (canLaporan) {
    stats.push({
      label: 'Arsip Laporan',
      value: `${state.reportArchives.length} arsip`,
      hint: 'Mingguan · Bulanan · Tahunan',
      tone: 'text-slate-900',
      onClick: () => onNavigate('laporan'),
    });
  }
  if (isAdmin) {
    stats.push({
      label: 'Antrean Cloud Sync',
      value: `${pendingSync} pending`,
      hint: pendingSync > 0 ? 'Klik untuk kirim sekarang' : 'Semua data tersinkron',
      tone: pendingSync > 0 ? 'text-amber-700' : 'text-emerald-700',
      onClick: onOpenCloudSync,
    });
  }

  const shortcutCandidates: ReadonlyArray<{ id: TabId; label: string }> = [
    { id: 'pos', label: 'Sistem POS' },
    { id: 'subsidi', label: 'Distribusi Subsidi' },
    { id: 'gudang', label: 'Gudang (FEFO)' },
    { id: 'sarpras', label: 'Sarpras' },
    { id: 'kendaraan', label: 'Kendaraan & BBM' },
    { id: 'simpan-pinjam', label: 'Simpan Pinjam' },
    { id: 'absensi', label: isAdmin ? 'Absensi & Jadwal' : 'Jadwal & Request' },
    { id: 'keuangan', label: 'Buku Kas' },
    { id: 'laporan', label: 'Laporan' },
  ];
  const quickShortcuts = shortcutCandidates.filter((item) => tabSet.has(item.id));

  return (
    <div className="space-y-6">
      {!isAdmin && quickShortcuts.length > 0 && (
        <section className="rounded-2xl border border-slate-200/90 bg-white px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3.5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Akses Cepat {positionLabel || 'Petugas'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Menu disiapkan khusus sesuai tugas dan wewenang posisi Anda.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {quickShortcuts.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 hover:border-slate-300 transition-colors whitespace-nowrap"
              >
                {item.label}
                <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Panduan Harian Sederhana (Mode Mudah untuk karyawan baru/gaptek) */}
      <section className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden">
        <button
          type="button"
          onClick={() => setShowEasyGuide((v) => !v)}
          className="w-full px-5 py-3.5 sm:px-6 flex items-center justify-between gap-3 text-left hover:bg-slate-50/70 transition-colors"
        >
          <div className="flex items-center gap-2 min-w-0">
            <ClipboardList className="w-4 h-4 text-emerald-700 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900 truncate">
              Panduan Harian (Mode Mudah)
            </h3>
            <span className="hidden sm:inline text-xs text-slate-500">
              · Ikuti langkah 1 sampai 5 agar tidak salah urutan
            </span>
          </div>
          <span className="text-xs font-semibold text-slate-600 shrink-0">
            {showEasyGuide ? 'Sembunyikan' : 'Tampilkan'}
          </span>
        </button>
        {showEasyGuide && (
          <div className="px-5 pb-4 sm:px-6 pt-1 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {[
              {
                step: 1,
                title: 'Absen Masuk',
                desc: activeLoginTodayMasuk ? 'Sudah tercatat hari ini' : 'Dilakukan saat login',
                done: activeLoginTodayMasuk,
                onClick: undefined,
              },
              {
                step: 2,
                title: 'Buka Shift',
                desc: activeShift ? `Aktif: ${activeShift.openedBy}` : 'Catat modal awal kas',
                done: Boolean(activeShift),
                onClick: canShift ? () => onNavigate('open-shift') : undefined,
              },
              {
                step: 3,
                title: 'Tugas / Kasir',
                desc: activeLoginHasActivity ? 'Aktivitas hari ini berjalan' : 'POS, gudang, atau lainnya',
                done: activeLoginHasActivity,
                onClick: canPos ? () => onNavigate('pos') : canGudang ? () => onNavigate('gudang') : undefined,
              },
              {
                step: 4,
                title: 'Tutup Shift',
                desc: activeShift ? 'Wajib sebelum pulang' : 'Siap / sudah selesai',
                done: !activeShift && Boolean(lastClosedShift),
                onClick: canShift ? () => onNavigate('close-shift') : undefined,
              },
              {
                step: 5,
                title: 'Absen Pulang',
                desc: 'Pilih Absen Pulang di portal',
                done: false,
                onClick: undefined,
              },
            ].map((item) => {
              const cardInner = (
                <div className="flex items-start gap-2.5">
                  <div
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                      item.done
                        ? 'bg-emerald-700 text-white'
                        : 'bg-slate-100 text-slate-700 border border-slate-200'
                    }`}
                  >
                    {item.done ? <CheckCircle2 className="w-3.5 h-3.5" /> : item.step}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 truncate">{item.title}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">{item.desc}</p>
                  </div>
                </div>
              );
              if (item.onClick) {
                return (
                  <button
                    key={item.step}
                    type="button"
                    onClick={item.onClick}
                    className={`text-left rounded-xl border p-3 transition-colors hover:bg-slate-50 ${
                      item.done
                        ? 'border-emerald-200 bg-emerald-50/40'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    {cardInner}
                  </button>
                );
              }
              return (
                <div
                  key={item.step}
                  className={`rounded-xl border p-3 ${
                    item.done
                      ? 'border-emerald-200 bg-emerald-50/40'
                      : 'border-slate-200 bg-slate-50/40'
                  }`}
                >
                  {cardInner}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Peringatan Anomali Otomatis (Khusus Admin / Manager) */}
      {isAdmin && adminAnomalies.length > 0 && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50/70 overflow-hidden">
          <div className="px-5 py-3 sm:px-6 border-b border-amber-200/80 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-800 shrink-0" />
            <h3 className="text-sm font-semibold text-amber-950">
              Peringatan Anomali Otomatis ({adminAnomalies.length})
            </h3>
          </div>
          <div className="divide-y divide-amber-200/70">
            {adminAnomalies.map((an) => (
              <div
                key={an.id}
                className="px-5 py-3 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div className="min-w-0">
                  <p
                    className={`text-xs font-bold ${
                      an.level === 'high' ? 'text-red-800' : 'text-amber-900'
                    }`}
                  >
                    {an.title}
                  </p>
                  <p className="text-xs text-amber-900/90 mt-0.5 break-words">{an.detail}</p>
                </div>
                {an.actionLabel && an.onAction && (
                  <button
                    type="button"
                    onClick={an.onAction}
                    className="min-h-[34px] rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0"
                  >
                    {an.actionLabel}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Ringkasan Serah Terima Shift & Stok Menipis */}
      {(canShift || canGudang) && (
        <section className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden">
          <div className="px-5 py-3.5 sm:px-6 border-b border-slate-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Package className="w-4 h-4 text-slate-500 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900">
                Ringkasan Serah Terima Shift
              </h3>
            </div>
            {canGudang && lowStockCount > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('gudang')}
                className="text-xs font-semibold text-amber-800 hover:text-amber-900 whitespace-nowrap"
              >
                Cek {lowStockCount} barang menipis
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-100 text-xs">
            <div className="px-5 py-3.5 sm:px-6 space-y-2">
              <p className="font-semibold text-slate-800">Status Kas &amp; Shift Terakhir</p>
              {todayMorningHandover && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-2.5 space-y-1">
                  <p className="font-semibold text-blue-900">
                    Serah Terima Shift Pagi Hari Ini (oleh {todayMorningHandover.cashier})
                  </p>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] text-blue-950 tabular-nums">
                    <span>Uang Fisik: <strong>{formatRp(todayMorningHandover.fisik)}</strong></span>
                    <span>Tunai: <strong>{formatRp(todayMorningHandover.tunai)}</strong></span>
                    <span>QRIS: <strong>{formatRp(todayMorningHandover.totalQrisStruk)}</strong></span>
                    <span>Transfer: <strong>{formatRp(todayMorningHandover.nominalTransfer)}</strong></span>
                  </div>
                  {todayMorningHandover.catatanPenting && (
                    <p className="text-[11px] text-blue-900 leading-snug pt-0.5">
                      Catatan: {todayMorningHandover.catatanPenting}
                    </p>
                  )}
                </div>
              )}
              {lastClosedShift ? (
                lastClosedShift.closeType === 'handover' ? (
                  <>
                    <p className="text-slate-700 tabular-nums">
                      Serah terima manual · Fisik laci: <strong>{formatRp(lastClosedShift.fisik)}</strong>
                    </p>
                    <p className="text-slate-500">
                      Oleh {lastClosedShift.cashier} · {formatDateTimeID(lastClosedShift.date)}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-slate-700 tabular-nums">
                      Fisik terakhir: <strong>{formatRp(lastClosedShift.fisik)}</strong> · Selisih:{' '}
                      <strong
                        className={
                          safeNum(lastClosedShift.diff) === 0
                            ? 'text-emerald-700'
                            : 'text-red-700'
                        }
                      >
                        {formatRp(lastClosedShift.diff)}
                      </strong>
                    </p>
                    <p className="text-slate-500">
                      Oleh {lastClosedShift.cashier} · {formatDateTimeID(lastClosedShift.date)}
                    </p>
                  </>
                )
              ) : (
                <p className="text-slate-400">Belum ada tutup shift sebelumnya tercatat.</p>
              )}
            </div>
            <div className="px-5 py-3.5 sm:px-6 space-y-1.5">
              <p className="font-semibold text-slate-800">
                Stok Menipis ({lowStockCount})
              </p>
              {lowStockItems.length === 0 ? (
                <p className="text-emerald-700 font-medium">Semua stok barang di atas batas minimum.</p>
              ) : (
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-slate-700">
                  {lowStockItems.map((p) => (
                    <span key={p.id} className="tabular-nums">
                      <strong>{p.name}</strong>: {p.stock} {p.unit}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Status Shift & Quick Open/Close Shift Menus */}
      {canShift && (
      <section className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden">
        <div className="px-5 py-4 sm:px-6 flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100">
          <div className="flex items-start gap-3.5 min-w-0">
            {activeShift?.selfiePhoto ? (
              <button
                type="button"
                onClick={() =>
                  onOpenPhoto?.(
                    activeShift.selfiePhoto || '',
                    `OpenShift_${activeShift.openedBy}`
                  )
                }
                className="w-12 h-12 rounded-xl overflow-hidden border border-slate-200 bg-white shrink-0 hover:opacity-90 transition-opacity"
                title="Lihat foto selfie Open Shift"
              >
                <img
                  src={activeShift.selfiePhoto}
                  alt={`Selfie Open Shift ${activeShift.openedBy}`}
                  className="w-full h-full object-cover"
                />
              </button>
            ) : activeShift?.selfieDriveUrl && isSafeHttpUrl(activeShift.selfieDriveUrl) ? (
              <a
                href={activeShift.selfieDriveUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-12 h-12 rounded-xl border border-slate-200 bg-slate-50 text-blue-700 text-xs font-semibold flex items-center justify-center shrink-0 text-center leading-tight hover:bg-slate-100"
              >
                Drive
              </a>
            ) : (
              <div
                className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${
                  activeShift
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-amber-200 bg-amber-50 text-amber-700'
                }`}
              >
                {activeShift ? <PlayCircle className="w-5 h-5" /> : <StopCircle className="w-5 h-5" />}
              </div>
            )}
            <div className="min-w-0">
              <p
                className={`text-xs font-semibold ${
                  activeShift ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {activeShift ? 'Shift Sedang Aktif (Open)' : 'Belum Ada Shift Dibuka'}
              </p>
              {activeShift ? (
                <p className="text-xs sm:text-[13px] text-slate-600 mt-0.5 leading-relaxed">
                  Dibuka oleh <strong className="text-slate-900">{activeShift.openedBy}</strong> ·{' '}
                  {formatDateTimeID(activeShift.openedAt)} · Modal awal{' '}
                  <strong className="text-slate-900 tabular-nums">{formatRp(activeShift.modalAwal)}</strong>
                </p>
              ) : (
                <p className="text-xs sm:text-[13px] text-slate-600 mt-0.5 leading-relaxed">
                  Pilih <strong className="text-slate-800">Open Shift</strong> untuk memasukkan modal awal kas laci dan catatan pembukaan.
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('open-shift')}
              className={`inline-flex items-center gap-1.5 min-h-[40px] rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                !activeShift
                  ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <PlayCircle className="w-4 h-4" />
              Open Shift
            </button>
            <button
              type="button"
              onClick={() => onNavigate('close-shift')}
              className={`inline-flex items-center gap-1.5 min-h-[40px] rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeShift
                  ? 'bg-red-800 text-white hover:bg-red-900'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <StopCircle className="w-4 h-4" />
              Close Shift
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-100 bg-slate-50/40">
          <div className="px-5 py-3.5 sm:px-6 text-xs space-y-1">
            <p className="font-semibold text-slate-800 inline-flex items-center gap-1.5">
              <StickyNote className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              Catatan Penting Open Shift
            </p>
            {openShiftNote ? (
              <p className="text-slate-700 whitespace-pre-wrap leading-relaxed">{openShiftNote}</p>
            ) : (
              <p className="text-slate-400">
                {activeShift
                  ? 'Belum ada catatan penting pada shift aktif.'
                  : 'Shift belum dibuka.'}
              </p>
            )}
          </div>

          <div className="px-5 py-3.5 sm:px-6 text-xs space-y-1">
            <p className="font-semibold text-slate-800 inline-flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              Catatan Penting Close Shift Terakhir
            </p>
            {lastCloseWithNote ? (
              <>
                <p className="text-slate-700 whitespace-pre-wrap leading-relaxed">
                  {lastCloseWithNote.catatanPenting}
                </p>
                <p className="text-xs text-slate-500">
                  Oleh <strong className="text-slate-700">{lastCloseWithNote.cashier}</strong> ·{' '}
                  {formatDateTimeID(lastCloseWithNote.date)}
                </p>
              </>
            ) : (
              <p className="text-slate-400">Belum ada catatan penting dari close shift sebelumnya.</p>
            )}
          </div>
        </div>
      </section>
      )}

      {/* Ringkasan KPI Utama */}
      {stats.length > 0 && (
      <section className={`grid grid-cols-2 ${stats.length >= 4 ? 'lg:grid-cols-4' : stats.length >= 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'} gap-4`}>
        {stats.map((st) => {
          const isAlert = st.tone.includes('amber') || st.tone.includes('red');
          const inner = (
            <>
              <p className="text-xs font-medium text-slate-500">{st.label}</p>
              <p
                className={`mt-2 text-lg sm:text-xl font-bold tabular-nums tracking-tight ${
                  isAlert ? st.tone : 'text-slate-900'
                }`}
              >
                {st.value}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums truncate">{st.hint}</p>
            </>
          );
          if (st.onClick) {
            return (
              <button
                key={st.label}
                type="button"
                onClick={st.onClick}
                className="text-left rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 hover:border-slate-300 hover:bg-slate-50/40 transition-colors"
              >
                {inner}
              </button>
            );
          }
          return (
            <div key={st.label} className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5">
              {inner}
            </div>
          );
        })}
      </section>
      )}

      {/* Jadwal Karyawan Hari Ini (Masuk / Off Tersinkron Otomatis) */}
      {todayScheduleRoster.length > 0 && (
        <section className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden">
          <div className="px-5 py-3.5 sm:px-6 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <CalendarClock className="w-4 h-4 text-slate-500 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900 truncate">
                Jadwal Karyawan Hari Ini
              </h3>
              <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
                · {scheduledMasukList.length} Masuk · {scheduledOffList.length} Off
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <span className="hidden sm:inline text-xs text-slate-500">
                {formatFullDateId(todayWibKey)}
              </span>
              {onOpenRequests && (isAdmin ? pendingAdminRequestsCount > 0 : true) && (
                <button
                  type="button"
                  onClick={onOpenRequests}
                  className={`inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap ${
                    pendingAdminRequestsCount > 0
                      ? 'text-amber-700 hover:text-amber-800'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {isAdmin && pendingAdminRequestsCount > 0
                    ? `${pendingAdminRequestsCount} request menunggu`
                    : 'Request Admin'}
                </button>
              )}
              <button
                type="button"
                onClick={() => (onOpenSchedule ? onOpenSchedule() : onNavigate('absensi'))}
                className="inline-flex items-center gap-1 text-xs font-semibold text-red-800 hover:text-red-900 whitespace-nowrap"
              >
                {isAdmin ? 'Atur Jadwal' : 'Lihat Jadwal'}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-100">
            <div>
              <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-100">
                <p className="text-xs font-semibold text-slate-700">
                  Jadwal Masuk ({scheduledMasukList.length})
                </p>
              </div>
              {scheduledMasukList.length === 0 ? (
                <p className="p-5 text-xs text-slate-400">Tidak ada karyawan dijadwalkan masuk hari ini.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {scheduledMasukList.map((item) => {
                    const isPresent =
                      item.presence === 'masuk_hadir' || item.presence === 'masuk_pulang';
                    const rule = getShiftRule(item.schedule.shift);
                    return (
                      <div
                        key={item.employee.id}
                        className="flex items-center justify-between gap-3 px-5 py-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 truncate">
                            {item.employee.name}{' '}
                            <span className="font-normal text-slate-500">· {item.employee.role}</span>
                          </p>
                          <p className="text-xs text-slate-500 truncate tabular-nums mt-0.5">
                            {rule.shortLabel} WIB
                            {isAdmin && item.lastTimestampText ? ` · ${item.lastTimestampText}` : ''}
                          </p>
                        </div>
                        {isAdmin ? (
                          <span
                            className={`text-xs font-semibold shrink-0 ${
                              isPresent
                                ? 'text-emerald-700'
                                : item.presence === 'izin_sakit'
                                  ? 'text-amber-700'
                                  : 'text-slate-500'
                            }`}
                          >
                            {item.presence === 'masuk_pulang'
                              ? 'Pulang'
                              : isPresent
                                ? 'Hadir'
                                : item.presence === 'izin_sakit'
                                  ? 'Izin'
                                  : 'Belum Absen'}
                          </span>
                        ) : (
                          <span className="text-xs font-medium text-emerald-700 shrink-0 tabular-nums">
                            Masuk
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-100">
                <p className="text-xs font-semibold text-slate-600">
                  Off / Libur ({scheduledOffList.length})
                </p>
              </div>
              {scheduledOffList.length === 0 ? (
                <p className="p-5 text-xs text-slate-400">Semua karyawan masuk pada hari ini.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {scheduledOffList.map((item) => (
                    <div
                      key={item.employee.id}
                      className="flex items-center justify-between gap-3 px-5 py-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">
                          {item.employee.name}{' '}
                          <span className="font-normal text-slate-500">· {item.employee.role}</span>
                        </p>
                        <p className="text-xs text-slate-500 truncate mt-0.5">
                          {item.schedule.note ||
                            (item.schedule.source === 'override'
                              ? 'Libur khusus'
                              : 'Libur rutin mingguan')}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-medium shrink-0 ${
                          isAdmin && item.presence === 'masuk_luar_jadwal'
                            ? 'text-blue-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {isAdmin && item.presence === 'masuk_luar_jadwal'
                          ? 'Hadir (Lembur)'
                          : 'Off / Libur'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Pusat Laporan & Sinkronisasi (Khusus Admin) */}
      {isAdmin && (
      <section className="rounded-2xl border border-slate-200/90 bg-white px-5 py-4 sm:px-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Pusat Laporan &amp; Sinkronisasi</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Export Excel dan ZIP foto tetap berjalan penuh secara offline di perangkat Anda.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('laporan')}
            className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            Arsip &amp; Laporan
          </button>
          <button
            type="button"
            onClick={onOpenCloudSync}
            className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors whitespace-nowrap"
          >
            <CloudUpload className="w-3.5 h-3.5" />
            Cloud Sync
          </button>
          <button
            type="button"
            onClick={onExportExcel}
            className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Excel
          </button>
          <button
            type="button"
            onClick={onExportZip}
            className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <FolderArchive className="w-3.5 h-3.5" />
            ZIP Foto
          </button>
          <button
            type="button"
            onClick={onExportJson}
            className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            JSON
          </button>
        </div>
      </section>
      )}

      {/* Pengguna Online & Login Terbaru (Live) — Khusus Admin */}
      {isAdmin && (
      <section className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden">
        <div className="px-5 py-3.5 sm:px-6 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-semibold text-slate-900">
              Pengguna Online &amp; Login Terbaru
            </h3>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 text-xs font-medium tabular-nums ${
              liveStatus === 'connected'
                ? 'text-emerald-700'
                : liveStatus === 'offline'
                  ? 'text-slate-500'
                  : 'text-amber-700'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            {liveStatus === 'connected'
              ? `${onlineUsers.length} perangkat aktif`
              : liveStatus === 'offline'
                ? 'Offline (antre lokal aktif)'
                : 'Menyambungkan live sync...'}
          </span>
        </div>

        {onlineUsers.length > 0 && (
          <div className="px-5 py-2.5 sm:px-6 border-b border-slate-100 bg-slate-50/50 flex flex-wrap items-center gap-x-5 gap-y-1.5">
            {onlineUsers.map((u) => (
              <div key={u.clientId} className="inline-flex items-center gap-2 text-xs min-w-0">
                <span className="w-2 h-2 rounded-full bg-emerald-600 shrink-0" />
                <span className="font-semibold text-slate-900 truncate">{u.userName}</span>
                <span className="text-xs text-slate-500 truncate">
                  {u.position} · {u.shift}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-100">
          {state.loginLogs.slice(0, 4).length === 0 ? (
            <p className="p-5 text-xs text-slate-500 md:col-span-2">
              Belum ada riwayat login portal.
            </p>
          ) : (
            state.loginLogs.slice(0, 4).map((lg, idx) => (
              <div
                key={lg.id}
                className={`px-5 py-3 sm:px-6 flex items-center gap-3 hover:bg-slate-50/60 transition-colors ${
                  idx >= 2 ? 'md:border-t md:border-slate-100' : ''
                }`}
              >
                {lg.photo ? (
                  <button
                    type="button"
                    onClick={() => onOpenPhoto?.(lg.photo, `Login_${lg.name}`)}
                    className="w-10 h-10 rounded-xl overflow-hidden border border-slate-200 shrink-0 bg-white hover:opacity-90"
                  >
                    <img src={lg.photo} alt={lg.name} className="w-full h-full object-cover" />
                  </button>
                ) : lg.driveUrl && isSafeHttpUrl(lg.driveUrl) ? (
                  <a
                    href={lg.driveUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-10 h-10 rounded-xl border border-slate-200 bg-slate-50 text-blue-700 text-xs font-semibold flex items-center justify-center shrink-0"
                  >
                    Drive
                  </a>
                ) : (
                  <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold flex items-center justify-center shrink-0">
                    {lg.name.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-900 truncate">
                    {lg.name}{' '}
                    <span className="font-normal text-slate-500">· {lg.position}</span>
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 truncate">
                    {lg.shift} · {lg.timeText || formatDateTimeID(lg.timestampISO)} · {lg.location}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
      )}

      {/* Absensi Karyawan Live (Admin) & Transaksi POS Terbaru */}
      {(isAdmin || canPos) && (
      <section className={`grid grid-cols-1 ${isAdmin && canPos ? 'lg:grid-cols-2' : ''} gap-5`}>
        {isAdmin && (
        <div className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden">
          <div className="px-5 py-3.5 sm:px-6 border-b border-slate-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <MapPin className="w-4 h-4 text-slate-500 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900 truncate">Absensi Karyawan Terbaru</h3>
              <span className="text-xs text-slate-500 tabular-nums">
                ({state.attendance.length})
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('absensi')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-900 whitespace-nowrap"
            >
              Semua Absensi
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto clean-scroll">
            {state.attendance.slice(0, 6).length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                Belum ada absensi karyawan tercatat.
              </p>
            ) : (
              state.attendance.slice(0, 6).map((a) => (
                <div key={a.id} className="px-5 py-3 sm:px-6 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {a.photo ? (
                      <button
                        type="button"
                        onClick={() => onOpenPhoto?.(a.photo, `Absensi_${a.employeeName}`)}
                        className="w-10 h-10 rounded-xl overflow-hidden border border-slate-200 shrink-0 bg-slate-100"
                      >
                        <img src={a.photo} alt={a.employeeName} className="w-full h-full object-cover" />
                      </button>
                    ) : a.driveUrl && isSafeHttpUrl(a.driveUrl) ? (
                      <a
                        href={a.driveUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-10 h-10 rounded-xl border border-slate-200 bg-slate-50 text-blue-700 text-xs font-semibold flex items-center justify-center shrink-0"
                      >
                        Drive
                      </a>
                    ) : (
                      <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 text-xs font-semibold flex items-center justify-center shrink-0">
                        GPS
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {a.employeeName}
                        {a.isRevised && (
                          <span className="ml-1 text-xs font-medium text-blue-700">(Revisi)</span>
                        )}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 truncate">
                        {a.timestampText || formatDateTimeID(a.timestampISO)} · {a.location}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold shrink-0 ${
                      a.status === 'Izin / Sakit'
                        ? 'text-amber-700'
                        : a.status === 'Pulang'
                          ? 'text-blue-700'
                          : 'text-emerald-700'
                    }`}
                  >
                    {a.status}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
        )}

        {canPos && (
        <div className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden">
          <div className="px-5 py-3.5 sm:px-6 border-b border-slate-100 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">Transaksi POS Terbaru</h3>
            <button
              type="button"
              onClick={() => onNavigate('pos')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-red-800 hover:text-red-900 whitespace-nowrap"
            >
              Buka POS
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto clean-scroll">
            {state.transactions.slice(0, 6).length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                Belum ada transaksi POS tercatat.
              </p>
            ) : (
              state.transactions.slice(0, 6).map((t) => (
                <div key={t.id} className="px-5 py-3 sm:px-6 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-semibold text-slate-900 truncate">{t.id}</p>
                    <p className="mt-0.5 text-xs text-slate-500 truncate">
                      {formatDateTimeID(t.date)} · {t.method} · {t.cashier}
                    </p>
                  </div>
                  <span className="text-sm font-semibold text-slate-900 tabular-nums shrink-0">
                    {formatRp(t.total)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
        )}
      </section>
      )}

      {/* Semua Aktivitas Live Feed — Khusus Admin */}
      {isAdmin && (
      <section className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden">
        <div className="px-5 py-3.5 sm:px-6 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Activity className="w-4 h-4 text-slate-500 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900 truncate">
              Log Aktivitas Pengguna
            </h3>
            <span className="text-xs text-slate-500 tabular-nums">
              · {state.auditLogs.length} catatan
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('keuangan')}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-900 whitespace-nowrap"
          >
            Buka Buku Kas &amp; Audit
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="px-5 py-2.5 sm:px-6 border-b border-slate-100 bg-slate-50/50 overflow-x-auto clean-scroll">
          <div className="inline-flex items-center gap-1 rounded-xl bg-slate-200/60 p-1">
            {(
              [
                { id: 'semua', label: 'Semua' },
                { id: 'absensi', label: 'Absensi' },
                { id: 'pos', label: 'POS' },
                { id: 'subsidi', label: 'Subsidi' },
                { id: 'gudang', label: 'Gudang' },
                { id: 'sarpras', label: 'Sarpras' },
                { id: 'kendaraan', label: 'Kendaraan' },
                { id: 'simpin', label: 'Simpin' },
                { id: 'shift', label: 'Shift / Login' },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setActivityFilter(chip.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  activityFilter === chip.id
                    ? 'bg-white text-slate-900 font-semibold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-slate-100 max-h-[380px] overflow-y-auto clean-scroll">
          {filteredActivities.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500">
              Belum ada aktivitas pada kategori ini.
            </p>
          ) : (
            filteredActivities.map((a) => (
              <div
                key={a.id}
                className="px-5 py-3.5 sm:px-6 flex items-start justify-between gap-3 hover:bg-slate-50/60 transition-colors"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs text-slate-900 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-semibold">{a.action}</span>
                    <span className="font-mono text-xs text-slate-400">{a.refId}</span>
                    {a.shiftLabel && (
                      <span className="text-xs font-medium text-blue-700">
                        · {a.shiftLabel}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-slate-600 break-words leading-relaxed">{a.detail}</p>
                  <p className="text-xs text-slate-500">
                    {formatDateTimeID(a.date)} ·{' '}
                    <strong className="text-slate-700">{a.userName || a.role}</strong>
                    {a.userPosition ? ` (${a.userPosition})` : ''}
                  </p>
                </div>
                <span
                  className={`text-xs font-medium shrink-0 ${
                    a.syncStatus === 'synced' ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {a.syncStatus === 'synced' ? 'Tersinkron' : 'Lokal'}
                </span>
              </div>
            ))
          )}
        </div>
      </section>
      )}
    </div>
  );
};
