import type { AppState, GasConfig, LoginLog, OutboxItem, Role, TabId } from '../types';
import {
  computeEndpointHash,
  loadTenantConfig,
  sanitizeTenantId,
  saveTenantConfig,
  type TenantConfig,
} from '../config/tenant';

const DB_NAME = 'kdkmp_digital_db';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
const STATE_KEY_SUFFIX = 'app_state_v7';
const GAS_CONFIG_KEY_SUFFIX = 'gas_config_v7';
const OUTBOX_KEY_SUFFIX = 'outbox_v1';
const DEVICE_SESSION_SUFFIX = 'device_session_v1';

export interface StoredDeviceSession {
  activeLogin: LoginLog;
  role: Exclude<Role, 'admin'>;
  activeTab?: TabId;
  deviceId?: string;
  sessionToken?: string;
  savedAt: string;
}

const memoryStore = new Map<string, unknown>();
let activeTenantId: string = sanitizeTenantId(loadTenantConfig().tenantId);

export function getActiveTenantId(): string {
  return activeTenantId;
}

export function setActiveTenantId(tenantId: string): string {
  activeTenantId = sanitizeTenantId(tenantId);
  return activeTenantId;
}

/** Builds strict isolated namespace key: tenant:${tenantId}:internal:${key} */
export function buildTenantStorageKey(key: string, tenantId = activeTenantId): string {
  const safeTid = sanitizeTenantId(tenantId);
  const safeKey = String(key || '').trim().replace(/[^a-zA-Z0-9_.-]+/g, '_');
  return `tenant:${safeTid}:internal:${safeKey}`;
}

function getTenantPrefix(tenantId: string): string {
  return `tenant:${sanitizeTenantId(tenantId)}:internal:`;
}

const IDB_TIMEOUT_MS = 1500;

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    let settled = false;
    const finish = (db: IDBDatabase | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(db);
    };
    const timer = setTimeout(() => finish(null), IDB_TIMEOUT_MS);
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => finish(req.result);
      req.onerror = () => finish(null);
      req.onblocked = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openDb();
  if (!db) {
    return memoryStore.has(key) ? (memoryStore.get(key) as T) : null;
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: T | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };
    const timer = setTimeout(
      () => finish(memoryStore.has(key) ? (memoryStore.get(key) as T) : null),
      IDB_TIMEOUT_MS
    );
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const val = req.result !== undefined ? (req.result as T) : null;
        if (val !== null) memoryStore.set(key, val);
        finish(val);
      };
      req.onerror = () => finish(memoryStore.has(key) ? (memoryStore.get(key) as T) : null);
      tx.onabort = () => finish(memoryStore.has(key) ? (memoryStore.get(key) as T) : null);
    } catch {
      finish(memoryStore.has(key) ? (memoryStore.get(key) as T) : null);
    }
  });
}

async function idbSet<T>(key: string, value: T): Promise<boolean> {
  memoryStore.set(key, value);
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), IDB_TIMEOUT_MS);
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(value, key);
      req.onsuccess = () => finish(true);
      req.onerror = () => finish(false);
      tx.onabort = () => finish(false);
    } catch {
      finish(false);
    }
  });
}

async function idbDeleteByPrefix(prefix: string): Promise<number> {
  let deleted = 0;
  for (const k of Array.from(memoryStore.keys())) {
    if (k.startsWith(prefix)) {
      memoryStore.delete(k);
      deleted++;
    }
  }
  const db = await openDb();
  if (!db) return deleted;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAllKeys();
      req.onsuccess = () => {
        const keys = Array.isArray(req.result) ? req.result : [];
        for (const k of keys) {
          if (typeof k === 'string' && k.startsWith(prefix)) {
            store.delete(k);
            deleted++;
          }
        }
        tx.oncomplete = () => resolve(deleted);
        tx.onerror = () => resolve(deleted);
      };
      req.onerror = () => resolve(deleted);
    } catch {
      resolve(deleted);
    }
  });
}

