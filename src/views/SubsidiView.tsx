import React, { useCallback, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Camera,
  CheckCircle2,
  ExternalLink,
  FileImage,
  MapPin,
  RotateCw,
  ScanText,
  Search,
  ShieldCheck,
  Sprout,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  FertilizerType,
  Member,
  Product,
  RdkkRecipient,
  SubsidyRecord,
} from '../types';
import {
  compressImageFile,
  cropAndOrientDocumentImage,
  formatDateTimeID,
  formatRp,
  getWibParts,
  isSafeHttpUrl,
  maskId,
  safeNum,
  type NormalizedCropBox,
} from '../lib/format';
import {
  checkIpubersQuotaRule,
  checkSubsidyQuotaRule,
  detectFertilizerType,
  FERTILIZER_LABELS,
  getFertilizerUnitKg,
  getRdkkFarmerQuotaSummary,
  getSubsidyUsageForKK,
} from '../lib/subsidyRules';
import { DocumentCameraModal, type CameraDocType } from '../components/DocumentCameraModal';
import { RdkkManagementPanel } from '../components/RdkkManagementPanel';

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

export interface SubsidiSubmitPayload {
  itemId: string;
  nik: string;
  kk: string;
  name: string;
  address: string;
  qty: number;
  ktpPhoto: string;
  kkPhoto: string;
  selfiePhoto?: string;
  ktpDriveUrl?: string;
  kkDriveUrl?: string;
  programType?: 'umum' | 'ipubers';
  rdkkId?: string;
  kelompokTani?: string;
  fertilizerType?: FertilizerType;
  unitKg?: number;
  musimTanam?: string;
  lat?: number;
  lng?: number;
  receiptDateISO?: string;
  receiptMonthKey?: string;
}

