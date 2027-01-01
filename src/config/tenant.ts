import { useEffect, useState } from 'react';

export type TenantMode = 'demo' | 'tenant';

export interface TenantConfig {
  tenantId: string;
  ownerEmail: string;
  coopName: string;
  coopTagline: string;
  coopAddress: string;
  logoUrl: string;
  themeColor: string;
  accentColor: string;
  gasWebAppUrl: string;
  martAppUrl?: string;
  spreadsheetId: string;
  driveFolderId: string;
  apiToken: string;
  mode: TenantMode;
  tenantLocked: boolean;
  activationEmailMasked: string;
}

export const TENANT_CONFIG_STORAGE_KEY = 'kdkmp_master_tenant_config_v1';
export const TENANT_CHANGE_EVENT = 'kdkmp-tenant-config-changed';

export const DEFAULT_THEME_COLOR = '#1B5E20';
export const DEFAULT_ACCENT_COLOR = '#D4A017';

export const DEFAULT_DEMO_TENANT: TenantConfig = {
  tenantId: 'demo',
  ownerEmail: '',
  coopName: 'KDKMP Digital',
  coopTagline: 'Sistem Operasional Terpadu Koperasi',
  coopAddress: '',
  logoUrl: '',
  themeColor: DEFAULT_THEME_COLOR,
  accentColor: DEFAULT_ACCENT_COLOR,
  gasWebAppUrl: '',
  martAppUrl: '',
  spreadsheetId: '',
  driveFolderId: '',
  apiToken: '',
  mode: 'demo',
  tenantLocked: false,
  activationEmailMasked: '',
};

export function sanitizeTenantId(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || 'demo';
}

export function deriveTenantIdFromInput(coopName: string, ownerEmail: string): string {
  const base = (coopName || ownerEmail.split('@')[0] || 'koperasi').trim();
  const slug = sanitizeTenantId(base);
  return slug === 'demo' ? 'koperasi-1' : slug;
}

export function maskEmail(email: string): string {
  const clean = String(email || '').trim();
  if (!clean || !clean.includes('@')) return '';
  const [local, domain] = clean.split('@');
  if (!local || !domain) return '';
  const visible = local.slice(0, Math.min(2, local.length));
  const maskedLocal = `${visible}${'*'.repeat(Math.max(2, Math.min(6, local.length - visible.length)))}`;
  const dParts = domain.split('.');
  const dName = dParts[0] || '';
  const dRest = dParts.slice(1).join('.') || 'com';
  const dVis = dName.slice(0, Math.min(1, dName.length));
  return `${maskedLocal}@${dVis}***${dRest ? `.${dRest}` : ''}`;
}

export function isValidHexColor(color: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(String(color || '').trim());
}

export function isSafeLogoUrl(url: string): boolean {
  const trimmed = String(url || '').trim();
  if (!trimmed) return true;
  if (/^data:image\/(png|jpe?g|webp|gif);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed)) return true;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isValidGasWebAppUrl(url: string): boolean {
  const trimmed = String(url || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'script.google.com' &&
      parsed.pathname.endsWith('/exec')
    );
  } catch {
    return false;
  }
}

export function isSafeHttpUrl(url: string): boolean {
  const trimmed = String(url || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/** Deterministic lightweight non-crypto endpoint fingerprint for outbox isolation */
export function computeEndpointHash(url: string): string {
  const normalized = String(url || '').trim().replace(/\/+$/, '').toLowerCase();
  if (!normalized) return 'no-endpoint';
  let h1 = 0xdeadbeef ^ normalized.length;
  let h2 = 0x41c6ce57 ^ normalized.length;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36).slice(0, 12);
}

export function normalizeTenantConfig(raw: unknown): TenantConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_DEMO_TENANT };
  const r = raw as Partial<TenantConfig>;
  const mode: TenantMode = r.mode === 'tenant' ? 'tenant' : 'demo';
  const tenantId = mode === 'demo' ? 'demo' : sanitizeTenantId(String(r.tenantId || 'koperasi'));
  const ownerEmail = typeof r.ownerEmail === 'string' ? r.ownerEmail.trim().slice(0, 120) : '';
  const themeColor = isValidHexColor(String(r.themeColor || ''))
    ? String(r.themeColor).trim()
    : DEFAULT_THEME_COLOR;
  const accentColor = isValidHexColor(String(r.accentColor || ''))
    ? String(r.accentColor).trim()
    : DEFAULT_ACCENT_COLOR;
  const logoRaw = typeof r.logoUrl === 'string' ? r.logoUrl.trim() : '';
  const logoUrl = isSafeLogoUrl(logoRaw) ? logoRaw : '';
  const gasUrlRaw = typeof r.gasWebAppUrl === 'string' ? r.gasWebAppUrl.trim() : '';
  const gasWebAppUrl = isValidGasWebAppUrl(gasUrlRaw) ? gasUrlRaw : '';
  const martUrlRaw = typeof r.martAppUrl === 'string' ? r.martAppUrl.trim() : '';
  const martAppUrl = isSafeHttpUrl(martUrlRaw) ? martUrlRaw.slice(0, 300) : '';
  const activationEmailMasked =
    typeof r.activationEmailMasked === 'string' && r.activationEmailMasked.trim()
      ? r.activationEmailMasked.trim()
      : maskEmail(ownerEmail);

  return {
    tenantId,
    ownerEmail,
    coopName:
      typeof r.coopName === 'string' && r.coopName.trim()
        ? r.coopName.trim().slice(0, 100)
        : DEFAULT_DEMO_TENANT.coopName,
    coopTagline:
      typeof r.coopTagline === 'string' && r.coopTagline.trim()
        ? r.coopTagline.trim().slice(0, 140)
        : DEFAULT_DEMO_TENANT.coopTagline,
    coopAddress:
      typeof r.coopAddress === 'string' ? r.coopAddress.trim().slice(0, 240) : '',
    logoUrl,
    themeColor,
    accentColor,
    gasWebAppUrl,
    martAppUrl,
    spreadsheetId:
      typeof r.spreadsheetId === 'string' ? r.spreadsheetId.trim().slice(0, 120) : '',
    driveFolderId:
      typeof r.driveFolderId === 'string' ? r.driveFolderId.trim().slice(0, 120) : '',
    apiToken: typeof r.apiToken === 'string' ? r.apiToken.trim().slice(0, 256) : '',
    mode,
    tenantLocked: Boolean(r.tenantLocked && mode === 'tenant'),
    activationEmailMasked,
  };
}

