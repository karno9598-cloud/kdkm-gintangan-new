import type {
  ActiveShift,
  AdminRequest,
  AppState,
  AttendanceRecord,
  AuditLog,
  CashLog,
  Employee,
  GoodsReceipt,
  Loan,
  LoginLog,
  Member,
  Product,
  RdkkRecipient,
  ReportArchive,
  SarprasItem,
  ShiftRecord,
  StockLog,
  SubsidyRecord,
  Transaction,
  VehicleItem,
  VehicleLog,
} from '../types';
import { createDefaultState, normalizeState } from './defaultData';

export type LiveConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';

export interface LiveOnlineUser {
  clientId: string;
  userName: string;
  position: string;
  shift: string;
  connectedAt: string;
  lastSeenAt: string;
}

export interface PublicAccountSession {
  accountKey: string;
  userName: string;
  position: string;
  shift: string;
  loginId: string;
  deviceLabel: string;
  deviceTag: string;
  loggedInAt: string;
  lastSeenAt: string;
  isOnline: boolean;
}

export interface LivePublishFlags {
  reset?: boolean;
  bootstrapIfEmpty?: boolean;
  clearActiveShift?: boolean;
  closedOpenShiftId?: string;
  changedProductIds?: string[];
  changedMemberIds?: string[];
  deletedSarprasId?: string;
  deletedVehicleId?: string;
  deletedEmployeeId?: string;
  deletedArchiveId?: string;
  deletedRequestId?: string;
  deletedRdkkId?: string;
}

export interface LiveServerEnvelope {
  ok?: boolean;
  serverBootId?: string;
  version: number;
  updatedAt: string;
  initialized?: boolean;
  sharedGasUrl?: string;
  sharedGasSource?: 'env' | 'admin' | 'none';
  hasServerGasToken?: boolean;
  martAppUrl?: string;
  deletedSarprasIds?: string[];
  deletedVehicleIds?: string[];
  deletedEmployeeIds?: string[];
  deletedArchiveIds?: string[];
  deletedRequestIds?: string[];
  deletedRdkkIds?: string[];
  state?: Partial<AppState>;
  delta?: Partial<AppState>;
  onlineUsers?: LiveOnlineUser[];
  activeSessions?: PublicAccountSession[];
  sourceClientId?: string;
  action?: string;
  summary?: string;
  actor?: { name?: string; position?: string; shift?: string };
  reset?: boolean;
}

const PHOTO_FIELDS = [
  'photo',
  'foto',
  'ktpPhoto',
  'kkPhoto',
  'selfiePhoto',
  'closeSelfiePhoto',
  'strukPhoto',
  'tokenListrikPhoto',
  'cctvPhoto',
  'buktiTransferPhoto',
  'transferPhoto',
] as const;

const DRIVE_FIELDS = [
  'driveUrl',
  'ktpDriveUrl',
  'kkDriveUrl',
  'selfieDriveUrl',
  'closeSelfieDriveUrl',
  'strukDriveUrl',
  'tokenDriveUrl',
  'cctvDriveUrl',
  'transferDriveUrl',
] as const;

export function getOrCreateLiveClientId(): string {
  const key = 'kdkmp_live_client_id';
  try {
    const existing = sessionStorage.getItem(key);
    if (existing && existing.length >= 6) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `cli_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    sessionStorage.setItem(key, generated);
    return generated;
  } catch {
    return `cli_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }
}

export function normalizeAccountKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function getOrCreateDeviceId(): string {
  const key = 'kdkmp_device_id_v1';
  try {
    const existing = localStorage.getItem(key);
    if (existing && existing.length >= 8) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `dev_${crypto.randomUUID()}`
        : `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(key, generated);
    return generated;
  } catch {
    return `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Perangkat Web';
  const ua = navigator.userAgent || '';
  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone/i.test(ua)
      ? 'iPhone'
      : /iPad/i.test(ua)
        ? 'iPad'
        : /Windows/i.test(ua)
          ? 'Windows'
          : /Mac OS X|Macintosh/i.test(ua)
            ? 'macOS'
            : /Linux/i.test(ua)
              ? 'Linux'
              : 'Web';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua) && !/Edg\//i.test(ua)
      ? 'Chrome'
      : /Firefox\//i.test(ua)
        ? 'Firefox'
        : /Safari\//i.test(ua)
          ? 'Safari'
          : 'Browser';
  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)')?.matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true);
  return `${os} · ${browser}${isStandalone ? ' (App)' : ''}`;
}

