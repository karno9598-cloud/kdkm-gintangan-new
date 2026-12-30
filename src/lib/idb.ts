import type { AppState, GasConfig, LoginLog, Role, TabId } from '../types';

const DB_NAME = 'kdkmp_gintangan_db';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
const STATE_KEY = 'app_state_v7';
const GAS_CONFIG_KEY = 'gas_config_v7';
const DEVICE_SESSION_KEY = 'kdkmp_device_session_v1';

export interface StoredDeviceSession {
  activeLogin: LoginLog;
  role: Exclude<Role, 'admin'>;
  activeTab?: TabId;
  deviceId?: string;
  sessionToken?: string;
  savedAt: string;
}

const memoryStore = new Map<string, unknown>();

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openDb();
  if (!db) {
    return memoryStore.has(key) ? (memoryStore.get(key) as T) : null;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const val = req.result !== undefined ? (req.result as T) : null;
        if (val !== null) memoryStore.set(key, val);
        resolve(val);
      };
      req.onerror = () => resolve(memoryStore.has(key) ? (memoryStore.get(key) as T) : null);
    } catch {
      resolve(memoryStore.has(key) ? (memoryStore.get(key) as T) : null);
    }
  });
}

async function idbSet<T>(key: string, value: T): Promise<boolean> {
  memoryStore.set(key, value);
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(value, key);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function getStoredState(): Promise<AppState | null> {
  return idbGet<AppState>(STATE_KEY);
}

export async function saveStoredState(state: AppState): Promise<boolean> {
  return idbSet(STATE_KEY, state);
}

export async function getStoredGasConfig(): Promise<GasConfig> {
  const cfg = await idbGet<Partial<GasConfig>>(GAS_CONFIG_KEY);
  return {
    url: typeof cfg?.url === 'string' ? cfg.url.trim() : '',
    autoSync: Boolean(cfg?.autoSync),
    lastSync: typeof cfg?.lastSync === 'string' ? cfg.lastSync : '',
  };
}

export async function saveStoredGasConfig(config: GasConfig): Promise<boolean> {
  return idbSet(GAS_CONFIG_KEY, config);
}

export function saveDeviceSession(session: StoredDeviceSession | null): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (!session) {
      localStorage.removeItem(DEVICE_SESSION_KEY);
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
    localStorage.setItem(DEVICE_SESSION_KEY, JSON.stringify(compact));
  } catch {
    // ignore storage quota / private mode restrictions
  }
}

export function getDeviceSession(): StoredDeviceSession | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(DEVICE_SESSION_KEY);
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