export function loadTenantConfig(): TenantConfig {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_DEMO_TENANT };
  try {
    const raw = localStorage.getItem(TENANT_CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DEMO_TENANT };
    return normalizeTenantConfig(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_DEMO_TENANT };
  }
}

export function applyTenantThemeToDocument(config: TenantConfig): void {
  if (typeof document === 'undefined') return;
  try {
    const root = document.documentElement;
    root.style.setProperty('--tenant-primary', config.themeColor || DEFAULT_THEME_COLOR);
    root.style.setProperty('--tenant-accent', config.accentColor || DEFAULT_ACCENT_COLOR);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', config.themeColor || DEFAULT_THEME_COLOR);
    const displayName = config.coopName || DEFAULT_DEMO_TENANT.coopName;
    document.title = config.coopAddress ? `${displayName} — ${config.coopAddress}` : displayName;
  } catch {
    // ignore DOM restrictions
  }
}

export function saveTenantConfig(next: TenantConfig): TenantConfig {
  const normalized = normalizeTenantConfig(next);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(TENANT_CONFIG_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore storage quota errors
    }
  }
  applyTenantThemeToDocument(normalized);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<TenantConfig>(TENANT_CHANGE_EVENT, { detail: normalized }));
  }
  return normalized;
}

export function resetTenantConfigToDemo(): TenantConfig {
  return saveTenantConfig({ ...DEFAULT_DEMO_TENANT });
}

export function exportTenantProfileJson(config: TenantConfig, includeToken = false): string {
  const payload = {
    schema: 'kdkmp-tenant-profile-v1',
    exportedAt: new Date().toISOString(),
    tenantId: config.tenantId,
    ownerEmail: config.ownerEmail,
    coopName: config.coopName,
    coopTagline: config.coopTagline,
    coopAddress: config.coopAddress,
    logoUrl: config.logoUrl,
    themeColor: config.themeColor,
    accentColor: config.accentColor,
    gasWebAppUrl: config.gasWebAppUrl,
    martAppUrl: config.martAppUrl || '',
    spreadsheetId: config.spreadsheetId,
    driveFolderId: config.driveFolderId,
    apiToken: includeToken ? config.apiToken : '',
    mode: config.mode,
    tenantLocked: config.tenantLocked,
    activationEmailMasked: config.activationEmailMasked || maskEmail(config.ownerEmail),
  };
  return JSON.stringify(payload, null, 2);
}

export function importTenantProfileJson(raw: string): { ok: true; config: TenantConfig } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(raw) as Partial<TenantConfig> & { schema?: string };
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'Format JSON profil koperasi tidak valid.' };
    }
    if (parsed.gasWebAppUrl && !isValidGasWebAppUrl(String(parsed.gasWebAppUrl))) {
      return { ok: false, error: 'URL Web App GAS dalam file JSON harus https://script.google.com/.../exec.' };
    }
    if (parsed.logoUrl && !isSafeLogoUrl(String(parsed.logoUrl))) {
      return { ok: false, error: 'URL Logo dalam file JSON tidak aman atau tidak valid.' };
    }
    const cfg = normalizeTenantConfig(parsed);
    return { ok: true, config: cfg };
  } catch {
    return { ok: false, error: 'File JSON profil koperasi tidak dapat dibaca.' };
  }
}

export function useTenantConfig() {
  const [config, setConfig] = useState<TenantConfig>(() => loadTenantConfig());

  useEffect(() => {
    applyTenantThemeToDocument(config);
  }, [config]);

  useEffect(() => {
    const handleCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<TenantConfig>).detail;
      if (detail) setConfig(normalizeTenantConfig(detail));
    };
    const handleStorage = (ev: StorageEvent) => {
      if (ev.key === TENANT_CONFIG_STORAGE_KEY) {
        setConfig(loadTenantConfig());
      }
    };
    window.addEventListener(TENANT_CHANGE_EVENT, handleCustom);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(TENANT_CHANGE_EVENT, handleCustom);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const updateTenantConfig = (patch: Partial<TenantConfig>) => {
    const next = saveTenantConfig({ ...loadTenantConfig(), ...patch });
    setConfig(next);
    return next;
  };

  const replaceTenantConfig = (next: TenantConfig) => {
    const saved = saveTenantConfig(next);
    setConfig(saved);
    return saved;
  };

  return {
    tenant: config,
    updateTenantConfig,
    replaceTenantConfig,
  };
}
