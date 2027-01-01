import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CloudUpload,
  FileSpreadsheet,
  Image as ImageIcon,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { Modal } from './Modal';
import type { AppState } from '../types';
import {
  LEGACY_CATEGORY_LIST,
  LEGACY_CATEGORY_META,
  applyLegacyImportToState,
  cleanExcelLocally,
  cleanLegacyWithAi,
  compressLegacyImage,
  fileToDriveArchivePayload,
  parseExcelFile,
  type LegacyCategory,
  type LegacyCategoryOption,
  type LegacyCleanResult,
  type LegacyPreviewRow,
  type ParsedExcelWorkbook,
} from '../lib/legacyImport';
import { archiveLegacyFilesToCloud } from '../lib/gasSync';

interface LegacyImportModalProps {
  open: boolean;
  isAdmin: boolean;
  adminToken: string | null;
  actorName: string;
  gasUrl: string;
  state: AppState;
  onClose: () => void;
  onCommitImport: (nextState: AppState, delta: Partial<AppState>, summaryMsg: string) => void;
  onTriggerCloudSync: () => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

type WizardStep = 'upload' | 'review' | 'done';

export const LegacyImportModal: React.FC<LegacyImportModalProps> = ({
  open,
  isAdmin,
  adminToken,
  actorName,
  gasUrl,
  state,
  onClose,
  onCommitImport,
  onTriggerCloudSync,
  onNotify,
}) => {
  const [step, setStep] = useState<WizardStep>('upload');
  const [sourceMode, setSourceMode] = useState<'excel' | 'image'>('excel');
  const [categoryOption, setCategoryOption] = useState<LegacyCategoryOption>('auto');
  const [useAi, setUseAi] = useState(true);
  const [hint, setHint] = useState('');
  const [archiveToDrive, setArchiveToDrive] = useState(true);

  const [excelFile, setExcelFile] = useState<File | null>(null);
  const [workbook, setWorkbook] = useState<ParsedExcelWorkbook | null>(null);
  const [selectedSheetIdx, setSelectedSheetIdx] = useState(0);

  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [imagePreviews, setImagePreviews] = useState<Array<{ name: string; dataUrl: string }>>([]);

  const [processing, setProcessing] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [errorText, setErrorText] = useState('');

  const [cleanResult, setCleanResult] = useState<LegacyCleanResult | null>(null);
  const [previewRows, setPreviewRows] = useState<LegacyPreviewRow[]>([]);
  const [finalCategory, setFinalCategory] = useState<LegacyCategory>('produk');

  const [saving, setSaving] = useState(false);
  const [doneSummary, setDoneSummary] = useState<{
    importedCount: number;
    droppedCount: number;
    categoryLabel: string;
    driveArchived: number;
    driveError?: string;
    cloudSynced: boolean;
  } | null>(null);

  const excelInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const selectedSheet = workbook?.sheets[selectedSheetIdx] ?? null;

  const selectedCount = useMemo(
    () => previewRows.filter((r) => r.selected).length,
    [previewRows]
  );
  const duplicateCount = useMemo(
    () => previewRows.filter((r) => Boolean(r.duplicateReason)).length,
    [previewRows]
  );
  const reviewCount = useMemo(
    () => previewRows.filter((r) => r.confidence === 'perlu_cek').length,
    [previewRows]
  );

  if (!isAdmin) return null;

  const resetAll = () => {
    setStep('upload');
    setExcelFile(null);
    setWorkbook(null);
    setSelectedSheetIdx(0);
    setImageFiles([]);
    setImagePreviews([]);
    setHint('');
    setErrorText('');
    setProgressText('');
    setCleanResult(null);
    setPreviewRows([]);
    setDoneSummary(null);
  };

  const handleClose = () => {
    if (processing || saving) return;
    resetAll();
    onClose();
  };

  const handlePickExcel = async (file: File | null) => {
    if (!file) return;
    setErrorText('');
    if (file.size > 12 * 1024 * 1024) {
      setErrorText('Ukuran file terlalu besar (maks. 12 MB per file). Bagi file menjadi beberapa bagian lebih kecil.');
      return;
    }
    try {
      const parsed = await parseExcelFile(file);
      if (parsed.sheets.length === 0) {
        setErrorText('File Excel/CSV kosong atau tidak memiliki baris data yang bisa dibaca.');
        return;
      }
      setExcelFile(file);
      setWorkbook(parsed);
      setSelectedSheetIdx(0);
      setSourceMode('excel');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setErrorText(
        msg.includes('rusak')
          ? msg
          : 'File Excel/CSV tidak dapat dibuka. Pastikan formatnya .xlsx, .xls, atau .csv.'
      );
    }
  };

  const handlePickImages = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorText('');
    const picked = Array.from(fileList)
      .filter((f) => f.type.startsWith('image/') && f.size <= 12 * 1024 * 1024)
      .slice(0, 5);
    if (picked.length === 0) {
      setErrorText('Pilih file gambar berformat JPG, PNG, atau WEBP (maks. 12 MB per foto).');
      return;
    }
    setProcessing(true);
    setProgressText('Menyiapkan foto...');
    try {
      const compressed: Array<{ name: string; dataUrl: string }> = [];
      for (const f of picked) {
        const res = await compressLegacyImage(f);
        compressed.push({ name: f.name, dataUrl: res.dataUrl });
      }
      setImageFiles(picked);
      setImagePreviews(compressed);
      setSourceMode('image');
      setUseAi(true);
    } catch {
      setErrorText('Sebagian gambar gagal dibaca. Coba pilih ulang file JPG/PNG yang lebih kecil.');
    } finally {
      setProcessing(false);
      setProgressText('');
    }
  };

