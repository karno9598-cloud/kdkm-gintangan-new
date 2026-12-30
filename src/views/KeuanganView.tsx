import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Camera,
  CheckCircle2,
  Clock,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  ImagePlus,
  KeyRound,
  Loader2,
  Lock,
  MessageCircle,
  PlayCircle,
  Receipt,
  ScanText,
  Share2,
  ShieldCheck,
  StopCircle,
  AlertTriangle,
  Zap,
  Video,
} from 'lucide-react';
import type {
  ActiveShift,
  AuditLog,
  CashBooks,
  CashLog,
  LoginLog,
  ShiftRecord,
  SubsidyRecord,
  TabId,
  Transaction,
} from '../types';
import {
  compressImageFile,
  copyToClipboard,
  formatDateTimeID,
  formatRp,
  getCurrentWIBText,
  isSafeHttpUrl,
  safeNum,
} from '../lib/format';
import { LiveGpsCamera } from '../components/LiveGpsCamera';
import { getDailyTransactionSummary, runTransferOcr } from '../lib/reconcile';
import { getCloseShiftModeForShift, getWibDateKey } from '../lib/schedule';

export interface OpenShiftPayload {
  openedBy: string;
  modalAwal: number;
  catatan: string;
  catatanPenting: string;
  selfiePhoto: string;
  lat: number | null;
  lng: number | null;
  alamat: string;
  photoTimestamp: string;
}

export interface CloseShiftPayload {
  periodStart: string;
  periodEnd: string;
  openShiftId?: string;
  closeType?: 'full' | 'handover';
  shiftName?: string;
  modalAwal: number;
  cashier: string;
  txCount: number;
  tunai: number;
  nonTunai: number;
  fisik: number;
  alasan: string;
  catatanPenting: string;
  closeSelfiePhoto: string;
  nilaiStrukCloseShift: number;
  totalKasStruk: number;
  totalQrisStruk: number;
  totalOmsetStruk: number;
  strukPhoto: string;
  sisaTokenListrik: string;
  tokenListrikPhoto: string;
  cctvPhoto: string;
  nominalTransfer: number;
  buktiTransferPhoto: string;
  googleFormUrl: string;
}

