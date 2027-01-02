import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Plus,
  Search,
  Sparkles,
  Sprout,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import type { Product, RdkkRecipient, SubsidyRecord } from '../types';
import {
  downloadRdkkExcelTemplate,
  mergeRdkkCandidatesIntoState,
  parseAnyRdkkFile,
  type ParsedRdkkCandidate,
} from '../lib/rdkkImport';
import { getRdkkFarmerQuotaSummary } from '../lib/subsidyRules';

interface RdkkManagementPanelProps {
  recipients: RdkkRecipient[];
  records: SubsidyRecord[];
  products: Product[];
  isAdmin: boolean;
  readOnly: boolean;
  adminToken?: string | null;
  onSaveRdkk: (nextList: RdkkRecipient[], summary: string) => void;
  onRemoveRdkk: (id: string) => void;
  onSelectFarmerForRedeem: (farmer: RdkkRecipient) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const RdkkManagementPanel: React.FC<RdkkManagementPanelProps> = ({
  recipients,
  records,
  products,
  isAdmin,
  readOnly,
  adminToken,
  onSaveRdkk,
  onRemoveRdkk,
  onSelectFarmerForRedeem,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [poktanFilter, setPoktanFilter] = useState('ALL');
  const [showUploadBox, setShowUploadBox] = useState(recipients.length === 0);
  const [showManualAdd, setShowManualAdd] = useState(false);

  // Upload & AI parse state
  const [uploadMode, setUploadMode] = useState<'file' | 'text'>('file');
  const [pastedText, setPastedText] = useState('');
  const [aiHint, setAiHint] = useState('');
  const [forceAi, setForceAi] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [mergeMode, setMergeMode] = useState<'upsert' | 'replace'>('upsert');
  const [previewSummary, setPreviewSummary] = useState('');
  const [previewWarnings, setPreviewWarnings] = useState<string[]>([]);
  const [previewRecords, setPreviewRecords] = useState<ParsedRdkkCandidate[]>([]);

  // Manual quick add farmer state
  const [mNik, setMNik] = useState('');
  const [mNama, setMNama] = useState('');
  const [mPoktan, setMPoktan] = useState('');
  const [mGapoktan, setMGapoktan] = useState('');
  const [mDesa, setMDesa] = useState('');
  const [mKomoditas, setMKomoditas] = useState('Padi');
  const [mLuas, setMLuas] = useState('0.5');
  const [mUrea, setMUrea] = useState('150');
  const [mNpk, setMNpk] = useState('150');
  const [mNpkKhusus, setMNpkKhusus] = useState('0');
  const [mOrganik, setMOrganik] = useState('0');

  const poktanGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        count: number;
        totalUreaKg: number;
        totalNpkKg: number;
        totalSisaKg: number;
      }
    >();
    for (const r of recipients) {
      const poktan = (r.kelompokTani || 'Umum').trim() || 'Umum';
      const summary = getRdkkFarmerQuotaSummary(r, records, products);
      const cur = map.get(poktan) || {
        name: poktan,
        count: 0,
        totalUreaKg: 0,
        totalNpkKg: 0,
        totalSisaKg: 0,
      };
      cur.count += 1;
      cur.totalUreaKg += r.kuotaUreaKg || 0;
      cur.totalNpkKg += r.kuotaNpkKg || 0;
      cur.totalSisaKg += summary.totalSisaKg;
      map.set(poktan, cur);
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'id'));
  }, [recipients, records, products]);

  const totals = useMemo(() => {
    let totalQuotaKg = 0;
    let totalSisaKg = 0;
    for (const r of recipients) {
      const sum = getRdkkFarmerQuotaSummary(r, records, products);
      totalQuotaKg += sum.totalKuotaKg;
      totalSisaKg += sum.totalSisaKg;
    }
    return {
      farmers: recipients.length,
      poktanCount: poktanGroups.length,
      totalQuotaKg,
      totalSisaKg,
    };
  }, [recipients, records, products, poktanGroups.length]);

  const filteredRecipients = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qDigits = search.replace(/\D/g, '');
    return recipients.filter((r) => {
      if (poktanFilter !== 'ALL' && (r.kelompokTani || 'Umum') !== poktanFilter) {
        return false;
      }
      if (!q) return true;
      if (qDigits && (r.nik.includes(qDigits) || (r.noKk || '').includes(qDigits))) return true;
      return (
        r.nama.toLowerCase().includes(q) ||
        (r.kelompokTani || '').toLowerCase().includes(q) ||
        (r.gapoktan || '').toLowerCase().includes(q) ||
        (r.desa || '').toLowerCase().includes(q) ||
        (r.komoditas || '').toLowerCase().includes(q)
      );
    });
  }, [recipients, poktanFilter, search]);

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isAdmin || readOnly) return;

    setParsing(true);
    setPreviewRecords([]);
    setPreviewWarnings([]);
    setPreviewSummary('');
    try {
      const res = await parseAnyRdkkFile({
        file,
        hint: aiHint.trim() || undefined,
        forceAi,
        adminToken,
      });
      setPreviewRecords(res.records);
      setPreviewSummary(res.summary);
      setPreviewWarnings(res.warnings);
      onNotify(`${res.records.length} data petani RDKK berhasil dibaca (${res.method === 'ai' ? 'AI' : 'Tabel'}). Periksa lalu klik Simpan.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal membaca file RDKK.', 'error');
    } finally {
      setParsing(false);
    }
  };

  const handleTextParse = async () => {
    if (!pastedText.trim() || !isAdmin || readOnly) return;
    setParsing(true);
    setPreviewRecords([]);
    setPreviewWarnings([]);
    setPreviewSummary('');
    try {
      const res = await parseAnyRdkkFile({
        rawText: pastedText,
        hint: aiHint.trim() || undefined,
        forceAi: true,
        adminToken,
      });
      setPreviewRecords(res.records);
      setPreviewSummary(res.summary);
      setPreviewWarnings(res.warnings);
      onNotify(`${res.records.length} data petani berhasil diekstrak dari teks.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengekstrak teks RDKK.', 'error');
    } finally {
      setParsing(false);
    }
  };

  const updatePreviewCandidate = (idx: number, patch: Partial<ParsedRdkkCandidate>) => {
    setPreviewRecords((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
  };

  const handleCommitPreview = () => {
    if (previewRecords.length === 0 || !isAdmin || readOnly) return;
    const merged = mergeRdkkCandidatesIntoState({
      existing: recipients,
      candidates: previewRecords,
      mode: mergeMode,
      uploadedBy: 'Admin e-RDKK',
    });
    if (merged.added === 0 && merged.updated === 0) {
      onNotify('Tidak ada baris dengan NIK 16 digit valid untuk disimpan. Lengkapi NIK pada pratinjau terlebih dahulu.', 'warning');
      return;
    }
    const summaryMsg =
      mergeMode === 'replace'
        ? `Mengganti master RDKK (${merged.added} petani)`
        : `Import RDKK (+${merged.added} baru, ${merged.updated} diperbarui)`;
    onSaveRdkk(merged.nextList, summaryMsg);
    setPreviewRecords([]);
    setPreviewSummary('');
    setPreviewWarnings([]);
    setPastedText('');
    setShowUploadBox(false);
    if (merged.skippedInvalid > 0) {
      onNotify(
        `${merged.added + merged.updated} petani RDKK disimpan (${merged.skippedInvalid} baris dilewati karena NIK belum 16 digit).`,
        'warning'
      );
    } else {
      onNotify(`${merged.added + merged.updated} data petani e-RDKK berhasil disimpan.`, 'success');
    }
  };

  const handleManualAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || readOnly) return;
    const nikClean = mNik.replace(/\D/g, '');
    if (nikClean.length !== 16) {
      onNotify('NIK petani harus 16 digit angka.', 'error');
      return;
    }
    if (!mNama.trim()) {
      onNotify('Nama petani wajib diisi.', 'error');
      return;
    }
    const merged = mergeRdkkCandidatesIntoState({
      existing: recipients,
      candidates: [
        {
          nik: nikClean,
          nama: mNama.trim(),
          noKk: '',
          kelompokTani: mPoktan.trim() || 'Umum',
          gapoktan: mGapoktan.trim(),
          desa: mDesa.trim(),
          kecamatan: '',
          komoditas: mKomoditas.trim() || 'Padi',
          luasLahanHa: Math.max(0, Number(mLuas.replace(',', '.')) || 0),
          musimTanam: String(new Date().getFullYear()),
          kuotaUreaKg: Math.max(0, Math.round(Number(mUrea) || 0)),
          kuotaNpkKg: Math.max(0, Math.round(Number(mNpk) || 0)),
          kuotaNpkKhususKg: Math.max(0, Math.round(Number(mNpkKhusus) || 0)),
          kuotaOrganikKg: Math.max(0, Math.round(Number(mOrganik) || 0)),
          confidence: 'tinggi',
          sourceNote: 'Input manual Admin',
        },
      ],
      mode: 'upsert',
      uploadedBy: 'Admin Manual',
    });
    onSaveRdkk(merged.nextList, `Tambah/Update RDKK ${mNama.trim()}`);
    setMNik('');
    setMNama('');
    setShowManualAdd(false);
    onNotify(`Data e-RDKK ${mNama.trim()} berhasil disimpan.`, 'success');
  };

  return (
    <div className="space-y-4">
      {/* KPI & Action Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
          <p className="text-[11px] font-semibold text-slate-500">Petani e-RDKK</p>
          <p className="mt-1 text-xl font-black text-slate-900 tabular-nums">{totals.farmers}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
          <p className="text-[11px] font-semibold text-slate-500">Kelompok Tani (Poktan)</p>
          <p className="mt-1 text-xl font-black text-emerald-700 tabular-nums">{totals.poktanCount}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
          <p className="text-[11px] font-semibold text-slate-500">Total Alokasi Pupuk</p>
          <p className="mt-1 text-xl font-black text-slate-900 tabular-nums">
            {totals.totalQuotaKg.toLocaleString('id-ID')} <span className="text-xs font-bold">kg</span>
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
          <p className="text-[11px] font-semibold text-slate-500">Sisa Kuota Tersedia</p>
          <p className="mt-1 text-xl font-black text-blue-700 tabular-nums">
            {totals.totalSisaKg.toLocaleString('id-ID')} <span className="text-xs font-bold">kg</span>
          </p>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && !readOnly && (
            <>
              <button
                type="button"
                onClick={() => {
                  setShowUploadBox((v) => !v);
                  setShowManualAdd(false);
                }}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-800"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload RDKK (Format Apapun + AI)
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowManualAdd((v) => !v);
                  setShowUploadBox(false);
                }}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Petani Manual
              </button>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={() => void downloadRdkkExcelTemplate(recipients)}
          className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
        >
          <Download className="w-3.5 h-3.5" />
          {recipients.length > 0 ? 'Export Excel e-RDKK' : 'Download Template Excel'}
        </button>
      </div>

      {/* Multi-Format RDKK Upload + AI Parser Box */}
      {isAdmin && !readOnly && showUploadBox && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-emerald-700" />
                Import Data e-RDKK Fleksibel (Bisa Format Apapun)
              </h4>
              <p className="mt-0.5 text-xs text-slate-600">
                Mendukung file <strong>Excel (.xlsx / .xls), CSV, PDF cetakan RDKK, Word (.docx), foto/scan printout, JSON, atau tempel teks langsung</strong>. Tabel standar dibaca instan; dokumen PDF/foto/kolom acak otomatis dibaca oleh AI.
              </p>
            </div>
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setUploadMode('file')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                  uploadMode === 'file' ? 'bg-emerald-700 text-white' : 'text-slate-600'
                }`}
              >
                Upload File
              </button>
              <button
                type="button"
                onClick={() => setUploadMode('text')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                  uploadMode === 'text' ? 'bg-emerald-700 text-white' : 'text-slate-600'
                }`}
              >
                Tempel Teks
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Konteks / Nama Poktan / Desa Default (opsional)
              </label>
              <input
                type="text"
                value={aiHint}
                onChange={(e) => setAiHint(e.target.value)}
                placeholder="Misal: Poktan Sri Rejeki Desa Sumberarum MT 2026..."
                className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 text-xs"
              />
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer pb-2">
                <input
                  type="checkbox"
                  checked={forceAi}
                  onChange={(e) => setForceAi(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                />
                <span>Paksa baca dengan AI (untuk format Excel unik)</span>
              </label>
            </div>
          </div>

          {uploadMode === 'file' ? (
            <label
              className={`flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-emerald-300 bg-white px-4 py-6 text-center transition-colors ${
                parsing ? 'opacity-60 pointer-events-none' : 'cursor-pointer hover:bg-emerald-50/40'
              }`}
            >
              <FileSpreadsheet className="w-7 h-7 text-emerald-700" />
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-slate-900">
                  {parsing
                    ? 'Sedang membaca & mengekstrak daftar petani RDKK...'
                    : 'Klik untuk Pilih File RDKK (Excel / CSV / PDF / DOCX / Foto / TXT / JSON)'}
                </p>
                <p className="text-[11px] text-slate-500">
                  Otomatis mengenali NIK, Nama, Kelompok Tani, Gapoktan, Luas Lahan, & Kuota Urea/NPK/Organik
                </p>
              </div>
              <input
                type="file"
                accept=".xlsx,.xls,.xlsb,.ods,.csv,.tsv,.pdf,.docx,.txt,.json,image/*"
                className="hidden"
                disabled={parsing}
                onChange={handleFileSelected}
              />
            </label>
          ) : (
            <div className="space-y-2">
              <textarea
                rows={5}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder="Tempelkan salinan tabel RDKK dari Excel, PDF, WhatsApp, atau JSON di sini..."
                className="w-full rounded-xl border border-slate-200 bg-white p-3 text-xs font-mono"
              />
              <button
                type="button"
                disabled={parsing || !pastedText.trim()}
                onClick={handleTextParse}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-45"
              >
                <FileText className="w-3.5 h-3.5" />
                {parsing ? 'Memproses AI...' : 'Ekstrak Data RDKK dari Teks'}
              </button>
            </div>
          )}

          {/* Preview parsed RDKK table */}
          {previewRecords.length > 0 && (
            <div className="rounded-2xl border border-emerald-300 bg-white p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-emerald-900 inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                    Pratinjau Hasil Pembacaan ({previewRecords.length} petani)
                  </p>
                  {previewSummary && (
                    <p className="text-[11px] text-slate-600 mt-0.5">{previewSummary}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={mergeMode}
                    onChange={(e) => setMergeMode(e.target.value as 'upsert' | 'replace')}
                    className="min-h-[34px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-semibold"
                  >
                    <option value="upsert">Gabung / Update NIK yang sama</option>
                    <option value="replace">Ganti seluruh data RDKK lama</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleCommitPreview}
                    className="min-h-[34px] rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                  >
                    Simpan ke Master e-RDKK
                  </button>
                </div>
              </div>

              {previewWarnings.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 space-y-0.5">
                  {previewWarnings.map((w, idx) => (
                    <p key={idx}>• {w}</p>
                  ))}
                </div>
              )}

              <div className="overflow-x-auto max-h-72 border border-slate-200 rounded-xl clean-scroll">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-slate-50 text-slate-600 sticky top-0">
                    <tr>
                      <th className="px-2.5 py-2 font-bold">NIK (16 digit)</th>
                      <th className="px-2.5 py-2 font-bold">Nama Petani</th>
                      <th className="px-2.5 py-2 font-bold">Kelompok Tani</th>
                      <th className="px-2.5 py-2 font-bold">Urea (Kg)</th>
                      <th className="px-2.5 py-2 font-bold">NPK (Kg)</th>
                      <th className="px-2.5 py-2 font-bold">Org (Kg)</th>
                      <th className="px-2.5 py-2 font-bold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {previewRecords.map((rec, idx) => {
                      const validNik = rec.nik.replace(/\D/g, '').length === 16;
                      return (
                        <tr key={idx} className={validNik ? '' : 'bg-amber-50/50'}>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={rec.nik}
                              maxLength={16}
                              onChange={(e) =>
                                updatePreviewCandidate(idx, {
                                  nik: e.target.value.replace(/\D/g, '').slice(0, 16),
                                })
                              }
                              className={`w-36 rounded border px-1.5 py-1 font-mono text-[11px] ${
                                validNik ? 'border-slate-200' : 'border-amber-400 bg-white'
                              }`}
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={rec.nama}
                              onChange={(e) => updatePreviewCandidate(idx, { nama: e.target.value })}
                              className="w-36 rounded border border-slate-200 px-1.5 py-1 text-[11px]"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={rec.kelompokTani}
                              onChange={(e) =>
                                updatePreviewCandidate(idx, { kelompokTani: e.target.value })
                              }
                              className="w-32 rounded border border-slate-200 px-1.5 py-1 text-[11px]"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="number"
                              min={0}
                              value={rec.kuotaUreaKg}
                              onChange={(e) =>
                                updatePreviewCandidate(idx, {
                                  kuotaUreaKg: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-16 rounded border border-slate-200 px-1.5 py-1 tabular-nums"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="number"
                              min={0}
                              value={rec.kuotaNpkKg}
                              onChange={(e) =>
                                updatePreviewCandidate(idx, {
                                  kuotaNpkKg: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-16 rounded border border-slate-200 px-1.5 py-1 tabular-nums"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="number"
                              min={0}
                              value={rec.kuotaOrganikKg}
                              onChange={(e) =>
                                updatePreviewCandidate(idx, {
                                  kuotaOrganikKg: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-16 rounded border border-slate-200 px-1.5 py-1 tabular-nums"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <span
                              className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                validNik
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-amber-100 text-amber-900'
                              }`}
                            >
                              {validNik ? 'Siap' : 'NIK < 16'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Manual Quick Add Form */}
      {isAdmin && !readOnly && showManualAdd && (
        <form
          onSubmit={handleManualAdd}
          className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3"
        >
          <h4 className="text-xs font-bold text-slate-900">Tambah / Perbarui Petani RDKK Manual</h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              inputMode="numeric"
              maxLength={16}
              required
              value={mNik}
              onChange={(e) => setMNik(e.target.value.replace(/\D/g, '').slice(0, 16))}
              placeholder="NIK 16 digit"
              className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-mono"
            />
            <input
              type="text"
              required
              value={mNama}
              onChange={(e) => setMNama(e.target.value)}
              placeholder="Nama Lengkap Petani"
              className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs"
            />
            <input
              type="text"
              required
              value={mPoktan}
              onChange={(e) => setMPoktan(e.target.value)}
              placeholder="Nama Kelompok Tani (Poktan)"
              className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs"
            />
            <input
              type="text"
              value={mGapoktan}
              onChange={(e) => setMGapoktan(e.target.value)}
              placeholder="Gapoktan (opsional)"
              className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs"
            />
            <input
              type="text"
              value={mDesa}
              onChange={(e) => setMDesa(e.target.value)}
              placeholder="Desa / Kecamatan"
              className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={mKomoditas}
                onChange={(e) => setMKomoditas(e.target.value)}
                placeholder="Komoditas"
                className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs"
              />
              <input
                type="text"
                value={mLuas}
                onChange={(e) => setMLuas(e.target.value)}
                placeholder="Luas (Ha)"
                className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs tabular-nums"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <label className="text-[11px] font-semibold text-slate-600">
              Kuota Urea (Kg)
              <input
                type="number"
                min={0}
                value={mUrea}
                onChange={(e) => setMUrea(e.target.value)}
                className="mt-1 w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs tabular-nums"
              />
            </label>
            <label className="text-[11px] font-semibold text-slate-600">
              Kuota NPK Phonska (Kg)
              <input
                type="number"
                min={0}
                value={mNpk}
                onChange={(e) => setMNpk(e.target.value)}
                className="mt-1 w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs tabular-nums"
              />
            </label>
            <label className="text-[11px] font-semibold text-slate-600">
              Kuota NPK Khusus (Kg)
              <input
                type="number"
                min={0}
                value={mNpkKhusus}
                onChange={(e) => setMNpkKhusus(e.target.value)}
                className="mt-1 w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs tabular-nums"
              />
            </label>
            <label className="text-[11px] font-semibold text-slate-600">
              Kuota Organik (Kg)
              <input
                type="number"
                min={0}
                value={mOrganik}
                onChange={(e) => setMOrganik(e.target.value)}
                className="mt-1 w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs tabular-nums"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowManualAdd(false)}
              className="min-h-[36px] rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              className="min-h-[36px] rounded-xl bg-emerald-700 px-4 text-xs font-bold text-white hover:bg-emerald-800"
            >
              Simpan Petani RDKK
            </button>
          </div>
        </form>
      )}

      {/* Poktan Filter Chips */}
      {poktanGroups.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-slate-800 inline-flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-emerald-700" />
              Kelompok Tani Terdaftar
            </p>
            <button
              type="button"
              onClick={() => setPoktanFilter('ALL')}
              className={`text-[11px] font-semibold ${
                poktanFilter === 'ALL' ? 'text-emerald-700 font-bold' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Tampilkan Semua ({recipients.length})
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {poktanGroups.map((g) => {
              const active = poktanFilter === g.name;
              return (
                <button
                  key={g.name}
                  type="button"
                  onClick={() => setPoktanFilter(active ? 'ALL' : g.name)}
                  className={`rounded-xl border px-3 py-1.5 text-left text-xs transition-colors ${
                    active
                      ? 'border-emerald-700 bg-emerald-50 text-emerald-950 font-bold'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span>{g.name}</span>
                  <span className="ml-1.5 text-[10px] font-semibold text-slate-500">
                    ({g.count} petani · sisa {g.totalSisaKg.toLocaleString('id-ID')} kg)
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* RDKK Directory Table */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sprout className="w-4 h-4 text-emerald-700" />
            <h4 className="text-sm font-bold text-slate-900">
              Daftar Penerima e-RDKK ({filteredRecipients.length})
            </h4>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari NIK / Nama / Poktan / Desa..."
                className="w-full min-h-[36px] rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs focus:bg-white"
              />
            </div>
            <div className="inline-flex items-center gap-1 text-[11px] text-slate-500">
              <Filter className="w-3.5 h-3.5" />
            </div>
          </div>
        </div>

        {filteredRecipients.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            {recipients.length === 0
              ? 'Belum ada data e-RDKK tersimpan. Admin/Manajer dapat meng-upload file RDKK (Excel, CSV, PDF, Word, Foto, atau Teks) di atas.'
              : 'Tidak ada petani e-RDKK yang cocok dengan filter pencarian.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto clean-scroll">
            {filteredRecipients.map((r) => {
              const summary = getRdkkFarmerQuotaSummary(r, records, products);
              return (
                <div
                  key={r.id}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xs font-bold text-slate-900">{r.nama}</p>
                      <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                        {r.kelompokTani || 'Umum'}
                      </span>
                      {r.komoditas && (
                        <span className="text-[10px] font-semibold text-slate-500">
                          · {r.komoditas}
                          {r.luasLahanHa ? ` (${r.luasLahanHa} Ha)` : ''}
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-[11px] text-slate-600">
                      NIK {r.nik}
                      {r.desa ? ` · ${r.desa}` : ''}
                      {r.gapoktan ? ` · ${r.gapoktan}` : ''}
                    </p>
                    <div className="flex flex-wrap gap-2 text-[11px]">
                      {summary.quotas.UREA.kuotaKg > 0 && (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700 tabular-nums">
                          Urea: <strong>{summary.quotas.UREA.sisaKg}</strong>/{summary.quotas.UREA.kuotaKg} kg
                        </span>
                      )}
                      {summary.quotas.NPK.kuotaKg > 0 && (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700 tabular-nums">
                          NPK: <strong>{summary.quotas.NPK.sisaKg}</strong>/{summary.quotas.NPK.kuotaKg} kg
                        </span>
                      )}
                      {summary.quotas.NPK_KHUSUS.kuotaKg > 0 && (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700 tabular-nums">
                          NPK Khusus: <strong>{summary.quotas.NPK_KHUSUS.sisaKg}</strong>/
                          {summary.quotas.NPK_KHUSUS.kuotaKg} kg
                        </span>
                      )}
                      {summary.quotas.ORGANIK.kuotaKg > 0 && (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700 tabular-nums">
                          Organik: <strong>{summary.quotas.ORGANIK.sisaKg}</strong>/{summary.quotas.ORGANIK.kuotaKg}{' '}
                          kg
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => onSelectFarmerForRedeem(r)}
                        className="min-h-[34px] rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                      >
                        Tebus Pupuk
                      </button>
                    )}
                    {isAdmin && !readOnly && (
                      <button
                        type="button"
                        onClick={() => onRemoveRdkk(r.id)}
                        title="Hapus petani dari e-RDKK"
                        className="min-h-[34px] rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-slate-500 hover:text-red-700 hover:border-red-200"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
