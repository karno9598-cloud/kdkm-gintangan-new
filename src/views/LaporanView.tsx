import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
  FileDown,
  FileSpreadsheet,
  Loader2,
  Printer,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AppState,
  ReportAiAnalysis,
  ReportArchive,
  ReportExportStatus,
} from '../types';
import { formatDateTimeID, formatRp, getCurrentWIBText } from '../lib/format';
import { getWibDateKey } from '../lib/schedule';
import {
  computeComprehensiveReportData,
  exportExecutiveReportToExcel,
  getLastCompletedPeriodRef,
  type ComprehensiveReportData,
  type ReportPeriod,
} from '../lib/reports';
import { exportExecutiveReportToPdf } from '../lib/executiveReportPdf';

type DetailTab =
  | 'ringkasan'
  | 'penjualan'
  | 'absensi'
  | 'sarpras'
  | 'kendaraan'
  | 'stok_subsidi'
  | 'shift_log';

interface LaporanViewProps {
  state: AppState;
  readOnly: boolean;
  isAdminAuthenticated: boolean;
  exportStatus: ReportExportStatus;
  exportStatusLoaded: boolean;
  autoExportRunning: boolean;
  onGenerateAiAnalysis: (
    data: ComprehensiveReportData
  ) => Promise<{ ok: true; analysis: ReportAiAnalysis } | { ok: false; error: string }>;
  onToggleAutoExport: (period: ReportPeriod, enabled: boolean) => Promise<void>;
  onMarkExported: (
    period: ReportPeriod,
    label: string,
    mode: 'manual' | 'auto',
    hasAi: boolean,
    formats: Array<'pdf' | 'excel' | 'archive'>
  ) => Promise<void>;
  onSaveArchive: (
    archive: Omit<ReportArchive, 'id' | 'waktuDibuat' | 'dibuatOleh' | 'syncStatus'>
  ) => void;
  onDeleteArchive: (id: string) => void;
  onViewReceipt: (title: string, content: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

const PERIOD_LABELS: Record<ReportPeriod, string> = {
  mingguan: 'Mingguan',
  bulanan: 'Bulanan',
  tahunan: 'Tahunan',
};

function getHealthBadgeClass(score: number): string {
  if (score >= 80) return 'bg-emerald-50 text-emerald-800 border-emerald-200';
  if (score >= 60) return 'bg-amber-50 text-amber-800 border-amber-200';
  return 'bg-red-50 text-red-800 border-red-200';
}

function getSeverityBadgeClass(level: string): string {
  if (level === 'Baik' || level === 'Rendah') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (level === 'Kritis' || level === 'Tinggi') {
    return 'bg-red-50 text-red-700 border-red-200';
  }
  return 'bg-amber-50 text-amber-700 border-amber-200';
}

export const LaporanView: React.FC<LaporanViewProps> = ({
  state,
  readOnly,
  isAdminAuthenticated,
  exportStatus,
  exportStatusLoaded,
  autoExportRunning,
  onGenerateAiAnalysis,
  onToggleAutoExport,
  onMarkExported,
  onSaveArchive,
  onDeleteArchive,
  onViewReceipt,
  onNotify,
}) => {
  const [period, setPeriod] = useState<ReportPeriod>('bulanan');
  const wibTodayKey = getWibDateKey();
  const [weekDate, setWeekDate] = useState(wibTodayKey);
  const [month, setMonth] = useState(wibTodayKey.slice(0, 7));
  const [year, setYear] = useState(wibTodayKey.slice(0, 4));
  const [detailTab, setDetailTab] = useState<DetailTab>('ringkasan');

  const [aiByPeriod, setAiByPeriod] = useState<Record<string, ReportAiAnalysis>>({});
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [togglingPeriod, setTogglingPeriod] = useState<ReportPeriod | null>(null);

  const reportData = useMemo(
    () =>
      computeComprehensiveReportData(
        state,
        period,
        { weekDate, month, year },
        { includeAudit: isAdminAuthenticated, exportMode: 'manual' }
      ),
    [state, period, weekDate, month, year, isAdminAuthenticated]
  );

  const periodKey = `${reportData.period}:${reportData.label}`;
  const currentExportRecord = exportStatus.exportedPeriods[periodKey];

  // Also check if an existing archive already holds AI analysis for this exact period
  const activeAiAnalysis = useMemo(() => {
    if (aiByPeriod[periodKey]) return aiByPeriod[periodKey];
    const archivedWithAi = state.reportArchives.find(
      (a) => a.periode === reportData.period && a.label === reportData.label && a.aiAnalysis
    );
    return archivedWithAi?.aiAnalysis || null;
  }, [aiByPeriod, periodKey, state.reportArchives, reportData.period, reportData.label]);

  const lastCompletedSummary = useMemo(() => {
    return (['mingguan', 'bulanan', 'tahunan'] as const).map((p) => {
      const target = getLastCompletedPeriodRef(p);
      const key = `${p}:${target.label}`;
      return {
        period: p,
        label: target.label,
        displayRange: target.displayRange,
        enabled: exportStatus.autoExportEnabled[p],
        record: exportStatus.exportedPeriods[key] || null,
      };
    });
  }, [exportStatus]);

  const handleRunAiAnalysis = async () => {
    if (!isAdminAuthenticated) {
      onNotify('Hanya Admin yang dapat menjalankan analisis AI.', 'warning');
      return;
    }
    setAiLoading(true);
    setAiError(null);
    const res = await onGenerateAiAnalysis(reportData);
    setAiLoading(false);
    if (res.ok) {
      setAiByPeriod((prev) => ({ ...prev, [periodKey]: res.analysis }));
      onNotify(`Analisis AI periode ${reportData.period} selesai.`, 'success');
    } else {
      setAiError(res.error);
      onNotify(res.error, 'error');
    }
  };

  const handleExportPdf = async () => {
    const fileName = exportExecutiveReportToPdf(reportData, activeAiAnalysis);
    if (isAdminAuthenticated) {
      await onMarkExported(
        reportData.period,
        reportData.label,
        'manual',
        Boolean(activeAiAnalysis),
        ['pdf']
      );
    }
    onNotify(`Laporan PDF berhasil diunduh: ${fileName}`, 'success');
  };

  const handleExportExcel = async () => {
    if (!isAdminAuthenticated) {
      onNotify('Hanya Admin yang dapat mengekspor Excel.', 'warning');
      return;
    }
    const fileName = exportExecutiveReportToExcel(reportData, activeAiAnalysis);
    await onMarkExported(
      reportData.period,
      reportData.label,
      'manual',
      Boolean(activeAiAnalysis),
      ['excel']
    );
    onNotify(`Laporan Excel berhasil diunduh: ${fileName}`, 'success');
  };

  const handleSaveSnapshotArchive = async () => {
    onSaveArchive({
      periode: reportData.period,
      label: reportData.label,
      rentangTanggal: reportData.displayRange,
      kpi: reportData.kpi,
      details: reportData.details,
      aiAnalysis: activeAiAnalysis || undefined,
      exportMode: 'manual',
    });
    if (isAdminAuthenticated) {
      await onMarkExported(
        reportData.period,
        reportData.label,
        'manual',
        Boolean(activeAiAnalysis),
        ['archive']
      );
    }
  };

  const handleToggleAuto = async (p: ReportPeriod, nextVal: boolean) => {
    setTogglingPeriod(p);
    try {
      await onToggleAutoExport(p, nextVal);
    } finally {
      setTogglingPeriod(null);
    }
  };

  const handlePrintOfficial = () => {
    const lines = [
      `LAPORAN RESMI ${reportData.period.toUpperCase()}`,
      'KDKMP GINTANGAN BLIMBINGSARI, BANYUWANGI',
      `Periode: ${reportData.displayRange}`,
      '========================================',
      `1. Omzet POS       : ${formatRp(reportData.sales.omzetTotal)} (${reportData.sales.txCount} trx)`,
      `   - Tunai         : ${formatRp(reportData.sales.tunaiTotal)}`,
      `   - Non-Tunai     : ${formatRp(reportData.sales.nonTunaiTotal)}`,
      `2. Total Saldo Kas : ${formatRp(reportData.finance.totalCash)}`,
      `3. Simpanan Anggota: ${formatRp(reportData.finance.totalSimpananAnggota)}`,
      `4. Subsidi         : ${reportData.subsidy.totalUnits} unit (${formatRp(reportData.subsidy.totalValue)})`,
      `5. Absensi & SDM   : ${reportData.attendance.totalLogs} log (${reportData.attendance.totalEmployeesActive} aktif)`,
      `6. Sarpras         : ${reportData.sarpras.baikCount} Baik / ${reportData.sarpras.perluPerbaikanCount} Perbaikan / ${reportData.sarpras.rusakCount} Rusak`,
      `7. Armada & BBM    : BBM ${reportData.vehicles.bbmLiters}L (${formatRp(reportData.vehicles.bbmCost)}) | Servis ${formatRp(reportData.vehicles.serviceCost)}`,
      `8. Close Shift     : ${reportData.shifts.closeShiftCount} shift (Selisih ${formatRp(reportData.shifts.totalSelisih)})`,
      activeAiAnalysis ? '----------------------------------------' : '',
      activeAiAnalysis ? `SKOR AI: ${activeAiAnalysis.skorKesehatan}/100 (${activeAiAnalysis.labelKesehatan})` : '',
      activeAiAnalysis ? activeAiAnalysis.ringkasanEksekutif : '',
      '----------------------------------------',
      `Dicetak: ${getCurrentWIBText()}`,
      '',
      'Pengurus / Data Manager      Pengawas',
      '',
      '(______________________)     (______________________)',
    ]
      .filter(Boolean)
      .join('\n');
    onViewReceipt(`Ringkasan Laporan (${reportData.period})`, lines);
  };

  const handleArchiveExportPdf = (ar: ReportArchive) => {
    const reconstructedRef =
      ar.periode === 'mingguan'
        ? { weekDate: ar.label.split('_sd_')[0] || weekDate, month, year }
        : ar.periode === 'tahunan'
          ? { weekDate, month, year: ar.label }
          : { weekDate, month: ar.label, year };
    const data = computeComprehensiveReportData(state, ar.periode, reconstructedRef, {
      includeAudit: isAdminAuthenticated,
      exportMode: ar.exportMode || 'manual',
    });
    const fileName = exportExecutiveReportToPdf(data, ar.aiAnalysis || null);
    onNotify(`PDF arsip diunduh: ${fileName}`, 'success');
  };

  const handleArchiveExportExcel = (ar: ReportArchive) => {
    const reconstructedRef =
      ar.periode === 'mingguan'
        ? { weekDate: ar.label.split('_sd_')[0] || weekDate, month, year }
        : ar.periode === 'tahunan'
          ? { weekDate, month, year: ar.label }
          : { weekDate, month: ar.label, year };
    const data = computeComprehensiveReportData(state, ar.periode, reconstructedRef, {
      includeAudit: isAdminAuthenticated,
      exportMode: ar.exportMode || 'manual',
    });
    const fileName = exportExecutiveReportToExcel(data, ar.aiAnalysis || null);
    onNotify(`Excel arsip diunduh: ${fileName}`, 'success');
  };

  const handleViewArchive = (ar: ReportArchive) => {
    const k = ar.kpi;
    const lines = [
      `ARSIP LAPORAN ${ar.periode.toUpperCase()} (${ar.exportMode === 'auto' ? 'OTOMATIS' : 'MANUAL'})`,
      `ID Arsip : ${ar.id}`,
      `Rentang  : ${ar.rentangTanggal}`,
      `Dibuat   : ${formatDateTimeID(ar.waktuDibuat)} (${ar.dibuatOleh})`,
      '--------------------------------',
      `Omzet POS      : ${formatRp(k.posTotal)} (${k.posCount} trx)`,
      `Simpan Pinjam  : ${formatRp(k.simpinTotal)} (${k.simpinCount} mutasi)`,
      `Subsidi        : ${k.subsidyUnits} unit (${k.subsidyCount} penyaluran)`,
      `Absensi        : ${k.attendanceCount} log`,
      isAdminAuthenticated
        ? `Sarpras / Audit: ${k.sarprasCount} cek / ${k.auditCount} log`
        : `Sarpras        : ${k.sarprasCount} cek`,
      ar.aiAnalysis ? '--------------------------------' : '',
      ar.aiAnalysis
        ? `ANALISIS AI — Skor ${ar.aiAnalysis.skorKesehatan}/100 (${ar.aiAnalysis.labelKesehatan})`
        : '',
      ar.aiAnalysis ? ar.aiAnalysis.ringkasanEksekutif : '',
    ]
      .filter(Boolean)
      .join('\n');
    onViewReceipt(`Detail Arsip — ${ar.id}`, lines);
  };

  return (
    <div className="space-y-4">
      {/* Control Header & Export Toolbar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1">
            {(['mingguan', 'bulanan', 'tahunan'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  setPeriod(p);
                  setAiError(null);
                }}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold capitalize transition-colors ${
                  period === p
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-600">{reportData.displayRange}</span>
            {currentExportRecord ? (
              <span
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold ${
                  currentExportRecord.mode === 'manual'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-sky-200 bg-sky-50 text-sky-700'
                }`}
              >
                <CheckCircle2 className="w-3 h-3" />
                {currentExportRecord.mode === 'manual' ? 'Diekspor Manual' : 'Diekspor Otomatis'}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                <Clock className="w-3 h-3" />
                Belum Diekspor
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div className="min-w-[200px] max-w-xs w-full">
            {period === 'mingguan' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Pilih Tanggal dalam Minggu
                </label>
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
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Pilih Bulan Laporan
                </label>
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
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Pilih Tahun Laporan
                </label>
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
            {isAdminAuthenticated && (
              <button
                type="button"
                disabled={aiLoading}
                onClick={handleRunAiAnalysis}
                className="inline-flex items-center gap-1.5 min-h-[42px] rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
              >
                {aiLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {aiLoading ? 'Menganalisis...' : activeAiAnalysis ? 'Analisis Ulang AI' : 'Analisis AI'}
              </button>
            )}
            <button
              type="button"
              onClick={handleExportPdf}
              className="inline-flex items-center gap-1.5 min-h-[42px] rounded-xl bg-red-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-800 whitespace-nowrap"
            >
              <FileDown className="w-3.5 h-3.5" />
              Export PDF
            </button>
            {isAdminAuthenticated && (
              <button
                type="button"
                onClick={handleExportExcel}
                className="inline-flex items-center gap-1.5 min-h-[42px] rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Export Excel
              </button>
            )}
            {!readOnly && (
              <button
                type="button"
                onClick={handleSaveSnapshotArchive}
                className="inline-flex items-center gap-1.5 min-h-[42px] rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Archive className="w-3.5 h-3.5" />
                Simpan Arsip
              </button>
            )}
            <button
              type="button"
              onClick={handlePrintOfficial}
              className="inline-flex items-center gap-1.5 min-h-[42px] rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Ringkas
            </button>
          </div>
        </div>

        {/* Auto-Export Status Strip (Admin) */}
        {isAdminAuthenticated && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <RefreshCw className={`w-3.5 h-3.5 text-red-700 ${autoExportRunning ? 'animate-spin' : ''}`} />
                  Ekspor Otomatis Periode Selesai
                </p>
                <p className="text-[11px] text-slate-500">
                  Jika Admin belum mengekspor manual periode lalu, sistem otomatis membuat arsip, PDF, dan Excel.
                </p>
              </div>
              {!exportStatusLoaded && (
                <span className="text-[11px] text-slate-500">Memuat status...</span>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              {lastCompletedSummary.map((item) => (
                <div
                  key={item.period}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900">
                      {PERIOD_LABELS[item.period]}{' '}
                      <span className="font-normal text-slate-500">({item.label})</span>
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {item.record
                        ? `${item.record.mode === 'manual' ? 'Manual' : 'Otomatis'} · ${formatDateTimeID(item.record.exportedAt)}`
                        : 'Menunggu ekspor'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={togglingPeriod === item.period}
                    onClick={() => handleToggleAuto(item.period, !item.enabled)}
                    className={`shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      item.enabled
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                        : 'border-slate-200 bg-slate-100 text-slate-500 hover:bg-slate-200'
                    }`}
                  >
                    {item.enabled ? 'Aktif' : 'Nonaktif'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Executive KPI Summary Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Omzet POS</p>
          <p className="mt-1 text-base sm:text-lg font-bold text-emerald-700 tabular-nums">
            {formatRp(reportData.sales.omzetTotal)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            {reportData.sales.txCount} trx · Rata-rata {formatRp(reportData.sales.avgBasket)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Saldo Kas & Simpin</p>
          <p className="mt-1 text-base sm:text-lg font-bold text-blue-700 tabular-nums">
            {formatRp(reportData.finance.totalCash)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            Simpanan {formatRp(reportData.finance.totalSimpananAnggota)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Subsidi</p>
          <p className="mt-1 text-base sm:text-lg font-bold text-red-700 tabular-nums">
            {reportData.subsidy.totalUnits} unit
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            {formatRp(reportData.subsidy.totalValue)} · {reportData.subsidy.uniqueRecipients} penerima
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Absensi & SDM</p>
          <p className="mt-1 text-base sm:text-lg font-bold text-slate-900 tabular-nums">
            {reportData.attendance.totalLogs} log
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            {reportData.attendance.totalEmployeesActive} aktif · Izin: {reportData.attendance.izinCount}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Stok Gudang</p>
          <p className="mt-1 text-base sm:text-lg font-bold text-amber-700 tabular-nums">
            {formatRp(reportData.inventory.totalStockValue)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            {reportData.inventory.skuCount} SKU · Menipis: {reportData.inventory.lowStockItems.length}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Sarpras & Aset</p>
          <p className="mt-1 text-base sm:text-lg font-bold text-slate-900 tabular-nums">
            {reportData.sarpras.baikCount}/{reportData.sarpras.totalItems} Baik
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            Perbaikan: {reportData.sarpras.perluPerbaikanCount} · Rusak: {reportData.sarpras.rusakCount}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Armada & BBM</p>
          <p className="mt-1 text-base sm:text-lg font-bold text-slate-900 tabular-nums">
            {formatRp(reportData.vehicles.bbmCost + reportData.vehicles.serviceCost)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            {reportData.vehicles.bbmLiters}L BBM · {reportData.vehicles.serviceCount} servis
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Close Shift</p>
          <p
            className={`mt-1 text-base sm:text-lg font-bold tabular-nums ${
              reportData.shifts.totalSelisih === 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {formatRp(reportData.shifts.totalSelisih)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            {reportData.shifts.closeShiftCount} shift · {reportData.shifts.selisihBermasalahCount} selisih
          </p>
        </div>
      </div>

      {/* Dedicated AI Analysis & Solutions Panel */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-red-700" />
            <h3 className="text-sm font-bold text-slate-900">Analisis & Solusi AI</h3>
            {activeAiAnalysis && (
              <span
                className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold tabular-nums ${getHealthBadgeClass(
                  activeAiAnalysis.skorKesehatan
                )}`}
              >
                Skor {activeAiAnalysis.skorKesehatan}/100 · {activeAiAnalysis.labelKesehatan}
              </span>
            )}
          </div>
          {activeAiAnalysis && (
            <span className="text-[11px] text-slate-500">
              {formatDateTimeID(activeAiAnalysis.generatedAt)}
            </span>
          )}
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          {aiError && (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Analisis AI gagal dijalankan</p>
                <p className="mt-0.5">{aiError}</p>
              </div>
            </div>
          )}

          {!activeAiAnalysis && !aiLoading && (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-5 text-center space-y-2">
              <p className="text-xs font-semibold text-slate-700">
                Belum ada analisis AI untuk periode {reportData.period} ({reportData.label}).
              </p>
              <p className="text-[11px] text-slate-500 max-w-xl mx-auto">
                AI akan mengevaluasi penjualan POS, kas & simpan pinjam, subsidi, absensi karyawan, stok gudang, sarpras, kendaraan/BBM, dan tutup shift, lalu memberikan solusi terukur.
              </p>
              {isAdminAuthenticated && (
                <button
                  type="button"
                  onClick={handleRunAiAnalysis}
                  className="mt-1 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Buat Analisis & Solusi AI
                </button>
              )}
            </div>
          )}

          {aiLoading && (
            <div className="flex items-center justify-center gap-2 py-8 text-xs font-medium text-slate-600">
              <Loader2 className="w-4 h-4 animate-spin text-red-700" />
              Menganalisis data operasional periode {reportData.label}...
            </div>
          )}

          {activeAiAnalysis && !aiLoading && (
            <div className="space-y-4">
              {/* Executive Summary */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                    Ringkasan Eksekutif
                  </p>
                  <div className="w-full sm:w-44 h-2 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        activeAiAnalysis.skorKesehatan >= 80
                          ? 'bg-emerald-600'
                          : activeAiAnalysis.skorKesehatan >= 60
                            ? 'bg-amber-500'
                            : 'bg-red-600'
                      }`}
                      style={{ width: `${activeAiAnalysis.skorKesehatan}%` }}
                    />
                  </div>
                </div>
                <p className="text-xs sm:text-sm leading-relaxed text-slate-800">
                  {activeAiAnalysis.ringkasanEksekutif}
                </p>
              </div>

              {/* Key Findings */}
              {activeAiAnalysis.temuanUtama.length > 0 && (
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600 mb-2">
                    Temuan Utama
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {activeAiAnalysis.temuanUtama.map((item, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-slate-200 bg-white p-3 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-slate-500">
                            {item.kategori}
                          </span>
                          <span
                            className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${getSeverityBadgeClass(
                              item.tingkat
                            )}`}
                          >
                            {item.tingkat}
                          </span>
                        </div>
                        <p className="text-xs font-bold text-slate-900">{item.judul}</p>
                        <p className="text-xs text-slate-600 leading-relaxed">{item.detail}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Domain Analysis */}
              {activeAiAnalysis.analisisPerBidang.length > 0 && (
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600 mb-2">
                    Analisis Per Bidang
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                    {activeAiAnalysis.analisisPerBidang.map((domain, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-bold text-slate-900">{domain.bidang}</p>
                          <span
                            className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${getSeverityBadgeClass(
                              domain.status
                            )}`}
                          >
                            {domain.status}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 leading-relaxed">{domain.ringkasan}</p>
                        {domain.poinKunci.length > 0 && (
                          <ul className="space-y-1 pt-1 border-t border-slate-200/70">
                            {domain.poinKunci.map((pt, pIdx) => (
                              <li key={pIdx} className="text-[11px] text-slate-600 flex gap-1.5">
                                <span className="text-red-700 font-bold">•</span>
                                <span>{pt}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Prioritized Solutions */}
              {activeAiAnalysis.solusiRekomendasi.length > 0 && (
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600 mb-2">
                    Solusi & Rekomendasi Prioritas
                  </h4>
                  <div className="overflow-x-auto clean-scroll rounded-xl border border-slate-200">
                    <table className="w-full min-w-[680px] text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Prioritas</th>
                          <th className="px-3 py-2 font-semibold">Masalah / Area</th>
                          <th className="px-3 py-2 font-semibold">Solusi Konkret</th>
                          <th className="px-3 py-2 font-semibold">Target</th>
                          <th className="px-3 py-2 font-semibold">Dampak</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeAiAnalysis.solusiRekomendasi.map((sol, idx) => (
                          <tr key={idx} className="hover:bg-slate-50/50">
                            <td className="px-3 py-2.5 align-top">
                              <span
                                className={`inline-block rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${getSeverityBadgeClass(
                                  sol.prioritas
                                )}`}
                              >
                                {sol.prioritas}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 align-top font-semibold text-slate-900">
                              {sol.masalah}
                            </td>
                            <td className="px-3 py-2.5 align-top text-slate-700 leading-relaxed">
                              {sol.solusi}
                            </td>
                            <td className="px-3 py-2.5 align-top whitespace-nowrap text-slate-600">
                              {sol.targetWaktu}
                            </td>
                            <td className="px-3 py-2.5 align-top text-slate-600">{sol.dampak}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Action Plan Checklist */}
              {activeAiAnalysis.rencanaTindakLanjut.length > 0 && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3.5">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-blue-900 mb-2">
                    Rencana Tindak Lanjut
                  </h4>
                  <ol className="space-y-1.5">
                    {activeAiAnalysis.rencanaTindakLanjut.map((step, idx) => (
                      <li key={idx} className="text-xs text-blue-950 flex items-start gap-2">
                        <span className="shrink-0 font-bold tabular-nums text-blue-700">
                          {idx + 1}.
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Organized Tabbed Report Details */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 pt-3.5 sm:px-5 border-b border-slate-200 flex flex-col gap-3">
          <h3 className="text-sm font-bold text-slate-900">Data Terstruktur Periode</h3>
          <div className="flex items-center gap-1 overflow-x-auto clean-scroll pb-2.5">
            {(
              [
                ['ringkasan', 'Ringkasan'],
                ['penjualan', `Penjualan (${reportData.sales.txCount})`],
                ['absensi', `Absensi (${reportData.attendance.perEmployee.length})`],
                ['sarpras', `Sarpras (${reportData.sarpras.totalItems})`],
                ['kendaraan', `Kendaraan (${reportData.vehicles.totalFleet})`],
                ['stok_subsidi', 'Stok & Subsidi'],
                ['shift_log', `Shift & Log (${reportData.shifts.closeShiftCount})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setDetailTab(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                  detailTab === key
                    ? 'bg-red-700 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-4 sm:p-5">
          {detailTab === 'ringkasan' && (
            <div className="overflow-x-auto clean-scroll">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-semibold">ID</th>
                    <th className="px-3 py-2 font-semibold">Waktu</th>
                    <th className="px-3 py-2 font-semibold">Modul</th>
                    <th className="px-3 py-2 font-semibold">Ringkasan</th>
                    <th className="px-3 py-2 font-semibold">Nominal / Info</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reportData.details.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                        Belum ada aktivitas tercatat pada rentang periode ini.
                      </td>
                    </tr>
                  ) : (
                    reportData.details.slice(0, 80).map((d) => (
                      <tr key={`${d.modul}-${d.id}`} className="hover:bg-slate-50/60">
                        <td className="px-3 py-2 font-mono text-slate-600">{d.id}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-slate-600">{d.tanggal}</td>
                        <td className="px-3 py-2 font-medium text-slate-800">{d.modul}</td>
                        <td className="px-3 py-2 text-slate-700">{d.ringkasan}</td>
                        <td className="px-3 py-2 whitespace-nowrap font-semibold tabular-nums text-slate-900">
                          {d.nominal}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{d.status}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              {reportData.details.length > 80 && (
                <p className="mt-2 text-[11px] text-slate-500">
                  Menampilkan 80 dari {reportData.details.length} baris. Unduh Excel untuk rincian lengkap.
                </p>
              )}
            </div>
          )}

          {detailTab === 'penjualan' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[11px] text-slate-500">Tunai</p>
                  <p className="text-sm font-bold text-slate-900 tabular-nums">
                    {formatRp(reportData.sales.tunaiTotal)}
                  </p>
                  <p className="text-[11px] text-slate-500">{reportData.sales.tunaiCount} transaksi</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[11px] text-slate-500">Non-Tunai (QRIS / Transfer)</p>
                  <p className="text-sm font-bold text-slate-900 tabular-nums">
                    {formatRp(reportData.sales.nonTunaiTotal)}
                  </p>
                  <p className="text-[11px] text-slate-500">{reportData.sales.nonTunaiCount} transaksi</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[11px] text-slate-500">Total Unit Terjual</p>
                  <p className="text-sm font-bold text-slate-900 tabular-nums">
                    {reportData.sales.totalUnitsSold} unit
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Rata-rata {formatRp(reportData.sales.avgBasket)} / trx
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div>
                  <h4 className="text-xs font-bold text-slate-800 mb-2">Top 10 Produk Terlaris</h4>
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Produk</th>
                          <th className="px-3 py-2 font-semibold text-right">Qty</th>
                          <th className="px-3 py-2 font-semibold text-right">Omzet</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {reportData.sales.topProducts.length === 0 ? (
                          <tr>
                            <td colSpan={3} className="px-3 py-5 text-center text-slate-500">
                              Belum ada penjualan produk.
                            </td>
                          </tr>
                        ) : (
                          reportData.sales.topProducts.map((p) => (
                            <tr key={p.nama}>
                              <td className="px-3 py-2 text-slate-800">{p.nama}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{p.qty}</td>
                              <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900">
                                {formatRp(p.omzet)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-800 mb-2">Performa Kasir</h4>
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Kasir</th>
                          <th className="px-3 py-2 font-semibold text-right">Trx</th>
                          <th className="px-3 py-2 font-semibold text-right">Omzet</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {reportData.sales.byCashier.length === 0 ? (
                          <tr>
                            <td colSpan={3} className="px-3 py-5 text-center text-slate-500">
                              Belum ada transaksi kasir.
                            </td>
                          </tr>
                        ) : (
                          reportData.sales.byCashier.map((c) => (
                            <tr key={c.kasir}>
                              <td className="px-3 py-2 text-slate-800">{c.kasir}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{c.txCount}</td>
                              <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900">
                                {formatRp(c.omzet)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          {detailTab === 'absensi' && (
            <div className="overflow-x-auto clean-scroll">
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Nama Karyawan</th>
                    <th className="px-3 py-2 font-semibold">Posisi</th>
                    <th className="px-3 py-2 font-semibold text-right">Masuk</th>
                    <th className="px-3 py-2 font-semibold text-right">Pulang</th>
                    <th className="px-3 py-2 font-semibold text-right">Hadir</th>
                    <th className="px-3 py-2 font-semibold text-right">Izin/Sakit</th>
                    <th className="px-3 py-2 font-semibold text-right">Login Portal</th>
                    <th className="px-3 py-2 font-semibold text-right">Total Log</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reportData.attendance.perEmployee.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-3 py-8 text-center text-slate-500">
                        Belum ada data karyawan atau absensi.
                      </td>
                    </tr>
                  ) : (
                    reportData.attendance.perEmployee.map((e) => (
                      <tr key={e.nama} className="hover:bg-slate-50/50">
                        <td className="px-3 py-2 font-semibold text-slate-900">{e.nama}</td>
                        <td className="px-3 py-2 text-slate-600">{e.posisi}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{e.masuk}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{e.pulang}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{e.hadir}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-amber-700 font-medium">
                          {e.izin}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{e.loginPortal}</td>
                        <td className="px-3 py-2 text-right font-bold tabular-nums text-slate-900">
                          {e.totalLog}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {detailTab === 'sarpras' && (
            <div className="overflow-x-auto clean-scroll">
              <table className="w-full min-w-[620px] text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Kode</th>
                    <th className="px-3 py-2 font-semibold">Nama Aset</th>
                    <th className="px-3 py-2 font-semibold">Lokasi</th>
                    <th className="px-3 py-2 font-semibold text-right">Jml</th>
                    <th className="px-3 py-2 font-semibold">Kondisi</th>
                    <th className="px-3 py-2 font-semibold">Cek Terakhir</th>
                    <th className="px-3 py-2 font-semibold">Catatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reportData.sarpras.items.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-3 py-8 text-center text-slate-500">
                        Belum ada data inventaris sarpras.
                      </td>
                    </tr>
                  ) : (
                    reportData.sarpras.items.map((s) => (
                      <tr key={s.kode} className="hover:bg-slate-50/50">
                        <td className="px-3 py-2 font-mono text-slate-600">{s.kode}</td>
                        <td className="px-3 py-2 font-semibold text-slate-900">{s.nama}</td>
                        <td className="px-3 py-2 text-slate-600">{s.lokasi}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{s.jumlah}</td>
                        <td className="px-3 py-2">
                          <span
                            className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${getSeverityBadgeClass(
                              s.kondisi === 'Baik' ? 'Baik' : s.kondisi === 'Rusak' ? 'Kritis' : 'Perlu Perhatian'
                            )}`}
                          >
                            {s.kondisi}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-slate-600 whitespace-nowrap">{s.tglCek}</td>
                        <td className="px-3 py-2 text-slate-600">{s.catatan}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {detailTab === 'kendaraan' && (
            <div className="space-y-4">
              {reportData.vehicles.alerts.length > 0 && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 space-y-1">
                  <p className="text-xs font-bold text-red-800">
                    Peringatan Armada ({reportData.vehicles.alerts.length})
                  </p>
                  <ul className="space-y-0.5">
                    {reportData.vehicles.alerts.map((al, i) => (
                      <li key={i} className="text-xs text-red-700">
                        • {al.nama} ({al.nopol}): {al.pesan}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="overflow-x-auto clean-scroll">
                <table className="w-full min-w-[660px] text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Kendaraan</th>
                      <th className="px-3 py-2 font-semibold">Nopol</th>
                      <th className="px-3 py-2 font-semibold">Driver</th>
                      <th className="px-3 py-2 font-semibold text-right">Odometer</th>
                      <th className="px-3 py-2 font-semibold">Status</th>
                      <th className="px-3 py-2 font-semibold">STNK</th>
                      <th className="px-3 py-2 font-semibold">Servis Berikutnya</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reportData.vehicles.fleet.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-3 py-8 text-center text-slate-500">
                          Belum ada armada kendaraan terdaftar.
                        </td>
                      </tr>
                    ) : (
                      reportData.vehicles.fleet.map((v) => (
                        <tr key={v.kode} className="hover:bg-slate-50/50">
                          <td className="px-3 py-2 font-semibold text-slate-900">{v.nama}</td>
                          <td className="px-3 py-2 font-mono text-slate-600">{v.nopol}</td>
                          <td className="px-3 py-2 text-slate-700">{v.driver}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{v.odometerKm} km</td>
                          <td className="px-3 py-2 text-slate-700">{v.status}</td>
                          <td className="px-3 py-2 whitespace-nowrap text-slate-600">{v.masaStnk}</td>
                          <td className="px-3 py-2 whitespace-nowrap text-slate-600">
                            {v.servisBerikutnyaTgl}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {detailTab === 'stok_subsidi' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div>
                <h4 className="text-xs font-bold text-slate-800 mb-2">
                  Barang Stok Menipis ({reportData.inventory.lowStockItems.length})
                </h4>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-semibold">SKU</th>
                        <th className="px-3 py-2 font-semibold">Nama Barang</th>
                        <th className="px-3 py-2 font-semibold text-right">Stok</th>
                        <th className="px-3 py-2 font-semibold text-right">Min</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {reportData.inventory.lowStockItems.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-3 py-5 text-center text-slate-500">
                            Semua stok di atas batas minimum.
                          </td>
                        </tr>
                      ) : (
                        reportData.inventory.lowStockItems.slice(0, 15).map((ls) => (
                          <tr key={ls.sku}>
                            <td className="px-3 py-2 font-mono text-slate-600">{ls.sku}</td>
                            <td className="px-3 py-2 text-slate-800">{ls.nama}</td>
                            <td className="px-3 py-2 text-right font-bold text-red-700 tabular-nums">
                              {ls.stok} {ls.satuan}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                              {ls.minStok}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-800 mb-2">
                  Penyaluran Subsidi ({reportData.subsidy.txCount} trx)
                </h4>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Penerima</th>
                        <th className="px-3 py-2 font-semibold">Barang</th>
                        <th className="px-3 py-2 font-semibold text-right">Qty</th>
                        <th className="px-3 py-2 font-semibold text-right">Nilai</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {reportData.subsidy.records.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-3 py-5 text-center text-slate-500">
                            Belum ada penyaluran subsidi periode ini.
                          </td>
                        </tr>
                      ) : (
                        reportData.subsidy.records.slice(0, 15).map((r) => (
                          <tr key={r.id}>
                            <td className="px-3 py-2 text-slate-800">
                              <p className="font-medium">{r.nama}</p>
                              <p className="text-[10px] text-slate-500">{r.nikMasked}</p>
                            </td>
                            <td className="px-3 py-2 text-slate-700">{r.barang}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{r.qty}</td>
                            <td className="px-3 py-2 text-right font-semibold tabular-nums">
                              {formatRp(r.total)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {detailTab === 'shift_log' && (
            <div className="overflow-x-auto clean-scroll">
              <table className="w-full min-w-[660px] text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-semibold">ID Shift</th>
                    <th className="px-3 py-2 font-semibold">Selesai</th>
                    <th className="px-3 py-2 font-semibold">Petugas</th>
                    <th className="px-3 py-2 font-semibold text-right">Tunai Sistem</th>
                    <th className="px-3 py-2 font-semibold text-right">Kas Fisik</th>
                    <th className="px-3 py-2 font-semibold text-right">Selisih</th>
                    <th className="px-3 py-2 font-semibold">Catatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reportData.shifts.records.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-3 py-8 text-center text-slate-500">
                        Belum ada laporan close shift pada periode ini.
                      </td>
                    </tr>
                  ) : (
                    reportData.shifts.records.map((sh) => (
                      <tr key={sh.id} className="hover:bg-slate-50/50">
                        <td className="px-3 py-2 font-mono text-slate-600">{sh.id}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-slate-600">{sh.tanggal}</td>
                        <td className="px-3 py-2 font-semibold text-slate-900">{sh.petugas}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatRp(sh.tunai)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatRp(sh.fisik)}</td>
                        <td
                          className={`px-3 py-2 text-right font-bold tabular-nums ${
                            sh.selisih === 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {formatRp(sh.selisih)}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{sh.catatan}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Saved Archive History */}
      <div className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden">
        <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">
            Riwayat Arsip Tersimpan ({state.reportArchives.length})
          </h3>
        </div>
        <div className="divide-y divide-slate-100">
          {state.reportArchives.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500">
              Belum ada arsip laporan yang disimpan.
            </p>
          ) : (
            state.reportArchives.map((ar) => (
              <div
                key={ar.id}
                className="px-4 py-3 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-bold text-slate-900 font-mono">{ar.id}</span>
                    <span className="text-xs font-semibold text-blue-700 capitalize">
                      · {ar.periode} ({ar.label})
                    </span>
                    <span
                      className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                        ar.exportMode === 'auto'
                          ? 'border-sky-200 bg-sky-50 text-sky-700'
                          : 'border-slate-200 bg-slate-100 text-slate-600'
                      }`}
                    >
                      {ar.exportMode === 'auto' ? 'Otomatis' : 'Manual'}
                    </span>
                    {ar.aiAnalysis && (
                      <span className="rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                        AI {ar.aiAnalysis.skorKesehatan}/100
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {ar.rentangTanggal} · Omzet POS {formatRp(ar.kpi.posTotal)} ·{' '}
                    {formatDateTimeID(ar.waktuDibuat)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleViewArchive(ar)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Lihat
                  </button>
                  <button
                    type="button"
                    onClick={() => handleArchiveExportPdf(ar)}
                    className="rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                  >
                    PDF
                  </button>
                  {isAdminAuthenticated && (
                    <button
                      type="button"
                      onClick={() => handleArchiveExportExcel(ar)}
                      className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                    >
                      Excel
                    </button>
                  )}
                  {isAdminAuthenticated && (
                    <button
                      type="button"
                      onClick={() => onDeleteArchive(ar.id)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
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