  const runCleanProcess = async (forceLocal = false) => {
    setErrorText('');
    if (sourceMode === 'excel') {
      if (!selectedSheet || !excelFile) {
        setErrorText('Pilih file Excel atau CSV terlebih dahulu.');
        return;
      }
      if (selectedSheet.rows.length === 0) {
        setErrorText('Lembar Excel ini tidak memiliki baris data di bawah judul kolom.');
        return;
      }
    } else if (imagePreviews.length === 0) {
      setErrorText('Pilih minimal 1 gambar/foto data lama terlebih dahulu.');
      return;
    }

    const runWithAi = !forceLocal && (useAi || sourceMode === 'image');
    if (runWithAi && !adminToken) {
      setErrorText('Sesi Admin tidak aktif. Silakan masuk ulang sebagai Admin/Manager.');
      return;
    }

    setProcessing(true);
    setProgressText(runWithAi ? 'Menghubungkan ke asisten AI...' : 'Merapikan data secara lokal...');

    try {
      if (!runWithAi && sourceMode === 'excel' && selectedSheet) {
        const localRes = cleanExcelLocally({
          headers: selectedSheet.headers,
          rows: selectedSheet.rows,
          sheetName: selectedSheet.name,
          categoryOption,
          existingState: state,
        });
        setCleanResult(localRes);
        setFinalCategory(localRes.category);
        setPreviewRows(localRes.rows);
        setStep('review');
        return;
      }

      const aiRes = await cleanLegacyWithAi({
        adminToken: adminToken || '',
        categoryOption,
        sourceType: sourceMode,
        fileName: sourceMode === 'excel' ? excelFile?.name || 'data.xlsx' : imageFiles[0]?.name || 'foto.jpg',
        sheetName: sourceMode === 'excel' ? selectedSheet?.name : undefined,
        hint: hint.trim() || undefined,
        ...(sourceMode === 'excel' && selectedSheet
          ? { headers: selectedSheet.headers, rows: selectedSheet.rows }
          : {
              images: imagePreviews.map((img) => ({
                imageBase64: img.dataUrl,
                mimeType: 'image/jpeg' as const,
              })),
            }),
        existingState: state,
        onProgress: setProgressText,
      });

      if (!aiRes.ok) {
        setErrorText(aiRes.error);
        return;
      }

      setCleanResult(aiRes.result);
      setFinalCategory(aiRes.result.category);
      setPreviewRows(aiRes.result.rows);
      setStep('review');
    } finally {
      setProcessing(false);
      setProgressText('');
    }
  };

  const updateRowField = (rowId: string, key: string, value: string, isNumber?: boolean) => {
    setPreviewRows((prev) =>
      prev.map((row) =>
        row.rowId === rowId
          ? {
              ...row,
              data: {
                ...row.data,
                [key]: isNumber ? Number(value) || 0 : value,
              },
            }
          : row
      )
    );
  };

  const toggleRow = (rowId: string) => {
    setPreviewRows((prev) =>
      prev.map((r) => (r.rowId === rowId ? { ...r, selected: !r.selected } : r))
    );
  };

  const toggleAllRows = (checked: boolean) => {
    setPreviewRows((prev) => prev.map((r) => ({ ...r, selected: checked })));
  };

