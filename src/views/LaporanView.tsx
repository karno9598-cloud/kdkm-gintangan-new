import React, { useMemo, useState } from 'react';
import { Archive, FileSpreadsheet, Printer } from 'lucide-react';
import type { AppState, ReportArchive } from '../types';
import { formatDateTimeID, formatRp, getCurrentWIBText } from '../lib/format';
import {
  computeReportSnapshot,
  exportArchiveToExcel,
  exportSnapshotToExcel,
  type ReportPeriod,
} from '../lib/reports';

interface LaporanViewProps {
  state: AppState;
  readOnly: boolean;
  isAdminAuthenticated: boolean;
  onSaveArchive: (archive: Omit<ReportArchive, 'id' | 'waktuDibuat' | 'dibuatOleh' | 'syncStatus'>) => void;
  onDeleteArchive: (id: string) => void;
  onViewReceipt: (title: string, content: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const LaporanView: React.FC<LaporanViewProps> = ({
  state,
  readOnly,
  isAdminAuthenticated,
  onSaveArchive,
  onDeleteArchive,
  onViewReceipt,
  onNotify,
}) => {
  const [period, setPeriod] = useState<ReportPeriod>('bulanan');
  const [weekDate, setWeekDate] = useState(new Date().toISOString().slice(0, 10));
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [year, setYear] = useState(String(new Date().getFullYear()));

  const snapshot = useMemo(
    () =>
      computeReportSnapshot(state, period, { weekDate, month, year }, { includeAudit: isAdminAuthenticated }),
    [state, period, weekDate, month, year, isAdminAuthenticated]
  );

  const handlePrintOfficial = () => {
    const k = snapshot.kpi;
    const lines = [
      `LAPORAN RESMI ${snapshot.period.toUpperCase()}`,
      'KDKMP GINTANGAN BLIMBINGSARI, BANYUWANGI',
      `Periode: ${snapshot.displayRange}`,
      '========================================',
      `1. Omzet POS       : ${formatRp(k.posTotal)} (${k.posCount} trx)`,
      `2. Simpan Pinjam   : ${formatRp(k.simpinTotal)} (${k.simpinCount} mutasi)`,
      `3. Subsidi         : ${k.subsidyUnits} unit (${k.subsidyCount} KK)`,
      `4. Absensi Karyawan: ${k.attendanceCount} kehadiran`,
      isAdminAuthenticated
        ? `5. Sarpras & Audit : ${k.sarprasCount} cek / ${k.auditCount} log`
        : `5. Sarpras         : ${k.sarprasCount} cek`,
      '========================================',
      `DETAIL SINGKAT (${snapshot.details.length} baris):`,
      ...snapshot.details.slice(0, 25).map((d) => `- [${d.modul}] ${d.tanggal} | ${d.ringkasan} | ${d.nominal}`),
      snapshot.details.length > 25 ? `... (${snapshot.details.length - 25} baris lainnya di Excel)` : '',
      '----------------------------------------',
      `Dicetak: ${getCurrentWIBText()}`,
      '',
      'Pengurus / Manager          Pengawas',
      '',
      '(________________)        (________________)',
    ]
      .filter(Boolean)
      .join('\n');
    onViewReceipt(`Laporan Resmi (${snapshot.period})`, lines);
  };

  const handleViewArchive = (ar: ReportArchive) => {
    const k = ar.kpi;
    const lines = [
      `ARSIP LAPORAN ${ar.periode.toUpperCase()}`,
      `ID Arsip : ${ar.id}`,
      `Rentang  : ${ar.rentangTanggal}`,
      `Dibuat   : ${formatDateTimeID(ar.waktuDibuat)} (${ar.dibuatOleh})`,
      '--------------------------------',
      `Omzet POS      : ${formatRp(k.posTotal)} (${k.posCount} trx)`,
      `Simpan Pinjam  : ${formatRp(k.simpinTotal)} (${k.simpinCount} mutasi)`,
      `Subsidi        : ${k.subsidyUnits} unit (${k.subsidyCount} KK)`,
      `Absensi        : ${k.attendanceCount} kehadiran`,
      isAdminAuthenticated
        ? `Sarpras / Audit: ${k.sarprasCount} cek / ${k.auditCount} log`
        : `Sarpras        : ${k.sarprasCount} cek`,
    ].join('\n');
    onViewReceipt(`Detail Arsip — ${ar.id}`, lines);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1">
            {(['mingguan', 'bulanan', 'tahunan'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold capitalize transition-colors ${
                  period === p ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
          <span className="text-xs font-medium text-slate-600">{snapshot.displayRange}</span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="min-w-[200px] max-w-xs w-full">
            {period === 'mingguan' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal dalam Minggu</label>
                <input
                  type="date"
                  value={weekDate}
                  onChange={(e) => setWeekDate(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                />
              </div>
            )}
            {period === 'bulanan' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Pilih Bulan</label>
                <input
                  type="month"
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                />
              </div>
            )}
            {period === 'tahunan' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Pilih Tahun</label>
                <input
                  type="number"
                  min={2020}
                  max={2035}
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!readOnly && (
              <button
                type="button"
                onClick={() =>
                  onSaveArchive({
                    periode: snapshot.period,
                    label: snapshot.label,
                    rentangTanggal: snapshot.displayRange,
                    kpi: snapshot.kpi,
                    details: snapshot.details,
                  })
                }
                className="inline-flex items-center gap-1.5 min-h-[42px] rounded-xl bg-red-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-800 whitespace-nowrap"
              >
                <Archive className="w-3.5 h-3.5" />
                Simpan Arsip
              </button>
            )}
            {isAdminAuthenticated && (
              <button
                type="button"
                onClick={() => {
                  exportSnapshotToExcel(
                    snapshot.period,
                    snapshot.label,
                    snapshot.displayRange,
                    snapshot.kpi,
                    snapshot.details
                  );
                  onNotify('Laporan Excel diunduh.');
                }}
                className="inline-flex items-center gap-1.5 min-h-[42px] rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Excel (.xlsx)
              </button>
            )}
            <button
              type="button"
              onClick={handlePrintOfficial}
              className="inline-flex items-center gap-1.5 min-h-[42px] rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak / PDF
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Omzet POS</p>
          <p className="mt-1 text-base font-bold text-emerald-700 tabular-nums">{formatRp(snapshot.kpi.posTotal)}</p>
          <p className="text-[11px] text-slate-500 tabular-nums">{snapshot.kpi.posCount} transaksi</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Simpan Pinjam</p>
          <p className="mt-1 text-base font-bold text-blue-700 tabular-nums">{formatRp(snapshot.kpi.simpinTotal)}</p>
          <p className="text-[11px] text-slate-500 tabular-nums">{snapshot.kpi.simpinCount} mutasi</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Subsidi</p>
          <p className="mt-1 text-base font-bold text-red-700 tabular-nums">{snapshot.kpi.subsidyUnits} unit</p>
          <p className="text-[11px] text-slate-500 tabular-nums">{snapshot.kpi.subsidyCount} penyaluran</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Absensi</p>
          <p className="mt-1 text-base font-bold text-slate-900 tabular-nums">{snapshot.kpi.attendanceCount}</p>
          <p className="text-[11px] text-slate-500">Catatan hadir</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 col-span-2 lg:col-span-1">
          <p className="text-xs font-medium text-slate-500">
            {isAdminAuthenticated ? 'Sarpras & Audit' : 'Sarpras'}
          </p>
          <p className="mt-1 text-base font-bold text-slate-900 tabular-nums">
            {isAdminAuthenticated
              ? `${snapshot.kpi.sarprasCount} / ${snapshot.kpi.auditCount}`
              : snapshot.kpi.sarprasCount}
          </p>
          <p className="text-[11px] text-slate-500">
            {isAdminAuthenticated ? 'Inspeksi & log' : 'Inspeksi aset'}
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100">
          <h3 className="text-sm font-bold text-slate-900">
            Rincian Aktivitas Periode ({snapshot.details.length} baris)
          </h3>
        </div>
        <div className="overflow-x-auto clean-scroll">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
              <tr>
                <th className="px-4 py-2.5 sm:px-5 font-semibold">ID</th>
                <th className="px-4 py-2.5 font-semibold">Waktu</th>
                <th className="px-4 py-2.5 font-semibold">Modul</th>
                <th className="px-4 py-2.5 font-semibold">Ringkasan</th>
                <th className="px-4 py-2.5 font-semibold">Nominal / Info</th>
                <th className="px-4 py-2.5 sm:px-5 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.details.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Tidak ada aktivitas pada rentang periode ini.
                  </td>
                </tr>
              ) : (
                snapshot.details.map((d) => (
                  <tr key={`${d.modul}-${d.id}`} className="hover:bg-slate-50/50">
                    <td className="px-4 py-2.5 sm:px-5 font-mono text-slate-600">{d.id}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">{d.tanggal}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-800">{d.modul}</td>
                    <td className="px-4 py-2.5 text-slate-700">{d.ringkasan}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap font-semibold tabular-nums text-slate-900">
                      {d.nominal}
                    </td>
                    <td className="px-4 py-2.5 sm:px-5 text-slate-600">{d.status}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100">
          <h3 className="text-sm font-bold text-slate-900">
            Riwayat Arsip Tersimpan ({state.reportArchives.length})
          </h3>
        </div>
        <div className="divide-y divide-slate-100">
          {state.reportArchives.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500">Belum ada arsip laporan yang disimpan.</p>
          ) : (
            state.reportArchives.map((ar) => (
              <div key={ar.id} className="px-4 py-3 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900">
                    {ar.id}{' '}
                    <span className="font-semibold text-blue-700 uppercase">· {ar.periode}</span>
                    <span className={`ml-1.5 font-medium ${ar.syncStatus === 'synced' ? 'text-emerald-700' : 'text-amber-700'}`}>
                      · {ar.syncStatus === 'synced' ? 'Tersinkron' : 'Pending'}
                    </span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {ar.rentangTanggal} · Omzet POS {formatRp(ar.kpi.posTotal)} · {formatDateTimeID(ar.waktuDibuat)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleViewArchive(ar)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Lihat
                  </button>
                  {isAdminAuthenticated && (
                    <button
                      type="button"
                      onClick={() => {
                        exportArchiveToExcel(ar);
                        onNotify('Excel arsip diunduh.');
                      }}
                      className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                    >
                      Export
                    </button>
                  )}
                  {isAdminAuthenticated && (
                    <button
                      type="button"
                      onClick={() => onDeleteArchive(ar.id)}
                      className="rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                    >
                      Hapus
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