export async function getStoredState(tenantId = activeTenantId): Promise<AppState | null> {
  return idbGet<AppState>(buildTenantStorageKey(STATE_KEY_SUFFIX, tenantId));
}

export async function saveStoredState(state: AppState, tenantId = activeTenantId): Promise<boolean> {
  return idbSet(buildTenantStorageKey(STATE_KEY_SUFFIX, tenantId), state);
}

export async function getStoredGasConfig(tenantId = activeTenantId): Promise<GasConfig> {
  const cfg = await idbGet<Partial<GasConfig>>(buildTenantStorageKey(GAS_CONFIG_KEY_SUFFIX, tenantId));
  return {
    url: typeof cfg?.url === 'string' ? cfg.url.trim() : '',
    autoSync: Boolean(cfg?.autoSync),
    lastSync: typeof cfg?.lastSync === 'string' ? cfg.lastSync : '',
  };
}

export async function saveStoredGasConfig(config: GasConfig, tenantId = activeTenantId): Promise<boolean> {
  return idbSet(buildTenantStorageKey(GAS_CONFIG_KEY_SUFFIX, tenantId), config);
}

/** Tenant-isolated Outbox queue carrying tenantId + endpointHash on every item */
export async function getOutboxItems(
  tenantId = activeTenantId,
  endpointUrl?: string
): Promise<OutboxItem[]> {
  const safeTid = sanitizeTenantId(tenantId);
  const items =
    (await idbGet<OutboxItem[]>(buildTenantStorageKey(OUTBOX_KEY_SUFFIX, safeTid))) || [];
  if (!Array.isArray(items)) return [];
  const expectedHash = endpointUrl !== undefined ? computeEndpointHash(endpointUrl) : null;
  return items.filter((item) => {
    if (!item || item.tenantId !== safeTid) return false;
    if (expectedHash && item.endpointHash !== expectedHash) return false;
    return true;
  });
}

export async function enqueueOutboxItem(params: {
  tenantId?: string;
  endpointUrl: string;
  action: OutboxItem['action'];
  payload: Record<string, unknown>;
  id?: string;
}): Promise<OutboxItem> {
  const safeTid = sanitizeTenantId(params.tenantId || activeTenantId);
  const key = buildTenantStorageKey(OUTBOX_KEY_SUFFIX, safeTid);
  const existing = (await idbGet<OutboxItem[]>(key)) || [];
  const entry: OutboxItem = {
    id:
      params.id ||
      `OBX-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`.toUpperCase(),
    tenantId: safeTid,
    endpointHash: computeEndpointHash(params.endpointUrl),
    action: params.action,
    payload: params.payload,
    createdAt: new Date().toISOString(),
    attempts: 0,
  };
  await idbSet(key, [...existing.filter((x) => x.id !== entry.id), entry].slice(-500));
  return entry;
}

export async function removeOutboxItem(id: string, tenantId = activeTenantId): Promise<void> {
  const safeTid = sanitizeTenantId(tenantId);
  const key = buildTenantStorageKey(OUTBOX_KEY_SUFFIX, safeTid);
  const existing = (await idbGet<OutboxItem[]>(key)) || [];
  await idbSet(
    key,
    existing.filter((x) => x.id !== id)
  );
}

export async function clearOutboxForTenant(tenantId = activeTenantId): Promise<void> {
  const safeTid = sanitizeTenantId(tenantId);
  await idbSet(buildTenantStorageKey(OUTBOX_KEY_SUFFIX, safeTid), []);
}

export async function markOutboxAttempt(
  id: string,
  error: string,
  tenantId = activeTenantId
): Promise<void> {
  const safeTid = sanitizeTenantId(tenantId);
  const key = buildTenantStorageKey(OUTBOX_KEY_SUFFIX, safeTid);
  const existing = (await idbGet<OutboxItem[]>(key)) || [];
  const next = existing.map((x) =>
    x.id === id ? { ...x, attempts: (x.attempts || 0) + 1, lastError: error.slice(0, 240) } : x
  );
  await idbSet(key, next);
}

