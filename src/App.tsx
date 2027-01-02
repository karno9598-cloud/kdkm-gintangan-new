import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Building2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  CloudUpload,
  Download,
  FileSpreadsheet,
  FolderArchive,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  MapPin,
  Package,
  PlayCircle,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  StopCircle,
  Truck,
  Upload,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type {
  ActiveShift,
  AdminRequest,
  AppState,
  AttendanceRecord,
  CartItem,
  Employee,
  EmployeeScheduleOverride,
  GasConfig,
  GoodsReceipt,
  LoginLog,
  MarketplaceOrder,
  Product,
  RdkkRecipient,
  ReportAiAnalysis,
  ReportArchive,
  ReportExportStatus,
  Role,
  SarprasItem,
  ScheduleDayStatus,
  ScheduleSwapScope,
  ShiftRecord,
  ShiftSettings,
  StockLog,
  SubsidyRecord,
  TabId,
  ToastMessage,
  Transaction,
  VehicleItem,
  VehicleLog,
} from './types';
import {
  DEFAULT_DEMO_TENANT,
  resetTenantConfigToDemo,
  useTenantConfig,
  type TenantConfig,
} from './config/tenant';
import { normalizeMarketplaceRows } from './components/MarketplaceOrdersPanel';
import { createDefaultState, normalizeState } from './lib/defaultData';
import {
  clearTenantData,
  enqueueOutboxItem,
  getDeviceSession,
  getStoredGasConfig,
  getStoredState,
  saveDeviceSession,
  saveStoredGasConfig,
  saveStoredState,
  switchTenant,
} from './lib/idb';
import {
  cleanFileName,
  copyToClipboard,
  formatDateTimeID,
  formatRp,
  genIdempotencyKey,
  getCurrentWIBText,
  maskId,
  nextSarprasCode,
  nextVehicleCode,
  safeNum,
  triggerDownloadBlob,
} from './lib/format';
import {
  checkIpubersQuotaRule,
  checkSubsidyQuotaRule,
  getSubsidyUsageForKK,
} from './lib/subsidyRules';
import type { ComprehensiveReportData, ReportPeriod } from './lib/reports';
import {
  countPendingSync,
  flushOutboxQueue,
  publishCatalogToCloud,
  pullCloudViaProxy,
  pushCloudViaProxy,
} from './lib/gasSync';
import {
  adminForceCloseShift,
  adminForceLogoutAccount,
  buildPendingLivePayload,
  claimAccountSession,
  fetchLivePing,
  fetchLiveState,
  getDeviceLabel,
  getOrCreateDeviceId,
  getOrCreateLiveClientId,
  hasPendingItemsForLive,
  mergeRemoteIntoLocalState,
  normalizeAccountKey,
  publishLiveDelta,
  releaseAccountSession,
  updateLivePresence,
  type LiveConnectionStatus,
  type LiveOnlineUser,
  type LivePublishFlags,
  type LiveServerEnvelope,
  type PublicAccountSession,
} from './lib/liveSync';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import {
  PortalLoginGate,
  type PortalAttendanceReceipt,
  type PortalAttendanceType,
  type PortalLoginPayload,
  type PortalLoginResult,
} from './components/PortalLoginGate';
import {
  computeEmployeeScheduleSwap,
  computeShiftCoverageForDate,
  DEFAULT_WORK_DAYS,
  evaluatePortalAttendanceTiming,
  formatFullDateId,
  formatWorkDaysSummary,
  getWibDateKey,
  MIN_NON_MANAGER_PER_SHIFT,
  normalizeScheduleShift,
  normalizeWorkDays,
  type ScheduleSwapEmployeePatch,
  validateWeeklyWorkDays,
} from './lib/schedule';
import { getPositionPermissions, normalizePortalPosition } from './lib/permissions';
import type { AuthModalMode } from './components/AdminAuthModal';
import { Modal } from './components/Modal';
import type { EmployeeDossierPatch } from './components/EmployeeDossierModal';
import type { WaReportTarget } from './components/WhatsAppReportModal';

const AdminAuthModal = lazy(() =>
  import('./components/AdminAuthModal').then((m) => ({ default: m.AdminAuthModal }))
);
const CloudSyncModal = lazy(() =>
  import('./components/CloudSyncModal').then((m) => ({ default: m.CloudSyncModal }))
);
const LegacyImportModal = lazy(() =>
  import('./components/LegacyImportModal').then((m) => ({ default: m.LegacyImportModal }))
);
const LiveMonitorModal = lazy(() =>
  import('./components/LiveMonitorModal').then((m) => ({ default: m.LiveMonitorModal }))
);
const ReceiptModal = lazy(() =>
  import('./components/ReceiptModal').then((m) => ({ default: m.ReceiptModal }))
);
const PhotoModal = lazy(() =>
  import('./components/PhotoModal').then((m) => ({ default: m.PhotoModal }))
);
const WhatsAppReportModal = lazy(() =>
  import('./components/WhatsAppReportModal').then((m) => ({ default: m.WhatsAppReportModal }))
);

import {
  buildAttendanceWaCaption,
  buildCloseShiftWaCaption,
  buildGoodsReceiptWaCaption,
  buildWaCollageDataUrl,
  countEmployeeWorkDays,
  DEFAULT_WA_BRANCH_LABEL,
  DEFAULT_WA_BRANCH_SLUG,
  DEFAULT_WA_CC_TAGS,
  fetchTelegramStatus,
  findStartDateForWorkDaysCount,
  resolveWaCcTags,
  resolveWaManagerName,
  sendTelegramReport,
  shareToWhatsAppNative,
  type TelegramGatewayStatus,
} from './lib/whatsappReport';
import type {
  AdminRequestSubmitPayload,
  EmployeeScheduleSavePayload,
} from './views/AbsensiView';
import type { SarprasInspectPayload, SarprasSavePayload } from './views/SarprasView';
import type { VehicleLogPayload, VehicleSavePayload } from './views/KendaraanView';
import type { CloseShiftPayload, OpenShiftPayload } from './views/KeuanganView';
import type { SubsidiSubmitPayload } from './views/SubsidiView';

const DashboardView = lazy(() =>
  import('./views/DashboardView').then((m) => ({ default: m.DashboardView }))
);
const POSView = lazy(() =>
  import('./views/POSView').then((m) => ({ default: m.POSView }))
);
const SimpanPinjamView = lazy(() =>
  import('./views/SimpanPinjamView').then((m) => ({ default: m.SimpanPinjamView }))
);
const SubsidiView = lazy(() =>
  import('./views/SubsidiView').then((m) => ({ default: m.SubsidiView }))
);
const AbsensiView = lazy(() =>
  import('./views/AbsensiView').then((m) => ({ default: m.AbsensiView }))
);
const GudangView = lazy(() =>
  import('./views/GudangView').then((m) => ({ default: m.GudangView }))
);
const SarprasView = lazy(() =>
  import('./views/SarprasView').then((m) => ({ default: m.SarprasView }))
);
const KendaraanView = lazy(() =>
  import('./views/KendaraanView').then((m) => ({ default: m.KendaraanView }))
);
const KeuanganView = lazy(() =>
  import('./views/KeuanganView').then((m) => ({ default: m.KeuanganView }))
);
const LaporanView = lazy(() =>
  import('./views/LaporanView').then((m) => ({ default: m.LaporanView }))
);

interface NavItem {
  id: TabId;
  label: string;
  short: string;
  desc: string;
  group: 'Utama' | 'Unit Usaha' | 'Shift & Laporan';
  roles: Role[];
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'dashboard',
    label: 'Dashboard Ringkasan',
    short: 'Beranda',
    desc: 'Ringkasan shift aktif, catatan penting, kas terpisah, omzet POS, dan gudang',
    group: 'Utama',
    roles: ['admin', 'kasir', 'pengawas'],
    icon: LayoutDashboard,
  },
  {
    id: 'pos',
    label: 'Sistem POS (Kasir)',
    short: 'POS',
    desc: 'Transaksi cepat, validasi stok otomatis, dan struk 80mm',
    group: 'Utama',
    roles: ['admin', 'kasir', 'pengawas'],
    icon: ShoppingCart,
  },
  {
    id: 'subsidi',
    label: 'Distribusi Subsidi',
    short: 'Subsidi',
    desc: 'OCR KTP/KK via server, verifikasi fisik, dan kuota mingguan KK & NIK',
    group: 'Utama',
    roles: ['admin', 'kasir', 'pengawas'],
    icon: ShieldCheck,
  },
  {
    id: 'absensi',
    label: 'Absensi & Jadwal',
    short: 'Jadwal',
    desc: 'Jadwal shift (Pagi 07–12, Siang 12–17), request admin, dan log absensi portal',
    group: 'Utama',
    roles: ['admin', 'kasir', 'pengawas'],
    icon: MapPin,
  },
  {
    id: 'simpan-pinjam',
    label: 'Simpan Pinjam',
    short: 'Simpin',
    desc: 'Anggota, simpanan pokok/wajib/sukarela, dan pinjaman aktif',
    group: 'Unit Usaha',
    roles: ['admin', 'pengawas'],
    icon: Users,
  },
  {
    id: 'gudang',
    label: 'Gudang (FEFO)',
    short: 'Gudang',
    desc: 'Stok tersedia, in-transit, batch/expired, dan BA Stock Opname',
    group: 'Unit Usaha',
    roles: ['admin', 'pengawas'],
    icon: Package,
  },
  {
    id: 'sarpras',
    label: 'Sarana & Prasarana',
    short: 'Sarpras',
    desc: 'Inventaris aset berkode unik, foto dokumentasi, dan inspeksi harian',
    group: 'Unit Usaha',
    roles: ['admin', 'pengawas'],
    icon: Building2,
  },
  {
    id: 'kendaraan',
    label: 'Kendaraan & BBM',
    short: 'Kendaraan',
    desc: 'Armada operasional, perawatan servis berkala, dan konsumsi BBM',
    group: 'Unit Usaha',
    roles: ['admin', 'kasir', 'pengawas'],
    icon: Truck,
  },
  {
    id: 'open-shift',
    label: 'Open Shift',
    short: 'Open',
    desc: 'Buka kasir, modal awal kas laci, dan catatan penting pembukaan shift',
    group: 'Shift & Laporan',
    roles: ['admin', 'kasir', 'pengawas'],
    icon: PlayCircle,
  },
  {
    id: 'close-shift',
    label: 'Close Shift',
    short: 'Close',
    desc: 'Tutup shift, OCR struk & token listrik, bukti transfer, dan catatan penting',
    group: 'Shift & Laporan',
    roles: ['admin', 'kasir', 'pengawas'],
    icon: StopCircle,
  },
  {
    id: 'keuangan',
    label: 'Buku Kas & Audit',
    short: 'Kas',
    desc: 'Buku Kas 3 pos terpisah dan Audit Trail aktivitas',
    group: 'Shift & Laporan',
    roles: ['admin', 'kasir', 'pengawas'],
    icon: Wallet,
  },
  {
    id: 'laporan',
    label: 'Arsip & Laporan',
    short: 'Arsip',
    desc: 'Rekap dan arsip beku Mingguan, Bulanan, dan Tahunan',
    group: 'Shift & Laporan',
    roles: ['admin', 'kasir', 'pengawas'],
    icon: Archive,
  },
];

