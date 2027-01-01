import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ExternalLink,
  FileScan,
  FolderOpen,
  ImagePlus,
  Loader2,
  LocateFixed,
  MapPin,
  Phone,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import type { Employee } from '../types';
import { compressImageFile, formatDateTimeID, isSafeHttpUrl } from '../lib/format';
import { countEmployeeWorkDays } from '../lib/whatsappReport';
import { Modal } from './Modal';

export type EmployeeDossierPatch = Pick<
  Employee,
  | 'nik'
  | 'noKk'
  | 'namaKepalaKeluarga'
  | 'ktpPhoto'
  | 'kkPhoto'
  | 'ocrUpdatedAt'
  | 'tempatLahir'
  | 'tanggalLahir'
  | 'jenisKelamin'
  | 'agama'
  | 'statusPerkawinan'
  | 'golonganDarah'
  | 'pendidikan'
  | 'jurusan'
  | 'alamatKtp'
  | 'rtRw'
  | 'kelurahan'
  | 'kecamatan'
  | 'kotaKabupaten'
  | 'kodePos'
  | 'phone'
  | 'email'
  | 'emergencyName'
  | 'emergencyRelation'
  | 'emergencyPhone'
  | 'homeAddress'
  | 'homeLat'
  | 'homeLng'
  | 'homeSharelocUrl'
  | 'tanggalMulaiKerja'
  | 'bankName'
  | 'noRekening'
  | 'npwp'
  | 'bpjsKesehatan'
  | 'bpjsKetenagakerjaan'
  | 'catatanHr'
>;

interface EmployeeDossierModalProps {
  open: boolean;
  employee: Employee | null;
  adminToken: string | null;
  onClose: () => void;
  onSaveDossier: (employeeId: string, patch: EmployeeDossierPatch) => void;
  onOpenPhoto: (src: string, title: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

const AGAMA_OPTIONS = ['Islam', 'Kristen', 'Katolik', 'Hindu', 'Buddha', 'Konghucu', 'Lainnya'];
const PERKAWINAN_OPTIONS = ['Belum Kawin', 'Kawin', 'Cerai Hidup', 'Cerai Mati'];
const GOL_DARAH_OPTIONS = ['A', 'B', 'AB', 'O', '-'];
const PENDIDIKAN_OPTIONS = ['SD', 'SMP', 'SMA / SMK', 'D1 / D2 / D3', 'D4 / S1', 'S2 / S3', 'Lainnya'];
const BANK_OPTIONS = ['BNI', 'BRI', 'Mandiri', 'BCA', 'Bank Jatim'];
const JURUSAN_BY_PENDIDIKAN: Record<string, string[]> = {
  'SMA / SMK': [
    'IPA',
    'IPS',
    'Bahasa',
    'Akuntansi & Keuangan Lembaga',
    'Bisnis Daring & Pemasaran / Retail',
    'Otomatisasi & Tata Kelola Perkantoran',
    'Teknik Komputer & Jaringan (TKJ)',
    'Rekayasa Perangkat Lunak (RPL)',
    'Multimedia / DKV',
    'Teknik Kendaraan Ringan / Otomotif',
    'Teknik Mesin',
    'Agribisnis / Pertanian',
    'Tata Boga / Kuliner',
    'Perhotelan / Pariwisata',
  ],
  'D1 / D2 / D3': [
    'Akuntansi',
    'Manajemen Informatika',
    'Teknik Informatika',
    'Administrasi Bisnis / Perkantoran',
    'Manajemen Pemasaran / Retail',
    'Keuangan & Perbankan',
    'Teknik Mesin',
    'Teknik Elektro',
    'Pertanian / Agribisnis',
    'Perhotelan / Pariwisata',
    'Kebidanan / Keperawatan',
  ],
  'D4 / S1': [
    'Akuntansi',
    'Manajemen',
    'Ekonomi / Ekonomi Pembangunan',
    'Ekonomi Syariah',
    'Ilmu Komputer / Teknik Informatika',
    'Sistem Informasi',
    'Administrasi Bisnis / Publik',
    'Hukum',
    'Ilmu Komunikasi',
    'Psikologi',
    'Pertanian / Agribisnis',
    'Teknik Sipil',
    'Teknik Industri',
    'Teknik Elektro',
    'Pendidikan / Keguruan',
    'Kesehatan Masyarakat / Keperawatan',
  ],
  'S2 / S3': [
    'Magister Manajemen (MM)',
    'Magister Akuntansi (M.Ak)',
    'Magister Ekonomi',
    'Magister Ilmu Komputer / TI',
    'Magister Hukum (MH)',
    'Magister Administrasi Bisnis / Publik',
    'Magister Pendidikan (M.Pd)',
    'Magister Pertanian / Agribisnis',
    'Magister Kesehatan',
  ],
};
const CUSTOM_JURUSAN_VALUE = '__LAINNYA__';
const EMERGENCY_RELATIONS = [
  'Suami / Istri',
  'Orang Tua',
  'Anak',
  'Saudara Kandung',
  'Kerabat Terdekat',
];

function extractLatLngFromUrl(url: string): { lat: number; lng: number } | null {
  const s = (url || '').trim();
  if (!s) return null;
  const patterns = [
    /[?&]q=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
    /@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
    /^(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)$/,
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
        return { lat, lng };
      }
    }
  }
  return null;
}

