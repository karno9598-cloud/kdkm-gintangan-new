import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  Camera,
  CheckCircle2,
  ExternalLink,
  FileImage,
  RotateCw,
  ScanText,
  Search,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import type { Member, Product, SubsidyRecord } from '../types';
import {
  compressImageFile,
  cropAndOrientDocumentImage,
  formatDateTimeID,
  getWibParts,
  isSafeHttpUrl,
  maskId,
  safeNum,
  type NormalizedCropBox,
} from '../lib/format';
import { checkSubsidyQuotaRule, getSubsidyUsageForKK } from '../lib/subsidyRules';
import { DocumentCameraModal } from '../components/DocumentCameraModal';

interface SavedCitizenProfile {
  nik: string;
  kk: string;
  name: string;
  address: string;
  ktpPhoto: string;
  kkPhoto: string;
  ktpDriveUrl: string;
  kkDriveUrl: string;
  txCount: number;
  lastDate: string;
  sourceLabel: string;
}

interface SubsidiViewProps {
  products: Product[];
  records: SubsidyRecord[];
  members?: Member[];
  readOnly: boolean;
  isAdmin: boolean;
  onSubmit: (payload: {
    itemId: string;
    nik: string;
    kk: string;
    name: string;
    address: string;
    qty: number;
    ktpPhoto: string;
    kkPhoto: string;
    ktpDriveUrl?: string;
    kkDriveUrl?: string;
    receiptDateISO?: string;
    receiptMonthKey?: string;
  }) => void;
  onPrintReceipt: (record: SubsidyRecord) => void;
  onOpenPhoto: (src: string, title: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

function getCurrentWibDateTimeLocal(): string {
  const w = getWibParts(new Date());
  return `${w.dateStr}T${w.timeStr.slice(0, 5)}`;
}

export const SubsidiView: React.FC<SubsidiViewProps> = ({
  products,
  records,
  members = [],
  readOnly,
  isAdmin,
  onSubmit,
  onPrintReceipt,
  onOpenPhoto,
  onNotify,
}) => {
  const subsidyProducts = useMemo(() => products.filter((p) => p.category === 'Subsidi'), [products]);
  const [itemId, setItemId] = useState(
    subsidyProducts.find((p) => p.id === 'P002')?.id || subsidyProducts[0]?.id || ''
  );
  const [qty, setQty] = useState(1);
  const [nik, setNik] = useState('');
  const [kk, setKk] = useState('');
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [ktpPhoto, setKtpPhoto] = useState('');
  const [kkPhoto, setKkPhoto] = useState('');
  const [reusedKtpDriveUrl, setReusedKtpDriveUrl] = useState('');
  const [reusedKkDriveUrl, setReusedKkDriveUrl] = useState('');
  const [reusedFromName, setReusedFromName] = useState('');
  const [showUploadWhenReused, setShowUploadWhenReused] = useState(false);

  const [lookupQuery, setLookupQuery] = useState('');
  const [showSavedDrawer, setShowSavedDrawer] = useState(false);
  const [historySearch, setHistorySearch] = useState('');

  const [verified, setVerified] = useState(false);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrMessage, setOcrMessage] = useState<{ text: string; tone: 'info' | 'ok' | 'warn' } | null>(
    null
  );
  const [cameraDocType, setCameraDocType] = useState<'KTP' | 'KK' | null>(null);
  const [receiptDateTime, setReceiptDateTime] = useState('');

  const cleanKk = kk.replace(/\D/g, '');
  const cleanNik = nik.replace(/\D/g, '');
  const hasKtpDoc = Boolean(ktpPhoto || reusedKtpDriveUrl);
  const hasKkDoc = Boolean(kkPhoto || reusedKkDriveUrl);
  const hasUploadedDocs = hasKtpDoc || hasKkDoc;
  const hasCompleteReusedDocs = Boolean(reusedFromName) && hasKtpDoc && hasKkDoc;

  // Build deduplicated directory of returning citizens from SubsidyRecords + Members
  const savedCitizens = useMemo<SavedCitizenProfile[]>(() => {
    const byNik = new Map<string, SavedCitizenProfile>();

    for (const r of records) {
      const rNik = String(r.nik || '').replace(/\D/g, '');
      const rKk = String(r.kk || '').replace(/\D/g, '');
      if (rNik.length !== 16) continue;
      const existing = byNik.get(rNik);
      const rName = String(r.name || '').trim();
      const rAddr = String(r.address || '').trim();
      const rKtpPhoto = String(r.ktpPhoto || '').trim();
      const rKkPhoto = String(r.kkPhoto || '').trim();
      const rKtpDrive = String(r.ktpDriveUrl || '').trim();
      const rKkDrive = String(r.kkDriveUrl || '').trim();

      if (!existing) {
        byNik.set(rNik, {
          nik: rNik,
          kk: rKk.length === 16 ? rKk : '',
          name: rName || 'Penerima Subsidi',
          address: rAddr || 'Gintangan, Blimbingsari',
          ktpPhoto: rKtpPhoto,
          kkPhoto: rKkPhoto,
          ktpDriveUrl: rKtpDrive,
          kkDriveUrl: rKkDrive,
          txCount: 1,
          lastDate: r.date,
          sourceLabel: 'Riwayat Subsidi',
        });
      } else {
        existing.txCount += 1;
        if (!existing.kk && rKk.length === 16) existing.kk = rKk;
        if (!existing.ktpPhoto && rKtpPhoto) existing.ktpPhoto = rKtpPhoto;
        if (!existing.kkPhoto && rKkPhoto) existing.kkPhoto = rKkPhoto;
        if (!existing.ktpDriveUrl && rKtpDrive) existing.ktpDriveUrl = rKtpDrive;
        if (!existing.kkDriveUrl && rKkDrive) existing.kkDriveUrl = rKkDrive;
        if ((!existing.name || existing.name === 'Penerima Subsidi') && rName) existing.name = rName;
        if ((!existing.address || existing.address === 'Desa Gintangan') && rAddr) existing.address = rAddr;
      }
    }

    for (const m of members) {
      const mNik = String(m.nik || '').replace(/\D/g, '');
      const mKk = String(m.kk || '').replace(/\D/g, '');
      if (mNik.length !== 16) continue;
      const existing = byNik.get(mNik);
      if (!existing) {
        byNik.set(mNik, {
          nik: mNik,
          kk: mKk.length === 16 ? mKk : '',
          name: String(m.name || '').trim() || 'Anggota KDKMP',
          address: String(m.address || '').trim() || 'Gintangan, Blimbingsari',
          ktpPhoto: '',
          kkPhoto: '',
          ktpDriveUrl: '',
          kkDriveUrl: '',
          txCount: 0,
          lastDate: '',
          sourceLabel: 'Anggota Simpan Pinjam',
        });
      } else if (!existing.kk && mKk.length === 16) {
        existing.kk = mKk;
      }
    }

    return Array.from(byNik.values()).sort((a, b) => {
      const aDocs = (a.ktpPhoto || a.ktpDriveUrl ? 1 : 0) + (a.kkPhoto || a.kkDriveUrl ? 1 : 0);
      const bDocs = (b.ktpPhoto || b.ktpDriveUrl ? 1 : 0) + (b.kkPhoto || b.kkDriveUrl ? 1 : 0);
      if (bDocs !== aDocs) return bDocs - aDocs;
      return (b.lastDate || '').localeCompare(a.lastDate || '');
    });
  }, [records, members]);

  const lookupResults = useMemo(() => {
    const raw = lookupQuery.trim();
    if (!raw) {
      return showSavedDrawer ? savedCitizens.slice(0, 8) : [];
    }
    const qLower = raw.toLowerCase();
    const qDigits = raw.replace(/\D/g, '');
    return savedCitizens
      .filter((c) => {
        if (qDigits && (c.nik.includes(qDigits) || c.kk.includes(qDigits))) return true;
        return (
          c.name.toLowerCase().includes(qLower) ||
          c.address.toLowerCase().includes(qLower)
        );
      })
      .slice(0, 8);
  }, [lookupQuery, showSavedDrawer, savedCitizens]);

  // Auto-detect exact matching saved profile when user types 16-digit NIK
  const inlineNikMatch = useMemo(() => {
    if (cleanNik.length !== 16 || reusedFromName) return null;
    return savedCitizens.find((c) => c.nik === cleanNik) || null;
  }, [cleanNik, reusedFromName, savedCitizens]);

  const filteredHistory = useMemo(() => {
    const raw = historySearch.trim();
    if (!raw) return records;
    const qLower = raw.toLowerCase();
    const qDigits = raw.replace(/\D/g, '');
    return records.filter((r) => {
      if (
        qDigits &&
        (String(r.nik || '').replace(/\D/g, '').includes(qDigits) ||
          String(r.kk || '').replace(/\D/g, '').includes(qDigits))
      ) {
        return true;
      }
      return (
        String(r.name || '').toLowerCase().includes(qLower) ||
        String(r.address || '').toLowerCase().includes(qLower) ||
        String(r.itemName || '').toLowerCase().includes(qLower)
      );
    });
  }, [records, historySearch]);

  const applySavedCitizen = (profile: SavedCitizenProfile) => {
    if (readOnly) return;
    setNik(profile.nik);
    if (profile.kk) setKk(profile.kk);
    setName(profile.name);
    setAddress(profile.address);
    setKtpPhoto(profile.ktpPhoto || '');
    setKkPhoto(profile.kkPhoto || '');
    setReusedKtpDriveUrl(profile.ktpDriveUrl || '');
    setReusedKkDriveUrl(profile.kkDriveUrl || '');
    setReusedFromName(profile.name);
    setShowUploadWhenReused(false);
    setLookupQuery('');
    setShowSavedDrawer(false);
    setOcrMessage(null);
    if (isAdmin && !receiptDateTime) {
      setReceiptDateTime(getCurrentWibDateTimeLocal());
    }
    const hasDocs =
      Boolean(profile.ktpPhoto || profile.ktpDriveUrl) &&
      Boolean(profile.kkPhoto || profile.kkDriveUrl);
    onNotify(
      hasDocs
        ? `Data & berkas KTP/KK ${profile.name} dimuat otomatis — siap input langsung tanpa upload ulang.`
        : `Data profil ${profile.name} dimuat otomatis.`,
      'success'
    );
  };

  const clearReusedState = () => {
    setReusedKtpDriveUrl('');
    setReusedKkDriveUrl('');
    setReusedFromName('');
    setShowUploadWhenReused(false);
  };

  const customReceiptDateIso = useMemo(() => {
    if (!isAdmin || !hasUploadedDocs || !receiptDateTime) return undefined;
    const parsed = new Date(`${receiptDateTime}:00+07:00`);
    return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
  }, [isAdmin, hasUploadedDocs, receiptDateTime]);

  const quotaPreview = useMemo(() => {
    if (cleanKk.length < 6 || !itemId) return null;
    const windowDays = itemId === 'P002' ? 7 : 30;
    const usage = getSubsidyUsageForKK(records, cleanKk, itemId, windowDays, customReceiptDateIso);
    const check = checkSubsidyQuotaRule(records, cleanKk, cleanNik, itemId, qty, customReceiptDateIso);
    return { usage, windowDays, check };
  }, [records, cleanKk, cleanNik, itemId, qty, customReceiptDateIso]);

  const callOcrApi = async (
    imageBase64: string,
    docType: 'KTP' | 'KK',
    skipGeometry = false
  ) => {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 18000);
    try {
      const res = await fetch('/api/ocr-ktp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          mimeType: 'image/jpeg',
          docType,
          skipGeometry,
        }),
        signal: ctrl.signal,
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: {
          nik?: string;
          kk?: string;
          nama?: string;
          alamat?: string;
          rotationCw?: number;
          cropBox?: NormalizedCropBox | null;
        };
      };
      return { ok: res.ok && Boolean(json.ok) && Boolean(json.data), json };
    } catch (err) {
      const isAbort =
        err instanceof Error &&
        (err.name === 'AbortError' || err.name === 'TimeoutError' || /aborted|timeout/i.test(err.message));
      return {
        ok: false,
        json: {
          ok: false,
          error: isAbort
            ? 'Pembacaan OCR melewati batas waktu. Foto tetap tersimpan — silakan isi manual atau klik OCR Ulang.'
            : 'Tidak dapat menghubungi layanan OCR saat ini. Silakan isi manual.',
        },
      };
    } finally {
      window.clearTimeout(timer);
    }
  };

  const applyOcrDraft = (
    data: { nik?: string; kk?: string; nama?: string; alamat?: string },
    baseline: { nik: string; kk: string; name: string; address: string }
  ) => {
    const cleanBaseNik = baseline.nik.replace(/\D/g, '');
    const cleanBaseKk = baseline.kk.replace(/\D/g, '');
    if (
      data.nik &&
      (!cleanBaseNik || (cleanBaseNik.length < 16 && data.nik.length > cleanBaseNik.length))
    ) {
      setNik(data.nik);
    }
    if (
      data.kk &&
      (!cleanBaseKk || (cleanBaseKk.length < 16 && data.kk.length > cleanBaseKk.length))
    ) {
      setKk(data.kk);
    }
    if (data.nama && !baseline.name.trim()) {
      setName(data.nama);
    }
    if (data.alamat && !baseline.address.trim()) {
      setAddress(data.alamat);
    }
  };

  const processDocumentImage = async (uploadedImg: string, docType: 'KTP' | 'KK') => {
    if (readOnly) return;
    const baseline = { nik, kk, name, address };

    try {
      if (docType === 'KTP') {
        setKtpPhoto(uploadedImg);
        setReusedKtpDriveUrl('');
      } else {
        setKkPhoto(uploadedImg);
        setReusedKkDriveUrl('');
      }
      if (isAdmin && !receiptDateTime) {
        setReceiptDateTime(getCurrentWibDateTimeLocal());
      }

      setOcrLoading(true);
      setOcrMessage({
        text: `Mendeteksi posisi, meluruskan & memotong foto ${docType} secara otomatis...`,
        tone: 'info',
      });

      const pass1 = await callOcrApi(uploadedImg, docType, false);
      if (!pass1.ok || !pass1.json.data) {
        const normalizedFallback = await cropAndOrientDocumentImage(uploadedImg, {
          maxDim: 1000,
          quality: 0.78,
        });
        if (docType === 'KTP') setKtpPhoto(normalizedFallback.dataUrl);
        else setKkPhoto(normalizedFallback.dataUrl);
        setOcrMessage({
          text: pass1.json.error || 'OCR tidak tersedia saat ini. Silakan isi data secara manual.',
          tone: 'warn',
        });
        return;
      }

      const d1 = pass1.json.data;
      let mergedData = {
        nik: d1.nik || '',
        kk: d1.kk || '',
        nama: d1.nama || '',
        alamat: d1.alamat || '',
      };

      const oriented = await cropAndOrientDocumentImage(uploadedImg, {
        rotationCw: d1.rotationCw,
        cropBox: d1.cropBox,
        maxDim: 960,
        quality: 0.78,
      });

      if (docType === 'KTP') setKtpPhoto(oriented.dataUrl);
      else setKkPhoto(oriented.dataUrl);

      const missingKeyField =
        (docType === 'KTP' && mergedData.nik.length < 16) ||
        (docType === 'KK' && mergedData.kk.length < 16);

      if ((oriented.rotated || oriented.cropped) && missingKeyField) {
        setOcrMessage({
          text: `Foto ${docType} diluruskan & di-crop. Melengkapi pembacaan angka...`,
          tone: 'info',
        });
        const pass2 = await callOcrApi(oriented.dataUrl, docType, true);
        if (pass2.ok && pass2.json.data) {
          const d2 = pass2.json.data;
          mergedData = {
            nik: (d2.nik || '').length >= mergedData.nik.length ? d2.nik || '' : mergedData.nik,
            kk: (d2.kk || '').length >= mergedData.kk.length ? d2.kk || '' : mergedData.kk,
            nama: (d2.nama || '').length >= mergedData.nama.length ? d2.nama || '' : mergedData.nama,
            alamat:
              (d2.alamat || '').length >= mergedData.alamat.length ? d2.alamat || '' : mergedData.alamat,
          };
        }
      }

      applyOcrDraft(mergedData, baseline);
      const adjNotes: string[] = [];
      if (oriented.rotated) adjNotes.push('posisi diluruskan otomatis');
      if (oriented.cropped) adjNotes.push('di-crop sesuai dokumen');
      const adjText = adjNotes.length > 0 ? ` (${adjNotes.join(' & ')})` : '';
      setOcrMessage({
        text: `Draft ${docType} berhasil dibaca OCR${adjText}. Mohon verifikasi dengan dokumen fisik sebelum menyalurkan.`,
        tone: 'ok',
      });
      onNotify(`OCR ${docType} berhasil mengisi draft${adjText}.`);
    } catch {
      setOcrMessage({
        text: 'Tidak dapat menghubungi layanan OCR (timeout/jaringan lambat). Foto tetap tersimpan — silakan isi manual atau klik OCR Ulang.',
        tone: 'warn',
      });
    } finally {
      setOcrLoading(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>, docType: 'KTP' | 'KK') => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || readOnly) return;

    try {
      const uploadedImg = await compressImageFile(file, 1024, 0.78);
      await processDocumentImage(uploadedImg, docType);
    } catch {
      setOcrMessage({
        text: 'Gagal membaca file gambar. Pastikan format gambar didukung.',
        tone: 'warn',
      });
    }
  };

  const handleManualRotate = async (docType: 'KTP' | 'KK') => {
    const current = docType === 'KTP' ? ktpPhoto : kkPhoto;
    if (!current || readOnly || ocrLoading) return;
    const rotated = await cropAndOrientDocumentImage(current, {
      rotationCw: 90,
      maxDim: 1000,
      quality: 0.82,
    });
    if (docType === 'KTP') {
      setKtpPhoto(rotated.dataUrl);
      setReusedKtpDriveUrl('');
    } else {
      setKkPhoto(rotated.dataUrl);
      setReusedKkDriveUrl('');
    }
  };

  const handleRescanOcr = async (docType: 'KTP' | 'KK') => {
    const current = docType === 'KTP' ? ktpPhoto : kkPhoto;
    if (!current || readOnly || ocrLoading) return;
    const baseline = { nik, kk, name, address };
    setOcrLoading(true);
    setOcrMessage({ text: `Membaca ulang OCR foto ${docType}...`, tone: 'info' });
    try {
      const res = await callOcrApi(current, docType, true);
      if (!res.ok || !res.json.data) {
        setOcrMessage({
          text: res.json.error || 'Gagal membaca OCR ulang. Silakan isi manual.',
          tone: 'warn',
        });
        return;
      }
      applyOcrDraft(res.json.data, baseline);
      setOcrMessage({
        text: `OCR ulang ${docType} selesai. Mohon verifikasi dengan dokumen fisik.`,
        tone: 'ok',
      });
      onNotify(`OCR ulang ${docType} berhasil.`);
    } catch {
      setOcrMessage({
        text: 'Tidak dapat menghubungi layanan OCR saat ini.',
        tone: 'warn',
      });
    } finally {
      setOcrLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    if (!verified) {
      onNotify('Centang verifikasi kesesuaian KTP & KK fisik terlebih dahulu.', 'warning');
      return;
    }
    if (cleanKk.length !== 16) {
      onNotify('Nomor KK wajib terdiri dari 16 digit angka.', 'error');
      return;
    }
    if (cleanNik.length !== 16) {
      onNotify('NIK penerima wajib terdiri dari 16 digit angka.', 'error');
      return;
    }
    const product = products.find((p) => p.id === itemId);
    if (!product || safeNum(product.stock) < qty) {
      onNotify('Stok barang subsidi tidak mencukupi.', 'error');
      return;
    }
    const check = checkSubsidyQuotaRule(records, cleanKk, cleanNik, itemId, qty, customReceiptDateIso);
    if (!check.ok) {
      onNotify(check.reason || 'Penyaluran ditolak karena melanggar kuota subsidi.', 'error');
      return;
    }
    onSubmit({
      itemId,
      nik: cleanNik,
      kk: cleanKk,
      name: name.trim(),
      address: address.trim() || 'Gintangan, Blimbingsari',
      qty,
      ktpPhoto,
      kkPhoto,
      ...(reusedKtpDriveUrl ? { ktpDriveUrl: reusedKtpDriveUrl } : {}),
      ...(reusedKkDriveUrl ? { kkDriveUrl: reusedKkDriveUrl } : {}),
      ...(isAdmin && customReceiptDateIso
        ? {
            receiptDateISO: customReceiptDateIso,
            receiptMonthKey: receiptDateTime.slice(0, 7),
          }
        : {}),
    });
    setNik('');
    setKk('');
    setName('');
    setAddress('');
    setQty(1);
    setKtpPhoto('');
    setKkPhoto('');
    clearReusedState();
    setReceiptDateTime('');
    setVerified(false);
    setOcrMessage(null);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white overflow-hidden"
      >
        <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Penyaluran Barang Subsidi</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Aturan LPG 3kg: maks. <strong className="text-slate-700">2 tabung / KK / 7 hari</strong> dan{' '}
              <strong className="text-slate-700">1 tabung / KTP (NIK) / 7 hari</strong>.
            </p>
          </div>
          <ScanText className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
        </div>

        <div className="p-4 sm:p-5 space-y-5">
          {/* Quick Auto-Search for Returning Recipients */}
          <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="sub-lookup"
                className="text-xs font-bold text-blue-950 inline-flex items-center gap-1.5"
              >
                <Search className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                Cari Data Penerima Terdaftar (NIK / KK / Nama)
              </label>
              {savedCitizens.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowSavedDrawer((v) => !v)}
                  className="text-[11px] font-bold text-blue-700 hover:underline"
                >
                  {showSavedDrawer
                    ? 'Tutup Daftar'
                    : `Lihat ${savedCitizens.length} Data Tersimpan`}
                </button>
              )}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="sub-lookup"
                type="text"
                disabled={readOnly}
                value={lookupQuery}
                onChange={(e) => setLookupQuery(e.target.value)}
                placeholder="Ketik No. KTP (NIK), No. KK, atau Nama pembeli lama..."
                className="w-full min-h-[40px] rounded-xl border border-blue-200 bg-white pl-9 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-600"
              />
              {lookupQuery && (
                <button
                  type="button"
                  onClick={() => setLookupQuery('')}
                  aria-label="Hapus pencarian"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {(lookupQuery.trim() !== '' || showSavedDrawer) && (
              <div className="rounded-xl border border-blue-200 bg-white divide-y divide-slate-100 max-h-60 overflow-y-auto clean-scroll">
                {lookupResults.length === 0 ? (
                  <p className="px-3 py-3 text-center text-[11px] text-slate-500">
                    {savedCitizens.length === 0
                      ? 'Belum ada data KTP/KK penerima tersimpan. Input baru melalui foto OCR atau ketik manual di bawah.'
                      : 'Tidak ada data penerima yang cocok. Lanjutkan input & upload KTP/KK baru di bawah.'}
                  </p>
                ) : (
                  lookupResults.map((c) => {
                    const readyKtp = Boolean(c.ktpPhoto || c.ktpDriveUrl);
                    const readyKk = Boolean(c.kkPhoto || c.kkDriveUrl);
                    const hasAllDocs = readyKtp && readyKk;
                    return (
                      <div
                        key={c.nik}
                        className="px-3 py-2.5 flex items-center justify-between gap-2.5 hover:bg-blue-50/40"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-xs font-bold text-slate-900 truncate">{c.name}</p>
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                hasAllDocs
                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                  : readyKtp || readyKk
                                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                    : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {hasAllDocs
                                ? 'KTP & KK Siap'
                                : readyKtp || readyKk
                                  ? 'Foto Sebagian'
                                  : c.sourceLabel}
                            </span>
                          </div>
                          <p className="font-mono text-[11px] text-slate-600 truncate">
                            NIK {c.nik} {c.kk ? `· KK ${c.kk}` : ''}
                          </p>
                          <p className="text-[10px] text-slate-500 truncate">
                            {c.address}
                            {c.txCount > 0 ? ` · ${c.txCount}x penyaluran` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() => applySavedCitizen(c)}
                          className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-blue-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-blue-800 shrink-0 disabled:opacity-45"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          Pakai Data
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {reusedFromName && (
              <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-950 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold inline-flex items-center gap-1.5 text-emerald-900">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    Memakai Data Terdaftar: {reusedFromName}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      clearReusedState();
                      setNik('');
                      setKk('');
                      setName('');
                      setAddress('');
                      setKtpPhoto('');
                      setKkPhoto('');
                    }}
                    className="text-[11px] font-semibold text-slate-600 hover:text-red-700 underline"
                  >
                    Reset Form
                  </button>
                </div>
                <p className="text-[11px] text-emerald-900 leading-relaxed">
                  {hasCompleteReusedDocs
                    ? 'Data KTP, KK, dan arsip foto sudah terisi otomatis tanpa upload ulang. Pilih jumlah barang lalu klik Salurkan.'
                    : 'Data identitas sudah terisi otomatis. Lengkapi foto KTP/KK jika belum ada di arsip.'}
                </p>
                {(reusedKtpDriveUrl || reusedKkDriveUrl) && (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {isSafeHttpUrl(reusedKtpDriveUrl) && (
                      <a
                        href={reusedKtpDriveUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Arsip KTP Drive
                      </a>
                    )}
                    {isSafeHttpUrl(reusedKkDriveUrl) && (
                      <a
                        href={reusedKkDriveUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Arsip KK Drive
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {quotaPreview && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                quotaPreview.check.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-red-200 bg-red-50 text-red-900'
              }`}
            >
              <strong>
                Kuota {quotaPreview.windowDays} hari KK {maskId(cleanKk)}: {quotaPreview.usage.qty}/
                {quotaPreview.check.quotaKK} unit
              </strong>
              {quotaPreview.usage.niks.length > 0 && (
                <span className="block mt-0.5 text-[11px] opacity-90">
                  KTP terpakai: {quotaPreview.usage.niks.map((n) => maskId(n)).join(', ')}
                </span>
              )}
              {!quotaPreview.check.ok && quotaPreview.check.reason && (
                <span className="block mt-1 font-semibold">{quotaPreview.check.reason}</span>
              )}
            </div>
          )}

          {ocrMessage && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                ocrMessage.tone === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : ocrMessage.tone === 'warn'
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-blue-200 bg-blue-50 text-blue-800'
              }`}
            >
              {ocrMessage.text}
            </div>
          )}

          {/* Step 1: Dokumen & OCR */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-slate-800">
                  1. Dokumen &amp; Pembacaan OCR (KTP / KK)
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {hasCompleteReusedDocs && !showUploadWhenReused
                    ? 'Menggunakan arsip foto KTP & KK yang sudah tersimpan.'
                    : 'Foto langsung atau upload dalam posisi apa pun — sistem otomatis meluruskan, crop, dan mengisi data OCR.'}
                </p>
              </div>
              {hasCompleteReusedDocs && (
                <button
                  type="button"
                  onClick={() => setShowUploadWhenReused((v) => !v)}
                  className="text-[11px] font-semibold text-blue-700 hover:underline shrink-0"
                >
                  {showUploadWhenReused ? 'Sembunyikan Upload' : 'Ganti Foto Baru'}
                </button>
              )}
            </div>

            {(!hasCompleteReusedDocs || showUploadWhenReused) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* KTP capture & upload */}
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-slate-700">Dokumen KTP (OCR)</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={readOnly || ocrLoading}
                      onClick={() => setCameraDocType('KTP')}
                      className="min-h-[40px] flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-2.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45 transition-colors"
                    >
                      <Camera className="w-3.5 h-3.5 shrink-0" />
                      <span>Kamera KTP</span>
                    </button>
                    <label
                      className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors ${
                        readOnly || ocrLoading ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                      }`}
                    >
                      <FileImage className="w-3.5 h-3.5 shrink-0" />
                      <span>{ocrLoading ? 'Proses...' : 'Upload'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={readOnly || ocrLoading}
                        onChange={(e) => handlePhotoUpload(e, 'KTP')}
                      />
                    </label>
                  </div>
                </div>

                {/* KK capture & upload */}
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-slate-700">Dokumen KK (OCR)</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={readOnly || ocrLoading}
                      onClick={() => setCameraDocType('KK')}
                      className="min-h-[40px] flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-2.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45 transition-colors"
                    >
                      <Camera className="w-3.5 h-3.5 shrink-0" />
                      <span>Kamera KK</span>
                    </button>
                    <label
                      className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors ${
                        readOnly || ocrLoading ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                      }`}
                    >
                      <FileImage className="w-3.5 h-3.5 shrink-0" />
                      <span>{ocrLoading ? 'Proses...' : 'Upload'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={readOnly || ocrLoading}
                        onChange={(e) => handlePhotoUpload(e, 'KK')}
                      />
                    </label>
                  </div>
                </div>
              </div>
            )}

            {(ktpPhoto || kkPhoto) && (
              <div className="grid grid-cols-2 gap-3 pt-1">
                {ktpPhoto && (
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenPhoto(ktpPhoto, 'Foto_KTP')}
                      className="w-full rounded-xl border border-slate-200 overflow-hidden bg-slate-100 h-28 flex items-center justify-center hover:opacity-90"
                    >
                      <img src={ktpPhoto} alt="Pratinjau KTP" className="w-full h-full object-contain" />
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={readOnly || ocrLoading}
                        onClick={() => handleManualRotate('KTP')}
                        className="flex-1 min-h-[32px] inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <RotateCw className="w-3 h-3" />
                        Putar 90°
                      </button>
                      <button
                        type="button"
                        disabled={readOnly || ocrLoading}
                        onClick={() => handleRescanOcr('KTP')}
                        className="flex-1 min-h-[32px] inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <ScanText className="w-3 h-3" />
                        OCR Ulang
                      </button>
                    </div>
                  </div>
                )}
                {kkPhoto && (
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenPhoto(kkPhoto, 'Foto_KK')}
                      className="w-full rounded-xl border border-slate-200 overflow-hidden bg-slate-100 h-28 flex items-center justify-center hover:opacity-90"
                    >
                      <img src={kkPhoto} alt="Pratinjau KK" className="w-full h-full object-contain" />
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={readOnly || ocrLoading}
                        onClick={() => handleManualRotate('KK')}
                        className="flex-1 min-h-[32px] inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <RotateCw className="w-3 h-3" />
                        Putar 90°
                      </button>
                      <button
                        type="button"
                        disabled={readOnly || ocrLoading}
                        onClick={() => handleRescanOcr('KK')}
                        className="flex-1 min-h-[32px] inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <ScanText className="w-3 h-3" />
                        OCR Ulang
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Step 2: Data Penerima & Kuota */}
          <div className="pt-4 border-t border-slate-100 space-y-3">
            <p className="text-xs font-bold text-slate-800">
              2. Data Penerima &amp; Kuota
            </p>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="sub-item" className="block text-xs font-semibold text-slate-700 mb-1">
                  Barang Subsidi
                </label>
                <select
                  id="sub-item"
                  disabled={readOnly}
                  value={itemId}
                  onChange={(e) => {
                    setItemId(e.target.value);
                    if (e.target.value === 'P002') setQty(1);
                  }}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                >
                  {subsidyProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.stock})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="sub-qty" className="block text-xs font-semibold text-slate-700 mb-1">
                  Jumlah {itemId === 'P002' ? '(Maks 1/KTP)' : '(Maks 2/KK)'}
                </label>
                <input
                  id="sub-qty"
                  type="number"
                  min={1}
                  max={itemId === 'P002' ? 1 : 2}
                  disabled={readOnly}
                  value={qty}
                  onChange={(e) => setQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  required
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="sub-nik" className="block text-xs font-semibold text-slate-700 mb-1">
                  NIK Penerima (16 digit)
                </label>
                <input
                  id="sub-nik"
                  type="text"
                  inputMode="numeric"
                  maxLength={16}
                  disabled={readOnly}
                  value={nik}
                  onChange={(e) => setNik(e.target.value.replace(/\D/g, '').slice(0, 16))}
                  placeholder="351008..."
                  required
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-sm focus:bg-white"
                />
              </div>
              <div>
                <label htmlFor="sub-kk" className="block text-xs font-semibold text-slate-700 mb-1">
                  Nomor KK (16 digit)
                </label>
                <input
                  id="sub-kk"
                  type="text"
                  inputMode="numeric"
                  maxLength={16}
                  disabled={readOnly}
                  value={kk}
                  onChange={(e) => setKk(e.target.value.replace(/\D/g, '').slice(0, 16))}
                  placeholder="351008..."
                  required
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-sm focus:bg-white"
                />
              </div>
            </div>

            {inlineNikMatch && (
              <div className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-blue-950">
                  NIK ditemukan atas nama <strong>{inlineNikMatch.name}</strong>.
                </span>
                <button
                  type="button"
                  onClick={() => applySavedCitizen(inlineNikMatch)}
                  className="rounded-lg bg-blue-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-blue-800"
                >
                  Isi Otomatis &amp; Pakai Foto Tersimpan
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="sub-name" className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Lengkap
                </label>
                <input
                  id="sub-name"
                  type="text"
                  disabled={readOnly}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Sesuai KTP"
                  required
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                />
              </div>
              <div>
                <label htmlFor="sub-addr" className="block text-xs font-semibold text-slate-700 mb-1">
                  Alamat
                </label>
                <input
                  id="sub-addr"
                  type="text"
                  disabled={readOnly}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Dusun / RT / RW"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                />
              </div>
            </div>

            {isAdmin && hasUploadedDocs && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="sub-receipt-date"
                    className="text-xs font-bold text-amber-950 inline-flex items-center gap-1.5"
                  >
                    <CalendarClock className="w-4 h-4 text-amber-700 shrink-0" />
                    Tanggal &amp; Waktu Penerimaan (Khusus Admin)
                  </label>
                  <button
                    type="button"
                    onClick={() => setReceiptDateTime(getCurrentWibDateTimeLocal())}
                    className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    Waktu Sekarang
                  </button>
                </div>
                <input
                  id="sub-receipt-date"
                  type="datetime-local"
                  value={receiptDateTime || getCurrentWibDateTimeLocal()}
                  onChange={(e) => setReceiptDateTime(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-amber-300 bg-white px-3 text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-amber-200 focus:border-amber-600"
                />
                <p className="text-[11px] text-amber-800">
                  Khusus Admin: ubah tanggal/jam penerimaan bila diperlukan.
                </p>
              </div>
            )}
          </div>

          {/* Step 3: Verifikasi & Penyaluran */}
          <div className="pt-4 border-t border-slate-100 space-y-3">
            <label className="flex items-start gap-2.5 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                disabled={readOnly}
                checked={verified}
                onChange={(e) => setVerified(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-red-700 focus:ring-red-200"
              />
              <span className="inline-flex items-center gap-1.5 leading-relaxed">
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                Saya telah memverifikasi kesesuaian KTP &amp; KK fisik dengan data penerima.
              </span>
            </label>

            <button
              type="submit"
              disabled={readOnly || ocrLoading}
              className="w-full min-h-[46px] rounded-xl bg-red-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-800 disabled:opacity-45 transition-colors"
            >
              Salurkan &amp; Cetak Tanda Terima
            </button>
          </div>
        </div>
      </form>

      <div className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Riwayat Penyaluran</h3>
            <span className="text-xs text-slate-500 tabular-nums">{filteredHistory.length} catatan</span>
          </div>
          <input
            type="text"
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
            placeholder="Filter NIK / KK / Nama..."
            aria-label="Filter riwayat penyaluran subsidi"
            className="min-h-[36px] w-full sm:w-52 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs focus:bg-white"
          />
        </div>
        <div className="divide-y divide-slate-100 max-h-[720px] overflow-y-auto clean-scroll">
          {filteredHistory.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500">
              {records.length === 0
                ? 'Belum ada penyaluran subsidi.'
                : 'Tidak ada riwayat yang cocok dengan pencarian.'}
            </p>
          ) : (
            filteredHistory.map((r) => {
              const rNik = String(r.nik || '').replace(/\D/g, '');
              const rKk = String(r.kk || '').replace(/\D/g, '');
              const canReuse = rNik.length === 16;
              return (
                <div
                  key={r.id}
                  className="px-4 py-3 sm:px-5 flex items-center justify-between gap-3 hover:bg-slate-50/50 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">
                      {r.name}{' '}
                      <span className="font-semibold text-red-700">
                        · {r.itemName} x{r.qty}
                      </span>
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500 truncate">
                      NIK {maskId(r.nik)} · KK {maskId(r.kk)} · {formatDateTimeID(r.date)}
                    </p>
                    {(r.ktpDriveUrl || r.kkDriveUrl) && (
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] font-semibold">
                        {isSafeHttpUrl(r.ktpDriveUrl) && (
                          <a
                            href={r.ktpDriveUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-700 hover:underline inline-flex items-center gap-0.5"
                          >
                            <ExternalLink className="w-2.5 h-2.5" />
                            KTP Drive
                          </a>
                        )}
                        {isSafeHttpUrl(r.kkDriveUrl) && (
                          <a
                            href={r.kkDriveUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-700 hover:underline inline-flex items-center gap-0.5"
                          >
                            <ExternalLink className="w-2.5 h-2.5" />
                            KK Drive
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {canReuse && !readOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          const matched = savedCitizens.find((c) => c.nik === rNik);
                          if (matched) {
                            applySavedCitizen(matched);
                          } else {
                            applySavedCitizen({
                              nik: rNik,
                              kk: rKk.length === 16 ? rKk : '',
                              name: r.name,
                              address: r.address || 'Gintangan, Blimbingsari',
                              ktpPhoto: r.ktpPhoto || '',
                              kkPhoto: r.kkPhoto || '',
                              ktpDriveUrl: r.ktpDriveUrl || '',
                              kkDriveUrl: r.kkDriveUrl || '',
                              txCount: 1,
                              lastDate: r.date,
                              sourceLabel: 'Riwayat Subsidi',
                            });
                          }
                        }}
                        className="min-h-[34px] rounded-xl border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-bold text-blue-800 hover:bg-blue-100"
                        title={`Pakai ulang data KTP & KK ${r.name}`}
                      >
                        Pakai Data
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onPrintReceipt(r)}
                      className="min-h-[34px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Struk
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <DocumentCameraModal
        open={cameraDocType !== null}
        docType={cameraDocType || 'KTP'}
        onClose={() => setCameraDocType(null)}
        onCapture={(dataUrl, docType) => {
          void processDocumentImage(dataUrl, docType);
        }}
        onNotify={onNotify}
      />
    </div>
  );
};
