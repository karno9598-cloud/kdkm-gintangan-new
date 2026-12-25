import type { AppState, GasConfig } from '../types';

const DB_NAME = 'kdkmp_gintangan_db';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
const STATE_KEY = 'app_state_v7';
const GAS_CONFIG_KEY = 'gas_config_v7';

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