interface OcrResultData {
  nik?: string;
  noKk?: string;
  nama?: string;
  namaKepalaKeluarga?: string;
  tempatLahir?: string;
  tanggalLahir?: string;
  jenisKelamin?: string;
  golonganDarah?: string;
  agama?: string;
  statusPerkawinan?: string;
  pendidikan?: string;
  alamatKtp?: string;
  rtRw?: string;
  kelurahan?: string;
  kecamatan?: string;
  kotaKabupaten?: string;
  kodePos?: string;
}

export const EmployeeDossierModal: React.FC<EmployeeDossierModalProps> = ({
  open,
  employee,
  adminToken,
  onClose,
  onSaveDossier,
  onOpenPhoto,
  onNotify,
}) => {
  const [form, setForm] = useState<EmployeeDossierPatch>({});
  const [ocrBusy, setOcrBusy] = useState<'KTP' | 'KK' | null>(null);
  const [ocrStatus, setOcrStatus] = useState<{ kind: 'KTP' | 'KK'; text: string; ok: boolean } | null>(null);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [customJurusanMode, setCustomJurusanMode] = useState(false);

  const ktpCameraRef = useRef<HTMLInputElement | null>(null);
  const ktpFileRef = useRef<HTMLInputElement | null>(null);
  const kkCameraRef = useRef<HTMLInputElement | null>(null);
  const kkFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open || !employee) return;
    const initPendidikan = employee.pendidikan || '';
    const initJurusan = employee.jurusan || '';
    const initMajorOpts = JURUSAN_BY_PENDIDIKAN[initPendidikan] || [];
    setCustomJurusanMode(Boolean(initJurusan) && initMajorOpts.length > 0 && !initMajorOpts.includes(initJurusan));
    setForm({
      nik: employee.nik || '',
      noKk: employee.noKk || '',
      namaKepalaKeluarga: employee.namaKepalaKeluarga || '',
      ktpPhoto: employee.ktpPhoto || '',
      kkPhoto: employee.kkPhoto || '',
      ocrUpdatedAt: employee.ocrUpdatedAt || '',
      tempatLahir: employee.tempatLahir || '',
      tanggalLahir: employee.tanggalLahir || '',
      jenisKelamin: employee.jenisKelamin || '',
      agama: employee.agama || '',
      statusPerkawinan: employee.statusPerkawinan || '',
      golonganDarah: employee.golonganDarah || '',
      pendidikan: initPendidikan,
      jurusan: initJurusan,
      alamatKtp: employee.alamatKtp || '',
      rtRw: employee.rtRw || '',
      kelurahan: employee.kelurahan || '',
      kecamatan: employee.kecamatan || '',
      kotaKabupaten: employee.kotaKabupaten || '',
      kodePos: employee.kodePos || '',
      phone: employee.phone || '',
      email: employee.email || '',
      emergencyName: employee.emergencyName || '',
      emergencyRelation: employee.emergencyRelation || 'Orang Tua',
      emergencyPhone: employee.emergencyPhone || '',
      homeAddress: employee.homeAddress || '',
      homeLat: employee.homeLat ?? null,
      homeLng: employee.homeLng ?? null,
      homeSharelocUrl: employee.homeSharelocUrl || '',
      tanggalMulaiKerja: employee.tanggalMulaiKerja || '',
      bankName: employee.bankName || '',
      noRekening: employee.noRekening || '',
      npwp: employee.npwp || '',
      bpjsKesehatan: employee.bpjsKesehatan || employee.bpjs || '',
      bpjsKetenagakerjaan: employee.bpjsKetenagakerjaan || '',
      catatanHr: employee.catatanHr || '',
    });
    setOcrStatus(null);
    setOcrBusy(null);
  }, [open, employee]);

  if (!employee) return null;

  const setField = <K extends keyof EmployeeDossierPatch>(key: K, value: EmployeeDossierPatch[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const runOcr = async (docType: 'KTP' | 'KK', dataUrl: string) => {
    if (!adminToken) {
      onNotify('Sesi Manager/Admin tidak aktif. Silakan login ulang sebagai Manager.', 'error');
      return;
    }
    setOcrBusy(docType);
    setOcrStatus(null);
    try {
      const mimeMatch = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,/);
      const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
      const resp = await fetch('/api/ocr-employee-doc', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          docType,
          imageBase64: dataUrl,
          mimeType,
        }),
      });
      const json = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        data?: OcrResultData;
      } | null;

      if (!resp.ok || !json?.ok || !json.data) {
        const errMsg = json?.error || `OCR ${docType} gagal membaca dokumen. Silakan lengkapi manual.`;
        setOcrStatus({ kind: docType, text: errMsg, ok: false });
        onNotify(errMsg, 'warning');
        return;
      }

      const d = json.data;
      const nowIso = new Date().toISOString();
      let filledCount = 0;

      setForm((prev) => {
        const next: EmployeeDossierPatch = { ...prev, ocrUpdatedAt: nowIso };
        const applyIfValue = <K extends keyof EmployeeDossierPatch>(
          key: K,
          val: string | undefined,
          forceOverwrite = false
        ) => {
          const clean = (val || '').trim();
          if (!clean) return;
          const existing = String(prev[key] || '').trim();
          if (forceOverwrite || !existing || docType === 'KTP') {
            next[key] = clean as EmployeeDossierPatch[K];
            filledCount += 1;
          }
        };

        if (docType === 'KTP') {
          applyIfValue('nik', d.nik, true);
          applyIfValue('tempatLahir', d.tempatLahir);
          applyIfValue('tanggalLahir', d.tanggalLahir);
          if (d.jenisKelamin === 'Laki-laki' || d.jenisKelamin === 'Perempuan') {
            next.jenisKelamin = d.jenisKelamin;
            filledCount += 1;
          }
          applyIfValue('golonganDarah', d.golonganDarah);
          applyIfValue('agama', d.agama);
          applyIfValue('statusPerkawinan', d.statusPerkawinan);
          applyIfValue('alamatKtp', d.alamatKtp);
          applyIfValue('rtRw', d.rtRw);
          applyIfValue('kelurahan', d.kelurahan);
          applyIfValue('kecamatan', d.kecamatan);
          applyIfValue('kotaKabupaten', d.kotaKabupaten);
          applyIfValue('kodePos', d.kodePos);
        } else {
          applyIfValue('noKk', d.noKk, true);
          applyIfValue('namaKepalaKeluarga', d.namaKepalaKeluarga, true);
          applyIfValue('nik', d.nik);
          applyIfValue('tempatLahir', d.tempatLahir);
          applyIfValue('tanggalLahir', d.tanggalLahir);
          if (!prev.jenisKelamin && (d.jenisKelamin === 'Laki-laki' || d.jenisKelamin === 'Perempuan')) {
            next.jenisKelamin = d.jenisKelamin;
            filledCount += 1;
          }
          applyIfValue('agama', d.agama);
          applyIfValue('statusPerkawinan', d.statusPerkawinan);
          applyIfValue('pendidikan', d.pendidikan, true);
          applyIfValue('alamatKtp', d.alamatKtp);
          applyIfValue('rtRw', d.rtRw);
          applyIfValue('kelurahan', d.kelurahan);
          applyIfValue('kecamatan', d.kecamatan);
          applyIfValue('kotaKabupaten', d.kotaKabupaten);
          applyIfValue('kodePos', d.kodePos);
        }
        return next;
      });

      const msg =
        filledCount > 0
          ? `OCR ${docType} selesai: ${filledCount} kolom berhasil dibaca otomatis. Mohon cek kembali sebelum menyimpan.`
          : `Foto ${docType} tersimpan, namun teks kurang jelas untuk OCR. Silakan ketik manual atau foto ulang lebih terang.`;
      setOcrStatus({ kind: docType, text: msg, ok: filledCount > 0 });
      onNotify(msg, filledCount > 0 ? 'success' : 'warning');
    } catch {
      const msg = `Gagal menghubungi layanan OCR ${docType}. Foto tetap tersimpan, silakan isi manual.`;
      setOcrStatus({ kind: docType, text: msg, ok: false });
      onNotify(msg, 'error');
    } finally {
      setOcrBusy(null);
    }
  };

  const handlePickDoc = async (docType: 'KTP' | 'KK', fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const file = fileList[0];
    if (!file.type.startsWith('image/')) {
      onNotify(`Pilih file gambar JPG/PNG/WebP untuk foto ${docType}.`, 'warning');
      return;
    }
    try {
      const compressed = await compressImageFile(file, 1280, 0.85);
      if (!compressed) {
        onNotify(`Gagal memproses foto ${docType}.`, 'error');
        return;
      }
      if (docType === 'KTP') {
        setField('ktpPhoto', compressed);
      } else {
        setField('kkPhoto', compressed);
      }
      void runOcr(docType, compressed);
    } catch {
      onNotify(`Terjadi kesalahan saat membaca foto ${docType}.`, 'error');
    }
  };

  const handleCaptureGps = () => {
    if (!navigator.geolocation) {
      onNotify('Perangkat ini tidak mendukung GPS. Tempel link Google Maps secara manual.', 'warning');
      return;
    }
    setGpsBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const mapsUrl = `https://www.google.com/maps?q=${lat},${lng}`;
        setForm((prev) => ({
          ...prev,
          homeLat: lat,
          homeLng: lng,
          homeSharelocUrl: mapsUrl,
        }));
        setGpsBusy(false);
        onNotify(`Koordinat GPS rumah berhasil diambil (${lat}, ${lng}).`, 'success');
      },
      () => {
        setGpsBusy(false);
        onNotify('Izin lokasi ditolak atau GPS belum aktif. Anda bisa menempel link shareloc manual.', 'warning');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const handleSharelocUrlChange = (val: string) => {
    const parsed = extractLatLngFromUrl(val);
    setForm((prev) => ({
      ...prev,
      homeSharelocUrl: val,
      ...(parsed ? { homeLat: parsed.lat, homeLng: parsed.lng } : {}),
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nikClean = (form.nik || '').replace(/\D/g, '');
    const kkClean = (form.noKk || '').replace(/\D/g, '');
    if (nikClean && nikClean.length !== 16) {
      onNotify('NIK harus terdiri dari 16 digit angka (atau kosongkan dulu bila belum lengkap).', 'warning');
      return;
    }
    if (kkClean && kkClean.length !== 16) {
      onNotify('No. KK harus terdiri dari 16 digit angka (atau kosongkan dulu bila belum lengkap).', 'warning');
      return;
    }
    const sharelocClean = (form.homeSharelocUrl || '').trim();
    if (sharelocClean && !isSafeHttpUrl(sharelocClean)) {
      onNotify('Link Shareloc Rumah harus berupa URL valid (https://...).', 'warning');
      return;
    }

    onSaveDossier(employee.id, {
      ...form,
      nik: nikClean,
      noKk: kkClean,
      phone: (form.phone || '').trim(),
      email: (form.email || '').trim(),
      emergencyName: (form.emergencyName || '').trim(),
      emergencyPhone: (form.emergencyPhone || '').trim(),
      homeSharelocUrl: sharelocClean,
      homeAddress: (form.homeAddress || '').trim(),
      alamatKtp: (form.alamatKtp || '').trim(),
      rtRw: (form.rtRw || '').trim(),
      kelurahan: (form.kelurahan || '').trim(),
      kecamatan: (form.kecamatan || '').trim(),
      kotaKabupaten: (form.kotaKabupaten || '').trim(),
      kodePos: (form.kodePos || '').replace(/\D/g, ''),
      namaKepalaKeluarga: (form.namaKepalaKeluarga || '').trim(),
      tempatLahir: (form.tempatLahir || '').trim(),
      jurusan: JURUSAN_BY_PENDIDIKAN[form.pendidikan || ''] ? (form.jurusan || '').trim() : '',
      bankName: (form.bankName || '').trim(),
      noRekening: (form.noRekening || '').trim(),
      npwp: (form.npwp || '').trim(),
      bpjsKesehatan: (form.bpjsKesehatan || '').trim(),
      bpjsKetenagakerjaan: (form.bpjsKetenagakerjaan || '').trim(),
      catatanHr: (form.catatanHr || '').trim(),
    });
    onClose();
  };

  const folderSlug = `${employee.id}_${employee.name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '')}`;
  const validSharelocHref = form.homeSharelocUrl && isSafeHttpUrl(form.homeSharelocUrl)
    ? form.homeSharelocUrl
    : form.homeLat != null && form.homeLng != null
      ? `https://www.google.com/maps?q=${form.homeLat},${form.homeLng}`
      : '';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Data Lengkap & OCR Karyawan · ${employee.name}`}
      maxWidth="max-w-4xl"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Strict Admin privacy & Drive path banner */}
        <div className="rounded-xl border border-red-200 bg-red-50/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-red-900">
            <ShieldCheck className="w-4 h-4 text-red-700 shrink-0" />
            <span>
              <strong>Khusus Manager / Admin:</strong> Data KTP, KK, nomor pribadi, kontak darurat &amp; lokasi rumah dilindungi dan disembunyikan dari akun non-Admin.
            </span>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700">
            <FolderOpen className="w-3.5 h-3.5 text-slate-500" />
            Drive: <code className="font-mono text-[10px]">karyawan/{folderSlug}/</code>
          </span>
        </div>

        {/* Section 1: Dokumen KTP & KK Upload + Auto OCR */}
        <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileScan className="w-4 h-4 text-red-700" />
              <h4 className="text-xs font-bold text-slate-900">
                1. Dokumen KTP &amp; Kartu Keluarga (OCR Otomatis)
              </h4>
            </div>
            {form.ocrUpdatedAt && (
              <span className="text-[11px] text-slate-500 tabular-nums">
                OCR terakhir: {formatDateTimeID(form.ocrUpdatedAt)}
              </span>
            )}
          </div>

          <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* KTP Card */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-slate-900">Foto e-KTP</p>
                  <p className="text-[11px] text-slate-500">Auto-baca NIK, TTL, Agama, Alamat</p>
                </div>
                {employee.ktpDriveUrl && isSafeHttpUrl(employee.ktpDriveUrl) && (
                  <a
                    href={employee.ktpDriveUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline"
                  >
                    Drive <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              <div className="relative aspect-[16/10] w-full rounded-xl border border-dashed border-slate-300 bg-white overflow-hidden flex items-center justify-center">
                {form.ktpPhoto ? (
                  <button
                    type="button"
                    onClick={() => onOpenPhoto(form.ktpPhoto || '', `KTP · ${employee.name}`)}
                    className="w-full h-full group relative"
                    title="Klik untuk memperbesar foto KTP"
                  >
                    <img
                      src={form.ktpPhoto}
                      alt={`KTP ${employee.name}`}
                      className="w-full h-full object-cover"
                    />
                    <span className="sr-only">Perbesar Foto KTP</span>
                  </button>
                ) : (
                  <div className="text-center px-4 text-slate-400">
                    <FileScan className="w-7 h-7 mx-auto mb-1.5" />
                    <p className="text-[11px] font-medium">Belum ada foto KTP</p>
                  </div>
                )}
                {ocrBusy === 'KTP' && (
                  <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-[1px] flex flex-col items-center justify-center gap-1.5 text-white">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span className="text-xs font-semibold">Membaca OCR KTP...</span>
                  </div>
                )}
              </div>

              <input
                ref={ktpCameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  void handlePickDoc('KTP', e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                ref={ktpFileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  void handlePickDoc('KTP', e.target.files);
                  e.target.value = '';
                }}
              />

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={ocrBusy !== null}
                  onClick={() => ktpCameraRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-red-800 disabled:opacity-50"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Foto KTP
                </button>
                <button
                  type="button"
                  disabled={ocrBusy !== null}
                  onClick={() => ktpFileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  Upload
                </button>
                {form.ktpPhoto && (
                  <>
                    <button
                      type="button"
                      disabled={ocrBusy !== null}
                      onClick={() => void runOcr('KTP', form.ktpPhoto || '')}
                      className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                    >
                      <Sparkles className="w-3 h-3" />
                      Scan OCR Ulang
                    </button>
                    <button
                      type="button"
                      onClick={() => setField('ktpPhoto', '')}
                      className="ml-auto inline-flex items-center rounded-lg border border-red-200 bg-white p-1.5 text-red-700 hover:bg-red-50"
                      title="Hapus foto KTP"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* KK Card */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-slate-900">Foto Kartu Keluarga (KK)</p>
                  <p className="text-[11px] text-slate-500">Auto-baca No. KK, Kepala Keluarga, Pendidikan</p>
                </div>
                {employee.kkDriveUrl && isSafeHttpUrl(employee.kkDriveUrl) && (
                  <a
                    href={employee.kkDriveUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline"
                  >
                    Drive <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              <div className="relative aspect-[16/10] w-full rounded-xl border border-dashed border-slate-300 bg-white overflow-hidden flex items-center justify-center">
                {form.kkPhoto ? (
                  <button
                    type="button"
                    onClick={() => onOpenPhoto(form.kkPhoto || '', `KK · ${employee.name}`)}
                    className="w-full h-full group relative"
                    title="Klik untuk memperbesar foto KK"
                  >
                    <img
                      src={form.kkPhoto}
                      alt={`KK ${employee.name}`}
                      className="w-full h-full object-cover"
                    />
                    <span className="sr-only">Perbesar Foto KK</span>
                  </button>
                ) : (
                  <div className="text-center px-4 text-slate-400">
                    <Users className="w-7 h-7 mx-auto mb-1.5" />
                    <p className="text-[11px] font-medium">Belum ada foto KK</p>
                  </div>
                )}
                {ocrBusy === 'KK' && (
                  <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-[1px] flex flex-col items-center justify-center gap-1.5 text-white">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span className="text-xs font-semibold">Membaca OCR KK...</span>
                  </div>
                )}
              </div>

              <input
                ref={kkCameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  void handlePickDoc('KK', e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                ref={kkFileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  void handlePickDoc('KK', e.target.files);
                  e.target.value = '';
                }}
              />

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={ocrBusy !== null}
                  onClick={() => kkCameraRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-red-800 disabled:opacity-50"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Foto KK
                </button>
                <button
                  type="button"
                  disabled={ocrBusy !== null}
                  onClick={() => kkFileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  Upload
                </button>
                {form.kkPhoto && (
                  <>
                    <button
                      type="button"
                      disabled={ocrBusy !== null}
                      onClick={() => void runOcr('KK', form.kkPhoto || '')}
                      className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                    >
                      <Sparkles className="w-3 h-3" />
                      Scan OCR Ulang
                    </button>
                    <button
                      type="button"
                      onClick={() => setField('kkPhoto', '')}
                      className="ml-auto inline-flex items-center rounded-lg border border-red-200 bg-white p-1.5 text-red-700 hover:bg-red-50"
                      title="Hapus foto KK"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          {ocrStatus && (
            <div
              className={`mx-4 mb-4 rounded-xl border px-3 py-2 text-xs flex items-center gap-2 ${
                ocrStatus.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              {ocrStatus.ok && <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />}
              <span>{ocrStatus.text}</span>
            </div>
          )}
        </section>

        {/* Section 2: Identitas Pribadi (Hasil OCR & Editable) */}
        <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70 flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-slate-700" />
            <h4 className="text-xs font-bold text-slate-900">
              2. Identitas Pribadi (Hasil OCR KTP / KK)
            </h4>
          </div>

          <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">NIK (16 Digit)</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={16}
                value={form.nik || ''}
                onChange={(e) => setField('nik', e.target.value.replace(/\D/g, '').slice(0, 16))}
                placeholder="3510xxxxxxxxxxxx"
                className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-mono tabular-nums focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">No. KK (16 Digit)</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={16}
                value={form.noKk || ''}
                onChange={(e) => setField('noKk', e.target.value.replace(/\D/g, '').slice(0, 16))}
                placeholder="3510xxxxxxxxxxxx"
                className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-mono tabular-nums focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nama Kepala Keluarga</label>
              <input
                type="text"
                value={form.namaKepalaKeluarga || ''}
                onChange={(e) => setField('namaKepalaKeluarga', e.target.value)}
                placeholder="Sesuai Kartu Keluarga"
                className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tempat Lahir</label>
              <input
                type="text"
                value={form.tempatLahir || ''}
                onChange={(e) => setField('tempatLahir', e.target.value)}
                placeholder="Contoh: Nama Kota/Kabupaten"
                className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tanggal Lahir</label>
              <input
                type="date"
                value={form.tanggalLahir || ''}
                onChange={(e) => setField('tanggalLahir', e.target.value)}
                className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs tabular-nums focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Jenis Kelamin</label>
              <select
                value={form.jenisKelamin || ''}
                onChange={(e) => setField('jenisKelamin', e.target.value as Employee['jenisKelamin'])}
                className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs focus:bg-white"
              >
                <option value="">Pilih...</option>
                <option value="Laki-laki">Laki-laki</option>
                <option value="Perempuan">Perempuan</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Agama</label>
              <select
                value={form.agama || ''}
                onChange={(e) => setField('agama', e.target.value)}
                className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs focus:bg-white"
              >
                <option value="">Pilih...</option>
                {AGAMA_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Status Perkawinan</label>
              <select
                value={form.statusPerkawinan || ''}
                onChange={(e) => setField('statusPerkawinan', e.target.value)}
                className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs focus:bg-white"
              >
                <option value="">Pilih...</option>
                {PERKAWINAN_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Gol. Darah</label>
                <select
                  value={form.golonganDarah || ''}
                  onChange={(e) => setField('golonganDarah', e.target.value)}
                  className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs focus:bg-white"
                >
                  <option value="">-</option>
                  {GOL_DARAH_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>{opt}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Pendidikan</label>
                <select
                  value={form.pendidikan || ''}
                  onChange={(e) => {
                    const nextPend = e.target.value;
                    setCustomJurusanMode(false);
                    setForm((prev) => ({
                      ...prev,
                      pendidikan: nextPend,
                      jurusan: '',
                    }));
                  }}
                  className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs focus:bg-white"
                >
                  <option value="">-</option>
                  {PENDIDIKAN_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>{opt}</option>
                  ))}
                </select>
              </div>
            </div>

            {JURUSAN_BY_PENDIDIKAN[form.pendidikan || ''] && (
              <div className="sm:col-span-2 lg:col-span-3 grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Jurusan ({form.pendidikan})
                  </label>
                  <select
                    value={customJurusanMode ? CUSTOM_JURUSAN_VALUE : form.jurusan || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === CUSTOM_JURUSAN_VALUE) {
                        setCustomJurusanMode(true);
                        setField('jurusan', '');
                      } else {
                        setCustomJurusanMode(false);
                        setField('jurusan', val);
                      }
                    }}
                    className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 text-xs focus:bg-white"
                  >
                    <option value="">Pilih jurusan...</option>
                    {JURUSAN_BY_PENDIDIKAN[form.pendidikan || ''].map((jur) => (
                      <option key={jur} value={jur}>{jur}</option>
                    ))}
                    <option value={CUSTOM_JURUSAN_VALUE}>Lainnya (ketik manual)</option>
                  </select>
                </div>
                {customJurusanMode && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Tulis Nama Jurusan
                    </label>
                    <input
                      type="text"
                      value={form.jurusan || ''}
                      onChange={(e) => setField('jurusan', e.target.value)}
                      placeholder="Contoh: Teknik Pengelasan / Farmasi"
                      className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 text-xs focus:bg-white"
                    />
                  </div>
                )}
              </div>
            )}

            <div className="sm:col-span-2 lg:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Alamat Sesuai KTP</label>
              <input
                type="text"
                value={form.alamatKtp || ''}
                onChange={(e) => setField('alamatKtp', e.target.value)}
                placeholder="Dusun / Jalan / No. Rumah"
                className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">RT / RW</label>
              <input
                type="text"
                value={form.rtRw || ''}
                onChange={(e) => setField('rtRw', e.target.value)}
                placeholder="001/002"
                className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs tabular-nums focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Desa / Kelurahan</label>
              <input
                type="text"
                value={form.kelurahan || ''}
                onChange={(e) => setField('kelurahan', e.target.value)}
                placeholder="Nama Desa"
                className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Kecamatan</label>
              <input
                type="text"
                value={form.kecamatan || ''}
                onChange={(e) => setField('kecamatan', e.target.value)}
                placeholder="Nama Kecamatan"
                className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs focus:bg-white"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Kota / Kab.</label>
                <input
                  type="text"
                  value={form.kotaKabupaten || ''}
                  onChange={(e) => setField('kotaKabupaten', e.target.value)}
                  placeholder="Nama Kota/Kab."
                  className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Kode Pos</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={form.kodePos || ''}
                  onChange={(e) => setField('kodePos', e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="68462"
                  className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs tabular-nums focus:bg-white"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Section 3: Kontak Pribadi, Keluarga Terdekat & Shareloc Rumah */}
        <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70 flex items-center gap-2">
            <Phone className="w-4 h-4 text-emerald-700" />
            <h4 className="text-xs font-bold text-slate-900">
              3. Kontak Pribadi, Keluarga Terdekat &amp; Shareloc Rumah
            </h4>
          </div>

          <div className="p-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  No. HP / WhatsApp Sendiri
                </label>
                <input
                  type="tel"
                  value={form.phone || ''}
                  onChange={(e) => setField('phone', e.target.value)}
                  placeholder="08xxxxxxxxxx"
                  className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs tabular-nums focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Email Aktif (opsional)
                </label>
                <input
                  type="email"
                  value={form.email || ''}
                  onChange={(e) => setField('email', e.target.value)}
                  placeholder="nama@email.com"
                  className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs focus:bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-100">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Nama Keluarga Terdekat (Darurat)
                </label>
                <input
                  type="text"
                  value={form.emergencyName || ''}
                  onChange={(e) => setField('emergencyName', e.target.value)}
                  placeholder="Nama orang tua / pasangan"
                  className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Hubungan Keluarga
                </label>
                <select
                  value={form.emergencyRelation || 'Orang Tua'}
                  onChange={(e) => setField('emergencyRelation', e.target.value)}
                  className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs focus:bg-white"
                >
                  {EMERGENCY_RELATIONS.map((rel) => (
                    <option key={rel} value={rel}>{rel}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  No. HP Keluarga Terdekat
                </label>
                <input
                  type="tel"
                  value={form.emergencyPhone || ''}
                  onChange={(e) => setField('emergencyPhone', e.target.value)}
                  placeholder="08xxxxxxxxxx"
                  className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs tabular-nums focus:bg-white"
                />
              </div>
            </div>

            {/* Shareloc Rumah */}
            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-red-700" />
                  Domisili &amp; Shareloc Rumah
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={gpsBusy}
                    onClick={handleCaptureGps}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    {gpsBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <LocateFixed className="w-3.5 h-3.5" />
                    )}
                    Ambil GPS Rumah
                  </button>
                  {validSharelocHref && (
                    <a
                      href={validSharelocHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-bold text-blue-700 hover:bg-blue-100"
                    >
                      Buka Maps <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <input
                    type="text"
                    value={form.homeAddress || ''}
                    onChange={(e) => setField('homeAddress', e.target.value)}
                    placeholder="Alamat domisili saat ini / patokan rumah"
                    className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs focus:bg-white"
                  />
                </div>
                <div>
                  <input
                    type="text"
                    value={form.homeSharelocUrl || ''}
                    onChange={(e) => handleSharelocUrlChange(e.target.value)}
                    placeholder="Tempel link Google Maps / Shareloc rumah"
                    className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs focus:bg-white"
                  />
                </div>
              </div>

              {form.homeLat != null && form.homeLng != null && (
                <p className="text-[11px] text-emerald-700 font-medium tabular-nums">
                  Koordinat tersimpan: {form.homeLat}, {form.homeLng}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Section 4: Data Kepegawaian & Lainnya */}
        <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70">
            <h4 className="text-xs font-bold text-slate-900">
              4. Data Kepegawaian &amp; Administrasi Lainnya
            </h4>
          </div>

          <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tanggal Mulai Kerja</label>
              <input
                type="date"
                value={form.tanggalMulaiKerja || ''}
                onChange={(e) => setField('tanggalMulaiKerja', e.target.value)}
                className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs tabular-nums focus:bg-white"
              />
              {form.tanggalMulaiKerja && (
                <p className="mt-1 text-[11px] text-emerald-700 font-medium tabular-nums">
                  Masuk kerja hari ke-
                  {countEmployeeWorkDays([], employee.name, new Date().toISOString(), {
                    ...employee,
                    tanggalMulaiKerja: form.tanggalMulaiKerja,
                  })}{' '}
                  s.d. hari ini
                </p>
              )}
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nama Bank</label>
              <select
                value={form.bankName || ''}
                onChange={(e) => setField('bankName', e.target.value)}
                className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs focus:bg-white"
              >
                <option value="">Pilih bank...</option>
                {BANK_OPTIONS.map((bank) => (
                  <option key={bank} value={bank}>{bank}</option>
                ))}
                {form.bankName && !BANK_OPTIONS.includes(form.bankName) && (
                  <option value={form.bankName}>{form.bankName}</option>
                )}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">No. Rekening</label>
              <input
                type="text"
                value={form.noRekening || ''}
                onChange={(e) => setField('noRekening', e.target.value)}
                placeholder="Nomor rekening gaji"
                className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-mono tabular-nums focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">No. NPWP (opsional)</label>
              <input
                type="text"
                value={form.npwp || ''}
                onChange={(e) => setField('npwp', e.target.value)}
                placeholder="Nomor NPWP"
                className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-mono tabular-nums focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">No. BPJS Kesehatan (opsional)</label>
              <input
                type="text"
                inputMode="numeric"
                value={form.bpjsKesehatan || ''}
                onChange={(e) => setField('bpjsKesehatan', e.target.value.replace(/\D/g, ''))}
                placeholder="Nomor kartu BPJS Kesehatan"
                className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-mono tabular-nums focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">No. BPJS Ketenagakerjaan (opsional)</label>
              <input
                type="text"
                inputMode="numeric"
                value={form.bpjsKetenagakerjaan || ''}
                onChange={(e) => setField('bpjsKetenagakerjaan', e.target.value.replace(/\D/g, ''))}
                placeholder="Nomor kartu KPJ / Jamsostek"
                className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-mono tabular-nums focus:bg-white"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Catatan HR / Admin</label>
              <input
                type="text"
                value={form.catatanHr || ''}
                onChange={(e) => setField('catatanHr', e.target.value)}
                placeholder="Catatan kontrak, ukuran seragam, dll."
                className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs focus:bg-white"
              />
            </div>
          </div>
        </section>

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <p className="text-[11px] text-slate-500">
            Saat disinkronkan, foto KTP, KK &amp; Wajah tersimpan rapi di folder privat Drive masing-masing karyawan dan terhubung ke sheet <strong>Daftar_Karyawan</strong>.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={ocrBusy !== null}
              className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl bg-red-700 px-4 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              Simpan Data &amp; Antre Sinkron
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