/** Clears all IndexedDB, memoryStore, and localStorage entries belonging strictly to one tenantId */
export async function clearTenantData(tenantId: string): Promise<number> {
  const safeTid = sanitizeTenantId(tenantId);
  const prefix = getTenantPrefix(safeTid);
  let removed = await idbDeleteByPrefix(prefix);
  if (typeof localStorage !== 'undefined') {
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(prefix)) toRemove.push(k);
      }
      for (const k of toRemove) {
        localStorage.removeItem(k);
        removed++;
      }
    } catch {
      // ignore storage restrictions
    }
  }
  return removed;
}

/** Clears in-memory cache, activates next tenant config, and returns fresh stored data for that tenant */
export async function switchTenant(nextConfig: TenantConfig): Promise<{
  config: TenantConfig;
  state: AppState | null;
  gasConfig: GasConfig;
}> {
  memoryStore.clear();
  const saved = saveTenantConfig(nextConfig);
  setActiveTenantId(saved.tenantId);
  const [state, gasConfig] = await Promise.all([
    getStoredState(saved.tenantId),
    getStoredGasConfig(saved.tenantId),
  ]);
  return {
    config: saved,
    state,
    gasConfig: {
      ...gasConfig,
      url: saved.gasWebAppUrl || gasConfig.url || '',
    },
  };
}

export function saveDeviceSession(
  session: StoredDeviceSession | null,
  tenantId = activeTenantId
): void {
  if (typeof localStorage === 'undefined') return;
  const key = buildTenantStorageKey(DEVICE_SESSION_SUFFIX, tenantId);
  try {
    if (!session) {
      localStorage.removeItem(key);
      return;
    }
    const compact: StoredDeviceSession = {
      activeLogin: { ...session.activeLogin, photo: '' },
      role: session.role === 'pengawas' ? 'pengawas' : 'kasir',
      activeTab: session.activeTab,
      deviceId: session.deviceId,
      sessionToken: session.sessionToken,
      savedAt: session.savedAt,
    };
    localStorage.setItem(key, JSON.stringify(compact));
  } catch {
    // ignore storage quota / private mode restrictions
  }
}

export function getDeviceSession(tenantId = activeTenantId): StoredDeviceSession | null {
  if (typeof localStorage === 'undefined') return null;
  const key = buildTenantStorageKey(DEVICE_SESSION_SUFFIX, tenantId);
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredDeviceSession>;
    const login = parsed?.activeLogin;
    if (
      !login ||
      typeof login !== 'object' ||
      typeof login.id !== 'string' ||
      !login.id ||
      typeof login.name !== 'string' ||
      !login.name.trim()
    ) {
      return null;
    }
    return {
      activeLogin: {
        id: login.id,
        name: login.name,
        position: typeof login.position === 'string' ? login.position : 'Kasir',
        shift: typeof login.shift === 'string' ? login.shift : 'Shift Pagi',
        timestampISO: typeof login.timestampISO === 'string' ? login.timestampISO : '',
        timestampText: typeof login.timestampText === 'string' ? login.timestampText : '',
        dateText: typeof login.dateText === 'string' ? login.dateText : '',
        timeText: typeof login.timeText === 'string' ? login.timeText : '',
        location: typeof login.location === 'string' ? login.location : '',
        alamat: typeof login.alamat === 'string' ? login.alamat : '',
        lat: typeof login.lat === 'number' ? login.lat : null,
        lng: typeof login.lng === 'number' ? login.lng : null,
        photo: typeof login.photo === 'string' ? login.photo : '',
        driveUrl: typeof login.driveUrl === 'string' ? login.driveUrl : undefined,
        syncStatus: login.syncStatus === 'synced' ? 'synced' : 'pending',
      },
      role: parsed.role === 'pengawas' ? 'pengawas' : 'kasir',
      activeTab: typeof parsed.activeTab === 'string' ? (parsed.activeTab as TabId) : undefined,
      deviceId: typeof parsed.deviceId === 'string' ? parsed.deviceId : undefined,
      sessionToken: typeof parsed.sessionToken === 'string' ? parsed.sessionToken : undefined,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '',
    };
  } catch {
    return null;
  }
}
