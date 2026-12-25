import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  PlayCircle,
  Radio,
  ScanFace,
  ShieldCheck,
} from 'lucide-react';
import type { Employee } from '../types';
import type { LiveConnectionStatus } from '../lib/liveSync';
import { formatDateTimeID, getWibParts, safeNum } from '../lib/format';
import { getPositionSummary, normalizePortalPosition, PORTAL_POSITIONS } from '../lib/permissions';
import {
  evaluatePortalAttendanceTiming,
  formatFullDateId,
  getShiftRule,
  getWibDateKey,
  LATE_TOLERANCE_MINUTES,
  normalizeScheduleShift,
  resolveEmployeeScheduleForDate,
  SCHEDULE_SHIFTS,
  SHIFT_TIME_RULES,
  suggestShiftByWibHour,
} from '../lib/schedule';
import { LiveGpsCamera, type WatermarkedCaptureResult } from './LiveGpsCamera';

export type PortalAttendanceType = 'Masuk' | 'Pulang' | 'Izin / Sakit';

export interface PortalAttendanceReceipt {
  id: string;
  name: string;
  position: string;
  shift: string;
  attendanceType: Exclude<PortalAttendanceType, 'Masuk'>;
  timestampText: string;
  location: string;
  timingNote: string;
  onTime: boolean;
  workedMinutes: number | null;
  checkInTimeText?: string;
  syncLabel: string;
}

export interface PortalLoginPayload {
  name: string;
  position: string;
  shift: string;
  attendanceType: PortalAttendanceType;
  timestampISO: string;
  timestampText: string;
  dateText: string;
  timeText: string;
  location: string;
  alamat: string;
  lat: number | null;
  lng: number | null;
  photo: string;
  openShiftNow: boolean;
  modalAwal: number;
  catatanPenting: string;
}