  const handleSaveAndSync = async () => {
    if (selectedCount === 0) {
      setErrorText('Pilih minimal 1 baris data untuk disimpan.');
      return;
    }
    setSaving(true);
    setErrorText('');
    const catMeta = LEGACY_CATEGORY_META[finalCategory];
    const sourceLabel =
      sourceMode === 'excel'
        ? `${excelFile?.name || 'Excel'}${selectedSheet ? ` (${selectedSheet.name})` : ''}`
        : `${imageFiles.length} foto arsip`;

    try {
      const { nextState, delta, importedCount, droppedCount } = applyLegacyImportToState({
        state,
        category: finalCategory,
        rows: previewRows,
        actorName: actorName || 'Admin',
        fileName: sourceLabel,
      });

      onCommitImport(
        nextState,
        delta,
        `Import ${importedCount} data ${catMeta.label} berhasil ditambahkan.`
      );

      let driveArchived = 0;
      let driveError: string | undefined;
      if (archiveToDrive && adminToken && gasUrl.trim()) {
        const filesToArchive: File[] =
          sourceMode === 'excel' ? (excelFile ? [excelFile] : []) : imageFiles;
        const payloads = [];
        for (const f of filesToArchive) {
          payloads.push(await fileToDriveArchivePayload(f, catMeta.short));
        }
        const archRes = await archiveLegacyFilesToCloud({
          url: gasUrl,
          adminToken,
          actorName: actorName || 'Admin',
          categoryLabel: catMeta.label,
          files: payloads,
        });
        driveArchived = archRes.uploaded;
        if (!archRes.ok) driveError = archRes.error;
      }

      let cloudSynced = false;
      if (gasUrl.trim()) {
        try {
          await onTriggerCloudSync();
          cloudSynced = true;
        } catch {
          cloudSynced = false;
        }
      }

      setDoneSummary({
        importedCount,
        droppedCount,
        categoryLabel: catMeta.label,
        driveArchived,
        driveError,
        cloudSynced,
      });
      setStep('done');
      onNotify(
        `${importedCount} data ${catMeta.label} berhasil dirapikan & masuk ke sistem.`,
        'success'
      );
    } catch {
      setErrorText('Terjadi kendala saat menyimpan data. Silakan coba lagi.');
    } finally {
      setSaving(false);
    }
  };

  const activeMeta = LEGACY_CATEGORY_META[finalCategory];

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Import Data Lama (Excel & Gambar)"
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        {/* Stepper sederhana */}
        <div className="grid grid-cols-3 gap-2 text-xs">
          {[
            { id: 'upload', label: '1. Pilih File / Foto' },
            { id: 'review', label: '2. Periksa Hasil Rapi' },
            { id: 'done', label: '3. Selesai & Sinkron' },
          ].map((s) => {
            const active = step === s.id;
            const passed =
              (s.id === 'upload' && (step === 'review' || step === 'done')) ||
              (s.id === 'review' && step === 'done');
            return (
              <div
                key={s.id}
                className={`rounded-xl border px-3 py-2 text-center font-semibold transition-colors ${
                  active
                    ? 'border-red-700 bg-red-50 text-red-900'
                    : passed
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-slate-50 text-slate-500'
                }`}
              >
                {s.label}
              </div>
            );
          })}
        </div>