function getTimeMs(item: Record<string, unknown>): number {
  const raw =
    item.date || item.timestampISO || item.waktuDibuat || item.createdAt || item.periodEnd || '';
  if (typeof raw !== 'string' || !raw) return 0;
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function mergeItem<T extends object>(existing: T | undefined, incoming: T): T {
  if (!existing) return { ...incoming };
  const exRec = existing as Record<string, unknown>;
  const inRec = incoming as Record<string, unknown>;
  const out: Record<string, unknown> = { ...exRec, ...inRec };
  for (const k of PHOTO_FIELDS) {
    if ((!inRec[k] || inRec[k] === '') && typeof exRec[k] === 'string' && (exRec[k] as string).length > 0) {
      out[k] = exRec[k];
    }
  }
  for (const k of DRIVE_FIELDS) {
    if ((!inRec[k] || inRec[k] === '') && typeof exRec[k] === 'string' && (exRec[k] as string).length > 0) {
      out[k] = exRec[k];
    }
  }
  if (exRec.syncStatus === 'synced' || inRec.syncStatus === 'synced') {
    out.syncStatus = 'synced';
  }
  return out as T;
}

function mergeLists<T extends object>(
  localList: T[],
  remoteList: T[] | undefined,
  getKey: (item: T) => string,
  options: { sortNewest?: boolean; tombstones?: string[]; maxItems?: number } = {}
): T[] {
  const tomb = new Set(options.tombstones || []);
  const map = new Map<string, T>();
  for (const item of localList) {
    const k = getKey(item);
    if (!k || tomb.has(k)) continue;
    map.set(k, item);
  }
  for (const item of remoteList || []) {
    const k = getKey(item);
    if (!k || tomb.has(k)) continue;
    map.set(k, mergeItem(map.get(k), item));
  }
  let res = Array.from(map.values());
  if (options.sortNewest) {
    res.sort((a, b) => getTimeMs(b as Record<string, unknown>) - getTimeMs(a as Record<string, unknown>));
  }
  if (options.maxItems && res.length > options.maxItems) {
    res = res.slice(0, options.maxItems);
  }
  return res;
}

export function mergeRemoteIntoLocalState(
  localState: AppState,
  remote: Partial<AppState> | undefined,
  options: {
    deletedSarprasIds?: string[];
    deletedVehicleIds?: string[];
    deletedEmployeeIds?: string[];
    deletedArchiveIds?: string[];
    deletedRequestIds?: string[];
    deletedRdkkIds?: string[];
    isReset?: boolean;
  } = {}
): AppState {
  if (!remote) return localState;

  if (options.isReset) {
    const normalized = normalizeState({
      ...createDefaultState(),
      ...remote,
      activeLogin: localState.activeLogin,
    });
    return normalized;
  }

  const next: AppState = {
    ...localState,
    // Keep current device's activeLogin strictly per-browser
    activeLogin: localState.activeLogin,
  };

  if (remote.cashBooks && typeof remote.cashBooks === 'object') {
    next.cashBooks = {
      retail: Number.isFinite(Number(remote.cashBooks.retail))
        ? Number(remote.cashBooks.retail)
        : localState.cashBooks.retail,
      simpin: Number.isFinite(Number(remote.cashBooks.simpin))
        ? Number(remote.cashBooks.simpin)
        : localState.cashBooks.simpin,
      subsidi: Number.isFinite(Number(remote.cashBooks.subsidi))
        ? Number(remote.cashBooks.subsidi)
        : localState.cashBooks.subsidi,
    };
  }

  if (Array.isArray(remote.products) && remote.products.length > 0) {
    next.products = mergeLists<Product>(localState.products, remote.products, (x) => x.id);
  }

  if (Array.isArray(remote.members) && remote.members.length > 0) {
    next.members = mergeLists<Member>(localState.members, remote.members, (x) => x.id);
  }

  if (Array.isArray(remote.loans)) {
    next.loans = mergeLists<Loan>(localState.loans, remote.loans, (x) => x.id);
  }

  if (Array.isArray(remote.employees) || (options.deletedEmployeeIds && options.deletedEmployeeIds.length > 0)) {
    next.employees = mergeLists<Employee>(localState.employees, remote.employees, (x) => x.id, {
      tombstones: options.deletedEmployeeIds,
      maxItems: 200,
    });
  }

  if (Array.isArray(remote.transactions) || remote.transactions === undefined) {
    next.transactions = mergeLists<Transaction>(
      localState.transactions,
      remote.transactions,
      (x) => x.id,
      { sortNewest: true, maxItems: 3000 }
    );
  }

  if (Array.isArray(remote.subsidyRecords) || remote.subsidyRecords === undefined) {
    next.subsidyRecords = mergeLists<SubsidyRecord>(
      localState.subsidyRecords,
      remote.subsidyRecords,
      (x) => x.id,
      { sortNewest: true, maxItems: 2000 }
    );
  }

  if (
    Array.isArray(remote.rdkkRecipients) ||
    (options.deletedRdkkIds && options.deletedRdkkIds.length > 0)
  ) {
    next.rdkkRecipients = mergeLists<RdkkRecipient>(
      localState.rdkkRecipients || [],
      remote.rdkkRecipients,
      (x) => x.id || x.nik,
      { tombstones: options.deletedRdkkIds, maxItems: 5000 }
    );
  }

  if (Array.isArray(remote.attendance) || remote.attendance === undefined) {
    next.attendance = mergeLists<AttendanceRecord>(
      localState.attendance,
      remote.attendance,
      (x) => x.id,
      { sortNewest: true, maxItems: 1500 }
    );
  }

  if (Array.isArray(remote.stockLogs) || remote.stockLogs === undefined) {
    next.stockLogs = mergeLists<StockLog>(
      localState.stockLogs,
      remote.stockLogs,
      (x) => x.id,
      { sortNewest: true, maxItems: 2000 }
    );
  }

  if (Array.isArray(remote.goodsReceipts) || remote.goodsReceipts === undefined) {
    next.goodsReceipts = mergeLists<GoodsReceipt>(
      localState.goodsReceipts || [],
      remote.goodsReceipts,
      (x) => x.id,
      { sortNewest: true, maxItems: 600 }
    );
  }

  if (Array.isArray(remote.sarpras) || (options.deletedSarprasIds && options.deletedSarprasIds.length > 0)) {
    next.sarpras = mergeLists<SarprasItem>(
      localState.sarpras,
      remote.sarpras,
      (x) => x.id || x.kode,
      { tombstones: options.deletedSarprasIds, maxItems: 500 }
    );
  }

  if (Array.isArray(remote.vehicles) || (options.deletedVehicleIds && options.deletedVehicleIds.length > 0)) {
    next.vehicles = mergeLists<VehicleItem>(
      localState.vehicles,
      remote.vehicles,
      (x) => x.id || x.kode,
      { tombstones: options.deletedVehicleIds, maxItems: 200 }
    );
  }

  if (Array.isArray(remote.vehicleLogs) || remote.vehicleLogs === undefined) {
    next.vehicleLogs = mergeLists<VehicleLog>(
      localState.vehicleLogs,
      remote.vehicleLogs,
      (x) => x.id,
      { sortNewest: true, maxItems: 2000 }
    );
  }

  if (Array.isArray(remote.shifts) || remote.shifts === undefined) {
    next.shifts = mergeLists<ShiftRecord>(localState.shifts, remote.shifts, (x) => x.id, {
      sortNewest: true,
      maxItems: 600,
    });
  }

  if (Array.isArray(remote.loginLogs) || remote.loginLogs === undefined) {
    next.loginLogs = mergeLists<LoginLog>(localState.loginLogs, remote.loginLogs, (x) => x.id, {
      sortNewest: true,
      maxItems: 1500,
    });
  }

  if (Array.isArray(remote.cashLogs) || remote.cashLogs === undefined) {
    next.cashLogs = mergeLists<CashLog>(localState.cashLogs, remote.cashLogs, (x) => x.id, {
      sortNewest: true,
      maxItems: 2000,
    });
  }

  if (Array.isArray(remote.auditLogs) || remote.auditLogs === undefined) {
    next.auditLogs = mergeLists<AuditLog>(localState.auditLogs, remote.auditLogs, (x) => x.id, {
      sortNewest: true,
      maxItems: 3000,
    });
  }

  if (
    Array.isArray(remote.reportArchives) ||
    (options.deletedArchiveIds && options.deletedArchiveIds.length > 0)
  ) {
    next.reportArchives = mergeLists<ReportArchive>(
      localState.reportArchives,
      remote.reportArchives,
      (x) => x.id,
      { sortNewest: true, tombstones: options.deletedArchiveIds, maxItems: 200 }
    );
  }

  if (
    Array.isArray(remote.adminRequests) ||
    (options.deletedRequestIds && options.deletedRequestIds.length > 0)
  ) {
    next.adminRequests = mergeLists<AdminRequest>(
      localState.adminRequests || [],
      remote.adminRequests,
      (x) => x.id,
      { sortNewest: true, tombstones: options.deletedRequestIds, maxItems: 500 }
    );
  }

  if ('activeShift' in remote) {
    if (remote.activeShift === null) {
      next.activeShift = null;
    } else if (remote.activeShift) {
      next.activeShift =
        localState.activeShift && localState.activeShift.id === remote.activeShift.id
          ? mergeItem<ActiveShift>(localState.activeShift, remote.activeShift)
          : remote.activeShift;
    }
  }

  if (remote.shiftSettings && typeof remote.shiftSettings === 'object') {
    const pickUrl = (remoteVal: unknown, localVal: string | undefined): string =>
      typeof remoteVal === 'string' ? remoteVal : localVal || '';
    next.shiftSettings = {
      googleFormUrl: pickUrl(remote.shiftSettings.googleFormUrl, localState.shiftSettings.googleFormUrl),
      tokenListrikFormUrl: pickUrl(
        remote.shiftSettings.tokenListrikFormUrl,
        localState.shiftSettings.tokenListrikFormUrl
      ),
      transferApnFormUrl: pickUrl(
        remote.shiftSettings.transferApnFormUrl,
        localState.shiftSettings.transferApnFormUrl
      ),
      gudangSoFormUrl: pickUrl(
        remote.shiftSettings.gudangSoFormUrl,
        localState.shiftSettings.gudangSoFormUrl
      ),
      gudangPoFormUrl: pickUrl(
        remote.shiftSettings.gudangPoFormUrl,
        localState.shiftSettings.gudangPoFormUrl
      ),
      waManagerName: pickUrl(
        remote.shiftSettings.waManagerName,
        localState.shiftSettings.waManagerName
      ),
      waCcTags: pickUrl(remote.shiftSettings.waCcTags, localState.shiftSettings.waCcTags),
      waBranchLabel: pickUrl(
        remote.shiftSettings.waBranchLabel,
        localState.shiftSettings.waBranchLabel
      ),
      waBranchSlug: pickUrl(
        remote.shiftSettings.waBranchSlug,
        localState.shiftSettings.waBranchSlug
      ),
    };
  }

  return next;
}

export function buildPendingLivePayload(state: AppState): Partial<AppState> {
  return {
    cashBooks: state.cashBooks,
    products: state.products,
    members: state.members,
    loans: state.loans.filter((x) => x.syncStatus === 'pending'),
    transactions: state.transactions.filter((x) => x.syncStatus === 'pending'),
    subsidyRecords: state.subsidyRecords.filter((x) => x.syncStatus === 'pending'),
    rdkkRecipients: (state.rdkkRecipients || []).filter((x) => x.syncStatus === 'pending'),
    employees: state.employees.filter((x) => x.syncStatus === 'pending'),
    attendance: state.attendance.filter((x) => x.syncStatus === 'pending'),
    stockLogs: state.stockLogs.filter((x) => x.syncStatus === 'pending'),
    goodsReceipts: (state.goodsReceipts || []).filter((x) => x.syncStatus === 'pending'),
    sarpras: state.sarpras.filter((x) => x.syncStatus === 'pending'),
    vehicles: state.vehicles.filter((x) => x.syncStatus === 'pending'),
    vehicleLogs: state.vehicleLogs.filter((x) => x.syncStatus === 'pending'),
    activeShift: state.activeShift,
    shiftSettings: state.shiftSettings,
    shifts: state.shifts.filter((x) => x.syncStatus === 'pending'),
    loginLogs: state.loginLogs.filter((x) => x.syncStatus === 'pending'),
    cashLogs: state.cashLogs.filter((x) => x.syncStatus === 'pending'),
    auditLogs: state.auditLogs.filter((x) => x.syncStatus === 'pending'),
    reportArchives: state.reportArchives.filter((x) => x.syncStatus === 'pending'),
    adminRequests: (state.adminRequests || []).filter((x) => x.syncStatus === 'pending'),
  };
}

export function hasPendingItemsForLive(state: AppState): boolean {
  return (
    state.employees.some((x) => x.syncStatus === 'pending') ||
    (state.adminRequests || []).some((x) => x.syncStatus === 'pending') ||
    (state.rdkkRecipients || []).some((x) => x.syncStatus === 'pending') ||
    state.transactions.some((x) => x.syncStatus === 'pending') ||
    state.subsidyRecords.some((x) => x.syncStatus === 'pending') ||
    state.attendance.some((x) => x.syncStatus === 'pending') ||
    state.stockLogs.some((x) => x.syncStatus === 'pending') ||
    (state.goodsReceipts || []).some((x) => x.syncStatus === 'pending') ||
    state.sarpras.some((x) => x.syncStatus === 'pending') ||
    state.vehicles.some((x) => x.syncStatus === 'pending') ||
    state.vehicleLogs.some((x) => x.syncStatus === 'pending') ||
    state.shifts.some((x) => x.syncStatus === 'pending') ||
    state.loginLogs.some((x) => x.syncStatus === 'pending') ||
    state.cashLogs.some((x) => x.syncStatus === 'pending') ||
    state.auditLogs.some((x) => x.syncStatus === 'pending') ||
    state.reportArchives.some((x) => x.syncStatus === 'pending') ||
    state.loans.some((x) => x.syncStatus === 'pending') ||
    state.activeShift?.syncStatus === 'pending'
  );
}

export async function fetchLivePing(): Promise<LiveServerEnvelope | null> {
  try {
    const res = await fetch('/api/live/ping', { cache: 'no-store' });
    if (!res.ok) return null;
    const json = (await res.json()) as LiveServerEnvelope;
    return json.ok ? json : null;
  } catch {
    return null;
  }
}

export async function fetchLiveState(timeoutMs = 5000): Promise<LiveServerEnvelope | null> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch('/api/live/state', {
      cache: 'no-store',
      signal: controller?.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as LiveServerEnvelope;
    return json.ok ? json : null;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function publishLiveDelta(params: {
  clientId: string;
  action: string;
  summary?: string;
  actor?: { name?: string; position?: string; shift?: string };
  sharedGasUrl?: string;
  flags?: LivePublishFlags;
  state: Partial<AppState>;
  adminToken?: string | null;
}): Promise<{ ok: boolean; serverBootId?: string; version?: number; updatedAt?: string }> {
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (params.adminToken) {
      headers.Authorization = `Bearer ${params.adminToken}`;
    }
    const res = await fetch('/api/live/publish', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        clientId: params.clientId,
        action: params.action,
        summary: params.summary,
        actor: params.actor,
        sharedGasUrl: params.sharedGasUrl,
        flags: params.flags,
        state: params.state,
      }),
    });
    if (!res.ok) return { ok: false };
    return (await res.json()) as {
      ok: boolean;
      serverBootId?: string;
      version?: number;
      updatedAt?: string;
    };
  } catch {
    return { ok: false };
  }
}