interface PortalLoginGateProps {
  defaultName?: string;
  defaultAttendanceType?: PortalAttendanceType;
  employees?: Employee[];
  cloudConfigured: boolean;
  hasActiveShift?: boolean;
  lastCloseShiftNote?: { text: string; cashier: string; date: string } | null;
  liveStatus?: LiveConnectionStatus;
  onlineCount?: number;
  needsAdminSetup?: boolean;
  usesEnvPasscode?: boolean;
  receipt?: PortalAttendanceReceipt | null;
  onDismissReceipt?: () => void;
  onVerifyAdminLogin: (
    username: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string; needsSetup?: boolean }>;
  onVerifyAdminSetup: (
    username: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onLogin: (payload: PortalLoginPayload) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const PortalLoginGate: React.FC<PortalLoginGateProps> = ({
  defaultName = '',
  defaultAttendanceType = 'Masuk',
  employees = [],
  cloudConfigured,
  hasActiveShift = false,
  lastCloseShiftNote = null,
  liveStatus = 'connecting',
  onlineCount = 0,
  needsAdminSetup = false,
  usesEnvPasscode = false,
  receipt = null,
  onDismissReceipt,
  onVerifyAdminLogin,
  onVerifyAdminSetup,
  onLogin,
  onNotify,
}) => {
  const initialWib = getWibParts(new Date());
  const todayWibKey = getWibDateKey();
  const [name, setName] = useState(defaultName);
  const [position, setPosition] = useState<string>('Kasir');
  const [attendanceType, setAttendanceType] = useState<PortalAttendanceType>(defaultAttendanceType);
  const [shift, setShift] = useState<string>(() => suggestShiftByWibHour(initialWib.hourNum));
  const [openShiftNow, setOpenShiftNow] = useState(!hasActiveShift && defaultAttendanceType === 'Masuk');
  const [modalAwalInput, setModalAwalInput] = useState('200000');
  const [catatanPenting, setCatatanPenting] = useState('');
  const normalizedPos = normalizePortalPosition(position);
  const isMasukMode = attendanceType === 'Masuk';
  const isAdminSelected = normalizedPos === 'Manager' && isMasukMode;
  const positionSummary = getPositionSummary(position);
  const shiftRule = getShiftRule(shift);
  const lastAutoEmpIdRef = useRef<string>('');

  useEffect(() => {
    setAttendanceType(defaultAttendanceType);
    if (defaultAttendanceType !== 'Masuk') {
      setOpenShiftNow(false);
    }
  }, [defaultAttendanceType]);

  const activeEmployees = useMemo(() => {
    return [...employees]
      .filter((e) => e.active !== false && e.name.trim().length > 0)
      .sort((a, b) => a.name.localeCompare(b.name, 'id-ID'));
  }, [employees]);

  useEffect(() => {
    if (defaultName && !name) {
      const found = activeEmployees.find(
        (e) => e.name.trim().toLowerCase() === defaultName.trim().toLowerCase()
      );
      if (found) setName(found.name);
      else if (activeEmployees.length === 0) setName(defaultName);
    } else if (name && activeEmployees.length > 0) {
      const stillValid = activeEmployees.some(
        (e) => e.name.trim().toLowerCase() === name.trim().toLowerCase()
      );
      if (!stillValid) setName('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultName, activeEmployees]);

  const matchedEmployee = useMemo(() => {
    const q = name.trim().toLowerCase();
    if (!q) return null;
    return activeEmployees.find((e) => e.name.trim().toLowerCase() === q) || null;
  }, [activeEmployees, name]);

  const matchedSchedule = useMemo(() => {
    if (!matchedEmployee) return null;
    return resolveEmployeeScheduleForDate(matchedEmployee, todayWibKey);
  }, [matchedEmployee, todayWibKey]);

  useEffect(() => {
    if (!matchedEmployee) {
      lastAutoEmpIdRef.current = '';
      return;
    }
    if (lastAutoEmpIdRef.current === matchedEmployee.id) return;
    lastAutoEmpIdRef.current = matchedEmployee.id;
    const mappedPos = normalizePortalPosition(matchedEmployee.role);
    setPosition(mappedPos);
    if (!getPositionSummary(mappedPos).canOpenShiftOnLogin || !isMasukMode) {
      setOpenShiftNow(false);
    }
    if (matchedSchedule?.status === 'Masuk' && matchedSchedule.shift) {
      setShift(normalizeScheduleShift(matchedSchedule.shift));
    } else if (matchedEmployee.defaultShift) {
      setShift(normalizeScheduleShift(matchedEmployee.defaultShift));
    }
  }, [matchedEmployee, matchedSchedule, isMasukMode]);

  const [adminUsername, setAdminUsername] = useState('admin');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [showAdminPass, setShowAdminPass] = useState(false);
  const [adminAuthError, setAdminAuthError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [nowDateText, setNowDateText] = useState('');
  const [nowTimeText, setNowTimeText] = useState('');

  const [selfiePhoto, setSelfiePhoto] = useState('');
  const [captureMeta, setCaptureMeta] = useState<{
    lat: number | null;
    lng: number | null;
    alamat: string;
    wilayah: string;
    timestampText: string;
  }>({
    lat: null,
    lng: null,
    alamat: '',
    wilayah: 'Gintangan, Blimbingsari, Banyuwangi',
    timestampText: '',
  });

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setNowDateText(
        now.toLocaleDateString('id-ID', {
          timeZone: 'Asia/Jakarta',
          weekday: 'long',
          day: '2-digit',
          month: 'long',
          year: 'numeric',
        })
      );
      setNowTimeText(
        `${now.toLocaleTimeString('id-ID', {
          timeZone: 'Asia/Jakarta',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })} WIB`
      );
    };
    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, []);

  const [faceScanStatus, setFaceScanStatus] = useState<
    'idle' | 'scanning' | 'verified' | 'failed' | 'error'
  >('idle');
  const [faceScanConfidence, setFaceScanConfidence] = useState<number | null>(null);
  const [faceScanMessage, setFaceScanMessage] = useState('');

  const requiresFaceScan = Boolean(matchedEmployee?.photo && matchedEmployee.photo.trim().length > 0);

  const runFaceScanVerification = async (emp: Employee, selfieDataUrl: string) => {
    if (!emp.photo || !selfieDataUrl) return;
    setFaceScanStatus('scanning');
    setFaceScanConfidence(null);
    setFaceScanMessage('Memindai & mencocokkan wajah dengan foto karyawan terdaftar...');
    try {
      const res = await fetch('/api/auth/verify-face', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId: emp.id,
          employeeName: emp.name,
          selfieBase64: selfieDataUrl,
          referencePhotoBase64: emp.photo,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        verified?: boolean;
        faceDetected?: boolean;
        confidence?: number;
        reason?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        const errMsg = data.error || 'Gagal memverifikasi scan wajah. Silakan coba ulang.';
        setFaceScanStatus('error');
        setFaceScanMessage(errMsg);
        onNotify(errMsg, 'error');
        return;
      }
      const score = typeof data.confidence === 'number' ? data.confidence : 0;
      setFaceScanConfidence(score);
      if (data.verified) {
        setFaceScanStatus('verified');
        setFaceScanMessage(data.reason || 'Wajah cocok dengan data karyawan terdaftar.');
        onNotify(`Scan wajah cocok (${score}%). Silakan lanjut masuk.`, 'success');
      } else {
        const failMsg =
          data.reason ||
          (!data.faceDetected
            ? 'Wajah tidak terlihat jelas. Ambil ulang selfie menghadap kamera.'
            : 'Wajah tidak cocok dengan foto karyawan terdaftar.');
        setFaceScanStatus('failed');
        setFaceScanMessage(failMsg);
        onNotify(failMsg, 'error');
      }
    } catch {
      const netMsg = 'Koneksi ke server verifikasi wajah terputus. Coba ulangi scan.';
      setFaceScanStatus('error');
      setFaceScanMessage(netMsg);
      onNotify(netMsg, 'error');
    }
  };

  useEffect(() => {
    setFaceScanStatus('idle');
    setFaceScanConfidence(null);
    setFaceScanMessage('');
  }, [matchedEmployee?.id]);

  const handleCapture = (res: WatermarkedCaptureResult) => {
    setSelfiePhoto(res.photo);
    setCaptureMeta({
      lat: res.lat,
      lng: res.lng,
      alamat: res.alamat,
      wilayah: res.wilayah || 'Gintangan, Blimbingsari, Banyuwangi',
      timestampText: res.timestampText,
    });
    if (!res.photo) {
      setFaceScanStatus('idle');
      setFaceScanConfidence(null);
      setFaceScanMessage('');
      return;
    }
    if (matchedEmployee?.photo) {
      void runFaceScanVerification(matchedEmployee, res.photo);
    } else {
      setFaceScanStatus('idle');
      setFaceScanConfidence(null);
      setFaceScanMessage('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!name.trim()) {
      onNotify('Silakan pilih nama karyawan terlebih dahulu.', 'error');
      return;
    }
    if (!selfiePhoto) {
      onNotify('Ambil foto selfie ber-watermark GPS terlebih dahulu sebelum masuk.', 'warning');
      return;
    }
    if (requiresFaceScan && faceScanStatus !== 'verified') {
      if (matchedEmployee && faceScanStatus === 'idle') {
        void runFaceScanVerification(matchedEmployee, selfiePhoto);
      } else {
        onNotify(
          faceScanStatus === 'scanning'
            ? 'Tunggu hingga proses scan wajah selesai.'
            : 'Scan wajah belum cocok dengan foto karyawan terdaftar. Ambil ulang foto wajah yang jelas.',
          'error'
        );
      }
      return;
    }

    setAdminAuthError('');

    if (isAdminSelected) {
      if (!adminUsername.trim() || !adminPassword) {
        const msg = 'Username dan password Admin wajib diisi untuk posisi Manager.';
        setAdminAuthError(msg);
        onNotify(msg, 'error');
        return;
      }
      if (needsAdminSetup) {
        if (adminPassword.length < 8) {
          const msg = 'Password Admin pertama minimal 8 karakter.';
          setAdminAuthError(msg);
          onNotify(msg, 'error');
          return;
        }
        if (adminPassword !== adminConfirmPassword) {
          const msg = 'Konfirmasi password Admin tidak cocok.';
          setAdminAuthError(msg);
          onNotify(msg, 'error');
          return;
        }
      }

      setSubmitting(true);
      try {
        const authResult = needsAdminSetup
          ? await onVerifyAdminSetup(adminUsername.trim(), adminPassword)
          : await onVerifyAdminLogin(adminUsername.trim(), adminPassword);

        if (!authResult.ok) {
          const isNeedsSetup = 'needsSetup' in authResult && Boolean(authResult.needsSetup);
          const msg =
            authResult.error ||
            (isNeedsSetup
              ? 'Akun Admin belum diatur. Silakan buat password Admin baru.'
              : 'Username atau password Admin salah.');
          setAdminAuthError(msg);
          onNotify(msg, 'error');
          return;
        }
      } finally {
        setSubmitting(false);
      }
    }

    const canShift = positionSummary.canOpenShiftOnLogin && isMasukMode;
    const modalAwal = Math.max(0, safeNum(modalAwalInput, 0));
    const now = new Date();
    onLogin({
      name: name.trim(),
      position,
      shift,
      attendanceType,
      timestampISO: now.toISOString(),
      timestampText: captureMeta.timestampText || `${nowDateText}, ${nowTimeText}`,
      dateText: nowDateText,
      timeText: nowTimeText,
      location: captureMeta.wilayah || 'KDKMP Gintangan Blimbingsari, Banyuwangi',
      alamat: captureMeta.alamat,
      lat: captureMeta.lat,
      lng: captureMeta.lng,
      photo: selfiePhoto,
      openShiftNow: canShift && openShiftNow,
      modalAwal,
      catatanPenting: catatanPenting.trim(),
    });
  };

  const liveTimingPreview = useMemo(() => {
    return evaluatePortalAttendanceTiming({
      shift,
      attendanceType,
      timestampISO: new Date().toISOString(),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shift, attendanceType, nowTimeText]);

  const watermarkNote = `${attendanceType} · ${name.trim() || 'Petugas'} (${position}) · ${shift}`;

  return (
    <div className="min-h-dvh bg-slate-100 flex flex-col">
      {/* Top branding bar */}
      <header className="bg-red-800 text-white px-4 py-3.5 shadow-sm">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/icons/icon-192x192.png"
              alt="Logo KDKMP Gintangan Blimbingsari, Banyuwangi"
              className="w-11 h-11 rounded-full object-contain bg-white p-0.5 ring-2 ring-white/40 shadow-sm shrink-0"
            />
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-red-100">
                Portal Gerbang Masuk Aplikasi
              </p>
              <h1 className="text-base sm:text-lg font-extrabold leading-tight">
                KDKMP Gintangan Blimbingsari, Banyuwangi
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-50 tabular-nums">
              <span
                className={`w-2 h-2 rounded-full ${
                  liveStatus === 'connected'
                    ? 'bg-emerald-400'
                    : liveStatus === 'offline'
                      ? 'bg-slate-400'
                      : 'bg-amber-400'
                }`}
              />
              {liveStatus === 'connected'
                ? `Terhubung${onlineCount > 0 ? ` · ${onlineCount} perangkat` : ''}`
                : liveStatus === 'offline'
                  ? 'Mode Offline'
                  : 'Menghubungkan...'}
            </span>
            <div className="flex flex-col sm:items-end text-xs tabular-nums">
              <span className="inline-flex items-center gap-1.5 font-bold text-white">
                <Clock className="w-3.5 h-3.5 text-red-200" />
                {nowTimeText || '--:--:-- WIB'}
              </span>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-red-100">
                <CalendarDays className="w-3.5 h-3.5" />
                {nowDateText || 'Memuat tanggal...'}
              </span>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto p-3.5 sm:p-6">
        {receipt ? (
          <div className="max-w-lg mx-auto rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 bg-emerald-50/70 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                  Struk Konfirmasi Absensi
                </p>
                <h2 className="text-base font-extrabold text-slate-900">
                  Absen {receipt.attendanceType} Berhasil Dicatat
                </h2>
              </div>
            </div>

            <div className="p-5 space-y-4">
              <dl className="divide-y divide-slate-100 text-xs">
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-slate-500">ID Catatan</dt>
                  <dd className="font-mono font-semibold text-slate-900">{receipt.id}</dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-slate-500">Nama Petugas</dt>
                  <dd className="font-bold text-slate-900 text-right">{receipt.name}</dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-slate-500">Posisi &amp; Shift</dt>
                  <dd className="font-semibold text-slate-800 text-right">
                    {receipt.position} · {receipt.shift}
                  </dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-slate-500">Waktu {receipt.attendanceType}</dt>
                  <dd className="font-mono font-semibold text-slate-900 tabular-nums text-right">
                    {receipt.timestampText}
                  </dd>
                </div>
                {receipt.checkInTimeText && (
                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <dt className="text-slate-500">Waktu Check-In Hari Ini</dt>
                    <dd className="font-mono text-slate-700 tabular-nums text-right">
                      {receipt.checkInTimeText}
                    </dd>
                  </div>
                )}
                {receipt.workedMinutes !== null && (
                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <dt className="text-slate-500">Durasi Kerja Aktual</dt>
                    <dd className="font-mono font-bold text-slate-900 tabular-nums text-right">
                      {Math.floor(receipt.workedMinutes / 60)}j {receipt.workedMinutes % 60}m (target 6 jam)
                    </dd>
                  </div>
                )}
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-slate-500">Lokasi GPS</dt>
                  <dd className="text-slate-700 text-right max-w-[60%] truncate">
                    {receipt.location}
                  </dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-slate-500">Status Sinkron</dt>
                  <dd className="font-semibold text-emerald-700 text-right">
                    {receipt.syncLabel}
                  </dd>
                </div>
              </dl>

              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                  receipt.attendanceType === 'Izin / Sakit'
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : receipt.onTime
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-amber-200 bg-amber-50 text-amber-900'
                }`}
              >
                {receipt.timingNote}
              </div>

              <button
                type="button"
                onClick={() => {
                  setSelfiePhoto('');
                  setAdminPassword('');
                  setAdminConfirmPassword('');
                  setAttendanceType('Masuk');
                  onDismissReceipt?.();
                }}
                className="w-full min-h-[44px] rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 transition-colors inline-flex items-center justify-center gap-2"
              >
                <ArrowLeft className="w-4 h-4" />
                Kembali ke Portal Login
              </button>
            </div>
          </div>
        ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Login Gate Form */}
          <form
            onSubmit={handleSubmit}
            className="lg:col-span-8 rounded-2xl border border-slate-200 bg-white overflow-hidden"
          >
            <div className="px-4 py-4 sm:px-6 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {isMasukMode
                    ? 'Portal Masuk & Absen Masuk Otomatis'
                    : `Portal Absen ${attendanceType} Otomatis`}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isMasukMode
                    ? 'Absensi langsung tercatat ke Dashboard, Google Spreadsheet & Drive saat masuk.'
                    : 'Data tersimpan & tersinkron ke Cloud lalu menampilkan struk konfirmasi tanpa membuka Dashboard.'}
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                <ShieldCheck className="w-4 h-4" />
                {cloudConfigured ? 'Auto-Sync Sheets & Drive' : 'Simpan Lokal & Siap Sync'}
              </span>
            </div>

            <div className="p-4 sm:p-6 space-y-5">
              {/* Step 1: Jenis Absensi, Identitas & Shift */}
              <div className="space-y-3">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  1. Jenis Absensi, Identitas &amp; Shift (6 Jam)
                </p>

                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'Masuk', label: 'Absen Masuk & Login' },
                      { id: 'Pulang', label: 'Absen Pulang' },
                      { id: 'Izin / Sakit', label: 'Izin / Sakit' },
                    ] as const
                  ).map((opt) => {
                    const selected = attendanceType === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setAttendanceType(opt.id);
                          setAdminAuthError('');
                          if (opt.id !== 'Masuk') setOpenShiftNow(false);
                        }}
                        className={`min-h-[42px] rounded-xl border px-2.5 py-2 text-xs font-bold transition-colors ${
                          selected
                            ? opt.id === 'Masuk'
                              ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                              : opt.id === 'Pulang'
                                ? 'border-slate-800 bg-slate-900 text-white'
                                : 'border-amber-600 bg-amber-50 text-amber-900'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="portal-name" className="block text-xs font-semibold text-slate-700 mb-1">
                      Nama Karyawan *
                    </label>
                    {activeEmployees.length > 0 ? (
                      <select
                        id="portal-name"
                        required
                        value={matchedEmployee ? matchedEmployee.name : ''}
                        onChange={(e) => {
                          const selectedName = e.target.value;
                          setName(selectedName);
                          setAdminAuthError('');
                          const emp = activeEmployees.find((x) => x.name === selectedName);
                          if (emp) {
                            const mappedPos = normalizePortalPosition(emp.role);
                            setPosition(mappedPos);
                            lastAutoEmpIdRef.current = emp.id;
                            if (!getPositionSummary(mappedPos).canOpenShiftOnLogin || !isMasukMode) {
                              setOpenShiftNow(false);
                            }
                            const sched = resolveEmployeeScheduleForDate(emp, todayWibKey);
                            if (sched?.status === 'Masuk' && sched.shift) {
                              setShift(normalizeScheduleShift(sched.shift));
                            } else if (emp.defaultShift) {
                              setShift(normalizeScheduleShift(emp.defaultShift));
                            }
                          }
                        }}
                        className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
                      >
                        <option value="" disabled>
                          -- Pilih Nama Karyawan --
                        </option>
                        {activeEmployees.map((emp) => (
                          <option key={emp.id} value={emp.name}>
                            {emp.name} ({emp.role})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        id="portal-name"
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Belum ada data karyawan"
                        className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
                      />
                    )}
                  </div>

                  <div>
                    <label htmlFor="portal-pos" className="block text-xs font-semibold text-slate-700 mb-1">
                      Posisi / Jabatan *
                    </label>
                    <select
                      id="portal-pos"
                      value={position}
                      disabled={Boolean(matchedEmployee)}
                      onChange={(e) => {
                        const nextPos = e.target.value;
                        setPosition(nextPos);
                        setAdminAuthError('');
                        if (!getPositionSummary(nextPos).canOpenShiftOnLogin) {
                          setOpenShiftNow(false);
                        }
                      }}
                      className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600 disabled:bg-slate-100 disabled:text-slate-700 disabled:cursor-not-allowed"
                    >
                      {PORTAL_POSITIONS.map((pos) => (
                        <option key={pos} value={pos}>
                          {pos}
                        </option>
                      ))}
                    </select>
                    {matchedEmployee && (
                      <p className="mt-1 text-[10px] text-slate-500">
                        Otomatis sesuai data karyawan.
                      </p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="portal-shift" className="block text-xs font-semibold text-slate-700 mb-1">
                      Shift Kerja (6 Jam) *
                    </label>
                    <select
                      id="portal-shift"
                      value={normalizeScheduleShift(shift)}
                      onChange={(e) => setShift(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
                    >
                      {SCHEDULE_SHIFTS.map((sh) => (
                        <option key={sh} value={sh}>
                          {SHIFT_TIME_RULES[sh].shortLabel}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 tabular-nums ${
                    attendanceType === 'Izin / Sakit'
                      ? 'border-amber-200 bg-amber-50/70 text-amber-900'
                      : liveTimingPreview.withinGrace
                        ? 'border-blue-200 bg-blue-50/70 text-blue-900'
                        : liveTimingPreview.onTime
                          ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                          : isMasukMode
                            ? 'border-red-200 bg-red-50/70 text-red-900'
                            : 'border-amber-200 bg-amber-50/70 text-amber-900'
                  }`}
                >
                  <span>{liveTimingPreview.statusNote}</span>
                  <span className="font-bold whitespace-nowrap">
                    {attendanceType === 'Izin / Sakit'
                      ? 'Tercatat Izin'
                      : liveTimingPreview.withinGrace
                        ? `Dalam Toleransi (≤${LATE_TOLERANCE_MINUTES} mnt)`
                        : liveTimingPreview.onTime
                          ? 'Tepat Waktu'
                          : isMasukMode
                            ? `Terlambat (>${LATE_TOLERANCE_MINUTES} mnt)`
                            : 'Pulang Lebih Awal'}
                  </span>
                </div>

                {matchedEmployee && matchedSchedule && (
                  <div
                    className={`rounded-xl border px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
                      matchedSchedule.status === 'Masuk'
                        ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900'
                        : 'border-amber-200 bg-amber-50/60 text-amber-900'
                    }`}
                  >
                    <div>
                      Jadwal Anda hari ini ({formatFullDateId(todayWibKey)}):{' '}
                      <strong>
                        {matchedSchedule.status === 'Masuk'
                          ? `Masuk · ${matchedSchedule.shift} (${shiftRule.windowLabel})`
                          : 'Off / Libur'}
                      </strong>
                      {matchedSchedule.note ? ` · ${matchedSchedule.note}` : ''}
                    </div>
                    <span className="text-[11px] font-semibold">
                      Posisi terdaftar: {matchedEmployee.role}
                    </span>
                  </div>
                )}
              </div>

              {/* Admin Verification (Only shown when Manager is selected) */}
              {isAdminSelected && (
                <div className="rounded-xl border border-red-200 bg-red-50/40 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-red-900 inline-flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-red-700" />
                      {needsAdminSetup
                        ? 'Buat Akun Admin Manager Pertama Kali'
                        : 'Verifikasi Akun Manager (Admin) *'}
                    </p>
                    <span className="text-[11px] font-medium text-red-700">
                      {usesEnvPasscode
                        ? 'Menggunakan Passcode Server'
                        : needsAdminSetup
                          ? 'Minimal 8 karakter'
                          : 'Akses Penuh & History User'}
                    </span>
                  </div>

                  {adminAuthError && (
                    <div className="rounded-lg border border-red-300 bg-red-100/80 px-3 py-2 text-xs font-semibold text-red-900">
                      {adminAuthError}
                    </div>
                  )}

                  <div className={`grid grid-cols-1 ${needsAdminSetup ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-3`}>
                    <div>
                      <label htmlFor="portal-admin-user" className="block text-xs font-semibold text-slate-700 mb-1">
                        Username Admin *
                      </label>
                      <input
                        id="portal-admin-user"
                        type="text"
                        required={isAdminSelected}
                        value={adminUsername}
                        onChange={(e) => {
                          setAdminUsername(e.target.value);
                          setAdminAuthError('');
                        }}
                        autoComplete="username"
                        placeholder="admin"
                        className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
                      />
                    </div>

                    <div>
                      <label htmlFor="portal-admin-pass" className="block text-xs font-semibold text-slate-700 mb-1">
                        {needsAdminSetup ? 'Password Baru *' : 'Password Admin *'}
                      </label>
                      <div className="relative">
                        <input
                          id="portal-admin-pass"
                          type={showAdminPass ? 'text' : 'password'}
                          required={isAdminSelected}
                          value={adminPassword}
                          onChange={(e) => {
                            setAdminPassword(e.target.value);
                            setAdminAuthError('');
                          }}
                          autoComplete={needsAdminSetup ? 'new-password' : 'current-password'}
                          placeholder={needsAdminSetup ? 'Min. 8 karakter' : 'Masukkan password Admin'}
                          className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-white pl-3 pr-10 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
                        />
                        <button
                          type="button"
                          onClick={() => setShowAdminPass((prev) => !prev)}
                          title={showAdminPass ? 'Sembunyikan password' : 'Lihat password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                        >
                          {showAdminPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    {needsAdminSetup && (
                      <div>
                        <label
                          htmlFor="portal-admin-confirm"
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          Konfirmasi Password *
                        </label>
                        <input
                          id="portal-admin-confirm"
                          type={showAdminPass ? 'text' : 'password'}
                          required={isAdminSelected && needsAdminSetup}
                          value={adminConfirmPassword}
                          onChange={(e) => {
                            setAdminConfirmPassword(e.target.value);
                            setAdminAuthError('');
                          }}
                          autoComplete="new-password"
                          placeholder="Ulangi password"
                          className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Handover Note from last Close Shift */}
              {lastCloseShiftNote && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs space-y-1">
                  <p className="font-bold text-amber-900 inline-flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    Catatan Penting dari Close Shift Terakhir
                  </p>
                  <p className="text-amber-950 whitespace-pre-wrap leading-relaxed">
                    {lastCloseShiftNote.text}
                  </p>
                  <p className="text-[11px] text-amber-800">
                    Oleh <strong>{lastCloseShiftNote.cashier}</strong> · {formatDateTimeID(lastCloseShiftNote.date)}
                  </p>
                </div>
              )}

              {/* Open Shift while Logging In (Kasir & Admin/Pengurus only, Masuk mode only) */}
              {isMasukMode && positionSummary.canOpenShiftOnLogin && (
                <div className="pt-4 border-t border-slate-100 space-y-3">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={openShiftNow}
                      onChange={(e) => setOpenShiftNow(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-emerald-400 text-emerald-700 focus:ring-emerald-600"
                    />
                    <div>
                      <span className="text-xs font-bold text-emerald-900 inline-flex items-center gap-1.5">
                        <PlayCircle className="w-3.5 h-3.5 text-emerald-700" />
                        {hasActiveShift
                          ? 'Perbarui Open Shift saat Login (Opsional)'
                          : 'Sekaligus Open Shift saat Login'}
                      </span>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Masukkan modal awal kas laci dan catatan penting agar langsung tampil di Dashboard &amp; Close Shift.
                      </p>
                    </div>
                  </label>

                  {openShiftNow && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pl-6">
                      <div>
                        <label htmlFor="portal-modal" className="block text-xs font-semibold text-slate-700 mb-1">
                          Modal Awal Kas Laci (Rp) *
                        </label>
                        <input
                          id="portal-modal"
                          type="number"
                          min={0}
                          required={openShiftNow}
                          value={modalAwalInput}
                          onChange={(e) => setModalAwalInput(e.target.value)}
                          placeholder="200000"
                          className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-200 focus:border-emerald-600"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label htmlFor="portal-note" className="block text-xs font-semibold text-slate-700 mb-1">
                          Catatan Penting Open Shift
                        </label>
                        <input
                          id="portal-note"
                          type="text"
                          value={catatanPenting}
                          onChange={(e) => setCatatanPenting(e.target.value)}
                          placeholder="Contoh: stok kembalian 5rb cukup, chiller normal, pesanan galon datang siang"
                          className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-200 focus:border-emerald-600"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Step 2: Lokasi & Selfie GPS */}
              <div className="pt-4 border-t border-slate-100 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    2. Lokasi GPS &amp; Foto Selfie {attendanceType} *
                  </p>
                  <span className="text-[11px] text-slate-500">
                    Kamera depan aktif (bisa balik)
                  </span>
                </div>

                <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="flex items-center gap-2 text-slate-700 min-w-0">
                    <MapPin className="w-4 h-4 text-red-700 shrink-0" />
                    <span className="truncate">
                      Lokasi: <strong>{captureMeta.wilayah}</strong>
                      {captureMeta.lat !== null && captureMeta.lng !== null && (
                        <span className="font-mono text-[11px] text-slate-500 ml-1">
                          ({captureMeta.lat.toFixed(5)}, {captureMeta.lng.toFixed(5)})
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-slate-700 min-w-0 tabular-nums">
                    <Clock className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span className="truncate">
                      Waktu: <strong>{nowDateText}</strong> · <strong>{nowTimeText}</strong>
                    </span>
                  </div>
                </div>

                <LiveGpsCamera
                  value={selfiePhoto}
                  onCapture={handleCapture}
                  noteText={watermarkNote}
                  badgeText={`Portal ${attendanceType} GPS`}
                  filePrefix={`${attendanceType.toLowerCase().replace(/\W+/g, '_')}_${name.trim() || 'petugas'}`}
                  initialFacingMode="user"
                  autoStart
                  onNotify={onNotify}
                />

                {/* Status Scan Wajah terhadap Foto Data Karyawan */}
                {matchedEmployee && (
                  <div
                    className={`rounded-xl border px-3.5 py-3 text-xs space-y-2 ${
                      !requiresFaceScan
                        ? 'border-slate-200 bg-slate-50 text-slate-700'
                        : faceScanStatus === 'verified'
                          ? 'border-emerald-200 bg-emerald-50/80 text-emerald-900'
                          : faceScanStatus === 'scanning'
                            ? 'border-blue-200 bg-blue-50/80 text-blue-900'
                            : faceScanStatus === 'failed' || faceScanStatus === 'error'
                              ? 'border-red-200 bg-red-50/80 text-red-900'
                              : 'border-amber-200 bg-amber-50/70 text-amber-900'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-bold">
                        {faceScanStatus === 'scanning' ? (
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        ) : faceScanStatus === 'verified' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                        ) : (
                          <ScanFace className="w-4 h-4 shrink-0" />
                        )}
                        <span>
                          {!requiresFaceScan
                            ? 'Foto referensi wajah belum didaftarkan Admin'
                            : faceScanStatus === 'scanning'
                              ? 'Memindai & mencocokkan wajah...'
                              : faceScanStatus === 'verified'
                                ? `Scan Wajah Cocok${faceScanConfidence !== null ? ` (${faceScanConfidence}%)` : ''}`
                                : faceScanStatus === 'failed'
                                  ? `Scan Wajah Tidak Cocok${faceScanConfidence !== null ? ` (${faceScanConfidence}%)` : ''}`
                                  : faceScanStatus === 'error'
                                    ? 'Verifikasi Wajah Gagal'
                                    : 'Verifikasi Scan Wajah Wajib'}
                        </span>
                      </div>

                      {requiresFaceScan && selfiePhoto && faceScanStatus !== 'scanning' && (
                        <button
                          type="button"
                          onClick={() => void runFaceScanVerification(matchedEmployee, selfiePhoto)}
                          className="rounded-lg border border-current/25 bg-white/80 px-2.5 py-1 text-[11px] font-bold hover:bg-white"
                        >
                          {faceScanStatus === 'verified' ? 'Scan Ulang' : 'Pindai Wajah Sekarang'}
                        </button>
                      )}
                    </div>

                    <p className="text-[11px] leading-relaxed opacity-90">
                      {!requiresFaceScan
                        ? isAdminSelected
                          ? 'Setelah masuk sebagai Manager (Admin), tambahkan foto masing-masing karyawan di menu Absensi & Jadwal agar verifikasi scan wajah aktif.'
                          : 'Hubungi Admin untuk menambahkan foto wajah Anda agar verifikasi scan wajah aktif pada login berikutnya.'
                        : faceScanMessage ||
                          'Ambil foto selfie menghadap lurus ke kamera dengan pencahayaan cukup untuk mencocokkan wajah Anda dengan foto data karyawan.'}
                    </p>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={
                  submitting ||
                  !name.trim() ||
                  !selfiePhoto ||
                  (requiresFaceScan && faceScanStatus !== 'verified') ||
                  (isAdminSelected && (!adminUsername.trim() || !adminPassword))
                }
                className={`w-full min-h-[48px] rounded-xl px-4 py-3 text-sm font-extrabold text-white disabled:opacity-45 transition-colors inline-flex items-center justify-center gap-2 ${
                  attendanceType === 'Masuk'
                    ? 'bg-red-700 hover:bg-red-800'
                    : attendanceType === 'Pulang'
                      ? 'bg-slate-900 hover:bg-slate-800'
                      : 'bg-amber-700 hover:bg-amber-800'
                }`}
              >
                {faceScanStatus === 'scanning' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : attendanceType === 'Pulang' ? (
                  <LogOut className="w-4 h-4" />
                ) : (
                  <LogIn className="w-4 h-4" />
                )}
                {submitting
                  ? 'Memverifikasi Akses Admin...'
                  : faceScanStatus === 'scanning'
                    ? 'Memverifikasi Scan Wajah...'
                    : requiresFaceScan && faceScanStatus !== 'verified'
                      ? 'Menunggu Verifikasi Scan Wajah'
                      : attendanceType === 'Masuk'
                        ? `Absen Masuk & Buka sebagai ${normalizedPos}`
                        : attendanceType === 'Pulang'
                          ? 'Simpan Absen Pulang & Tampilkan Struk'
                          : 'Kirim Izin / Sakit & Tampilkan Struk'}
              </button>
            </div>
          </form>

          {/* Right sidebar: Shift 6h Rules, Position Access Preview & System Readiness */}
          <div className="lg:col-span-4 space-y-4">
            <aside className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-emerald-700" />
                  Aturan Jam Kerja (6 Jam)
                </h3>
                <span className="text-[11px] font-semibold text-slate-500">WIB</span>
              </div>
              <div className="p-4 space-y-2.5 text-xs tabular-nums">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800">Shift Pagi</span>
                  <span className="font-mono text-slate-600">07:00 – 13:00 WIB</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800">Shift Siang</span>
                  <span className="font-mono text-slate-600">11:00 – 17:00+ WIB</span>
                </div>
                <p className="pt-2 border-t border-slate-100 text-[11px] text-slate-500 leading-relaxed">
                  Toleransi keterlambatan open shift <strong>{LATE_TOLERANCE_MINUTES} menit</strong> untuk seluruh karyawan &amp; Manager (Pagi s.d. 08:00, Siang s.d. 12:00 WIB). Jatah libur maksimal <strong>2 hari/minggu</strong>.
                </p>
              </div>
            </aside>

            <aside className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-red-700" />
                  Menu &amp; Wewenang Posisi
                </h3>
                <span className="text-[11px] font-semibold text-slate-500">Otomatis</span>
              </div>

              <div className="p-4 space-y-3">
                <div>
                  <p className="text-xs font-bold text-slate-900">{positionSummary.title}</p>
                  <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                    {positionSummary.note}
                  </p>
                </div>

                <ul className="space-y-1.5 pt-1 border-t border-slate-100">
                  {positionSummary.menus.map((menuLabel) => (
                    <li key={menuLabel} className="flex items-start gap-2 text-xs text-slate-700">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                      <span>{menuLabel}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </aside>

            <aside className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
                  <Radio className="w-4 h-4 text-emerald-700" />
                  Status Sistem Koperasi
                </h3>
                <span
                  className={`text-xs font-semibold tabular-nums ${
                    liveStatus === 'connected' ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {liveStatus === 'connected' ? 'Siap' : 'Offline'}
                </span>
              </div>
              <div className="p-4 space-y-2.5 text-xs text-slate-600">
                <div className="flex items-center justify-between gap-2">
                  <span>Status Shift Kasir</span>
                  <strong className={hasActiveShift ? 'text-emerald-700' : 'text-amber-700'}>
                    {hasActiveShift ? 'Shift Aktif (Open)' : 'Belum Open Shift'}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Sinkron Cloud Pusat</span>
                  <strong className={cloudConfigured ? 'text-emerald-700' : 'text-slate-700'}>
                    {cloudConfigured ? 'Aktif Otomatis' : 'Lokal / Siap Sync'}
                  </strong>
                </div>
                <p className="pt-2 border-t border-slate-100 text-[11px] text-slate-500 leading-relaxed">
                  Riwayat absensi &amp; login portal bersifat rahasia dan hanya dapat dilihat oleh Manager (Admin) terverifikasi.
                </p>
              </div>
            </aside>
          </div>
        </div>
        )}
      </main>
    </div>
  );
};