        {errorText && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 flex items-start gap-2 text-xs text-red-800">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
            <div className="space-y-1.5">
              <p className="font-medium leading-relaxed">{errorText}</p>
              {step === 'upload' && sourceMode === 'excel' && selectedSheet && (
                <button
                  type="button"
                  onClick={() => void runCleanProcess(true)}
                  className="underline font-bold text-red-900"
                >
                  Coba Rapikan Lokal (Tanpa AI)
                </button>
              )}
            </div>
          </div>
        )}

        {/* LANGKAH 1: PILIH FILE EXCEL ATAU GAMBAR */}
        {step === 'upload' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 leading-relaxed">
              Khusus <strong>Admin / Manager</strong>. Unggah file Excel/CSV lama atau foto catatan/buku kas/tabel yang masih berantakan. Sistem dan AI akan merapikannya secara otomatis agar langsung siap masuk ke aplikasi, <strong>Google Spreadsheet</strong>, dan <strong>Google Drive</strong>.
            </div>

            {/* Pilihan sumber */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setSourceMode('excel');
                  setErrorText('');
                }}
                className={`min-h-[48px] flex items-center justify-center gap-2 rounded-xl border px-3 text-xs font-bold transition-colors ${
                  sourceMode === 'excel'
                    ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <FileSpreadsheet className="w-4 h-4" />
                File Excel / CSV
              </button>
              <button
                type="button"
                onClick={() => {
                  setSourceMode('image');
                  setUseAi(true);
                  setErrorText('');
                }}
                className={`min-h-[48px] flex items-center justify-center gap-2 rounded-xl border px-3 text-xs font-bold transition-colors ${
                  sourceMode === 'image'
                    ? 'border-red-700 bg-red-50 text-red-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <ImageIcon className="w-4 h-4" />
                Foto / Gambar Tabel
              </button>
            </div>

            {/* Area upload */}
            {sourceMode === 'excel' ? (
              <div className="space-y-3">
                <input
                  ref={excelInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                  className="hidden"
                  onChange={(e) => {
                    void handlePickExcel(e.target.files?.[0] || null);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => excelInputRef.current?.click()}
                  className="w-full rounded-2xl border-2 border-dashed border-slate-300 bg-white hover:border-emerald-600 hover:bg-emerald-50/40 p-6 flex flex-col items-center gap-2 text-center transition-colors"
                >
                  <Upload className="w-7 h-7 text-emerald-700" />
                  <span className="text-sm font-bold text-slate-900">
                    {excelFile ? excelFile.name : 'Klik untuk pilih file Excel / CSV'}
                  </span>
                  <span className="text-xs text-slate-500">
                    Format .xlsx, .xls, atau .csv — judul berantakan, baris kosong, atau kolom acak tetap bisa dirapikan
                  </span>
                </button>

                {workbook && workbook.sheets.length > 0 && (
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800">
                        Lembar ditemukan ({workbook.sheets.length}):
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {selectedSheet?.rows.length || 0} baris data · {selectedSheet?.headers.length || 0} kolom
                      </span>
                    </div>
                    {workbook.sheets.length > 1 && (
                      <div className="flex flex-wrap gap-1.5">
                        {workbook.sheets.map((sh, idx) => (
                          <button
                            key={sh.name}
                            type="button"
                            onClick={() => setSelectedSheetIdx(idx)}
                            className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                              selectedSheetIdx === idx
                                ? 'border-emerald-700 bg-emerald-700 text-white'
                                : 'border-slate-200 bg-slate-50 text-slate-700'
                            }`}
                          >
                            {sh.name} ({sh.rows.length})
                          </button>
                        ))}
                      </div>
                    )}
                    {selectedSheet && (
                      <p className="text-[11px] text-slate-500 truncate">
                        Judul terdeteksi: {selectedSheet.headers.slice(0, 8).join(', ')}
                        {selectedSheet.headers.length > 8 ? ` +${selectedSheet.headers.length - 8} kolom lagi` : ''}
                      </p>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    void handlePickImages(e.target.files);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="w-full rounded-2xl border-2 border-dashed border-slate-300 bg-white hover:border-red-600 hover:bg-red-50/40 p-6 flex flex-col items-center gap-2 text-center transition-colors"
                >
                  <ImageIcon className="w-7 h-7 text-red-700" />
                  <span className="text-sm font-bold text-slate-900">
                    {imagePreviews.length > 0
                      ? `${imagePreviews.length} foto dipilih (klik untuk ganti)`
                      : 'Klik untuk pilih foto buku / catatan / tabel lama'}
                  </span>
                  <span className="text-xs text-slate-500">
                    Maksimal 5 gambar (JPG/PNG/WEBP) — tulisan tangan, foto layar Excel, nota &amp; buku kas didukung
                  </span>
                </button>

                {imagePreviews.length > 0 && (
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {imagePreviews.map((img, i) => (
                      <div key={img.name + i} className="relative rounded-lg overflow-hidden border border-slate-200 bg-slate-100 aspect-square">
                        <img src={img.dataUrl} alt={img.name} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          aria-label={`Hapus foto ${img.name}`}
                          onClick={() => {
                            setImagePreviews((prev) => prev.filter((_, idx) => idx !== i));
                            setImageFiles((prev) => prev.filter((_, idx) => idx !== i));
                          }}
                          className="absolute top-1 right-1 w-6 h-6 rounded-full bg-slate-900/80 text-white flex items-center justify-center"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Pengaturan sederhana */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="legacy-category" className="block text-xs font-bold text-slate-700 mb-1">
                  Jenis Data Tujuan
                </label>
                <select
                  id="legacy-category"
                  value={categoryOption}
                  onChange={(e) => setCategoryOption(e.target.value as LegacyCategoryOption)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-200"
                >
                  <option value="auto">Deteksi Otomatis (Direkomendasikan)</option>
                  {LEGACY_CATEGORY_LIST.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label} → Sheet {cat.sheetName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="legacy-hint" className="block text-xs font-bold text-slate-700 mb-1">
                  Catatan Tambahan (Opsional)
                </label>
                <input
                  id="legacy-hint"
                  type="text"
                  value={hint}
                  onChange={(e) => setHint(e.target.value)}
                  placeholder="Contoh: ini rekap penjualan bulan Mei 2025"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-200"
                />
              </div>
            </div>

            {sourceMode === 'excel' && (
              <label className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useAi}
                  onChange={(e) => setUseAi(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-red-700"
                />
                <span className="text-xs text-slate-800 leading-relaxed">
                  <strong>Rapikan dengan AI (Direkomendasikan)</strong> — otomatis memahami kolom yang rancu, singkatan, tanggal campur, atau format harga tidak seragam. Matikan jika ingin proses cepat lokal tanpa AI.
                </span>
              </label>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
              {sourceMode === 'excel' && selectedSheet && useAi && (
                <button
                  type="button"
                  disabled={processing}
                  onClick={() => void runCleanProcess(true)}
                  className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Rapikan Lokal Saja
                </button>
              )}
              <button
                type="button"
                disabled={processing || (sourceMode === 'excel' ? !selectedSheet : imagePreviews.length === 0)}
                onClick={() => void runCleanProcess(false)}
                className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-red-700 px-5 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-45"
              >
                {processing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {progressText || 'Memproses...'}
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    Analisis &amp; Rapikan Data
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* LANGKAH 2: PERIKSA HASIL & EDIT CEPAT */}
        {step === 'review' && cleanResult && (
          <div className="space-y-3.5">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-emerald-950 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                  {cleanResult.usedAi ? 'Hasil Dirapikan oleh AI' : 'Hasil Dirapikan Otomatis (Lokal)'}
                </p>
                <span className="text-[11px] font-semibold text-emerald-800">
                  Target: {activeMeta.label} ({activeMeta.sheetName})
                </span>
              </div>
              <p className="text-xs text-emerald-900 leading-relaxed">{cleanResult.summary}</p>
              {cleanResult.warnings.length > 0 && (
                <ul className="list-disc list-inside text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 space-y-0.5 mt-1">
                  {cleanResult.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={previewRows.length > 0 && selectedCount === previewRows.length}
                    onChange={(e) => toggleAllRows(e.target.checked)}
                    className="h-4 w-4 accent-emerald-700"
                  />
                  Pilih Semua ({selectedCount}/{previewRows.length})
                </label>
                {duplicateCount > 0 && (
                  <span className="text-amber-800 font-medium">{duplicateCount} mirip data lama</span>
                )}
                {reviewCount > 0 && (
                  <span className="text-red-700 font-medium">{reviewCount} perlu dicek</span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500">Ubah tujuan:</span>
                <select
                  value={finalCategory}
                  onChange={(e) => setFinalCategory(e.target.value as LegacyCategory)}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-800"
                >
                  {LEGACY_CATEGORY_LIST.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Tabel hasil rapi yang bisa langsung diedit */}
            <div className="rounded-xl border border-slate-200 overflow-x-auto max-h-[340px]">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="sticky top-0 bg-slate-100 text-slate-700 border-b border-slate-200">
                  <tr>
                    <th className="p-2 w-8 text-center">✓</th>
                    {activeMeta.columns.map((col) => (
                      <th key={col.key} className="p-2 font-bold whitespace-nowrap">
                        {col.label}
                      </th>
                    ))}
                    <th className="p-2 font-bold whitespace-nowrap">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {previewRows.map((row) => {
                    const rowTone = row.duplicateReason
                      ? 'bg-amber-50/60'
                      : row.confidence === 'perlu_cek'
                        ? 'bg-red-50/40'
                        : '';
                    return (
                      <tr key={row.rowId} className={rowTone}>
                        <td className="p-2 text-center align-top">
                          <input
                            type="checkbox"
                            checked={row.selected}
                            onChange={() => toggleRow(row.rowId)}
                            className="h-4 w-4 accent-emerald-700 mt-1"
                          />
                        </td>
                        {activeMeta.columns.map((col) => (
                          <td key={col.key} className="p-1.5 align-top min-w-[100px]">
                            {col.type === 'select' && col.options ? (
                              <select
                                value={String(row.data[col.key] ?? col.options[0])}
                                onChange={(e) => updateRowField(row.rowId, col.key, e.target.value)}
                                className="w-full rounded-md border border-slate-200 bg-white px-1.5 py-1 text-xs"
                              >
                                {col.options.map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type={col.type === 'number' ? 'number' : 'text'}
                                value={String(row.data[col.key] ?? '')}
                                onChange={(e) =>
                                  updateRowField(row.rowId, col.key, e.target.value, col.type === 'number')
                                }
                                className="w-full rounded-md border border-slate-200 bg-white px-1.5 py-1 text-xs tabular-nums"
                              />
                            )}
                          </td>
                        ))}
                        <td className="p-2 align-top text-[11px] text-slate-600 min-w-[140px]">
                          {row.duplicateReason ? (
                            <span className="font-semibold text-amber-800">{row.duplicateReason}</span>
                          ) : row.confidence === 'perlu_cek' ? (
                            <span className="font-semibold text-red-700">{row.sourceNote}</span>
                          ) : (
                            <span>{row.sourceNote}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {previewRows.length === 0 && (
                    <tr>
                      <td
                        colSpan={activeMeta.columns.length + 2}
                        className="p-6 text-center text-slate-500"
                      >
                        Tidak ada baris data yang terbaca. Coba kembali dan pilih lembar lain atau tambahkan catatan singkat.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={archiveToDrive}
                onChange={(e) => setArchiveToDrive(e.target.checked)}
                className="h-4 w-4 accent-emerald-700"
              />
              <span>
                Simpan file asli ({sourceMode === 'excel' ? excelFile?.name : `${imageFiles.length} foto`}) ke arsip <strong>Google Drive</strong> (folder <code className="font-mono">arsip/import-lama</code>)
              </span>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={saving}
                onClick={() => setStep('upload')}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ArrowLeft className="w-4 h-4" />
                Kembali
              </button>
              <button
                type="button"
                disabled={saving || selectedCount === 0}
                onClick={() => void handleSaveAndSync()}
                className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-45"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Menyimpan &amp; Sinkronisasi...
                  </>
                ) : (
                  <>
                    <CloudUpload className="w-4 h-4" />
                    Simpan &amp; Sinkronkan ({selectedCount} Data)
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* LANGKAH 3: SELESAI */}
        {step === 'done' && doneSummary && (
          <div className="space-y-4 py-2 text-center">
            <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div className="space-y-1">
              <h4 className="text-base font-bold text-slate-900">
                Data Lama Berhasil Masuk &amp; Rapi
              </h4>
              <p className="text-xs text-slate-600 leading-relaxed max-w-md mx-auto">
                Sebanyak <strong>{doneSummary.importedCount} baris</strong> kategori{' '}
                <strong>{doneSummary.categoryLabel}</strong> sudah masuk ke aplikasi, tersinkron real-time ke seluruh perangkat, dan dijadwalkan masuk ke <strong>Google Spreadsheet</strong>.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 space-y-1 max-w-md mx-auto text-left">
              <p>
                • <strong>Google Spreadsheet:</strong>{' '}
                {doneSummary.cloudSynced
                  ? 'Sinkronisasi ke akun pusat sudah dijalankan.'
                  : 'Tersimpan di antrean siap kirim ke akun pusat.'}
              </p>
              <p>
                • <strong>Arsip File Asli di Drive:</strong>{' '}
                {doneSummary.driveError
                  ? `Belum terunggah (${doneSummary.driveError})`
                  : doneSummary.driveArchived > 0
                    ? `${doneSummary.driveArchived} file asli tersimpan di arsip/import-lama.`
                    : 'Tidak diarsipkan (opsi dimatikan / Cloud belum aktif).'}
              </p>
              {doneSummary.droppedCount > 0 && (
                <p className="text-amber-800">
                  • <strong>Catatan Kapasitas:</strong> {doneSummary.droppedCount} baris terlama melebihi batas tampilan lokal perangkat (data tetap bisa dikirim lewat Spreadsheet).
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={resetAll}
                className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Import File / Foto Lain
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="min-h-[42px] rounded-xl bg-slate-900 px-5 text-xs font-bold text-white hover:bg-slate-800"
              >
                Selesai
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