interface SubsidiViewProps {
  products: Product[];
  records: SubsidyRecord[];
  members?: Member[];
  rdkkRecipients?: RdkkRecipient[];
  readOnly: boolean;
  isAdmin: boolean;
  adminToken?: string | null;
  onSaveRdkk?: (nextList: RdkkRecipient[], summary: string) => void;
  onRemoveRdkk?: (id: string) => void;
  onSubmit: (payload: SubsidiSubmitPayload) => void;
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
  rdkkRecipients = [],
  readOnly,
  isAdmin,
  adminToken,
  onSaveRdkk,
  onRemoveRdkk,
  onSubmit,
  onPrintReceipt,
  onOpenPhoto,
  onNotify,
}) => {
  const subsidyProducts = useMemo(() => products.filter((p) => p.category === 'Subsidi'), [products]);
  const fertilizerProducts = useMemo(
    () => subsidyProducts.filter((p) => detectFertilizerType(p) !== null),
    [subsidyProducts]
  );
  const generalSubsidyProducts = useMemo(
    () => subsidyProducts.filter((p) => detectFertilizerType(p) === null),
    [subsidyProducts]
  );

  const [activeTab, setActiveTab] = useState<'ipubers' | 'rdkk' | 'umum'>('ipubers');

  // Shared identity + OCR state
  const [nik, setNik] = useState('');
  const [kk, setKk] = useState('');
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [ktpPhoto, setKtpPhoto] = useState('');
  const [kkPhoto, setKkPhoto] = useState('');
  const [selfiePhoto, setSelfiePhoto] = useState('');
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [reusedKtpDriveUrl, setReusedKtpDriveUrl] = useState('');
  const [reusedKkDriveUrl, setReusedKkDriveUrl] = useState('');
  const [reusedFromName, setReusedFromName] = useState('');
  const [showUploadWhenReused, setShowUploadWhenReused] = useState(false);

  // Item & qty state per mode
  const [umumItemId, setUmumItemId] = useState(
    generalSubsidyProducts.find((p) => p.id === 'P002')?.id || generalSubsidyProducts[0]?.id || ''
  );
  const [umumQty, setUmumQty] = useState(1);
  const [fertItemId, setFertItemId] = useState(fertilizerProducts[0]?.id || '');
  const [fertQty, setFertQty] = useState(1);

  const [lookupQuery, setLookupQuery] = useState('');
  const [showSavedDrawer, setShowSavedDrawer] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'ipubers' | 'umum'>('all');

  const [verified, setVerified] = useState(false);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrMessage, setOcrMessage] = useState<{ text: string; tone: 'info' | 'ok' | 'warn' } | null>(
    null
  );
  const [cameraDocType, setCameraDocType] = useState<CameraDocType | null>(null);
  const [receiptDateTime, setReceiptDateTime] = useState('');

  const cleanKk = kk.replace(/\D/g, '');
  const cleanNik = nik.replace(/\D/g, '');
  const hasKtpDoc = Boolean(ktpPhoto || reusedKtpDriveUrl);
  const hasKkDoc = Boolean(kkPhoto || reusedKkDriveUrl);
  const hasSelfieDoc = Boolean(selfiePhoto);
  const hasUploadedDocs = hasKtpDoc || hasKkDoc || hasSelfieDoc;
  const hasCompleteReusedDocs = Boolean(reusedFromName) && hasKtpDoc && hasKkDoc;

  const selectedFertProduct = useMemo(
    () => fertilizerProducts.find((p) => p.id === fertItemId) || fertilizerProducts[0],
    [fertilizerProducts, fertItemId]
  );
  const effectiveFertId = selectedFertProduct?.id || '';
  const selectedFertType = selectedFertProduct ? detectFertilizerType(selectedFertProduct) : null;
  const selectedFertUnitKg = selectedFertProduct ? getFertilizerUnitKg(selectedFertProduct) : 50;

  const selectedUmumProduct = useMemo(
    () =>
      generalSubsidyProducts.find((p) => p.id === umumItemId) || generalSubsidyProducts[0],
    [generalSubsidyProducts, umumItemId]
  );
  const effectiveUmumId = selectedUmumProduct?.id || '';

  const captureSilentGps = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
      },
      () => {
        // Ignore if GPS permission denied or unavailable; selfie photo remains primary proof
      },
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 }
    );
  }, []);

  // Matched RDKK farmer for active NIK
  const matchedRdkkFarmer = useMemo(() => {
    if (cleanNik.length !== 16) return null;
    return (
      rdkkRecipients.find((r) => String(r.nik || '').replace(/\D/g, '') === cleanNik) || null
    );
  }, [rdkkRecipients, cleanNik]);

  const matchedRdkkQuota = useMemo(() => {
    if (!matchedRdkkFarmer) return null;
    return getRdkkFarmerQuotaSummary(matchedRdkkFarmer, records, products);
  }, [matchedRdkkFarmer, records, products]);

  const ipubersCheck = useMemo(() => {
    if (cleanNik.length !== 16 || !selectedFertProduct) return null;
    return checkIpubersQuotaRule({
      rdkkRecipients,
      records,
      products,
      nik: cleanNik,
      product: selectedFertProduct,
      qty: fertQty,
    });
  }, [cleanNik, selectedFertProduct, rdkkRecipients, records, products, fertQty]);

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
          address: rAddr || '-',
          ktpPhoto: rKtpPhoto,
          kkPhoto: rKkPhoto,
          ktpDriveUrl: rKtpDrive,
          kkDriveUrl: rKkDrive,
          txCount: 1,
          lastDate: r.date,
          sourceLabel: r.programType === 'ipubers' ? 'Petani i-Pubers' : 'Riwayat Subsidi',
        });
      } else {
        existing.txCount += 1;
        if (!existing.kk && rKk.length === 16) existing.kk = rKk;
        if (!existing.ktpPhoto && rKtpPhoto) existing.ktpPhoto = rKtpPhoto;
        if (!existing.kkPhoto && rKkPhoto) existing.kkPhoto = rKkPhoto;
        if (!existing.ktpDriveUrl && rKtpDrive) existing.ktpDriveUrl = rKtpDrive;
        if (!existing.kkDriveUrl && rKkDrive) existing.kkDriveUrl = rKkDrive;
        if ((!existing.name || existing.name === 'Penerima Subsidi') && rName) existing.name = rName;
        if ((!existing.address || existing.address === '-') && rAddr) existing.address = rAddr;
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
          address: String(m.address || '').trim() || '-',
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

  // Search RDKK farmers in i-Pubers lookup
  const rdkkLookupResults = useMemo(() => {
    const raw = lookupQuery.trim();
    if (!raw) {
      return showSavedDrawer ? rdkkRecipients.slice(0, 8) : [];
    }
    const qLower = raw.toLowerCase();
    const qDigits = raw.replace(/\D/g, '');
    return rdkkRecipients
      .filter((r) => {
        if (qDigits && (r.nik.includes(qDigits) || (r.noKk || '').includes(qDigits))) return true;
        return (
          r.nama.toLowerCase().includes(qLower) ||
          (r.kelompokTani || '').toLowerCase().includes(qLower) ||
          (r.desa || '').toLowerCase().includes(qLower)
        );
      })
      .slice(0, 8);
  }, [lookupQuery, showSavedDrawer, rdkkRecipients]);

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
    const qLower = raw.toLowerCase();
    const qDigits = raw.replace(/\D/g, '');
    return records.filter((r) => {
      if (historyFilter === 'ipubers' && r.programType !== 'ipubers') return false;
      if (historyFilter === 'umum' && r.programType === 'ipubers') return false;
      if (!raw) return true;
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
        String(r.itemName || '').toLowerCase().includes(qLower) ||
        String(r.kelompokTani || '').toLowerCase().includes(qLower)
      );
    });
  }, [records, historySearch, historyFilter]);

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
        ? `Data & berkas ${profile.name} dimuat otomatis.`
        : `Data profil ${profile.name} dimuat otomatis.`,
      'success'
    );
  };

  const applyRdkkFarmer = (farmer: RdkkRecipient) => {
    if (readOnly) return;
    const saved = savedCitizens.find((c) => c.nik === farmer.nik);
    setNik(farmer.nik);
    setName(farmer.nama);
    if (farmer.noKk || saved?.kk) setKk(farmer.noKk || saved?.kk || '');
    setAddress(
      [farmer.desa, farmer.kecamatan].filter(Boolean).join(', ') || saved?.address || '-'
    );
    if (saved) {
      setKtpPhoto(saved.ktpPhoto || '');
      setKkPhoto(saved.kkPhoto || '');
      setReusedKtpDriveUrl(saved.ktpDriveUrl || '');
      setReusedKkDriveUrl(saved.kkDriveUrl || '');
      setReusedFromName(farmer.nama);
    }
    // Auto-select fertilizer SKU that still has remaining quota
    const quotaSum = getRdkkFarmerQuotaSummary(farmer, records, products);
    const matchingFert = fertilizerProducts.find((fp) => {
      const fType = detectFertilizerType(fp);
      return fType ? quotaSum.quotas[fType].sisaKg > 0 : false;
    });
    if (matchingFert) {
      setFertItemId(matchingFert.id);
    }
    setActiveTab('ipubers');
    setLookupQuery('');
    setShowSavedDrawer(false);
    onNotify(
      `Petani ${farmer.nama} (${farmer.kelompokTani}) siap verifikasi. Ambil/lengkapi foto KTP & Selfie petani.`,
      'info'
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
    if (cleanKk.length < 6 || !effectiveUmumId) return null;
    const windowDays = effectiveUmumId === 'P002' ? 7 : 30;
    const usage = getSubsidyUsageForKK(
      records,
      cleanKk,
      effectiveUmumId,
      windowDays,
      customReceiptDateIso
    );
    const check = checkSubsidyQuotaRule(
      records,
      cleanKk,
      cleanNik,
      effectiveUmumId,
      umumQty,
      customReceiptDateIso
    );
    return { usage, windowDays, check };
  }, [records, cleanKk, cleanNik, effectiveUmumId, umumQty, customReceiptDateIso]);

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
    const nextNik =
      data.nik && (!cleanBaseNik || (cleanBaseNik.length < 16 && data.nik.length > cleanBaseNik.length))
        ? data.nik
        : cleanBaseNik;
    if (nextNik && nextNik !== cleanBaseNik) {
      setNik(nextNik);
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
    // Check instant e-RDKK match from OCR NIK
    if (nextNik && nextNik.length === 16) {
      const rdkkHit = rdkkRecipients.find(
        (r) => String(r.nik || '').replace(/\D/g, '') === nextNik
      );
      if (rdkkHit) {
        if (!baseline.name.trim()) setName(rdkkHit.nama);
        if (rdkkHit.noKk && !cleanBaseKk) setKk(rdkkHit.noKk);
        if (!baseline.address.trim() && (rdkkHit.desa || rdkkHit.kecamatan)) {
          setAddress([rdkkHit.desa, rdkkHit.kecamatan].filter(Boolean).join(', '));
        }
      }
    }
  };

  const processDocumentImage = async (uploadedImg: string, docType: CameraDocType) => {
    if (readOnly) return;

    if (docType === 'SELFIE') {
      setSelfiePhoto(uploadedImg);
      captureSilentGps();
      if (isAdmin && !receiptDateTime) {
        setReceiptDateTime(getCurrentWibDateTimeLocal());
      }
      onNotify('Foto wajah / selfie petani berhasil diambil.', 'success');
      return;
    }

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

  const handlePhotoUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    docType: CameraDocType
  ) => {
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

  const resetFormFields = () => {
    setNik('');
    setKk('');
    setName('');
    setAddress('');
    setUmumQty(1);
    setFertQty(1);
    setKtpPhoto('');
    setKkPhoto('');
    setSelfiePhoto('');
    setGpsCoords(null);
    clearReusedState();
    setReceiptDateTime('');
    setVerified(false);
    setOcrMessage(null);
  };

  const handleSubmitIpubers = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    if (!selectedFertProduct || !effectiveFertId || !selectedFertType) {
      onNotify('Belum ada produk Pupuk Bersubsidi di master barang.', 'error');
      return;
    }
    if (cleanNik.length !== 16) {
      onNotify('NIK petani pembeli wajib 16 digit angka.', 'error');
      return;
    }
    if (!hasKtpDoc) {
      onNotify('Foto KTP petani wajib diambil/diunggah (OCR i-Pubers).', 'warning');
      return;
    }
    if (!selfiePhoto) {
      onNotify('Foto wajah / selfie petani pembeli wajib diambil sebagai bukti penyaluran i-Pubers.', 'warning');
      return;
    }
    if (!verified) {
      onNotify('Centang verifikasi kesesuaian KTP, wajah petani, dan alokasi e-RDKK terlebih dahulu.', 'warning');
      return;
    }
    if (safeNum(selectedFertProduct.stock) < fertQty) {
      onNotify('Stok gudang pupuk bersubsidi tidak mencukupi.', 'error');
      return;
    }

    const check = checkIpubersQuotaRule({
      rdkkRecipients,
      records,
      products,
      nik: cleanNik,
      product: selectedFertProduct,
      qty: fertQty,
    });
    if (!check.ok || !check.recipient) {
      onNotify(check.reason || 'Penebusan pupuk ditolak karena kuota e-RDKK tidak memenuhi.', 'error');
      return;
    }

    onSubmit({
      itemId: selectedFertProduct.id,
      nik: cleanNik,
      kk: cleanKk.length === 16 ? cleanKk : check.recipient.noKk || '',
      name: name.trim() || check.recipient.nama,
      address:
        address.trim() ||
        [check.recipient.desa, check.recipient.kecamatan].filter(Boolean).join(', ') ||
        '-',
      qty: fertQty,
      ktpPhoto,
      kkPhoto,
      selfiePhoto,
      ...(reusedKtpDriveUrl ? { ktpDriveUrl: reusedKtpDriveUrl } : {}),
      ...(reusedKkDriveUrl ? { kkDriveUrl: reusedKkDriveUrl } : {}),
      programType: 'ipubers',
      rdkkId: check.recipient.id,
      kelompokTani: check.recipient.kelompokTani,
      fertilizerType: selectedFertType,
      unitKg: selectedFertUnitKg,
      musimTanam: check.recipient.musimTanam,
      ...(gpsCoords ? { lat: gpsCoords.lat, lng: gpsCoords.lng } : {}),
      ...(isAdmin && customReceiptDateIso
        ? {
            receiptDateISO: customReceiptDateIso,
            receiptMonthKey: receiptDateTime.slice(0, 7),
          }
        : {}),
    });

    resetFormFields();
  };

  const handleSubmitUmum = (e: React.FormEvent) => {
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
    const product = selectedUmumProduct;
    if (!product || safeNum(product.stock) < umumQty) {
      onNotify('Stok barang subsidi tidak mencukupi.', 'error');
      return;
    }
    const check = checkSubsidyQuotaRule(
      records,
      cleanKk,
      cleanNik,
      product.id,
      umumQty,
      customReceiptDateIso
    );
    if (!check.ok) {
      onNotify(check.reason || 'Penyaluran ditolak karena melanggar kuota subsidi.', 'error');
      return;
    }
    onSubmit({
      itemId: product.id,
      nik: cleanNik,
      kk: cleanKk,
      name: name.trim(),
      address: address.trim() || '-',
      qty: umumQty,
      ktpPhoto,
      kkPhoto,
      ...(selfiePhoto ? { selfiePhoto } : {}),
      ...(reusedKtpDriveUrl ? { ktpDriveUrl: reusedKtpDriveUrl } : {}),
      ...(reusedKkDriveUrl ? { kkDriveUrl: reusedKkDriveUrl } : {}),
      programType: 'umum',
      ...(isAdmin && customReceiptDateIso
        ? {
            receiptDateISO: customReceiptDateIso,
            receiptMonthKey: receiptDateTime.slice(0, 7),
          }
        : {}),
    });
    resetFormFields();
  };

  return (
    <div className="space-y-4">
      {/* Mode / Sub-View Tab Bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-2">
        <button
          type="button"
          onClick={() => setActiveTab('ipubers')}
          className={`flex-1 min-w-[180px] min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
            activeTab === 'ipubers'
              ? 'bg-emerald-700 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <Sprout className="w-4 h-4 shrink-0" />
          <span>Pupuk Bersubsidi (i-Pubers)</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('rdkk')}
          className={`flex-1 min-w-[180px] min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
            activeTab === 'rdkk'
              ? 'bg-emerald-700 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <UserCheck className="w-4 h-4 shrink-0" />
          <span>Data e-RDKK &amp; Poktan ({rdkkRecipients.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('umum')}
          className={`flex-1 min-w-[180px] min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
            activeTab === 'umum'
              ? 'bg-red-700 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>Subsidi LPG 3kg</span>
        </button>
      </div>

      {activeTab === 'rdkk' ? (
        <RdkkManagementPanel
          recipients={rdkkRecipients}
          records={records}
          products={products}
          isAdmin={isAdmin}
          readOnly={readOnly}
          adminToken={adminToken}
          onSaveRdkk={(nextList, summary) => onSaveRdkk?.(nextList, summary)}
          onRemoveRdkk={(id) => onRemoveRdkk?.(id)}
          onSelectFarmerForRedeem={applyRdkkFarmer}
          onNotify={onNotify}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* LEFT: Form (i-Pubers or Subsidi Umum) */}
          {activeTab === 'ipubers' ? (
            <form
              onSubmit={handleSubmitIpubers}
              className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white overflow-hidden"
            >
              <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex items-start justify-between gap-3 bg-emerald-50/40">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Penebusan Pupuk Bersubsidi (Alur i-Pubers)
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Scan KTP OCR + ambil foto wajah/selfie petani, cek kuota e-RDKK &amp; Kelompok Tani otomatis.
                  </p>
                </div>
                <Sprout className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
              </div>

              <div className="p-4 sm:p-5 space-y-5">
                {/* Search RDKK Farmer */}
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="ipubers-lookup"
                      className="text-xs font-bold text-emerald-950 inline-flex items-center gap-1.5"
                    >
                      <Search className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      Cari Petani e-RDKK (NIK / Nama / Poktan)
                    </label>
                    {rdkkRecipients.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowSavedDrawer((v) => !v)}
                        className="text-[11px] font-bold text-emerald-800 hover:underline"
                      >
                        {showSavedDrawer
                          ? 'Tutup Daftar'
                          : `Lihat ${rdkkRecipients.length} Petani e-RDKK`}
                      </button>
                    )}
                  </div>

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="ipubers-lookup"
                      type="text"
                      disabled={readOnly}
                      value={lookupQuery}
                      onChange={(e) => setLookupQuery(e.target.value)}
                      placeholder="Ketik NIK, Nama Petani, atau Nama Kelompok Tani..."
                      className="w-full min-h-[40px] rounded-xl border border-emerald-200 bg-white pl-9 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-200 focus:border-emerald-700"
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
                    <div className="rounded-xl border border-emerald-200 bg-white divide-y divide-slate-100 max-h-60 overflow-y-auto clean-scroll">
                      {rdkkLookupResults.length === 0 ? (
                        <p className="px-3 py-3 text-center text-[11px] text-slate-500">
                          {rdkkRecipients.length === 0
                            ? 'Belum ada data e-RDKK. Buka tab "Data e-RDKK & Poktan" untuk upload file RDKK terlebih dahulu.'
                            : 'Tidak ada petani e-RDKK yang cocok.'}
                        </p>
                      ) : (
                        rdkkLookupResults.map((farmer) => {
                          const sum = getRdkkFarmerQuotaSummary(farmer, records, products);
                          const totalSisa = sum.totalSisaKg;
                          return (
                            <div
                              key={farmer.id}
                              className="px-3 py-2.5 flex items-center justify-between gap-2.5 hover:bg-emerald-50/40"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <p className="text-xs font-bold text-slate-900 truncate">
                                    {farmer.nama}
                                  </p>
                                  <span className="rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                                    {farmer.kelompokTani}
                                  </span>
                                </div>
                                <p className="font-mono text-[11px] text-slate-600 truncate">
                                  NIK {farmer.nik} · Sisa total {totalSisa} kg
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={readOnly}
                                onClick={() => applyRdkkFarmer(farmer)}
                                className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-800 shrink-0"
                              >
                                Pilih Petani
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>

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

                {/* Step 1: Foto KTP OCR + Foto Wajah/Selfie Petani */}
                <div className="space-y-3">
                  <div>
                    <p className="text-xs font-bold text-slate-800">
                      1. Verifikasi Foto KTP (OCR) &amp; Foto Wajah / Selfie Petani Pembeli
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Wajib melampirkan KTP petani (otomatis OCR NIK) dan foto wajah petani saat penebusan.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* KTP OCR */}
                    <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                      <p className="text-xs font-bold text-slate-800">
                        Foto KTP (OCR) <span className="text-red-600">*</span>
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={readOnly || ocrLoading}
                          onClick={() => setCameraDocType('KTP')}
                          className="min-h-[38px] flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-2.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45"
                        >
                          <Camera className="w-3.5 h-3.5 shrink-0" />
                          <span>Kamera</span>
                        </button>
                        <label
                          className={`min-h-[38px] flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 ${
                            readOnly || ocrLoading ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                          }`}
                        >
                          <FileImage className="w-3.5 h-3.5 shrink-0" />
                          <span>{ocrLoading ? 'OCR...' : 'Upload'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            disabled={readOnly || ocrLoading}
                            onChange={(e) => handlePhotoUpload(e, 'KTP')}
                          />
                        </label>
                      </div>
                      {ktpPhoto && (
                        <div className="space-y-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenPhoto(ktpPhoto, 'Foto_KTP_Petani')}
                            className="w-full rounded-xl border border-slate-200 overflow-hidden bg-slate-100 h-28 flex items-center justify-center"
                          >
                            <img
                              src={ktpPhoto}
                              alt="Pratinjau KTP Petani"
                              className="w-full h-full object-contain"
                            />
                          </button>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              disabled={readOnly || ocrLoading}
                              onClick={() => handleManualRotate('KTP')}
                              className="flex-1 min-h-[30px] inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700"
                            >
                              <RotateCw className="w-3 h-3" />
                              Putar
                            </button>
                            <button
                              type="button"
                              disabled={readOnly || ocrLoading}
                              onClick={() => handleRescanOcr('KTP')}
                              className="flex-1 min-h-[30px] inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700"
                            >
                              <ScanText className="w-3 h-3" />
                              OCR
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Selfie / Wajah Petani */}
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/30 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-1">
                        <p className="text-xs font-bold text-emerald-950">
                          Foto Wajah / Selfie <span className="text-red-600">*</span>
                        </p>
                        {gpsCoords && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700">
                            <MapPin className="w-3 h-3" />
                            GPS Aktif
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() => setCameraDocType('SELFIE')}
                          className="min-h-[38px] flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-2.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-45"
                        >
                          <Camera className="w-3.5 h-3.5 shrink-0" />
                          <span>Selfie</span>
                        </button>
                        <label
                          className={`min-h-[38px] flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-emerald-300 bg-white px-2.5 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-50 ${
                            readOnly ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                          }`}
                        >
                          <FileImage className="w-3.5 h-3.5 shrink-0" />
                          <span>Upload</span>
                          <input
                            type="file"
                            accept="image/*"
                            capture="user"
                            className="hidden"
                            disabled={readOnly}
                            onChange={(e) => handlePhotoUpload(e, 'SELFIE')}
                          />
                        </label>
                      </div>
                      {selfiePhoto ? (
                        <div className="space-y-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenPhoto(selfiePhoto, 'Foto_Wajah_Petani')}
                            className="w-full rounded-xl border border-emerald-200 overflow-hidden bg-slate-100 h-28 flex items-center justify-center"
                          >
                            <img
                              src={selfiePhoto}
                              alt="Foto Wajah Petani"
                              className="w-full h-full object-cover"
                            />
                          </button>
                          <button
                            type="button"
                            disabled={readOnly}
                            onClick={() => setSelfiePhoto('')}
                            className="w-full min-h-[30px] rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-600 hover:text-red-700"
                          >
                            Hapus / Ambil Ulang Wajah
                          </button>
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-500 py-3 text-center">
                          Belum ada foto wajah petani pembeli.
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Step 2: Identitas & Status Kelayakan e-RDKK */}
                <div className="pt-4 border-t border-slate-100 space-y-3">
                  <p className="text-xs font-bold text-slate-800">
                    2. Identitas &amp; Validasi Kuota e-RDKK
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="ipubers-nik" className="block text-xs font-semibold text-slate-700 mb-1">
                        NIK Petani (16 digit)
                      </label>
                      <input
                        id="ipubers-nik"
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
                      <label htmlFor="ipubers-name" className="block text-xs font-semibold text-slate-700 mb-1">
                        Nama Lengkap Petani
                      </label>
                      <input
                        id="ipubers-name"
                        type="text"
                        disabled={readOnly}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Sesuai KTP & e-RDKK"
                        required
                        className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                      />
                    </div>
                  </div>

                  {/* e-RDKK Live Eligibility & Kelompok Tani Card */}
                  {cleanNik.length === 16 && (
                    matchedRdkkFarmer && matchedRdkkQuota ? (
                      <div className="rounded-2xl border border-emerald-300 bg-emerald-50/70 p-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-bold text-emerald-950 inline-flex items-center gap-1.5">
                              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                              Terdaftar di e-RDKK: {matchedRdkkFarmer.nama}
                            </p>
                            <p className="text-[11px] text-emerald-900 mt-0.5">
                              Poktan: <strong>{matchedRdkkFarmer.kelompokTani}</strong>
                              {matchedRdkkFarmer.gapoktan ? ` · ${matchedRdkkFarmer.gapoktan}` : ''}
                              {matchedRdkkFarmer.desa ? ` · ${matchedRdkkFarmer.desa}` : ''}
                            </p>
                            {(matchedRdkkFarmer.komoditas || matchedRdkkFarmer.luasLahanHa) && (
                              <p className="text-[11px] text-emerald-800">
                                Komoditas: {matchedRdkkFarmer.komoditas || '-'}
                                {matchedRdkkFarmer.luasLahanHa
                                  ? ` · Luas Lahan ${matchedRdkkFarmer.luasLahanHa} Ha`
                                  : ''}
                                {matchedRdkkFarmer.musimTanam
                                  ? ` · MT ${matchedRdkkFarmer.musimTanam}`
                                  : ''}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          {(['UREA', 'NPK', 'NPK_KHUSUS', 'ORGANIK'] as FertilizerType[]).map(
                            (fKey) => {
                              const info = matchedRdkkQuota.quotas[fKey];
                              if (info.kuotaKg <= 0) return null;
                              const pct = Math.min(
                                100,
                                Math.round((info.terpakaiKg / Math.max(1, info.kuotaKg)) * 100)
                              );
                              return (
                                <div
                                  key={fKey}
                                  className="rounded-xl border border-emerald-200 bg-white px-2.5 py-2 space-y-1"
                                >
                                  <div className="flex items-center justify-between text-[11px]">
                                    <span className="font-bold text-slate-800">
                                      {FERTILIZER_LABELS[fKey]}
                                    </span>
                                    <span className="font-bold text-emerald-700 tabular-nums">
                                      Sisa {info.sisaKg} kg
                                    </span>
                                  </div>
                                  <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                                    <div
                                      className="h-full bg-emerald-600 rounded-full"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                  <p className="text-[10px] text-slate-500 tabular-nums">
                                    Tertebus {info.terpakaiKg} / {info.kuotaKg} kg
                                  </p>
                                </div>
                              );
                            }
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-red-300 bg-red-50 px-3.5 py-3 text-xs text-red-900 space-y-1.5">
                        <p className="font-bold inline-flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
                          NIK belum terdaftar di master e-RDKK aktif
                        </p>
                        <p className="text-[11px] leading-relaxed">
                          Sesuai ketentuan i-Pubers, hanya petani yang terdaftar di e-RDKK dengan sisa alokasi kuota yang berhak menebus pupuk bersubsidi.
                        </p>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('rdkk')}
                            className="inline-flex items-center gap-1 rounded-lg bg-red-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-red-800"
                          >
                            Buka / Upload Data e-RDKK
                          </button>
                        )}
                      </div>
                    )
                  )}

                  {/* Select Fertilizer Product + Qty */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label htmlFor="fert-item" className="block text-xs font-semibold text-slate-700 mb-1">
                        Jenis Pupuk Bersubsidi
                      </label>
                      <select
                        id="fert-item"
                        disabled={readOnly}
                        value={effectiveFertId}
                        onChange={(e) => setFertItemId(e.target.value)}
                        className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                      >
                        {fertilizerProducts.length === 0 ? (
                          <option value="">Belum ada SKU Pupuk di Gudang</option>
                        ) : (
                          fertilizerProducts.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} — {formatRp(p.sellPrice)} (Stok {p.stock})
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="fert-qty" className="block text-xs font-semibold text-slate-700 mb-1">
                        Jumlah ({selectedFertProduct?.unit || 'Sak'})
                      </label>
                      <input
                        id="fert-qty"
                        type="number"
                        min={1}
                        max={200}
                        disabled={readOnly}
                        value={fertQty}
                        onChange={(e) => setFertQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
                        required
                        className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                      />
                    </div>
                  </div>

                  {selectedFertProduct && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-slate-700">
                        Total Tebus: <strong>{fertQty * selectedFertUnitKg} kg</strong> ({fertQty}{' '}
                        {selectedFertProduct.unit})
                      </span>
                      <span className="font-bold text-slate-900 tabular-nums">
                        {formatRp(fertQty * safeNum(selectedFertProduct.sellPrice))}
                      </span>
                    </div>
                  )}

                  {ipubersCheck && !ipubersCheck.ok && matchedRdkkFarmer && (
                    <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-900">
                      {ipubersCheck.reason}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="ipubers-addr" className="block text-xs font-semibold text-slate-700 mb-1">
                        Desa / Alamat Petani
                      </label>
                      <input
                        id="ipubers-addr"
                        type="text"
                        disabled={readOnly}
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="Desa / Dusun / RT-RW"
                        className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                      />
                    </div>
                    <div>
                      <label htmlFor="ipubers-kk" className="block text-xs font-semibold text-slate-700 mb-1">
                        No. KK (Opsional / jika tertera)
                      </label>
                      <input
                        id="ipubers-kk"
                        type="text"
                        inputMode="numeric"
                        maxLength={16}
                        disabled={readOnly}
                        value={kk}
                        onChange={(e) => setKk(e.target.value.replace(/\D/g, '').slice(0, 16))}
                        placeholder="16 digit jika ada"
                        className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-sm focus:bg-white"
                      />
                    </div>
                  </div>

                  {isAdmin && hasUploadedDocs && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor="ipubers-receipt-date"
                          className="text-xs font-bold text-amber-950 inline-flex items-center gap-1.5"
                        >
                          <CalendarClock className="w-4 h-4 text-amber-700 shrink-0" />
                          Tanggal &amp; Waktu Tebus (Khusus Admin)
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
                        id="ipubers-receipt-date"
                        type="datetime-local"
                        value={receiptDateTime || getCurrentWibDateTimeLocal()}
                        onChange={(e) => setReceiptDateTime(e.target.value)}
                        className="w-full min-h-[42px] rounded-xl border border-amber-300 bg-white px-3 text-sm text-slate-900 tabular-nums"
                      />
                    </div>
                  )}
                </div>

                {/* Step 3: Verifikasi & Submit */}
                <div className="pt-4 border-t border-slate-100 space-y-3">
                  <label className="flex items-start gap-2.5 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={readOnly}
                      checked={verified}
                      onChange={(e) => setVerified(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-200"
                    />
                    <span className="inline-flex items-center gap-1.5 leading-relaxed">
                      <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                      Saya telah memverifikasi wajah petani pembeli, KTP fisik, dan alokasi kuota e-RDKK.
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={readOnly || ocrLoading || (ipubersCheck !== null && !ipubersCheck.ok)}
                    className="w-full min-h-[46px] rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-45 transition-colors"
                  >
                    Salurkan Pupuk &amp; Cetak Struk i-Pubers
                  </button>
                </div>
              </div>
            </form>
          ) : (
            /* EXISTING SUBSIDY LPG 3KG - 100% INTACT */
            <form
              onSubmit={handleSubmitUmum}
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
                          onClick={resetFormFields}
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
                        value={effectiveUmumId}
                        onChange={(e) => {
                          setUmumItemId(e.target.value);
                          if (e.target.value === 'P002') setUmumQty(1);
                        }}
                        className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                      >
                        {generalSubsidyProducts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.stock})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="sub-qty" className="block text-xs font-semibold text-slate-700 mb-1">
                        Jumlah {effectiveUmumId === 'P002' ? '(Maks 1/KTP)' : '(Maks 2/KK)'}
                      </label>
                      <input
                        id="sub-qty"
                        type="number"
                        min={1}
                        max={effectiveUmumId === 'P002' ? 1 : 2}
                        disabled={readOnly}
                        value={umumQty}
                        onChange={(e) => setUmumQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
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
          )}

          {/* RIGHT: Shared Riwayat Penyaluran with i-Pubers filter + Selfie/KTP/KK viewers */}
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Riwayat Penyaluran</h3>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {filteredHistory.length} catatan
                  </span>
                </div>
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Filter NIK / Nama / Poktan..."
                  aria-label="Filter riwayat penyaluran subsidi"
                  className="min-h-[36px] w-full sm:w-52 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs focus:bg-white"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'all', label: 'Semua' },
                  { id: 'ipubers', label: 'i-Pubers Pupuk' },
                  { id: 'umum', label: 'LPG 3kg' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setHistoryFilter(f.id as 'all' | 'ipubers' | 'umum')}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
                      historyFilter === f.id
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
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
                  const isIpubers = r.programType === 'ipubers';
                  const totalKg = isIpubers
                    ? safeNum(r.qty) * (safeNum(r.unitKg) || 50)
                    : 0;
                  return (
                    <div
                      key={r.id}
                      className="px-4 py-3 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50/50 transition-colors"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-xs font-bold text-slate-900 truncate">{r.name}</p>
                          {isIpubers && (
                            <span className="rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                              i-Pubers{r.kelompokTani ? ` · ${r.kelompokTani}` : ''}
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-semibold text-red-700">
                          {r.itemName} x{r.qty}
                          {isIpubers && totalKg > 0 ? ` (${totalKg} kg)` : ''}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500 truncate">
                          NIK {maskId(r.nik)}
                          {r.kk ? ` · KK ${maskId(r.kk)}` : ''} · {formatDateTimeID(r.date)}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold">
                          {r.ktpPhoto && (
                            <button
                              type="button"
                              onClick={() => onOpenPhoto(r.ktpPhoto, `KTP_${r.name}`)}
                              className="text-slate-700 hover:underline"
                            >
                              Lihat KTP
                            </button>
                          )}
                          {r.selfiePhoto && (
                            <button
                              type="button"
                              onClick={() => onOpenPhoto(r.selfiePhoto || '', `Wajah_${r.name}`)}
                              className="text-emerald-700 hover:underline"
                            >
                              Lihat Foto Wajah
                            </button>
                          )}
                          {r.kkPhoto && (
                            <button
                              type="button"
                              onClick={() => onOpenPhoto(r.kkPhoto, `KK_${r.name}`)}
                              className="text-slate-700 hover:underline"
                            >
                              Lihat KK
                            </button>
                          )}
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
                          {isSafeHttpUrl(r.selfieDriveUrl) && (
                            <a
                              href={r.selfieDriveUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-emerald-700 hover:underline inline-flex items-center gap-0.5"
                            >
                              <ExternalLink className="w-2.5 h-2.5" />
                              Wajah Drive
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
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {canReuse && !readOnly && (
                          <button
                            type="button"
                            onClick={() => {
                              if (isIpubers) {
                                const rdkkHit = rdkkRecipients.find((x) => x.nik === rNik);
                                if (rdkkHit) {
                                  applyRdkkFarmer(rdkkHit);
                                  return;
                                }
                              }
                              const matched = savedCitizens.find((c) => c.nik === rNik);
                              if (matched) {
                                applySavedCitizen(matched);
                              } else {
                                applySavedCitizen({
                                  nik: rNik,
                                  kk: rKk.length === 16 ? rKk : '',
                                  name: r.name,
                                  address: r.address || '-',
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
                            title={`Pakai ulang data ${r.name}`}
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
        </div>
      )}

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
