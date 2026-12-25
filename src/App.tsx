import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  StopCircle,
  Truck,
  Upload,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type {
  AdminRequest,
  AppState,
  AttendanceRecord,
  CartItem,
  Employee,
  EmployeeScheduleOverride,
  GasConfig,
  GoodsReceipt,
  LoginLog,
  ReportArchive,
  Role,
  SarprasItem,
  ScheduleDayStatus,
  ScheduleSwapScope,
  ShiftSettings,
  StockLog,
  SubsidyRecord,
  TabId,
  ToastMessage,
  Transaction,
  VehicleItem,
  VehicleLog,
} from './types';
import { createDefaultState, normalizeState } from './lib/defaultData';
import { getStoredGasConfig, getStoredState, saveStoredGasConfig, saveStoredState } from './lib/idb';
import {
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
import { checkSubsidyQuotaRule, getSubsidyUsageForKK } from './lib/subsidyRules';
import { downloadImagesZIP, exportAllToExcel } from './lib/reports';
import { countPendingSync, pullCloudViaProxy, pushCloudViaProxy } from './lib/gasSync';
import {
  buildPendingLivePayload,
  fetchLivePing,
  fetchLiveState,
  getOrCreateLiveClientId,
  hasPendingItemsForLive,
  mergeRemoteIntoLocalState,
  publishLiveDelta,
  updateLivePresence,
  type LiveConnectionStatus,
  type LiveOnlineUser,
  type LivePublishFlags,
  type LiveServerEnvelope,
} from './lib/liveSync';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import {
  PortalLoginGate,
  type PortalAttendanceReceipt,
  type PortalAttendanceType,
  type PortalLoginPayload,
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
import { AdminAuthModal, type AuthModalMode } from './components/AdminAuthModal';
import { CloudSyncModal } from './components/CloudSyncModal';
import { LiveMonitorModal } from './components/LiveMonitorModal';
import { ReceiptModal } from './components/ReceiptModal';
import { PhotoModal } from './components/PhotoModal';
import { Modal } from './components/Modal';
import type { EmployeeDossierPatch } from './components/EmployeeDossierModal';
import { DashboardView } from './views/DashboardView';
import { POSView } from './views/POSView';
import { SimpanPinjamView } from './views/SimpanPinjamView';
import { SubsidiView } from './views/SubsidiView';
import {
  AbsensiView,
  type AdminRequestSubmitPayload,
  type EmployeeScheduleSavePayload,
} from './views/AbsensiView';
import { GudangView } from './views/GudangView';
import {
  SarprasView,
  type SarprasInspectPayload,
  type SarprasSavePayload,
} from './views/SarprasView';
import {
  KendaraanView,
  type VehicleLogPayload,
  type VehicleSavePayload,
} from './views/KendaraanView';
import {
  KeuanganView,
  type CloseShiftPayload,
  type OpenShiftPayload,
} from './views/KeuanganView';
import { LaporanView } from './views/LaporanView';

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
    desc: 'Jadwal 6 jam, request admin, dan log absensi otomatis portal (khusus Admin)',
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
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<AppState>(() => createDefaultState());
  const [gasConfig, setGasConfig] = useState<GasConfig>({ url: '', autoSync: false, lastSync: '' });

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

  const [receipt, setReceipt] = useState<{ title: string; content: string } | null>(null);
  const [photoPreview, setPhotoPreview] = useState<{ src: string; title: string } | null>(null);
  const [printContent, setPrintContent] = useState('');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [clockText, setClockText] = useState('');
  const [dateText, setDateText] = useState('');

  const stateRef = useRef(state);
  stateRef.current = state;
  const gasConfigRef = useRef(gasConfig);
  gasConfigRef.current = gasConfig;
  const adminTokenRef = useRef(adminToken);
  adminTokenRef.current = adminToken;
  const autoSyncInFlightRef = useRef(false);
  const autoSyncTimerRef = useRef<number | null>(null);
  const liveClientIdRef = useRef<string>(getOrCreateLiveClientId());
  const liveVersionRef = useRef<number>(0);
  const liveBootIdRef = useRef<string>('');

  const isAdminAuthenticated = Boolean(adminToken) && role === 'admin';
  const permissions = useMemo(
    () => getPositionPermissions(state.activeLogin?.position, role, isAdminAuthenticated),
    [state.activeLogin?.position, role, isAdminAuthenticated]
  );
  const readOnly = permissions.isReadOnly;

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
      if (normalized === gasConfigRef.current.url.trim()) return;
      const nextCfg = { ...gasConfigRef.current, url: normalized };
      gasConfigRef.current = nextCfg;
      setGasConfig(nextCfg);
      await saveStoredGasConfig(nextCfg);
    },
    []
  );

  // Hydrate IndexedDB + auth status + server live state
  useEffect(() => {
    let active = true;
    Promise.all([
      getStoredState(),
      getStoredGasConfig(),
      fetch('/api/auth/status')
        .then((r) => r.json())
        .catch(() => null),
      fetchLiveState(),
    ]).then(([storedState, storedGas, authStatus, liveEnvelope]) => {
      if (!active) return;
      let baseState: AppState = {
        ...(storedState ? normalizeState(storedState) : createDefaultState()),
        activeLogin: null,
      };
      if (!storedState) {
        void saveStoredState(baseState);
      }

      if (liveEnvelope) {
        if (liveEnvelope.serverBootId) {
          liveBootIdRef.current = liveEnvelope.serverBootId;
        }
        if (Array.isArray(liveEnvelope.onlineUsers)) {
          setOnlineUsers(liveEnvelope.onlineUsers);
        }
        if (liveEnvelope.initialized && liveEnvelope.version > 0 && liveEnvelope.state) {
          liveVersionRef.current = liveEnvelope.version;
          const hadPending = hasPendingItemsForLive(baseState);
          baseState = mergeRemoteIntoLocalState(baseState, liveEnvelope.state, {
            deletedSarprasIds: liveEnvelope.deletedSarprasIds,
            deletedVehicleIds: liveEnvelope.deletedVehicleIds,
            deletedEmployeeIds: liveEnvelope.deletedEmployeeIds,
            deletedArchiveIds: liveEnvelope.deletedArchiveIds,
            deletedRequestIds: liveEnvelope.deletedRequestIds,
          });
          setLiveTimeLabel(formatWibShort(liveEnvelope.updatedAt));
          if (hadPending && navigator.onLine) {
            void publishLiveDelta({
              clientId: liveClientIdRef.current,
              action: 'sync-offline',
              summary: 'Sinkronisasi antrean offline saat terhubung',
              actor: baseState.activeLogin
                ? {
                    name: baseState.activeLogin.name,
                    position: baseState.activeLogin.position,
                    shift: baseState.activeLogin.shift,
                  }
                : undefined,
              state: buildPendingLivePayload(baseState),
              adminToken: adminTokenRef.current,
            });
          }
        } else if (!liveEnvelope.initialized && navigator.onLine) {
          const { activeLogin: _omitLogin, ...bootPayload } = baseState;
          void publishLiveDelta({
            clientId: liveClientIdRef.current,
            action: 'bootstrap',
            summary: 'Inisialisasi data live bersama',
            flags: { bootstrapIfEmpty: true },
            state: bootPayload,
            adminToken: adminTokenRef.current,
          }).then((res) => {
            if (res.ok && res.version) {
              if (res.serverBootId) liveBootIdRef.current = res.serverBootId;
              liveVersionRef.current = res.version;
              setLiveTimeLabel(formatWibShort(res.updatedAt));
            }
          });
        }
      }

      stateRef.current = baseState;
      setState(baseState);

      const centralUrl =
        typeof liveEnvelope?.sharedGasUrl === 'string'
          ? liveEnvelope.sharedGasUrl.trim()
          : storedGas.url;
      if (liveEnvelope?.sharedGasSource) {
        setCentralGasSource(liveEnvelope.sharedGasSource);
      }
      if (typeof liveEnvelope?.hasServerGasToken === 'boolean') {
        setHasServerGasToken(liveEnvelope.hasServerGasToken);
      }
      const resolvedGas =
        centralUrl !== storedGas.url ? { ...storedGas, url: centralUrl } : storedGas;
      gasConfigRef.current = resolvedGas;
      setGasConfig(resolvedGas);
      if (resolvedGas.url !== storedGas.url) {
        void saveStoredGasConfig(resolvedGas);
      }

      if (authStatus && authStatus.ok) {
        setNeedsAdminSetup(Boolean(authStatus.needsSetup));
        setUsesEnvPasscode(Boolean(authStatus.usesEnvPasscode));
      }
      setReady(true);
    });
    return () => {
      active = false;
    };
  }, [formatWibShort]);

  // Persistent real-time SSE connection for live data, attendance, and all user activities
  useEffect(() => {
    if (!ready) return;

    let closed = false;
    let es: EventSource | null = null;
    let reconcileInFlight = false;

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
          void applyCentralGasConfig(
            payload.sharedGasUrl,
            payload.sharedGasSource,
            payload.hasServerGasToken
          );

          if (
            payload.initialized &&
            payload.state &&
            (payload.version > liveVersionRef.current || bootChanged)
          ) {
            liveVersionRef.current = payload.version;
            setState((prev) => {
              const merged = mergeRemoteIntoLocalState(prev, payload.state, {
                deletedSarprasIds: payload.deletedSarprasIds,
                deletedVehicleIds: payload.deletedVehicleIds,
                deletedEmployeeIds: payload.deletedEmployeeIds,
                deletedArchiveIds: payload.deletedArchiveIds,
                deletedRequestIds: payload.deletedRequestIds,
              });
              stateRef.current = merged;
              return merged;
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
          };
          if (Array.isArray(payload.onlineUsers)) {
            setOnlineUsers(payload.onlineUsers);
          }
        } catch {
          // ignore
        }
      });

      es.addEventListener('update', (ev) => {
        if (closed) return;
        try {
          const payload = JSON.parse((ev as MessageEvent).data) as LiveServerEnvelope;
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
            const actorLabel = payload.actor?.name ? `${payload.actor.name}: ` : '';
            notify(`Live · ${actorLabel}${payload.summary}`, 'info');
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

    const reconcileWithServer = async () => {
      if (closed || reconcileInFlight || !navigator.onLine) return;
      reconcileInFlight = true;
      try {
        const ping = await fetchLivePing();
        if (closed || !ping) return;

        if (Array.isArray(ping.onlineUsers)) {
          setOnlineUsers(ping.onlineUsers);
        }
        if (!es || es.readyState === EventSource.CLOSED) {
          connectSse();
        } else {
          setLiveStatus('connected');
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
      void reconcileWithServer();
    };
    const handleOffline = () => {
      setLiveStatus('offline');
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void reconcileWithServer();
      }
    };
    const handleFocus = () => {
      void reconcileWithServer();
    };

    const healthTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void reconcileWithServer();
      }
    }, 15000);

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
  }, [ready, applyCentralGasConfig, formatWibShort, notify]);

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

  // Persist to IndexedDB whenever state changes after hydration (never persist activeLogin so app always starts at Login Page)
  useEffect(() => {
    if (!ready) return;
    void saveStoredState({ ...state, activeLogin: null });
  }, [ready, state]);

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
      const json = (await res.json()) as { ok?: boolean; token?: string; username?: string; error?: string };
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
      const json = (await res.json()) as {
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
      const json = (await res.json()) as { ok?: boolean; error?: string };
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
    const nextCfg = { ...gasConfigRef.current, url: trimmed };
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
    att: new Set(snapshot.attendance.filter((x) => x.syncStatus === 'pending').map((x) => x.id)),
    emp: new Set((snapshot.employees || []).filter((x) => x.syncStatus === 'pending').map((x) => x.id)),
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
        attendance: prev.attendance.map((x) => (ids.att.has(x.id) ? { ...x, syncStatus: 'synced' } : x)),
        employees: (prev.employees || []).map((x) =>
          ids.emp.has(x.id) ? { ...x, syncStatus: 'synced' } : x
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
          .map((x) => ({ ...x, ktpPhoto: '', kkPhoto: '' })),
        attendance: next.attendance
          .filter((x) => ids.att.has(x.id))
          .map((x) => ({ ...x, photo: '' })),
        employees: (next.employees || []).filter((x) => ids.emp.has(x.id)),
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
      if (!targetUrl || !navigator.onLine || autoSyncInFlightRef.current) return false;
      if (countPendingSync(snapshot) === 0) return false;
      autoSyncInFlightRef.current = true;
      const uploadedIds = captureSyncedIds(snapshot);
      try {
        const res = await pushCloudViaProxy(
          undefined,
          snapshot,
          undefined,
          adminTokenRef.current || undefined
        );
        if (!res.ok) {
          if (!options?.silent && options?.failureMessage) {
            notify(options.failureMessage, 'warning');
          }
          return false;
        }
        const nextCfg = {
          ...gasConfigRef.current,
          url: targetUrl,
          lastSync: new Date().toISOString(),
        };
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

  // Automatic debounced background sync for every recorded shift action after Portal Login
  useEffect(() => {
    if (!ready || !state.activeLogin || !gasConfig.url || pendingSyncCount <= 0 || syncing) {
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
  }, [ready, state.activeLogin, gasConfig.url, pendingSyncCount, syncing, runBackgroundSync]);

  const handleSyncNow = async (urlInput: string, syncToken: string) => {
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
    setSyncing(true);
    const snapshot = stateRef.current;
    const uploadedIds = captureSyncedIds(snapshot);
    try {
      const res = await pushCloudViaProxy(
        isAdminAuthenticated ? targetUrl : undefined,
        snapshot,
        syncToken || undefined,
        adminToken || undefined
      );
      if (!res.ok) {
        notify(res.error || 'Sinkronisasi gagal.', 'error');
        return;
      }
      const nextCfg = { ...gasConfigRef.current, url: targetUrl, lastSync: new Date().toISOString() };
      gasConfigRef.current = nextCfg;
      setGasConfig(nextCfg);
      await saveStoredGasConfig(nextCfg);
      markSyncedByIds(uploadedIds);
      notify(
        res.syncedCount
          ? `${res.syncedCount} item tersinkron ke akun pusat Google Sheets & Drive.`
          : 'Semua data sudah tersinkron dengan akun pusat.'
      );
    } finally {
      setSyncing(false);
    }
  };

  const handlePullLive = async (urlInput: string, syncToken: string) => {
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
    setPulling(true);
    try {
      const res = await pullCloudViaProxy(
        isAdminAuthenticated ? targetUrl : undefined,
        stateRef.current,
        syncToken || undefined,
        adminToken || undefined
      );
      if (!res.ok || !res.nextState) {
        notify(res.error || 'Gagal menarik data live.', 'error');
        return;
      }
      const pulledState = res.nextState;
      stateRef.current = pulledState;
      setState(pulledState);
      const { activeLogin: _omitLogin, ...pulledPayload } = pulledState;
      emitLiveDelta('cloud-pull', 'Data live ditarik dari Google Sheets', pulledPayload);
      const timeStr = new Date().toLocaleTimeString('id-ID', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
      });
      setLiveTimeLabel(`${timeStr} WIB`);
      notify('Data live berhasil diperbarui dari Google Sheets.');
    } finally {
      setPulling(false);
    }
  };

  // Domain mutation handlers
  const handleCheckout = (payload: {
    items: CartItem[];
    method: Transaction['method'];
    paid: number;
    cashier: string;
    transferNominal?: number;
    transferPhoto?: string;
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
      syncStatus: 'pending',
    };

    const prev = stateRef.current;
    const changedIds = payload.items.map((it) => it.id);
    const updatedProducts = prev.products.map((p) => {
      const match = payload.items.find((it) => it.id === p.id);
      return match ? { ...p, stock: Math.max(0, safeNum(p.stock) - match.qty) } : p;
    });
    let next: AppState = {
      ...prev,
      products: updatedProducts,
      transactions: [trx, ...prev.transactions],
    };
    next = applyCashLog(next, 'retail', 'Masuk', total, id, `Penjualan POS (${payload.method})`);
    next = appendAudit(
      next,
      'POS Checkout',
      id,
      `${payload.method} ${formatRp(total)} (${payload.items.length} item)${
        typeof payload.transferNominal === 'number'
          ? ` · Bukti TF ${formatRp(payload.transferNominal)}${payload.transferNominal === total ? ' (Cocok)' : ' (Selisih)'}`
          : ''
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

    const receiptText = [
      'STRUK PENJUALAN KDKMP GINTANGAN',
      'Blimbingsari, Banyuwangi',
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
            `BUKTI TF: ${formatRp(payload.transferNominal)} (${
              payload.transferNominal === total ? 'COCOK' : 'SELISIH'
            })`,
          ]
        : []),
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

  const handleSubsidiSubmit = (payload: {
    itemId: string;
    nik: string;
    kk: string;
    name: string;
    address: string;
    qty: number;
    ktpPhoto: string;
    kkPhoto: string;
    receiptDateISO?: string;
    receiptMonthKey?: string;
  }) => {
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
    const id = genIdempotencyKey('SUB');
    const total = payload.qty * safeNum(product.sellPrice);
    const prevWeek = getSubsidyUsageForKK(
      prev.subsidyRecords,
      payload.kk,
      'P002',
      7,
      hasAdminCustomDate ? recordDateIso : undefined
    );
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
      verifiedBy: role,
      syncStatus: 'pending',
    };

    const updatedProducts = prev.products.map((p) =>
      p.id === product.id ? { ...p, stock: Math.max(0, safeNum(p.stock) - payload.qty) } : p
    );
    let next: AppState = {
      ...prev,
      products: updatedProducts,
      subsidyRecords: [record, ...prev.subsidyRecords],
    };
    next = applyCashLog(next, 'subsidi', 'Masuk', total, id, `Tebusan ${product.name} x${payload.qty} - ${record.name}`);
    let auditCount = 1;
    if (product.id === 'P002' && prevWeek.qty > 0 && !prevWeek.niks.includes(payload.nik)) {
      next = appendAudit(
        next,
        'Subsidi KK Beda KTP',
        id,
        `KK ${maskId(payload.kk)} tabung ke-2 memakai KTP berbeda`,
        role
      );
      auditCount += 1;
    }
    next = appendAudit(
      next,
      'Distribusi Subsidi',
      id,
      `${record.name} (${maskId(record.kk)}) ${product.name} x${payload.qty}${hasAdminCustomDate ? ` · Tgl penerimaan: ${formatDateTimeID(recordDateIso)}` : ''}`,
      role
    );
    stateRef.current = next;
    setState(next);

    emitLiveDelta(
      'subsidi',
      `Subsidi ${product.name} x${payload.qty} untuk ${record.name}`,
      {
        products: updatedProducts.filter((p) => p.id === product.id),
        subsidyRecords: [record],
        cashLogs: next.cashLogs.slice(0, 1),
        auditLogs: next.auditLogs.slice(0, auditCount),
      },
      { flags: { changedProductIds: [product.id] } }
    );

    printSubsidyReceipt(record);
    notify('Penyaluran subsidi berhasil disimpan.');
  };

  const printSubsidyReceipt = (r: SubsidyRecord) => {
    const txt = [
      'TANDA TERIMA PENYALURAN SUBSIDI',
      'KDKMP GINTANGAN BLIMBINGSARI, BANYUWANGI',
      `ID    : ${r.id}`,
      `Waktu : ${formatDateTimeID(r.date)}`,
      '--------------------------------',
      `Nama  : ${r.name}`,
      `NIK   : ${maskId(r.nik)}`,
      `No KK : ${maskId(r.kk)}`,
      `Barang: ${r.itemName} x${r.qty}`,
      `Total : ${formatRp(r.total)}`,
      `Verif : ${r.verifiedBy}`,
    ].join('\n');
    setReceipt({ title: 'Tanda Terima Subsidi', content: txt });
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
        `Jadwal ${payload.name} tersimpan. Peringatan hari ini: Pagi ${todayCov.pagiNonManagerCount} · Siang ${todayCov.siangNonManagerCount} non-Manager (min. ${MIN_NON_MANAGER_PER_SHIFT}).`,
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
        `Jadwal ${target.name} disimpan. Peringatan ${formatFullDateId(dateKey)}: Pagi ${dateCov.pagiNonManagerCount} · Siang ${dateCov.siangNonManagerCount} non-Manager (min. ${MIN_NON_MANAGER_PER_SHIFT}).`,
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
          location: 'KDKMP Gintangan Blimbingsari, Banyuwangi',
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
          `Request ${targetReq.targetEmployeeName} disetujui. Peringatan ${formatFullDateId(checkDateKey)}: Pagi ${cov.pagiNonManagerCount} · Siang ${cov.siangNonManagerCount} non-Manager (min. ${MIN_NON_MANAGER_PER_SHIFT}).`,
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
      p.id === prod.id ? { ...p, stock: safeNum(p.stock) + delta, batch: nextBatch } : p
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
    notify('Mutasi gudang berhasil disimpan.');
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

    const stockNote =
      newStockLogs.length > 0
        ? ` Stok gudang bertambah untuk ${newStockLogs.length} item Baik.`
        : '';
    notify(
      `Serah terima ${savedReceipt.docNumber} disimpan & PDF (${savedReceipt.pdfFileName}) diunduh.${stockNote}`,
      'success'
    );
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
              tglCekTerakhir: new Date().toISOString().slice(0, 10),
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
        tglCekTerakhir: new Date().toISOString().slice(0, 10),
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
            tglCekTerakhir: new Date().toISOString().slice(0, 10),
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
    const newLog: VehicleLog = {
      id: logId,
      vehicleId: target.id,
      vehicleName: target.nama,
      nopol: target.nopol,
      date: new Date().toISOString(),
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
        syncStatus: 'pending' as const,
      };
    });

    const updatedVehicle = updatedVehicles.find((v) => v.id === target.id);
    const auditAction =
      payload.type === 'BBM'
        ? 'Catat BBM Kendaraan'
        : payload.type === 'Perawatan'
          ? 'Catat Perawatan Kendaraan'
          : 'Operasional Kendaraan';
    const auditDetail =
      payload.type === 'BBM'
        ? `${target.nama} (${target.nopol}) · ${payload.fuelType || 'BBM'} ${liters || 0} L · ${formatRp(newLog.cost)} · Odo ${nextOdometerKm.toLocaleString('id-ID')} km${efficiencyKmPerLiter ? ` (${efficiencyKmPerLiter} km/L)` : ''}`
        : payload.type === 'Perawatan'
          ? `${target.nama} (${target.nopol}) · ${payload.serviceCategory || 'Servis'}${payload.workshop ? ` @ ${payload.workshop}` : ''} · ${formatRp(newLog.cost)}`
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
          ? 'Riwayat perawatan kendaraan berhasil disimpan.'
          : 'Catatan perjalanan kendaraan berhasil disimpan.'
    );
  };

  const handleOpenShift = (payload: OpenShiftPayload) => {
    if (readOnly) return;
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

    const record = {
      id,
      date: payload.periodEnd,
      periodStart: payload.periodStart,
      periodEnd: payload.periodEnd,
      role,
      cashier: payload.cashier || adminUsername || (role === 'admin' ? 'Manager' : 'Kasir'),
      openShiftId: payload.openShiftId,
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
    const nextClosedSnapshot = appendAudit(
      { ...currentSnapshot, activeShift: null, shifts: [record, ...currentSnapshot.shifts] },
      'Tutup Shift',
      id,
      `${record.cashier} · ${activityCount} aktivitas · Struk ${formatRp(payload.nilaiStrukCloseShift)} · Kas ${formatRp(payload.totalKasStruk)} · QRIS ${formatRp(payload.totalQrisStruk)} · Omset ${formatRp(payload.totalOmsetStruk)} · Transfer ${formatRp(payload.nominalTransfer)} · Token ${payload.sisaTokenListrik} · Selisih ${formatRp(diff)}${payload.catatanPenting ? ` · Catatan Penting: ${payload.catatanPenting}` : ''}`,
      role
    );
    stateRef.current = nextClosedSnapshot;
    setState(nextClosedSnapshot);

    emitLiveDelta(
      'close-shift',
      `Close Shift oleh ${record.cashier} (Omset ${formatRp(payload.totalOmsetStruk || payload.tunai + payload.nonTunai)})`,
      {
        activeShift: null,
        shifts: [record],
        auditLogs: nextClosedSnapshot.auditLogs.slice(0, 1),
      },
      { flags: { clearActiveShift: true, closedOpenShiftId: openShiftId } }
    );

    const txt = [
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
    setReceipt({ title: 'Berita Acara Close Shift', content: txt });

    if (gasConfigRef.current.url && navigator.onLine) {
      notify(
        `Close Shift (${activityCount} aktivitas) tersimpan. Menyinkronkan ke Sheets & Drive...`,
        'info'
      );
      void runBackgroundSync(nextClosedSnapshot, {
        successMessage: `Close Shift & ${activityCount} aktivitas berhasil disinkronkan ke Sheets & Drive.`,
        failureMessage: 'Close Shift tersimpan lokal (antre sinkron saat Cloud Sync siap).',
      });
    } else {
      notify(`Close Shift (${activityCount} aktivitas) & 5 foto bukti tersimpan (siap sinkron ke Drive & Sheets).`);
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

  // Exports & Imports
  const handleExportExcel = () => {
    exportAllToExcel(state);
    notify('File Excel (.xlsx) multi-sheet berhasil diunduh.');
  };

  const handleExportZip = async () => {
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
      `KDKMP_Gintangan_${new Date().toISOString().slice(0, 10)}.json`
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
    void saveStoredState({ ...next, activeLogin: null });
    setConfirmResetOpen(false);
    const { activeLogin: _omitLogin, ...resetPayload } = fresh;
    emitLiveDelta('reset', 'Data bersama direset Admin', resetPayload, { flags: { reset: true } });
    notify('Data lokal & server live dikembalikan ke data awal.', 'info');
  };

  const handlePortalLogin = (payload: PortalLoginPayload) => {
    const cleanedShift = normalizeScheduleShift(payload.shift);
    const todayKey = getWibDateKey(payload.timestampISO);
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

      const willSyncCloud = Boolean(gasConfigRef.current.url && navigator.onLine);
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
      });
      setPortalDefaultMode('Masuk');
      setPortalDefaultName(payload.name);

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
      return;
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

    const nextRole: Role =
      normalizedPos === 'Manager' && adminTokenRef.current ? 'admin' : 'kasir';
    setRole(nextRole);
    setPortalReceipt(null);
    setPortalDefaultMode('Masuk');
    setPortalDefaultName(payload.name);

    let nextActiveShift = stateRef.current.activeShift;
    let openedShiftId = '';
    if (payload.openShiftNow && normalizedPos !== 'Driver') {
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
  };

  const handlePortalLogout = (options?: { presetCheckOut?: boolean }) => {
    const activeLogin = stateRef.current.activeLogin;
    if (options?.presetCheckOut && activeLogin) {
      setPortalDefaultMode('Pulang');
      setPortalDefaultName(activeLogin.name);
      setPortalReceipt(null);
    } else {
      setPortalDefaultMode('Masuk');
      setPortalReceipt(null);
    }
    if (activeLogin) {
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
    }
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
      <div className="min-h-dvh flex items-center justify-center bg-slate-50 p-6">
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-5 flex flex-col items-center gap-3 text-sm font-medium text-slate-600 shadow-sm">
          <img
            src="/icons/icon-192x192.png"
            alt="Logo KDKMP Gintangan Blimbingsari, Banyuwangi"
            className="w-16 h-16 rounded-full object-contain bg-white shadow-sm"
          />
          <span>Memuat data KDKMP Gintangan Blimbingsari, Banyuwangi...</span>
        </div>
      </div>
    );
  }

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
          cloudConfigured={Boolean(gasConfig.url)}
          hasActiveShift={Boolean(state.activeShift)}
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
        <OfflineIndicator />
        {toastLayer}
      </>
    );
  }

  return (
    <div className="min-h-dvh flex bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside
        aria-label="Navigasi Desktop"
        className="hidden md:flex fixed inset-y-0 left-0 z-30 w-64 flex-col border-r border-slate-200/90 bg-white"
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-100">
          <img
            src="/icons/icon-192x192.png"
            alt="Logo KDKMP Gintangan Blimbingsari, Banyuwangi"
            className="w-10 h-10 rounded-full object-contain bg-white ring-1 ring-slate-200/80 shrink-0"
          />
          <div className="min-w-0">
            <h1 className="text-sm font-bold text-slate-900 truncate leading-tight">KDKMP Gintangan</h1>
            <p className="text-[11px] text-slate-500 truncate">Blimbingsari, Banyuwangi</p>
          </div>
        </div>

        <div className="px-3.5 py-3 border-b border-slate-100 bg-slate-50/60 space-y-2.5">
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
                className="w-9 h-9 rounded-lg overflow-hidden border border-slate-200 shrink-0 bg-white"
              >
                <img
                  src={state.activeLogin.photo}
                  alt={state.activeLogin.name}
                  className="w-full h-full object-cover"
                />
              </button>
            ) : (
              <div className="w-9 h-9 rounded-lg bg-red-100 text-red-800 text-xs font-bold flex items-center justify-center shrink-0">
                {state.activeLogin.name.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-slate-900 truncate">{state.activeLogin.name}</p>
              <p className="text-[11px] text-slate-500 truncate">
                {state.activeLogin.position} · {state.activeLogin.shift}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handlePortalLogout()}
              title="Keluar / Ganti Petugas"
              className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-red-50 hover:text-red-700 hover:border-red-200 transition-colors shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => handlePortalLogout({ presetCheckOut: true })}
            className="w-full min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-800 hover:bg-slate-900 hover:text-white hover:border-slate-900 transition-colors"
          >
            <LogOut className="w-3 h-3" />
            Absen Pulang &amp; Keluar
          </button>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-600 truncate">
              {isAdminAuthenticated ? 'Mode Admin Aktif' : permissions.positionLabel}
            </span>
            {!isAdminAuthenticated && (
              <button
                type="button"
                onClick={() => handleRoleChange('admin')}
                className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-700 hover:bg-red-100 transition-colors shrink-0"
              >
                <ShieldCheck className="w-3 h-3" />
                Masuk Admin
              </button>
            )}
          </div>

          {isAdminAuthenticated && (
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setAuthModalMode('change')}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                Ganti Pass
              </button>
              <button
                type="button"
                onClick={handleAdminLogout}
                className="rounded-lg border border-red-200 bg-red-50 px-2 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100 transition-colors"
              >
                Logout Admin
              </button>
            </div>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto clean-scroll px-3 py-3 space-y-4">
          {(['Utama', 'Unit Usaha', 'Shift & Laporan'] as const).map((groupName) => {
            const groupItems = visibleNavItems.filter((item) => item.group === groupName);
            if (groupItems.length === 0) return null;
            return (
              <div key={groupName} className="space-y-1">
                <p className="px-2.5 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {groupName}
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
                      className={`w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-red-50 text-red-800 ring-1 ring-red-200/70'
                          : 'text-slate-700 hover:bg-slate-100/80 hover:text-slate-900'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-red-700' : 'text-slate-400'}`} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-100 bg-slate-50/70 space-y-2">
          {isAdminAuthenticated ? (
            <>
              <button
                type="button"
                onClick={() => setCloudModalOpen(true)}
                className="w-full min-h-[38px] inline-flex items-center justify-between gap-2 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <CloudUpload className="w-3.5 h-3.5" />
                  Cloud Sync
                </span>
                <span className="text-[11px] font-bold tabular-nums text-emerald-100">
                  {pendingSyncCount > 0 ? `${pendingSyncCount} antre` : 'Tersinkron'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSidebarToolsOpen((v) => !v)}
                className="w-full flex items-center justify-between rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <span>Ekspor, Backup &amp; Aplikasi</span>
                {sidebarToolsOpen ? (
                  <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                )}
              </button>

              {sidebarToolsOpen && (
                <div className="space-y-1.5 pt-0.5">
                  <PWAInstallButton />
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={handleExportExcel}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      Excel
                    </button>
                    <button
                      type="button"
                      onClick={handleExportZip}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <FolderArchive className="w-3.5 h-3.5" />
                      ZIP Foto
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={handleExportJson}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="w-3 h-3" />
                      Backup
                    </button>
                    <label className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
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
                  <button
                    type="button"
                    onClick={() => setConfirmResetOpen(true)}
                    className="w-full rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                  >
                    Reset Data Awal
                  </button>
                </div>
              )}
            </>
          ) : (
            <PWAInstallButton />
          )}
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 md:ml-64 flex flex-col pb-24 md:pb-8">
        {/* Mobile Header (compact <= 56px) */}
        <header className="md:hidden sticky top-0 z-20 flex items-center justify-between gap-2 px-3.5 h-14 border-b border-slate-200 bg-white/95 backdrop-blur-md">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/icons/icon-192x192.png"
              alt="Logo KDKMP Gintangan Blimbingsari, Banyuwangi"
              className="w-9 h-9 rounded-full object-contain bg-white ring-1 ring-slate-200/80 shrink-0"
            />
            <div className="min-w-0 leading-tight">
              <span className="block text-[13px] font-bold text-slate-900 truncate whitespace-nowrap">
                KDKMP Gintangan
              </span>
              <span className="block text-[10px] text-slate-500 truncate whitespace-nowrap">
                {currentMeta.short} · Blimbingsari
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
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold tabular-nums min-h-[36px] whitespace-nowrap ${
                    liveStatus === 'connected'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : liveStatus === 'offline'
                        ? 'border-slate-200 bg-slate-100 text-slate-600'
                        : 'border-amber-200 bg-amber-50 text-amber-800'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      liveStatus === 'connected'
                        ? 'bg-emerald-500 animate-pulse'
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
                  className="rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white min-h-[36px] whitespace-nowrap tabular-nums"
                >
                  Sync{pendingSyncCount > 0 ? ` (${pendingSyncCount})` : ''}
                </button>
              </>
            ) : (
              <span
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold min-h-[36px] whitespace-nowrap ${
                  liveStatus === 'connected'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 bg-slate-100 text-slate-600'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    liveStatus === 'connected' ? 'bg-emerald-500' : 'bg-slate-400'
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

        {/* Mobile Compact Context Strip (scrolls cleanly with page) */}
        <div className="md:hidden flex items-center justify-between gap-2 px-3.5 py-2 border-b border-slate-200/80 bg-slate-100/70 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-semibold text-slate-800 truncate">{state.activeLogin.name}</span>
            <span className="text-slate-400" aria-hidden="true">·</span>
            <span className="text-[11px] font-semibold text-slate-600 truncate">
              {permissions.positionLabel}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {isAdminAuthenticated ? (
              <button
                type="button"
                onClick={handleAdminLogout}
                className="text-[11px] font-semibold text-red-700 whitespace-nowrap"
              >
                Logout Admin
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleRoleChange('admin')}
                className="text-[11px] font-bold text-red-700 whitespace-nowrap"
              >
                Masuk Admin
              </button>
            )}
            <button
              type="button"
              onClick={() => handlePortalLogout({ presetCheckOut: true })}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-800 whitespace-nowrap"
            >
              <LogOut className="w-3 h-3" />
              Pulang &amp; Keluar
            </button>
          </div>
        </div>

        {/* Desktop Header */}
        <header className="hidden md:flex sticky top-0 z-20 items-center justify-between gap-6 px-7 h-16 border-b border-slate-200/90 bg-white/95 backdrop-blur-md">
          <div className="min-w-0">
            <h2 className="text-base lg:text-lg font-bold text-slate-900 truncate">{currentMeta.label}</h2>
            <p className="text-xs text-slate-500 truncate">{currentMeta.desc}</p>
          </div>
          <div className="flex items-center gap-4 shrink-0 text-xs">
            {isAdminAuthenticated ? (
              <>
                <button
                  type="button"
                  onClick={() => setLiveMonitorOpen(true)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-semibold tabular-nums whitespace-nowrap transition-colors ${
                    liveStatus === 'connected'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      : liveStatus === 'reconnecting' || liveStatus === 'connecting'
                        ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                        : 'border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                  title="Buka pantauan pengguna online, absensi, dan aktivitas live"
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      liveStatus === 'connected'
                        ? 'bg-emerald-500 animate-pulse'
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
                  className={`font-semibold tabular-nums whitespace-nowrap hover:underline ${
                    pendingSyncCount > 0 ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {pendingSyncCount > 0 ? `${pendingSyncCount} pending Cloud` : 'Cloud tersinkron'}
                </button>
              </>
            ) : (
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-semibold whitespace-nowrap ${
                  liveStatus === 'connected'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : liveStatus === 'offline'
                      ? 'border-slate-200 bg-slate-100 text-slate-600'
                      : 'border-amber-200 bg-amber-50 text-amber-800'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    liveStatus === 'connected'
                      ? 'bg-emerald-500'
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
            <div className="text-right tabular-nums whitespace-nowrap border-l border-slate-200 pl-4">
              <p className="font-bold text-slate-900">{clockText}</p>
              <p className="text-[11px] text-slate-500">{dateText}</p>
            </div>
          </div>
        </header>

        <main className="flex-1 w-full max-w-7xl mx-auto p-3.5 sm:p-5 md:p-6 space-y-5">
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
              defaultCashier={state.activeLogin.name}
              onCheckout={handleCheckout}
              onNotify={notify}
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
              readOnly={readOnly}
              isAdmin={isAdminAuthenticated}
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
              onSaveGoodsReceipt={handleSaveGoodsReceipt}
              onOpenPhoto={(src, title) => setPhotoPreview({ src, title })}
              onPrintBA={handlePrintStockOpnameBA}
              onNotify={notify}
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
                onOpenPhoto={(src, title) => setPhotoPreview({ src, title })}
                onNotify={notify}
              />
            )}
          {activeTab === 'laporan' && permissions.allowedTabs.includes('laporan') && (
            <LaporanView
              state={state}
              readOnly={readOnly}
              isAdminAuthenticated={isAdminAuthenticated}
              onSaveArchive={handleSaveArchive}
              onDeleteArchive={handleDeleteArchive}
              onViewReceipt={(title, content) => setReceipt({ title, content })}
              onNotify={notify}
            />
          )}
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
            className={`md:hidden fixed bottom-0 inset-x-0 z-30 grid ${gridClass} border-t border-slate-200 bg-white/95 backdrop-blur-md px-1 pt-1 pb-safe`}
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
                  className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-semibold whitespace-nowrap transition-colors ${
                    active ? 'bg-red-50 text-red-700' : 'text-slate-500'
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
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-semibold whitespace-nowrap transition-colors ${
                mobileMenuOpen || !quickIds.has(activeTab)
                  ? 'bg-red-50 text-red-700'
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
            className="w-full max-h-[82dvh] overflow-y-auto rounded-t-3xl border-t border-slate-200 bg-white p-4 pb-safe space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto" />
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {isAdminAuthenticated ? 'Semua Menu Aplikasi' : `Menu ${permissions.positionLabel}`}
                </h3>
                <p className="text-[11px] text-slate-500">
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

            <div className="grid grid-cols-3 gap-2">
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
                    className={`min-h-[68px] flex flex-col items-center justify-center gap-1.5 rounded-xl border p-2 text-center text-[11px] font-semibold transition-colors ${
                      active
                        ? 'border-red-200 bg-red-50 text-red-800'
                        : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${active ? 'text-red-700' : 'text-slate-600'}`} />
                    <span className="leading-tight">{item.short}</span>
                  </button>
                );
              })}
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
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
          isAdmin={isAdminAuthenticated}
          centralSource={centralGasSource}
          hasServerToken={hasServerGasToken}
          pendingCount={pendingSyncCount}
          syncing={syncing}
          pulling={pulling}
          onClose={() => setCloudModalOpen(false)}
          onSaveUrl={handleSaveGasUrl}
          onSyncNow={handleSyncNow}
          onPullLive={handlePullLive}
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
          auditLogs={state.auditLogs}
          attendance={state.attendance}
          loginLogs={state.loginLogs}
        />
      )}

      <ReceiptModal
        open={Boolean(receipt)}
        title={receipt?.title || 'Dokumen'}
        content={receipt?.content || ''}
        onClose={() => setReceipt(null)}
        onPrint={triggerPrint}
        onNotify={notify}
      />

      <PhotoModal
        src={photoPreview?.src || ''}
        title={photoPreview?.title || ''}
        onClose={() => setPhotoPreview(null)}
        onNotify={notify}
      />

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

      {/* Thermal print container (React rendered — zero innerHTML) */}
      <div id="print-root" className="hidden">
        <pre className="whitespace-pre-wrap m-0">{printContent}</pre>
      </div>
    </div>
  );
}