export default function App() {
  const { tenant, replaceTenantConfig } = useTenantConfig();
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<AppState>(() => createDefaultState());
  const [gasConfig, setGasConfig] = useState<GasConfig>({ url: '', autoSync: false, lastSync: '' });
  const [tenantMismatchError, setTenantMismatchError] = useState<string | null>(null);
  const [marketplaceOrders, setMarketplaceOrders] = useState<MarketplaceOrder[]>([]);
  const [marketplaceLoading, setMarketplaceLoading] = useState(false);
  const [marketplaceProcessingId, setMarketplaceProcessingId] = useState<string | null>(null);
  const [publishingCatalog, setPublishingCatalog] = useState(false);

  const [role, setRole] = useState<Role>('kasir');
  const [activeTab, setActiveTab] = useState<TabId>('dashboard');
  const [absensiSubTab, setAbsensiSubTab] = useState<'gps' | 'jadwal' | 'request'>('jadwal');
  const [portalDefaultMode, setPortalDefaultMode] = useState<PortalAttendanceType>('Masuk');
  const [portalDefaultName, setPortalDefaultName] = useState('');
  const [portalReceipt, setPortalReceipt] = useState<PortalAttendanceReceipt | null>(null);

  // Admin auth token held strictly in JS memory (never localStorage/sessionStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminUsername, setAdminUsername] = useState<string | null>(null);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [usesEnvPasscode, setUsesEnvPasscode] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>(null);

  const [cloudModalOpen, setCloudModalOpen] = useState(false);
  const [legacyImportOpen, setLegacyImportOpen] = useState(false);
  const [sidebarToolsOpen, setSidebarToolsOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [centralGasSource, setCentralGasSource] = useState<'env' | 'admin' | 'none'>('none');
  const [hasServerGasToken, setHasServerGasToken] = useState(false);
  const [liveMonitorOpen, setLiveMonitorOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [liveTimeLabel, setLiveTimeLabel] = useState('--');
  const [liveStatus, setLiveStatus] = useState<LiveConnectionStatus>(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connecting'
  );
  const [onlineUsers, setOnlineUsers] = useState<LiveOnlineUser[]>([]);
  const [activeSessions, setActiveSessions] = useState<PublicAccountSession[]>([]);

  const [receipt, setReceipt] = useState<{ title: string; content: string } | null>(null);
  const [waReportTarget, setWaReportTarget] = useState<WaReportTarget | null>(null);
  const [telegramDefaultCc, setTelegramDefaultCc] = useState('');
  const [photoPreview, setPhotoPreview] = useState<{ src: string; title: string } | null>(null);
  const [printContent, setPrintContent] = useState('');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [clockText, setClockText] = useState('');
  const [dateText, setDateText] = useState('');

  const stateRef = useRef(state);
  stateRef.current = state;
  const roleRef = useRef(role);
  roleRef.current = role;
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const gasConfigRef = useRef(gasConfig);
  gasConfigRef.current = gasConfig;
  const tenantRef = useRef(tenant);
  tenantRef.current = tenant;
  const tenantMismatchRef = useRef(tenantMismatchError);
  tenantMismatchRef.current = tenantMismatchError;
  const adminTokenRef = useRef(adminToken);
  adminTokenRef.current = adminToken;
  const autoSyncInFlightRef = useRef(false);
  const autoSyncTimerRef = useRef<number | null>(null);
  const liveClientIdRef = useRef<string>(getOrCreateLiveClientId());
  const deviceIdRef = useRef<string>(getOrCreateDeviceId());
  const sessionTokenRef = useRef<string>('');
  const liveVersionRef = useRef<number>(0);
  const liveBootIdRef = useRef<string>('');
  const telegramStatusRef = useRef<TelegramGatewayStatus | null>(null);
  const autoExportAttemptedKeyRef = useRef<string>('');
  const [reportExportStatus, setReportExportStatus] = useState<ReportExportStatus>({
    autoExportEnabled: { mingguan: true, bulanan: true, tahunan: true },
    exportedPeriods: {},
  });
  const [reportExportStatusLoaded, setReportExportStatusLoaded] = useState(false);
  const [autoExportRunning, setAutoExportRunning] = useState(false);
  const [shiftLogoutPromptOpen, setShiftLogoutPromptOpen] = useState(false);

  const isAdminAuthenticated = Boolean(adminToken) && role === 'admin';
  const permissions = useMemo(
    () => getPositionPermissions(state.activeLogin?.position, role, isAdminAuthenticated),
    [state.activeLogin?.position, role, isAdminAuthenticated]
  );
  const readOnly = permissions.isReadOnly;
  const mustCloseShiftToExit = Boolean(
    state.activeShift && permissions.canUseShiftQuickActions && !readOnly
  );

  const notify = useCallback(
    (message: string, type: ToastMessage['type'] = 'success') => {
      const id = genIdempotencyKey('TST');
      setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3400);
    },
    []
  );

  const clearLocalSessionAfterForceEvent = useCallback(
    (reason: string, options?: { closedShiftRecord?: ShiftRecord; presetCheckOut?: boolean }) => {
      const current = stateRef.current;
      const prevLogin = current.activeLogin;
      const nextShifts = options?.closedShiftRecord
        ? [
            options.closedShiftRecord,
            ...current.shifts.filter((s) => s.id !== options.closedShiftRecord?.id),
          ]
        : current.shifts;
      const nextState: AppState = {
        ...current,
        activeLogin: null,
        ...(options?.closedShiftRecord ? { activeShift: null, shifts: nextShifts } : {}),
      };
      sessionTokenRef.current = '';
      stateRef.current = nextState;
      setState(nextState);
      saveDeviceSession(null);
      void saveStoredState(nextState);
      setActiveTab('dashboard');
      setLiveMonitorOpen(false);
      setLegacyImportOpen(false);
      setPortalDefaultMode(options?.presetCheckOut ? 'Pulang' : 'Masuk');
      if (prevLogin?.name) {
        setPortalDefaultName(prevLogin.name);
      }
      const activeAdminToken = adminTokenRef.current;
      if (activeAdminToken) {
        setAdminToken(null);
        adminTokenRef.current = null;
        setAdminUsername(null);
        void fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${activeAdminToken}` },
        }).catch(() => {});
      }
      setRole('kasir');
      void updateLivePresence({
        clientId: liveClientIdRef.current,
        userName: 'Portal Login',
        position: '-',
        shift: '-',
      });
      notify(reason, 'warning');
    },
    [notify]
  );

  useEffect(() => {
    void fetchTelegramStatus().then((st) => {
      if (st) {
        telegramStatusRef.current = st;
        if (st.defaultCcTags) setTelegramDefaultCc(st.defaultCcTags);
      }
    });
  }, []);

  const triggerAutoTelegramReport = useCallback(
    async (params: {
      reportKind: 'attendance' | 'close-shift' | 'goods-receipt';
      caption: string;
      images: Array<{ dataUrl: string; fileName: string }>;
      label: string;
    }) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const status = telegramStatusRef.current ?? (await fetchTelegramStatus());
      if (status) telegramStatusRef.current = status;
      const ready = Boolean(
        status?.configured &&
          (params.reportKind === 'close-shift'
            ? status.hasCloseShiftGroup
            : params.reportKind === 'goods-receipt'
              ? status.hasGoodsReceiptGroup
              : status.hasAbsenGroup)
      );
      if (!ready) return;

      const res = await sendTelegramReport({
        reportKind: params.reportKind,
        caption: params.caption,
        images: params.images,
      });
      if (res.ok) {
        notify(`${params.label} & foto bukti terkirim otomatis ke grup Telegram.`, 'success');
      } else {
        notify(res.error || `Gagal kirim otomatis ${params.label} ke Telegram.`, 'warning');
      }
    },
    [notify]
  );

  const formatWibShort = useCallback((iso?: string) => {
    const dt = iso ? new Date(iso) : new Date();
    if (Number.isNaN(dt.getTime())) return '--';
    return `${dt.toLocaleTimeString('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
    })} WIB`;
  }, []);

  const emitLiveDelta = useCallback(
    (
      action: string,
      summary: string,
      partialState: Partial<AppState>,
      options?: { flags?: LivePublishFlags; sharedGasUrl?: string }
    ) => {
      const snap = stateRef.current;
      const actor = snap.activeLogin
        ? {
            name: snap.activeLogin.name,
            position: snap.activeLogin.position,
            shift: snap.activeLogin.shift,
          }
        : undefined;
      void publishLiveDelta({
        clientId: liveClientIdRef.current,
        action,
        summary,
        actor,
        sharedGasUrl: options?.sharedGasUrl,
        flags: options?.flags,
        state: partialState,
        adminToken: adminTokenRef.current,
      }).then((res) => {
        if (res.ok && typeof res.version === 'number') {
          if (res.serverBootId && res.serverBootId !== liveBootIdRef.current) {
            liveBootIdRef.current = res.serverBootId;
            liveVersionRef.current = res.version;
          } else if (res.version > liveVersionRef.current) {
            liveVersionRef.current = res.version;
          }
          setLiveTimeLabel(formatWibShort(res.updatedAt));
        }
      });
    },
    [formatWibShort]
  );

  const applyCentralGasConfig = useCallback(
    async (
      sharedUrl?: string,
      sharedSource?: 'env' | 'admin' | 'none',
      hasToken?: boolean
    ) => {
      if (sharedSource) setCentralGasSource(sharedSource);
      if (typeof hasToken === 'boolean') setHasServerGasToken(hasToken);
      if (typeof sharedUrl !== 'string') return;
      const normalized = sharedUrl.trim();
      const nextAutoSync = Boolean(normalized);
      if (
        normalized === gasConfigRef.current.url.trim() &&
        gasConfigRef.current.autoSync === nextAutoSync
      ) {
        return;
      }
      const nextCfg = { ...gasConfigRef.current, url: normalized, autoSync: nextAutoSync };
      gasConfigRef.current = nextCfg;
      setGasConfig(nextCfg);
      await saveStoredGasConfig(nextCfg);
    },
    []
  );

  // Hydrate IndexedDB first (non-blocking) + reconcile auth/cloud/live state in background
  useEffect(() => {
    let active = true;

    const localBootPromise = Promise.all([
      getStoredState().catch(() => null),
      getStoredGasConfig().catch((): GasConfig => ({ url: '', autoSync: false, lastSync: '' })),
    ])
      .then(([storedState, storedGas]) => {
        if (!active) return { storedGas, needsCleanLaunch: false };

        const deviceSession = getDeviceSession();
        if (deviceSession?.sessionToken) {
          sessionTokenRef.current = deviceSession.sessionToken;
        }
        const normalizedStored = storedState ? normalizeState(storedState) : createDefaultState();
        let restoredLogin = normalizedStored.activeLogin || deviceSession?.activeLogin || null;
        if (restoredLogin && !restoredLogin.photo) {
          const matchedLog = normalizedStored.loginLogs.find((l) => l.id === restoredLogin?.id);
          if (matchedLog?.photo) {
            restoredLogin = { ...restoredLogin, photo: matchedLog.photo };
          }
        }
        let baseState: AppState = {
          ...normalizedStored,
          activeLogin: restoredLogin,
        };
        if (!storedState) {
          void saveStoredState(baseState);
        }

        const cleanLaunchKey = 'kdkmp_clean_launch_v2';
        let needsCleanLaunch = false;
        try {
          needsCleanLaunch = localStorage.getItem(cleanLaunchKey) !== '1';
        } catch {
          needsCleanLaunch = false;
        }

        if (needsCleanLaunch) {
          sessionTokenRef.current = '';
          saveDeviceSession(null);
          baseState = {
            ...baseState,
            loans: [],
            transactions: [],
            subsidyRecords: [],
            attendance: [],
            stockLogs: [],
            goodsReceipts: [],
            vehicleLogs: [],
            activeShift: null,
            shifts: [],
            activeLogin: null,
            loginLogs: [],
            cashLogs: [],
            auditLogs: [],
            reportArchives: [],
            adminRequests: [],
          };
          try {
            localStorage.removeItem('kdkmp_clean_launch_v1');
            localStorage.removeItem('kdkmp_last_employee_name');
            localStorage.setItem(cleanLaunchKey, '1');
          } catch {
            // ignore storage quota errors
          }
          if (typeof caches !== 'undefined' && caches?.keys) {
            void caches
              .keys()
              .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
              .catch(() => {});
          }
          void saveStoredState(baseState);
        }

        try {
          const rosterResetKey = 'kdkmp_roster_reset_ghozainul_rizki_v1';
          if (localStorage.getItem(rosterResetKey) !== '1') {
            baseState = {
              ...baseState,
              employees: createDefaultState().employees,
              attendance: baseState.attendance.filter((a) => a.id !== 'ATT-001'),
            };
            localStorage.setItem(rosterResetKey, '1');
            void saveStoredState(baseState);
          }

          const workDayBackfillKey = 'kdkmp_asm_workday32_v1';
          const needsWorkDayBackfill =
            localStorage.getItem(workDayBackfillKey) !== '1' ||
            baseState.employees.some(
              (emp) =>
                (emp.id === 'EMP-ASM-01' || emp.role === 'Assistant Manager') &&
                !emp.tanggalMulaiKerja
            );
          if (needsWorkDayBackfill) {
            let changedWorkDay = false;
            const nextEmployees = baseState.employees.map((emp) => {
              if (emp.id === 'EMP-ASM-01' || emp.role === 'Assistant Manager') {
                const targetStart = findStartDateForWorkDaysCount(emp, '2026-12-29', 32);
                if (
                  (!emp.tanggalMulaiKerja || localStorage.getItem(workDayBackfillKey) !== '1') &&
                  emp.tanggalMulaiKerja !== targetStart
                ) {
                  changedWorkDay = true;
                  return { ...emp, tanggalMulaiKerja: targetStart, syncStatus: 'pending' as const };
                }
              } else if ((emp.id === 'EMP-MGR-01' || emp.role === 'Manager') && !emp.tanggalMulaiKerja) {
                changedWorkDay = true;
                return { ...emp, tanggalMulaiKerja: '2026-12-29', syncStatus: 'pending' as const };
              }
              return emp;
            });
            localStorage.setItem(workDayBackfillKey, '1');
            if (changedWorkDay) {
              baseState = { ...baseState, employees: nextEmployees };
              void saveStoredState(baseState);
            }
          }

          const waCcPlainKey = 'kdkmp_wa_cc_plaintext_v1';
          if (localStorage.getItem(waCcPlainKey) !== '1') {
            baseState = {
              ...baseState,
              shiftSettings: {
                ...baseState.shiftSettings,
                waCcTags: DEFAULT_WA_CC_TAGS,
              },
            };
            localStorage.setItem(waCcPlainKey, '1');
            void saveStoredState(baseState);
          }

          const renameRinaKey = 'kdkmp_rename_rina_to_manager_v1';
          const hasRinaInState = (st: AppState): boolean => {
            const rx = /\brina\s+wulandari\b/i;
            return (
              Boolean(st.activeLogin?.name && rx.test(st.activeLogin.name)) ||
              Boolean(st.activeShift?.openedBy && rx.test(st.activeShift.openedBy)) ||
              st.transactions.some((t) => rx.test(t.cashier || '')) ||
              st.attendance.some((a) => rx.test(a.employeeName || '')) ||
              st.loginLogs.some((l) => rx.test(l.name || '')) ||
              st.shifts.some((s) => rx.test(s.cashier || '')) ||
              st.auditLogs.some((a) => rx.test(a.userName || '') || rx.test(a.detail || ''))
            );
          };
          if (localStorage.getItem(renameRinaKey) !== '1' || hasRinaInState(baseState)) {
            const managerEmp = baseState.employees.find(
              (emp) => emp.id === 'EMP-MGR-01' || emp.role === 'Manager'
            );
            const managerName = managerEmp?.name?.trim() || 'Moh. Ghozainul Ilmi';
            const rinaRx = /\brina\s+wulandari\b/gi;
            let renamedAny = false;
            const replaceRina = (val: string | undefined): string => {
              if (!val) return '';
              const replaced = val.replace(rinaRx, managerName);
              if (replaced !== val) renamedAny = true;
              return replaced;
            };

            const nextActiveLogin = baseState.activeLogin
              ? {
                  ...baseState.activeLogin,
                  name: replaceRina(baseState.activeLogin.name),
                }
              : null;
            const nextActiveShift = baseState.activeShift
              ? {
                  ...baseState.activeShift,
                  openedBy: replaceRina(baseState.activeShift.openedBy),
                }
              : null;
            const nextTransactions = baseState.transactions.map((t) => {
              const cashier = replaceRina(t.cashier);
              return cashier !== t.cashier ? { ...t, cashier, syncStatus: 'pending' as const } : t;
            });
            const nextAttendance = baseState.attendance.map((a) => {
              const employeeName = replaceRina(a.employeeName);
              return employeeName !== a.employeeName
                ? { ...a, employeeName, syncStatus: 'pending' as const }
                : a;
            });
            const nextLoginLogs = baseState.loginLogs.map((l) => {
              const name = replaceRina(l.name);
              return name !== l.name ? { ...l, name, syncStatus: 'pending' as const } : l;
            });
            const nextShifts = baseState.shifts.map((s) => {
              const cashier = replaceRina(s.cashier);
              return cashier !== s.cashier ? { ...s, cashier, syncStatus: 'pending' as const } : s;
            });
            const nextAuditLogs = baseState.auditLogs.map((a) => {
              const userName = a.userName ? replaceRina(a.userName) : a.userName;
              const detail = replaceRina(a.detail);
              return userName !== a.userName || detail !== a.detail
                ? { ...a, userName, detail, syncStatus: 'pending' as const }
                : a;
            });
            const savedLastName = localStorage.getItem('kdkmp_last_employee_name') || '';
            if (/\brina\s+wulandari\b/i.test(savedLastName)) {
              localStorage.setItem('kdkmp_last_employee_name', managerName);
            }

            localStorage.setItem(renameRinaKey, '1');
            if (renamedAny) {
              baseState = {
                ...baseState,
                activeLogin: nextActiveLogin,
                activeShift:
                  nextActiveShift && nextActiveShift.openedBy !== baseState.activeShift?.openedBy
                    ? { ...nextActiveShift, syncStatus: 'pending' as const }
                    : nextActiveShift,
                transactions: nextTransactions,
                attendance: nextAttendance,
                loginLogs: nextLoginLogs,
                shifts: nextShifts,
                auditLogs: nextAuditLogs,
              };
              void saveStoredState(baseState);
            }
          }
        } catch {
          // Ignore storage restrictions
        }

        if (baseState.activeLogin && !baseState.activeLogin.photo) {
          const mergedLog = baseState.loginLogs.find((l) => l.id === baseState.activeLogin?.id);
          if (mergedLog?.photo) {
            baseState = {
              ...baseState,
              activeLogin: { ...baseState.activeLogin, photo: mergedLog.photo },
            };
          }
        }

        stateRef.current = baseState;
        setState(baseState);

        if (baseState.activeLogin) {
          const restoredRole: Role = deviceSession?.role === 'pengawas' ? 'pengawas' : 'kasir';
          setRole(restoredRole);
          const restoredPerms = getPositionPermissions(baseState.activeLogin.position, restoredRole, false);
          const restoredTab =
            deviceSession?.activeTab && restoredPerms.allowedTabs.includes(deviceSession.activeTab)
              ? deviceSession.activeTab
              : 'dashboard';
          if (deviceSession?.activeTab && restoredPerms.allowedTabs.includes(deviceSession.activeTab)) {
            setActiveTab(deviceSession.activeTab);
          }
          saveDeviceSession({
            activeLogin: baseState.activeLogin,
            role: restoredRole === 'pengawas' ? 'pengawas' : 'kasir',
            activeTab: restoredTab,
            deviceId: deviceIdRef.current,
            sessionToken: sessionTokenRef.current || undefined,
            savedAt: new Date().toISOString(),
          });
          void saveStoredState(baseState);
        } else {
          sessionTokenRef.current = '';
          saveDeviceSession(null);
        }

        gasConfigRef.current = storedGas;
        setGasConfig(storedGas);
        setReady(true);
        return { storedGas, needsCleanLaunch };
      })
      .catch(() => {
        if (active) setReady(true);
        return {
          storedGas: { url: '', autoSync: false, lastSync: '' } as GasConfig,
          needsCleanLaunch: false,
        };
      });

    // Fire network hydration immediately in parallel without blocking initial screen render
    const fetchJsonWithTimeout = <T,>(url: string, timeoutMs = 4500): Promise<T | null> =>
      new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), timeoutMs);
        fetch(url)
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            clearTimeout(timer);
            resolve(data as T | null);
          })
          .catch(() => {
            clearTimeout(timer);
            resolve(null);
          });
      });

    void Promise.all([
      localBootPromise,
      fetchJsonWithTimeout<Record<string, unknown>>('/api/auth/status'),
      fetchLiveState().catch(() => null),
      fetchJsonWithTimeout<{
        ok?: boolean;
        sharedGasUrl?: string;
        source?: 'env' | 'admin' | 'none';
        hasServerToken?: boolean;
      }>('/api/cloud/status'),
    ]).then(([localMeta, authStatus, liveEnvelope, cloudStatus]) => {
      if (!active) return;

      const { storedGas, needsCleanLaunch } = localMeta;
      let nextState = stateRef.current;

      if (liveEnvelope) {
        if (liveEnvelope.serverBootId) {
          liveBootIdRef.current = liveEnvelope.serverBootId;
        }
        if (Array.isArray(liveEnvelope.onlineUsers)) {
          setOnlineUsers(liveEnvelope.onlineUsers);
        }
        if (Array.isArray(liveEnvelope.activeSessions)) {
          setActiveSessions(liveEnvelope.activeSessions);
        }
        if (liveEnvelope.initialized && liveEnvelope.version > 0 && liveEnvelope.state) {
          liveVersionRef.current = liveEnvelope.version;
          const hadPending = !needsCleanLaunch && hasPendingItemsForLive(nextState);
          nextState = mergeRemoteIntoLocalState(nextState, liveEnvelope.state, {
            deletedSarprasIds: liveEnvelope.deletedSarprasIds,
            deletedVehicleIds: liveEnvelope.deletedVehicleIds,
            deletedEmployeeIds: liveEnvelope.deletedEmployeeIds,
            deletedArchiveIds: liveEnvelope.deletedArchiveIds,
            deletedRequestIds: liveEnvelope.deletedRequestIds,
            deletedRdkkIds: liveEnvelope.deletedRdkkIds,
            ...(needsCleanLaunch ? { isReset: true } : {}),
          });
          if (needsCleanLaunch) {
            nextState = {
              ...nextState,
              loans: [],
              transactions: [],
              subsidyRecords: [],
              attendance: [],
              stockLogs: [],
              goodsReceipts: [],
              vehicleLogs: [],
              activeShift: null,
              shifts: [],
              activeLogin: null,
              loginLogs: [],
              cashLogs: [],
              auditLogs: [],
              reportArchives: [],
              adminRequests: [],
            };
          }
          if (nextState.activeLogin && !nextState.activeLogin.photo) {
            const mergedLog = nextState.loginLogs.find((l) => l.id === nextState.activeLogin?.id);
            if (mergedLog?.photo) {
              nextState = {
                ...nextState,
                activeLogin: { ...nextState.activeLogin, photo: mergedLog.photo },
              };
            }
          }
          stateRef.current = nextState;
          setState(nextState);
          void saveStoredState(nextState);
          setLiveTimeLabel(formatWibShort(liveEnvelope.updatedAt));
          if (hadPending && navigator.onLine) {
            void publishLiveDelta({
              clientId: liveClientIdRef.current,
              action: 'sync-offline',
              summary: 'Sinkronisasi antrean offline saat terhubung',
              actor: nextState.activeLogin
                ? {
                    name: nextState.activeLogin.name,
                    position: nextState.activeLogin.position,
                    shift: nextState.activeLogin.shift,
                  }
                : undefined,
              state: buildPendingLivePayload(nextState),
              adminToken: adminTokenRef.current,
            });
          }
        } else if (!liveEnvelope.initialized && navigator.onLine) {
          const { activeLogin: _omitLogin, ...bootPayload } = nextState;
          void publishLiveDelta({
            clientId: liveClientIdRef.current,
            action: 'bootstrap',
            summary: 'Inisialisasi data live bersama',
            flags: { bootstrapIfEmpty: true },
            state: bootPayload,
            adminToken: adminTokenRef.current,
          }).then((res) => {
            if (active && res.ok && res.version) {
              if (res.serverBootId) liveBootIdRef.current = res.serverBootId;
              liveVersionRef.current = res.version;
              setLiveTimeLabel(formatWibShort(res.updatedAt));
            }
          });
        }

        if (nextState.activeLogin) {
          const loginToVerify = nextState.activeLogin;
          const deviceSession = getDeviceSession();
          const restoredRole: Role = deviceSession?.role === 'pengawas' ? 'pengawas' : 'kasir';
          const restoredPerms = getPositionPermissions(loginToVerify.position, restoredRole, false);
          const restoredTab =
            deviceSession?.activeTab && restoredPerms.allowedTabs.includes(deviceSession.activeTab)
              ? deviceSession.activeTab
              : 'dashboard';
          void claimAccountSession({
            name: loginToVerify.name,
            position: loginToVerify.position,
            shift: loginToVerify.shift,
            loginId: loginToVerify.id,
            deviceId: deviceIdRef.current,
            deviceLabel: getDeviceLabel(),
            sessionToken: sessionTokenRef.current || undefined,
            verifyOnly: true,
          }).then((res) => {
            if (!active) return;
            if (!res.ok && (res.code === 'SESSION_REVOKED' || res.code === 'ALREADY_LOGGED_IN')) {
              clearLocalSessionAfterForceEvent(
                res.error || 'Sesi akun ini sudah berakhir atau dikeluarkan oleh Admin.'
              );
              return;
            }
            if (res.ok) {
              if (res.sessionToken) {
                sessionTokenRef.current = res.sessionToken;
                saveDeviceSession({
                  activeLogin: loginToVerify,
                  role: restoredRole === 'pengawas' ? 'pengawas' : 'kasir',
                  activeTab: restoredTab,
                  deviceId: deviceIdRef.current,
                  sessionToken: res.sessionToken,
                  savedAt: new Date().toISOString(),
                });
              }
              if (Array.isArray(res.activeSessions)) {
                setActiveSessions(res.activeSessions);
              }
            }
          });
        }
      }

      const centralUrl =
        typeof liveEnvelope?.sharedGasUrl === 'string'
          ? liveEnvelope.sharedGasUrl.trim()
          : typeof cloudStatus?.sharedGasUrl === 'string'
            ? cloudStatus.sharedGasUrl.trim()
            : storedGas.url;
      const resolvedSource = liveEnvelope?.sharedGasSource || cloudStatus?.source;
      if (resolvedSource) {
        setCentralGasSource(resolvedSource);
      }
      const resolvedHasToken =
        typeof liveEnvelope?.hasServerGasToken === 'boolean'
          ? liveEnvelope.hasServerGasToken
          : typeof cloudStatus?.hasServerToken === 'boolean'
            ? cloudStatus.hasServerToken
            : undefined;
      if (typeof resolvedHasToken === 'boolean') {
        setHasServerGasToken(resolvedHasToken);
      }
      const resolvedAutoSync = Boolean(centralUrl);
      const resolvedGas =
        centralUrl !== storedGas.url || storedGas.autoSync !== resolvedAutoSync
          ? { ...storedGas, url: centralUrl, autoSync: resolvedAutoSync }
          : storedGas;
      gasConfigRef.current = resolvedGas;
      setGasConfig(resolvedGas);
      if (resolvedGas.url !== storedGas.url || resolvedGas.autoSync !== storedGas.autoSync) {
        void saveStoredGasConfig(resolvedGas);
      }

      if (authStatus && authStatus.ok) {
        setNeedsAdminSetup(Boolean(authStatus.needsSetup));
        setUsesEnvPasscode(Boolean(authStatus.usesEnvPasscode));
      }
    });

    return () => {
      active = false;
    };
  }, [formatWibShort, clearLocalSessionAfterForceEvent]);

  // Persistent real-time SSE connection for live data, attendance, and all user activities
  useEffect(() => {
    if (!ready) return;

    let closed = false;
    let es: EventSource | null = null;
    let reconcileInFlight = false;
    let lastReconcileAt = 0;
    let lastVerifyAt = 0;
    let lastLiveToastAt = 0;

    const bootstrapServerIfEmpty = () => {
      if (!navigator.onLine) return;
      const { activeLogin: _omitLogin, ...bootPayload } = stateRef.current;
      void publishLiveDelta({
        clientId: liveClientIdRef.current,
        action: 'bootstrap',
        summary: 'Sinkronisasi ulang data live bersama',
        flags: { bootstrapIfEmpty: true },
        state: bootPayload,
        adminToken: adminTokenRef.current,
      }).then((res) => {
        if (closed || !res.ok || typeof res.version !== 'number') return;
        if (res.serverBootId) liveBootIdRef.current = res.serverBootId;
        liveVersionRef.current = res.version;
        setLiveTimeLabel(formatWibShort(res.updatedAt));
      });
    };

    const connectSse = () => {
      if (closed) return;
      if (!navigator.onLine) {
        setLiveStatus('offline');
        return;
      }
      if (es) {
        es.close();
        es = null;
      }
      setLiveStatus((prev) => (prev === 'connected' ? 'connected' : 'reconnecting'));
      const activeLogin = stateRef.current.activeLogin;
      const params = new URLSearchParams({
        clientId: liveClientIdRef.current,
        userName: activeLogin?.name || 'Portal Login',
        position: activeLogin?.position || '-',
        shift: activeLogin?.shift || '-',
      });

      es = new EventSource(`/api/live/stream?${params.toString()}`);

      es.addEventListener('open', () => {
        if (closed) return;
        setLiveStatus('connected');
      });

      es.addEventListener('init', (ev) => {
        if (closed) return;
        try {
          const payload = JSON.parse((ev as MessageEvent).data) as LiveServerEnvelope;
          const bootChanged = Boolean(
            payload.serverBootId &&
              liveBootIdRef.current &&
              payload.serverBootId !== liveBootIdRef.current
          );
          if (payload.serverBootId) {
            liveBootIdRef.current = payload.serverBootId;
          }
          if (bootChanged) {
            liveVersionRef.current = 0;
          }
          if (Array.isArray(payload.onlineUsers)) {
            setOnlineUsers(payload.onlineUsers);
          }
          if (Array.isArray(payload.activeSessions)) {
            setActiveSessions(payload.activeSessions);
          }
          void applyCentralGasConfig(
            payload.sharedGasUrl,
            payload.sharedGasSource,
            payload.hasServerGasToken
          );
          if (typeof payload.martAppUrl === 'string' && payload.martAppUrl !== (tenantRef.current.martAppUrl || '')) {
            const nextTenant = { ...tenantRef.current, martAppUrl: payload.martAppUrl };
            tenantRef.current = nextTenant;
            replaceTenantConfig(nextTenant);
          }

          if (
            payload.initialized &&
            payload.state &&
            (payload.version > liveVersionRef.current || bootChanged)
          ) {
            const cleanLaunchKey = 'kdkmp_clean_launch_v2';
            let needsClientClean = false;
            try {
              needsClientClean = localStorage.getItem(cleanLaunchKey) !== '1';
              if (needsClientClean) {
                localStorage.removeItem('kdkmp_clean_launch_v1');
                localStorage.removeItem('kdkmp_last_employee_name');
                localStorage.setItem(cleanLaunchKey, '1');
              }
            } catch {
              needsClientClean = false;
            }
            if (needsClientClean && typeof caches !== 'undefined' && caches?.keys) {
              void caches
                .keys()
                .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
                .catch(() => {});
            }
            liveVersionRef.current = payload.version;
            setState((prev) => {
              const merged = mergeRemoteIntoLocalState(prev, payload.state, {
                deletedSarprasIds: payload.deletedSarprasIds,
                deletedVehicleIds: payload.deletedVehicleIds,
                deletedEmployeeIds: payload.deletedEmployeeIds,
                deletedArchiveIds: payload.deletedArchiveIds,
                deletedRequestIds: payload.deletedRequestIds,
                deletedRdkkIds: payload.deletedRdkkIds,
                ...(needsClientClean ? { isReset: true } : {}),
              });
              const finalState = needsClientClean
                ? {
                    ...merged,
                    loans: [],
                    transactions: [],
                    subsidyRecords: [],
                    attendance: [],
                    stockLogs: [],
                    goodsReceipts: [],
                    vehicleLogs: [],
                    activeShift: null,
                    shifts: [],
                    activeLogin: null,
                    loginLogs: [],
                    cashLogs: [],
                    auditLogs: [],
                    reportArchives: [],
                    adminRequests: [],
                  }
                : merged;
              stateRef.current = finalState;
              if (needsClientClean) {
                sessionTokenRef.current = '';
                saveDeviceSession(null);
                void saveStoredState(finalState);
              }
              return finalState;
            });
            setLiveTimeLabel(formatWibShort(payload.updatedAt));
          } else if (!payload.initialized) {
            bootstrapServerIfEmpty();
          } else if (payload.updatedAt) {
            setLiveTimeLabel(formatWibShort(payload.updatedAt));
          }

          if (hasPendingItemsForLive(stateRef.current) && navigator.onLine) {
            const snap = stateRef.current;
            void publishLiveDelta({
              clientId: liveClientIdRef.current,
              action: 'sync-offline',
              summary: 'Sinkronisasi data offline saat kembali terhubung',
              actor: snap.activeLogin
                ? {
                    name: snap.activeLogin.name,
                    position: snap.activeLogin.position,
                    shift: snap.activeLogin.shift,
                  }
                : undefined,
              state: buildPendingLivePayload(snap),
              adminToken: adminTokenRef.current,
            });
          }
        } catch {
          // ignore malformed SSE event
        }
      });

      es.addEventListener('presence', (ev) => {
        if (closed) return;
        try {
          const payload = JSON.parse((ev as MessageEvent).data) as {
            onlineUsers?: LiveOnlineUser[];
            activeSessions?: PublicAccountSession[];
            martAppUrl?: string;
          };
          if (Array.isArray(payload.onlineUsers)) {
            setOnlineUsers(payload.onlineUsers);
          }
          if (Array.isArray(payload.activeSessions)) {
            setActiveSessions(payload.activeSessions);
          }
          if (typeof payload.martAppUrl === 'string' && payload.martAppUrl !== (tenantRef.current.martAppUrl || '')) {
            const nextTenant = { ...tenantRef.current, martAppUrl: payload.martAppUrl };
            tenantRef.current = nextTenant;
            replaceTenantConfig(nextTenant);
          }
        } catch {
          // ignore
        }
      });

      es.addEventListener('marketplace-order', (ev) => {
        if (closed) return;
        try {
          const payload = JSON.parse((ev as MessageEvent).data) as {
            order?: Record<string, unknown>;
          };
          if (!payload.order) return;
          const [incoming] = normalizeMarketplaceRows([payload.order]);
          if (!incoming) return;
          setMarketplaceOrders((prev) => {
            const filtered = prev.filter((o) => o.orderId !== incoming.orderId);
            return [incoming, ...filtered];
          });
          notify(
            `Pesanan baru dari KDKMP Mart: ${incoming.orderId} (${incoming.customerName} · ${formatRp(incoming.total)})`,
            'info'
          );
        } catch {
          // ignore malformed event
        }
      });

      es.addEventListener('marketplace-order-updated', (ev) => {
        if (closed) return;
        try {
          const payload = JSON.parse((ev as MessageEvent).data) as {
            orderId?: string;
            statusOrder?: MarketplaceOrder['statusOrder'];
            posRefId?: string;
            processedBy?: string;
            processedAt?: string;
          };
          if (!payload.orderId || !payload.statusOrder) return;
          setMarketplaceOrders((prev) =>
            prev.map((o) =>
              o.orderId === payload.orderId
                ? {
                    ...o,
                    statusOrder: payload.statusOrder!,
                    posRefId: payload.posRefId ?? o.posRefId,
                    processedBy: payload.processedBy ?? o.processedBy,
                    processedAt: payload.processedAt ?? o.processedAt,
                  }
                : o
            )
          );
        } catch {
          // ignore malformed event
        }
      });

      es.addEventListener('sessions', (ev) => {
        if (closed) return;
        try {
          const payload = JSON.parse((ev as MessageEvent).data) as {
            activeSessions?: PublicAccountSession[];
          };
          if (Array.isArray(payload.activeSessions)) {
            setActiveSessions(payload.activeSessions);
          }
        } catch {
          // ignore
        }
      });

      es.addEventListener('force-logout', (ev) => {
        if (closed) return;
        try {
          const payload = JSON.parse((ev as MessageEvent).data) as {
            accountKey?: string;
            loginId?: string;
            userName?: string;
            byAdmin?: string;
            reason?: string;
          };
          const currentLogin = stateRef.current.activeLogin;
          if (!currentLogin) return;
          const matchById = Boolean(payload.loginId && currentLogin.id === payload.loginId);
          const matchByAccount = Boolean(
            payload.accountKey &&
              normalizeAccountKey(currentLogin.name) === payload.accountKey
          );
          if (matchById || matchByAccount) {
            clearLocalSessionAfterForceEvent(
              payload.reason
                ? `Akun dikeluarkan oleh Admin${payload.byAdmin ? ` (${payload.byAdmin})` : ''}: ${payload.reason}`
                : 'Akun Anda telah dikeluarkan oleh Admin.'
            );
          }
        } catch {
          // ignore
        }
      });

      es.addEventListener('force-close-shift', (ev) => {
        if (closed) return;
        try {
          const payload = JSON.parse((ev as MessageEvent).data) as {
            shiftId?: string;
            openedBy?: string;
            accountKey?: string;
            byAdmin?: string;
            reason?: string;
            shiftRecord?: ShiftRecord;
            revokedAccounts?: Array<{ accountKey?: string; loginId?: string }>;
          };
          if (payload.shiftRecord) {
            setState((prev) => {
              const nextShifts = [
                payload.shiftRecord as ShiftRecord,
                ...prev.shifts.filter((s) => s.id !== payload.shiftRecord?.id),
              ];
              const next = { ...prev, activeShift: null, shifts: nextShifts };
              stateRef.current = next;
              return next;
            });
          } else {
            setState((prev) => {
              const next = { ...prev, activeShift: null };
              stateRef.current = next;
              return next;
            });
          }

          const currentLogin = stateRef.current.activeLogin;
          if (!currentLogin) return;
          const currentKey = normalizeAccountKey(currentLogin.name);
          const matchesOwner = Boolean(payload.accountKey && currentKey === payload.accountKey);
          const matchesRevoked = Array.isArray(payload.revokedAccounts)
            ? payload.revokedAccounts.some(
                (r) =>
                  (r.loginId && r.loginId === currentLogin.id) ||
                  (r.accountKey && r.accountKey === currentKey)
              )
            : false;
          if (matchesOwner || matchesRevoked) {
            clearLocalSessionAfterForceEvent(
              `Shift Anda ditutup paksa oleh Admin${payload.byAdmin ? ` (${payload.byAdmin})` : ''}${payload.reason ? `: ${payload.reason}` : '.'}`,
              { closedShiftRecord: payload.shiftRecord, presetCheckOut: true }
            );
          }
        } catch {
          // ignore
        }
      });

      es.addEventListener('update', (ev) => {
        if (closed) return;
        try {
          const payload = JSON.parse((ev as MessageEvent).data) as LiveServerEnvelope;
          if (Array.isArray(payload.activeSessions)) {
            setActiveSessions(payload.activeSessions);
          }
          void applyCentralGasConfig(
            payload.sharedGasUrl,
            payload.sharedGasSource,
            payload.hasServerGasToken
          );

          const bootChanged = Boolean(
            payload.serverBootId &&
              liveBootIdRef.current &&
              payload.serverBootId !== liveBootIdRef.current
          );
          if (payload.serverBootId) {
            liveBootIdRef.current = payload.serverBootId;
          }
          if (bootChanged) {
            liveVersionRef.current = 0;
          }

          const prevVersion = liveVersionRef.current;
          if (
            !payload.reset &&
            prevVersion > 0 &&
            payload.version > prevVersion + 1
          ) {
            // Reconcile gap by fetching full snapshot from server
            void fetchLiveState().then((full) => {
              if (closed || !full || !full.state) return;
              if (full.serverBootId) liveBootIdRef.current = full.serverBootId;
              liveVersionRef.current = full.version;
              setState((prev) => {
                const merged = mergeRemoteIntoLocalState(prev, full.state, {
                  deletedSarprasIds: full.deletedSarprasIds,
                  deletedVehicleIds: full.deletedVehicleIds,
                  deletedEmployeeIds: full.deletedEmployeeIds,
                  deletedArchiveIds: full.deletedArchiveIds,
                  deletedRequestIds: full.deletedRequestIds,
                  deletedRdkkIds: full.deletedRdkkIds,
                });
                stateRef.current = merged;
                return merged;
              });
              setLiveTimeLabel(formatWibShort(full.updatedAt));
            });
            return;
          }

          if (payload.version <= prevVersion && !payload.reset && !bootChanged) {
            return;
          }
          liveVersionRef.current = payload.version;
          const incomingState = payload.reset ? payload.state : payload.delta;
          if (incomingState) {
            setState((prev) => {
              const merged = mergeRemoteIntoLocalState(prev, incomingState, {
                deletedSarprasIds: payload.deletedSarprasIds,
                deletedVehicleIds: payload.deletedVehicleIds,
                deletedEmployeeIds: payload.deletedEmployeeIds,
                deletedArchiveIds: payload.deletedArchiveIds,
                deletedRequestIds: payload.deletedRequestIds,
                deletedRdkkIds: payload.deletedRdkkIds,
                isReset: Boolean(payload.reset),
              });
              stateRef.current = merged;
              return merged;
            });
          }
          setLiveTimeLabel(formatWibShort(payload.updatedAt));

          if (
            payload.sourceClientId &&
            payload.sourceClientId !== liveClientIdRef.current &&
            payload.summary &&
            payload.action !== 'sync-status' &&
            payload.action !== 'bootstrap'
          ) {
            const nowMs = Date.now();
            if (nowMs - lastLiveToastAt >= 1800) {
              lastLiveToastAt = nowMs;
              const actorLabel = payload.actor?.name ? `${payload.actor.name}: ` : '';
              notify(`Live · ${actorLabel}${payload.summary}`, 'info');
            }
          }
        } catch {
          // ignore
        }
      });

      es.addEventListener('error', () => {
        if (closed) return;
        setLiveStatus(navigator.onLine ? 'reconnecting' : 'offline');
      });
    };

    const reconcileWithServer = async (force = false) => {
      if (closed || reconcileInFlight || !navigator.onLine) return;
      const nowMs = Date.now();
      if (!force && nowMs - lastReconcileAt < 3000) return;
      lastReconcileAt = nowMs;
      reconcileInFlight = true;
      try {
        const ping = await fetchLivePing();
        if (closed || !ping) return;

        if (Array.isArray(ping.onlineUsers)) {
          setOnlineUsers(ping.onlineUsers);
        }
        if (Array.isArray(ping.activeSessions)) {
          setActiveSessions(ping.activeSessions);
        }
        if (!es || es.readyState === EventSource.CLOSED) {
          connectSse();
        } else {
          setLiveStatus('connected');
        }

        const currentLogin = stateRef.current.activeLogin;
        const sseHealthy = Boolean(es && es.readyState === EventSource.OPEN);
        if (currentLogin && (!sseHealthy || Date.now() - lastVerifyAt >= 40000)) {
          lastVerifyAt = Date.now();
          const verifyRes = await claimAccountSession({
            name: currentLogin.name,
            position: currentLogin.position,
            shift: currentLogin.shift,
            loginId: currentLogin.id,
            deviceId: deviceIdRef.current,
            deviceLabel: getDeviceLabel(),
            sessionToken: sessionTokenRef.current || undefined,
            verifyOnly: true,
          });
          if (!closed && !verifyRes.ok && (verifyRes.code === 'SESSION_REVOKED' || verifyRes.code === 'ALREADY_LOGGED_IN')) {
            clearLocalSessionAfterForceEvent(
              verifyRes.error || 'Sesi akun Anda telah diakhiri oleh Admin.'
            );
            return;
          }
          if (!closed && verifyRes.ok) {
            if (verifyRes.sessionToken) {
              sessionTokenRef.current = verifyRes.sessionToken;
            }
            if (Array.isArray(verifyRes.activeSessions)) {
              setActiveSessions(verifyRes.activeSessions);
            }
          }
        }

        const bootMismatch = Boolean(
          ping.serverBootId &&
            liveBootIdRef.current &&
            ping.serverBootId !== liveBootIdRef.current
        );
        if (bootMismatch || !ping.initialized || ping.version !== liveVersionRef.current) {
          const full = await fetchLiveState();
          if (closed || !full) return;
          if (full.serverBootId) {
            liveBootIdRef.current = full.serverBootId;
          }
          if (full.initialized && full.state) {
            liveVersionRef.current = full.version;
            setState((prev) => {
              const merged = mergeRemoteIntoLocalState(prev, full.state, {
                deletedSarprasIds: full.deletedSarprasIds,
                deletedVehicleIds: full.deletedVehicleIds,
                deletedEmployeeIds: full.deletedEmployeeIds,
                deletedArchiveIds: full.deletedArchiveIds,
                deletedRequestIds: full.deletedRequestIds,
                deletedRdkkIds: full.deletedRdkkIds,
              });
              stateRef.current = merged;
              return merged;
            });
            setLiveTimeLabel(formatWibShort(full.updatedAt));
          } else if (!full.initialized) {
            liveVersionRef.current = 0;
            bootstrapServerIfEmpty();
          }
        }
      } finally {
        reconcileInFlight = false;
      }
    };

    connectSse();

    const handleOnline = () => {
      if (!es || es.readyState === EventSource.CLOSED) {
        connectSse();
      } else {
        setLiveStatus('connected');
      }
      void reconcileWithServer(true);
    };
    const handleOffline = () => {
      setLiveStatus('offline');
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void reconcileWithServer(false);
      }
    };
    const handleFocus = () => {
      void reconcileWithServer(false);
    };

    const healthTimer = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      const sseOpen = Boolean(es && es.readyState === EventSource.OPEN);
      if (sseOpen && Date.now() - lastReconcileAt < 45000) return;
      void reconcileWithServer(false);
    }, 20000);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      closed = true;
      window.clearInterval(healthTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (es) {
        es.close();
      }
    };
  }, [ready, applyCentralGasConfig, formatWibShort, notify, clearLocalSessionAfterForceEvent]);

  // Update active presence whenever device portal login changes
  useEffect(() => {
    if (!ready) return;
    void updateLivePresence({
      clientId: liveClientIdRef.current,
      userName: state.activeLogin?.name || 'Portal Login',
      position: state.activeLogin?.position || '-',
      shift: state.activeLogin?.shift || '-',
    });
  }, [
    ready,
    state.activeLogin?.id,
    state.activeLogin?.name,
    state.activeLogin?.position,
    state.activeLogin?.shift,
  ]);

  // Debounce heavy IndexedDB persistence (600ms) while keeping device session metadata instant
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => {
      void saveStoredState(state);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [ready, state]);

  useEffect(() => {
    if (!ready) return;
    if (state.activeLogin) {
      saveDeviceSession({
        activeLogin: state.activeLogin,
        role: role === 'pengawas' ? 'pengawas' : 'kasir',
        activeTab,
        deviceId: deviceIdRef.current,
        sessionToken: sessionTokenRef.current || undefined,
        savedAt: new Date().toISOString(),
      });
    } else {
      saveDeviceSession(null);
    }
  }, [ready, state.activeLogin, role, activeTab]);

  // Flush session synchronously when browser tab or installed PWA is closed/backgrounded
  useEffect(() => {
    if (!ready) return;
    const flushSession = () => {
      const current = stateRef.current;
      void saveStoredState(current);
      if (current.activeLogin) {
        saveDeviceSession({
          activeLogin: current.activeLogin,
          role: roleRef.current === 'pengawas' ? 'pengawas' : 'kasir',
          activeTab: activeTabRef.current,
          deviceId: deviceIdRef.current,
          sessionToken: sessionTokenRef.current || undefined,
          savedAt: new Date().toISOString(),
        });
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushSession();
      }
    };
    window.addEventListener('pagehide', flushSession);
    window.addEventListener('beforeunload', flushSession);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', flushSession);
      window.removeEventListener('beforeunload', flushSession);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [ready]);

  // Live clock
  useEffect(() => {
    const update = () => {
      const now = new Date();
      setClockText(
        now.toLocaleTimeString('id-ID', {
          timeZone: 'Asia/Jakarta',
          hour12: false,
        }) + ' WIB'
      );
      setDateText(
        now.toLocaleDateString('id-ID', {
          timeZone: 'Asia/Jakarta',
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })
      );
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, []);

  const visibleNavItems = useMemo(
    () => NAV_ITEMS.filter((item) => permissions.allowedTabs.includes(item.id)),
    [permissions.allowedTabs]
  );

  useEffect(() => {
    if (!visibleNavItems.some((item) => item.id === activeTab)) {
      setActiveTab(visibleNavItems[0]?.id || 'dashboard');
    }
  }, [visibleNavItems, activeTab]);

  useEffect(() => {
    if (!isAdminAuthenticated) {
      setLiveMonitorOpen(false);
      setCloudModalOpen(false);
      setLegacyImportOpen(false);
      setAbsensiSubTab((prev) => (prev === 'gps' ? 'jadwal' : prev));
    }
  }, [isAdminAuthenticated]);

  const currentMeta = useMemo(
    () => NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0],
    [activeTab]
  );

  const pendingSyncCount = useMemo(() => countPendingSync(state), [state]);

  const appendAudit = (
    draft: AppState,
    action: string,
    refId: string,
    detail: string,
    activeRole: Role
  ): AppState => ({
    ...draft,
    auditLogs: [
      {
        id: genIdempotencyKey('AUD'),
        date: new Date().toISOString(),
        role: activeRole,
        action,
        refId,
        detail,
        shiftId: draft.activeShift?.id || draft.activeLogin?.id || '',
        shiftLabel: draft.activeLogin?.shift || 'Shift Harian',
        loginId: draft.activeLogin?.id || '',
        userName: draft.activeLogin?.name || draft.activeShift?.openedBy || activeRole,
        userPosition: draft.activeLogin?.position || activeRole,
        syncStatus: 'pending',
      },
      ...draft.auditLogs.slice(0, 1999),
    ],
  });

  const applyCashLog = (
    draft: AppState,
    book: 'retail' | 'simpin' | 'subsidi',
    type: 'Masuk' | 'Keluar',
    amount: number,
    refId: string,
    note: string
  ): AppState => {
    const amt = Math.max(0, safeNum(amount, 0));
    if (amt <= 0) return draft;
    return {
      ...draft,
      cashBooks: {
        ...draft.cashBooks,
        [book]: Math.max(0, safeNum(draft.cashBooks[book]) + (type === 'Masuk' ? amt : -amt)),
      },
      cashLogs: [
        {
          id: genIdempotencyKey('CSH'),
          date: new Date().toISOString(),
          book,
          type,
          amount: amt,
          refId,
          note,
          syncStatus: 'pending',
        },
        ...draft.cashLogs,
      ],
    };
  };

  // Auth handlers
  const handleRoleChange = (nextRole: Role) => {
    if (nextRole === 'admin' && !adminToken) {
      setAuthModalMode(needsAdminSetup ? 'setup' : 'login');
      return;
    }
    if (role === 'admin' && nextRole !== 'admin' && adminToken) {
      void fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      }).catch(() => {});
      setAdminToken(null);
      adminTokenRef.current = null;
      setAdminUsername(null);
      const next = appendAudit(stateRef.current, 'Logout Admin', 'admin', `Kembali ke peran ${nextRole}`, nextRole);
      stateRef.current = next;
      setState(next);
      emitLiveDelta('audit', `Admin keluar ke peran ${nextRole}`, { auditLogs: next.auditLogs.slice(0, 1) });
    }
    setRole(nextRole);
    notify(
      `Peran aktif: ${nextRole === 'admin' ? 'Manager (Admin)' : nextRole === 'pengawas' ? 'Pengawas (Read-Only)' : 'Operasional'}`,
      'info'
    );
  };

  const handleAdminSetup = async (
    username: string,
    password: string,
    options?: { silent?: boolean }
  ) => {
    try {
      const res = await fetch('/api/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        token?: string;
        username?: string;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.token) {
        return { ok: false, error: json.error || 'Gagal membuat akun Admin.' };
      }
      setNeedsAdminSetup(false);
      setAdminToken(json.token);
      adminTokenRef.current = json.token;
      setAdminUsername(json.username || username);
      setRole('admin');
      setAuthModalMode(null);
      const next = appendAudit(
        stateRef.current,
        'Setup Admin',
        json.username || username,
        'Akun Admin pertama berhasil dibuat',
        'admin'
      );
      stateRef.current = next;
      setState(next);
      emitLiveDelta('audit', 'Setup Admin selesai', { auditLogs: next.auditLogs.slice(0, 1) });
      if (!options?.silent) {
        notify('Akun Admin berhasil dibuat dan aktif.');
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'Gagal menghubungi server autentikasi.' };
    }
  };

  const handleAdminLogin = async (
    username: string,
    password: string,
    options?: { silent?: boolean }
  ) => {
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        token?: string;
        username?: string;
        error?: string;
        needsSetup?: boolean;
      };
      if (json.needsSetup) {
        setNeedsAdminSetup(true);
        if (!options?.silent) {
          setAuthModalMode('setup');
        }
        return { ok: false, needsSetup: true, error: json.error };
      }
      if (!res.ok || !json.ok || !json.token) {
        return { ok: false, error: json.error || 'Username atau password salah.' };
      }
      setAdminToken(json.token);
      adminTokenRef.current = json.token;
      setAdminUsername(json.username || username);
      setRole('admin');
      setAuthModalMode(null);
      const next = appendAudit(
        stateRef.current,
        'Login Admin',
        json.username || username,
        'Login terverifikasi server',
        'admin'
      );
      stateRef.current = next;
      setState(next);
      emitLiveDelta('audit', `Admin ${json.username || username} masuk`, {
        auditLogs: next.auditLogs.slice(0, 1),
      });
      if (!options?.silent) {
        notify('Login Admin berhasil.');
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'Gagal menghubungi server autentikasi.' };
    }
  };

  const handleAdminLogout = () => {
    if (adminToken) {
      void fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      }).catch(() => {});
    }
    setAdminToken(null);
    adminTokenRef.current = null;
    setAdminUsername(null);
    setRole('kasir');
    const next = appendAudit(stateRef.current, 'Logout Admin', 'admin', 'Keluar dari sesi Admin', 'kasir');
    stateRef.current = next;
    setState(next);
    emitLiveDelta('audit', 'Logout Admin', { auditLogs: next.auditLogs.slice(0, 1) });
    notify('Logout Admin berhasil.', 'info');
  };

  const handleChangePassword = async (oldPassword: string, newPassword: string) => {
    if (!adminToken) return { ok: false, error: 'Sesi Admin tidak aktif.' };
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ oldPassword, newPassword }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        return { ok: false, error: json.error || 'Gagal memperbarui password.' };
      }
      setAuthModalMode(null);
      const next = appendAudit(
        stateRef.current,
        'Ganti Password Admin',
        adminUsername || 'admin',
        'Password diperbarui di server',
        'admin'
      );
      stateRef.current = next;
      setState(next);
      emitLiveDelta('audit', 'Password Admin diperbarui', { auditLogs: next.auditLogs.slice(0, 1) });
      notify('Password Admin berhasil diperbarui.');
      return { ok: true };
    } catch {
      return { ok: false, error: 'Gagal menghubungi server.' };
    }
  };

  // Safe thermal print helper (pure React rendering — zero innerHTML)
  const triggerPrint = useCallback((content: string) => {
    setPrintContent(content);
    setTimeout(() => {
      window.print();
    }, 80);
  }, []);

  // Cloud Sync actions (Single central cooperative account managed strictly by Admin)
  const handleSaveGasUrl = async (url: string) => {
    if (!isAdminAuthenticated) {
      notify(
        'Hanya Admin terverifikasi yang dapat mengatur atau mengubah akun Google Drive & Spreadsheet pusat.',
        'error'
      );
      return;
    }
    const trimmed = url.trim();
    const res = await publishLiveDelta({
      clientId: liveClientIdRef.current,
      action: 'settings',
      summary: trimmed
        ? 'Akun pusat Google Drive & Spreadsheet diperbarui oleh Admin'
        : 'Koneksi akun pusat Google Drive & Spreadsheet dihapus oleh Admin',
      sharedGasUrl: trimmed,
      state: {},
      adminToken: adminTokenRef.current,
    });
    if (!res.ok) {
      notify('Gagal menyimpan URL akun pusat ke server.', 'error');
      return;
    }
    const nextCfg = { ...gasConfigRef.current, url: trimmed, autoSync: Boolean(trimmed) };
    gasConfigRef.current = nextCfg;
    setGasConfig(nextCfg);
    setCentralGasSource(trimmed ? 'admin' : 'none');
    await saveStoredGasConfig(nextCfg);
    notify(
      trimmed
        ? 'Akun pusat Google Drive & Spreadsheet tersimpan dan otomatis aktif di seluruh perangkat.'
        : 'Koneksi akun pusat berhasil dilepas.'
    );
  };

  const captureSyncedIds = (snapshot: AppState) => ({
    tx: new Set(snapshot.transactions.filter((x) => x.syncStatus === 'pending').map((x) => x.id)),
    sub: new Set(snapshot.subsidyRecords.filter((x) => x.syncStatus === 'pending').map((x) => x.id)),
    rdkk: new Set((snapshot.rdkkRecipients || []).filter((x) => x.syncStatus === 'pending').map((x) => x.id)),
    att: new Set(snapshot.attendance.filter((x) => x.syncStatus === 'pending').map((x) => x.id)),
    emp: new Set((snapshot.employees || []).filter((x) => x.syncStatus === 'pending').map((x) => x.id)),
    prod: new Set((snapshot.products || []).filter((x) => x.syncStatus === 'pending').map((x) => x.id)),
    mem: new Set((snapshot.members || []).filter((x) => x.syncStatus === 'pending').map((x) => x.id)),
    loan: new Set((snapshot.loans || []).filter((x) => x.syncStatus === 'pending').map((x) => x.id)),
    csh: new Set((snapshot.cashLogs || []).filter((x) => x.syncStatus === 'pending').map((x) => x.id)),
    sar: new Set(snapshot.sarpras.filter((x) => x.syncStatus === 'pending').map((x) => x.id)),
    veh: new Set((snapshot.vehicles || []).filter((x) => x.syncStatus === 'pending').map((x) => x.id)),
    vlg: new Set((snapshot.vehicleLogs || []).filter((x) => x.syncStatus === 'pending').map((x) => x.id)),
    stk: new Set(snapshot.stockLogs.filter((x) => x.syncStatus === 'pending').map((x) => x.id)),
    grc: new Set((snapshot.goodsReceipts || []).filter((x) => x.syncStatus === 'pending').map((x) => x.id)),
    openShiftId: snapshot.activeShift?.syncStatus === 'pending' ? snapshot.activeShift.id : null,
    shf: new Set(snapshot.shifts.filter((x) => x.syncStatus === 'pending').map((x) => x.id)),
    activeLoginId: snapshot.activeLogin?.syncStatus === 'pending' ? snapshot.activeLogin.id : null,
    lgn: new Set(snapshot.loginLogs.filter((x) => x.syncStatus === 'pending').map((x) => x.id)),
    aud: new Set(snapshot.auditLogs.filter((x) => x.syncStatus === 'pending').map((x) => x.id)),
    ars: new Set(snapshot.reportArchives.filter((x) => x.syncStatus === 'pending').map((x) => x.id)),
    req: new Set((snapshot.adminRequests || []).filter((x) => x.syncStatus === 'pending').map((x) => x.id)),
  });

  const markSyncedByIds = useCallback(
    (ids: ReturnType<typeof captureSyncedIds>) => {
      const prev = stateRef.current;
      const next: AppState = {
        ...prev,
        transactions: prev.transactions.map((x) => (ids.tx.has(x.id) ? { ...x, syncStatus: 'synced' } : x)),
        subsidyRecords: prev.subsidyRecords.map((x) =>
          ids.sub.has(x.id) ? { ...x, syncStatus: 'synced' } : x
        ),
        rdkkRecipients: (prev.rdkkRecipients || []).map((x) =>
          ids.rdkk.has(x.id) ? { ...x, syncStatus: 'synced' } : x
        ),
        attendance: prev.attendance.map((x) => (ids.att.has(x.id) ? { ...x, syncStatus: 'synced' } : x)),
        employees: (prev.employees || []).map((x) =>
          ids.emp.has(x.id) ? { ...x, syncStatus: 'synced' } : x
        ),
        products: (prev.products || []).map((x) =>
          ids.prod.has(x.id) ? { ...x, syncStatus: 'synced' } : x
        ),
        members: (prev.members || []).map((x) =>
          ids.mem.has(x.id) ? { ...x, syncStatus: 'synced' } : x
        ),
        loans: (prev.loans || []).map((x) =>
          ids.loan.has(x.id) ? { ...x, syncStatus: 'synced' } : x
        ),
        cashLogs: (prev.cashLogs || []).map((x) =>
          ids.csh.has(x.id) ? { ...x, syncStatus: 'synced' } : x
        ),
        sarpras: prev.sarpras.map((x) => (ids.sar.has(x.id) ? { ...x, syncStatus: 'synced' } : x)),
        vehicles: (prev.vehicles || []).map((x) =>
          ids.veh.has(x.id) ? { ...x, syncStatus: 'synced' } : x
        ),
        vehicleLogs: (prev.vehicleLogs || []).map((x) =>
          ids.vlg.has(x.id) ? { ...x, syncStatus: 'synced' } : x
        ),
        stockLogs: prev.stockLogs.map((x) => (ids.stk.has(x.id) ? { ...x, syncStatus: 'synced' } : x)),
        goodsReceipts: (prev.goodsReceipts || []).map((x) =>
          ids.grc.has(x.id) ? { ...x, syncStatus: 'synced' } : x
        ),
        activeShift:
          prev.activeShift && ids.openShiftId && prev.activeShift.id === ids.openShiftId
            ? { ...prev.activeShift, syncStatus: 'synced' }
            : prev.activeShift,
        shifts: prev.shifts.map((x) => (ids.shf.has(x.id) ? { ...x, syncStatus: 'synced' } : x)),
        activeLogin:
          prev.activeLogin && ids.activeLoginId && prev.activeLogin.id === ids.activeLoginId
            ? { ...prev.activeLogin, syncStatus: 'synced' }
            : prev.activeLogin,
        loginLogs: prev.loginLogs.map((x) => (ids.lgn.has(x.id) ? { ...x, syncStatus: 'synced' } : x)),
        auditLogs: prev.auditLogs.map((x) => (ids.aud.has(x.id) ? { ...x, syncStatus: 'synced' } : x)),
        reportArchives: prev.reportArchives.map((x) =>
          ids.ars.has(x.id) ? { ...x, syncStatus: 'synced' } : x
        ),
        adminRequests: (prev.adminRequests || []).map((x) =>
          ids.req.has(x.id) ? { ...x, syncStatus: 'synced' } : x
        ),
      };
      stateRef.current = next;
      setState(next);

      emitLiveDelta('sync-status', '', {
        transactions: next.transactions.filter((x) => ids.tx.has(x.id)),
        subsidyRecords: next.subsidyRecords
          .filter((x) => ids.sub.has(x.id))
          .map((x) => ({ ...x, ktpPhoto: '', kkPhoto: '', selfiePhoto: '' })),
        rdkkRecipients: (next.rdkkRecipients || []).filter((x) => ids.rdkk.has(x.id)),
        attendance: next.attendance
          .filter((x) => ids.att.has(x.id))
          .map((x) => ({ ...x, photo: '' })),
        employees: (next.employees || []).filter((x) => ids.emp.has(x.id)),
        products: (next.products || []).filter((x) => ids.prod.has(x.id)),
        members: (next.members || []).filter((x) => ids.mem.has(x.id)),
        loans: (next.loans || []).filter((x) => ids.loan.has(x.id)),
        cashLogs: (next.cashLogs || []).filter((x) => ids.csh.has(x.id)),
        sarpras: next.sarpras
          .filter((x) => ids.sar.has(x.id))
          .map((x) => ({ ...x, foto: '' })),
        vehicles: (next.vehicles || [])
          .filter((x) => ids.veh.has(x.id))
          .map((x) => ({ ...x, foto: '' })),
        vehicleLogs: (next.vehicleLogs || [])
          .filter((x) => ids.vlg.has(x.id))
          .map((x) => ({ ...x, photo: '' })),
        stockLogs: next.stockLogs.filter((x) => ids.stk.has(x.id)),
        goodsReceipts: (next.goodsReceipts || []).filter((x) => ids.grc.has(x.id)),
        ...(next.activeShift && ids.openShiftId === next.activeShift.id
          ? { activeShift: { ...next.activeShift, selfiePhoto: '' } }
          : {}),
        shifts: next.shifts
          .filter((x) => ids.shf.has(x.id))
          .map((x) => ({
            ...x,
            closeSelfiePhoto: '',
            strukPhoto: '',
            tokenListrikPhoto: '',
            cctvPhoto: '',
            buktiTransferPhoto: '',
          })),
        loginLogs: next.loginLogs
          .filter((x) => ids.lgn.has(x.id))
          .map((x) => ({ ...x, photo: '' })),
        auditLogs: next.auditLogs.filter((x) => ids.aud.has(x.id)),
        reportArchives: next.reportArchives.filter((x) => ids.ars.has(x.id)),
        adminRequests: (next.adminRequests || []).filter((x) => ids.req.has(x.id)),
      });
    },
    [emitLiveDelta]
  );

  const runBackgroundSync = useCallback(
    async (
      snapshot: AppState,
      options?: { successMessage?: string; failureMessage?: string; silent?: boolean }
    ) => {
      const targetUrl = gasConfigRef.current.url.trim();
      if (!targetUrl || !navigator.onLine || autoSyncInFlightRef.current || tenantMismatchRef.current) {
        return false;
      }
      if (countPendingSync(snapshot) === 0) return false;
      autoSyncInFlightRef.current = true;
      const uploadedIds = captureSyncedIds(snapshot);
      try {
        const res = await pushCloudViaProxy(
          undefined,
          snapshot,
          tenantRef.current.apiToken || undefined,
          adminTokenRef.current || undefined,
          tenantRef.current.tenantId
        );
        if (!res.ok) {
          if (res.errorCode === 'TENANT_MISMATCH') {
            setTenantMismatchError(
              res.error || 'TENANT_MISMATCH: Spreadsheet tidak cocok dengan tenant perangkat ini.'
            );
            notify(res.error || 'TENANT_MISMATCH — antrean outbox diblokir.', 'error');
            return false;
          }
          if (!options?.silent && options?.failureMessage) {
            notify(options.failureMessage, 'warning');
          }
          return false;
        }
        const nextCfg = {
          ...gasConfigRef.current,
          url: targetUrl,
          autoSync: true,
          lastSync: new Date().toISOString(),
        };
        gasConfigRef.current = nextCfg;
        setGasConfig(nextCfg);
        await saveStoredGasConfig(nextCfg);
        markSyncedByIds(uploadedIds);
        if (!options?.silent && options?.successMessage) {
          notify(options.successMessage);
        }
        return true;
      } catch {
        if (!options?.silent && options?.failureMessage) {
          notify(options.failureMessage, 'warning');
        }
        return false;
      } finally {
        autoSyncInFlightRef.current = false;
      }
    },
    [markSyncedByIds, notify]
  );

  // Automatic debounced background sync for every recorded action (Kasir, Pengawas, and Admin)
  useEffect(() => {
    if (
      !ready ||
      (!state.activeLogin && !isAdminAuthenticated) ||
      !gasConfig.url ||
      pendingSyncCount <= 0 ||
      syncing ||
      Boolean(tenantMismatchError)
    ) {
      return;
    }
    if (!navigator.onLine) return;
    if (autoSyncTimerRef.current) {
      window.clearTimeout(autoSyncTimerRef.current);
    }
    autoSyncTimerRef.current = window.setTimeout(() => {
      void runBackgroundSync(stateRef.current, { silent: true });
    }, 4000);
    return () => {
      if (autoSyncTimerRef.current) {
        window.clearTimeout(autoSyncTimerRef.current);
        autoSyncTimerRef.current = null;
      }
    };
  }, [
    ready,
    state.activeLogin,
    isAdminAuthenticated,
    gasConfig.url,
    pendingSyncCount,
    syncing,
    tenantMismatchError,
    runBackgroundSync,
  ]);

  // Keep central Google Drive/Sheets config fresh and auto-flush pending queue on reconnect/resume
  useEffect(() => {
    if (!ready) return;
    const refreshAndFlush = () => {
      if (!navigator.onLine) return;
      void fetch('/api/cloud/status')
        .then((r) => r.json())
        .then(
          async (data: {
            ok?: boolean;
            sharedGasUrl?: string;
            source?: 'env' | 'admin' | 'none';
            hasServerToken?: boolean;
          }) => {
            if (!data?.ok) return;
            await applyCentralGasConfig(data.sharedGasUrl, data.source, data.hasServerToken);
            const activeTarget = (gasConfigRef.current.url || tenantRef.current.gasWebAppUrl).trim();
            if (activeTarget && !tenantMismatchRef.current) {
              void flushOutboxQueue({
                tenantId: tenantRef.current.tenantId,
                endpointUrl: activeTarget,
                syncToken: tenantRef.current.apiToken || undefined,
                adminToken: adminTokenRef.current || undefined,
              }).then((obxRes) => {
                if (obxRes.errorCode === 'TENANT_MISMATCH') {
                  setTenantMismatchError(obxRes.error || 'TENANT_MISMATCH');
                }
              });
            }
            if (
              gasConfigRef.current.url &&
              (stateRef.current.activeLogin || isAdminAuthenticated) &&
              countPendingSync(stateRef.current) > 0
            ) {
              void runBackgroundSync(stateRef.current, { silent: true });
            }
          }
        )
        .catch(() => {
          // ignore transient network failure
        });
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') refreshAndFlush();
    };
    window.addEventListener('online', refreshAndFlush);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('online', refreshAndFlush);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [ready, isAdminAuthenticated, applyCentralGasConfig, runBackgroundSync]);

  const handleSyncNow = async (urlInput: string, syncToken: string) => {
    if (tenantMismatchRef.current) {
      notify('Sinkronisasi diblokir karena TENANT_MISMATCH. Periksa koneksi di tab Aktivasi.', 'error');
      return;
    }
    const targetUrl = (urlInput || gasConfigRef.current.url).trim();
    if (!targetUrl) {
      notify(
        isAdminAuthenticated
          ? 'Atur URL Web App Apps Script (/exec) satu kali agar semua pengguna tersambung ke akun yang sama.'
          : 'Akun pusat Google Drive & Spreadsheet belum diatur oleh Admin.',
        'warning'
      );
      return;
    }
    if (autoSyncInFlightRef.current) {
      notify('Sinkronisasi otomatis sedang berlangsung, tunggu beberapa detik lalu coba lagi.', 'info');
      return;
    }
    if (autoSyncTimerRef.current) {
      window.clearTimeout(autoSyncTimerRef.current);
      autoSyncTimerRef.current = null;
    }
    autoSyncInFlightRef.current = true;
    setSyncing(true);
    const snapshot = stateRef.current;
    const uploadedIds = captureSyncedIds(snapshot);
    try {
      const res = await pushCloudViaProxy(
        isAdminAuthenticated ? targetUrl : undefined,
        snapshot,
        syncToken || tenantRef.current.apiToken || undefined,
        adminToken || undefined,
        tenantRef.current.tenantId
      );
      if (!res.ok) {
        if (res.errorCode === 'TENANT_MISMATCH') {
          setTenantMismatchError(
            res.error || 'TENANT_MISMATCH: Spreadsheet tidak cocok dengan tenant perangkat ini.'
          );
        }
        notify(res.error || 'Sinkronisasi gagal.', 'error');
        return;
      }
      const nextCfg = { ...gasConfigRef.current, url: targetUrl, lastSync: new Date().toISOString() };
      gasConfigRef.current = nextCfg;
      setGasConfig(nextCfg);
      await saveStoredGasConfig(nextCfg);
      markSyncedByIds(uploadedIds);
      const obxRes = await flushOutboxQueue({
        tenantId: tenantRef.current.tenantId,
        endpointUrl: targetUrl,
        syncToken: syncToken || tenantRef.current.apiToken || undefined,
        adminToken: adminToken || undefined,
      });
      if (obxRes.errorCode === 'TENANT_MISMATCH') {
        setTenantMismatchError(obxRes.error || 'TENANT_MISMATCH');
      }
      const totalSynced = (res.syncedCount || 0) + obxRes.flushed;
      notify(
        totalSynced
          ? `${totalSynced} item tersinkron ke akun pusat Google Sheets & Drive.`
          : 'Semua data sudah tersinkron dengan akun pusat.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      notify(
        /aborted|timeout/i.test(msg)
          ? 'Koneksi ke Google Apps Script terlalu lama (timeout). Tunggu beberapa detik lalu coba kirim ulang.'
          : msg || 'Gagal mengirim data ke akun pusat.',
        'error'
      );
    } finally {
      autoSyncInFlightRef.current = false;
      setSyncing(false);
    }
  };

  const handlePullLive = async (urlInput: string, syncToken: string) => {
    if (tenantMismatchRef.current) {
      notify('Tarik data & auto-merge diblokir karena TENANT_MISMATCH.', 'error');
      return;
    }
    const targetUrl = (urlInput || gasConfigRef.current.url).trim();
    if (!targetUrl) {
      notify(
        isAdminAuthenticated
          ? 'Atur URL Web App Apps Script (/exec) terlebih dahulu.'
          : 'Akun pusat Google Drive & Spreadsheet belum diatur oleh Admin.',
        'warning'
      );
      return;
    }
    if (autoSyncInFlightRef.current) {
      notify('Sinkronisasi sedang berlangsung, tunggu beberapa detik lalu coba lagi.', 'info');
      return;
    }
    if (autoSyncTimerRef.current) {
      window.clearTimeout(autoSyncTimerRef.current);
      autoSyncTimerRef.current = null;
    }
    autoSyncInFlightRef.current = true;
    setPulling(true);
    try {
      const res = await pullCloudViaProxy(
        isAdminAuthenticated ? targetUrl : undefined,
        stateRef.current,
        syncToken || tenantRef.current.apiToken || undefined,
        adminToken || undefined,
        tenantRef.current.tenantId
      );
      if (!res.ok || !res.nextState) {
        if (res.errorCode === 'TENANT_MISMATCH') {
          setTenantMismatchError(
            res.error || 'TENANT_MISMATCH: Auto-merge diblokir demi mencegah pencampuran data.'
          );
        }
        notify(res.error || 'Gagal menarik data live.', 'error');
        return;
      }
      const pulledState = res.nextState;
      stateRef.current = pulledState;
      setState(pulledState);
      void saveStoredState(pulledState);
      const { activeLogin: _omitLogin, ...pulledPayload } = pulledState;
      emitLiveDelta('cloud-pull', 'Data live ditarik dari Google Sheets', pulledPayload);
      const timeStr = new Date().toLocaleTimeString('id-ID', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
      });
      setLiveTimeLabel(`${timeStr} WIB`);
      notify('Data live berhasil diperbarui dari Google Sheets.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      notify(
        /aborted|timeout/i.test(msg)
          ? 'Koneksi ke Google Apps Script terlalu lama (timeout). Tunggu beberapa detik lalu coba tarik ulang.'
          : msg || 'Gagal menarik data live dari Google Sheets.',
        'error'
      );
    } finally {
      autoSyncInFlightRef.current = false;
      setPulling(false);
    }
  };

  // Multi-tenant switch & reset handlers
  const handleActivateTenant = useCallback(
    async (nextTenant: TenantConfig) => {
      const prevLogin = stateRef.current.activeLogin;
      const switched = await switchTenant(nextTenant);
      replaceTenantConfig(switched.config);
      setTenantMismatchError(null);
      setMarketplaceOrders([]);
      const baseState = switched.state ? normalizeState(switched.state) : createDefaultState();
      const freshState: AppState = prevLogin
        ? { ...baseState, activeLogin: prevLogin }
        : baseState;
      stateRef.current = freshState;
      setState(freshState);
      const nextGas: GasConfig = {
        ...switched.gasConfig,
        url: switched.config.gasWebAppUrl || switched.gasConfig.url || '',
        autoSync: Boolean(switched.config.gasWebAppUrl || switched.gasConfig.url),
      };
      gasConfigRef.current = nextGas;
      setGasConfig(nextGas);
      if (adminTokenRef.current) {
        void fetch('/api/cloud/save-mart-link', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminTokenRef.current}`,
          },
          body: JSON.stringify({
            martAppUrl: switched.config.martAppUrl || '',
            martProfile: {
              tenantId: switched.config.tenantId,
              coopName: switched.config.coopName,
              coopTagline: switched.config.coopTagline,
              coopAddress: switched.config.coopAddress,
              themeColor: switched.config.themeColor,
              accentColor: switched.config.accentColor,
            },
          }),
        }).catch(() => {});
      }
    },
    [replaceTenantConfig]
  );

  const handleResetToDemo = useCallback(async () => {
    const oldTenantId = tenantRef.current.tenantId;
    const prevLogin = stateRef.current.activeLogin;
    if (oldTenantId && oldTenantId !== 'demo') {
      await clearTenantData(oldTenantId);
    }
    const demoCfg = resetTenantConfigToDemo();
    const switched = await switchTenant({ ...DEFAULT_DEMO_TENANT, ...demoCfg });
    replaceTenantConfig(switched.config);
    setTenantMismatchError(null);
    setMarketplaceOrders([]);
    const baseState = switched.state ? normalizeState(switched.state) : createDefaultState();
    const freshState: AppState = prevLogin ? { ...baseState, activeLogin: prevLogin } : baseState;
    stateRef.current = freshState;
    setState(freshState);
    const nextGas: GasConfig = { url: '', autoSync: false, lastSync: '' };
    gasConfigRef.current = nextGas;
    setGasConfig(nextGas);
    setCentralGasSource('none');
  }, [replaceTenantConfig]);

  const catalogSyncTimerRef = useRef<number | null>(null);
  const syncPublicCatalogSilent = useCallback((productsList: Product[]) => {
    const targetUrl = (gasConfigRef.current.url || tenantRef.current.gasWebAppUrl).trim();
    if (!targetUrl || !adminTokenRef.current || !navigator.onLine || tenantMismatchRef.current) return;
    if (catalogSyncTimerRef.current) {
      window.clearTimeout(catalogSyncTimerRef.current);
    }
    catalogSyncTimerRef.current = window.setTimeout(() => {
      catalogSyncTimerRef.current = null;
      const latestUrl = (gasConfigRef.current.url || tenantRef.current.gasWebAppUrl).trim();
      if (!latestUrl || !adminTokenRef.current || !navigator.onLine || tenantMismatchRef.current) return;
      void publishCatalogToCloud({
        url: latestUrl,
        syncToken: tenantRef.current.apiToken || undefined,
        tenantId: tenantRef.current.tenantId,
        adminToken: adminTokenRef.current,
        products: productsList,
      }).catch(() => {});
    }, 1500);
  }, []);

  useEffect(() => {
    return () => {
      if (catalogSyncTimerRef.current) {
        window.clearTimeout(catalogSyncTimerRef.current);
      }
    };
  }, []);

  const handleSaveMartLink = useCallback(
    async (martAppUrl: string) => {
      if (!isAdminAuthenticated || !adminTokenRef.current) {
        notify('Hanya Admin yang dapat menyimpan tautan aplikasi KDKMP Mart.', 'error');
        return;
      }
      const cleanUrl = martAppUrl.trim();
      const curTenant = tenantRef.current;
      try {
        const res = await fetch('/api/cloud/save-mart-link', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminTokenRef.current}`,
          },
          body: JSON.stringify({
            martAppUrl: cleanUrl,
            martProfile: {
              tenantId: curTenant.tenantId,
              coopName: curTenant.coopName,
              coopTagline: curTenant.coopTagline,
              coopAddress: curTenant.coopAddress,
              themeColor: curTenant.themeColor,
              accentColor: curTenant.accentColor,
            },
          }),
        });
        const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        if (!res.ok || !json.ok) {
          notify(json.error || 'Gagal menyimpan tautan KDKMP Mart.', 'error');
          return;
        }
        const nextTenant = { ...curTenant, martAppUrl: cleanUrl };
        tenantRef.current = nextTenant;
        replaceTenantConfig(nextTenant);

        const gasUrl = (gasConfigRef.current.url || curTenant.gasWebAppUrl).trim();
        if (gasUrl && navigator.onLine) {
          void fetch('/api/cloud/save-config', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${adminTokenRef.current}`,
            },
            body: JSON.stringify({
              url: gasUrl,
              syncToken: curTenant.apiToken || undefined,
              tenantId: curTenant.tenantId,
              config: {
                tenantId: curTenant.tenantId,
                coopName: curTenant.coopName,
                coopTagline: curTenant.coopTagline,
                coopAddress: curTenant.coopAddress,
                ownerEmail: curTenant.ownerEmail,
                themeColor: curTenant.themeColor,
                accentColor: curTenant.accentColor,
                martAppUrl: cleanUrl,
              },
            }),
          }).catch(() => {});
        }
        notify(
          cleanUrl
            ? 'Tautan KDKMP Mart berhasil disimpan & disinkronkan.'
            : 'Tautan KDKMP Mart dihapus.',
          'success'
        );
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Gagal menghubungi server.', 'error');
      }
    },
    [isAdminAuthenticated, replaceTenantConfig, notify]
  );

  const handlePublishCatalogToMart = useCallback(async () => {
    if (!isAdminAuthenticated || !adminTokenRef.current) {
      notify('Masuk sebagai Admin untuk menyinkronkan katalog ke KDKMP Mart.', 'error');
      return;
    }
    const productsList = stateRef.current.products || [];
    setPublishingCatalog(true);
    try {
      // Always update liveStore bridge first so /api/public/catalog has newest stock & visibility
      emitLiveDelta(
        'mart-catalog',
        `Sinkronisasi katalog KDKMP Mart (${productsList.length} SKU)`,
        { products: productsList },
        { flags: { changedProductIds: productsList.map((p) => p.id) } }
      );
      const targetUrl = (gasConfigRef.current.url || tenantRef.current.gasWebAppUrl).trim();
      if (!targetUrl) {
        const visibleCount = productsList.filter((p) => p.publishToMart !== false).length;
        notify(
          `${visibleCount} produk aktif tersedia di Server Bridge KDKMP Mart (/api/public/catalog).`,
          'success'
        );
        return;
      }
      const res = await publishCatalogToCloud({
        url: targetUrl,
        syncToken: tenantRef.current.apiToken || undefined,
        tenantId: tenantRef.current.tenantId,
        adminToken: adminTokenRef.current,
        products: productsList,
      });
      if (!res.ok) {
        if (res.errorCode === 'TENANT_MISMATCH') {
          setTenantMismatchError(res.error || 'TENANT_MISMATCH');
        }
        notify(res.error || 'Gagal menyinkronkan Katalog_Publik.', 'error');
        return;
      }
      const visibleCount = productsList.filter((p) => p.publishToMart !== false).length;
      notify(
        `${res.count} SKU disinkronkan ke tab Katalog_Publik & Server Bridge (${visibleCount} tampil di KDKMP Mart).`,
        'success'
      );
    } finally {
      setPublishingCatalog(false);
    }
  }, [isAdminAuthenticated, emitLiveDelta, notify]);

  const handleToggleProductMart = useCallback(
    (productId: string, nextPublish: boolean) => {
      if (!isAdminAuthenticated || readOnly) {
        notify('Hanya Admin terverifikasi yang dapat mengatur visibilitas produk KDKMP Mart.', 'error');
        return;
      }
      const prev = stateRef.current;
      const target = prev.products.find((p) => p.id === productId);
      if (!target) return;
      const updatedProd: Product = {
        ...target,
        publishToMart: nextPublish,
        syncStatus: 'pending',
      };
      const updatedProducts = prev.products.map((p) => (p.id === productId ? updatedProd : p));
      const next = appendAudit(
        { ...prev, products: updatedProducts },
        'Etalase KDKMP Mart',
        target.id,
        `${target.name} → ${nextPublish ? 'TAMPIL' : 'ARSIP'}`,
        role
      );
      stateRef.current = next;
      setState(next);
      void saveStoredState(next);
      emitLiveDelta(
        'mart-visibility',
        `${target.name} ${nextPublish ? 'ditampilkan di' : 'diarsipkan dari'} KDKMP Mart`,
        {
          products: [updatedProd],
          auditLogs: next.auditLogs.slice(0, 1),
        },
        { flags: { changedProductIds: [target.id] } }
      );
      void syncPublicCatalogSilent(updatedProducts);
      notify(
        `${target.name} sekarang berstatus ${nextPublish ? 'TAMPIL' : 'ARSIP'} di etalase KDKMP Mart.`,
        'success'
      );
    },
    [isAdminAuthenticated, readOnly, role, emitLiveDelta, syncPublicCatalogSilent, notify]
  );

  // Public Marketplace Orders (Server Bridge + Order_Marketplace tab) handlers
  const fetchMarketplaceOrders = useCallback(
    async (silent: boolean) => {
      const targetUrl = (gasConfigRef.current.url || tenantRef.current.gasWebAppUrl).trim();
      setMarketplaceLoading(true);
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (adminTokenRef.current) headers.Authorization = `Bearer ${adminTokenRef.current}`;
        const res = await fetch('/api/cloud/marketplace-orders', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            ...(targetUrl ? { url: targetUrl } : {}),
            syncToken: tenantRef.current.apiToken || undefined,
            tenantId: tenantRef.current.tenantId,
          }),
        });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          errorCode?: string;
          rows?: Array<Record<string, unknown>>;
        };
        if (!json.ok) {
          if (json.errorCode === 'TENANT_MISMATCH') {
            setTenantMismatchError(
              json.error || 'TENANT_MISMATCH: Akses Order_Marketplace diblokir.'
            );
          }
          if (!silent) {
            notify(json.error || 'Gagal memuat pesanan marketplace.', 'error');
          }
          return;
        }
        setTenantMismatchError(null);
        const parsed = normalizeMarketplaceRows(Array.isArray(json.rows) ? json.rows : []);
        setMarketplaceOrders(parsed);
        if (!silent) {
          const baruCount = parsed.filter((o) => o.statusOrder === 'BARU').length;
          notify(
            parsed.length > 0
              ? `${parsed.length} pesanan KDKMP Mart dimuat (${baruCount} berstatus BARU).`
              : 'Belum ada pesanan baru dari KDKMP Mart.',
            'info'
          );
        }
      } catch (err) {
        if (!silent) {
          notify(err instanceof Error ? err.message : 'Gagal menghubungi server.', 'error');
        }
      } finally {
        setMarketplaceLoading(false);
      }
    },
    [notify]
  );

  const handleRefreshMarketplaceOrders = useCallback(async () => {
    await fetchMarketplaceOrders(false);
  }, [fetchMarketplaceOrders]);

  useEffect(() => {
    if (
      (activeTab === 'pos' || activeTab === 'gudang') &&
      marketplaceOrders.length === 0 &&
      !marketplaceLoading &&
      !tenantMismatchError
    ) {
      void fetchMarketplaceOrders(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  const handleProcessMarketplaceOrder = useCallback(
    async (order: MarketplaceOrder) => {
      if (readOnly) return;
      if (tenantMismatchRef.current) {
        notify('TENANT_MISMATCH — tidak dapat memproses pesanan marketplace.', 'error');
        return;
      }
      if (order.statusOrder !== 'BARU') {
        notify(`Pesanan ${order.orderId} sudah berstatus ${order.statusOrder}.`, 'warning');
        return;
      }

      const prev = stateRef.current;
      const mappedItems: Array<{ productId: string; name: string; qty: number; price: number }> = [];
      for (const it of order.items) {
        const matched =
          (it.productId && prev.products.find((p) => p.id === it.productId)) ||
          (it.sku &&
            prev.products.find((p) => p.sku.trim().toUpperCase() === it.sku!.trim().toUpperCase())) ||
          prev.products.find((p) => p.name.trim().toLowerCase() === it.name.trim().toLowerCase());
        if (!matched) {
          notify(`Produk "${it.name}" tidak ditemukan di Gudang. Samakan SKU/nama terlebih dahulu.`, 'error');
          return;
        }
        if (safeNum(matched.stock) < it.qty) {
          notify(
            `Stok "${matched.name}" tidak mencukupi (tersedia ${matched.stock}, diminta ${it.qty}).`,
            'error'
          );
          return;
        }
        mappedItems.push({
          productId: matched.id,
          name: matched.name,
          qty: it.qty,
          price: it.price > 0 ? it.price : safeNum(matched.sellPrice),
        });
      }

      setMarketplaceProcessingId(order.orderId);
      const posRefId = genIdempotencyKey('TRX');
      const nowIso = new Date().toISOString();
      const cashierName = prev.activeLogin?.name || adminUsername || 'Kasir';
      const itemsSubtotal = mappedItems.reduce((sum, it) => sum + it.qty * it.price, 0);
      const deliveryFee =
        order.deliveryMode === 'PICKUP'
          ? 0
          : Math.max(0, Math.round(safeNum(order.deliveryFee, 0)));
      const total = itemsSubtotal + deliveryFee;
      const deliveryNoteLabel =
        deliveryFee > 0
          ? ` · Delivery${order.distanceKm ? ` ${order.distanceKm} km` : ''} (Transport ${formatRp(deliveryFee)})`
          : order.deliveryMode === 'PICKUP'
            ? ' · Ambil di Toko'
            : order.deliveryMode === 'DELIVERY'
              ? ` · Delivery${order.distanceKm ? ` ${order.distanceKm} km` : ''}`
              : '';
      const payMethodText = order.paymentMethod || '';
      const methodNorm: Transaction['method'] = /qris/i.test(payMethodText)
        ? 'QRIS'
        : /transfer|tf|bank/i.test(payMethodText)
          ? 'Transfer'
          : 'Tunai';

      const trxItems: Transaction['items'] = mappedItems.map((it) => ({
        id: it.productId,
        name: it.name,
        qty: it.qty,
        price: it.price,
      }));
      if (deliveryFee > 0) {
        trxItems.push({
          id: 'DELIVERY_FEE',
          name: order.distanceKm
            ? `Uang Transport / Delivery (${order.distanceKm} km)`
            : 'Uang Transport / Delivery',
          qty: 1,
          price: deliveryFee,
        });
      }

      const trx: Transaction = {
        id: posRefId,
        date: nowIso,
        items: trxItems,
        total,
        paid: total,
        change: 0,
        method: methodNorm,
        cashier: cashierName,
        paymentNote: `Order Marketplace ${order.orderId} (${order.customerName})${deliveryNoteLabel}`,
        syncStatus: 'pending',
      };

      const changedIds = mappedItems.map((it) => it.productId);
      const updatedProducts = prev.products.map((p) => {
        const hit = mappedItems.filter((it) => it.productId === p.id);
        if (hit.length === 0) return p;
        const totalDeduct = hit.reduce((s, it) => s + it.qty, 0);
        return { ...p, stock: Math.max(0, safeNum(p.stock) - totalDeduct), syncStatus: 'pending' as const };
      });

      const newStockLogs: StockLog[] = mappedItems.map((it) => ({
        id: genIdempotencyKey('STK'),
        date: nowIso,
        productId: it.productId,
        productName: it.name,
        type: 'Keluar',
        qty: it.qty,
        batch: '-',
        note: `Order Marketplace ${order.orderId} → ${posRefId}`,
        user: cashierName,
        syncStatus: 'pending',
      }));

      let next: AppState = {
        ...prev,
        products: updatedProducts,
        transactions: [trx, ...prev.transactions],
        stockLogs: [...newStockLogs, ...prev.stockLogs],
      };
      next = applyCashLog(
        next,
        'retail',
        'Masuk',
        total,
        posRefId,
        `Marketplace ${order.orderId} (${order.customerName})${deliveryFee > 0 ? ` + Transport ${formatRp(deliveryFee)}` : ''}`
      );
      next = appendAudit(
        next,
        'Order Marketplace → POS',
        posRefId,
        `${order.orderId} · ${order.customerName} · ${formatRp(total)}${deliveryNoteLabel}`,
        role
      );
      stateRef.current = next;
      setState(next);
      void saveStoredState(next);
      emitLiveDelta(
        'marketplace-order',
        `Order ${order.orderId} → ${posRefId}`,
        {
          products: updatedProducts.filter((p) => changedIds.includes(p.id)),
          transactions: [trx],
          stockLogs: newStockLogs,
          cashLogs: next.cashLogs.slice(0, 1),
          auditLogs: next.auditLogs.slice(0, 1),
        },
        { flags: { changedProductIds: changedIds } }
      );

      // Update status_order = SELESAI & pos_ref_id on Server Bridge + Google Sheets Order_Marketplace
      const targetUrl = (gasConfigRef.current.url || tenantRef.current.gasWebAppUrl).trim();
      let remoteUpdated = false;
      if (navigator.onLine) {
        try {
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (adminTokenRef.current) headers.Authorization = `Bearer ${adminTokenRef.current}`;
          const res = await fetch('/api/cloud/marketplace-complete', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              ...(targetUrl ? { url: targetUrl } : {}),
              syncToken: tenantRef.current.apiToken || undefined,
              tenantId: tenantRef.current.tenantId,
              orderId: order.orderId,
              posRefId,
              processedBy: cashierName,
              statusOrder: 'SELESAI',
            }),
          });
          const json = (await res.json().catch(() => ({}))) as { ok?: boolean; errorCode?: string; error?: string };
          if (json.ok) {
            remoteUpdated = true;
          } else if (json.errorCode === 'TENANT_MISMATCH') {
            setTenantMismatchError(json.error || 'TENANT_MISMATCH');
          }
        } catch {
          // Will fall back to tenant-isolated outbox queue below
        }
      }

      if (!remoteUpdated && targetUrl) {
        await enqueueOutboxItem({
          id: genIdempotencyKey('OBX'),
          tenantId: tenantRef.current.tenantId,
          endpointUrl: targetUrl,
          action: 'upsertBatch',
          payload: {
            sheet: 'Order_Marketplace',
            keyField: 'order_id',
            rows: [
              {
                order_id: order.orderId,
                status_order: 'SELESAI',
                pos_ref_id: posRefId,
                processed_by: cashierName,
                processed_at: nowIso,
              },
            ],
          },
        });
      }

      void syncPublicCatalogSilent(updatedProducts);

      setMarketplaceOrders((list) =>
        list.map((o) =>
          o.orderId === order.orderId
            ? {
                ...o,
                statusOrder: 'SELESAI',
                posRefId,
                processedBy: cashierName,
                processedAt: nowIso,
              }
            : o
        )
      );
      setMarketplaceProcessingId(null);
      notify(
        remoteUpdated
          ? targetUrl
            ? `Pesanan ${order.orderId} diproses ke POS (${posRefId}), stok dipotong & status SELESAI di Sheets.`
            : `Pesanan ${order.orderId} diproses ke POS (${posRefId}) & stok dipotong.`
          : `Pesanan ${order.orderId} masuk POS (${posRefId}) & stok dipotong. Pembaruan Sheets masuk antrean outbox.`,
        'success'
      );
    },
    [readOnly, adminUsername, role, emitLiveDelta, syncPublicCatalogSilent, notify]
  );

  // Domain mutation handlers
  const handleCheckout = (payload: {
    items: CartItem[];
    method: Transaction['method'];
    paid: number;
    cashier: string;
    transferNominal?: number;
    transferPhoto?: string;
    paymentRefCode?: string;
    paymentChannel?: string;
    paymentTimeText?: string;
    paymentSender?: string;
    paymentNote?: string;
  }) => {
    if (readOnly) return;
    const total = payload.items.reduce((s, it) => s + safeNum(it.qty) * safeNum(it.price), 0);
    const id = genIdempotencyKey('TRX');
    const change = payload.method === 'Tunai' ? Math.max(0, payload.paid - total) : 0;
    const paid = payload.method === 'Tunai' ? payload.paid : total;
    const trx: Transaction = {
      id,
      date: new Date().toISOString(),
      items: payload.items.map((it) => ({ ...it })),
      total,
      paid,
      change,
      method: payload.method,
      cashier: payload.cashier,
      ...(typeof payload.transferNominal === 'number' ? { transferNominal: payload.transferNominal } : {}),
      ...(payload.transferPhoto ? { transferPhoto: payload.transferPhoto } : {}),
      ...(payload.paymentRefCode ? { paymentRefCode: payload.paymentRefCode } : {}),
      ...(payload.paymentChannel ? { paymentChannel: payload.paymentChannel } : {}),
      ...(payload.paymentTimeText ? { paymentTimeText: payload.paymentTimeText } : {}),
      ...(payload.paymentSender ? { paymentSender: payload.paymentSender } : {}),
      ...(payload.paymentNote ? { paymentNote: payload.paymentNote } : {}),
      syncStatus: 'pending',
    };

    const prev = stateRef.current;
    const changedIds = payload.items.map((it) => it.id);
    const updatedProducts = prev.products.map((p) => {
      const match = payload.items.find((it) => it.id === p.id);
      return match ? { ...p, stock: Math.max(0, safeNum(p.stock) - match.qty), syncStatus: 'pending' as const } : p;
    });
    let next: AppState = {
      ...prev,
      products: updatedProducts,
      transactions: [trx, ...prev.transactions],
    };
    const proofLabel = payload.method === 'QRIS' ? 'Bukti QRIS' : 'Bukti TF';
    next = applyCashLog(next, 'retail', 'Masuk', total, id, `Penjualan POS (${payload.method})`);
    next = appendAudit(
      next,
      'POS Checkout',
      id,
      `${payload.method} ${formatRp(total)} (${payload.items.length} item)${
        typeof payload.transferNominal === 'number'
          ? ` · ${proofLabel} ${formatRp(payload.transferNominal)}${payload.transferNominal === total ? ' (Cocok)' : ' (Selisih)'}`
          : ''
      }${payload.paymentRefCode ? ` · Ref ${payload.paymentRefCode}` : ''}${
        payload.paymentChannel ? ` (${payload.paymentChannel})` : ''
      }`,
      role
    );
    stateRef.current = next;
    setState(next);

    emitLiveDelta(
      'checkout',
      `POS ${payload.method} ${formatRp(total)}`,
      {
        products: updatedProducts.filter((p) => changedIds.includes(p.id)),
        transactions: [trx],
        cashLogs: next.cashLogs.slice(0, 1),
        auditLogs: next.auditLogs.slice(0, 1),
      },
      { flags: { changedProductIds: changedIds } }
    );
    syncPublicCatalogSilent(updatedProducts);

    const receiptText = [
      `STRUK PENJUALAN ${tenantRef.current.coopName.toUpperCase()}`,
      ...(tenantRef.current.coopAddress ? [tenantRef.current.coopAddress] : []),
      `ID    : ${id}`,
      `Waktu : ${getCurrentWIBText()}`,
      `Kasir : ${payload.cashier}`,
      '--------------------------------',
      ...payload.items.map((it) => `${it.name} x${it.qty}  ${formatRp(it.price * it.qty)}`),
      '--------------------------------',
      `TOTAL   : ${formatRp(total)}`,
      `METODE  : ${payload.method}`,
      `BAYAR   : ${formatRp(paid)}`,
      `KEMBALI : ${formatRp(change)}`,
      ...(typeof payload.transferNominal === 'number'
        ? [
            `${payload.method === 'QRIS' ? 'QRIS    ' : 'BUKTI TF'}: ${formatRp(payload.transferNominal)} (${
              payload.transferNominal === total ? 'COCOK' : 'SELISIH'
            })`,
          ]
        : []),
      ...(payload.paymentRefCode ? [`KODE REF: ${payload.paymentRefCode}`] : []),
      ...(payload.paymentChannel ? [`KANAL   : ${payload.paymentChannel}`] : []),
      ...(payload.paymentSender ? [`PENGIRIM: ${payload.paymentSender}`] : []),
      ...(payload.paymentTimeText ? [`JAM BKT : ${payload.paymentTimeText}`] : []),
      ...(payload.paymentNote ? [`KET     : ${payload.paymentNote}`] : []),
      'Terima kasih!',
    ].join('\n');
    setReceipt({ title: 'Struk Transaksi', content: receiptText });
    notify('Transaksi berhasil disimpan.');
  };

  const handleSimpanan = (
    memberId: string,
    jenis: 'pokok' | 'wajib' | 'sukarela',
    type: 'Masuk' | 'Keluar',
    amount: number
  ) => {
    if (readOnly || amount <= 0) return;
    const prev = stateRef.current;
    const member = prev.members.find((m) => m.id === memberId);
    if (!member) return;
    if (type === 'Keluar' && safeNum(member.savings[jenis]) < amount) {
      notify('Saldo simpanan anggota tidak mencukupi.', 'error');
      return;
    }
    const id = genIdempotencyKey('SMP');
    const updatedMembers = prev.members.map((m) =>
      m.id === memberId
        ? {
            ...m,
            savings: {
              ...m.savings,
              [jenis]: safeNum(m.savings[jenis]) + (type === 'Masuk' ? amount : -amount),
            },
            syncStatus: 'pending' as const,
          }
        : m
    );
    let next: AppState = { ...prev, members: updatedMembers };
    next = applyCashLog(
      next,
      'simpin',
      type,
      amount,
      id,
      `${type === 'Masuk' ? 'Setor' : 'Tarik'} ${jenis} - ${member.name}`
    );
    next = appendAudit(
      next,
      `Simpanan ${type}`,
      id,
      `${member.name} · ${jenis} ${formatRp(amount)}`,
      role
    );
    stateRef.current = next;
    setState(next);

    emitLiveDelta(
      'simpanan',
      `Simpanan ${type} ${member.name} (${formatRp(amount)})`,
      {
        members: updatedMembers.filter((m) => m.id === memberId),
        cashLogs: next.cashLogs.slice(0, 1),
        auditLogs: next.auditLogs.slice(0, 1),
      },
      { flags: { changedMemberIds: [memberId] } }
    );
    notify('Mutasi simpanan berhasil disimpan.');
  };

  const handleCreateLoan = (memberId: string, amount: number, tenor: number, purpose: string) => {
    if (readOnly || amount <= 0) return;
    const prev = stateRef.current;
    const member = prev.members.find((m) => m.id === memberId);
    if (!member) return;
    const id = genIdempotencyKey('LN');
    const newLoan = {
      id,
      memberId,
      amount,
      paidAmount: 0,
      tenor,
      status: 'Aktif' as const,
      purpose,
      createdAt: new Date().toISOString(),
      syncStatus: 'pending' as const,
    };
    let next: AppState = {
      ...prev,
      loans: [newLoan, ...prev.loans],
    };
    next = applyCashLog(next, 'simpin', 'Keluar', amount, id, `Pencairan pinjaman - ${member.name}`);
    next = appendAudit(next, 'Pinjaman Baru', id, `${member.name} ${formatRp(amount)}`, role);
    stateRef.current = next;
    setState(next);

    emitLiveDelta('loan', `Pinjaman baru ${member.name} (${formatRp(amount)})`, {
      loans: [newLoan],
      cashLogs: next.cashLogs.slice(0, 1),
      auditLogs: next.auditLogs.slice(0, 1),
    });
    notify('Pinjaman berhasil dicatat.');
  };

  const handlePayLoan = (loanId: string, amount: number) => {
    if (readOnly || amount <= 0) return;
    const prev = stateRef.current;
    const updatedLoans = prev.loans.map((l) => {
      if (l.id !== loanId) return l;
      const paidAmount = Math.min(safeNum(l.amount), safeNum(l.paidAmount) + amount);
      return {
        ...l,
        paidAmount,
        status: (paidAmount >= safeNum(l.amount) ? 'Lunas' : 'Aktif') as 'Aktif' | 'Lunas',
        syncStatus: 'pending' as const,
      };
    });
    let next: AppState = { ...prev, loans: updatedLoans };
    next = applyCashLog(next, 'simpin', 'Masuk', amount, loanId, `Angsuran pinjaman ${loanId}`);
    next = appendAudit(next, 'Angsuran Pinjaman', loanId, `Bayar ${formatRp(amount)}`, role);
    stateRef.current = next;
    setState(next);

    const updatedLoan = updatedLoans.find((l) => l.id === loanId);
    emitLiveDelta('loan', `Angsuran pinjaman ${loanId} (${formatRp(amount)})`, {
      loans: updatedLoan ? [updatedLoan] : [],
      cashLogs: next.cashLogs.slice(0, 1),
      auditLogs: next.auditLogs.slice(0, 1),
    });
    notify('Angsuran berhasil dicatat.');
  };

  const handleSaveRdkk = (nextList: RdkkRecipient[], summary: string) => {
    if (!isAdminAuthenticated || readOnly) {
      notify('Hanya Admin terverifikasi yang dapat mengelola data e-RDKK Pupuk.', 'error');
      return;
    }
    const prev = stateRef.current;
    const stampedList = nextList.map((r) => ({ ...r }));
    const changedItems = stampedList.filter((r) => r.syncStatus === 'pending');
    const next = appendAudit(
      { ...prev, rdkkRecipients: stampedList },
      'Update e-RDKK Pupuk',
      `RDKK-${stampedList.length}`,
      summary,
      role
    );
    stateRef.current = next;
    setState(next);
    void saveStoredState(next);

    emitLiveDelta('rdkk-update', summary, {
      rdkkRecipients: changedItems.length > 0 ? changedItems : stampedList,
      auditLogs: next.auditLogs.slice(0, 1),
    });
    notify(summary);
  };

  const handleRemoveRdkk = (id: string) => {
    if (!isAdminAuthenticated || readOnly) {
      notify('Hanya Admin terverifikasi yang dapat menghapus data petani e-RDKK.', 'error');
      return;
    }
    const prev = stateRef.current;
    const existing = prev.rdkkRecipients || [];
    const target = existing.find((r) => r.id === id);
    if (!target) return;
    const updatedList = existing.filter((r) => r.id !== id);
    const next = appendAudit(
      { ...prev, rdkkRecipients: updatedList },
      'Hapus e-RDKK Petani',
      id,
      `${target.nama} (${maskId(target.nik)} · ${target.kelompokTani})`,
      role
    );
    stateRef.current = next;
    setState(next);
    void saveStoredState(next);

    emitLiveDelta(
      'rdkk-update',
      `Hapus petani e-RDKK: ${target.nama}`,
      { auditLogs: next.auditLogs.slice(0, 1) },
      { flags: { deletedRdkkId: id } }
    );
    notify(`Data petani ${target.nama} dihapus dari daftar e-RDKK.`, 'info');
  };

  const handleSubsidiSubmit = (payload: SubsidiSubmitPayload) => {
    if (readOnly) return;
    const prev = stateRef.current;
    const product = prev.products.find((p) => p.id === payload.itemId);
    if (!product || safeNum(product.stock) < payload.qty) {
      notify('Stok barang subsidi tidak mencukupi.', 'error');
      return;
    }

    let recordDateIso = new Date().toISOString();
    let recordMonthKey = recordDateIso.slice(0, 7);
    let hasAdminCustomDate = false;
    if (isAdminAuthenticated && payload.receiptDateISO) {
      const customDt = new Date(payload.receiptDateISO);
      if (!Number.isNaN(customDt.getTime())) {
        recordDateIso = customDt.toISOString();
        recordMonthKey =
          payload.receiptMonthKey && /^\d{4}-\d{2}$/.test(payload.receiptMonthKey)
            ? payload.receiptMonthKey
            : recordDateIso.slice(0, 7);
        hasAdminCustomDate = true;
      }
    }

    const isIpubers = payload.programType === 'ipubers';
    if (isIpubers) {
      const ipubersCheck = checkIpubersQuotaRule({
        rdkkRecipients: prev.rdkkRecipients || [],
        records: prev.subsidyRecords,
        products: prev.products,
        nik: payload.nik,
        product,
        qty: payload.qty,
      });
      if (!ipubersCheck.ok) {
        notify(ipubersCheck.reason || 'Kuota e-RDKK pupuk ditolak.', 'error');
        return;
      }
    } else {
      const check = checkSubsidyQuotaRule(
        prev.subsidyRecords,
        payload.kk,
        payload.nik,
        payload.itemId,
        payload.qty,
        hasAdminCustomDate ? recordDateIso : undefined
      );
      if (!check.ok) {
        notify(check.reason || 'Kuota subsidi ditolak.', 'error');
        return;
      }
    }

    const id = genIdempotencyKey('SUB');
    const total = payload.qty * safeNum(product.sellPrice);
    const prevWeek =
      !isIpubers && product.id === 'P002'
        ? getSubsidyUsageForKK(
            prev.subsidyRecords,
            payload.kk,
            'P002',
            7,
            hasAdminCustomDate ? recordDateIso : undefined
          )
        : { qty: 0, niks: [] as string[], records: [] as SubsidyRecord[] };

    const record: SubsidyRecord = {
      id,
      date: recordDateIso,
      monthKey: recordMonthKey,
      nik: payload.nik,
      kk: payload.kk,
      name: payload.name,
      address: payload.address,
      itemId: product.id,
      itemName: product.name,
      qty: payload.qty,
      total,
      ktpPhoto: payload.ktpPhoto,
      kkPhoto: payload.kkPhoto,
      ...(payload.selfiePhoto ? { selfiePhoto: payload.selfiePhoto } : {}),
      ...(payload.ktpDriveUrl ? { ktpDriveUrl: payload.ktpDriveUrl } : {}),
      ...(payload.kkDriveUrl ? { kkDriveUrl: payload.kkDriveUrl } : {}),
      programType: isIpubers ? 'ipubers' : 'umum',
      ...(payload.rdkkId ? { rdkkId: payload.rdkkId } : {}),
      ...(payload.kelompokTani ? { kelompokTani: payload.kelompokTani } : {}),
      ...(payload.fertilizerType ? { fertilizerType: payload.fertilizerType } : {}),
      ...(payload.unitKg !== undefined ? { unitKg: payload.unitKg } : {}),
      ...(payload.musimTanam ? { musimTanam: payload.musimTanam } : {}),
      ...(typeof payload.lat === 'number' ? { lat: payload.lat } : {}),
      ...(typeof payload.lng === 'number' ? { lng: payload.lng } : {}),
      verifiedBy: role,
      syncStatus: 'pending',
    };

    const updatedProducts = prev.products.map((p) =>
      p.id === product.id ? { ...p, stock: Math.max(0, safeNum(p.stock) - payload.qty), syncStatus: 'pending' as const } : p
    );
    let next: AppState = {
      ...prev,
      products: updatedProducts,
      subsidyRecords: [record, ...prev.subsidyRecords],
    };
    const cashNote = isIpubers
      ? `Tebusan Pupuk i-Pubers ${product.name} x${payload.qty} (${payload.unitKg || 0}kg) - ${record.name}${payload.kelompokTani ? ` [${payload.kelompokTani}]` : ''}`
      : `Tebusan ${product.name} x${payload.qty} - ${record.name}`;
    next = applyCashLog(next, 'subsidi', 'Masuk', total, id, cashNote);
    let auditCount = 1;
    if (!isIpubers && product.id === 'P002' && prevWeek.qty > 0 && !prevWeek.niks.includes(payload.nik)) {
      next = appendAudit(
        next,
        'Subsidi KK Beda KTP',
        id,
        `KK ${maskId(payload.kk)} tabung ke-2 memakai KTP berbeda`,
        role
      );
      auditCount += 1;
    }
    const auditDetail = isIpubers
      ? `[i-Pubers] ${record.name} (${maskId(record.nik)}) · ${payload.kelompokTani || '-'} · ${product.name} x${payload.qty} (${payload.unitKg || 0} kg)${hasAdminCustomDate ? ` · Tgl: ${formatDateTimeID(recordDateIso)}` : ''}`
      : `${record.name} (${maskId(record.kk)}) ${product.name} x${payload.qty}${hasAdminCustomDate ? ` · Tgl penerimaan: ${formatDateTimeID(recordDateIso)}` : ''}`;
    next = appendAudit(
      next,
      isIpubers ? 'Penyaluran Pupuk i-Pubers' : 'Distribusi Subsidi',
      id,
      auditDetail,
      role
    );
    stateRef.current = next;
    setState(next);

    emitLiveDelta(
      'subsidi',
      isIpubers
        ? `Pupuk i-Pubers ${product.name} x${payload.qty} (${record.name})`
        : `Subsidi ${product.name} x${payload.qty} untuk ${record.name}`,
      {
        products: updatedProducts.filter((p) => p.id === product.id),
        subsidyRecords: [record],
        cashLogs: next.cashLogs.slice(0, 1),
        auditLogs: next.auditLogs.slice(0, auditCount),
      },
      { flags: { changedProductIds: [product.id] } }
    );
    syncPublicCatalogSilent(updatedProducts);

    printSubsidyReceipt(record);
    notify(
      isIpubers
        ? `Penebusan pupuk bersubsidi ${product.name} untuk ${record.name} berhasil disimpan.`
        : 'Penyaluran subsidi berhasil disimpan.'
    );
  };

  const printSubsidyReceipt = (r: SubsidyRecord) => {
    const isIpubers = r.programType === 'ipubers';
    const txt = [
      isIpubers
        ? 'STRUK TEBUSAN PUPUK BERSUBSIDI (i-PUBERS)'
        : 'TANDA TERIMA PENYALURAN SUBSIDI',
      tenantRef.current.coopName.toUpperCase(),
      ...(tenantRef.current.coopAddress ? [tenantRef.current.coopAddress] : []),
      `ID    : ${r.id}`,
      `Waktu : ${formatDateTimeID(r.date)}`,
      '--------------------------------',
      `Nama  : ${r.name}`,
      `NIK   : ${maskId(r.nik)}`,
      ...(r.kk && r.kk !== '-' ? [`No KK : ${maskId(r.kk)}`] : []),
      ...(r.kelompokTani ? [`Poktan: ${r.kelompokTani}`] : []),
      ...(r.musimTanam ? [`Musim : ${r.musimTanam}`] : []),
      `Barang: ${r.itemName} x${r.qty}${r.unitKg ? ` (${r.unitKg} Kg)` : ''}`,
      `Total : ${formatRp(r.total)}`,
      `Verif : ${r.verifiedBy}${r.selfiePhoto || r.selfieDriveUrl ? ' (KTP + Selfie Wajah)' : ''}`,
    ].join('\n');
    setReceipt({
      title: isIpubers ? 'Struk Tebusan Pupuk (i-Pubers)' : 'Tanda Terima Subsidi',
      content: txt,
    });
  };

  const handleSaveEmployeeSchedule = (payload: EmployeeScheduleSavePayload) => {
    if (!isAdminAuthenticated || readOnly) {
      notify('Hanya Manager (Admin) yang dapat mengatur jadwal karyawan.', 'error');
      return;
    }
    const workDaysCheck = validateWeeklyWorkDays(payload.workDays);
    if (!workDaysCheck.ok) {
      notify(workDaysCheck.error || 'Jatah libur maksimal 2 hari per minggu.', 'error');
      return;
    }
    const prev = stateRef.current;
    const list = prev.employees || [];
    const nowIso = new Date().toISOString();
    const cleanedWorkDays = normalizeWorkDays(payload.workDays);
    const cleanedShift = normalizeScheduleShift(payload.defaultShift);

    let updatedEmployees: Employee[];
    let savedEmp: Employee | undefined;
    let auditId = '';
    let auditAction = '';
    let auditDetail = '';

    if (payload.id) {
      const editId = payload.id;
      updatedEmployees = list.map((e) =>
        e.id === editId
          ? {
              ...e,
              name: payload.name,
              role: payload.role,
              workDays: cleanedWorkDays,
              defaultShift: cleanedShift,
              active: payload.active,
              ...(payload.photo !== undefined
                ? { photo: payload.photo, photoUpdatedAt: nowIso }
                : {}),
              updatedAt: nowIso,
              syncStatus: 'pending' as const,
            }
          : e
      );
      savedEmp = updatedEmployees.find((e) => e.id === editId);
      auditId = editId;
      auditAction = 'Update Jadwal Karyawan';
      auditDetail = `${payload.name} (${payload.role}) · ${cleanedShift} · ${formatWorkDaysSummary(cleanedWorkDays)}${payload.photo !== undefined ? (payload.photo ? ' · Foto diperbarui' : ' · Foto dihapus') : ''}`;
    } else {
      const newEmp: Employee = {
        id: genIdempotencyKey('EMP'),
        name: payload.name,
        role: payload.role,
        workDays: cleanedWorkDays,
        defaultShift: cleanedShift,
        dateOverrides: {},
        ...(payload.photo ? { photo: payload.photo, photoUpdatedAt: nowIso } : {}),
        active: payload.active,
        updatedAt: nowIso,
        syncStatus: 'pending',
      };
      updatedEmployees = [newEmp, ...list];
      savedEmp = newEmp;
      auditId = newEmp.id;
      auditAction = 'Tambah Jadwal Karyawan';
      auditDetail = `${newEmp.name} (${newEmp.role}) · ${cleanedShift} · ${formatWorkDaysSummary(cleanedWorkDays)}${newEmp.photo ? ' · Foto terdaftar' : ''}`;
    }

    const next = appendAudit(
      { ...prev, employees: updatedEmployees },
      auditAction,
      auditId,
      auditDetail,
      'admin'
    );
    stateRef.current = next;
    setState(next);
    emitLiveDelta('employee-schedule', `Jadwal ${payload.name} diperbarui`, {
      employees: savedEmp ? [savedEmp] : [],
      auditLogs: next.auditLogs.slice(0, 1),
    });

    const todayCov = computeShiftCoverageForDate(updatedEmployees, getWibDateKey());
    if (!todayCov.pagiOk || !todayCov.siangOk) {
      notify(
        todayCov.isCompactTeam
          ? `Jadwal ${payload.name} tersimpan. Peringatan hari ini: Pagi ${todayCov.pagiTotalCount} · Siang ${todayCov.siangTotalCount} (pastikan Shift Pagi & Siang terisi).`
          : `Jadwal ${payload.name} tersimpan. Peringatan hari ini: Pagi ${todayCov.pagiNonManagerCount} · Siang ${todayCov.siangNonManagerCount} non-Manager (min. ${MIN_NON_MANAGER_PER_SHIFT}).`,
        'warning'
      );
    } else {
      notify(
        payload.id
          ? `Jadwal kerja ${payload.name} tersimpan & disinkronkan.`
          : `Karyawan ${payload.name} & jadwal kerjanya berhasil ditambahkan.`
      );
    }
  };

  const handleSaveEmployeeDossier = (employeeId: string, patch: EmployeeDossierPatch) => {
    if (!isAdminAuthenticated || readOnly) {
      notify('Hanya Manager (Admin) yang dapat mengelola data lengkap & OCR karyawan.', 'error');
      return;
    }
    const prev = stateRef.current;
    const list = prev.employees || [];
    const target = list.find((e) => e.id === employeeId);
    if (!target) {
      notify('Data karyawan tidak ditemukan.', 'error');
      return;
    }
    const nowIso = new Date().toISOString();
    const updatedEmp: Employee = {
      ...target,
      ...patch,
      updatedAt: nowIso,
      syncStatus: 'pending',
    };
    const updatedEmployees = list.map((e) => (e.id === employeeId ? updatedEmp : e));
    const docSummary = [
      updatedEmp.ktpPhoto ? 'KTP' : '',
      updatedEmp.kkPhoto ? 'KK' : '',
      updatedEmp.phone ? 'HP' : '',
      updatedEmp.emergencyPhone ? 'Darurat' : '',
      updatedEmp.homeSharelocUrl || (updatedEmp.homeLat != null && updatedEmp.homeLng != null)
        ? 'Shareloc'
        : '',
    ]
      .filter(Boolean)
      .join(', ');
    const next = appendAudit(
      { ...prev, employees: updatedEmployees },
      'Update Data Lengkap & OCR Karyawan',
      employeeId,
      `${updatedEmp.name} (${updatedEmp.role}) · Dokumen/Kontak: ${docSummary || 'Diperbarui'}`,
      'admin'
    );
    stateRef.current = next;
    setState(next);
    emitLiveDelta('employee-schedule', `Data lengkap ${updatedEmp.name} diperbarui`, {
      employees: [updatedEmp],
      auditLogs: next.auditLogs.slice(0, 1),
    });
    notify(
      `Data lengkap ${updatedEmp.name} tersimpan & antre sinkron rapi ke folder Drive karyawan & Daftar_Karyawan.`,
      'success'
    );
  };

  const handleToggleEmployeeDateSchedule = (
    employeeId: string,
    dateKey: string,
    nextStatus: ScheduleDayStatus | 'reset',
    shift?: string,
    note?: string
  ) => {
    if (!isAdminAuthenticated || readOnly) {
      notify('Hanya Manager (Admin) yang dapat mengubah jadwal tanggal karyawan.', 'error');
      return;
    }
    const prev = stateRef.current;
    const list = prev.employees || [];
    const target = list.find((e) => e.id === employeeId);
    if (!target) return;
    const nowIso = new Date().toISOString();
    const cleanedShift = normalizeScheduleShift(shift || target.defaultShift);

    const updatedEmployees = list.map((emp) => {
      if (emp.id !== employeeId) return emp;
      const nextOverrides = { ...(emp.dateOverrides || {}) };
      if (nextStatus === 'reset') {
        delete nextOverrides[dateKey];
      } else {
        nextOverrides[dateKey] = {
          status: nextStatus,
          shift: nextStatus === 'Masuk' ? cleanedShift : 'Libur',
          note: note?.trim() || '',
          updatedAt: nowIso,
        };
      }
      return {
        ...emp,
        dateOverrides: nextOverrides,
        updatedAt: nowIso,
        syncStatus: 'pending' as const,
      };
    });

    const savedEmp = updatedEmployees.find((e) => e.id === employeeId);
    const labelStatus =
      nextStatus === 'reset'
        ? 'Kembali ke pola mingguan'
        : nextStatus === 'Masuk'
          ? `Masuk (${cleanedShift})`
          : 'Off / Libur';
    const next = appendAudit(
      { ...prev, employees: updatedEmployees },
      'Atur Jadwal Harian',
      employeeId,
      `${target.name} · ${formatFullDateId(dateKey)} -> ${labelStatus}${note?.trim() ? ` (${note.trim()})` : ''}`,
      'admin'
    );
    stateRef.current = next;
    setState(next);
    emitLiveDelta('employee-schedule', `${target.name} (${dateKey}): ${labelStatus}`, {
      employees: savedEmp ? [savedEmp] : [],
      auditLogs: next.auditLogs.slice(0, 1),
    });

    const dateCov = computeShiftCoverageForDate(updatedEmployees, dateKey);
    if (!dateCov.pagiOk || !dateCov.siangOk) {
      notify(
        dateCov.isCompactTeam
          ? `Jadwal ${target.name} disimpan. Peringatan ${formatFullDateId(dateKey)}: Pagi ${dateCov.pagiTotalCount} · Siang ${dateCov.siangTotalCount} petugas.`
          : `Jadwal ${target.name} disimpan. Peringatan ${formatFullDateId(dateKey)}: Pagi ${dateCov.pagiNonManagerCount} · Siang ${dateCov.siangNonManagerCount} non-Manager (min. ${MIN_NON_MANAGER_PER_SHIFT}).`,
        'warning'
      );
    } else {
      notify(`Jadwal ${target.name} (${formatFullDateId(dateKey)}) disinkronkan: ${labelStatus}.`);
    }
  };

  const handleApplyRandomizedSchedule = (
    updates: Array<{
      employeeId: string;
      workDays: number[];
      defaultShift: string;
      dateOverrides: Record<string, EmployeeScheduleOverride>;
    }>,
    summary: string
  ) => {
    if (!isAdminAuthenticated || readOnly) {
      notify('Hanya Admin yang dapat mengacak dan menerapkan jadwal karyawan.', 'error');
      return;
    }
    if (!Array.isArray(updates) || updates.length === 0) {
      notify('Tidak ada data jadwal untuk diterapkan.', 'warning');
      return;
    }
    const prev = stateRef.current;
    const list = prev.employees || [];
    const nowIso = new Date().toISOString();
    const updateMap = new Map(updates.map((u) => [u.employeeId, u]));
    const changedEmployees: Employee[] = [];

    const updatedEmployees = list.map((emp) => {
      const patch = updateMap.get(emp.id);
      if (!patch) return emp;
      const mergedOverrides: Record<string, EmployeeScheduleOverride> = {
        ...(emp.dateOverrides || {}),
      };
      for (const [dk, ov] of Object.entries(patch.dateOverrides)) {
        mergedOverrides[dk] = {
          status: ov.status,
          shift: ov.status === 'Masuk' ? normalizeScheduleShift(ov.shift || patch.defaultShift) : 'Libur',
          note: ov.note || 'Acak jadwal mingguan',
          updatedAt: nowIso,
        };
      }
      const nextEmp: Employee = {
        ...emp,
        workDays: patch.workDays,
        defaultShift: normalizeScheduleShift(patch.defaultShift),
        dateOverrides: mergedOverrides,
        updatedAt: nowIso,
        syncStatus: 'pending' as const,
      };
      changedEmployees.push(nextEmp);
      return nextEmp;
    });

    if (changedEmployees.length === 0) {
      notify('Tidak ada karyawan aktif yang diperbarui.', 'warning');
      return;
    }

    const next = appendAudit(
      { ...prev, employees: updatedEmployees },
      'Acak Jadwal Mingguan',
      'SCHEDULE-RANDOM',
      `${summary} (${changedEmployees.length} karyawan diperbarui)`,
      'admin'
    );
    stateRef.current = next;
    setState(next);
    emitLiveDelta('employee-schedule', `Acak Jadwal Mingguan: ${summary}`, {
      employees: changedEmployees,
      auditLogs: next.auditLogs.slice(0, 1),
    });
    notify(`Jadwal acak untuk ${changedEmployees.length} karyawan berhasil diterapkan & disinkronkan.`);
  };

  const applySwapPatches = (
    list: Employee[],
    patches: ScheduleSwapEmployeePatch[],
    nowIso: string
  ): { nextList: Employee[]; changed: Employee[] } => {
    const patchMap = new Map(patches.map((p) => [p.employeeId, p]));
    const changed: Employee[] = [];
    const nextList = list.map((emp) => {
      const patch = patchMap.get(emp.id);
      if (!patch) return emp;
      const mergedOverrides = patch.dateOverrides
        ? { ...(emp.dateOverrides || {}), ...patch.dateOverrides }
        : emp.dateOverrides || {};
      const patched: Employee = {
        ...emp,
        ...(patch.workDays ? { workDays: normalizeWorkDays(patch.workDays) } : {}),
        ...(patch.defaultShift ? { defaultShift: normalizeScheduleShift(patch.defaultShift) } : {}),
        dateOverrides: mergedOverrides,
        updatedAt: nowIso,
        syncStatus: 'pending',
      };
      changed.push(patched);
      return patched;
    });
    return { nextList, changed };
  };

  const handleSwapEmployeeSchedules = (params: {
    empAId: string;
    empBId: string;
    scope: ScheduleSwapScope;
    dateA?: string;
    dateB?: string;
    note?: string;
    anchorDateKey?: string;
  }) => {
    if (!isAdminAuthenticated || readOnly) {
      notify('Hanya Admin yang dapat menukar jadwal antar karyawan.', 'error');
      return;
    }
    const prev = stateRef.current;
    const list = prev.employees || [];
    const swapRes = computeEmployeeScheduleSwap(list, params);
    if (!swapRes.ok) {
      notify(swapRes.error || 'Gagal memproses tukar jadwal.', 'error');
      return;
    }
    if (swapRes.noChange) {
      notify('Jadwal kedua karyawan sudah sama persis, tidak ada perubahan.', 'warning');
      return;
    }
    const nowIso = new Date().toISOString();
    const { nextList, changed } = applySwapPatches(list, swapRes.patches, nowIso);
    const next = appendAudit(
      { ...prev, employees: nextList },
      'Tukar Jadwal Karyawan',
      'SCHEDULE-SWAP',
      `${swapRes.summaryText}${params.note?.trim() ? ` · ${params.note.trim()}` : ''}`,
      'admin'
    );
    stateRef.current = next;
    setState(next);
    emitLiveDelta('employee-schedule', swapRes.summaryText, {
      employees: changed,
      auditLogs: next.auditLogs.slice(0, 1),
    });
    if (swapRes.coverageWarnings.length > 0) {
      notify(
        `${swapRes.summaryText} tersimpan. Peringatan kuota: ${swapRes.coverageWarnings[0]}`,
        'warning'
      );
    } else {
      notify(`${swapRes.summaryText} berhasil diterapkan & disinkronkan.`);
    }
  };

  const handleDeleteEmployee = (employeeId: string) => {
    if (!isAdminAuthenticated || readOnly) {
      notify('Hanya Manager (Admin) yang dapat menghapus data karyawan.', 'error');
      return;
    }
    const prev = stateRef.current;
    const list = prev.employees || [];
    const target = list.find((e) => e.id === employeeId);
    const next = appendAudit(
      { ...prev, employees: list.filter((e) => e.id !== employeeId) },
      'Hapus Jadwal Karyawan',
      employeeId,
      `${target?.name || employeeId} (${target?.role || '-'}) dihapus`,
      'admin'
    );
    stateRef.current = next;
    setState(next);
    emitLiveDelta(
      'employee-schedule',
      `Karyawan ${target?.name || employeeId} dihapus`,
      { auditLogs: next.auditLogs.slice(0, 1) },
      { flags: { deletedEmployeeId: employeeId } }
    );
    notify(`Data karyawan ${target?.name || ''} dihapus.`, 'info');
  };

  const handleSubmitAdminRequest = (payload: AdminRequestSubmitPayload) => {
    if (readOnly) return;
    const prev = stateRef.current;
    const id = genIdempotencyKey('REQ');
    const nowIso = new Date().toISOString();
    const reqItem: AdminRequest = {
      id,
      createdAt: nowIso,
      requesterName: prev.activeLogin?.name || 'Petugas',
      requesterPosition: prev.activeLogin?.position || role,
      requestType: payload.requestType,
      actionKind: payload.actionKind,
      ...(payload.targetEmployeeId ? { targetEmployeeId: payload.targetEmployeeId } : {}),
      targetEmployeeName: payload.targetEmployeeName.trim(),
      ...(payload.targetRole ? { targetRole: payload.targetRole } : {}),
      ...(payload.targetDate ? { targetDate: payload.targetDate } : {}),
      ...(payload.swapScope ? { swapScope: payload.swapScope } : {}),
      ...(payload.partnerEmployeeId ? { partnerEmployeeId: payload.partnerEmployeeId } : {}),
      ...(payload.partnerEmployeeName
        ? { partnerEmployeeName: payload.partnerEmployeeName.trim() }
        : {}),
      ...(payload.partnerDate ? { partnerDate: payload.partnerDate } : {}),
      ...(payload.requestedScheduleStatus
        ? { requestedScheduleStatus: payload.requestedScheduleStatus }
        : {}),
      ...(payload.requestedShift ? { requestedShift: payload.requestedShift } : {}),
      ...(payload.requestedWorkDays
        ? { requestedWorkDays: normalizeWorkDays(payload.requestedWorkDays) }
        : {}),
      ...(payload.requestedAttendanceStatus
        ? { requestedAttendanceStatus: payload.requestedAttendanceStatus }
        : {}),
      reason: payload.reason.trim(),
      status: 'Menunggu Admin',
      syncStatus: 'pending',
    };

    const next = appendAudit(
      { ...prev, adminRequests: [reqItem, ...(prev.adminRequests || [])] },
      'Request Admin',
      id,
      `${reqItem.actionKind} · ${reqItem.targetEmployeeName}${
        reqItem.partnerEmployeeName ? ` ↔ ${reqItem.partnerEmployeeName}` : ''
      } (Pemohon: ${reqItem.requesterName})`,
      role
    );
    stateRef.current = next;
    setState(next);
    emitLiveDelta('admin-request-submit', `Request baru: ${reqItem.targetEmployeeName}`, {
      adminRequests: [reqItem],
      auditLogs: next.auditLogs.slice(0, 1),
    });
    notify('Request berhasil dikirim ke Admin dan disinkronkan.');
  };

  const handleReviewAdminRequest = (
    requestId: string,
    decision: 'Disetujui' | 'Ditolak',
    adminNote?: string
  ) => {
    if (!isAdminAuthenticated || readOnly) {
      notify('Hanya Manager (Admin) yang dapat menyetujui atau menolak request.', 'error');
      return;
    }
    const prev = stateRef.current;
    const targetReq = (prev.adminRequests || []).find((r) => r.id === requestId);
    if (!targetReq) return;
    const nowIso = new Date().toISOString();
    const reviewerName = prev.activeLogin?.name || adminUsername || 'Manager';

    let updatedEmployees = prev.employees || [];
    const changedEmployees: Employee[] = [];
    let updatedAttendance = prev.attendance;
    const createdAttendance: AttendanceRecord[] = [];

    const matchEmployee = (emp: Employee) =>
      (targetReq.targetEmployeeId && emp.id === targetReq.targetEmployeeId) ||
      emp.name.trim().toLowerCase() === targetReq.targetEmployeeName.trim().toLowerCase();

    if (decision === 'Disetujui') {
      if (
        (targetReq.actionKind === 'tambah_karyawan' || targetReq.actionKind === 'ubah_karyawan') &&
        targetReq.requestedWorkDays
      ) {
        const wdCheck = validateWeeklyWorkDays(targetReq.requestedWorkDays);
        if (!wdCheck.ok) {
          notify(
            `Tidak dapat menyetujui request: ${wdCheck.error || 'Jatah libur maksimal 2 hari/minggu.'}`,
            'error'
          );
          return;
        }
      }
      if (targetReq.actionKind === 'tambah_karyawan') {
        const existing = updatedEmployees.find(matchEmployee);
        if (existing) {
          updatedEmployees = updatedEmployees.map((emp) => {
            if (emp.id !== existing.id) return emp;
            const patched: Employee = {
              ...emp,
              role: targetReq.targetRole || emp.role,
              defaultShift: normalizeScheduleShift(targetReq.requestedShift || emp.defaultShift),
              workDays: targetReq.requestedWorkDays
                ? normalizeWorkDays(targetReq.requestedWorkDays)
                : emp.workDays,
              active: true,
              updatedAt: nowIso,
              syncStatus: 'pending',
            };
            changedEmployees.push(patched);
            return patched;
          });
        } else {
          const newEmp: Employee = {
            id: genIdempotencyKey('EMP'),
            name: targetReq.targetEmployeeName,
            role: targetReq.targetRole || 'Kasir',
            workDays: normalizeWorkDays(targetReq.requestedWorkDays || DEFAULT_WORK_DAYS),
            defaultShift: normalizeScheduleShift(targetReq.requestedShift),
            dateOverrides: {},
            active: true,
            updatedAt: nowIso,
            syncStatus: 'pending',
          };
          updatedEmployees = [newEmp, ...updatedEmployees];
          changedEmployees.push(newEmp);
        }
      } else if (targetReq.actionKind === 'ubah_karyawan') {
        updatedEmployees = updatedEmployees.map((emp) => {
          if (!matchEmployee(emp)) return emp;
          const patched: Employee = {
            ...emp,
            role: targetReq.targetRole || emp.role,
            defaultShift: normalizeScheduleShift(targetReq.requestedShift || emp.defaultShift),
            workDays: targetReq.requestedWorkDays
              ? normalizeWorkDays(targetReq.requestedWorkDays)
              : emp.workDays,
            updatedAt: nowIso,
            syncStatus: 'pending',
          };
          changedEmployees.push(patched);
          return patched;
        });
      } else if (targetReq.actionKind === 'ubah_jadwal') {
        updatedEmployees = updatedEmployees.map((emp) => {
          if (!matchEmployee(emp)) return emp;
          const nextOverrides = { ...(emp.dateOverrides || {}) };
          if (targetReq.targetDate) {
            const st = targetReq.requestedScheduleStatus || 'Off';
            nextOverrides[targetReq.targetDate] = {
              status: st,
              shift:
                st === 'Masuk'
                  ? normalizeScheduleShift(targetReq.requestedShift || emp.defaultShift)
                  : 'Libur',
              note: `Request disetujui: ${targetReq.reason}`,
              updatedAt: nowIso,
            };
          }
          const patched: Employee = {
            ...emp,
            defaultShift:
              !targetReq.targetDate && targetReq.requestedShift
                ? normalizeScheduleShift(targetReq.requestedShift)
                : emp.defaultShift,
            dateOverrides: nextOverrides,
            updatedAt: nowIso,
            syncStatus: 'pending',
          };
          changedEmployees.push(patched);
          return patched;
        });
      } else if (targetReq.actionKind === 'tukar_jadwal') {
        const empA = updatedEmployees.find(matchEmployee);
        const empB = updatedEmployees.find(
          (emp) =>
            (targetReq.partnerEmployeeId && emp.id === targetReq.partnerEmployeeId) ||
            (targetReq.partnerEmployeeName &&
              emp.name.trim().toLowerCase() === targetReq.partnerEmployeeName.trim().toLowerCase())
        );
        if (!empA || !empB) {
          notify(
            'Tidak dapat menyetujui tukar jadwal: salah satu karyawan tidak ditemukan di daftar aktif.',
            'error'
          );
          return;
        }
        const swapRes = computeEmployeeScheduleSwap(updatedEmployees, {
          empAId: empA.id,
          empBId: empB.id,
          scope: targetReq.swapScope || 'harian',
          dateA: targetReq.targetDate,
          dateB: targetReq.partnerDate || targetReq.targetDate,
          note: `Request disetujui: ${targetReq.reason}`,
          anchorDateKey: targetReq.targetDate || getWibDateKey(),
        });
        if (!swapRes.ok) {
          notify(swapRes.error || 'Gagal menerapkan tukar jadwal.', 'error');
          return;
        }
        const applied = applySwapPatches(updatedEmployees, swapRes.patches, nowIso);
        updatedEmployees = applied.nextList;
        changedEmployees.push(...applied.changed);
      } else if (targetReq.actionKind === 'koreksi_absensi') {
        const rec: AttendanceRecord = {
          id: genIdempotencyKey('ATT'),
          employeeId: 'KDKMP',
          employeeName: targetReq.targetEmployeeName,
          status: targetReq.requestedAttendanceStatus || 'Masuk',
          timestampISO: nowIso,
          timestampText: targetReq.targetDate
            ? `${formatFullDateId(targetReq.targetDate)} · Koreksi Admin`
            : getCurrentWIBText(),
          location: tenantRef.current.coopAddress || tenantRef.current.coopName,
          lat: null,
          lng: null,
          alamat: 'Koreksi / Susulan disetujui Admin',
          note: `[Disetujui Admin] ${targetReq.reason}`,
          isRevised: true,
          photo: '',
          syncStatus: 'pending',
        };
        updatedAttendance = [rec, ...updatedAttendance];
        createdAttendance.push(rec);
      } else if (targetReq.actionKind === 'keluarkan_akun' && adminTokenRef.current) {
        const key = normalizeAccountKey(targetReq.targetEmployeeName);
        void adminForceLogoutAccount({
          accountKey: key,
          reason: adminNote?.trim() || 'Disetujui dari permintaan keluarkan akun.',
          adminToken: adminTokenRef.current,
        }).then((res) => {
          if (res.ok && Array.isArray(res.activeSessions)) {
            setActiveSessions(res.activeSessions);
            notify(`Sesi perangkat lama ${targetReq.targetEmployeeName} berhasil dikeluarkan.`, 'success');
          }
        });
      }
    }

    const updatedReq: AdminRequest = {
      ...targetReq,
      status: decision,
      adminNote:
        adminNote?.trim() ||
        (decision === 'Disetujui' ? 'Disetujui & diterapkan' : 'Ditolak oleh Admin'),
      reviewedBy: reviewerName,
      reviewedAt: nowIso,
      syncStatus: 'pending',
    };

    const updatedRequests = (prev.adminRequests || []).map((r) =>
      r.id === requestId ? updatedReq : r
    );

    const next = appendAudit(
      {
        ...prev,
        employees: updatedEmployees,
        attendance: updatedAttendance,
        adminRequests: updatedRequests,
      },
      decision === 'Disetujui' ? 'Setujui Request Admin' : 'Tolak Request Admin',
      requestId,
      `${targetReq.actionKind} · ${targetReq.targetEmployeeName} (${decision})${
        adminNote?.trim() ? ` · ${adminNote.trim()}` : ''
      }`,
      'admin'
    );

    stateRef.current = next;
    setState(next);

    emitLiveDelta('admin-request-review', `Request ${targetReq.targetEmployeeName} ${decision.toLowerCase()}`, {
      adminRequests: [updatedReq],
      ...(changedEmployees.length > 0 ? { employees: changedEmployees } : {}),
      ...(createdAttendance.length > 0 ? { attendance: createdAttendance } : {}),
      auditLogs: next.auditLogs.slice(0, 1),
    });

    if (decision === 'Disetujui' && changedEmployees.length > 0) {
      const checkDateKey = targetReq.targetDate || getWibDateKey();
      const cov = computeShiftCoverageForDate(updatedEmployees, checkDateKey);
      if (!cov.pagiOk || !cov.siangOk) {
        notify(
          cov.isCompactTeam
            ? `Request ${targetReq.targetEmployeeName} disetujui. Peringatan ${formatFullDateId(checkDateKey)}: Pagi ${cov.pagiTotalCount} · Siang ${cov.siangTotalCount} petugas.`
            : `Request ${targetReq.targetEmployeeName} disetujui. Peringatan ${formatFullDateId(checkDateKey)}: Pagi ${cov.pagiNonManagerCount} · Siang ${cov.siangNonManagerCount} non-Manager (min. ${MIN_NON_MANAGER_PER_SHIFT}).`,
          'warning'
        );
        return;
      }
    }

    notify(
      decision === 'Disetujui'
        ? `Request ${targetReq.targetEmployeeName} disetujui & langsung diterapkan.`
        : `Request ${targetReq.targetEmployeeName} ditolak.`,
      decision === 'Disetujui' ? 'success' : 'info'
    );
  };

  const handleStockMutasi = (payload: {
    productId: string;
    type: StockLog['type'];
    qty: number;
    batch: string;
    note: string;
  }) => {
    if (readOnly) return;
    const prev = stateRef.current;
    const prod = prev.products.find((p) => p.id === payload.productId);
    if (!prod) return;
    let delta = 0;
    if (payload.type === 'Masuk') delta = payload.qty;
    else if (payload.type === 'Keluar' || payload.type === 'Rusak') delta = -payload.qty;
    else delta = payload.qty - safeNum(prod.stock);

    if (safeNum(prod.stock) + delta < 0) {
      notify('Stok tidak boleh bernilai negatif.', 'error');
      return;
    }

    const id = genIdempotencyKey('LOG');
    const nextBatch = payload.batch || prod.batch || '-';
    const newStockLog: StockLog = {
      id,
      date: new Date().toISOString(),
      productId: prod.id,
      productName: prod.name,
      type: payload.type,
      qty: delta,
      note: payload.note,
      batch: nextBatch,
      syncStatus: 'pending',
    };
    const updatedProducts = prev.products.map((p) =>
      p.id === prod.id ? { ...p, stock: safeNum(p.stock) + delta, batch: nextBatch, syncStatus: 'pending' as const } : p
    );
    const next = appendAudit(
      {
        ...prev,
        products: updatedProducts,
        stockLogs: [newStockLog, ...prev.stockLogs],
      },
      `Gudang ${payload.type}`,
      id,
      `${prod.name} delta ${delta >= 0 ? '+' : ''}${delta}`,
      role
    );
    stateRef.current = next;
    setState(next);

    emitLiveDelta(
      'stock',
      `Gudang ${payload.type} ${prod.name} (${delta >= 0 ? '+' : ''}${delta})`,
      {
        products: updatedProducts.filter((p) => p.id === prod.id),
        stockLogs: [newStockLog],
        auditLogs: next.auditLogs.slice(0, 1),
      },
      { flags: { changedProductIds: [prod.id] } }
    );
    void syncPublicCatalogSilent(updatedProducts);
    notify('Mutasi gudang berhasil disimpan.');
  };

  const handleUpdateProductPrice = (payload: {
    productId: string;
    buyPrice: number;
    sellPrice: number;
    note?: string;
  }) => {
    if (!isAdminAuthenticated || readOnly) {
      notify('Hanya Admin / Manager terverifikasi yang dapat mengubah harga barang.', 'error');
      return;
    }
    const prev = stateRef.current;
    const prod = prev.products.find((p) => p.id === payload.productId);
    if (!prod) {
      notify('Produk tidak ditemukan.', 'error');
      return;
    }
    const nextBuy = Math.max(0, Math.round(safeNum(payload.buyPrice, prod.buyPrice)));
    const nextSell = Math.max(0, Math.round(safeNum(payload.sellPrice, prod.sellPrice)));
    const updatedProduct = {
      ...prod,
      buyPrice: nextBuy,
      sellPrice: nextSell,
      syncStatus: 'pending' as const,
    };
    const updatedProducts = prev.products.map((p) => (p.id === prod.id ? updatedProduct : p));
    const detail = `${prod.name}: Beli ${formatRp(prod.buyPrice)} → ${formatRp(nextBuy)} · Jual ${formatRp(prod.sellPrice)} → ${formatRp(nextSell)}${payload.note ? ` · ${payload.note}` : ''}`;
    const next = appendAudit(
      { ...prev, products: updatedProducts },
      'Ubah Harga Barang',
      prod.id,
      detail,
      role
    );
    stateRef.current = next;
    setState(next);

    emitLiveDelta(
      'price-update',
      `Harga ${prod.name} diubah ke ${formatRp(nextSell)}`,
      {
        products: [updatedProduct],
        auditLogs: next.auditLogs.slice(0, 1),
      },
      { flags: { changedProductIds: [prod.id] } }
    );
    void syncPublicCatalogSilent(updatedProducts);
    notify(`Harga ${prod.name} diperbarui menjadi ${formatRp(nextSell)} dan langsung berlaku di POS & KDKMP Mart.`);
  };

  const handleSaveGoodsReceipt = (receipt: GoodsReceipt, updateStock: boolean) => {
    if (readOnly) return;
    const prev = stateRef.current;

    const newStockLogs: StockLog[] = [];
    const changedProductIds: string[] = [];
    let updatedProducts = prev.products;

    if (updateStock) {
      const qtyByProduct = new Map<string, { qty: number; batch?: string; expDate?: string }>();
      for (const item of receipt.items) {
        if (!item.productId || item.quality !== 'Baik') continue;
        const cur = qtyByProduct.get(item.productId) || { qty: 0 };
        qtyByProduct.set(item.productId, {
          qty: cur.qty + safeNum(item.qty, 0),
          batch: item.batch || cur.batch,
          expDate: item.expDate || cur.expDate,
        });
      }

      if (qtyByProduct.size > 0) {
        updatedProducts = prev.products.map((p) => {
          const add = qtyByProduct.get(p.id);
          if (!add || add.qty <= 0) return p;
          changedProductIds.push(p.id);
          const nextBatch = add.batch || p.batch || '-';
          const logId = genIdempotencyKey('LOG');
          newStockLogs.push({
            id: logId,
            date: receipt.receivedAtISO || new Date().toISOString(),
            productId: p.id,
            productName: p.name,
            type: 'Masuk',
            qty: add.qty,
            note: `Penerimaan ${receipt.docType} ${receipt.docNumber} (${receipt.supplier})`,
            batch: nextBatch,
            syncStatus: 'pending',
          });
          return {
            ...p,
            stock: safeNum(p.stock) + add.qty,
            batch: nextBatch,
            expDate: add.expDate || p.expDate,
            syncStatus: 'pending' as const,
          };
        });
      }
    }

    const savedReceipt: GoodsReceipt = {
      ...receipt,
      syncStatus: 'pending',
      stockUpdated: updateStock && newStockLogs.length > 0,
    };

    const totalQty = savedReceipt.items.reduce((s, i) => s + safeNum(i.qty, 0), 0);
    const next = appendAudit(
      {
        ...prev,
        products: updatedProducts,
        stockLogs: [...newStockLogs, ...prev.stockLogs],
        goodsReceipts: [savedReceipt, ...(prev.goodsReceipts || [])],
      },
      `Penerimaan ${savedReceipt.docType}`,
      savedReceipt.docNumber || savedReceipt.id,
      `${savedReceipt.supplier} · ${savedReceipt.items.length} jenis barang (${totalQty} unit) · Kondisi: ${savedReceipt.overallQuality}`,
      role
    );
    stateRef.current = next;
    setState(next);

    emitLiveDelta(
      'stock',
      `Serah terima ${savedReceipt.docType} ${savedReceipt.docNumber} (${totalQty} unit)`,
      {
        ...(changedProductIds.length > 0
          ? { products: updatedProducts.filter((p) => changedProductIds.includes(p.id)) }
          : {}),
        ...(newStockLogs.length > 0 ? { stockLogs: newStockLogs } : {}),
        goodsReceipts: [savedReceipt],
        auditLogs: next.auditLogs.slice(0, 1),
      },
      changedProductIds.length > 0 ? { flags: { changedProductIds } } : undefined
    );
    if (changedProductIds.length > 0) {
      void syncPublicCatalogSilent(updatedProducts);
    }

    const stockNote =
      newStockLogs.length > 0
        ? ` Stok gudang bertambah untuk ${newStockLogs.length} item Baik.`
        : '';
    notify(
      `Serah terima ${savedReceipt.docNumber} disimpan & PDF (${savedReceipt.pdfFileName}) diunduh.${stockNote}`,
      'success'
    );

    const receiptCaption = buildGoodsReceiptWaCaption({
      receipt: savedReceipt,
      branchLabel: next.shiftSettings?.waBranchLabel || DEFAULT_WA_BRANCH_LABEL,
      ccTags: resolveWaCcTags(next.shiftSettings, telegramStatusRef.current?.defaultCcTags),
    });
    const receiptImages = [
      ...(savedReceipt.handoverPhotos || []),
      ...(savedReceipt.documentPhotos || []),
    ]
      .filter((p) => p.photo && p.photo.startsWith('data:image/'))
      .slice(0, 4)
      .map((p, idx) => ({
        dataUrl: p.photo,
        fileName: `TerimaBarang_${cleanFileName(savedReceipt.docNumber || savedReceipt.id)}_${idx + 1}_${cleanFileName(p.label)}.jpg`,
      }));
    void triggerAutoTelegramReport({
      reportKind: 'goods-receipt',
      caption: receiptCaption,
      images: receiptImages,
      label: `Terima Barang (${savedReceipt.docNumber || savedReceipt.id})`,
    });
  };

  const handlePrintStockOpnameBA = () => {
    const lines = [
      'BERITA ACARA STOCK OPNAME',
      'KDKMP GINTANGAN BLIMBINGSARI, BANYUWANGI',
      `Tanggal: ${getCurrentWIBText()}`,
      '--------------------------------',
      ...state.products.map((p) => `${p.sku} | ${p.name}: ${p.stock} ${p.unit} (Batch: ${p.batch || '-'})`),
      '--------------------------------',
      'Petugas Gudang: ______________',
      'Pengawas      : ______________',
    ].join('\n');
    setReceipt({ title: 'Berita Acara Stock Opname', content: lines });
  };

  const handleSaveSarpras = (payload: SarprasSavePayload) => {
    if (readOnly) return;
    const prev = stateRef.current;
    if (payload.id) {
      const editId = payload.id;
      const target = prev.sarpras.find((s) => s.id === editId);
      const updatedSarpras = prev.sarpras.map((s) =>
        s.id === editId
          ? {
              ...s,
              ...payload,
              id: editId,
              tglCekTerakhir: getWibDateKey(),
              syncStatus: 'pending' as const,
            }
          : s
      );
      const next = appendAudit(
        { ...prev, sarpras: updatedSarpras },
        'Edit Sarpras',
        target?.kode || editId,
        `${payload.nama} (${payload.kondisi})`,
        role
      );
      stateRef.current = next;
      setState(next);

      const savedItem = updatedSarpras.find((s) => s.id === editId);
      emitLiveDelta('sarpras', `Sarpras diperbarui: ${payload.nama}`, {
        sarpras: savedItem ? [savedItem] : [],
        auditLogs: next.auditLogs.slice(0, 1),
      });
      notify('Data aset diperbarui.');
    } else {
      const kode = nextSarprasCode(prev.sarpras);
      const newItem: SarprasItem = {
        id: genIdempotencyKey('SRP'),
        kode,
        nama: payload.nama,
        kategori: payload.kategori,
        jumlah: payload.jumlah,
        lokasi: payload.lokasi,
        kondisi: payload.kondisi,
        tglCekTerakhir: getWibDateKey(),
        catatan: payload.catatan,
        foto: payload.foto,
        lat: payload.lat ?? null,
        lng: payload.lng ?? null,
        alamat: payload.alamat || undefined,
        lastPhotoTimestamp: payload.lastPhotoTimestamp || undefined,
        syncStatus: 'pending',
      };
      const next = appendAudit(
        { ...prev, sarpras: [newItem, ...prev.sarpras] },
        'Tambah Sarpras',
        kode,
        `${payload.nama} · ${payload.lokasi}`,
        role
      );
      stateRef.current = next;
      setState(next);

      emitLiveDelta('sarpras', `Aset baru ${kode}: ${payload.nama}`, {
        sarpras: [newItem],
        auditLogs: next.auditLogs.slice(0, 1),
      });
      notify('Aset sarpras berhasil ditambahkan.');
    }
  };

  const handleInspectSarpras = (payload: SarprasInspectPayload) => {
    if (readOnly) return;
    const prev = stateRef.current;
    const target = prev.sarpras.find((s) => s.id === payload.id);
    const updatedSarpras = prev.sarpras.map((s) =>
      s.id === payload.id
        ? {
            ...s,
            kondisi: payload.kondisi,
            catatan: payload.catatan,
            foto: payload.foto || s.foto,
            lat: payload.lat !== undefined ? payload.lat : s.lat,
            lng: payload.lng !== undefined ? payload.lng : s.lng,
            alamat: payload.alamat || s.alamat,
            lastPhotoTimestamp: payload.lastPhotoTimestamp || s.lastPhotoTimestamp,
            tglCekTerakhir: getWibDateKey(),
            syncStatus: 'pending' as const,
          }
        : s
    );
    const next = appendAudit(
      { ...prev, sarpras: updatedSarpras },
      'Inspeksi Sarpras',
      target?.kode || payload.id,
      `${payload.kondisi} - ${payload.catatan || 'Inspeksi live'}`,
      role
    );
    stateRef.current = next;
    setState(next);

    const inspectedItem = updatedSarpras.find((s) => s.id === payload.id);
    emitLiveDelta('sarpras', `Inspeksi ${target?.nama || payload.id}: ${payload.kondisi}`, {
      sarpras: inspectedItem ? [inspectedItem] : [],
      auditLogs: next.auditLogs.slice(0, 1),
    });
    notify('Inspeksi aset berhasil disimpan.');
  };

  const handleDeleteSarpras = (id: string) => {
    if (readOnly) return;
    const prev = stateRef.current;
    const target = prev.sarpras.find((s) => s.id === id);
    const next = appendAudit(
      { ...prev, sarpras: prev.sarpras.filter((s) => s.id !== id) },
      'Hapus Sarpras',
      target?.kode || id,
      target?.nama || 'Aset dihapus',
      role
    );
    stateRef.current = next;
    setState(next);

    emitLiveDelta(
      'sarpras',
      `Hapus aset ${target?.nama || id}`,
      { auditLogs: next.auditLogs.slice(0, 1) },
      { flags: { deletedSarprasId: id } }
    );
    notify('Aset dihapus.', 'info');
  };

  const handleSaveVehicle = (payload: VehicleSavePayload) => {
    if (readOnly) return;
    const prev = stateRef.current;
    const list = prev.vehicles || [];
    if (payload.id) {
      const editId = payload.id;
      const target = list.find((v) => v.id === editId);
      const updatedVehicles = list.map((v) =>
        v.id === editId
          ? {
              ...v,
              ...payload,
              id: editId,
              syncStatus: 'pending' as const,
            }
          : v
      );
      const next = appendAudit(
        { ...prev, vehicles: updatedVehicles },
        'Edit Kendaraan',
        target?.kode || editId,
        `${payload.nama} · ${payload.nopol} (${payload.status})`,
        role
      );
      stateRef.current = next;
      setState(next);

      const savedVehicle = updatedVehicles.find((v) => v.id === editId);
      emitLiveDelta('kendaraan', `Armada diperbarui: ${payload.nama} (${payload.nopol})`, {
        vehicles: savedVehicle ? [savedVehicle] : [],
        auditLogs: next.auditLogs.slice(0, 1),
      });
      notify('Data kendaraan berhasil diperbarui.');
    } else {
      const kode = nextVehicleCode(list);
      const newVehicle: VehicleItem = {
        id: genIdempotencyKey('VEH'),
        kode,
        nama: payload.nama,
        nopol: payload.nopol,
        jenis: payload.jenis,
        driverUtama: payload.driverUtama,
        odometerKm: Math.max(0, safeNum(payload.odometerKm, 0)),
        kapasitasTangkiLiter: payload.kapasitasTangkiLiter,
        status: payload.status,
        servisBerikutnyaKm: payload.servisBerikutnyaKm,
        servisBerikutnyaTgl: payload.servisBerikutnyaTgl,
        masaStnk: payload.masaStnk,
        catatan: payload.catatan,
        foto: payload.foto,
        syncStatus: 'pending',
      };
      const next = appendAudit(
        { ...prev, vehicles: [newVehicle, ...list] },
        'Tambah Kendaraan',
        kode,
        `${payload.nama} · ${payload.nopol} (${payload.jenis})`,
        role
      );
      stateRef.current = next;
      setState(next);

      emitLiveDelta('kendaraan', `Armada baru ${kode}: ${payload.nama} (${payload.nopol})`, {
        vehicles: [newVehicle],
        auditLogs: next.auditLogs.slice(0, 1),
      });
      notify('Unit kendaraan berhasil ditambahkan.');
    }
  };

  const handleDeleteVehicle = (id: string) => {
    if (readOnly) return;
    const prev = stateRef.current;
    const list = prev.vehicles || [];
    const target = list.find((v) => v.id === id);
    const next = appendAudit(
      { ...prev, vehicles: list.filter((v) => v.id !== id) },
      'Hapus Kendaraan',
      target?.kode || id,
      `${target?.nama || 'Kendaraan dihapus'}${target?.nopol ? ` · ${target.nopol}` : ''}`,
      role
    );
    stateRef.current = next;
    setState(next);

    emitLiveDelta(
      'kendaraan',
      `Hapus armada ${target?.nama || id}`,
      { auditLogs: next.auditLogs.slice(0, 1) },
      { flags: { deletedVehicleId: id } }
    );
    notify('Unit kendaraan dihapus.', 'info');
  };

  const handleAddVehicleLog = (payload: VehicleLogPayload) => {
    if (readOnly) return;
    const prev = stateRef.current;
    const vehiclesList = prev.vehicles || [];
    const target = vehiclesList.find((v) => v.id === payload.vehicleId);
    if (!target) {
      notify('Unit kendaraan tidak ditemukan.', 'error');
      return;
    }

    const prevOdometerKm = safeNum(target.odometerKm, 0);
    const nextOdometerKm = Math.max(0, safeNum(payload.odometerKm, prevOdometerKm));
    const liters = typeof payload.liters === 'number' ? Math.max(0, payload.liters) : undefined;
    const efficiencyKmPerLiter =
      payload.type === 'BBM' &&
      liters &&
      liters > 0 &&
      nextOdometerKm > prevOdometerKm
        ? Number(((nextOdometerKm - prevOdometerKm) / liters).toFixed(2))
        : undefined;

    const logId = genIdempotencyKey('VLG');
    const logDate = new Date().toISOString();
    const newLog: VehicleLog = {
      id: logId,
      vehicleId: target.id,
      vehicleName: target.nama,
      nopol: target.nopol,
      date: logDate,
      type: payload.type,
      driverName: payload.driverName,
      odometerKm: nextOdometerKm,
      prevOdometerKm,
      fuelType: payload.fuelType,
      liters,
      cost: Math.max(0, safeNum(payload.cost, 0)),
      efficiencyKmPerLiter,
      serviceCategory: payload.serviceCategory,
      workshop: payload.workshop,
      nextServiceKm: payload.nextServiceKm,
      nextServiceDate: payload.nextServiceDate,
      checkResult: payload.checkResult,
      checklistItems: payload.checklistItems,
      engineCheck: payload.engineCheck,
      rute: payload.rute,
      note: payload.note,
      photo: payload.photo,
      lat: payload.lat ?? null,
      lng: payload.lng ?? null,
      alamat: payload.alamat,
      syncStatus: 'pending',
    };

    const updatedVehicles = vehiclesList.map((v) => {
      if (v.id !== target.id) return v;
      return {
        ...v,
        odometerKm: Math.max(safeNum(v.odometerKm, 0), nextOdometerKm),
        status: payload.nextVehicleStatus || v.status,
        servisBerikutnyaKm:
          payload.nextServiceKm && payload.nextServiceKm > 0
            ? payload.nextServiceKm
            : v.servisBerikutnyaKm,
        servisBerikutnyaTgl: payload.nextServiceDate || v.servisBerikutnyaTgl,
        lastServiceDate: payload.type === 'Perawatan' ? logDate : v.lastServiceDate,
        lastServiceKm: payload.type === 'Perawatan' ? nextOdometerKm : v.lastServiceKm,
        lastCheckDate: payload.type === 'Cek Kendaraan' ? logDate : v.lastCheckDate,
        lastCheckResult: payload.type === 'Cek Kendaraan' ? payload.checkResult : v.lastCheckResult,
        syncStatus: 'pending' as const,
      };
    });

    const updatedVehicle = updatedVehicles.find((v) => v.id === target.id);
    const auditAction =
      payload.type === 'BBM'
        ? 'Catat BBM Kendaraan'
        : payload.type === 'Perawatan'
          ? 'Catat Servis Kendaraan'
          : payload.type === 'Cek Kendaraan'
            ? 'Cek Kondisi & Mesin Kendaraan'
            : 'Operasional Kendaraan';
    const passedChecks = (payload.checklistItems || []).filter((i) => i.status === 'Baik').length;
    const totalChecks = (payload.checklistItems || []).length;
    const auditDetail =
      payload.type === 'BBM'
        ? `${target.nama} (${target.nopol}) · ${payload.fuelType || 'BBM'} ${liters || 0} L · ${formatRp(newLog.cost)} · Odo ${nextOdometerKm.toLocaleString('id-ID')} km${efficiencyKmPerLiter ? ` (${efficiencyKmPerLiter} km/L)` : ''}`
        : payload.type === 'Perawatan'
          ? `${target.nama} (${target.nopol}) · ${payload.serviceCategory || 'Servis'}${payload.workshop ? ` @ ${payload.workshop}` : ''} · ${formatRp(newLog.cost)}`
          : payload.type === 'Cek Kendaraan'
            ? `${target.nama} (${target.nopol}) · ${payload.checkResult || 'Cek Unit'} (${passedChecks}/${totalChecks} baik · ${payload.engineCheck?.engineStarted ? `Mesin dihidupkan ${payload.engineCheck.warmUpSeconds || 0}d` : 'Mesin tidak dicek'})`
            : `${target.nama} (${target.nopol}) · Rute: ${payload.rute || '-'} · Odo ${nextOdometerKm.toLocaleString('id-ID')} km`;

    const next = appendAudit(
      {
        ...prev,
        vehicles: updatedVehicles,
        vehicleLogs: [newLog, ...(prev.vehicleLogs || [])],
      },
      auditAction,
      logId,
      auditDetail,
      role
    );
    stateRef.current = next;
    setState(next);

    emitLiveDelta('kendaraan', `${auditAction}: ${target.nama} (${target.nopol})`, {
      vehicles: updatedVehicle ? [updatedVehicle] : [],
      vehicleLogs: [newLog],
      auditLogs: next.auditLogs.slice(0, 1),
    });
    notify(
      payload.type === 'BBM'
        ? 'Pengisian BBM kendaraan berhasil dicatat.'
        : payload.type === 'Perawatan'
          ? 'Riwayat servis kendaraan berhasil disimpan.'
          : payload.type === 'Cek Kendaraan'
            ? 'Hasil cek kendaraan & uji mesin berhasil disimpan.'
            : 'Catatan perjalanan kendaraan berhasil disimpan.'
    );
  };

  const handleOpenShift = (payload: OpenShiftPayload) => {
    if (readOnly) return;
    const existingShift = stateRef.current.activeShift;
    if (existingShift && !isAdminAuthenticated) {
      notify(
        `Shift milik ${existingShift.openedBy || 'karyawan lain'} masih terbuka. Tutup shift tersebut terlebih dahulu (atau hubungi Admin) sebelum membuka shift baru.`,
        'error'
      );
      return;
    }
    const id = genIdempotencyKey('OPN');
    const openedAt = new Date().toISOString();
    const note = (payload.catatanPenting || payload.catatan || '').trim();
    const active = {
      id,
      openedAt,
      openedBy: payload.openedBy,
      modalAwal: payload.modalAwal,
      catatan: note,
      catatanPenting: note,
      selfiePhoto: payload.selfiePhoto,
      lat: payload.lat,
      lng: payload.lng,
      alamat: payload.alamat,
      photoTimestamp: payload.photoTimestamp,
      role,
      shiftName: stateRef.current.activeLogin?.shift || '',
      syncStatus: 'pending' as const,
    };
    const nextOpenSnapshot = appendAudit(
      { ...stateRef.current, activeShift: active },
      'Open Shift',
      id,
      `Dibuka oleh ${payload.openedBy} · Modal Awal ${formatRp(payload.modalAwal)}${note ? ` · Catatan: ${note}` : ''}`,
      role
    );
    stateRef.current = nextOpenSnapshot;
    setState(nextOpenSnapshot);
    void saveStoredState(nextOpenSnapshot);
    if (nextOpenSnapshot.activeLogin) {
      saveDeviceSession({
        activeLogin: nextOpenSnapshot.activeLogin,
        role: roleRef.current === 'pengawas' ? 'pengawas' : 'kasir',
        activeTab: activeTabRef.current,
        savedAt: new Date().toISOString(),
      });
    }

    emitLiveDelta('open-shift', `Open Shift oleh ${payload.openedBy} (${formatRp(payload.modalAwal)})`, {
      activeShift: active,
      auditLogs: nextOpenSnapshot.auditLogs.slice(0, 1),
    });

    try {
      localStorage.setItem('kdkmp_last_employee_name', payload.openedBy);
    } catch {
      // ignore
    }
    if (gasConfigRef.current.url && navigator.onLine) {
      notify(
        `Shift ${id} dibuka. Menyinkronkan data & foto selfie ke Google Drive & Sheets...`,
        'info'
      );
      void runBackgroundSync(nextOpenSnapshot, {
        successMessage: `Open Shift ${id} & foto selfie berhasil disinkronkan ke Drive & Sheets.`,
        failureMessage: 'Open Shift tersimpan lokal (antre sinkron saat Cloud Sync siap).',
      });
    } else {
      notify(`Shift ${id} dibuka oleh ${payload.openedBy} (foto selfie siap disinkronkan).`);
    }
  };

  const handleSaveShiftSettings = (
    partial: Partial<ShiftSettings>,
    label = 'Link Google Form'
  ) => {
    if (!isAdminAuthenticated) {
      notify(
        'Wewenang ditolak. Hanya Admin terverifikasi yang dapat memasukkan atau mengubah link Google Form.',
        'error'
      );
      return;
    }
    const prev = stateRef.current.shiftSettings || { googleFormUrl: '' };
    const nextSettings: ShiftSettings = {
      googleFormUrl:
        partial.googleFormUrl !== undefined
          ? partial.googleFormUrl.trim()
          : prev.googleFormUrl || '',
      tokenListrikFormUrl:
        partial.tokenListrikFormUrl !== undefined
          ? partial.tokenListrikFormUrl.trim()
          : prev.tokenListrikFormUrl || '',
      transferApnFormUrl:
        partial.transferApnFormUrl !== undefined
          ? partial.transferApnFormUrl.trim()
          : prev.transferApnFormUrl || '',
      gudangSoFormUrl:
        partial.gudangSoFormUrl !== undefined
          ? partial.gudangSoFormUrl.trim()
          : prev.gudangSoFormUrl || '',
      gudangPoFormUrl:
        partial.gudangPoFormUrl !== undefined
          ? partial.gudangPoFormUrl.trim()
          : prev.gudangPoFormUrl || '',
      waManagerName:
        partial.waManagerName !== undefined
          ? partial.waManagerName.trim()
          : prev.waManagerName || '',
      waCcTags:
        partial.waCcTags !== undefined
          ? partial.waCcTags.trim()
          : prev.waCcTags || '',
      waBranchLabel:
        partial.waBranchLabel !== undefined
          ? partial.waBranchLabel.trim()
          : prev.waBranchLabel || '',
      waBranchSlug:
        partial.waBranchSlug !== undefined
          ? partial.waBranchSlug.trim()
          : prev.waBranchSlug || '',
    };
    const changedDetail = Object.entries(partial)
      .map(([k, v]) => `${k}: ${v && v.trim() ? v.trim() : '(dihapus)'}`)
      .join(' | ');
    const next = appendAudit(
      { ...stateRef.current, shiftSettings: nextSettings },
      `Update ${label}`,
      'FORM-LINKS',
      changedDetail || 'Pengaturan link diperbarui',
      role
    );
    stateRef.current = next;
    setState(next);

    emitLiveDelta('settings', `${label} diperbarui oleh Admin`, {
      shiftSettings: nextSettings,
      auditLogs: next.auditLogs.slice(0, 1),
    });
    notify(`${label} berhasil disimpan.`);
  };

  const handleCloseShift = (payload: CloseShiftPayload) => {
    if (readOnly) return;
    const id = genIdempotencyKey('SHF');
    const expectedCash = payload.modalAwal + payload.tunai;
    const diff = payload.fisik - expectedCash;
    const currentSnapshot = stateRef.current;
    const startMs = new Date(payload.periodStart).getTime();
    const activeLoginId = currentSnapshot.activeLogin?.id;
    const openShiftId = payload.openShiftId || currentSnapshot.activeShift?.id;
    const priorActivities = currentSnapshot.auditLogs.filter((a) => {
      if (openShiftId && a.shiftId === openShiftId) return true;
      if (activeLoginId && a.loginId === activeLoginId) return true;
      const aMs = new Date(a.date).getTime();
      return Number.isFinite(startMs) && Number.isFinite(aMs) && aMs >= startMs;
    }).length;
    const activityCount = priorActivities + 1;

    const isHandover = payload.closeType === 'handover';
    const closingLogin = currentSnapshot.activeLogin;
    const effectiveShiftName =
      payload.shiftName ||
      currentSnapshot.activeShift?.shiftName ||
      closingLogin?.shift ||
      (isHandover ? 'Shift Pagi' : 'Shift Siang');
    const record = {
      id,
      date: payload.periodEnd,
      periodStart: payload.periodStart,
      periodEnd: payload.periodEnd,
      role,
      cashier: payload.cashier || adminUsername || (role === 'admin' ? 'Manager' : 'Kasir'),
      openShiftId: payload.openShiftId,
      closeType: (isHandover ? 'handover' : 'full') as 'full' | 'handover',
      shiftName: effectiveShiftName,
      modalAwal: payload.modalAwal,
      txCount: payload.txCount,
      activityCount,
      tunai: payload.tunai,
      nonTunai: payload.nonTunai,
      fisik: payload.fisik,
      diff,
      alasan: payload.alasan,
      catatanPenting: payload.catatanPenting,
      closeSelfiePhoto: payload.closeSelfiePhoto,
      nilaiStrukCloseShift: payload.nilaiStrukCloseShift,
      totalKasStruk: payload.totalKasStruk,
      totalQrisStruk: payload.totalQrisStruk,
      totalOmsetStruk: payload.totalOmsetStruk,
      strukPhoto: payload.strukPhoto,
      sisaTokenListrik: payload.sisaTokenListrik,
      tokenListrikPhoto: payload.tokenListrikPhoto,
      cctvPhoto: payload.cctvPhoto,
      nominalTransfer: payload.nominalTransfer,
      buktiTransferPhoto: payload.buktiTransferPhoto,
      googleFormUrl: payload.googleFormUrl,
      syncStatus: 'pending' as const,
    };
    const activeAdminToken = adminTokenRef.current;
    const auditedClosedSnapshot = appendAudit(
      { ...currentSnapshot, activeShift: null, shifts: [record, ...currentSnapshot.shifts] },
      isHandover ? 'Serah Terima Shift Pagi (Manual)' : 'Tutup Shift',
      id,
      isHandover
        ? `${record.cashier} (${effectiveShiftName}) · Fisik ${formatRp(payload.fisik)} · Tunai ${formatRp(payload.tunai)} · QRIS ${formatRp(payload.totalQrisStruk)} · Transfer ${formatRp(payload.nominalTransfer)}${payload.catatanPenting ? ` · Catatan: ${payload.catatanPenting}` : ''}`
        : `${record.cashier} · ${activityCount} aktivitas · Struk ${formatRp(payload.nilaiStrukCloseShift)} · Kas ${formatRp(payload.totalKasStruk)} · QRIS ${formatRp(payload.totalQrisStruk)} · Omset ${formatRp(payload.totalOmsetStruk)} · Transfer ${formatRp(payload.nominalTransfer)} · Token ${payload.sisaTokenListrik} · Selisih ${formatRp(diff)}${payload.catatanPenting ? ` · Catatan Penting: ${payload.catatanPenting}` : ''}`,
      role
    );
    const nextClosedSnapshot: AppState = {
      ...auditedClosedSnapshot,
      activeLogin: null,
    };
    const closingSessionToken = sessionTokenRef.current;
    sessionTokenRef.current = '';
    stateRef.current = nextClosedSnapshot;
    setState(nextClosedSnapshot);
    saveDeviceSession(null);
    void saveStoredState(nextClosedSnapshot);
    void releaseAccountSession({
      name: closingLogin?.name || record.cashier,
      deviceId: deviceIdRef.current,
      sessionToken: closingSessionToken || undefined,
      loginId: closingLogin?.id,
      adminToken: activeAdminToken,
    });

    setPortalDefaultMode('Pulang');
    setPortalDefaultName(closingLogin?.name || record.cashier);
    setActiveTab('dashboard');

    void publishLiveDelta({
      clientId: liveClientIdRef.current,
      action: isHandover ? 'handover-shift' : 'close-shift',
      summary: isHandover
        ? `Serah Terima Shift Pagi oleh ${record.cashier} (Fisik ${formatRp(payload.fisik)})`
        : `Close Shift oleh ${record.cashier} (Omset ${formatRp(payload.totalOmsetStruk || payload.tunai + payload.nonTunai)})`,
      actor: closingLogin
        ? {
            name: closingLogin.name,
            position: closingLogin.position,
            shift: closingLogin.shift,
          }
        : {
            name: record.cashier,
            position: 'Kasir',
            shift: '-',
          },
      flags: { clearActiveShift: true, closedOpenShiftId: openShiftId },
      state: {
        activeShift: null,
        shifts: [record],
        auditLogs: nextClosedSnapshot.auditLogs.slice(0, 1),
      },
      adminToken: activeAdminToken,
    }).then((res) => {
      if (res.ok && typeof res.version === 'number') {
        if (res.serverBootId && res.serverBootId !== liveBootIdRef.current) {
          liveBootIdRef.current = res.serverBootId;
          liveVersionRef.current = res.version;
        } else if (res.version > liveVersionRef.current) {
          liveVersionRef.current = res.version;
        }
        setLiveTimeLabel(formatWibShort(res.updatedAt));
      }
    });

    void updateLivePresence({
      clientId: liveClientIdRef.current,
      userName: 'Portal Login',
      position: '-',
      shift: '-',
    });

    const txt = isHandover
      ? [
          'SERAH TERIMA SHIFT PAGI (MANUAL)',
          'KDKMP GINTANGAN BLIMBINGSARI, BANYUWANGI',
          `ID              : ${id}`,
          `Petugas         : ${record.cashier} (${effectiveShiftName})`,
          `Mulai           : ${formatDateTimeID(payload.periodStart)}`,
          `Serah Terima    : ${formatDateTimeID(payload.periodEnd)}`,
          `Trx             : ${payload.txCount} transaksi`,
          '--------------------------------',
          `Uang Fisik Laci : ${formatRp(payload.fisik)}`,
          `Transaksi Tunai : ${formatRp(payload.tunai)}`,
          `Transaksi QRIS  : ${formatRp(payload.totalQrisStruk)}`,
          `Transfer Bank   : ${formatRp(payload.nominalTransfer)}`,
          '--------------------------------',
          ...(payload.catatanPenting ? [`Catatan Shift   : ${payload.catatanPenting}`] : ['Catatan Shift   : -']),
          'Keterangan      : Tanpa upload foto (serah terima internal ke Shift Siang)',
        ].join('\n')
      : [
          'BERITA ACARA CLOSE SHIFT',
          'KDKMP GINTANGAN BLIMBINGSARI, BANYUWANGI',
          `ID        : ${id}`,
          `Petugas   : ${record.cashier}`,
          `Mulai     : ${formatDateTimeID(payload.periodStart)}`,
          `Selesai   : ${formatDateTimeID(payload.periodEnd)}`,
          `Trx       : ${payload.txCount} transaksi`,
          `Aktivitas : ${activityCount} tercatat`,
          '--------------------------------',
          `Modal Awal    : ${formatRp(payload.modalAwal)}`,
          `Tunai POS     : ${formatRp(payload.tunai)}`,
          `Non-Tunai     : ${formatRp(payload.nonTunai)}`,
          `Target Kas    : ${formatRp(expectedCash)}`,
          `Fisik Laci    : ${formatRp(payload.fisik)}`,
          `Selisih Kas   : ${formatRp(diff)}`,
          '--------------------------------',
          `Nilai Struk   : ${formatRp(payload.nilaiStrukCloseShift)}`,
          `Total Kas     : ${formatRp(payload.totalKasStruk)}`,
          `Total QRIS    : ${formatRp(payload.totalQrisStruk)}`,
          `Total Omset   : ${formatRp(payload.totalOmsetStruk)}`,
          `Nominal TF    : ${formatRp(payload.nominalTransfer)}`,
          `Sisa Token    : ${payload.sisaTokenListrik}`,
          `Foto Lampiran : Selfie, Struk, Token, CCTV, TF`,
          `Catatan       : ${payload.alasan}`,
          ...(payload.catatanPenting ? [`Catatan Penting: ${payload.catatanPenting}`] : []),
          ...(payload.googleFormUrl ? [`Google Form   : ${payload.googleFormUrl}`] : []),
        ].join('\n');
    setReceipt({
      title: isHandover ? 'Serah Terima Shift Pagi' : 'Berita Acara Close Shift',
      content: txt,
    });

    if (!isHandover) {
      setWaReportTarget({ kind: 'close-shift', shift: record });

      const closeCaption = buildCloseShiftWaCaption({
        shift: record,
        branchLabel: nextClosedSnapshot.shiftSettings?.waBranchLabel || DEFAULT_WA_BRANCH_LABEL,
        ccTags: resolveWaCcTags(
          nextClosedSnapshot.shiftSettings,
          telegramStatusRef.current?.defaultCcTags
        ),
      });
      void (async () => {
        const collageSlots = [
          { label: 'Struk Close Shift', src: record.strukPhoto || undefined },
          { label: 'Sisa Token Listrik', src: record.tokenListrikPhoto || undefined },
          {
            label: 'Bukti Transfer / Form',
            src: record.buktiTransferPhoto || record.closeSelfiePhoto || undefined,
          },
          { label: 'Foto CCTV', src: record.cctvPhoto || record.closeSelfiePhoto || undefined },
        ];
        const collageUrl = await buildWaCollageDataUrl(collageSlots).catch(() => null);
        const fallbackImages = collageSlots
          .filter((s) => s.src && s.src.startsWith('data:image/'))
          .map((s, idx) => ({
            dataUrl: s.src as string,
            fileName: `CloseShift_${cleanFileName(record.id)}_${idx + 1}.jpg`,
          }));
        await triggerAutoTelegramReport({
          reportKind: 'close-shift',
          caption: closeCaption,
          images: collageUrl
            ? [
                {
                  dataUrl: collageUrl,
                  fileName: `Laporan_Close_Shift_${cleanFileName(record.id)}_Kolase.jpg`,
                },
              ]
            : fallbackImages,
          label: 'Laporan Close Shift',
        });
      })();
    }

    const syncStarted =
      gasConfigRef.current.url && navigator.onLine
        ? runBackgroundSync(nextClosedSnapshot, {
            successMessage: isHandover
              ? 'Serah terima Shift Pagi berhasil disinkronkan ke Sheets & Drive.'
              : `Close Shift & ${activityCount} aktivitas berhasil disinkronkan ke Sheets & Drive.`,
            failureMessage: isHandover
              ? 'Serah terima Shift Pagi tersimpan lokal (antre sinkron saat Cloud Sync siap).'
              : 'Close Shift tersimpan lokal (antre sinkron saat Cloud Sync siap).',
          })
        : Promise.resolve(false);

    if (activeAdminToken) {
      setAdminToken(null);
      adminTokenRef.current = null;
      setAdminUsername(null);
      void syncStarted.finally(() => {
        void fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${activeAdminToken}` },
        }).catch(() => {});
      });
    }
    setRole('kasir');

    if (isHandover) {
      notify(
        'Serah terima Shift Pagi berhasil disimpan. Data siap dilihat Shift Siang.'
      );
    } else if (gasConfigRef.current.url && navigator.onLine) {
      notify(
        `Close Shift (${activityCount} aktivitas) tersimpan & akun otomatis keluar. Menyinkronkan ke Sheets & Drive...`,
        'info'
      );
    } else {
      notify(
        `Close Shift (${activityCount} aktivitas) tersimpan & akun otomatis keluar (siap sinkron ke Drive & Sheets).`
      );
    }
  };

  const resolveOpenShiftAttendanceRecord = (shift: ActiveShift): AttendanceRecord => {
    const openMs = new Date(shift.openedAt).getTime();
    const matched = state.attendance.find(
      (a) =>
        a.employeeName.trim().toLowerCase() === shift.openedBy.trim().toLowerCase() &&
        (a.status === 'Masuk' || a.status === 'Hadir') &&
        Boolean(a.timestampISO) &&
        Math.abs(new Date(a.timestampISO).getTime() - openMs) < 6 * 3600 * 1000
    );
    if (matched) {
      return {
        ...matched,
        photo: matched.photo || shift.selfiePhoto || '',
      };
    }
    return {
      id: `ATT-OPN-${shift.id}`,
      employeeId: 'KDKMP',
      employeeName: shift.openedBy,
      status: 'Masuk',
      timestampISO: shift.openedAt,
      timestampText: shift.photoTimestamp || formatDateTimeID(shift.openedAt),
      location: shift.alamat || tenantRef.current.coopAddress || tenantRef.current.coopName,
      lat: shift.lat ?? null,
      lng: shift.lng ?? null,
      alamat: shift.alamat || '',
      note: shift.catatanPenting || shift.catatan || 'Absensi Open Shift',
      photo: shift.selfiePhoto || '',
      syncStatus: 'synced',
    };
  };

  const resolveCloseShiftAttendanceRecord = (shift: ShiftRecord): AttendanceRecord => {
    const closeIso = shift.periodEnd || shift.date;
    const closeMs = new Date(closeIso).getTime();
    const cleanedCashier = (shift.cashier || '').replace(/\s*\(Ditutup Admin:.*\)$/i, '').trim();
    const matched = state.attendance.find(
      (a) =>
        a.employeeName.trim().toLowerCase() === cleanedCashier.toLowerCase() &&
        a.status === 'Pulang' &&
        Boolean(a.timestampISO) &&
        Math.abs(new Date(a.timestampISO).getTime() - closeMs) < 6 * 3600 * 1000
    );
    if (matched) {
      return {
        ...matched,
        photo: matched.photo || shift.closeSelfiePhoto || '',
      };
    }
    return {
      id: `ATT-CLS-${shift.id}`,
      employeeId: 'KDKMP',
      employeeName: cleanedCashier || shift.cashier || 'Kasir',
      status: 'Pulang',
      timestampISO: closeIso,
      timestampText: formatDateTimeID(closeIso),
      location: tenantRef.current.coopAddress || tenantRef.current.coopName,
      lat: null,
      lng: null,
      alamat: '',
      note: shift.catatanPenting || shift.alasan || 'Absensi Close Shift',
      photo: shift.closeSelfiePhoto || '',
      syncStatus: 'synced',
    };
  };

  const handleShareWaAttendance = async (rec: AttendanceRecord) => {
    if (!isAdminAuthenticated) {
      notify('Hanya Admin atau Manager yang dapat membagikan laporan absensi ke WhatsApp.', 'warning');
      return;
    }
    const matchedEmp = (state.employees || []).find(
      (e) => e.name.trim().toLowerCase() === rec.employeeName.trim().toLowerCase()
    );
    const caption = buildAttendanceWaCaption({
      attendanceType: rec.status,
      employeeName: rec.employeeName,
      employeeRole: matchedEmp?.role,
      managerName: resolveWaManagerName(state.employees || [], state.shiftSettings),
      workDayCount: countEmployeeWorkDays(
        state.attendance,
        rec.employeeName,
        rec.timestampISO,
        matchedEmp
      ),
      timestampISO: rec.timestampISO,
      branchSlug: state.shiftSettings?.waBranchSlug || DEFAULT_WA_BRANCH_SLUG,
      ccTags: resolveWaCcTags(state.shiftSettings, telegramDefaultCc),
      note: rec.note,
    });
    const fileBase = `Absen_${cleanFileName(rec.status)}_${cleanFileName(rec.employeeName)}`;
    const images =
      rec.photo && rec.photo.startsWith('data:image/')
        ? [{ dataUrl: rec.photo, fileName: `${fileBase}.jpg` }]
        : [];
    const res = await shareToWhatsAppNative({
      title: 'Report Absen Daily KDKMP',
      text: caption,
      images,
    });
    if (res.ok) {
      notify('Laporan absensi & foto siap dibagikan ke WhatsApp.', 'success');
    } else if (res.reason === 'unsupported') {
      await copyToClipboard(caption);
      setWaReportTarget({ kind: 'attendance', record: rec });
      notify(
        'Teks laporan WA disalin. Perangkat desktop tidak mendukung kirim gambar langsung — gunakan tombol WhatsApp Web atau Unduh Foto.',
        'info'
      );
    } else if (res.reason === 'error') {
      notify('Gagal membuka menu Bagikan WA. Coba lewat tombol Telegram untuk salin teks & foto.', 'warning');
    }
  };

  const handleOpenWaAttendance = (rec: AttendanceRecord) => {
    if (!isAdminAuthenticated) {
      notify('Hanya Admin atau Manager yang dapat membuka laporan absensi karyawan.', 'warning');
      return;
    }
    setWaReportTarget({ kind: 'attendance', record: rec });
  };

  const handleShareWaShiftReport = async (sh: ShiftRecord) => {
    const caption = buildCloseShiftWaCaption({
      shift: sh,
      branchLabel: state.shiftSettings?.waBranchLabel || DEFAULT_WA_BRANCH_LABEL,
      ccTags: resolveWaCcTags(state.shiftSettings, telegramDefaultCc),
    });
    const fileBase = `Laporan_Close_Shift_${cleanFileName(sh.id)}`;
    const photoSlots = [
      { label: 'Struk Close Shift', src: sh.strukPhoto || undefined },
      { label: 'Sisa Token Listrik', src: sh.tokenListrikPhoto || undefined },
      {
        label: 'Bukti Transfer / Form',
        src: sh.buktiTransferPhoto || sh.closeSelfiePhoto || undefined,
      },
      { label: 'Foto CCTV', src: sh.cctvPhoto || sh.closeSelfiePhoto || undefined },
    ];
    const images = photoSlots
      .filter((s) => s.src && s.src.startsWith('data:image/'))
      .map((s, idx) => ({
        dataUrl: s.src as string,
        fileName: `${fileBase}_${idx + 1}_${cleanFileName(s.label)}.jpg`,
      }));

    const res = await shareToWhatsAppNative({
      title: 'Laporan Close Shift KDKMP',
      text: caption,
      images,
    });
    if (res.ok) {
      notify(
        images.length > 0
          ? `Laporan Close Shift & ${images.length} foto terpisah siap dibagikan ke WhatsApp.`
          : 'Laporan Close Shift siap dibagikan ke WhatsApp.',
        'success'
      );
    } else if (res.reason === 'unsupported') {
      await copyToClipboard(caption);
      setWaReportTarget({ kind: 'close-shift', shift: sh });
      notify(
        'Teks laporan WA disalin. Perangkat desktop tidak mendukung kirim gambar langsung — gunakan tombol WhatsApp Web atau Unduh Foto.',
        'info'
      );
    } else if (res.reason === 'error') {
      notify('Gagal membuka menu Bagikan WA. Coba lewat tombol Laporan Telegram untuk salin teks & foto.', 'warning');
    }
  };

  const handleSaveArchive = (
    payload: Omit<ReportArchive, 'id' | 'waktuDibuat' | 'dibuatOleh' | 'syncStatus'>
  ) => {
    if (readOnly) return;
    const id = genIdempotencyKey('ARS');
    const archive: ReportArchive = {
      id,
      ...payload,
      waktuDibuat: new Date().toISOString(),
      dibuatOleh: role,
      syncStatus: 'pending',
    };
    const next = appendAudit(
      { ...stateRef.current, reportArchives: [archive, ...stateRef.current.reportArchives] },
      'Simpan Arsip Laporan',
      id,
      `Arsip ${archive.periode} (${archive.label}) - POS ${formatRp(archive.kpi.posTotal)}`,
      role
    );
    stateRef.current = next;
    setState(next);

    emitLiveDelta('archive', `Arsip laporan ${archive.periode} (${archive.label})`, {
      reportArchives: [archive],
      auditLogs: next.auditLogs.slice(0, 1),
    });
    notify(`Arsip laporan ${archive.periode} berhasil disimpan.`);
  };

  const handleDeleteArchive = (id: string) => {
    if (!isAdminAuthenticated) {
      notify('Hanya Admin terautentikasi yang dapat menghapus arsip.', 'warning');
      return;
    }
    const next = appendAudit(
      { ...stateRef.current, reportArchives: stateRef.current.reportArchives.filter((a) => a.id !== id) },
      'Hapus Arsip',
      id,
      'Snapshot arsip dihapus oleh Admin',
      'admin'
    );
    stateRef.current = next;
    setState(next);

    emitLiveDelta(
      'archive',
      `Arsip ${id} dihapus oleh Admin`,
      { auditLogs: next.auditLogs.slice(0, 1) },
      { flags: { deletedArchiveId: id } }
    );
    notify('Arsip laporan dihapus.', 'info');
  };

  // Load server-tracked report export status whenever Admin is authenticated
  useEffect(() => {
    if (!isAdminAuthenticated || !adminToken) {
      setReportExportStatusLoaded(false);
      autoExportAttemptedKeyRef.current = '';
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/reports/export-status', {
          headers: { Authorization: `Bearer ${adminToken}` },
        });
        if (!res.ok) return;
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          autoExportEnabled?: ReportExportStatus['autoExportEnabled'];
          exportedPeriods?: ReportExportStatus['exportedPeriods'];
        };
        if (!cancelled && json.ok && json.autoExportEnabled && json.exportedPeriods) {
          setReportExportStatus({
            autoExportEnabled: json.autoExportEnabled,
            exportedPeriods: json.exportedPeriods,
          });
          setReportExportStatusLoaded(true);
        }
      } catch {
        // Keep unloaded if offline; auto-export will wait until online & synced
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAdminAuthenticated, adminToken]);

  const handleGenerateReportAiAnalysis = useCallback(
    async (
      data: ComprehensiveReportData
    ): Promise<{ ok: true; analysis: ReportAiAnalysis } | { ok: false; error: string }> => {
      const token = adminTokenRef.current;
      if (!token) {
        return { ok: false, error: 'Sesi Admin diperlukan untuk menjalankan analisis AI.' };
      }
      try {
        const { buildReportAiMetrics } = await import('./lib/reports');
        const res = await fetch('/api/reports/ai-analysis', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            period: data.period,
            label: data.label,
            displayRange: data.displayRange,
            metrics: buildReportAiMetrics(data),
          }),
        });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          analysis?: ReportAiAnalysis;
          error?: string;
        };
        if (!res.ok || !json.ok || !json.analysis) {
          return {
            ok: false,
            error: json.error || `Gagal menjalankan analisis AI (HTTP ${res.status}).`,
          };
        }
        return { ok: true, analysis: json.analysis };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? `Koneksi ke server AI gagal: ${err.message}`
              : 'Koneksi ke server AI gagal.',
        };
      }
    },
    []
  );

  const handleToggleAutoExport = useCallback(
    async (period: ReportPeriod, enabled: boolean) => {
      const token = adminTokenRef.current;
      if (!token) {
        notify('Hanya Admin yang dapat mengubah jadwal ekspor otomatis.', 'warning');
        return;
      }
      try {
        const res = await fetch('/api/reports/auto-settings', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ period, enabled }),
        });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          autoExportEnabled?: ReportExportStatus['autoExportEnabled'];
          exportedPeriods?: ReportExportStatus['exportedPeriods'];
          error?: string;
        };
        if (!res.ok || !json.ok || !json.autoExportEnabled || !json.exportedPeriods) {
          notify(json.error || 'Gagal menyimpan pengaturan ekspor otomatis.', 'error');
          return;
        }
        setReportExportStatus({
          autoExportEnabled: json.autoExportEnabled,
          exportedPeriods: json.exportedPeriods,
        });
        notify(
          `Ekspor otomatis laporan ${period} ${enabled ? 'diaktifkan' : 'dinonaktifkan'}.`,
          'info'
        );
      } catch {
        notify('Gagal terhubung ke server untuk menyimpan pengaturan.', 'error');
      }
    },
    [notify]
  );

  const handleMarkReportExported = useCallback(
    async (
      period: ReportPeriod,
      label: string,
      mode: 'manual' | 'auto',
      hasAi: boolean,
      formats: Array<'pdf' | 'excel' | 'archive'>
    ) => {
      const token = adminTokenRef.current;
      if (!token) return;
      try {
        const res = await fetch('/api/reports/mark-exported', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ period, label, mode, hasAi, formats }),
        });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          autoExportEnabled?: ReportExportStatus['autoExportEnabled'];
          exportedPeriods?: ReportExportStatus['exportedPeriods'];
        };
        if (res.ok && json.ok && json.autoExportEnabled && json.exportedPeriods) {
          setReportExportStatus({
            autoExportEnabled: json.autoExportEnabled,
            exportedPeriods: json.exportedPeriods,
          });
        }
      } catch {
        // Ignore silent status persistence error while offline
      }
    },
    []
  );

  // Automatic Export Scheduler: exports most recently completed week/month/year if Admin hasn't exported manually
  useEffect(() => {
    if (!ready || !isAdminAuthenticated || !reportExportStatusLoaded || readOnly) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const todayKey = getWibDateKey();
    const attemptSignature = `${adminToken ? adminToken.slice(0, 8) : ''}:${todayKey}`;
    if (autoExportAttemptedKeyRef.current === attemptSignature) return;

    const enabledPeriods = (['mingguan', 'bulanan', 'tahunan'] as const).filter(
      (p) => reportExportStatus.autoExportEnabled[p]
    );
    if (enabledPeriods.length === 0) {
      autoExportAttemptedKeyRef.current = attemptSignature;
      return;
    }

    autoExportAttemptedKeyRef.current = attemptSignature;
    let cancelled = false;

    (async () => {
      const {
        computeComprehensiveReportData,
        exportExecutiveReportToExcel,
        getLastCompletedPeriodRef,
      } = await import('./lib/reports');
      if (cancelled) return;

      const pendingTargets = enabledPeriods
        .map((p) => getLastCompletedPeriodRef(p))
        .filter((target) => !reportExportStatus.exportedPeriods[`${target.period}:${target.label}`]);

      if (pendingTargets.length === 0) return;

      const { exportExecutiveReportToPdf } = await import('./lib/executiveReportPdf');
      if (cancelled) return;

      setAutoExportRunning(true);
      const exportedLabels: string[] = [];
      let aiFailedReason = '';

      for (const target of pendingTargets) {
        if (cancelled) break;
        const data = computeComprehensiveReportData(stateRef.current, target.period, target.ref, {
          includeAudit: true,
          exportMode: 'auto',
        });

        let aiAnalysis: ReportAiAnalysis | null = null;
        const aiRes = await handleGenerateReportAiAnalysis(data);
        if (aiRes.ok) {
          aiAnalysis = aiRes.analysis;
        } else if (!aiFailedReason) {
          aiFailedReason = aiRes.error;
        }

        const archiveId = genIdempotencyKey('ARS');
        const autoArchive: ReportArchive = {
          id: archiveId,
          periode: data.period,
          label: data.label,
          rentangTanggal: data.displayRange,
          kpi: data.kpi,
          details: data.details,
          aiAnalysis: aiAnalysis || undefined,
          exportMode: 'auto',
          autoSummary: aiAnalysis
            ? `Auto-export dengan analisis AI (skor ${aiAnalysis.skorKesehatan}/100)`
            : 'Auto-export PDF & Excel (analisis AI belum tersedia)',
          waktuDibuat: new Date().toISOString(),
          dibuatOleh: 'sistem-otomatis',
          syncStatus: 'pending',
        };

        const next = appendAudit(
          { ...stateRef.current, reportArchives: [autoArchive, ...stateRef.current.reportArchives] },
          'Auto-Export Laporan',
          archiveId,
          `Ekspor otomatis ${data.period} (${data.label}) PDF & Excel${aiAnalysis ? ' + AI' : ''}`,
          'admin'
        );
        stateRef.current = next;
        setState(next);
        emitLiveDelta('archive', `Auto-export laporan ${data.period} (${data.label})`, {
          reportArchives: [autoArchive],
          auditLogs: next.auditLogs.slice(0, 1),
        });

        exportExecutiveReportToExcel(data, aiAnalysis);
        exportExecutiveReportToPdf(data, aiAnalysis);
        await handleMarkReportExported(
          data.period,
          data.label,
          'auto',
          Boolean(aiAnalysis),
          ['pdf', 'excel', 'archive']
        );
        exportedLabels.push(`${data.period} (${data.label})`);
      }

      if (!cancelled) {
        setAutoExportRunning(false);
        if (exportedLabels.length > 0) {
          notify(
            `Sistem mengekspor otomatis PDF & Excel untuk: ${exportedLabels.join(', ')}.${
              aiFailedReason ? ` (Catatan AI: ${aiFailedReason})` : ''
            }`,
            aiFailedReason ? 'warning' : 'success'
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    ready,
    isAdminAuthenticated,
    adminToken,
    reportExportStatusLoaded,
    reportExportStatus,
    readOnly,
    handleGenerateReportAiAnalysis,
    handleMarkReportExported,
    notify,
  ]);

  // Exports & Imports
  const handleExportExcel = async () => {
    const { exportAllToExcel } = await import('./lib/reports');
    exportAllToExcel(state);
    notify('File Excel (.xlsx) multi-sheet berhasil diunduh.');
  };

  const handleExportZip = async () => {
    const { downloadImagesZIP } = await import('./lib/reports');
    const count = await downloadImagesZIP(state);
    if (count === 0) {
      notify('Belum ada foto tersimpan untuk di-ZIP.', 'warning');
    } else {
      notify(`Arsip ZIP berisi ${count} foto berhasil diunduh.`);
    }
  };

  const handleExportJson = () => {
    triggerDownloadBlob(
      new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }),
      `${cleanFileName(tenantRef.current.coopName || 'KDKMP_Digital')}_${getWibDateKey()}.json`
    );
    notify('Backup JSON berhasil diunduh.');
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isAdminAuthenticated) {
      notify('Import data hanya diizinkan untuk Admin terautentikasi.', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.target?.result || ''));
        const normalized = normalizeState(parsed);
        const preservedLogin = stateRef.current.activeLogin;
        const next: AppState = { ...normalized, activeLogin: preservedLogin };
        stateRef.current = next;
        setState(next);
        const { activeLogin: _omitLogin, ...importPayload } = next;
        emitLiveDelta('import', 'Import backup JSON oleh Admin', importPayload);
        notify('Data backup JSON berhasil diimpor.');
      } catch {
        notify('Format file JSON tidak valid.', 'error');
      }
    };
    reader.readAsText(file);
  };

  const handleResetData = () => {
    if (!isAdminAuthenticated) {
      notify('Reset data hanya diizinkan untuk Admin terautentikasi.', 'warning');
      return;
    }
    const fresh = createDefaultState();
    const preservedLogin = stateRef.current.activeLogin;
    const next: AppState = { ...fresh, activeLogin: preservedLogin };
    stateRef.current = next;
    setState(next);
    void saveStoredState(next);
    setConfirmResetOpen(false);
    const { activeLogin: _omitLogin, ...resetPayload } = fresh;
    emitLiveDelta('reset', 'Data bersama direset Admin', resetPayload, { flags: { reset: true } });
    notify('Data lokal & server live dikembalikan ke data awal.', 'info');
  };

  const handlePortalLogin = async (
    payload: PortalLoginPayload,
    options?: { takeover?: boolean }
  ): Promise<PortalLoginResult> => {
    const cleanedShift = normalizeScheduleShift(payload.shift);
    const todayKey = getWibDateKey(payload.timestampISO);
    const matchedEmployee = stateRef.current.employees.find(
      (e) => e.name.trim().toLowerCase() === payload.name.trim().toLowerCase()
    );
    const latestCheckInToday = stateRef.current.attendance.find(
      (a) =>
        a.employeeName.trim().toLowerCase() === payload.name.trim().toLowerCase() &&
        (a.status === 'Masuk' || a.status === 'Hadir') &&
        Boolean(a.timestampISO) &&
        getWibDateKey(a.timestampISO) === todayKey
    );

    const timingEval = evaluatePortalAttendanceTiming({
      shift: cleanedShift,
      attendanceType: payload.attendanceType,
      timestampISO: payload.timestampISO,
      checkInISO: latestCheckInToday?.timestampISO,
    });

    const attId = genIdempotencyKey('ATT');
    const attendanceEntry: AttendanceRecord = {
      id: attId,
      employeeId: 'KDKMP',
      employeeName: payload.name,
      status: payload.attendanceType,
      timestampISO: payload.timestampISO,
      timestampText: payload.timestampText,
      location: payload.location,
      lat: payload.lat,
      lng: payload.lng,
      alamat: payload.alamat,
      note: timingEval.statusNote,
      isRevised: false,
      photo: payload.photo,
      syncStatus: 'pending',
    };

    try {
      localStorage.setItem('kdkmp_last_employee_name', payload.name);
      // Do not overwrite last name when checking out other account if needed
    } catch {
      // ignore
    }

    // Check-Out / Izin from Portal Login: save + sync to Sheets/Drive + show receipt on portal (NO dashboard entry)
    if (payload.attendanceType !== 'Masuk') {
      const nextSnapshot = appendAudit(
        {
          ...stateRef.current,
          activeLogin: null,
          attendance: [attendanceEntry, ...stateRef.current.attendance],
        },
        payload.attendanceType === 'Pulang' ? 'Absen Pulang Portal' : 'Izin / Sakit Portal',
        attId,
        `${payload.name} (${payload.position}) · ${timingEval.statusNote}`,
        role
      );

      stateRef.current = nextSnapshot;
      setState(nextSnapshot);
      const checkoutSessionToken = sessionTokenRef.current;
      sessionTokenRef.current = '';
      saveDeviceSession(null);
      void releaseAccountSession({
        name: payload.name,
        deviceId: deviceIdRef.current,
        sessionToken: checkoutSessionToken || undefined,
        adminToken: adminTokenRef.current,
      });

      const willSyncCloud = Boolean(gasConfigRef.current.url && navigator.onLine);
      const workDayCount = countEmployeeWorkDays(
        nextSnapshot.attendance,
        payload.name,
        attendanceEntry.timestampISO,
        matchedEmployee
      );
      const waCaption = buildAttendanceWaCaption({
        attendanceType: payload.attendanceType,
        employeeName: payload.name,
        employeeRole: matchedEmployee?.role || payload.position,
        managerName: resolveWaManagerName(nextSnapshot.employees, nextSnapshot.shiftSettings),
        workDayCount,
        timestampISO: attendanceEntry.timestampISO,
        branchSlug: nextSnapshot.shiftSettings?.waBranchSlug || DEFAULT_WA_BRANCH_SLUG,
        ccTags: resolveWaCcTags(
          nextSnapshot.shiftSettings,
          telegramStatusRef.current?.defaultCcTags
        ),
        note: payload.catatanPenting,
      });
      setPortalReceipt({
        id: attId,
        name: payload.name,
        position: payload.position,
        shift: cleanedShift,
        attendanceType: payload.attendanceType,
        timestampText: payload.timestampText,
        location: payload.location,
        timingNote: timingEval.statusNote,
        onTime: timingEval.onTime,
        workedMinutes: timingEval.workedMinutes,
        checkInTimeText: latestCheckInToday?.timestampText,
        syncLabel: willSyncCloud
          ? 'Tersimpan & menyinkronkan ke Google Sheets & Drive'
          : 'Tersimpan lokal (antre sinkron Cloud)',
        photo: payload.photo,
        workDayCount,
        waCaption,
      });
      setPortalDefaultMode('Masuk');
      setPortalDefaultName(payload.name);

      void triggerAutoTelegramReport({
        reportKind: 'attendance',
        caption: waCaption,
        images:
          payload.photo && payload.photo.startsWith('data:image/')
            ? [
                {
                  dataUrl: payload.photo,
                  fileName: `Absen_${cleanFileName(payload.attendanceType)}_${cleanFileName(payload.name)}.jpg`,
                },
              ]
            : [],
        label: `Absen ${payload.attendanceType} (${payload.name})`,
      });

      void updateLivePresence({
        clientId: liveClientIdRef.current,
        userName: 'Portal Login',
        position: '-',
        shift: '-',
      });

      emitLiveDelta(
        payload.attendanceType === 'Pulang' ? 'absen-pulang' : 'absen-izin',
        `${payload.name} (${payload.attendanceType}) via portal`,
        {
          attendance: [attendanceEntry],
          auditLogs: nextSnapshot.auditLogs.slice(0, 1),
        }
      );

      if (willSyncCloud) {
        void runBackgroundSync(nextSnapshot, {
          successMessage: `Absen ${payload.attendanceType} ${payload.name} berhasil disinkronkan ke Sheets & Drive.`,
          failureMessage: `Absen ${payload.attendanceType} tersimpan lokal (antre Cloud Sync).`,
        });
      } else {
        notify(`Absen ${payload.attendanceType} ${payload.name} tercatat.`, 'success');
      }
      return { ok: true };
    }

    // Masuk / Login Flow: record BOTH LoginLog + AttendanceRecord + enter dashboard
    const id = genIdempotencyKey('LGN');
    const loginEntry: LoginLog = {
      id,
      name: payload.name,
      position: payload.position,
      shift: cleanedShift,
      timestampISO: payload.timestampISO,
      timestampText: payload.timestampText,
      dateText: payload.dateText,
      timeText: payload.timeText,
      location: payload.location,
      alamat: payload.alamat,
      lat: payload.lat,
      lng: payload.lng,
      photo: payload.photo,
      syncStatus: 'pending',
    };

    const normalizedPos = normalizePortalPosition(payload.position);
    if (normalizedPos !== 'Manager' && adminTokenRef.current) {
      const staleToken = adminTokenRef.current;
      void fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${staleToken}` },
      }).catch(() => {});
      setAdminToken(null);
      adminTokenRef.current = null;
      setAdminUsername(null);
    }

    // Enforce server-authoritative single-device session lock BEFORE entering dashboard
    const claimRes = await claimAccountSession({
      name: payload.name,
      position: payload.position,
      shift: cleanedShift,
      loginId: id,
      deviceId: deviceIdRef.current,
      deviceLabel: getDeviceLabel(),
      sessionToken: sessionTokenRef.current || undefined,
      takeover: options?.takeover,
      adminToken: adminTokenRef.current,
    });
    if (!claimRes.ok) {
      return {
        ok: false,
        code: claimRes.code,
        error:
          claimRes.error ||
          'Akun ini sedang login di perangkat lain. Satu akun hanya dapat login di 1 perangkat.',
        activeSession: claimRes.activeSession,
      };
    }
    sessionTokenRef.current = claimRes.sessionToken || '';
    if (Array.isArray(claimRes.activeSessions)) {
      setActiveSessions(claimRes.activeSessions);
    }

    const nextRole: Role =
      normalizedPos === 'Manager' && adminTokenRef.current ? 'admin' : 'kasir';
    setRole(nextRole);
    setPortalReceipt(null);
    setPortalDefaultMode('Masuk');
    setPortalDefaultName(payload.name);

    let nextActiveShift = stateRef.current.activeShift;
    let openedShiftId = '';
    if (payload.openShiftNow && !stateRef.current.activeShift) {
      openedShiftId = genIdempotencyKey('OPN');
      const note = (payload.catatanPenting || '').trim();
      nextActiveShift = {
        id: openedShiftId,
        openedAt: payload.timestampISO,
        openedBy: payload.name,
        modalAwal: Math.max(0, safeNum(payload.modalAwal, 0)),
        catatan: note,
        catatanPenting: note,
        selfiePhoto: payload.photo,
        lat: payload.lat,
        lng: payload.lng,
        alamat: payload.alamat,
        photoTimestamp: payload.timestampText,
        role: nextRole,
        shiftName: cleanedShift,
        syncStatus: 'pending',
      };
    }

    let nextSnapshot = appendAudit(
      {
        ...stateRef.current,
        activeLogin: loginEntry,
        activeShift: nextActiveShift,
        attendance: [attendanceEntry, ...stateRef.current.attendance],
        loginLogs: [loginEntry, ...stateRef.current.loginLogs],
      },
      'Login & Absen Masuk Portal',
      id,
      `${payload.name} (${payload.position}) · ${timingEval.statusNote} · ${payload.location}`,
      nextRole
    );

    if (openedShiftId && nextActiveShift) {
      nextSnapshot = appendAudit(
        nextSnapshot,
        'Open Shift (saat Login)',
        openedShiftId,
        `Dibuka oleh ${payload.name} · Modal Awal ${formatRp(nextActiveShift.modalAwal)}${nextActiveShift.catatanPenting ? ` · Catatan: ${nextActiveShift.catatanPenting}` : ''}`,
        nextRole
      );
    }

    stateRef.current = nextSnapshot;
    setState(nextSnapshot);
    setActiveTab('dashboard');
    saveDeviceSession({
      activeLogin: loginEntry,
      role: 'kasir',
      activeTab: 'dashboard',
      deviceId: deviceIdRef.current,
      sessionToken: sessionTokenRef.current || undefined,
      savedAt: new Date().toISOString(),
    });
    void saveStoredState(nextSnapshot);

    const checkInWorkDays = countEmployeeWorkDays(
      nextSnapshot.attendance,
      payload.name,
      attendanceEntry.timestampISO,
      matchedEmployee
    );
    const checkInCaption = buildAttendanceWaCaption({
      attendanceType: 'Masuk',
      employeeName: payload.name,
      employeeRole: matchedEmployee?.role || payload.position,
      managerName: resolveWaManagerName(nextSnapshot.employees, nextSnapshot.shiftSettings),
      workDayCount: checkInWorkDays,
      timestampISO: attendanceEntry.timestampISO,
      branchSlug: nextSnapshot.shiftSettings?.waBranchSlug || DEFAULT_WA_BRANCH_SLUG,
      ccTags: resolveWaCcTags(
        nextSnapshot.shiftSettings,
        telegramStatusRef.current?.defaultCcTags
      ),
      note: payload.catatanPenting,
    });
    void triggerAutoTelegramReport({
      reportKind: 'attendance',
      caption: checkInCaption,
      images:
        payload.photo && payload.photo.startsWith('data:image/')
          ? [
              {
                dataUrl: payload.photo,
                fileName: `Absen_Masuk_${cleanFileName(payload.name)}.jpg`,
              },
            ]
          : [],
      label: `Absen Masuk (${payload.name})`,
    });

    void updateLivePresence({
      clientId: liveClientIdRef.current,
      userName: payload.name,
      position: payload.position,
      shift: cleanedShift,
    });
    void publishLiveDelta({
      clientId: liveClientIdRef.current,
      action: openedShiftId ? 'open-shift' : 'login',
      summary: openedShiftId
        ? `${payload.name} absen masuk, login & buka shift (${cleanedShift})`
        : `${payload.name} absen masuk & login (${cleanedShift})`,
      actor: {
        name: payload.name,
        position: payload.position,
        shift: cleanedShift,
      },
      state: {
        attendance: [attendanceEntry],
        loginLogs: [loginEntry],
        ...(openedShiftId && nextActiveShift ? { activeShift: nextActiveShift } : {}),
        auditLogs: nextSnapshot.auditLogs.slice(0, openedShiftId ? 2 : 1),
      },
      adminToken: adminTokenRef.current,
    }).then((res) => {
      if (res.ok && typeof res.version === 'number') {
        if (res.serverBootId && res.serverBootId !== liveBootIdRef.current) {
          liveBootIdRef.current = res.serverBootId;
          liveVersionRef.current = res.version;
        } else if (res.version > liveVersionRef.current) {
          liveVersionRef.current = res.version;
        }
        setLiveTimeLabel(formatWibShort(res.updatedAt));
      }
    });

    if (gasConfigRef.current.url && navigator.onLine) {
      notify(
        timingEval.withinGrace
          ? `Selamat datang, ${payload.name}. Absen masuk tercatat Dalam Toleransi (≤60 mnt) — menyinkronkan ke Sheets & Drive...`
          : timingEval.onTime
            ? `Selamat datang, ${payload.name}. Absen masuk Tepat Waktu — menyinkronkan ke Sheets & Drive...`
            : `Selamat datang, ${payload.name}. Tercatat ${timingEval.statusNote.split(' · ').pop() || 'Terlambat'} — menyinkronkan ke Cloud...`,
        timingEval.onTime ? 'info' : 'warning'
      );
      void runBackgroundSync(nextSnapshot, {
        successMessage: 'Absensi masuk, log login & foto selfie berhasil disinkronkan ke Sheets & Drive.',
        failureMessage: 'Absensi masuk tersimpan lokal (antre sinkron saat Cloud Sync siap).',
      });
    } else {
      notify(
        timingEval.withinGrace
          ? `Selamat datang, ${payload.name}. Absen masuk otomatis tercatat Dalam Toleransi (≤60 mnt).`
          : timingEval.onTime
            ? `Selamat datang, ${payload.name}. Absen masuk otomatis Tepat Waktu tercatat.`
            : `Selamat datang, ${payload.name}. Absen masuk tercatat (${timingEval.statusNote.split(' · ').pop() || 'Terlambat'}).`,
        timingEval.onTime ? 'success' : 'warning'
      );
    }
    return { ok: true };
  };

  const handlePortalLogout = (options?: { presetCheckOut?: boolean }) => {
    if (mustCloseShiftToExit) {
      setMobileMenuOpen(false);
      setShiftLogoutPromptOpen(true);
      return;
    }
    const activeLogin = stateRef.current.activeLogin;
    const prevSessionToken = sessionTokenRef.current;
    sessionTokenRef.current = '';
    if (options?.presetCheckOut && activeLogin) {
      setPortalDefaultMode('Pulang');
      setPortalDefaultName(activeLogin.name);
      setPortalReceipt(null);
    } else {
      setPortalDefaultMode('Masuk');
      setPortalReceipt(null);
    }
    if (activeLogin) {
      void releaseAccountSession({
        name: activeLogin.name,
        deviceId: deviceIdRef.current,
        sessionToken: prevSessionToken || undefined,
        loginId: activeLogin.id,
        adminToken: adminTokenRef.current,
      });
      const next = appendAudit(
        stateRef.current,
        'Logout Portal',
        activeLogin.id,
        `${activeLogin.name} (${activeLogin.position}) · ${activeLogin.shift}`,
        role
      );
      const nextCleared = { ...next, activeLogin: null };
      stateRef.current = nextCleared;
      setState(nextCleared);
      saveDeviceSession(null);
      void saveStoredState(nextCleared);
      emitLiveDelta('logout', `${activeLogin.name} keluar dari portal`, {
        auditLogs: next.auditLogs.slice(0, 1),
      });
      if (gasConfigRef.current.url && navigator.onLine) {
        void runBackgroundSync(next, { silent: true });
      }
    } else {
      const nextCleared = { ...stateRef.current, activeLogin: null };
      stateRef.current = nextCleared;
      setState(nextCleared);
      saveDeviceSession(null);
      void saveStoredState(nextCleared);
    }
    setActiveTab('dashboard');
    void updateLivePresence({
      clientId: liveClientIdRef.current,
      userName: 'Portal Login',
      position: '-',
      shift: '-',
    });
    if (adminToken) {
      void fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      }).catch(() => {});
      setAdminToken(null);
      adminTokenRef.current = null;
      setAdminUsername(null);
    }
    setRole('kasir');
    notify(
      options?.presetCheckOut
        ? 'Portal dibuka dalam mode Absen Pulang. Ambil foto selfie untuk menyimpan Check-Out.'
        : 'Anda keluar dari sesi aktif. Silakan login kembali.',
      'info'
    );
  };

  // Auto-logout idle non-Admin sessions without an open shift (45m) & remind open-shift holders (2h)
  const lastActivityRef = useRef<number>(Date.now());
  const idleReminderSentRef = useRef<boolean>(false);
  useEffect(() => {
    if (!state.activeLogin) return;
    lastActivityRef.current = Date.now();
    idleReminderSentRef.current = false;

    const markActive = () => {
      lastActivityRef.current = Date.now();
      idleReminderSentRef.current = false;
    };
    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'keydown',
      'touchstart',
      'scroll',
    ];
    for (const ev of events) {
      window.addEventListener(ev, markActive, { passive: true });
    }
    const timer = setInterval(() => {
      const login = stateRef.current.activeLogin;
      if (!login) return;
      const idleMs = Date.now() - lastActivityRef.current;
      const holdsOpenShift = Boolean(
        stateRef.current.activeShift &&
          normalizeAccountKey(stateRef.current.activeShift.openedBy || '') ===
            normalizeAccountKey(login.name)
      );
      if (holdsOpenShift) {
        if (idleMs >= 2 * 60 * 60 * 1000 && !idleReminderSentRef.current) {
          idleReminderSentRef.current = true;
          notify(
            'Pengingat: Shift Anda masih terbuka dan tidak ada aktivitas 2 jam. Jika sudah selesai bertugas, silakan Close Shift.',
            'warning'
          );
        }
        return;
      }
      if (!isAdminAuthenticated && idleMs >= 45 * 60 * 1000) {
        const prevToken = sessionTokenRef.current;
        void releaseAccountSession({
          name: login.name,
          deviceId: deviceIdRef.current,
          sessionToken: prevToken || undefined,
          loginId: login.id,
          adminToken: adminTokenRef.current,
        });
        clearLocalSessionAfterForceEvent(
          'Sesi ditutup otomatis karena tidak ada aktivitas selama 45 menit. Silakan login kembali bila diperlukan.'
        );
      }
    }, 60 * 1000);
    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, markActive);
      }
      clearInterval(timer);
    };
  }, [state.activeLogin, isAdminAuthenticated, clearLocalSessionAfterForceEvent, notify]);

  const toastLayer = (
    <div className="fixed top-4 right-4 z-[70] flex flex-col gap-2 max-w-xs w-[calc(100%-2rem)] pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className={`pointer-events-auto rounded-xl px-4 py-2.5 text-xs font-semibold text-white shadow-lg ${
            t.type === 'error'
              ? 'bg-red-700'
              : t.type === 'warning'
                ? 'bg-amber-700'
                : t.type === 'info'
                  ? 'bg-slate-900'
                  : 'bg-emerald-700'
          }`}
        >
          {t.message}
        </div>
      ))}
    </div>
  );

  if (!ready) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[#f6f6f7] p-6">
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-5 flex flex-col items-center gap-3 text-sm font-medium text-slate-600">
          <img
            src={tenant.logoUrl || '/icons/icon-192x192.png'}
            alt={`Logo ${tenant.coopName}`}
            className="w-14 h-14 rounded-full object-contain bg-white ring-1 ring-slate-200"
          />
          <span>Memuat data {tenant.coopName}...</span>
        </div>
      </div>
    );
  }

  const sharedPostActionModals = (
    <Suspense fallback={null}>
      <ReceiptModal
        open={Boolean(receipt) && !waReportTarget}
        title={receipt?.title || 'Dokumen'}
        content={receipt?.content || ''}
        onClose={() => setReceipt(null)}
        onPrint={triggerPrint}
        onNotify={notify}
      />

      <WhatsAppReportModal
        open={Boolean(waReportTarget)}
        target={waReportTarget}
        employees={state.employees || []}
        attendance={state.attendance}
        shiftSettings={state.shiftSettings}
        isAdmin={isAdminAuthenticated}
        adminToken={isAdminAuthenticated ? adminToken : null}
        onClose={() => setWaReportTarget(null)}
        onSaveWaSettings={(patch) => handleSaveShiftSettings(patch, 'Pengaturan Laporan Telegram')}
        onNotify={notify}
      />

      <PhotoModal
        src={photoPreview?.src || ''}
        title={photoPreview?.title || ''}
        onClose={() => setPhotoPreview(null)}
        onNotify={notify}
      />

      {shiftLogoutPromptOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="shift-logout-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-xl">
            <div className="space-y-1.5">
              <h3 id="shift-logout-title" className="text-base font-bold text-slate-900">
                Shift Anda Masih Terbuka
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Agar uang kas dan laporan pergantian shift tetap rapi dan tidak tertukar, silakan
                selesaikan <strong>Close Shift</strong> terlebih dahulu sebelum keluar dari akun.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setShiftLogoutPromptOpen(false);
                  setActiveTab('close-shift');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="flex-1 min-h-[42px] rounded-xl bg-red-800 px-4 py-2.5 text-xs font-semibold text-white hover:bg-red-900"
              >
                Tutup Shift Sekarang
              </button>
              <button
                type="button"
                onClick={() => setShiftLogoutPromptOpen(false)}
                className="flex-1 min-h-[42px] rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Kembali Bekerja
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Thermal print container (React rendered — zero innerHTML) */}
      <div id="print-root" className="hidden">
        <pre className="whitespace-pre-wrap m-0">{printContent}</pre>
      </div>
    </Suspense>
  );

  if (!state.activeLogin) {
    let lastName = '';
    try {
      lastName = localStorage.getItem('kdkmp_last_employee_name') || '';
    } catch {
      lastName = '';
    }
    const lastCloseWithNote = state.shifts.find((s) => Boolean((s.catatanPenting || '').trim()));
    return (
      <>
        <PortalLoginGate
          defaultName={portalDefaultName || lastName}
          defaultAttendanceType={portalDefaultMode}
          employees={state.employees || []}
          attendance={state.attendance}
          cloudConfigured={Boolean(gasConfig.url)}
          hasActiveShift={Boolean(state.activeShift)}
          activeShiftOwner={state.activeShift?.openedBy || ''}
          lastCloseShiftNote={
            lastCloseWithNote
              ? {
                  text: lastCloseWithNote.catatanPenting || '',
                  cashier: lastCloseWithNote.cashier,
                  date: lastCloseWithNote.date,
                }
              : null
          }
          liveStatus={liveStatus}
          onlineCount={onlineUsers.length}
          needsAdminSetup={needsAdminSetup}
          usesEnvPasscode={usesEnvPasscode}
          receipt={portalReceipt}
          onDismissReceipt={() => {
            setPortalReceipt(null);
            setPortalDefaultMode('Masuk');
          }}
          onVerifyAdminLogin={(u, p) => handleAdminLogin(u, p, { silent: true })}
          onVerifyAdminSetup={(u, p) => handleAdminSetup(u, p, { silent: true })}
          onLogin={handlePortalLogin}
          onNotify={notify}
        />
        {sharedPostActionModals}
        <OfflineIndicator />
        {toastLayer}
      </>
    );
  }

  return (
    <div className="min-h-dvh flex bg-[#f6f6f7] text-slate-900">
      {/* Desktop Sidebar */}
      <aside
        aria-label="Navigasi Desktop"
        className="hidden md:flex fixed inset-y-0 left-0 z-30 w-64 flex-col border-r border-slate-200/90 bg-white"
      >
        <div className="flex items-center gap-3 px-4 h-16 border-b border-slate-100 shrink-0">
          <img
            src={tenant.logoUrl || '/icons/icon-192x192.png'}
            alt={`Logo ${tenant.coopName}`}
            className="w-9 h-9 rounded-full object-contain bg-white ring-1 ring-slate-200 shrink-0"
          />
          <div className="min-w-0">
            <h1 className="text-sm font-bold text-slate-900 truncate leading-tight">{tenant.coopName}</h1>
            <p className="text-xs text-slate-500 truncate">{tenant.coopAddress || tenant.coopTagline}</p>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto clean-scroll px-3 py-4 space-y-5">
          {(['Utama', 'Unit Usaha', 'Shift & Laporan'] as const).map((groupName) => {
            const groupItems = visibleNavItems.filter((item) => item.group === groupName);
            if (groupItems.length === 0) return null;
            return (
              <div key={groupName} className="space-y-1">
                <p className="px-3 pb-1 text-xs font-medium text-slate-400">
                  {groupName === 'Utama' ? 'Menu Utama' : groupName}
                </p>
                {groupItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className={`w-full min-h-[38px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] transition-colors ${
                        active
                          ? 'bg-red-50/90 text-red-900 font-semibold'
                          : 'text-slate-700 font-medium hover:bg-slate-100/70 hover:text-slate-900'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-red-800' : 'text-slate-400'}`} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        {/* Clean Bottom Account & Utilities Dock */}
        <div className="p-3.5 border-t border-slate-100 bg-slate-50/50 space-y-2.5 shrink-0">
          <div className="flex items-center gap-2.5">
            {state.activeLogin.photo ? (
              <button
                type="button"
                onClick={() =>
                  setPhotoPreview({
                    src: state.activeLogin?.photo || '',
                    title: `Login_${state.activeLogin?.name || 'Petugas'}`,
                  })
                }
                className="w-9 h-9 rounded-full overflow-hidden border border-slate-200 shrink-0 bg-white"
              >
                <img
                  src={state.activeLogin.photo}
                  alt={state.activeLogin.name}
                  className="w-full h-full object-cover"
                />
              </button>
            ) : (
              <div className="w-9 h-9 rounded-full bg-slate-200 text-slate-800 text-xs font-semibold flex items-center justify-center shrink-0">
                {state.activeLogin.name.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-slate-900 truncate">{state.activeLogin.name}</p>
              <p className="text-xs text-slate-500 truncate">
                {state.activeLogin.position} · {state.activeLogin.shift}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handlePortalLogout()}
              title={mustCloseShiftToExit ? 'Keluar akun melalui Close Shift' : 'Keluar / Ganti Petugas'}
              className={`p-2 rounded-lg border transition-colors shrink-0 ${
                mustCloseShiftToExit
                  ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                  : 'border-slate-200 bg-white text-slate-500 hover:text-red-700 hover:border-red-200'
              }`}
            >
              {mustCloseShiftToExit ? (
                <StopCircle className="w-3.5 h-3.5" />
              ) : (
                <LogOut className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handlePortalLogout({ presetCheckOut: true })}
              className={`flex-1 min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                mustCloseShiftToExit
                  ? 'border-red-200 bg-red-50/80 text-red-800 hover:bg-red-100'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 font-medium'
              }`}
            >
              {mustCloseShiftToExit ? 'Close Shift' : 'Absen Pulang'}
            </button>
            {!isAdminAuthenticated ? (
              <button
                type="button"
                onClick={() => handleRoleChange('admin')}
                className="min-h-[36px] inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-red-800 hover:bg-red-50 hover:border-red-200 transition-colors whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Admin
              </button>
            ) : (
              <button
                type="button"
                onClick={handleAdminLogout}
                className="min-h-[36px] inline-flex items-center justify-center rounded-lg border border-red-200 bg-red-50/70 px-2.5 text-xs font-medium text-red-800 hover:bg-red-100 transition-colors whitespace-nowrap shrink-0"
              >
                Keluar Admin
              </button>
            )}
          </div>

          {isAdminAuthenticated ? (
            <>
              <button
                type="button"
                onClick={() => setCloudModalOpen(true)}
                className="w-full min-h-[36px] inline-flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <CloudUpload className="w-3.5 h-3.5 text-emerald-700" />
                  Cloud Sync
                </span>
                <span
                  className={`text-xs font-semibold tabular-nums ${
                    pendingSyncCount > 0 ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {pendingSyncCount > 0 ? `${pendingSyncCount} antre` : 'Tersinkron'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSidebarToolsOpen((v) => !v)}
                className="w-full flex items-center justify-between rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100/70 transition-colors"
              >
                <span>Ekspor, Backup &amp; Keamanan</span>
                {sidebarToolsOpen ? (
                  <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                )}
              </button>

              {sidebarToolsOpen && (
                <div className="space-y-1.5 pt-1">
                  <PWAInstallButton />
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={handleExportExcel}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      Excel
                    </button>
                    <button
                      type="button"
                      onClick={handleExportZip}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <FolderArchive className="w-3.5 h-3.5" />
                      ZIP Foto
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={handleExportJson}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="w-3 h-3" />
                      Backup
                    </button>
                    <label className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
                      <Upload className="w-3 h-3" />
                      Import
                      <input
                        type="file"
                        accept=".json,application/json"
                        className="hidden"
                        onChange={handleImportJson}
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setAuthModalMode('change')}
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Ganti Pass
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmResetOpen(true)}
                      className="rounded-lg border border-red-200 bg-red-50/70 px-2 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
                    >
                      Reset Data
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <PWAInstallButton />
          )}
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 md:ml-64 flex flex-col pb-24 md:pb-10">
        {/* Mobile Header (compact <= 56px) */}
        <header className="md:hidden sticky top-0 z-20 flex items-center justify-between gap-2 px-3.5 h-14 border-b border-slate-200/90 bg-white/95 backdrop-blur-md">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={tenant.logoUrl || '/icons/icon-192x192.png'}
              alt={`Logo ${tenant.coopName}`}
              className="w-8 h-8 rounded-full object-contain bg-white ring-1 ring-slate-200 shrink-0"
            />
            <div className="min-w-0 leading-tight">
              <span className="block text-xs font-bold text-slate-900 truncate whitespace-nowrap">
                {currentMeta.short}
              </span>
              <span className="block text-xs text-slate-500 truncate whitespace-nowrap">
                {state.activeLogin.name} · {permissions.positionLabel}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {isAdminAuthenticated ? (
              <>
                <button
                  type="button"
                  onClick={() => setLiveMonitorOpen(true)}
                  aria-label="Status koneksi live"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 tabular-nums min-h-[36px] whitespace-nowrap"
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      liveStatus === 'connected'
                        ? 'bg-emerald-600'
                        : liveStatus === 'offline'
                          ? 'bg-slate-400'
                          : 'bg-amber-500'
                    }`}
                  />
                  {liveStatus === 'connected' ? `${onlineUsers.length}` : 'Off'}
                </button>
                <button
                  type="button"
                  onClick={() => setCloudModalOpen(true)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-emerald-700 min-h-[36px] whitespace-nowrap tabular-nums"
                >
                  Sync{pendingSyncCount > 0 ? ` (${pendingSyncCount})` : ''}
                </button>
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-600 min-h-[36px] whitespace-nowrap">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    liveStatus === 'connected' ? 'bg-emerald-600' : 'bg-slate-400'
                  }`}
                />
                {liveStatus === 'connected' ? 'Online' : 'Offline'}
              </span>
            )}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka semua menu dan pengaturan"
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Mobile Compact Quick Action Strip (scrolls with page, never sticky) */}
        <div className="md:hidden flex items-center justify-between gap-2 px-4 py-2 border-b border-slate-200/70 bg-white/70 text-xs">
          <span className="text-slate-600 truncate">
            Shift: <strong className="text-slate-900">{state.activeLogin.shift}</strong>
          </span>
          <div className="flex items-center gap-3 shrink-0">
            {isAdminAuthenticated ? (
              <button
                type="button"
                onClick={handleAdminLogout}
                className="text-xs font-medium text-red-700 whitespace-nowrap"
              >
                Keluar Admin
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleRoleChange('admin')}
                className="text-xs font-semibold text-red-800 whitespace-nowrap"
              >
                Masuk Admin
              </button>
            )}
            <button
              type="button"
              onClick={() => handlePortalLogout({ presetCheckOut: true })}
              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs whitespace-nowrap ${
                mustCloseShiftToExit
                  ? 'border-red-200 bg-red-50 font-semibold text-red-800'
                  : 'border-slate-200 bg-white font-medium text-slate-700'
              }`}
            >
              {mustCloseShiftToExit ? (
                <StopCircle className="w-3 h-3" />
              ) : (
                <LogOut className="w-3 h-3" />
              )}
              {mustCloseShiftToExit ? 'Close Shift' : 'Pulang'}
            </button>
          </div>
        </div>

        {/* Desktop Header */}
        <header className="hidden md:flex sticky top-0 z-20 items-center justify-between gap-8 px-7 h-16 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 truncate">{currentMeta.label}</h2>
            <p className="text-xs text-slate-500 truncate">{currentMeta.desc}</p>
          </div>
          <div className="flex items-center gap-5 shrink-0 text-xs">
            {isAdminAuthenticated ? (
              <>
                <button
                  type="button"
                  onClick={() => setLiveMonitorOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 tabular-nums whitespace-nowrap transition-colors"
                  title="Buka pantauan pengguna online, absensi, dan aktivitas live"
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      liveStatus === 'connected'
                        ? 'bg-emerald-600'
                        : liveStatus === 'reconnecting' || liveStatus === 'connecting'
                          ? 'bg-amber-500'
                          : 'bg-slate-400'
                    }`}
                  />
                  {liveStatus === 'connected'
                    ? `Live · ${onlineUsers.length} online`
                    : liveStatus === 'offline'
                      ? 'Mode Offline'
                      : 'Menghubungkan...'}
                  {liveTimeLabel !== '--' ? ` · ${liveTimeLabel}` : ''}
                </button>
                <button
                  type="button"
                  onClick={() => setCloudModalOpen(true)}
                  className={`font-medium tabular-nums whitespace-nowrap hover:underline ${
                    pendingSyncCount > 0 ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {pendingSyncCount > 0 ? `${pendingSyncCount} pending Cloud` : 'Cloud tersinkron'}
                </button>
                <button
                  type="button"
                  onClick={() => setLegacyImportOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 font-semibold text-amber-950 hover:bg-amber-100 whitespace-nowrap transition-colors"
                  title="Upload & rapikan data lama (Excel/CSV/Gambar) dengan AI — khusus Admin/Manager"
                >
                  <Sparkles className="w-3.5 h-3.5 text-red-700" />
                  Import Data Lama
                </button>
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-600 whitespace-nowrap">
                <span
                  className={`w-2 h-2 rounded-full ${
                    liveStatus === 'connected'
                      ? 'bg-emerald-600'
                      : liveStatus === 'offline'
                        ? 'bg-slate-400'
                        : 'bg-amber-500'
                  }`}
                />
                {liveStatus === 'connected'
                  ? 'Terhubung'
                  : liveStatus === 'offline'
                    ? 'Mode Offline'
                    : 'Menghubungkan...'}
              </span>
            )}
            <div className="text-right tabular-nums whitespace-nowrap border-l border-slate-200 pl-5">
              <p className="font-semibold text-slate-900">{clockText}</p>
              <p className="text-xs text-slate-500">{dateText}</p>
            </div>
          </div>
        </header>

        <main className="flex-1 w-full max-w-7xl mx-auto p-4 sm:p-6 md:p-7 space-y-6">
          {readOnly && (
            <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-semibold text-blue-800">
              Mode Pengawas (Read-Only) aktif — seluruh aksi simpan, edit, dan hapus dinonaktifkan.
            </div>
          )}

          {permissions.isPendingAdminAuth && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
              <span>
                Anda login sebagai <strong>Manager</strong>. Verifikasi password Admin untuk membuka seluruh fitur, ekspor, sinkronisasi, dan history aktivitas user.
              </span>
              <button
                type="button"
                onClick={() => handleRoleChange('admin')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-800 shrink-0"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Masuk Admin
              </button>
            </div>
          )}

          <Suspense
            fallback={
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs font-medium text-slate-500">
                Memuat modul...
              </div>
            }
          >
            {activeTab === 'dashboard' && permissions.allowedTabs.includes('dashboard') && (
            <DashboardView
              state={state}
              isAdmin={isAdminAuthenticated}
              allowedTabs={permissions.allowedTabs}
              positionLabel={permissions.positionLabel}
              liveStatus={liveStatus}
              onlineUsers={onlineUsers}
              onNavigate={setActiveTab}
              onOpenSchedule={() => {
                setAbsensiSubTab('jadwal');
                setActiveTab('absensi');
              }}
              onOpenRequests={() => {
                setAbsensiSubTab('request');
                setActiveTab('absensi');
              }}
              onOpenCloudSync={() => {
                if (isAdminAuthenticated) setCloudModalOpen(true);
              }}
              onOpenPhoto={(src, title) => setPhotoPreview({ src, title })}
              onExportExcel={handleExportExcel}
              onExportZip={handleExportZip}
              onExportJson={handleExportJson}
            />
          )}
          {activeTab === 'pos' && permissions.allowedTabs.includes('pos') && (
            <POSView
              products={state.products}
              transactions={state.transactions}
              subsidyRecords={state.subsidyRecords}
              role={role}
              readOnly={readOnly}
              isAdmin={isAdminAuthenticated}
              defaultCashier={state.activeLogin.name}
              onOpenPriceEditor={
                isAdminAuthenticated ? () => setActiveTab('gudang') : undefined
              }
              onCheckout={handleCheckout}
              onNotify={notify}
              marketplaceOrders={marketplaceOrders}
              marketplaceConnected={Boolean((gasConfig.url || tenant.gasWebAppUrl).trim())}
              marketplaceLoading={marketplaceLoading}
              marketplaceTenantMismatch={tenantMismatchError}
              marketplaceProcessingId={marketplaceProcessingId}
              martAppUrl={tenant.martAppUrl}
              onRefreshMarketplaceOrders={handleRefreshMarketplaceOrders}
              onProcessMarketplaceOrder={handleProcessMarketplaceOrder}
              onOpenCloudSettings={isAdminAuthenticated ? () => setCloudModalOpen(true) : undefined}
            />
          )}
          {activeTab === 'simpan-pinjam' && permissions.allowedTabs.includes('simpan-pinjam') && (
            <SimpanPinjamView
              members={state.members}
              loans={state.loans}
              readOnly={readOnly}
              onSimpanan={handleSimpanan}
              onCreateLoan={handleCreateLoan}
              onPayLoan={handlePayLoan}
            />
          )}
          {activeTab === 'subsidi' && permissions.allowedTabs.includes('subsidi') && (
            <SubsidiView
              products={state.products}
              records={state.subsidyRecords}
              members={state.members}
              rdkkRecipients={state.rdkkRecipients || []}
              readOnly={readOnly}
              isAdmin={isAdminAuthenticated}
              adminToken={isAdminAuthenticated ? adminToken : null}
              onSaveRdkk={handleSaveRdkk}
              onRemoveRdkk={handleRemoveRdkk}
              onSubmit={handleSubsidiSubmit}
              onPrintReceipt={printSubsidyReceipt}
              onOpenPhoto={(src, title) => setPhotoPreview({ src, title })}
              onNotify={notify}
            />
          )}
          {activeTab === 'absensi' && permissions.allowedTabs.includes('absensi') && (
            <AbsensiView
              records={state.attendance}
              employees={state.employees || []}
              loginLogs={state.loginLogs}
              adminRequests={state.adminRequests || []}
              isAdmin={isAdminAuthenticated}
              adminToken={isAdminAuthenticated ? adminToken : null}
              readOnly={readOnly}
              activeUserName={state.activeLogin?.name || ''}
              activeUserPosition={state.activeLogin?.position || ''}
              subTab={absensiSubTab}
              onSubTabChange={setAbsensiSubTab}
              onSaveEmployee={handleSaveEmployeeSchedule}
              onSaveEmployeeDossier={handleSaveEmployeeDossier}
              onToggleDateSchedule={handleToggleEmployeeDateSchedule}
              onSwapSchedules={handleSwapEmployeeSchedules}
              onApplyRandomSchedule={handleApplyRandomizedSchedule}
              onDeleteEmployee={handleDeleteEmployee}
              onSubmitRequest={handleSubmitAdminRequest}
              onReviewRequest={handleReviewAdminRequest}
              onOpenWaAttendance={isAdminAuthenticated ? handleOpenWaAttendance : undefined}
              onShareWaAttendance={
                isAdminAuthenticated ? (rec) => void handleShareWaAttendance(rec) : undefined
              }
              waCcTags={resolveWaCcTags(state.shiftSettings, telegramDefaultCc)}
              onSaveWaCcTags={(ccTags) =>
                handleSaveShiftSettings({ waCcTags: ccTags }, 'Teks CC Laporan Telegram')
              }
              onOpenPhoto={(src, title) => setPhotoPreview({ src, title })}
              onNotify={notify}
            />
          )}
          {activeTab === 'gudang' && permissions.allowedTabs.includes('gudang') && (
            <GudangView
              products={state.products}
              stockLogs={state.stockLogs}
              goodsReceipts={state.goodsReceipts || []}
              activeUserName={state.activeLogin?.name || ''}
              activeUserRole={state.activeLogin?.position || role}
              readOnly={readOnly}
              isAdmin={isAdminAuthenticated}
              soFormUrl={state.shiftSettings?.gudangSoFormUrl || ''}
              poFormUrl={state.shiftSettings?.gudangPoFormUrl || ''}
              onSaveFormUrls={(urls) =>
                handleSaveShiftSettings(urls, 'Link G-Form Gudang (SO & PO)')
              }
              onMutateStock={handleStockMutasi}
              onUpdateProductPrice={handleUpdateProductPrice}
              onSaveGoodsReceipt={handleSaveGoodsReceipt}
              onOpenTelegramReceipt={(rcp) =>
                setWaReportTarget({ kind: 'goods-receipt', receipt: rcp })
              }
              onOpenPhoto={(src, title) => setPhotoPreview({ src, title })}
              onPrintBA={handlePrintStockOpnameBA}
              onNotify={notify}
              marketplaceOrders={marketplaceOrders}
              marketplaceConnected={Boolean((gasConfig.url || tenant.gasWebAppUrl).trim())}
              marketplaceLoading={marketplaceLoading}
              marketplaceTenantMismatch={tenantMismatchError}
              marketplaceProcessingId={marketplaceProcessingId}
              martAppUrl={tenant.martAppUrl}
              publishingCatalog={publishingCatalog}
              onToggleProductMart={handleToggleProductMart}
              onPublishCatalogToMart={handlePublishCatalogToMart}
              onRefreshMarketplaceOrders={handleRefreshMarketplaceOrders}
              onProcessMarketplaceOrder={handleProcessMarketplaceOrder}
              onOpenCloudSettings={isAdminAuthenticated ? () => setCloudModalOpen(true) : undefined}
            />
          )}
          {activeTab === 'sarpras' && permissions.allowedTabs.includes('sarpras') && (
            <SarprasView
              items={state.sarpras}
              activityLogs={
                isAdminAuthenticated
                  ? state.auditLogs.filter((l) => l.action.toLowerCase().includes('sarpras'))
                  : []
              }
              isAdmin={isAdminAuthenticated}
              readOnly={readOnly}
              onSaveItem={handleSaveSarpras}
              onInspectItem={handleInspectSarpras}
              onDeleteItem={handleDeleteSarpras}
              onOpenPhoto={(src, title) => setPhotoPreview({ src, title })}
              onNotify={notify}
            />
          )}
          {activeTab === 'kendaraan' && permissions.allowedTabs.includes('kendaraan') && (
            <KendaraanView
              vehicles={state.vehicles || []}
              vehicleLogs={state.vehicleLogs || []}
              activityLogs={
                isAdminAuthenticated
                  ? state.auditLogs.filter((l) => {
                      const act = l.action.toLowerCase();
                      return (
                        act.includes('kendaraan') ||
                        act.includes('bbm') ||
                        act.includes('perawatan')
                      );
                    })
                  : []
              }
              defaultDriverName={state.activeLogin?.name || ''}
              isAdmin={isAdminAuthenticated}
              readOnly={readOnly}
              onSaveVehicle={handleSaveVehicle}
              onDeleteVehicle={handleDeleteVehicle}
              onAddLog={handleAddVehicleLog}
              onOpenPhoto={(src, title) => setPhotoPreview({ src, title })}
              onNotify={notify}
            />
          )}
          {(activeTab === 'open-shift' || activeTab === 'close-shift' || activeTab === 'keuangan') &&
            permissions.allowedTabs.includes(activeTab) && (
              <KeuanganView
                mode={
                  activeTab === 'open-shift'
                    ? 'open-shift'
                    : activeTab === 'close-shift'
                      ? 'close-shift'
                      : 'full'
                }
                cashBooks={state.cashBooks}
                cashLogs={state.cashLogs}
                transactions={state.transactions}
                subsidyRecords={state.subsidyRecords}
                activeShift={state.activeShift}
                activeLogin={state.activeLogin}
                googleFormUrl={state.shiftSettings?.googleFormUrl || ''}
                tokenListrikFormUrl={state.shiftSettings?.tokenListrikFormUrl || ''}
                transferApnFormUrl={state.shiftSettings?.transferApnFormUrl || ''}
                shifts={state.shifts}
                auditLogs={isAdminAuthenticated ? state.auditLogs : []}
                isAdmin={isAdminAuthenticated}
                readOnly={readOnly}
                canUseShiftQuickActions={permissions.canUseShiftQuickActions && !readOnly}
                defaultCashierName={state.activeLogin?.name || adminUsername || ''}
                pendingSyncCount={pendingSyncCount}
                syncing={syncing}
                onOpenShift={handleOpenShift}
                onCloseShift={handleCloseShift}
                onSaveFormLinks={(urls) =>
                  handleSaveShiftSettings(urls, 'Link G-Form Close Shift')
                }
                onOpenCloudSync={() => {
                  if (isAdminAuthenticated) setCloudModalOpen(true);
                }}
                onQuickSync={() => {
                  if (!isAdminAuthenticated) return;
                  if (gasConfig.url) {
                    void handleSyncNow(gasConfig.url, '');
                  } else {
                    setCloudModalOpen(true);
                  }
                }}
                onNavigate={setActiveTab}
                onOpenWaShiftReport={(sh) => setWaReportTarget({ kind: 'close-shift', shift: sh })}
                onShareWaShiftReport={handleShareWaShiftReport}
                onOpenWaOpenShift={
                  isAdminAuthenticated
                    ? (shift) => handleOpenWaAttendance(resolveOpenShiftAttendanceRecord(shift))
                    : undefined
                }
                onShareWaOpenShift={
                  isAdminAuthenticated
                    ? (shift) => handleShareWaAttendance(resolveOpenShiftAttendanceRecord(shift))
                    : undefined
                }
                onOpenWaCloseShiftAttendance={
                  isAdminAuthenticated
                    ? (shift) => handleOpenWaAttendance(resolveCloseShiftAttendanceRecord(shift))
                    : undefined
                }
                onShareWaCloseShiftAttendance={
                  isAdminAuthenticated
                    ? (shift) => handleShareWaAttendance(resolveCloseShiftAttendanceRecord(shift))
                    : undefined
                }
                onOpenPhoto={(src, title) => setPhotoPreview({ src, title })}
                onNotify={notify}
              />
            )}
          {activeTab === 'laporan' && permissions.allowedTabs.includes('laporan') && (
            <LaporanView
              state={state}
              readOnly={readOnly}
              isAdminAuthenticated={isAdminAuthenticated}
              exportStatus={reportExportStatus}
              exportStatusLoaded={reportExportStatusLoaded}
              autoExportRunning={autoExportRunning}
              onGenerateAiAnalysis={handleGenerateReportAiAnalysis}
              onToggleAutoExport={handleToggleAutoExport}
              onMarkExported={handleMarkReportExported}
              onSaveArchive={handleSaveArchive}
              onDeleteArchive={handleDeleteArchive}
              onViewReceipt={(title, content) => setReceipt({ title, content })}
              onNotify={notify}
            />
          )}
          </Suspense>
        </main>
      </div>

      {/* Mobile Bottom Nav (Dynamic Position-Scoped Thumb Zone) */}
      {(() => {
        const shiftItemId: TabId = state.activeShift ? 'close-shift' : 'open-shift';
        const priorityIds: TabId[] = ['dashboard', 'pos', 'subsidi', 'gudang', 'sarpras', 'kendaraan', shiftItemId, 'absensi', 'keuangan', 'laporan'];
        const quickMobileItems: NavItem[] = [];
        for (const id of priorityIds) {
          const match = visibleNavItems.find((i) => i.id === id);
          if (match && !quickMobileItems.some((q) => q.id === match.id)) {
            quickMobileItems.push(match);
          }
          if (quickMobileItems.length >= 4) break;
        }
        const totalSlots = quickMobileItems.length + 1;
        const gridClass =
          totalSlots === 2
            ? 'grid-cols-2'
            : totalSlots === 3
              ? 'grid-cols-3'
              : totalSlots === 4
                ? 'grid-cols-4'
                : 'grid-cols-5';
        const quickIds = new Set(quickMobileItems.map((q) => q.id));

        return (
          <nav
            aria-label="Navigasi Mobile"
            className={`md:hidden fixed bottom-0 inset-x-0 z-30 grid ${gridClass} border-t border-slate-200 bg-white/95 backdrop-blur-md px-1.5 pt-1 pb-safe`}
          >
            {quickMobileItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className={`min-h-[50px] flex flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    active ? 'bg-red-50/90 text-red-900 font-semibold' : 'text-slate-500'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px]" />
                  <span>{item.short}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className={`min-h-[50px] flex flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                mobileMenuOpen || !quickIds.has(activeTab)
                  ? 'bg-red-50/90 text-red-900 font-semibold'
                  : 'text-slate-500'
              }`}
            >
              <LayoutGrid className="w-[18px] h-[18px]" />
              <span>Menu</span>
            </button>
          </nav>
        );
      })()}

      {/* Mobile All-Menu & Utilities Bottom Sheet */}
      {mobileMenuOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-xs flex items-end"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="w-full max-h-[82dvh] overflow-y-auto rounded-t-3xl border-t border-slate-200 bg-white p-5 pb-safe space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto" />
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {isAdminAuthenticated ? 'Semua Menu Aplikasi' : `Menu ${permissions.positionLabel}`}
                </h3>
                <p className="text-xs text-slate-500">
                  {isAdminAuthenticated
                    ? 'Akses penuh Admin & pengaturan sistem'
                    : 'Menu disesuaikan otomatis dengan posisi Anda'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Tutup menu"
                className="w-9 h-9 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className={`min-h-[68px] flex flex-col items-center justify-center gap-1.5 rounded-xl border p-2.5 text-center text-xs font-medium transition-colors ${
                      active
                        ? 'border-red-200 bg-red-50/90 text-red-900 font-semibold'
                        : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${active ? 'text-red-800' : 'text-slate-500'}`} />
                    <span className="leading-tight">{item.short}</span>
                  </button>
                );
              })}
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              <p className="text-xs font-semibold text-slate-500">
                {isAdminAuthenticated ? 'Ekspor, Backup & Pengaturan Admin' : 'Aplikasi & Akses Admin'}
              </p>
              <PWAInstallButton />
              {isAdminAuthenticated ? (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        handleExportExcel();
                      }}
                      className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      Excel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        handleExportZip();
                      }}
                      className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
                    >
                      <FolderArchive className="w-3.5 h-3.5" />
                      ZIP Foto
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        handleExportJson();
                      }}
                      className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Backup JSON
                    </button>
                    <label className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      Import JSON
                      <input
                        type="file"
                        accept=".json,application/json"
                        className="hidden"
                        onChange={(e) => {
                          setMobileMenuOpen(false);
                          void handleImportJson(e);
                        }}
                      />
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setLegacyImportOpen(true);
                    }}
                    className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 text-xs font-bold text-amber-950"
                  >
                    <Sparkles className="w-4 h-4 text-red-700" />
                    Import Data Lama (Excel / Gambar)
                  </button>
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        setAuthModalMode('change');
                      }}
                      className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
                    >
                      Ganti Pass Admin
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        setConfirmResetOpen(true);
                      }}
                      className="min-h-[38px] rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700"
                    >
                      Reset Data Awal
                    </button>
                  </div>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    handleRoleChange('admin');
                  }}
                  className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-bold text-red-700"
                >
                  <ShieldCheck className="w-4 h-4" />
                  Masuk sebagai Admin
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <OfflineIndicator />

      {/* Toasts */}
      {toastLayer}

      {/* Modals */}
      <Suspense fallback={null}>
        <AdminAuthModal
        mode={authModalMode}
        usesEnvPasscode={usesEnvPasscode}
        onClose={() => setAuthModalMode(null)}
        onSetup={handleAdminSetup}
        onLogin={handleAdminLogin}
        onChangePassword={handleChangePassword}
      />

      {isAdminAuthenticated && (
        <CloudSyncModal
          open={cloudModalOpen}
          config={gasConfig}
          tenant={tenant}
          isAdmin={isAdminAuthenticated}
          centralSource={centralGasSource}
          hasServerToken={hasServerGasToken}
          pendingCount={pendingSyncCount}
          syncing={syncing}
          pulling={pulling}
          tenantMismatchError={tenantMismatchError}
          productCount={state.products.length}
          publishedProductCount={state.products.filter((p) => p.publishToMart !== false).length}
          martOrderCount={marketplaceOrders.length}
          publishingCatalog={publishingCatalog}
          onClose={() => setCloudModalOpen(false)}
          onSaveUrl={handleSaveGasUrl}
          onSyncNow={handleSyncNow}
          onPullLive={handlePullLive}
          onActivateTenant={handleActivateTenant}
          onResetToDemo={handleResetToDemo}
          onSaveMartLink={handleSaveMartLink}
          onPublishCatalog={handlePublishCatalogToMart}
          onRefreshMarketplaceOrders={handleRefreshMarketplaceOrders}
          onOpenMarketplaceOrders={() => {
            setCloudModalOpen(false);
            setActiveTab('pos');
          }}
          onClearTenantMismatch={() => setTenantMismatchError(null)}
          onOpenLegacyImport={() => setLegacyImportOpen(true)}
          onNotify={notify}
        />
      )}

      {isAdminAuthenticated && (
        <LegacyImportModal
          open={legacyImportOpen}
          isAdmin={isAdminAuthenticated}
          adminToken={adminToken}
          actorName={state.activeLogin?.name || adminUsername || 'Admin'}
          gasUrl={gasConfig.url}
          state={state}
          onClose={() => setLegacyImportOpen(false)}
          onCommitImport={(nextState, delta, summaryMsg) => {
            stateRef.current = nextState;
            setState(nextState);
            void saveStoredState(nextState);
            emitLiveDelta('legacy-import', '', delta);
            notify(summaryMsg, 'success');
          }}
          onTriggerCloudSync={async () => {
            await handleSyncNow(gasConfig.url, '');
          }}
          onNotify={notify}
        />
      )}

      {isAdminAuthenticated && (
        <LiveMonitorModal
          open={liveMonitorOpen}
          onClose={() => setLiveMonitorOpen(false)}
          liveStatus={liveStatus}
          liveTimeLabel={liveTimeLabel}
          onlineUsers={onlineUsers}
          activeShift={state.activeShift}
          activeSessions={activeSessions}
          auditLogs={state.auditLogs}
          attendance={state.attendance}
          loginLogs={state.loginLogs}
          onForceLogoutAccount={async (accountKey, reason) => {
            const token = adminTokenRef.current;
            if (!token) return { ok: false, error: 'Sesi Admin tidak aktif.' };
            const res = await adminForceLogoutAccount({
              accountKey,
              reason,
              adminToken: token,
            });
            if (res.ok) {
              if (Array.isArray(res.activeSessions)) {
                setActiveSessions(res.activeSessions);
              }
              notify(`Akun ${res.released || accountKey} berhasil dikeluarkan oleh Admin.`, 'success');
            }
            return { ok: res.ok, error: res.error };
          }}
          onForceCloseShift={async ({ reason, fisik }) => {
            const token = adminTokenRef.current;
            if (!token) return { ok: false, error: 'Sesi Admin tidak aktif.' };
            const res = await adminForceCloseShift({
              shiftId: stateRef.current.activeShift?.id,
              reason,
              fisik,
              adminToken: token,
            });
            if (res.ok) {
              if (Array.isArray(res.activeSessions)) {
                setActiveSessions(res.activeSessions);
              }
              setState((prev) => {
                const nextShifts = res.shiftRecord
                  ? [
                      res.shiftRecord,
                      ...prev.shifts.filter((s) => s.id !== res.shiftRecord?.id),
                    ]
                  : prev.shifts;
                const next = { ...prev, activeShift: null, shifts: nextShifts };
                stateRef.current = next;
                void saveStoredState(next);
                return next;
              });
              notify('Shift aktif berhasil ditutup paksa oleh Admin.', 'success');
            }
            return { ok: res.ok, error: res.error };
          }}
        />
      )}
      </Suspense>

      {sharedPostActionModals}

      <Modal
        open={confirmResetOpen}
        title="Reset Data Awal?"
        onClose={() => setConfirmResetOpen(false)}
        maxWidth="max-w-sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            Seluruh data lokal di IndexedDB perangkat ini akan dikembalikan ke data awal. Pastikan Anda sudah melakukan backup JSON atau sinkronisasi Cloud.
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setConfirmResetOpen(false)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleResetData}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-red-800"
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              Ya, Reset
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