export async function updateLivePresence(params: {
  clientId: string;
  userName: string;
  position: string;
  shift: string;
}): Promise<void> {
  try {
    await fetch('/api/live/presence', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
  } catch {
    // ignore offline errors
  }
}

export interface ClaimSessionResult {
  ok: boolean;
  status: number;
  code?: 'ALREADY_LOGGED_IN' | 'SESSION_REVOKED' | 'OFFLINE' | 'ERROR';
  error?: string;
  sessionToken?: string;
  session?: PublicAccountSession;
  activeSession?: PublicAccountSession;
  activeSessions?: PublicAccountSession[];
}

export async function claimAccountSession(params: {
  name: string;
  position: string;
  shift: string;
  loginId: string;
  deviceId: string;
  deviceLabel: string;
  sessionToken?: string;
  takeover?: boolean;
  verifyOnly?: boolean;
  adminToken?: string | null;
}): Promise<ClaimSessionResult> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 6000) : null;
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (params.adminToken) {
      headers.Authorization = `Bearer ${params.adminToken}`;
    }
    const res = await fetch('/api/session/claim', {
      method: 'POST',
      headers,
      signal: controller?.signal,
      body: JSON.stringify({
        name: params.name,
        position: params.position,
        shift: params.shift,
        loginId: params.loginId,
        deviceId: params.deviceId,
        deviceLabel: params.deviceLabel,
        sessionToken: params.sessionToken,
        takeover: params.takeover,
        verifyOnly: params.verifyOnly,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      code?: 'ALREADY_LOGGED_IN' | 'SESSION_REVOKED';
      error?: string;
      sessionToken?: string;
      session?: PublicAccountSession;
      activeSession?: PublicAccountSession;
      activeSessions?: PublicAccountSession[];
    };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        status: res.status,
        code: json.code || 'ERROR',
        error: json.error || 'Gagal memverifikasi sesi login perangkat.',
        activeSession: json.activeSession,
      };
    }
    return {
      ok: true,
      status: res.status,
      sessionToken: json.sessionToken,
      session: json.session,
      activeSessions: json.activeSessions,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      code: 'OFFLINE',
      error: 'Tidak dapat terhubung ke server untuk memverifikasi sesi perangkat.',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function releaseAccountSession(params: {
  name: string;
  deviceId: string;
  sessionToken?: string;
  loginId?: string;
  adminToken?: string | null;
}): Promise<void> {
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (params.adminToken) {
      headers.Authorization = `Bearer ${params.adminToken}`;
    }
    await fetch('/api/session/release', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: params.name,
        deviceId: params.deviceId,
        sessionToken: params.sessionToken,
        loginId: params.loginId,
      }),
    });
  } catch {
    // ignore offline errors
  }
}