interface KeuanganViewProps {
  mode?: 'full' | 'open-shift' | 'close-shift';
  cashBooks: CashBooks;
  cashLogs: CashLog[];
  transactions: Transaction[];
  subsidyRecords?: SubsidyRecord[];
  activeShift: ActiveShift | null;
  activeLogin: LoginLog | null;
  googleFormUrl: string;
  tokenListrikFormUrl: string;
  transferApnFormUrl: string;
  shifts: ShiftRecord[];
  auditLogs: AuditLog[];
  isAdmin: boolean;
  readOnly: boolean;
  canUseShiftQuickActions?: boolean;
  defaultCashierName: string;
  pendingSyncCount: number;
  syncing: boolean;
  onOpenShift: (payload: OpenShiftPayload) => void;
  onCloseShift: (payload: CloseShiftPayload) => void;
  onSaveFormLinks: (urls: {
    googleFormUrl?: string;
    tokenListrikFormUrl?: string;
    transferApnFormUrl?: string;
  }) => void;
  onOpenCloudSync: () => void;
  onQuickSync: () => void;
  onNavigate?: (tab: TabId) => void;
  onOpenWaShiftReport?: (shift: ShiftRecord) => void;
  onShareWaShiftReport?: (shift: ShiftRecord) => void | Promise<void>;
  onOpenWaOpenShift?: (shift: ActiveShift) => void;
  onShareWaOpenShift?: (shift: ActiveShift) => void | Promise<void>;
  onOpenWaCloseShiftAttendance?: (shift: ShiftRecord) => void;
  onShareWaCloseShiftAttendance?: (shift: ShiftRecord) => void | Promise<void>;
  onOpenPhoto: (src: string, title: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

type ActivityFilter = 'semua' | 'pos' | 'subsidi' | 'gudang' | 'sarpras' | 'absensi' | 'shift';

const matchesActivityFilter = (a: AuditLog, filter: ActivityFilter): boolean => {
  if (filter === 'semua') return true;
  const hay = `${a.action} ${a.refId} ${a.detail}`.toLowerCase();
  switch (filter) {
    case 'pos':
      return hay.includes('pos') || hay.includes('transaksi') || hay.includes('kasir') || hay.includes('trx');
    case 'subsidi':
      return hay.includes('subsidi') || hay.includes('lpg') || hay.includes('pupuk') || hay.includes('sub');
    case 'gudang':
      return hay.includes('stok') || hay.includes('gudang') || hay.includes('produk') || hay.includes('opname');
    case 'sarpras':
      return hay.includes('sarpras') || hay.includes('inventaris') || hay.includes('inspeksi') || hay.includes('spr');
    case 'absensi':
      return hay.includes('absen') || hay.includes('hadir') || hay.includes('abs');
    case 'shift':
      return (
        hay.includes('shift') ||
        hay.includes('login') ||
        hay.includes('logout') ||
        hay.includes('google form') ||
        hay.includes('arsip') ||
        hay.includes('admin')
      );
    default:
      return true;
  }
};

export const KeuanganView: React.FC<KeuanganViewProps> = ({
  mode = 'full',
  cashBooks,
  cashLogs,
  transactions,
  subsidyRecords = [],
  activeShift,
  activeLogin,
  googleFormUrl,
  tokenListrikFormUrl,
  transferApnFormUrl,
  shifts,
  auditLogs,
  isAdmin,
  readOnly,
  canUseShiftQuickActions = !readOnly,
  defaultCashierName,
  pendingSyncCount,
  syncing,
  onOpenShift,
  onCloseShift,
  onSaveFormLinks,
  onOpenCloudSync,
  onQuickSync,
  onNavigate,
  onOpenWaShiftReport,
  onShareWaShiftReport,
  onOpenWaOpenShift,
  onShareWaOpenShift,
  onOpenWaCloseShiftAttendance,
  onShareWaCloseShiftAttendance,
  onOpenPhoto,
  onNotify,
}) => {
  const [sharingWaShiftId, setSharingWaShiftId] = useState<string | null>(null);
  const [sharingWaShiftAttId, setSharingWaShiftAttId] = useState<string | null>(null);
  const [sharingWaOpenShift, setSharingWaOpenShift] = useState(false);
  const [subTab, setSubTab] = useState<'shift' | 'kas' | 'audit'>(
    mode === 'full' ? 'kas' : 'shift'
  );
  const [shiftMode, setShiftMode] = useState<'open' | 'close'>(
    mode === 'open-shift' ? 'open' : mode === 'close-shift' ? 'close' : activeShift ? 'close' : 'open'
  );
  useEffect(() => {
    if (mode === 'open-shift') {
      setSubTab('shift');
      setShiftMode('open');
    } else if (mode === 'close-shift') {
      setSubTab('shift');
      setShiftMode('close');
    } else {
      setSubTab((prev) => (prev === 'shift' || (!isAdmin && prev === 'audit') ? 'kas' : prev));
    }
  }, [mode, isAdmin]);

  const effectiveSubTab =
    mode === 'full' ? (!isAdmin && subTab === 'audit' ? 'kas' : subTab) : 'shift';
  const effectiveShiftMode =
    mode === 'open-shift' ? 'open' : mode === 'close-shift' ? 'close' : shiftMode;

  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('semua');
  const [activityScope, setActivityScope] = useState<'shift' | 'all'>('shift');
  const [liveClock, setLiveClock] = useState(() => getCurrentWIBText());

  const openShiftHandoverNote = (activeShift?.catatanPenting || activeShift?.catatan || '').trim();
  const lastCloseWithNote = useMemo(
    () => shifts.find((s) => Boolean((s.catatanPenting || '').trim())) || null,
    [shifts]
  );

  useEffect(() => {
    const timer = setInterval(() => setLiveClock(getCurrentWIBText()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Open Shift form state
  const [openBy, setOpenBy] = useState(defaultCashierName || '');
  const [modalAwalInput, setModalAwalInput] = useState('200000');
  const [openNote, setOpenNote] = useState('');
  const [openSelfiePhoto, setOpenSelfiePhoto] = useState('');
  const [openSelfieMeta, setOpenSelfieMeta] = useState<{
    lat: number | null;
    lng: number | null;
    alamat: string;
    timestampText: string;
  }>({ lat: null, lng: null, alamat: '', timestampText: '' });

  // Admin Google Form setting state
  const [gFormDraft, setGFormDraft] = useState(googleFormUrl);
  const [tokenFormDraft, setTokenFormDraft] = useState(tokenListrikFormUrl);
  const [transferApnFormDraft, setTransferApnFormDraft] = useState(transferApnFormUrl);
  useEffect(() => {
    setGFormDraft(googleFormUrl);
  }, [googleFormUrl]);
  useEffect(() => {
    setTokenFormDraft(tokenListrikFormUrl);
  }, [tokenListrikFormUrl]);
  useEffect(() => {
    setTransferApnFormDraft(transferApnFormUrl);
  }, [transferApnFormUrl]);

  // Close Shift form state
  const [closeBy, setCloseBy] = useState(activeShift?.openedBy || defaultCashierName || '');
  useEffect(() => {
    if (activeShift?.openedBy && !closeBy) {
      setCloseBy(activeShift.openedBy);
    }
  }, [activeShift?.openedBy, closeBy]);

  const [fisikInput, setFisikInput] = useState('');
  const [alasan, setAlasan] = useState('');
  const [closeCatatanPenting, setCloseCatatanPenting] = useState('');
  const [closeSelfiePhoto, setCloseSelfiePhoto] = useState('');
  const [nilaiStrukInput, setNilaiStrukInput] = useState('');
  const [totalKasInput, setTotalKasInput] = useState('');
  const [totalQrisInput, setTotalQrisInput] = useState('');
  const [totalOmsetInput, setTotalOmsetInput] = useState('');
  const [strukPhoto, setStrukPhoto] = useState('');
  const [sisaTokenListrik, setSisaTokenListrik] = useState('');
  const [tokenPhoto, setTokenPhoto] = useState('');
  const [cctvPhoto, setCctvPhoto] = useState('');
  const [nominalTransferInput, setNominalTransferInput] = useState('');
  const [transferPhoto, setTransferPhoto] = useState('');
  // Manual handover state (Shift Pagi — no photo upload required)
  const [closeFormModeOverride, setCloseFormModeOverride] = useState<'auto' | 'handover' | 'full'>('auto');
  const [handoverTunaiInput, setHandoverTunaiInput] = useState('');
  const [handoverQrisInput, setHandoverQrisInput] = useState('');
  const [handoverTransferInput, setHandoverTransferInput] = useState('');

  const currentShiftLabel = activeShift?.shiftName || activeLogin?.shift || '';
  const defaultCloseFormMode = getCloseShiftModeForShift(currentShiftLabel);
  const effectiveCloseFormMode: 'handover' | 'full' =
    closeFormModeOverride === 'auto' ? defaultCloseFormMode : closeFormModeOverride;
  const todayWibKey = getWibDateKey();
  const todayMorningHandover = useMemo(
    () =>
      shifts.find(
        (sh) =>
          sh.closeType === 'handover' &&
          Boolean(sh.date) &&
          getWibDateKey(sh.date) === todayWibKey
      ) || null,
    [shifts, todayWibKey]
  );

  // OCR state for Struk Close Shift & Token Listrik
  const [strukOcrLoading, setStrukOcrLoading] = useState(false);
  const [strukOcrMessage, setStrukOcrMessage] = useState<{
    text: string;
    tone: 'info' | 'ok' | 'warn';
    suggestedStruk?: {
      nilaiStruk?: number;
      totalKas?: number;
      totalQris?: number;
      totalOmset?: number;
    };
  } | null>(null);
  const [tokenOcrLoading, setTokenOcrLoading] = useState(false);
  const [tokenOcrMessage, setTokenOcrMessage] = useState<{
    text: string;
    tone: 'info' | 'ok' | 'warn';
    suggestedValue?: string;
  } | null>(null);
  const [transferOcrLoading, setTransferOcrLoading] = useState(false);
  const [transferOcrMessage, setTransferOcrMessage] = useState<{
    text: string;
    tone: 'info' | 'ok' | 'warn';
    suggestedNominal?: number;
  } | null>(null);

  // Compute shift totals strictly from activeShift.openedAt OR after last closed shift
  const activeShiftWindow = useMemo(() => {
    const lastClosed = shifts[0];
    const startMs = activeShift?.openedAt
      ? new Date(activeShift.openedAt).getTime()
      : lastClosed?.periodEnd
        ? new Date(lastClosed.periodEnd).getTime()
        : new Date(new Date().setHours(0, 0, 0, 0)).getTime();
    const validStartMs = Number.isFinite(startMs) ? startMs : 0;
    const startIso = new Date(validStartMs).toISOString();
    const inShift = transactions.filter((t) => {
      const tMs = new Date(t.date).getTime();
      return Number.isFinite(tMs) && tMs > validStartMs;
    });
    const tunai = inShift
      .filter((t) => t.method === 'Tunai')
      .reduce((s, t) => s + safeNum(t.total), 0);
    const nonTunai = inShift
      .filter((t) => t.method !== 'Tunai')
      .reduce((s, t) => s + safeNum(t.total), 0);
    const modalAwal = activeShift?.modalAwal ?? 0;
    const targetKasFisik = modalAwal + tunai;
    return {
      startIso,
      modalAwal,
      txCount: inShift.length,
      tunai,
      nonTunai,
      totalOmzet: tunai + nonTunai,
      targetKasFisik,
    };
  }, [activeShift, shifts, transactions]);

  const currentShiftActivities = useMemo(() => {
    const startMs = new Date(activeShiftWindow.startIso).getTime();
    return auditLogs.filter((a) => {
      if (activeShift?.id && a.shiftId === activeShift.id) return true;
      if (activeLogin?.id && a.loginId === activeLogin.id) return true;
      const aMs = new Date(a.date).getTime();
      return Number.isFinite(startMs) && Number.isFinite(aMs) && aMs >= startMs;
    });
  }, [auditLogs, activeShift?.id, activeLogin?.id, activeShiftWindow.startIso]);

  const displayedActivities = useMemo(
    () => (activityScope === 'all' ? auditLogs : currentShiftActivities),
    [activityScope, auditLogs, currentShiftActivities]
  );

  const currentShiftPendingCount = useMemo(
    () => displayedActivities.filter((a) => a.syncStatus !== 'synced').length,
    [displayedActivities]
  );

  const filteredShiftActivities = useMemo(
    () => displayedActivities.filter((a) => matchesActivityFilter(a, activityFilter)),
    [displayedActivities, activityFilter]
  );

  const dailySummary = useMemo(
    () => getDailyTransactionSummary(transactions, subsidyRecords),
    [transactions, subsidyRecords]
  );

  const fisikVal =
    fisikInput === '' ? activeShiftWindow.targetKasFisik : Math.max(0, safeNum(fisikInput, 0));
  const diffPreview = fisikVal - activeShiftWindow.targetKasFisik;

  const nilaiStrukVal = Math.max(0, safeNum(nilaiStrukInput, 0));
  const nominalTransferVal = Math.max(0, safeNum(nominalTransferInput, 0));
  const hasNominalTransfer = nominalTransferInput.trim() !== '';
  const transferMatchesStruk =
    nilaiStrukInput !== '' && hasNominalTransfer && nominalTransferVal === nilaiStrukVal;
  const transferDiff = nominalTransferVal - nilaiStrukVal;

  const transferMatchesAllDaily =
    hasNominalTransfer &&
    dailySummary.allTransactionsTotal > 0 &&
    nominalTransferVal === dailySummary.allTransactionsTotal;
  const transferMatchesPosDaily =
    hasNominalTransfer &&
    dailySummary.posTotal > 0 &&
    nominalTransferVal === dailySummary.posTotal;
  const transferMatchesShiftOmzet =
    hasNominalTransfer &&
    activeShiftWindow.totalOmzet > 0 &&
    nominalTransferVal === activeShiftWindow.totalOmzet;
  const transferDiffDaily = nominalTransferVal - dailySummary.allTransactionsTotal;
  const transferDiffPosDaily = nominalTransferVal - dailySummary.posTotal;
  const isTransferAnyMatch =
    transferMatchesAllDaily ||
    transferMatchesPosDaily ||
    transferMatchesShiftOmzet ||
    transferMatchesStruk;

  const safeGoogleFormUrl = googleFormUrl && isSafeHttpUrl(googleFormUrl) ? googleFormUrl : '';
  const safeTokenListrikFormUrl =
    tokenListrikFormUrl && isSafeHttpUrl(tokenListrikFormUrl) ? tokenListrikFormUrl : '';
  const safeTransferApnFormUrl =
    transferApnFormUrl && isSafeHttpUrl(transferApnFormUrl) ? transferApnFormUrl : '';

  const detectMimeType = (dataUrl: string): 'image/jpeg' | 'image/png' | 'image/webp' => {
    if (dataUrl.startsWith('data:image/png')) return 'image/png';
    if (dataUrl.startsWith('data:image/webp')) return 'image/webp';
    return 'image/jpeg';
  };

  const runShiftOcr = async (
    photoDataUrl: string,
    docType: 'STRUK' | 'TOKEN',
    options?: { forceOverwrite?: boolean }
  ) => {
    if (!photoDataUrl || readOnly) return;
    if (docType === 'STRUK') {
      setStrukOcrLoading(true);
      setStrukOcrMessage({
        text: 'Membaca total nilai dari foto struk Close Shift...',
        tone: 'info',
      });
    } else {
      setTokenOcrLoading(true);
      setTokenOcrMessage({
        text: 'Membaca angka sisa kWh dari layar meteran listrik...',
        tone: 'info',
      });
    }

    const ocrCtrl = new AbortController();
    const ocrTimer = window.setTimeout(() => ocrCtrl.abort(), 25000);
    try {
      const res = await fetch('/api/ocr-shift', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: photoDataUrl,
          mimeType: detectMimeType(photoDataUrl),
          docType,
        }),
        signal: ocrCtrl.signal,
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: {
          nilaiStruk?: number;
          totalKas?: number;
          totalQris?: number;
          totalOmset?: number;
          tunai?: number;
          nonTunai?: number;
          sisaToken?: string;
          nomorMeter?: string;
          ringkasan?: string;
        };
      };

      if (!res.ok || !json.ok || !json.data) {
        const msg = json.error || 'OCR sedang sibuk atau belum tersedia. Silakan isi manual.';
        if (docType === 'STRUK') {
          setStrukOcrMessage({ text: msg, tone: 'warn' });
        } else {
          setTokenOcrMessage({ text: msg, tone: 'warn' });
        }
        return;
      }

      if (docType === 'STRUK') {
        const nilaiStruk = safeNum(json.data.nilaiStruk, 0);
        const totalKas = safeNum(json.data.totalKas ?? json.data.tunai, 0);
        const totalQris = safeNum(json.data.totalQris ?? json.data.nonTunai, 0);
        const totalOmset = safeNum(json.data.totalOmset, 0);

        if (nilaiStruk <= 0 && totalKas <= 0 && totalQris <= 0 && totalOmset <= 0) {
          setStrukOcrMessage({
            text: 'Nominal total pada struk belum terbaca jelas. Coba foto ulang lebih tegak & terang atau isi manual.',
            tone: 'warn',
          });
          return;
        }

        const parts: string[] = [];
        if (nilaiStruk > 0) parts.push(`Struk ${formatRp(nilaiStruk)}`);
        if (totalKas > 0) parts.push(`Kas ${formatRp(totalKas)}`);
        if (totalQris > 0) parts.push(`QRIS ${formatRp(totalQris)}`);
        if (totalOmset > 0) parts.push(`Omset ${formatRp(totalOmset)}`);

        const force = Boolean(options?.forceOverwrite);
        const filledLabels: string[] = [];
        let hasExistingConflict = false;

        if (nilaiStruk > 0) {
          if (force || nilaiStrukInput.trim() === '') {
            setNilaiStrukInput(String(nilaiStruk));
            filledLabels.push('Nilai Struk');
          } else {
            hasExistingConflict = true;
          }
        }
        if (totalKas > 0) {
          if (force || totalKasInput.trim() === '') {
            setTotalKasInput(String(totalKas));
            filledLabels.push('Total Kas');
          } else {
            hasExistingConflict = true;
          }
        }
        if (totalQris > 0) {
          if (force || totalQrisInput.trim() === '') {
            setTotalQrisInput(String(totalQris));
            filledLabels.push('Total QRIS');
          } else {
            hasExistingConflict = true;
          }
        }
        if (totalOmset > 0) {
          if (force || totalOmsetInput.trim() === '') {
            setTotalOmsetInput(String(totalOmset));
            filledLabels.push('Total Omset');
          } else {
            hasExistingConflict = true;
          }
        }

        if (!hasExistingConflict) {
          setStrukOcrMessage({
            text: `Terbaca: ${parts.join(' · ')}. ${filledLabels.join(', ')} otomatis diisi — mohon verifikasi dengan struk fisik.`,
            tone: 'ok',
          });
          onNotify(`OCR struk berhasil membaca ${filledLabels.length} kolom.`);
        } else {
          setStrukOcrMessage({
            text: `Terbaca: ${parts.join(' · ')}. Beberapa kolom sudah terisi — klik Terapkan Semua jika ingin mengganti.`,
            tone: 'ok',
            suggestedStruk: {
              ...(nilaiStruk > 0 ? { nilaiStruk } : {}),
              ...(totalKas > 0 ? { totalKas } : {}),
              ...(totalQris > 0 ? { totalQris } : {}),
              ...(totalOmset > 0 ? { totalOmset } : {}),
            },
          });
        }
      } else {
        const sisa = String(json.data.sisaToken || '').trim();
        if (!sisa) {
          setTokenOcrMessage({
            text: 'Angka sisa kWh di layar meteran belum terbaca jelas. Pastikan angka LCD tidak silau atau isi manual.',
            tone: 'warn',
          });
          return;
        }
        const meterInfo = json.data.nomorMeter ? ` · Meter ${json.data.nomorMeter}` : '';
        const shouldFill = options?.forceOverwrite || sisaTokenListrik.trim() === '';
        if (shouldFill) {
          setSisaTokenListrik(sisa);
          setTokenOcrMessage({
            text: `Terbaca ${sisa}${meterInfo}. Kolom sisa token otomatis diisi — mohon verifikasi fisik.`,
            tone: 'ok',
          });
          onNotify(`OCR token listrik terbaca: ${sisa}.`);
        } else {
          setTokenOcrMessage({
            text: `Terbaca ${sisa}${meterInfo}. Kolom sudah terisi — klik Gunakan jika ingin mengganti.`,
            tone: 'ok',
            suggestedValue: sisa,
          });
        }
      }
    } catch (err) {
      const isAbort =
        err instanceof Error &&
        (err.name === 'AbortError' || err.name === 'TimeoutError' || /aborted|timeout/i.test(err.message));
      const msg = isAbort
        ? 'Pembacaan OCR melewati batas waktu (timeout). Silakan isi manual atau coba ulang.'
        : 'Tidak dapat menghubungi layanan OCR (offline/gangguan jaringan). Silakan isi manual.';
      if (docType === 'STRUK') {
        setStrukOcrMessage({ text: msg, tone: 'warn' });
      } else {
        setTokenOcrMessage({ text: msg, tone: 'warn' });
      }
    } finally {
      window.clearTimeout(ocrTimer);
      if (docType === 'STRUK') setStrukOcrLoading(false);
      else setTokenOcrLoading(false);
    }
  };

  const runTransferShiftOcr = async (
    photoDataUrl: string,
    options?: { forceOverwrite?: boolean }
  ) => {
    if (!photoDataUrl || readOnly) return;
    setTransferOcrLoading(true);
    setTransferOcrMessage({
      text: 'Membaca nominal bukti transfer dengan OCR...',
      tone: 'info',
    });
    try {
      const json = await runTransferOcr(photoDataUrl);
      if (!json.ok || !json.data) {
        setTransferOcrMessage({
          text: json.error || 'OCR belum bisa membaca bukti TF. Silakan isi nominal manual.',
          tone: 'warn',
        });
        return;
      }
      const nominal = safeNum(json.data.nominalTransfer, 0);
      if (nominal <= 0) {
        setTransferOcrMessage({
          text: 'Nominal pada foto bukti TF belum terbaca jelas. Coba foto ulang lebih terang/tegak atau isi manual.',
          tone: 'warn',
        });
        return;
      }
      const extraInfo = [json.data.bankAtauAplikasi, json.data.waktuTransfer].filter(Boolean);
      const infoText = extraInfo.length > 0 ? ` (${extraInfo.join(' · ')})` : '';
      const shouldFill = Boolean(options?.forceOverwrite) || nominalTransferInput.trim() === '';
      if (shouldFill) {
        setNominalTransferInput(String(nominal));
        const matchedDaily =
          (dailySummary.allTransactionsTotal > 0 && nominal === dailySummary.allTransactionsTotal) ||
          (dailySummary.posTotal > 0 && nominal === dailySummary.posTotal) ||
          (activeShiftWindow.totalOmzet > 0 && nominal === activeShiftWindow.totalOmzet) ||
          (nilaiStrukInput !== '' && nominal === nilaiStrukVal);
        setTransferOcrMessage({
          text: `Terbaca ${formatRp(nominal)}${infoText}. Nominal TF terisi otomatis — ${
            matchedDaily ? 'COCOK dengan transaksi hari ini.' : 'periksa selisih dengan transaksi hari ini.'
          }`,
          tone: matchedDaily ? 'ok' : 'warn',
        });
        onNotify(
          `OCR Bukti TF terbaca ${formatRp(nominal)}${matchedDaily ? ' (Cocok)' : ' (Selisih)'}.`,
          matchedDaily ? 'success' : 'warning'
        );
      } else {
        setTransferOcrMessage({
          text: `Terbaca ${formatRp(nominal)}${infoText}. Kolom sudah terisi — klik Gunakan jika ingin mengganti.`,
          tone: 'info',
          suggestedNominal: nominal,
        });
      }
    } catch {
      setTransferOcrMessage({
        text: 'Tidak dapat menghubungi layanan OCR (offline/gangguan jaringan). Silakan isi manual.',
        tone: 'warn',
      });
    } finally {
      setTransferOcrLoading(false);
    }
  };

  const handlePhotoUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: (val: string) => void,
    label: string,
    ocrDocType?: 'STRUK'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || readOnly) return;
    try {
      const compressed = await compressImageFile(file, 960, 0.78);
      setter(compressed);
      onNotify(`${label} siap disimpan.`);
      if (ocrDocType) {
        void runShiftOcr(compressed, ocrDocType);
      }
    } catch {
      onNotify(`Gagal memuat ${label}.`, 'error');
    }
  };

  const handleSubmitOpenShift = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    if (!openBy.trim()) {
      onNotify('Nama petugas Open Shift wajib diisi.', 'error');
      return;
    }
    if (!openSelfiePhoto) {
      onNotify('Ambil foto selfie Open Shift ber-watermark GPS terlebih dahulu.', 'warning');
      return;
    }
    const modalAwal = Math.max(0, safeNum(modalAwalInput, 0));
    onOpenShift({
      openedBy: openBy.trim(),
      modalAwal,
      catatan: openNote.trim(),
      catatanPenting: openNote.trim(),
      selfiePhoto: openSelfiePhoto,
      lat: openSelfieMeta.lat,
      lng: openSelfieMeta.lng,
      alamat: openSelfieMeta.alamat,
      photoTimestamp: openSelfieMeta.timestampText || new Date().toISOString(),
    });
    setCloseBy(openBy.trim());
    setOpenNote('');
    setOpenSelfiePhoto('');
    setOpenSelfieMeta({ lat: null, lng: null, alamat: '', timestampText: '' });
    if (mode === 'full') setShiftMode('close');
  };

  const handleSaveGForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      onNotify('Hanya Admin terverifikasi yang berwenang mengubah link Google Form.', 'error');
      return;
    }
    const trimmedShift = gFormDraft.trim();
    const trimmedToken = tokenFormDraft.trim();
    const trimmedTransferApn = transferApnFormDraft.trim();
    for (const [label, url] of [
      ['G-Form Laporan Close Shift', trimmedShift],
      ['G-Form Token Listrik', trimmedToken],
      ['G-Form Transfer ke APN', trimmedTransferApn],
    ] as const) {
      if (url && !isSafeHttpUrl(url)) {
        onNotify(`Link ${label} harus diawali https:// atau http:// yang valid.`, 'error');
        return;
      }
    }
    onSaveFormLinks({
      googleFormUrl: trimmedShift,
      tokenListrikFormUrl: trimmedToken,
      transferApnFormUrl: trimmedTransferApn,
    });
  };

  const handleSubmitHandoverShift = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    if (!closeBy.trim()) {
      onNotify('Nama petugas Shift Pagi wajib diisi.', 'error');
      return;
    }
    if (fisikInput === '') {
      onNotify('Isi uang fisik terakhir di laci terlebih dahulu.', 'warning');
      return;
    }
    if (handoverTunaiInput === '') {
      onNotify('Isi data transaksi tunai (isi 0 jika tidak ada).', 'warning');
      return;
    }
    if (handoverQrisInput === '') {
      onNotify('Isi data transaksi QRIS (isi 0 jika tidak ada).', 'warning');
      return;
    }
    if (handoverTransferInput === '') {
      onNotify('Isi data transaksi transfer bank (isi 0 jika tidak ada).', 'warning');
      return;
    }
    const tunaiManual = Math.max(0, Math.round(safeNum(handoverTunaiInput, 0)));
    const qrisManual = Math.max(0, Math.round(safeNum(handoverQrisInput, 0)));
    const tfManual = Math.max(0, Math.round(safeNum(handoverTransferInput, 0)));
    const fisikManual = Math.max(0, Math.round(safeNum(fisikInput, 0)));
    const totalOmsetManual = tunaiManual + qrisManual + tfManual;
    onCloseShift({
      periodStart: activeShiftWindow.startIso,
      periodEnd: new Date().toISOString(),
      openShiftId: activeShift?.id,
      closeType: 'handover',
      shiftName: currentShiftLabel || 'Shift Pagi',
      modalAwal: activeShiftWindow.modalAwal,
      cashier: closeBy.trim(),
      txCount: activeShiftWindow.txCount,
      tunai: tunaiManual,
      nonTunai: qrisManual + tfManual,
      fisik: fisikManual,
      alasan: 'Serah terima Shift Pagi (manual tanpa upload foto)',
      catatanPenting: closeCatatanPenting.trim(),
      closeSelfiePhoto: '',
      nilaiStrukCloseShift: totalOmsetManual,
      totalKasStruk: tunaiManual,
      totalQrisStruk: qrisManual,
      totalOmsetStruk: totalOmsetManual,
      strukPhoto: '',
      sisaTokenListrik: '',
      tokenListrikPhoto: '',
      cctvPhoto: '',
      nominalTransfer: tfManual,
      buktiTransferPhoto: '',
      googleFormUrl: '',
    });
    setFisikInput('');
    setHandoverTunaiInput('');
    setHandoverQrisInput('');
    setHandoverTransferInput('');
    setCloseCatatanPenting('');
    if (mode === 'full') setShiftMode('open');
  };

  const handleSubmitCloseShift = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    if (!closeBy.trim()) {
      onNotify('Nama petugas yang melakukan Close Shift wajib diisi.', 'error');
      return;
    }
    if (!closeSelfiePhoto) {
      onNotify('Foto selfie petugas Close Shift dengan watermark kamera wajib diambil.', 'warning');
      return;
    }
    if (nilaiStrukInput === '' || nilaiStrukVal < 0) {
      onNotify('Isi nilai dari struk Close Shift terlebih dahulu.', 'warning');
      return;
    }
    if (!strukPhoto) {
      onNotify('Foto struk Close Shift wajib dilampirkan.', 'warning');
      return;
    }
    if (!sisaTokenListrik.trim()) {
      onNotify('Isi kolom sisa token listrik (kWh).', 'warning');
      return;
    }
    if (!tokenPhoto) {
      onNotify('Foto token listrik dengan watermark kamera wajib diambil.', 'warning');
      return;
    }
    if (!cctvPhoto) {
      onNotify('Foto CCTV terakhir dengan watermark kamera wajib diambil.', 'warning');
      return;
    }
    if (nominalTransferInput === '' || !transferPhoto) {
      onNotify('Masukkan nominal dan foto bukti transfer sesuai nilai struk Close Shift.', 'warning');
      return;
    }
    if (
      nominalTransferVal !== nilaiStrukVal &&
      nominalTransferVal !== dailySummary.allTransactionsTotal &&
      !alasan.trim()
    ) {
      onNotify(
        'Nominal bukti transfer berbeda dengan nilai struk / transaksi hari ini. Samakan nominal atau isi alasan selisih.',
        'warning'
      );
      return;
    }

    onCloseShift({
      periodStart: activeShiftWindow.startIso,
      periodEnd: new Date().toISOString(),
      openShiftId: activeShift?.id,
      closeType: 'full',
      shiftName: currentShiftLabel || 'Shift Siang',
      modalAwal: activeShiftWindow.modalAwal,
      cashier: closeBy.trim(),
      txCount: activeShiftWindow.txCount,
      tunai: activeShiftWindow.tunai,
      nonTunai: activeShiftWindow.nonTunai,
      fisik: fisikVal,
      alasan: alasan.trim() || (diffPreview === 0 && isTransferAnyMatch ? 'Cocok' : 'Perlu pengecekan'),
      catatanPenting: closeCatatanPenting.trim(),
      closeSelfiePhoto,
      nilaiStrukCloseShift: nilaiStrukVal,
      totalKasStruk: Math.max(0, safeNum(totalKasInput, 0)),
      totalQrisStruk: Math.max(0, safeNum(totalQrisInput, 0)),
      totalOmsetStruk: Math.max(0, safeNum(totalOmsetInput, 0)),
      strukPhoto,
      sisaTokenListrik: sisaTokenListrik.trim(),
      tokenListrikPhoto: tokenPhoto,
      cctvPhoto,
      nominalTransfer: nominalTransferVal,
      buktiTransferPhoto: transferPhoto,
      googleFormUrl: safeGoogleFormUrl,
    });

    setFisikInput('');
    setAlasan('');
    setCloseCatatanPenting('');
    setCloseSelfiePhoto('');
    setNilaiStrukInput('');
    setTotalKasInput('');
    setTotalQrisInput('');
    setTotalOmsetInput('');
    setStrukPhoto('');
    setSisaTokenListrik('');
    setTokenPhoto('');
    setCctvPhoto('');
    setNominalTransferInput('');
    setTransferPhoto('');
    setStrukOcrMessage(null);
    setTokenOcrMessage(null);
    setTransferOcrMessage(null);
    if (mode === 'full') setShiftMode('open');
  };

  const renderThumbOrDrive = (
    localSrc: string | undefined,
    driveUrl: string | undefined,
    label: string,
    title: string
  ) => {
    if (localSrc) {
      return (
        <button
          type="button"
          onClick={() => onOpenPhoto(localSrc, title)}
          className="group relative rounded-lg overflow-hidden border border-slate-200 bg-slate-100 h-14 w-full text-left"
        >
          <img src={localSrc} alt={label} className="w-full h-full object-cover" />
          <span className="absolute inset-x-0 bottom-0 bg-slate-950/70 px-1 py-0.5 text-[9px] font-semibold text-white truncate">
            {label}
          </span>
        </button>
      );
    }
    if (driveUrl && isSafeHttpUrl(driveUrl)) {
      return (
        <a
          href={driveUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex flex-col items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-700 h-14 px-1 text-[9px] font-bold text-center hover:bg-blue-100"
        >
          <ExternalLink className="w-3 h-3 mb-0.5" />
          {label} (Drive)
        </a>
      );
    }
    return (
      <div className="flex items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-slate-400 h-14 px-1 text-[9px] font-medium text-center">
        {label}: -
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {mode === 'full' ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 rounded-xl bg-slate-200/70 p-1">
              {(
                [
                  { id: 'kas', label: 'Buku Kas (3 Pos)' },
                  ...(isAdmin ? [{ id: 'audit' as const, label: 'Audit Trail' }] : []),
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSubTab(tab.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                    effectiveSubTab === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            {onNavigate && canUseShiftQuickActions && (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onNavigate('open-shift')}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap transition-colors"
                >
                  <PlayCircle className="w-3.5 h-3.5" />
                  Open Shift
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('close-shift')}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-800 hover:bg-red-100 whitespace-nowrap transition-colors"
                >
                  <StopCircle className="w-3.5 h-3.5" />
                  Close Shift
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="inline-flex items-center gap-1 rounded-xl bg-slate-200/70 p-1">
            {onNavigate && (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('open-shift')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold whitespace-nowrap transition-all ${
                    mode === 'open-shift'
                      ? 'bg-emerald-700 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <PlayCircle className="w-3.5 h-3.5" />
                  Open Shift
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('close-shift')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold whitespace-nowrap transition-all ${
                    mode === 'close-shift'
                      ? 'bg-red-700 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <StopCircle className="w-3.5 h-3.5" />
                  Close Shift
                </button>
              </>
            )}
          </div>
        )}

        {isAdmin && (
          <button
            type="button"
            onClick={onOpenCloudSync}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <CloudUpload className="w-3.5 h-3.5 text-red-700" />
            <span>{syncing ? 'Menyinkron...' : `Sinkron Drive & Sheets (${pendingSyncCount})`}</span>
          </button>
        )}
      </div>

      {effectiveSubTab === 'shift' && (
        <div className="space-y-4">
          {/* Active Shift Status Strip */}
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div
              className={`px-4 py-3.5 sm:px-5 flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                activeShift ? 'bg-emerald-50/60' : 'bg-amber-50/60'
              }`}
            >
              <div className="flex items-start gap-3">
                {activeShift?.selfiePhoto ? (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenPhoto(
                        activeShift.selfiePhoto || '',
                        `OpenShift_${activeShift.openedBy}`
                      )
                    }
                    className="w-12 h-12 rounded-xl overflow-hidden border border-emerald-300 bg-white shrink-0 hover:opacity-90"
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
                    className="w-12 h-12 rounded-xl border border-blue-200 bg-blue-50 text-blue-700 text-[10px] font-bold flex items-center justify-center shrink-0 text-center leading-tight hover:bg-blue-100"
                  >
                    Foto Drive
                  </a>
                ) : (
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      activeShift ? 'bg-emerald-600 text-white' : 'bg-amber-500 text-white'
                    }`}
                  >
                    {activeShift ? <PlayCircle className="w-5 h-5" /> : <StopCircle className="w-5 h-5" />}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold tracking-wide">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          activeShift ? 'bg-emerald-600' : 'bg-amber-500'
                        }`}
                      />
                      <span className={activeShift ? 'text-emerald-800' : 'text-amber-800'}>
                        {activeShift ? 'SHIFT SEDANG AKTIF (OPEN)' : 'BELUM ADA SHIFT DIBUKA'}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 tabular-nums">
                      <Clock className="w-3 h-3" />
                      {liveClock}
                    </span>
                  </div>
                  {activeShift ? (
                    <p className="text-xs text-slate-700 mt-0.5 leading-relaxed">
                      ID <span className="font-mono font-semibold">{activeShift.id}</span> · Dibuka oleh{' '}
                      <strong>{activeShift.openedBy}</strong> pada {formatDateTimeID(activeShift.openedAt)} · Modal awal{' '}
                      <strong className="tabular-nums">{formatRp(activeShift.modalAwal)}</strong>
                    </p>
                  ) : (
                    <p className="text-xs text-slate-700 mt-0.5 leading-relaxed">
                      Lakukan <strong>Open Shift</strong> saat mulai berjaga untuk mencatat petugas & modal awal kas laci.
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0 self-start md:self-center">
                {isAdmin && activeShift && (onShareWaOpenShift || onOpenWaOpenShift) && (
                  <>
                    {onShareWaOpenShift && (
                      <button
                        type="button"
                        disabled={sharingWaOpenShift}
                        onClick={() => {
                          setSharingWaOpenShift(true);
                          void Promise.resolve(onShareWaOpenShift(activeShift)).finally(() => {
                            setSharingWaOpenShift(false);
                          });
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50 whitespace-nowrap"
                        title={`Bagikan absensi open shift ${activeShift.openedBy} ke WhatsApp`}
                      >
                        {sharingWaOpenShift ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Share2 className="w-3.5 h-3.5" />
                        )}
                        Bagikan WA
                      </button>
                    )}
                    {onOpenWaOpenShift && (
                      <button
                        type="button"
                        onClick={() => onOpenWaOpenShift(activeShift)}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-sky-800 hover:bg-sky-50 whitespace-nowrap"
                        title={`Kirim laporan Telegram absensi open shift ${activeShift.openedBy}`}
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        Telegram
                      </button>
                    )}
                  </>
                )}
                {mode === 'full' && (
                  <div className="inline-flex rounded-xl bg-white/90 border border-slate-200 p-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShiftMode('open')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                        effectiveShiftMode === 'open' ? 'bg-emerald-700 text-white' : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Open Shift
                    </button>
                    <button
                      type="button"
                      onClick={() => setShiftMode('close')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                        effectiveShiftMode === 'close' ? 'bg-red-700 text-white' : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Close Shift
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Admin Google Form Link Setting (shown on Close Shift or Full mode) */}
          {effectiveShiftMode === 'close' && (
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                    {isAdmin ? (
                      <ShieldCheck className="w-4 h-4 text-red-700" />
                    ) : (
                      <Lock className="w-4 h-4 text-slate-500" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-sm font-bold text-slate-900">
                      Link Google Form Close Shift{' '}
                      <span className="text-xs font-semibold text-slate-500">
                        {isAdmin ? '· Wewenang Admin' : '· Diatur Oleh Admin'}
                      </span>
                    </h4>
                    <p className="text-xs text-slate-500">
                      Diisi menggunakan foto yang sudah diinput di aplikasi (Token Listrik, Transfer APN & Laporan Shift).
                    </p>
                  </div>
                </div>
                {!isAdmin && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                    <Lock className="w-3 h-3" />
                    Khusus Admin untuk input link
                  </span>
                )}
              </div>

              {isAdmin ? (
                <form onSubmit={handleSaveGForm}>
                  <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-100">
                    {/* 1. G-Form Token Listrik */}
                    <div className="p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="gform-token-listrik"
                          className="text-xs font-bold text-slate-900 flex items-center gap-1.5"
                        >
                          <Zap className="w-3.5 h-3.5 text-amber-600" />
                          G-Form Token Listrik
                        </label>
                        {safeTokenListrikFormUrl && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await copyToClipboard(safeTokenListrikFormUrl);
                                onNotify(ok ? 'Link G-Form Token Listrik disalin.' : 'Gagal menyalin link.', ok ? 'success' : 'error');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Copy className="w-3 h-3" />
                              Salin
                            </button>
                            <a
                              href={safeTokenListrikFormUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
                            >
                              <ExternalLink className="w-3 h-3" />
                              Buka
                            </a>
                          </div>
                        )}
                      </div>
                      <input
                        id="gform-token-listrik"
                        type="url"
                        value={tokenFormDraft}
                        onChange={(e) => setTokenFormDraft(e.target.value)}
                        placeholder="https://docs.google.com/forms/..."
                        className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-200 focus:border-amber-500"
                      />
                      {tokenListrikFormUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            setTokenFormDraft('');
                            onSaveFormLinks({ tokenListrikFormUrl: '' });
                          }}
                          className="text-[11px] font-semibold text-red-700 hover:underline"
                        >
                          Hapus link token listrik
                        </button>
                      )}
                    </div>

                    {/* 2. G-Form Transfer ke APN */}
                    <div className="p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="gform-transfer-apn"
                          className="text-xs font-bold text-slate-900 flex items-center gap-1.5"
                        >
                          <KeyRound className="w-3.5 h-3.5 text-blue-700" />
                          G-Form Transfer ke APN
                        </label>
                        {safeTransferApnFormUrl && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await copyToClipboard(safeTransferApnFormUrl);
                                onNotify(ok ? 'Link G-Form Transfer APN disalin.' : 'Gagal menyalin link.', ok ? 'success' : 'error');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Copy className="w-3 h-3" />
                              Salin
                            </button>
                            <a
                              href={safeTransferApnFormUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-blue-800"
                            >
                              <ExternalLink className="w-3 h-3" />
                              Buka
                            </a>
                          </div>
                        )}
                      </div>
                      <input
                        id="gform-transfer-apn"
                        type="url"
                        value={transferApnFormDraft}
                        onChange={(e) => setTransferApnFormDraft(e.target.value)}
                        placeholder="https://docs.google.com/forms/..."
                        className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-500"
                      />
                      {transferApnFormUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            setTransferApnFormDraft('');
                            onSaveFormLinks({ transferApnFormUrl: '' });
                          }}
                          className="text-[11px] font-semibold text-red-700 hover:underline"
                        >
                          Hapus link transfer APN
                        </button>
                      )}
                    </div>

                    {/* 3. G-Form Laporan Close Shift */}
                    <div className="p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="gform-close-shift"
                          className="text-xs font-bold text-slate-900 flex items-center gap-1.5"
                        >
                          <Receipt className="w-3.5 h-3.5 text-red-700" />
                          G-Form Laporan Shift
                        </label>
                        {safeGoogleFormUrl && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await copyToClipboard(safeGoogleFormUrl);
                                onNotify(ok ? 'Link G-Form Laporan Shift disalin.' : 'Gagal menyalin link.', ok ? 'success' : 'error');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Copy className="w-3 h-3" />
                              Salin
                            </button>
                            <a
                              href={safeGoogleFormUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                            >
                              <ExternalLink className="w-3 h-3" />
                              Buka
                            </a>
                          </div>
                        )}
                      </div>
                      <input
                        id="gform-close-shift"
                        type="url"
                        value={gFormDraft}
                        onChange={(e) => setGFormDraft(e.target.value)}
                        placeholder="https://docs.google.com/forms/..."
                        className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
                      />
                      {googleFormUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            setGFormDraft('');
                            onSaveFormLinks({ googleFormUrl: '' });
                          }}
                          className="text-[11px] font-semibold text-red-700 hover:underline"
                        >
                          Hapus link laporan shift
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="px-4 py-3 bg-slate-50/70 border-t border-slate-100 flex justify-end">
                    <button
                      type="submit"
                      className="min-h-[40px] rounded-xl bg-slate-900 px-4 text-xs font-bold text-white hover:bg-slate-800 whitespace-nowrap transition-colors"
                    >
                      Simpan Link G-Form Close Shift
                    </button>
                  </div>
                </form>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-100">
                  {[
                    {
                      title: 'G-Form Token Listrik',
                      url: safeTokenListrikFormUrl,
                      btn: 'bg-amber-600 hover:bg-amber-700',
                    },
                    {
                      title: 'G-Form Transfer ke APN',
                      url: safeTransferApnFormUrl,
                      btn: 'bg-blue-700 hover:bg-blue-800',
                    },
                    {
                      title: 'G-Form Laporan Close Shift',
                      url: safeGoogleFormUrl,
                      btn: 'bg-slate-900 hover:bg-slate-800',
                    },
                  ].map((item) => (
                    <div key={item.title} className="p-4 space-y-2.5">
                      <p className="text-xs font-bold text-slate-900">{item.title}</p>
                      {item.url ? (
                        <>
                          <p className="text-[11px] text-slate-600 truncate font-mono bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2">
                            {item.url}
                          </p>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await copyToClipboard(item.url);
                                onNotify(ok ? `Link ${item.title} disalin.` : 'Gagal menyalin link.', ok ? 'success' : 'error');
                              }}
                              className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Copy className="w-3 h-3" />
                              Salin
                            </button>
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`min-h-[34px] inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white ${item.btn}`}
                            >
                              <ExternalLink className="w-3 h-3" />
                              Buka G-Form
                            </a>
                          </div>
                        </>
                      ) : (
                        <p className="text-[11px] text-amber-700">
                          Belum diisi oleh Admin.
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* LEFT: Open Shift OR Close Shift Form */}
            <div className="lg:col-span-7">
              {effectiveShiftMode === 'open' ? (
                <form
                  onSubmit={handleSubmitOpenShift}
                  className="rounded-2xl border border-slate-200 bg-white overflow-hidden"
                >
                  <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100">
                    <h3 className="text-sm font-bold text-slate-900">Form Open Shift (Buka Kasir)</h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Catat petugas pembuka, modal awal kas laci, dan catatan penting pembukaan shift. Otomatis sinkron ke sheet Open_Shift.
                    </p>
                  </div>

                  <div className="p-4 sm:p-5 space-y-4">
                    {/* Catatan Penting dari Close Shift Terakhir */}
                    <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 p-3.5 text-xs space-y-1">
                      <p className="font-bold text-amber-900 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        Catatan Penting dari Close Shift Terakhir
                      </p>
                      {lastCloseWithNote ? (
                        <>
                          <p className="text-amber-950 whitespace-pre-wrap leading-relaxed">
                            {lastCloseWithNote.catatanPenting}
                          </p>
                          <p className="text-[11px] text-amber-800">
                            Oleh <strong>{lastCloseWithNote.cashier}</strong> ·{' '}
                            {formatDateTimeID(lastCloseWithNote.date)}
                          </p>
                        </>
                      ) : (
                        <p className="text-amber-800/80">
                          Belum ada catatan penting dari close shift sebelumnya.
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="open-by" className="block text-xs font-semibold text-slate-700 mb-1">
                          Nama Petugas Open Shift *
                        </label>
                        <input
                          id="open-by"
                          type="text"
                          required
                          disabled={readOnly}
                          value={openBy}
                          onChange={(e) => setOpenBy(e.target.value)}
                          placeholder="Contoh: Moh. Ghozainul Ilmi"
                          className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                        />
                      </div>

                      <div>
                        <label htmlFor="open-modal" className="block text-xs font-semibold text-slate-700 mb-1">
                          Modal Awal Kas Laci (Rp) *
                        </label>
                        <input
                          id="open-modal"
                          type="number"
                          min={0}
                          required
                          disabled={readOnly}
                          value={modalAwalInput}
                          onChange={(e) => setModalAwalInput(e.target.value)}
                          placeholder="200000"
                          className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="open-note" className="block text-xs font-semibold text-slate-700 mb-1">
                        Catatan Penting Open Shift (tampil di Dashboard & Close Shift)
                      </label>
                      <textarea
                        id="open-note"
                        rows={3}
                        disabled={readOnly}
                        value={openNote}
                        onChange={(e) => setOpenNote(e.target.value)}
                        placeholder="Contoh: kondisi toko, chiller, stok uang kembalian 5rb/10rb, barang yang harus dicek/dipesan"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm resize-y focus:bg-white"
                      />
                    </div>

                    {/* Foto Selfie Open Shift Ber-watermark GPS */}
                    <div className="space-y-2 pt-3 border-t border-slate-100">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          Foto Selfie Open Shift (Kamera Watermark GPS) *
                        </span>
                        <span className="text-[11px] text-slate-500">
                          Auto-sync Drive & Sheets
                        </span>
                      </div>
                      <LiveGpsCamera
                        value={openSelfiePhoto}
                        onCapture={(res) => {
                          setOpenSelfiePhoto(res.photo);
                          setOpenSelfieMeta({
                            lat: res.lat,
                            lng: res.lng,
                            alamat: res.alamat,
                            timestampText: res.timestampText,
                          });
                        }}
                        noteText={`Open Shift · ${openBy.trim() || 'Petugas'} · Modal ${formatRp(Math.max(0, safeNum(modalAwalInput, 0)))}`}
                        badgeText="Open Shift GPS"
                        filePrefix={`open_shift_${openBy.trim() || 'petugas'}`}
                        initialFacingMode="user"
                        compact
                        readOnly={readOnly}
                        onNotify={onNotify}
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={readOnly || !openSelfiePhoto}
                      className="w-full min-h-[44px] rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-45 inline-flex items-center justify-center gap-2 transition-colors"
                    >
                      <PlayCircle className="w-4 h-4" />
                      {activeShift ? 'Perbarui / Buka Shift Baru' : 'Buka Shift Sekarang'}
                    </button>
                  </div>
                </form>
              ) : effectiveCloseFormMode === 'handover' ? (
                <form
                  onSubmit={handleSubmitHandoverShift}
                  className="rounded-2xl border border-slate-200 bg-white overflow-hidden"
                >
                  <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Serah Terima Shift Pagi (Manual · Tanpa Upload Foto)
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Shift Pagi cukup mengisi angka manual & catatan untuk Shift Siang di hari yang sama. Close Shift lengkap dengan foto hanya untuk Shift Siang / pulang pukul 17:00 WIB.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCloseFormModeOverride('full')}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                    >
                      Ganti ke Close Shift Lengkap (17:00)
                    </button>
                  </div>

                  <div className="p-4 sm:p-5 space-y-4">
                    <div className="rounded-xl border border-blue-200/80 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-950">
                      <p className="font-semibold">Tidak perlu unggah foto / struk / token / CCTV</p>
                      <p className="mt-0.5 text-blue-800">
                        Data yang Anda isi langsung tampil di Dashboard dan halaman Close Shift Shift Siang agar serah terima hari yang sama tetap sinkron.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label htmlFor="ho-by" className="block text-xs font-semibold text-slate-700 mb-1">
                          Nama Petugas Shift Pagi *
                        </label>
                        <input
                          id="ho-by"
                          type="text"
                          required
                          disabled={readOnly}
                          value={closeBy}
                          onChange={(e) => setCloseBy(e.target.value)}
                          placeholder="Nama lengkap petugas"
                          className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                        />
                      </div>
                      <div>
                        <label htmlFor="ho-fisik" className="block text-xs font-semibold text-slate-700 mb-1">
                          Uang Fisik Terakhir di Laci (Rp) *
                        </label>
                        <input
                          id="ho-fisik"
                          type="number"
                          min={0}
                          required
                          disabled={readOnly}
                          value={fisikInput}
                          onChange={(e) => setFisikInput(e.target.value)}
                          placeholder={String(activeShiftWindow.targetKasFisik || 0)}
                          className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                        />
                      </div>
                      <div>
                        <label htmlFor="ho-tunai" className="block text-xs font-semibold text-slate-700 mb-1">
                          Data Transaksi Tunai (Rp) *
                        </label>
                        <input
                          id="ho-tunai"
                          type="number"
                          min={0}
                          required
                          disabled={readOnly}
                          value={handoverTunaiInput}
                          onChange={(e) => setHandoverTunaiInput(e.target.value)}
                          placeholder={String(activeShiftWindow.tunai || 0)}
                          className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                        />
                      </div>
                      <div>
                        <label htmlFor="ho-qris" className="block text-xs font-semibold text-slate-700 mb-1">
                          Data Transaksi QRIS (Rp) *
                        </label>
                        <input
                          id="ho-qris"
                          type="number"
                          min={0}
                          required
                          disabled={readOnly}
                          value={handoverQrisInput}
                          onChange={(e) => setHandoverQrisInput(e.target.value)}
                          placeholder="0"
                          className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label htmlFor="ho-tf" className="block text-xs font-semibold text-slate-700 mb-1">
                          Data Transaksi Transfer Bank (Rp) *
                        </label>
                        <input
                          id="ho-tf"
                          type="number"
                          min={0}
                          required
                          disabled={readOnly}
                          value={handoverTransferInput}
                          onChange={(e) => setHandoverTransferInput(e.target.value)}
                          placeholder="0"
                          className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                        />
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
                      <div>
                        <span className="text-[11px] text-slate-500 block">Target Laci Sistem</span>
                        <span className="font-bold text-slate-900">{formatRp(activeShiftWindow.targetKasFisik)}</span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-500 block">Uang Fisik Diisi</span>
                        <span className="font-bold text-slate-900">{fisikInput !== '' ? formatRp(Math.max(0, safeNum(fisikInput, 0))) : '-'}</span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-500 block">Total Non-Tunai</span>
                        <span className="font-bold text-slate-900">
                          {formatRp(Math.max(0, safeNum(handoverQrisInput, 0)) + Math.max(0, safeNum(handoverTransferInput, 0)))}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-500 block">Total Omset Pagi</span>
                        <span className="font-bold text-emerald-700">
                          {formatRp(
                            Math.max(0, safeNum(handoverTunaiInput, 0)) +
                              Math.max(0, safeNum(handoverQrisInput, 0)) +
                              Math.max(0, safeNum(handoverTransferInput, 0))
                          )}
                        </span>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="ho-catatan" className="block text-xs font-semibold text-slate-700 mb-1">
                        Catatan-Catatan untuk Shift Berikutnya (Hari yang Sama)
                      </label>
                      <textarea
                        id="ho-catatan"
                        rows={3}
                        disabled={readOnly}
                        value={closeCatatanPenting}
                        onChange={(e) => setCloseCatatanPenting(e.target.value)}
                        placeholder="Contoh: kembalian Rp5.000 mulai menipis, pesanan galon datang jam 14.00, titipan pelanggan..."
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:bg-white"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={readOnly}
                      className="w-full min-h-[46px] rounded-xl bg-slate-900 px-4 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-45 inline-flex items-center justify-center gap-2 transition-colors"
                    >
                      <StopCircle className="w-4 h-4" />
                      Simpan Serah Terima Shift Pagi
                    </button>
                  </div>
                </form>
              ) : (
                <form
                  onSubmit={handleSubmitCloseShift}
                  className="rounded-2xl border border-slate-200 bg-white overflow-hidden"
                >
                  <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Berita Acara Close Shift Lengkap (Shift Siang / 17:00 WIB)
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Menghitung {activeShiftWindow.txCount} transaksi sejak{' '}
                        {formatDateTimeID(activeShiftWindow.startIso)}. Seluruh foto otomatis diunggah privat ke Google Drive.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCloseFormModeOverride('handover')}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                    >
                      Mode Serah Terima Shift Pagi (Manual)
                    </button>
                  </div>

                  <div className="p-4 sm:p-5 space-y-5">
                    {todayMorningHandover && (
                      <div className="rounded-xl border border-blue-200/80 bg-blue-50/70 p-3.5 text-xs space-y-1.5">
                        <p className="font-bold text-blue-950">
                          Serah Terima Shift Pagi Hari Ini (oleh {todayMorningHandover.cashier})
                        </p>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 tabular-nums text-[11px]">
                          <div>
                            <span className="text-blue-700 block">Uang Fisik Laci</span>
                            <strong className="text-blue-950">{formatRp(todayMorningHandover.fisik)}</strong>
                          </div>
                          <div>
                            <span className="text-blue-700 block">Tunai</span>
                            <strong className="text-blue-950">{formatRp(todayMorningHandover.tunai)}</strong>
                          </div>
                          <div>
                            <span className="text-blue-700 block">QRIS</span>
                            <strong className="text-blue-950">{formatRp(todayMorningHandover.totalQrisStruk ?? 0)}</strong>
                          </div>
                          <div>
                            <span className="text-blue-700 block">Transfer Bank</span>
                            <strong className="text-blue-950">{formatRp(todayMorningHandover.nominalTransfer ?? 0)}</strong>
                          </div>
                        </div>
                        {todayMorningHandover.catatanPenting && (
                          <p className="text-blue-900 whitespace-pre-wrap leading-relaxed pt-1 border-t border-blue-200/70">
                            <strong>Catatan:</strong> {todayMorningHandover.catatanPenting}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Catatan Penting dari Open Shift Saat Ini */}
                    {activeShift && (
                      <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-3.5 text-xs space-y-1">
                        <p className="font-bold text-emerald-900">
                          Catatan Penting Open Shift (oleh {activeShift.openedBy})
                        </p>
                        <p className="text-emerald-950 whitespace-pre-wrap leading-relaxed">
                          {openShiftHandoverNote || 'Tidak ada catatan penting saat Open Shift.'}
                        </p>
                        <p className="text-[11px] text-emerald-800 tabular-nums">
                          Dibuka {formatDateTimeID(activeShift.openedAt)} · Modal awal {formatRp(activeShift.modalAwal)}
                        </p>
                      </div>
                    )}

                    {/* Running KPIs */}
                    <div className="rounded-xl border border-slate-200 overflow-hidden grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0 divide-slate-100 bg-slate-50/60">
                      <div className="p-3">
                        <p className="text-[11px] font-medium text-slate-500">Modal Awal</p>
                        <p className="mt-0.5 text-sm font-bold tabular-nums text-slate-900">
                          {formatRp(activeShiftWindow.modalAwal)}
                        </p>
                      </div>
                      <div className="p-3">
                        <p className="text-[11px] font-medium text-slate-500">Tunai POS</p>
                        <p className="mt-0.5 text-sm font-bold tabular-nums text-slate-900">
                          {formatRp(activeShiftWindow.tunai)}
                        </p>
                      </div>
                      <div className="p-3">
                        <p className="text-[11px] font-medium text-slate-500">QRIS / Transfer</p>
                        <p className="mt-0.5 text-sm font-bold tabular-nums text-slate-900">
                          {formatRp(activeShiftWindow.nonTunai)}
                        </p>
                      </div>
                      <div className="p-3 bg-emerald-50/70">
                        <p className="text-[11px] font-medium text-emerald-700">Target Kas Laci</p>
                        <p className="mt-0.5 text-sm font-bold tabular-nums text-emerald-800">
                          {formatRp(activeShiftWindow.targetKasFisik)}
                        </p>
                      </div>
                    </div>

                    {/* 1. Data Diri Petugas Close Shift */}
                    <div className="space-y-3 pt-3 border-t border-slate-100">
                      <h4 className="text-xs font-bold text-slate-800">
                        1. Data Diri Petugas Close Shift
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="close-by" className="block text-xs font-semibold text-slate-700 mb-1">
                            Nama yang Close Shift *
                          </label>
                          <input
                            id="close-by"
                            type="text"
                            required
                            disabled={readOnly}
                            value={closeBy}
                            onChange={(e) => setCloseBy(e.target.value)}
                            placeholder="Nama lengkap petugas"
                            className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                          />
                        </div>
                        <div>
                          <label htmlFor="shift-fisik" className="block text-xs font-semibold text-slate-700 mb-1">
                            Uang Fisik di Laci / Brankas (Rp)
                          </label>
                          <input
                            id="shift-fisik"
                            type="number"
                            min={0}
                            disabled={readOnly}
                            value={fisikInput}
                            onChange={(e) => setFisikInput(e.target.value)}
                            placeholder={String(activeShiftWindow.targetKasFisik)}
                            className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                          />
                        </div>
                      </div>
                      <p
                        className={`text-xs font-semibold tabular-nums ${
                          diffPreview === 0 ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        Selisih kas laci vs target: {diffPreview > 0 ? '+' : ''}
                        {formatRp(diffPreview)}
                      </p>
                      <div className="space-y-2 pt-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-700">
                            Foto Selfie Petugas Close Shift (Kamera Watermark GPS) *
                          </span>
                          <span className="text-[11px] text-slate-500">
                            Auto-sync Drive & Sheets
                          </span>
                        </div>
                        <LiveGpsCamera
                          value={closeSelfiePhoto}
                          onCapture={(res) => setCloseSelfiePhoto(res.photo)}
                          noteText={`Close Shift · ${closeBy.trim() || 'Petugas'}`}
                          badgeText="Close Shift Selfie GPS"
                          filePrefix={`close_shift_${closeBy.trim() || 'petugas'}`}
                          initialFacingMode="user"
                          compact
                          readOnly={readOnly}
                          onNotify={onNotify}
                        />
                      </div>
                    </div>

                    {/* 2. Foto Struk Close Shift & Nilai Close Shift */}
                    <div className="space-y-3 pt-3 border-t border-slate-100">
                      <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <Receipt className="w-3.5 h-3.5 text-red-700" />
                        <span>2. Struk Close Shift & Nilainya *</span>
                        <span className="text-xs font-semibold text-blue-700">
                          · OCR Aktif
                        </span>
                      </h4>
                      <div>
                        <label htmlFor="nilai-struk" className="block text-xs font-semibold text-slate-700 mb-1">
                          Nilai dari Struk Close Shift (Rp) *
                        </label>
                        <input
                          id="nilai-struk"
                          type="number"
                          min={0}
                          required
                          disabled={readOnly}
                          value={nilaiStrukInput}
                          onChange={(e) => setNilaiStrukInput(e.target.value)}
                          placeholder={String(activeShiftWindow.totalOmzet || 0)}
                          className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label htmlFor="struk-total-kas" className="block text-xs font-semibold text-slate-700 mb-1">
                            Total Kas (Rp)
                          </label>
                          <input
                            id="struk-total-kas"
                            type="number"
                            min={0}
                            disabled={readOnly}
                            value={totalKasInput}
                            onChange={(e) => setTotalKasInput(e.target.value)}
                            placeholder={String(activeShiftWindow.tunai || 0)}
                            className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                          />
                        </div>
                        <div>
                          <label htmlFor="struk-total-qris" className="block text-xs font-semibold text-slate-700 mb-1">
                            Total QRIS (Rp)
                          </label>
                          <input
                            id="struk-total-qris"
                            type="number"
                            min={0}
                            disabled={readOnly}
                            value={totalQrisInput}
                            onChange={(e) => setTotalQrisInput(e.target.value)}
                            placeholder={String(activeShiftWindow.nonTunai || 0)}
                            className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                          />
                        </div>
                        <div>
                          <label htmlFor="struk-total-omset" className="block text-xs font-semibold text-slate-700 mb-1">
                            Total Omset (Rp)
                          </label>
                          <input
                            id="struk-total-omset"
                            type="number"
                            min={0}
                            disabled={readOnly}
                            value={totalOmsetInput}
                            onChange={(e) => setTotalOmsetInput(e.target.value)}
                            placeholder={String(activeShiftWindow.totalOmzet || 0)}
                            className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                          />
                        </div>
                      </div>
                    <p className="text-[11px] text-slate-500">
                      Nilai Struk, Total Kas, Total QRIS, dan Total Omset terisi otomatis saat foto struk dipindai OCR (jika tercetak di struk).
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <label
                        className={`flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-dashed border-slate-400 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 ${
                          readOnly ? 'opacity-45 pointer-events-none' : 'cursor-pointer'
                        }`}
                      >
                        <Camera className="w-4 h-4" />
                        {strukPhoto ? 'Ganti Foto Struk' : 'Foto Struk Close Shift'}
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          className="hidden"
                          disabled={readOnly}
                          onChange={(e) =>
                            void handlePhotoUpload(e, setStrukPhoto, 'Foto Struk Close Shift', 'STRUK')
                          }
                        />
                      </label>
                      <label
                        className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 ${
                          readOnly ? 'opacity-45 pointer-events-none' : 'cursor-pointer'
                        }`}
                      >
                        <ImagePlus className="w-4 h-4" />
                        Galeri
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          disabled={readOnly}
                          onChange={(e) =>
                            void handlePhotoUpload(e, setStrukPhoto, 'Foto Struk Close Shift', 'STRUK')
                          }
                        />
                      </label>
                      {strukPhoto && (
                        <button
                          type="button"
                          disabled={readOnly || strukOcrLoading}
                          onClick={() => void runShiftOcr(strukPhoto, 'STRUK', { forceOverwrite: true })}
                          className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50"
                        >
                          {strukOcrLoading ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <ScanText className="w-3.5 h-3.5" />
                          )}
                          Scan OCR
                        </button>
                      )}
                    </div>
                    {strukOcrMessage && (
                      <div
                        className={`rounded-xl border px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
                          strukOcrMessage.tone === 'ok'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : strukOcrMessage.tone === 'warn'
                              ? 'border-amber-200 bg-amber-50 text-amber-800'
                              : 'border-blue-200 bg-blue-50 text-blue-800'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          {strukOcrLoading && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                          <span>{strukOcrMessage.text}</span>
                        </span>
                        {strukOcrMessage.suggestedStruk && (
                          <button
                            type="button"
                            onClick={() => {
                              const s = strukOcrMessage.suggestedStruk;
                              if (!s) return;
                              if (s.nilaiStruk !== undefined) setNilaiStrukInput(String(s.nilaiStruk));
                              if (s.totalKas !== undefined) setTotalKasInput(String(s.totalKas));
                              if (s.totalQris !== undefined) setTotalQrisInput(String(s.totalQris));
                              if (s.totalOmset !== undefined) setTotalOmsetInput(String(s.totalOmset));
                              setStrukOcrMessage({
                                text: 'Seluruh angka yang terbaca dari OCR telah diterapkan.',
                                tone: 'ok',
                              });
                            }}
                            className="rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-800 shrink-0"
                          >
                            Terapkan Semua
                          </button>
                        )}
                      </div>
                    )}
                    {strukPhoto && (
                      <img
                        src={strukPhoto}
                        alt="Pratinjau Struk Close Shift"
                        className="w-full max-h-56 object-contain rounded-xl border border-slate-200 bg-slate-50"
                      />
                    )}
                  </div>

                  {/* 3. Foto Token Listrik (Kamera Live Watermark GPS) + Sisa Token */}
                  <div className="space-y-3 pt-3 border-t border-slate-100">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5 text-amber-600" />
                        <span>3. Token Listrik (Kamera GPS) & Sisa Token *</span>
                        <span className="text-xs font-semibold text-blue-700">
                          · OCR Aktif
                        </span>
                      </h4>
                      {tokenPhoto && (
                        <button
                          type="button"
                          disabled={readOnly || tokenOcrLoading}
                          onClick={() => void runShiftOcr(tokenPhoto, 'TOKEN', { forceOverwrite: true })}
                          className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50"
                        >
                          {tokenOcrLoading ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <ScanText className="w-3 h-3" />
                          )}
                          Scan OCR Ulang
                        </button>
                      )}
                    </div>
                    <div>
                      <label htmlFor="sisa-token" className="block text-xs font-semibold text-slate-700 mb-1">
                        Sisa Token Listrik (kWh) *
                      </label>
                      <input
                        id="sisa-token"
                        type="text"
                        required
                        disabled={readOnly}
                        value={sisaTokenListrik}
                        onChange={(e) => setSisaTokenListrik(e.target.value)}
                        placeholder="Contoh: 42.5 kWh (terisi otomatis saat difoto)"
                        className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                      />
                    </div>
                    {tokenOcrMessage && (
                      <div
                        className={`rounded-xl border px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
                          tokenOcrMessage.tone === 'ok'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : tokenOcrMessage.tone === 'warn'
                              ? 'border-amber-200 bg-amber-50 text-amber-800'
                              : 'border-blue-200 bg-blue-50 text-blue-800'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          {tokenOcrLoading && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                          <span>{tokenOcrMessage.text}</span>
                        </span>
                        {tokenOcrMessage.suggestedValue && (
                          <button
                            type="button"
                            onClick={() => {
                              setSisaTokenListrik(tokenOcrMessage.suggestedValue || '');
                              setTokenOcrMessage({
                                text: `Sisa token ${tokenOcrMessage.suggestedValue} diterapkan dari OCR.`,
                                tone: 'ok',
                              });
                            }}
                            className="rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-800 shrink-0"
                          >
                            Gunakan {tokenOcrMessage.suggestedValue}
                          </button>
                        )}
                      </div>
                    )}
                    <LiveGpsCamera
                      value={tokenPhoto}
                      onCapture={(res) => {
                        setTokenPhoto(res.photo);
                        void runShiftOcr(res.photo, 'TOKEN');
                      }}
                      noteText={`Token Listrik · Sisa ${sisaTokenListrik.trim() || '-'} · ${closeBy.trim() || 'Petugas'}`}
                      badgeText="Token Listrik GPS"
                      filePrefix="close_shift_token"
                      compact
                      readOnly={readOnly}
                      onNotify={onNotify}
                    />
                    <div className="rounded-xl border border-amber-200/80 bg-amber-50/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-amber-950">
                          Isi G-Form Token Listrik dari Foto di Aplikasi
                        </p>
                        <p className="text-[11px] text-amber-800">
                          {safeTokenListrikFormUrl
                            ? tokenPhoto
                              ? 'Foto token siap — unduh jika perlu, lalu isi G-Form Token Listrik.'
                              : 'Ambil foto token di atas terlebih dahulu, lalu buka G-Form Token Listrik.'
                            : 'Link G-Form Token Listrik belum diatur oleh Admin.'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {tokenPhoto && (
                          <a
                            href={tokenPhoto}
                            download="foto_token_listrik.jpg"
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100/60"
                          >
                            <Download className="w-3 h-3" />
                            Unduh Foto
                          </a>
                        )}
                        {safeTokenListrikFormUrl && (
                          <>
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await copyToClipboard(safeTokenListrikFormUrl);
                                onNotify(ok ? 'Link G-Form Token Listrik disalin.' : 'Gagal menyalin link.', ok ? 'success' : 'error');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Copy className="w-3 h-3" />
                              Salin
                            </button>
                            <a
                              href={safeTokenListrikFormUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700"
                            >
                              <ExternalLink className="w-3 h-3" />
                              Buka G-Form Token
                            </a>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 4. Foto CCTV Terakhir (Kamera Live Watermark GPS) */}
                  <div className="space-y-2.5 pt-3 border-t border-slate-100">
                    <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <Video className="w-3.5 h-3.5 text-slate-700" />
                      4. Foto CCTV Terakhir (Kamera Watermark GPS) *
                    </h4>
                    <LiveGpsCamera
                      value={cctvPhoto}
                      onCapture={(res) => setCctvPhoto(res.photo)}
                      noteText={`CCTV Terakhir Close Shift · ${closeBy.trim() || 'Petugas'}`}
                      badgeText="CCTV GPS Camera"
                      filePrefix="close_shift_cctv"
                      compact
                      readOnly={readOnly}
                      onNotify={onNotify}
                    />
                  </div>

                  {/* 5. Bukti Transfer (Kamera OCR & Pencocokan Transaksi Hari Ini) */}
                  <div className="space-y-3 pt-3 border-t border-slate-100">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5 text-blue-700" />
                        <span>5. Bukti Transfer &amp; Pencocokan Hari Ini *</span>
                        <span className="text-xs font-semibold text-blue-700">
                          · OCR Aktif
                        </span>
                      </h4>
                      {transferPhoto && (
                        <button
                          type="button"
                          disabled={readOnly || transferOcrLoading}
                          onClick={() =>
                            void runTransferShiftOcr(transferPhoto, { forceOverwrite: true })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50"
                        >
                          {transferOcrLoading ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <ScanText className="w-3 h-3" />
                          )}
                          Scan OCR Ulang
                        </button>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="number"
                        min={0}
                        required
                        disabled={readOnly}
                        value={nominalTransferInput}
                        onChange={(e) => setNominalTransferInput(e.target.value)}
                        placeholder="Nominal transfer (Rp) — otomatis terisi saat difoto"
                        className="flex-1 min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={readOnly || nilaiStrukInput === ''}
                          onClick={() => setNominalTransferInput(String(nilaiStrukVal))}
                          className="min-h-[42px] rounded-xl border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-45 whitespace-nowrap"
                        >
                          Samakan Struk
                        </button>
                        <button
                          type="button"
                          disabled={readOnly || dailySummary.allTransactionsTotal <= 0}
                          onClick={() =>
                            setNominalTransferInput(String(dailySummary.allTransactionsTotal))
                          }
                          className="min-h-[42px] rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-45 whitespace-nowrap"
                        >
                          Samakan Hari Ini
                        </button>
                      </div>
                    </div>

                    {transferOcrMessage && (
                      <div
                        className={`rounded-xl border px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
                          transferOcrMessage.tone === 'ok'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : transferOcrMessage.tone === 'warn'
                              ? 'border-amber-200 bg-amber-50 text-amber-800'
                              : 'border-blue-200 bg-blue-50 text-blue-800'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          {transferOcrLoading && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          )}
                          <span>{transferOcrMessage.text}</span>
                        </span>
                        {transferOcrMessage.suggestedNominal !== undefined && (
                          <button
                            type="button"
                            onClick={() => {
                              setNominalTransferInput(String(transferOcrMessage.suggestedNominal));
                              setTransferOcrMessage({
                                text: `Nominal ${formatRp(transferOcrMessage.suggestedNominal)} diterapkan dari OCR.`,
                                tone: 'ok',
                              });
                            }}
                            className="rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-800 shrink-0"
                          >
                            Gunakan {formatRp(transferOcrMessage.suggestedNominal)}
                          </button>
                        )}
                      </div>
                    )}

                    {/* Indikator Pencocokan Otomatis Bukti TF vs Seluruh Transaksi Hari Ini & Struk */}
                    <div
                      className={`rounded-xl border p-3 space-y-2 text-xs ${
                        !hasNominalTransfer
                          ? 'border-slate-200 bg-slate-50/70 text-slate-700'
                          : isTransferAnyMatch
                            ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                            : 'border-red-200 bg-red-50/70 text-red-950'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold flex items-center gap-1.5">
                          {!hasNominalTransfer ? (
                            <span>Pencocokan Bukti TF vs Seluruh Transaksi Hari Ini (WIB)</span>
                          ) : isTransferAnyMatch ? (
                            <>
                              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                              <span className="text-emerald-800">
                                COCOK DENGAN NILAI TRANSAKSI HARI INI
                              </span>
                            </>
                          ) : (
                            <>
                              <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
                              <span className="text-red-800">
                                TIDAK COCOK / ADA SELISIH DENGAN TRANSAKSI HARI INI
                              </span>
                            </>
                          )}
                        </span>
                        {hasNominalTransfer && (
                          <span className="font-bold tabular-nums">
                            TF: {formatRp(nominalTransferVal)}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 border-t border-slate-200/70 text-[11px] tabular-nums">
                        <div>
                          <p className="text-slate-500">
                            Seluruh Transaksi Hari Ini ({dailySummary.allTransactionsCount} trx)
                          </p>
                          <p className="font-bold text-slate-900">
                            {formatRp(dailySummary.allTransactionsTotal)}
                          </p>
                          {hasNominalTransfer && (
                            <p
                              className={`font-semibold ${
                                transferMatchesAllDaily ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {transferMatchesAllDaily
                                ? 'Cocok 100%'
                                : `Selisih ${transferDiffDaily > 0 ? '+' : ''}${formatRp(transferDiffDaily)}`}
                            </p>
                          )}
                        </div>
                        <div>
                          <p className="text-slate-500">
                            Total POS Hari Ini ({dailySummary.posCount} trx)
                          </p>
                          <p className="font-bold text-slate-900">
                            {formatRp(dailySummary.posTotal)}
                          </p>
                          {hasNominalTransfer && (
                            <p
                              className={`font-semibold ${
                                transferMatchesPosDaily ? 'text-emerald-700' : 'text-slate-600'
                              }`}
                            >
                              {transferMatchesPosDaily
                                ? 'Cocok 100%'
                                : `Selisih ${transferDiffPosDaily > 0 ? '+' : ''}${formatRp(transferDiffPosDaily)}`}
                            </p>
                          )}
                        </div>
                        <div>
                          <p className="text-slate-500">Nilai Struk Close Shift</p>
                          <p className="font-bold text-slate-900">
                            {nilaiStrukInput !== '' ? formatRp(nilaiStrukVal) : '-'}
                          </p>
                          {nilaiStrukInput !== '' && hasNominalTransfer && (
                            <p
                              className={`font-semibold ${
                                transferMatchesStruk ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {transferMatchesStruk
                                ? 'Cocok 100%'
                                : `Selisih ${transferDiff > 0 ? '+' : ''}${formatRp(transferDiff)}`}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>

                    <LiveGpsCamera
                      value={transferPhoto}
                      onCapture={(res) => {
                        setTransferPhoto(res.photo);
                        void runTransferShiftOcr(res.photo);
                      }}
                      noteText={`Bukti Transfer · ${formatRp(nominalTransferVal)} · ${closeBy.trim() || 'Petugas'}`}
                      badgeText="Bukti Transfer GPS"
                      filePrefix="close_shift_transfer"
                      compact
                      readOnly={readOnly}
                      onNotify={onNotify}
                    />

                    <div className="rounded-xl border border-blue-200/80 bg-blue-50/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-blue-950">
                          Isi G-Form Transfer ke APN dari Foto Bukti Transfer
                        </p>
                        <p className="text-[11px] text-blue-800">
                          {safeTransferApnFormUrl
                            ? transferPhoto
                              ? 'Foto bukti transfer siap — unduh jika perlu, lalu isi G-Form Transfer ke APN.'
                              : 'Unggah / foto bukti transfer terlebih dahulu, lalu buka G-Form Transfer ke APN.'
                            : 'Link G-Form Transfer ke APN belum diatur oleh Admin.'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {transferPhoto && (
                          <a
                            href={transferPhoto}
                            download="foto_bukti_transfer_apn.jpg"
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-blue-900 hover:bg-blue-100/60"
                          >
                            <Download className="w-3 h-3" />
                            Unduh Foto
                          </a>
                        )}
                        {safeTransferApnFormUrl && (
                          <>
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await copyToClipboard(safeTransferApnFormUrl);
                                onNotify(ok ? 'Link G-Form Transfer APN disalin.' : 'Gagal menyalin link.', ok ? 'success' : 'error');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Copy className="w-3 h-3" />
                              Salin
                            </button>
                            <a
                              href={safeTransferApnFormUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-blue-800"
                            >
                              <ExternalLink className="w-3 h-3" />
                              Buka G-Form APN
                            </a>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 6. Catatan Penting + Alasan / Selisih + Google Form reminder */}
                  <div className="space-y-3 pt-3 border-t border-slate-100">
                    <h4 className="text-xs font-bold text-slate-800">
                      6. Catatan Shift & Verifikasi Akhir
                    </h4>
                    <div>
                      <label htmlFor="shift-catatan-penting" className="block text-xs font-semibold text-slate-700 mb-1">
                        Catatan Penting Close Shift (tampil saat Open Shift berikutnya & Dashboard)
                      </label>
                      <textarea
                        id="shift-catatan-penting"
                        rows={3}
                        disabled={readOnly}
                        value={closeCatatanPenting}
                        onChange={(e) => setCloseCatatanPenting(e.target.value)}
                        placeholder="Contoh: stok galon menipis, chiller bunyi, kembalian 5rb habis, ada titipan barang pelanggan"
                        className="w-full rounded-xl border border-amber-200 bg-amber-50/40 px-3 py-2.5 text-sm resize-y focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-200 focus:border-amber-500"
                      />
                    </div>
                    <div>
                      <label htmlFor="shift-alasan" className="block text-xs font-semibold text-slate-700 mb-1">
                        Catatan / Alasan Selisih (jika ada)
                      </label>
                      <input
                        id="shift-alasan"
                        type="text"
                        disabled={readOnly}
                        value={alasan}
                        onChange={(e) => setAlasan(e.target.value)}
                        placeholder="Contoh: semua cocok / kembalian kurang"
                        className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                      />
                    </div>
                    {(safeGoogleFormUrl || safeTokenListrikFormUrl || safeTransferApnFormUrl) && (
                      <div className="rounded-xl border border-blue-200/80 bg-blue-50/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-blue-900 font-medium">
                          Pastikan seluruh Google Form Close Shift sudah diisi dari foto input aplikasi:
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {safeTokenListrikFormUrl && (
                            <a
                              href={safeTokenListrikFormUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700"
                            >
                              <ExternalLink className="w-3 h-3" />
                              Token Listrik
                            </a>
                          )}
                          {safeTransferApnFormUrl && (
                            <a
                              href={safeTransferApnFormUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-blue-800"
                            >
                              <ExternalLink className="w-3 h-3" />
                              Transfer APN
                            </a>
                          )}
                          {safeGoogleFormUrl && (
                            <a
                              href={safeGoogleFormUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800"
                            >
                              <ExternalLink className="w-3 h-3" />
                              Laporan Shift
                            </a>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <button
                      type="submit"
                      disabled={readOnly}
                      className="w-full min-h-[46px] rounded-xl bg-red-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-800 disabled:opacity-45 transition-colors"
                    >
                      Simpan, Tutup Shift & Keluar Akun
                    </button>
                    <p className="text-[11px] text-slate-500 text-center">
                      Setelah Close Shift disimpan, laporan ditampilkan terlebih dahulu lalu akun perangkat ini otomatis keluar.
                    </p>
                  </div>
                  </div>
                </form>
              )}
            </div>

            {/* RIGHT: Riwayat Tutup Shift */}
            <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Riwayat Close Shift</h3>
                <span className="text-xs text-slate-500 tabular-nums">{shifts.length} laporan</span>
              </div>
              <div className="divide-y divide-slate-100 max-h-[820px] overflow-y-auto clean-scroll">
                {shifts.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-500">Belum ada laporan Close Shift.</p>
                ) : (
                  shifts.map((sh) => {
                    const isHandover = sh.closeType === 'handover';
                    return (
                    <div key={sh.id} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-mono text-xs font-bold text-slate-900">{sh.id}</p>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                isHandover
                                  ? 'bg-blue-50 text-blue-800 border border-blue-200'
                                  : 'bg-slate-100 text-slate-700 border border-slate-200'
                              }`}
                            >
                              {isHandover ? 'Serah Terima Pagi' : 'Close Shift 17:00'}
                            </span>
                          </div>
                          <p className="text-xs font-semibold text-slate-800 mt-0.5 truncate">
                            {isHandover ? 'Serah terima oleh' : 'Close oleh'}: {sh.cashier}
                          </p>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            {formatDateTimeID(sh.date)} · {sh.txCount} trx
                            {typeof sh.activityCount === 'number' ? ` · ${sh.activityCount} aktivitas` : ''}
                          </p>
                        </div>
                        <span className={`text-xs font-semibold shrink-0 ${sh.syncStatus === 'synced' ? 'text-emerald-700' : 'text-amber-700'}`}>
                          {sh.syncStatus === 'synced' ? 'Tersinkron' : 'Pending'}
                        </span>
                      </div>

                      {isHandover ? (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] bg-blue-50/50 rounded-xl p-3 border border-blue-100">
                          <div>
                            <span className="text-slate-500 block">Uang Fisik Laci</span>
                            <span className="font-bold text-slate-900 tabular-nums">{formatRp(sh.fisik ?? 0)}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">Tunai</span>
                            <span className="font-bold text-slate-900 tabular-nums">{formatRp(sh.tunai ?? 0)}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">QRIS</span>
                            <span className="font-bold text-slate-900 tabular-nums">{formatRp(sh.totalQrisStruk ?? 0)}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">Transfer Bank</span>
                            <span className="font-bold text-slate-900 tabular-nums">{formatRp(sh.nominalTransfer ?? 0)}</span>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] bg-slate-50/80 rounded-xl p-3 border border-slate-100">
                            <div>
                              <span className="text-slate-500 block">Nilai Struk</span>
                              <span className="font-bold text-slate-900 tabular-nums">
                                {formatRp(sh.nilaiStrukCloseShift ?? 0)}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Total Kas</span>
                              <span className="font-bold text-slate-900 tabular-nums">
                                {formatRp(sh.totalKasStruk ?? 0)}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Total QRIS</span>
                              <span className="font-bold text-slate-900 tabular-nums">
                                {formatRp(sh.totalQrisStruk ?? 0)}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Total Omset</span>
                              <span className="font-bold text-emerald-700 tabular-nums">
                                {formatRp(sh.totalOmsetStruk ?? 0)}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Bukti Transfer</span>
                              <span className="font-bold text-slate-900 tabular-nums">
                                {formatRp(sh.nominalTransfer ?? 0)}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Sisa Token</span>
                              <span className="font-bold text-slate-900 tabular-nums">
                                {sh.sisaTokenListrik || '-'}
                              </span>
                            </div>
                            <div className="col-span-2 sm:col-span-3 pt-1.5 border-t border-slate-200/70 flex items-center justify-between">
                              <span className="text-slate-500">Selisih Kas Laci</span>
                              <span
                                className={`font-bold tabular-nums ${
                                  sh.diff === 0 ? 'text-emerald-700' : 'text-amber-700'
                                }`}
                              >
                                {formatRp(sh.diff)}
                              </span>
                            </div>
                          </div>

                          <div className="grid grid-cols-5 gap-1.5">
                            {renderThumbOrDrive(sh.closeSelfiePhoto, sh.closeSelfieDriveUrl, 'Selfie', `Selfie_${sh.id}`)}
                            {renderThumbOrDrive(sh.strukPhoto, sh.strukDriveUrl, 'Struk', `Struk_${sh.id}`)}
                            {renderThumbOrDrive(sh.tokenListrikPhoto, sh.tokenDriveUrl, 'Token', `Token_${sh.id}`)}
                            {renderThumbOrDrive(sh.cctvPhoto, sh.cctvDriveUrl, 'CCTV', `CCTV_${sh.id}`)}
                            {renderThumbOrDrive(sh.buktiTransferPhoto, sh.transferDriveUrl, 'Transfer', `Transfer_${sh.id}`)}
                          </div>
                        </>
                      )}

                      {sh.catatanPenting && (
                        <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-950">
                          <span className="font-bold text-amber-900">Catatan Penting: </span>
                          <span className="whitespace-pre-wrap">{sh.catatanPenting}</span>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span className="truncate flex-1 min-w-0">Catatan: {sh.alasan}</span>
                        {!isHandover && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {isAdmin && onShareWaCloseShiftAttendance && (
                            <button
                              type="button"
                              disabled={sharingWaShiftAttId === sh.id}
                              onClick={() => {
                                setSharingWaShiftAttId(sh.id);
                                void Promise.resolve(onShareWaCloseShiftAttendance(sh)).finally(() => {
                                  setSharingWaShiftAttId((prev) => (prev === sh.id ? null : prev));
                                });
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50 whitespace-nowrap"
                              title={`Bagikan absensi foto close shift ${sh.cashier} ke WhatsApp`}
                            >
                              {sharingWaShiftAttId === sh.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Share2 className="w-3 h-3" />
                              )}
                              WA Absensi
                            </button>
                          )}
                          {isAdmin && onOpenWaCloseShiftAttendance && (
                            <button
                              type="button"
                              onClick={() => onOpenWaCloseShiftAttendance(sh)}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-bold text-sky-800 hover:bg-sky-50 whitespace-nowrap"
                              title={`Lihat/kirim laporan Telegram absensi close shift ${sh.cashier}`}
                            >
                              <MessageCircle className="w-3 h-3" />
                              TG Absensi
                            </button>
                          )}
                          {onShareWaShiftReport && (
                            <button
                              type="button"
                              disabled={sharingWaShiftId === sh.id}
                              onClick={() => {
                                setSharingWaShiftId(sh.id);
                                void Promise.resolve(onShareWaShiftReport(sh)).finally(() => {
                                  setSharingWaShiftId((prev) => (prev === sh.id ? null : prev));
                                });
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap"
                              title={`Bagikan laporan Close Shift ${sh.id} ke WhatsApp`}
                            >
                              {sharingWaShiftId === sh.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Share2 className="w-3 h-3" />
                              )}
                              Bagikan WA
                            </button>
                          )}
                          {onOpenWaShiftReport && (
                            <button
                              type="button"
                              onClick={() => onOpenWaShiftReport(sh)}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-800 hover:bg-sky-100 whitespace-nowrap"
                            >
                              <MessageCircle className="w-3 h-3" />
                              Laporan Telegram
                            </button>
                          )}
                          {sh.googleFormUrl && isSafeHttpUrl(sh.googleFormUrl) && (
                            <a
                              href={sh.googleFormUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-blue-700 font-semibold hover:underline shrink-0"
                            >
                              <ExternalLink className="w-3 h-3" />
                              GForm
                            </a>
                          )}
                        </div>
                        )}
                      </div>
                    </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Live Activity Feed — Khusus Admin */}
          {isAdmin && (
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
                  <Activity className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 truncate">
                    {activityScope === 'all'
                      ? 'Semua Aktivitas Pengguna (Live)'
                      : 'Aktivitas Shift Saat Ini (Live)'}
                  </h3>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {displayedActivities.length} aktivitas tercatat{' '}
                    {activityScope === 'all' ? 'dari seluruh shift & pengguna' : 'sejak login / awal shift'} ·{' '}
                    <span className={currentShiftPendingCount > 0 ? 'text-amber-700 font-semibold' : 'text-emerald-700 font-semibold'}>
                      {currentShiftPendingCount > 0
                        ? `${currentShiftPendingCount} menunggu sinkron`
                        : 'semua tersinkron'}
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-xl bg-slate-200/70 p-1 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setActivityScope('shift')}
                    className={`rounded-lg px-2.5 py-1 transition-all ${
                      activityScope === 'shift'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Shift Berjalan ({currentShiftActivities.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivityScope('all')}
                    className={`rounded-lg px-2.5 py-1 transition-all ${
                      activityScope === 'all'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Semua Live ({auditLogs.length})
                  </button>
                </div>

                <button
                  type="button"
                  disabled={syncing}
                  onClick={onQuickSync}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                >
                  <CloudUpload className="w-3.5 h-3.5" />
                  {syncing ? 'Menyinkron...' : 'Sinkron ke Spreadsheet'}
                </button>
              </div>
            </div>

            <div className="px-4 py-2.5 sm:px-5 border-b border-slate-100 bg-slate-50/50">
              <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-slate-200/70 p-1">
                {(
                  [
                    { id: 'semua', label: 'Semua' },
                    { id: 'pos', label: 'POS' },
                    { id: 'subsidi', label: 'Subsidi' },
                    { id: 'gudang', label: 'Gudang' },
                    { id: 'sarpras', label: 'Sarpras' },
                    { id: 'absensi', label: 'Absensi' },
                    { id: 'shift', label: 'Shift / Login' },
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setActivityFilter(chip.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all whitespace-nowrap ${
                      activityFilter === chip.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-slate-100 max-h-[380px] overflow-y-auto clean-scroll">
              {filteredShiftActivities.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">
                  Belum ada aktivitas pada filter ini untuk shift berjalan.
                </p>
              ) : (
                filteredShiftActivities.map((a) => (
                  <div key={a.id} className="px-4 py-3 sm:px-5 flex items-start justify-between gap-3 hover:bg-slate-50/60">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-xs font-bold text-slate-900">{a.action}</span>
                        <span className="font-mono text-[11px] text-slate-500">{a.refId}</span>
                        {a.shiftLabel && (
                          <span className="text-[11px] font-semibold text-blue-700">
                            · {a.shiftLabel}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-700 break-words">{a.detail}</p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {formatDateTimeID(a.date)} ·{' '}
                        <strong className="text-slate-700">{a.userName || a.role}</strong>
                        {a.userPosition ? ` (${a.userPosition})` : ''}
                        {a.loginId ? ` · Login ${a.loginId}` : ''}
                      </p>
                    </div>
                    <span className={`text-xs font-semibold shrink-0 ${a.syncStatus === 'synced' ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {a.syncStatus === 'synced' ? 'Tersinkron' : 'Pending'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
          )}
        </div>
      )}

      {effectiveSubTab === 'kas' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Kas Retail (POS)</p>
              <p className="mt-1 text-xl font-bold text-emerald-700 tabular-nums">{formatRp(cashBooks.retail)}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Kas Simpan Pinjam</p>
              <p className="mt-1 text-xl font-bold text-blue-700 tabular-nums">{formatRp(cashBooks.simpin)}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Kas Subsidi</p>
              <p className="mt-1 text-xl font-bold text-red-700 tabular-nums">{formatRp(cashBooks.subsidi)}</p>
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900">Mutasi Buku Kas Umum</h3>
            </div>
            <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto clean-scroll">
              {cashLogs.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">Belum ada mutasi kas.</p>
              ) : (
                cashLogs.map((c) => (
                  <div key={c.id} className="px-4 py-3 sm:px-5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        <span className="capitalize text-xs font-semibold text-slate-500 mr-1.5">{c.book} ·</span>
                        {c.note}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                        {formatDateTimeID(c.date)} · Ref {c.refId}
                      </p>
                    </div>
                    <span
                      className={`text-sm font-bold tabular-nums shrink-0 ${
                        c.type === 'Masuk' ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {c.type === 'Masuk' ? '+' : '-'}
                      {formatRp(c.amount)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {effectiveSubTab === 'audit' && isAdmin && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Audit Trail Aktivitas</h3>
            <span className="text-xs text-slate-500 tabular-nums">{auditLogs.length} log</span>
          </div>
          <div className="overflow-x-auto clean-scroll">
            <table className="w-full min-w-[920px] text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Waktu</th>
                  <th className="px-4 py-3 font-semibold">Shift</th>
                  <th className="px-4 py-3 font-semibold">Petugas</th>
                  <th className="px-4 py-3 font-semibold">Login ID</th>
                  <th className="px-4 py-3 font-semibold">Aksi</th>
                  <th className="px-4 py-3 font-semibold">Ref ID</th>
                  <th className="px-4 py-3 font-semibold">Detail</th>
                  <th className="px-4 py-3 font-semibold">Sync</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-2.5 whitespace-nowrap text-slate-600 tabular-nums">{formatDateTimeID(a.date)}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-slate-700">
                      <div className="font-semibold">{a.shiftLabel || '-'}</div>
                      {a.shiftId && <div className="font-mono text-[10px] text-slate-400">{a.shiftId}</div>}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-slate-700">
                      <div className="font-semibold">{a.userName || a.role}</div>
                      <div className="text-[10px] text-slate-500">{a.userPosition || a.role}</div>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {a.loginId || '-'}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">{a.action}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-600 whitespace-nowrap">{a.refId}</td>
                    <td className="px-4 py-2.5 text-slate-700">{a.detail}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            a.syncStatus === 'synced' ? 'bg-emerald-600' : 'bg-amber-500'
                          }`}
                        />
                        <span className={a.syncStatus === 'synced' ? 'text-emerald-700' : 'text-amber-700'}>
                          {a.syncStatus}
                        </span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