export async function adminForceLogoutAccount(params: {
  accountKey: string;
  reason?: string;
  adminToken: string;
}): Promise<{ ok: boolean; error?: string; released?: string; activeSessions?: PublicAccountSession[] }> {
  try {
    const res = await fetch('/api/admin/sessions/force-logout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.adminToken}`,
      },
      body: JSON.stringify({
        accountKey: params.accountKey,
        reason: params.reason,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      released?: string;
      activeSessions?: PublicAccountSession[];
    };
    return {
      ok: Boolean(res.ok && json.ok),
      error: json.error,
      released: json.released,
      activeSessions: json.activeSessions,
    };
  } catch {
    return { ok: false, error: 'Gagal menghubungi server.' };
  }
}

export async function adminForceCloseShift(params: {
  shiftId?: string;
  accountKey?: string;
  reason?: string;
  fisik?: number;
  adminToken: string;
}): Promise<{
  ok: boolean;
  error?: string;
  shiftRecord?: ShiftRecord;
  revokedCount?: number;
  activeSessions?: PublicAccountSession[];
}> {
  try {
    const res = await fetch('/api/admin/sessions/force-close-shift', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.adminToken}`,
      },
      body: JSON.stringify({
        shiftId: params.shiftId,
        accountKey: params.accountKey,
        reason: params.reason,
        fisik: params.fisik,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      shiftRecord?: ShiftRecord;
      revokedCount?: number;
      activeSessions?: PublicAccountSession[];
    };
    return {
      ok: Boolean(res.ok && json.ok),
      error: json.error,
      shiftRecord: json.shiftRecord,
      revokedCount: json.revokedCount,
      activeSessions: json.activeSessions,
    };
  } catch {
    return { ok: false, error: 'Gagal menghubungi server.' };
  }
}

export async function requestAccountLogoutByStaff(params: {
  name: string;
  position?: string;
  deviceLabel?: string;
  reason?: string;
}): Promise<{ ok: boolean; error?: string; message?: string }> {
  try {
    const res = await fetch('/api/session/request-logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      message?: string;
    };
    return {
      ok: Boolean(res.ok && json.ok),
      error: json.error,
      message: json.message,
    };
  } catch {
    return { ok: false, error: 'Tidak dapat terhubung ke server.' };
  }
}

