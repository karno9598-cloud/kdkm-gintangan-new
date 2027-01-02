import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  FolderPlus,
  ImagePlus,
  KeyRound,
  Link2,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Trash2,
  Upload,
} from 'lucide-react';
import { Modal } from './Modal';
import masterCodeGs from '../../apps-script/Code.gs?raw';
import {
  DEFAULT_ACCENT_COLOR,
  DEFAULT_DEMO_TENANT,
  DEFAULT_THEME_COLOR,
  deriveTenantIdFromInput,
  exportTenantProfileJson,
  importTenantProfileJson,
  isSafeHttpUrl,
  isSafeLogoUrl,
  isValidGasWebAppUrl,
  isValidHexColor,
  maskEmail,
  sanitizeTenantId,
  type TenantConfig,
} from '../config/tenant';
import { copyToClipboard, formatDateTimeID, triggerDownloadBlob } from '../lib/format';
import { testPublicCatalogEndpoint } from '../lib/gasSync';
import type { GasConfig } from '../types';

interface CloudSyncModalProps {
  open: boolean;
  config: GasConfig;
  tenant: TenantConfig;
  isAdmin: boolean;
  centralSource: 'env' | 'admin' | 'none';
  hasServerToken: boolean;
  pendingCount: number;
  syncing: boolean;
  pulling: boolean;
  tenantMismatchError?: string | null;
  productCount?: number;
  publishedProductCount?: number;
  martOrderCount?: number;
  publishingCatalog?: boolean;
  onClose: () => void;
  onSaveUrl: (url: string) => Promise<void> | void;
  onSyncNow: (url: string, syncToken: string) => Promise<void>;
  onPullLive: (url: string, syncToken: string) => Promise<void>;
  onActivateTenant: (nextTenant: TenantConfig) => Promise<void> | void;
  onResetToDemo: () => Promise<void> | void;
  onSaveMartLink?: (martAppUrl: string) => Promise<void> | void;
  onPublishCatalog?: () => Promise<void> | void;
  onRefreshMarketplaceOrders?: () => Promise<void> | void;
  onOpenMarketplaceOrders?: () => void;
  onClearTenantMismatch?: () => void;
  onOpenLegacyImport?: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

function resizeLogoFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file logo.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar logo tidak valid.'));
      img.onload = () => {
        const maxDim = 256;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas tidak tersedia di perangkat ini.'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png', 0.9));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export const CloudSyncModal: React.FC<CloudSyncModalProps> = ({
  open,
  config,
  tenant,
  isAdmin,
  centralSource,
  hasServerToken,
  pendingCount,
  syncing,
  pulling,
  tenantMismatchError,
  productCount = 0,
  publishedProductCount = 0,
  martOrderCount = 0,
  publishingCatalog = false,
  onClose,
  onSaveUrl,
  onSyncNow,
  onPullLive,
  onActivateTenant,
  onResetToDemo,
  onSaveMartLink,
  onPublishCatalog,
  onRefreshMarketplaceOrders,
  onOpenMarketplaceOrders,
  onClearTenantMismatch,
  onOpenLegacyImport,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<'sync' | 'activation' | 'mart'>('sync');
  const [url, setUrl] = useState(config.url || tenant.gasWebAppUrl || '');
  const [syncToken, setSyncToken] = useState(tenant.apiToken || '');
  const [showCode, setShowCode] = useState(false);
  const [savingUrl, setSavingUrl] = useState(false);

  // Activation wizard form state
  const [ownerEmail, setOwnerEmail] = useState(tenant.ownerEmail);
  const [coopName, setCoopName] = useState(tenant.coopName);
  const [coopTagline, setCoopTagline] = useState(tenant.coopTagline);
  const [coopAddress, setCoopAddress] = useState(tenant.coopAddress);
  const [tenantIdDraft, setTenantIdDraft] = useState(tenant.tenantId);
  const [logoUrl, setLogoUrl] = useState(tenant.logoUrl);
  const [themeColor, setThemeColor] = useState(tenant.themeColor || DEFAULT_THEME_COLOR);
  const [accentColor, setAccentColor] = useState(tenant.accentColor || DEFAULT_ACCENT_COLOR);
  const [gasUrlDraft, setGasUrlDraft] = useState(tenant.gasWebAppUrl || config.url || '');
  const [apiTokenDraft, setApiTokenDraft] = useState(tenant.apiToken || '');
  const [martUrlDraft, setMartUrlDraft] = useState(tenant.martAppUrl || '');
  const [savingMartLink, setSavingMartLink] = useState(false);
  const [testingCatalog, setTestingCatalog] = useState(false);
  const [catalogTestSummary, setCatalogTestSummary] = useState<string | null>(null);
  const [testingPing, setTestingPing] = useState(false);
  const [initLoading, setInitLoading] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [localMismatch, setLocalMismatch] = useState<string | null>(null);
  const [pingSummary, setPingSummary] = useState<string | null>(null);
  const [workspaceFolders, setWorkspaceFolders] = useState<Record<string, string> | null>(null);
  const [includeTokenInExport, setIncludeTokenInExport] = useState(false);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setUrl(config.url || tenant.gasWebAppUrl || '');
    setSyncToken(tenant.apiToken || '');
    setOwnerEmail(tenant.ownerEmail);
    setCoopName(tenant.coopName);
    setCoopTagline(tenant.coopTagline);
    setCoopAddress(tenant.coopAddress);
    setTenantIdDraft(tenant.tenantId);
    setLogoUrl(tenant.logoUrl);
    setThemeColor(tenant.themeColor || DEFAULT_THEME_COLOR);
    setAccentColor(tenant.accentColor || DEFAULT_ACCENT_COLOR);
    setGasUrlDraft(tenant.gasWebAppUrl || config.url || '');
    setApiTokenDraft(tenant.apiToken || '');
    setMartUrlDraft(tenant.martAppUrl || '');
    setConfirmReset(false);
    setLocalMismatch(null);
    setCatalogTestSummary(null);
  }, [open, config.url, tenant]);

  const effectiveMismatch = tenantMismatchError || localMismatch;
  const isConnected = Boolean((config.url || tenant.gasWebAppUrl).trim());
  const activeGasUrl = (config.url || tenant.gasWebAppUrl || gasUrlDraft).trim();
  const originUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const safeMartUrl = isSafeHttpUrl(martUrlDraft) ? martUrlDraft.trim() : '';
  const autoConnectMartUrl = (() => {
    if (!safeMartUrl) return '';
    try {
      const u = new URL(safeMartUrl);
      if (originUrl) u.searchParams.set('bridge', originUrl);
      if (tenant.tenantId) u.searchParams.set('tenant', tenant.tenantId);
      if (activeGasUrl) u.searchParams.set('gas', activeGasUrl);
      return u.toString();
    } catch {
      return safeMartUrl;
    }
  })();

  const handleSave = async () => {
    if (!isAdmin) return;
    if (!isValidGasWebAppUrl(url)) {
      onNotify('URL wajib https://script.google.com/.../exec', 'error');
      return;
    }
    setSavingUrl(true);
    try {
      await onSaveUrl(url.trim());
      setGasUrlDraft(url.trim());
    } finally {
      setSavingUrl(false);
    }
  };

  const handleClear = async () => {
    if (!isAdmin) return;
    setSavingUrl(true);
    try {
      await onSaveUrl('');
      setUrl('');
    } finally {
      setSavingUrl(false);
    }
  };

  const handleCopyCode = async () => {
    const ok = await copyToClipboard(masterCodeGs);
    if (ok) {
      onNotify('Kode gatekeeper apps-script/Code.gs berhasil disalin.', 'success');
    } else {
      setShowCode(true);
      onNotify(
        'Salin otomatis diblokir browser — kode Code.gs sudah dibuka di bawah untuk disalin manual atau diunduh.',
        'warning'
      );
    }
  };

  const handleDownloadCode = () => {
    const blob = new Blob([masterCodeGs], { type: 'text/plain;charset=utf-8' });
    triggerDownloadBlob(blob, 'Code.gs');
    onNotify('File Code.gs berhasil diunduh.', 'success');
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onNotify('Pilih file gambar (PNG, JPG, atau WebP).', 'error');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      onNotify('Ukuran logo maksimal 4 MB.', 'error');
      return;
    }
    try {
      const dataUrl = await resizeLogoFileToDataUrl(file);
      setLogoUrl(dataUrl);
      onNotify('Logo koperasi berhasil dimuat.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memuat gambar logo.', 'error');
    }
  };

  const handleTestAndLockTenant = async () => {
    if (!isAdmin) {
      onNotify('Hanya Admin yang dapat mengaktifkan dan mengunci tenant koperasi.', 'error');
      return;
    }
    const trimmedUrl = gasUrlDraft.trim();
    if (!isValidGasWebAppUrl(trimmedUrl)) {
      onNotify('Masukkan URL Web App GAS yang valid (https://script.google.com/.../exec).', 'error');
      return;
    }
    const trimmedName = coopName.trim();
    if (!trimmedName) {
      onNotify('Nama Koperasi wajib diisi.', 'error');
      return;
    }
    if (logoUrl.trim() && !isSafeLogoUrl(logoUrl.trim())) {
      onNotify('URL Logo tidak aman atau tidak valid.', 'error');
      return;
    }
    const candidateTenantId =
      tenantIdDraft.trim() && tenantIdDraft.trim() !== 'demo'
        ? sanitizeTenantId(tenantIdDraft)
        : deriveTenantIdFromInput(trimmedName, ownerEmail.trim());

    setTestingPing(true);
    setLocalMismatch(null);
    setPingSummary(null);
    try {
      const res = await fetch('/api/cloud/ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: trimmedUrl,
          tenantId: tenant.tenantLocked ? candidateTenantId : undefined,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        errorCode?: string;
        expectedTenantId?: string;
        remote?: {
          version?: string;
          service?: string;
          tenantId?: string;
          coopName?: string;
          spreadsheetId?: string;
          driveFolderId?: string;
          hasApiToken?: boolean;
        };
      };

      if (!json.ok) {
        if (json.errorCode === 'TENANT_MISMATCH') {
          const msg =
            json.error ||
            `TENANT_MISMATCH: Spreadsheet sudah terikat ke tenant "${json.expectedTenantId}". Auto-merge & antrean outbox diblokir.`;
          setLocalMismatch(msg);
          onNotify(msg, 'error');
        } else {
          onNotify(json.error || 'Tes koneksi ping gagal.', 'error');
        }
        return;
      }

      const remoteTenantId = (json.remote?.tenantId || '').trim();
      const lockedTenantId = remoteTenantId ? sanitizeTenantId(remoteTenantId) : candidateTenantId;

      if (
        tenant.tenantLocked &&
        tenant.tenantId !== 'demo' &&
        remoteTenantId &&
        sanitizeTenantId(remoteTenantId) !== tenant.tenantId
      ) {
        const msg = `TENANT_MISMATCH: Perangkat ini terkunci pada "${tenant.tenantId}", sedangkan Spreadsheet milik "${remoteTenantId}". Sinkronisasi & antrean outbox diblokir.`;
        setLocalMismatch(msg);
        onNotify(msg, 'error');
        return;
      }

      const nextTenant: TenantConfig = {
        tenantId: lockedTenantId,
        ownerEmail: ownerEmail.trim(),
        coopName: trimmedName,
        coopTagline: coopTagline.trim() || DEFAULT_DEMO_TENANT.coopTagline,
        coopAddress: coopAddress.trim(),
        logoUrl: logoUrl.trim(),
        themeColor: isValidHexColor(themeColor) ? themeColor : DEFAULT_THEME_COLOR,
        accentColor: isValidHexColor(accentColor) ? accentColor : DEFAULT_ACCENT_COLOR,
        gasWebAppUrl: trimmedUrl,
        spreadsheetId: json.remote?.spreadsheetId || tenant.spreadsheetId || '',
        driveFolderId: json.remote?.driveFolderId || tenant.driveFolderId || '',
        apiToken: apiTokenDraft.trim(),
        mode: 'tenant',
        tenantLocked: true,
        activationEmailMasked: maskEmail(ownerEmail.trim()),
      };

      // Persist central URL & switch tenant workspace cleanly
      await onSaveUrl(trimmedUrl);
      await onActivateTenant(nextTenant);
      setTenantIdDraft(lockedTenantId);
      setUrl(trimmedUrl);
      setSyncToken(apiTokenDraft.trim());
      onClearTenantMismatch?.();
      setPingSummary(
        `Terhubung (${json.remote?.version || 'Code.gs'}) · Tenant terkunci: ${lockedTenantId}${
          json.remote?.hasApiToken ? ' · API_TOKEN aktif di GAS' : ''
        }`
      );
      onNotify(`Tenant "${trimmedName}" (${lockedTenantId}) berhasil diuji & dikunci.`, 'success');

      // Best-effort save _config remotely when admin session is active
      fetch('/api/cloud/save-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: trimmedUrl,
          syncToken: apiTokenDraft.trim() || undefined,
          tenantId: lockedTenantId,
          config: {
            tenantId: lockedTenantId,
            coopName: nextTenant.coopName,
            coopTagline: nextTenant.coopTagline,
            coopAddress: nextTenant.coopAddress,
            ownerEmail: nextTenant.ownerEmail,
            themeColor: nextTenant.themeColor,
            accentColor: nextTenant.accentColor,
          },
        }),
      }).catch(() => {
        // Non-blocking: user can also run initWorkspace right after
      });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menghubungi server untuk ping.', 'error');
    } finally {
      setTestingPing(false);
    }
  };

  const handleInitWorkspace = async () => {
    if (!isAdmin) {
      onNotify('Hanya Admin yang dapat menginisialisasi folder Google Drive.', 'error');
      return;
    }
    const trimmedUrl = (gasUrlDraft || config.url).trim();
    if (!isValidGasWebAppUrl(trimmedUrl)) {
      onNotify('Simpan & uji URL Web App GAS terlebih dahulu.', 'error');
      return;
    }
    const tid =
      tenantIdDraft.trim() && tenantIdDraft.trim() !== 'demo'
        ? sanitizeTenantId(tenantIdDraft)
        : deriveTenantIdFromInput(coopName, ownerEmail);

    setInitLoading(true);
    setLocalMismatch(null);
    try {
      const res = await fetch('/api/cloud/init-workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: trimmedUrl,
          syncToken: apiTokenDraft.trim() || undefined,
          tenantId: tid,
          coopName: coopName.trim() || tenant.coopName,
          coopAddress: coopAddress.trim(),
          ownerEmail: ownerEmail.trim(),
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        errorCode?: string;
        expectedTenantId?: string;
        workspace?: {
          spreadsheetId?: string;
          driveFolderId?: string;
          folders?: Record<string, string>;
        };
      };
      if (!json.ok) {
        if (json.errorCode === 'TENANT_MISMATCH') {
          const msg =
            json.error ||
            `TENANT_MISMATCH: Spreadsheet milik tenant "${json.expectedTenantId}". Operasi dibatalkan.`;
          setLocalMismatch(msg);
          onNotify(msg, 'error');
        } else {
          onNotify(json.error || 'Gagal menginisialisasi folder Drive.', 'error');
        }
        return;
      }
      const ws = json.workspace || {};
      if (ws.folders) setWorkspaceFolders(ws.folders);
      const next: TenantConfig = {
        ...tenant,
        tenantId: tid,
        coopName: coopName.trim() || tenant.coopName,
        coopTagline: coopTagline.trim() || tenant.coopTagline,
        coopAddress: coopAddress.trim(),
        ownerEmail: ownerEmail.trim(),
        logoUrl: logoUrl.trim(),
        themeColor: isValidHexColor(themeColor) ? themeColor : DEFAULT_THEME_COLOR,
        accentColor: isValidHexColor(accentColor) ? accentColor : DEFAULT_ACCENT_COLOR,
        gasWebAppUrl: trimmedUrl,
        spreadsheetId: ws.spreadsheetId || tenant.spreadsheetId,
        driveFolderId: ws.driveFolderId || tenant.driveFolderId,
        apiToken: apiTokenDraft.trim(),
        mode: 'tenant',
        tenantLocked: true,
        activationEmailMasked: maskEmail(ownerEmail.trim()) || tenant.activationEmailMasked,
      };
      await onActivateTenant(next);
      onNotify('Folder Drive (Bukti_GPS, Nota_OCR, Laporan_PDF) & tab Sheets siap digunakan.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menghubungi server.', 'error');
    } finally {
      setInitLoading(false);
    }
  };

  const handleExportProfile = () => {
    const draft: TenantConfig = {
      ...tenant,
      tenantId: sanitizeTenantId(tenantIdDraft || tenant.tenantId),
      ownerEmail: ownerEmail.trim(),
      coopName: coopName.trim() || DEFAULT_DEMO_TENANT.coopName,
      coopTagline: coopTagline.trim() || DEFAULT_DEMO_TENANT.coopTagline,
      coopAddress: coopAddress.trim(),
      logoUrl: isSafeLogoUrl(logoUrl.trim()) ? logoUrl.trim() : '',
      themeColor: isValidHexColor(themeColor) ? themeColor : DEFAULT_THEME_COLOR,
      accentColor: isValidHexColor(accentColor) ? accentColor : DEFAULT_ACCENT_COLOR,
      gasWebAppUrl: isValidGasWebAppUrl(gasUrlDraft.trim()) ? gasUrlDraft.trim() : '',
      apiToken: apiTokenDraft.trim(),
      activationEmailMasked: maskEmail(ownerEmail.trim()),
    };
    const jsonStr = exportTenantProfileJson(draft, includeTokenInExport);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const dlUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = dlUrl;
    a.download = `profil-koperasi-${draft.tenantId || 'demo'}.json`;
    a.click();
    URL.revokeObjectURL(dlUrl);
    onNotify(
      includeTokenInExport
        ? 'JSON profil diekspor beserta token API. Simpan file ini secara privat.'
        : 'JSON profil koperasi diekspor tanpa token API.',
      'success'
    );
  };

  const handleImportProfileFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const raw = await file.text();
      const parsed = importTenantProfileJson(raw);
      if (!parsed.ok) {
        onNotify(parsed.error, 'error');
        return;
      }
      const cfg = parsed.config;
      setOwnerEmail(cfg.ownerEmail);
      setCoopName(cfg.coopName);
      setCoopTagline(cfg.coopTagline);
      setCoopAddress(cfg.coopAddress);
      setTenantIdDraft(cfg.tenantId);
      setLogoUrl(cfg.logoUrl);
      setThemeColor(cfg.themeColor);
      setAccentColor(cfg.accentColor);
      setGasUrlDraft(cfg.gasWebAppUrl);
      setApiTokenDraft(cfg.apiToken);
      if (isAdmin && cfg.gasWebAppUrl) {
        await onSaveUrl(cfg.gasWebAppUrl);
      }
      await onActivateTenant(cfg);
      onClearTenantMismatch?.();
      setLocalMismatch(null);
      onNotify(`Profil koperasi "${cfg.coopName}" (${cfg.tenantId}) berhasil diimpor.`, 'success');
    } catch {
      onNotify('Gagal membaca file JSON profil.', 'error');
    }
  };

  const handleConfirmResetDemo = async () => {
    setConfirmReset(false);
    setLocalMismatch(null);
    setPingSummary(null);
    setWorkspaceFolders(null);
    onClearTenantMismatch?.();
    await onResetToDemo();
    onNotify('Aplikasi berhasil direset ke mode Demo netral ("KDKMP Digital").', 'info');
  };

  const handleSaveMartLinkClick = async () => {
    if (!isAdmin) return;
    const trimmed = martUrlDraft.trim();
    if (trimmed && !isSafeHttpUrl(trimmed)) {
      onNotify('URL aplikasi KDKMP Mart wajib diawali https:// atau http://', 'error');
      return;
    }
    setSavingMartLink(true);
    try {
      await onSaveMartLink?.(trimmed);
    } finally {
      setSavingMartLink(false);
    }
  };

  const handleTestCatalog = async () => {
    if (!activeGasUrl) {
      onNotify('Isi URL Web App Google Apps Script terlebih dahulu untuk menguji endpoint getCatalog.', 'warning');
      return;
    }
    setTestingCatalog(true);
    setCatalogTestSummary(null);
    try {
      const res = await testPublicCatalogEndpoint({
        url: activeGasUrl,
        tenantId: tenant.tenantId,
      });
      if (!res.ok) {
        onNotify(res.error || 'Tes endpoint getCatalog gagal.', 'error');
        return;
      }
      const msg = `Endpoint getCatalog aktif (${res.itemCount} produk tayang${
        res.cached ? ' · CacheService 10 menit aktif' : ''
      }${res.tenantId ? ` · Tenant: ${res.tenantId}` : ''})`;
      setCatalogTestSummary(msg);
      onNotify(msg, 'success');
    } finally {
      setTestingCatalog(false);
    }
  };

  const buildSafeMartConfigPacket = () => ({
    bridgeVersion: '1.0',
    tenantId: tenant.tenantId,
    coopName: tenant.coopName,
    coopTagline: tenant.coopTagline,
    coopAddress: tenant.coopAddress,
    themeColor: tenant.themeColor,
    accentColor: tenant.accentColor,
    gasWebAppUrl: activeGasUrl || '',
    bridgeBaseUrl: originUrl,
    endpoints: {
      bridgeInfo: originUrl ? `${originUrl}/api/public/info` : '/api/public/info',
      bridgeCatalog: originUrl ? `${originUrl}/api/public/catalog` : '/api/public/catalog',
      bridgeCreateOrder: originUrl ? `${originUrl}/api/public/order` : '/api/public/order',
      gasPing: activeGasUrl ? `${activeGasUrl}?action=ping` : '',
      gasGetCatalog: activeGasUrl ? `${activeGasUrl}?action=getCatalog` : '',
      gasCreateOrder: activeGasUrl || '',
    },
  });

  const handleCopyMartJson = async () => {
    const packet = JSON.stringify(buildSafeMartConfigPacket(), null, 2);
    const ok = await copyToClipboard(packet);
    onNotify(
      ok
        ? 'Paket konfigurasi JSON KDKMP Mart (aman tanpa token admin) berhasil disalin.'
        : 'Gagal menyalin konfigurasi JSON.',
      ok ? 'success' : 'error'
    );
  };

  const handleCopyMartPrompt = async () => {
    const cfg = buildSafeMartConfigPacket();
    const promptText = [
      `Hubungkan aplikasi KDKMP Mart ini ke aplikasi Internal KDKMP ("${cfg.coopName}", tenantId: "${cfg.tenantId}"):`,
      '',
      '1. Mode Direct Bridge (Server Internal KDKMP):',
      `   - Info Toko: GET ${cfg.endpoints.bridgeInfo}`,
      `   - Katalog Publik: GET ${cfg.endpoints.bridgeCatalog}`,
      `   - Stream Stok Ready Realtime (SSE): GET ${cfg.endpoints.bridgeCatalog.replace(/\/catalog$/, '/stream')}`,
      `   - Kirim Pesanan Checkout: POST ${cfg.endpoints.bridgeCreateOrder} (body JSON: { tenantId: "${cfg.tenantId}", customerName, customerPhone, customerAddress, paymentMethod, deliveryMode, distanceKm, deliveryFee, notes, items: [{ productId, sku, name, qty, price }] })`,
      '',
      cfg.gasWebAppUrl
        ? [
            '2. Mode Google Sheets Gatekeeper (Code.gs v10.3 — 1 Spreadsheet untuk Internal + Mart):',
            `   - GAS Web App URL: ${cfg.gasWebAppUrl}`,
            `   - Ping & Profil: GET ${cfg.endpoints.gasPing}`,
            `   - Katalog Publik (cache 10 menit, filter status_tampil !== 'ARSIP'): GET ${cfg.endpoints.gasGetCatalog}`,
            `   - Kirim Order ke tab Order_Marketplace: POST ${cfg.gasWebAppUrl} dengan body JSON { action: "createOrder", tenantId: "${cfg.tenantId}", customerName, customerPhone, customerAddress, paymentMethod, deliveryMode, distanceKm, deliveryFee, notes, items } (tanpa API_TOKEN admin).`,
          ].join('\n')
        : '2. Gunakan juga dukungan opsional Google Apps Script URL (?action=getCatalog & POST action=createOrder) jika diisi di pengaturan KDKMP Mart.',
      '',
      '3. Terima query param auto-connect ?bridge=...&tenant=...&gas=... saat aplikasi KDKMP Mart dibuka dan simpan ke konfigurasi lokal KDKMP Mart.',
      '4. Tampilkan nama koperasi, warna tema (' +
        cfg.themeColor +
        ' / ' +
        cfg.accentColor +
        '), daftar produk beserta stok live, dan halaman checkout yang mengembalikan nomor order_id.',
    ].join('\n');

    const ok = await copyToClipboard(promptText);
    onNotify(
      ok
        ? 'Prompt integrasi siap-tempel untuk aplikasi KDKMP Mart berhasil disalin.'
        : 'Gagal menyalin prompt integrasi.',
      ok ? 'success' : 'error'
    );
  };

  return (
    <Modal
      open={open}
      title="Sinkronisasi Cloud & Integrasi KDKMP Mart"
      onClose={onClose}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        {/* Sub-tab header */}
        <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setActiveTab('sync')}
            className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition-colors ${
              activeTab === 'sync'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CloudUpload className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Sinkronisasi</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('mart')}
            className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition-colors ${
              activeTab === 'mart'
                ? 'bg-white text-emerald-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Store className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">KDKMP Mart</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('activation')}
            className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition-colors ${
              activeTab === 'activation'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Aktivasi Tenant</span>
          </button>
        </div>

        {/* Global TENANT_MISMATCH blocker alert */}
        {effectiveMismatch && (
          <div className="flex items-start gap-2.5 rounded-xl border border-red-300 bg-red-50 p-3.5 text-xs text-red-950">
            <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <p className="font-extrabold">TENANT_MISMATCH — Auto-Merge &amp; Outbox Diblokir</p>
              <p className="leading-relaxed text-red-900">{effectiveMismatch}</p>
              <p className="text-[11px] text-red-800">
                Demi mencegah pencampuran data antar koperasi, antrean kirim otomatis dan penggabungan data dihentikan. Periksa URL Web App GAS atau gunakan tombol <strong>Ganti Koperasi / Reset ke Demo</strong> pada tab Aktivasi.
              </p>
            </div>
          </div>
        )}

        {activeTab === 'sync' ? (
          <div className="space-y-4">
            {/* Status Koneksi Akun Pusat */}
            <div
              className={`flex items-start gap-3 rounded-xl border p-3.5 text-xs leading-relaxed ${
                isConnected
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                  : 'border-amber-200 bg-amber-50 text-amber-950'
              }`}
            >
              {isConnected ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
              ) : (
                <Lock className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
              )}
              <div className="space-y-1 min-w-0">
                <p className="font-bold">
                  {isConnected
                    ? `Terhubung: ${tenant.coopName} (${tenant.tenantId})`
                    : 'Akun Pusat Google Drive & Spreadsheet Belum Diatur'}
                </p>
                <p className={isConnected ? 'text-emerald-900' : 'text-amber-900'}>
                  {isConnected
                    ? centralSource === 'env'
                      ? 'Seluruh pengguna & perangkat otomatis menyinkronkan data dan foto ke akun pusat dari pengaturan server.'
                      : 'Seluruh pengguna & perangkat otomatis menyinkronkan data dan foto ke satu Google Sheets gatekeeper milik koperasi ini.'
                    : isAdmin
                      ? 'Buka tab Aktivasi & Lisensi Koperasi atau masukkan URL Web App Google Apps Script di bawah ini.'
                      : 'Minta Admin mengatur koneksi Google Drive & Spreadsheet pusat satu kali. Setelah itu Anda cukup menekan Kirim Data.'}
                </p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[11px] font-semibold">
                  <span>Mode: {tenant.mode === 'tenant' ? 'Koperasi Aktif' : 'Demo'}</span>
                  <span>•</span>
                  <span>{tenant.tenantLocked ? 'Tenant Terkunci' : 'Belum Dikunci'}</span>
                  {tenant.activationEmailMasked && (
                    <>
                      <span>•</span>
                      <span>Lisensi: {tenant.activationEmailMasked}</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Ringkasan Antrean */}
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
                <span className="text-[11px] text-slate-500 block">Antrean outbox tenant ini</span>
                <strong className="text-sm font-extrabold tabular-nums text-slate-900">
                  {pendingCount} item
                </strong>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
                <span className="text-[11px] text-slate-500 block">Sinkron terakhir perangkat ini</span>
                <strong className="text-xs font-bold text-slate-900">
                  {formatDateTimeID(config.lastSync)}
                </strong>
              </div>
            </div>

            {/* Aksi Sinkron Satu Klik */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={syncing || !isConnected || Boolean(effectiveMismatch)}
                onClick={() => void onSyncNow(isAdmin ? url.trim() : '', syncToken.trim())}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-45"
              >
                <CloudUpload className="w-4 h-4" />
                {syncing ? 'Mengirim ke Akun Pusat...' : 'Kirim Data ke Akun Pusat'}
              </button>
              <button
                type="button"
                disabled={pulling || !isConnected || Boolean(effectiveMismatch)}
                onClick={() => void onPullLive(isAdmin ? url.trim() : '', syncToken.trim())}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-45"
              >
                <RefreshCw className={`w-4 h-4 ${pulling ? 'animate-spin' : ''}`} />
                {pulling ? 'Menarik Data Pusat...' : 'Tarik Data Live dari Sheets'}
              </button>
            </div>

            {isAdmin && onOpenLegacyImport && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenLegacyImport();
                }}
                className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-950 hover:bg-amber-100 transition-colors"
              >
                <Sparkles className="w-4 h-4 text-emerald-700" />
                Import Data Lama (Excel / CSV / Gambar) dengan AI
              </button>
            )}

            {/* Pengaturan URL Cepat (Admin) */}
            {isAdmin ? (
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-700" />
                    <h4 className="text-xs font-bold text-slate-900">
                      Koneksi Cepat Google Apps Script (Khusus Admin)
                    </h4>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('activation')}
                    className="text-[11px] font-bold text-emerald-700 hover:underline"
                  >
                    Buka Wizard Aktivasi →
                  </button>
                </div>

                <div className="space-y-2.5">
                  <div>
                    <label htmlFor="gas-url-input" className="block text-xs font-semibold text-slate-700 mb-1">
                      URL Web App Google Apps Script (/exec)
                    </label>
                    <input
                      id="gas-url-input"
                      type="url"
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                      placeholder="https://script.google.com/macros/s/.../exec"
                      className="w-full min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-200 focus:border-emerald-700"
                    />
                  </div>

                  {!hasServerToken && (
                    <div>
                      <label htmlFor="gas-token-input" className="block text-xs font-semibold text-slate-700 mb-1">
                        Token API / Sync Token (opsional)
                      </label>
                      <input
                        id="gas-token-input"
                        type="password"
                        value={syncToken}
                        onChange={(e) => setSyncToken(e.target.value)}
                        placeholder="Kosongkan jika API_TOKEN tidak disetel di Script Properties"
                        autoComplete="off"
                        className="w-full min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-200 focus:border-emerald-700"
                      />
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={savingUrl}
                      onClick={() => void handleSave()}
                      className="min-h-[38px] rounded-lg bg-emerald-700 px-4 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      {savingUrl ? 'Menyimpan...' : 'Simpan URL'}
                    </button>
                    {isConnected && (
                      <button
                        type="button"
                        disabled={savingUrl}
                        onClick={() => void handleClear()}
                        className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Lepas Koneksi
                      </button>
                    )}
                  </div>
                </div>

                {/* Akses Cepat Code.gs */}
                <div className="pt-2.5 border-t border-slate-100 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-700">
                      Script Backend Google Apps Script (Code.gs v10.3)
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleCopyCode()}
                        className="min-h-[32px] inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Salin Code.gs
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadCode}
                        className="min-h-[32px] inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Unduh Code.gs
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowCode((v) => !v)}
                        className="min-h-[32px] inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        {showCode ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        {showCode ? 'Tutup Kode' : 'Lihat Code.gs'}
                      </button>
                      <a
                        href="/code.gs"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[32px] inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Buka Raw
                      </a>
                    </div>
                  </div>
                  {showCode && (
                    <textarea
                      readOnly
                      rows={12}
                      value={masterCodeGs}
                      onFocus={(e) => e.target.select()}
                      className="w-full rounded-xl border border-slate-200 bg-slate-900 p-3 font-mono text-[10px] leading-relaxed text-emerald-300"
                    />
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex items-center gap-2 text-xs text-slate-600">
                <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span>
                  Koneksi akun pusat Google Drive &amp; Spreadsheet dikelola oleh <strong>Admin</strong>. Data perangkat ini terisolasi aman pada tenant <strong>{tenant.tenantId}</strong>.
                </span>
              </div>
            )}
          </div>
        ) : activeTab === 'mart' ? (
          <div className="space-y-4">
            {/* Status Integrasi KDKMP Mart */}
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <Store className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-emerald-950">
                      Integrasi 2 Aplikasi: Internal KDKMP ⇄ KDKMP Mart
                    </p>
                    <p className="text-emerald-900 leading-relaxed mt-0.5">
                      Etalase publik <strong>KDKMP Mart</strong> terhubung otomatis melalui <strong>Server Bridge</strong> aplikasi ini sekaligus berbagi Google Sheets (tab <span className="font-mono">Katalog_Publik</span> &amp; <span className="font-mono">Order_Marketplace</span>) melalui gatekeeper <span className="font-mono">Code.gs</span>.
                    </p>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1">
                <div className="rounded-lg border border-emerald-200/80 bg-white px-2.5 py-2">
                  <span className="text-[10px] text-slate-500 block">Produk Tayang</span>
                  <strong className="text-xs font-extrabold text-slate-900 tabular-nums">
                    {publishedProductCount} / {productCount} SKU
                  </strong>
                </div>
                <div className="rounded-lg border border-emerald-200/80 bg-white px-2.5 py-2">
                  <span className="text-[10px] text-slate-500 block">Pesanan Masuk</span>
                  <strong className="text-xs font-extrabold text-slate-900 tabular-nums">
                    {martOrderCount} order
                  </strong>
                </div>
                <div className="rounded-lg border border-emerald-200/80 bg-white px-2.5 py-2">
                  <span className="text-[10px] text-slate-500 block">Mode Koneksi</span>
                  <strong className="text-xs font-extrabold text-emerald-800">
                    {isConnected ? 'Bridge + Sheets' : 'Server Bridge'}
                  </strong>
                </div>
              </div>
            </div>

            {/* Tautan URL Aplikasi KDKMP Mart */}
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="mart-app-url-input" className="font-bold text-slate-900 flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-emerald-700" />
                  URL Aplikasi KDKMP Mart (di akun AI Studio Anda)
                </label>
              </div>
              <input
                id="mart-app-url-input"
                type="url"
                disabled={!isAdmin}
                value={martUrlDraft}
                onChange={(e) => setMartUrlDraft(e.target.value)}
                placeholder="https://... (URL preview atau domain publik KDKMP Mart)"
                className="w-full min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 disabled:bg-slate-50"
              />
              <div className="flex flex-wrap items-center gap-2">
                {isAdmin && (
                  <button
                    type="button"
                    disabled={savingMartLink}
                    onClick={() => void handleSaveMartLinkClick()}
                    className="min-h-[36px] rounded-lg bg-emerald-700 px-3.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    {savingMartLink ? 'Menyimpan...' : 'Simpan Tautan Mart'}
                  </button>
                )}
                {safeMartUrl && (
                  <>
                    <a
                      href={safeMartUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-800 hover:bg-slate-100"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Buka KDKMP Mart
                    </a>
                    <a
                      href={autoConnectMartUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Buka KDKMP Mart (Auto-Connect)
                    </a>
                  </>
                )}
              </div>
            </div>

            {/* Aksi Sinkron Katalog & Pesanan */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                disabled={!isAdmin || publishingCatalog || !isConnected || Boolean(effectiveMismatch)}
                onClick={() => void onPublishCatalog?.()}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-45"
              >
                <CloudUpload className="w-3.5 h-3.5 shrink-0" />
                {publishingCatalog ? 'Mempublikasikan...' : 'Sinkron Katalog_Publik'}
              </button>
              <button
                type="button"
                disabled={testingCatalog || !isConnected}
                onClick={() => void handleTestCatalog()}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-45"
              >
                <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${testingCatalog ? 'animate-spin' : ''}`} />
                {testingCatalog ? 'Menguji...' : 'Tes getCatalog'}
              </button>
              <button
                type="button"
                onClick={() => {
                  void onRefreshMarketplaceOrders?.();
                  onOpenMarketplaceOrders?.();
                }}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
              >
                <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                Tarik Pesanan Mart
              </button>
            </div>

            {catalogTestSummary && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-900 flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
                <span>{catalogTestSummary}</span>
              </div>
            )}

            {/* Paket Konfigurasi & Prompt untuk App KDKMP Mart */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5 text-xs">
              <p className="font-bold text-slate-900">
                Hubungkan Aplikasi KDKMP Mart (Salin ke App KDKMP Mart Anda)
              </p>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Paket konfigurasi di bawah ini hanya berisi endpoint publik (<span className="font-mono">/api/public/*</span> &amp; URL Web App GAS publik) tanpa menyertakan Token API Admin ataupun data rahasia koperasi.
              </p>
              <div className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-1 font-mono text-[10px] text-slate-700 break-all">
                <div>Bridge Catalog: {originUrl ? `${originUrl}/api/public/catalog` : '/api/public/catalog'}</div>
                <div>Bridge Order: {originUrl ? `${originUrl}/api/public/order` : '/api/public/order'}</div>
                {activeGasUrl && <div>GAS Gatekeeper: {activeGasUrl}</div>}
                <div>Tenant ID: {tenant.tenantId}</div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyMartJson()}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-100"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Salin Konfigurasi JSON
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyMartPrompt()}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Salin Prompt Setup KDKMP Mart
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Identitas Tenant Saat Ini */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                {logoUrl && isSafeLogoUrl(logoUrl) ? (
                  <img
                    src={logoUrl}
                    alt="Logo Koperasi"
                    className="w-9 h-9 rounded-lg object-cover border border-slate-200 bg-white shrink-0"
                  />
                ) : (
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center text-white font-extrabold text-xs shrink-0"
                    style={{ backgroundColor: isValidHexColor(themeColor) ? themeColor : DEFAULT_THEME_COLOR }}
                  >
                    <Building2 className="w-4 h-4" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="font-bold text-slate-900 truncate">{coopName || DEFAULT_DEMO_TENANT.coopName}</p>
                  <p className="text-[11px] text-slate-500 font-mono">
                    ID: {tenant.tenantId} · {tenant.mode === 'tenant' ? 'Tenant Aktif' : 'Mode Demo'}
                    {tenant.tenantLocked ? ' · Terkunci' : ''}
                  </p>
                </div>
              </div>
              {tenant.activationEmailMasked && (
                <span className="text-[10px] font-bold rounded border border-emerald-200 bg-emerald-50 text-emerald-800 px-2 py-0.5">
                  {tenant.activationEmailMasked}
                </span>
              )}
            </div>

            {!isAdmin && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                Masuk sebagai <strong>Admin</strong> untuk mengubah identitas koperasi, mengunci tenant, atau menginisialisasi folder Google Drive.
              </div>
            )}

            {/* Form Aktivasi */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Email Admin / Pembeli</label>
                <input
                  type="email"
                  disabled={!isAdmin}
                  value={ownerEmail}
                  onChange={(e) => setOwnerEmail(e.target.value)}
                  placeholder="admin@koperasi.id"
                  className="w-full min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nama Koperasi</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={coopName}
                  onChange={(e) => {
                    const next = e.target.value;
                    setCoopName(next);
                    if (!tenant.tenantLocked) {
                      setTenantIdDraft(deriveTenantIdFromInput(next, ownerEmail));
                    }
                  }}
                  placeholder="Contoh: KDKMP Maju Jaya"
                  className="w-full min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Tagline Singkat</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={coopTagline}
                  onChange={(e) => setCoopTagline(e.target.value)}
                  placeholder="Sistem Operasional Terpadu Koperasi"
                  className="w-full min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Tenant ID {tenant.tenantLocked ? '(Terkunci)' : '(Otomatis)'}
                </label>
                <input
                  type="text"
                  disabled={!isAdmin || tenant.tenantLocked}
                  value={tenantIdDraft}
                  onChange={(e) => setTenantIdDraft(e.target.value)}
                  placeholder="koperasi-maju-jaya"
                  className="w-full min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 disabled:bg-slate-50"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Alamat Koperasi</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={coopAddress}
                  onChange={(e) => setCoopAddress(e.target.value)}
                  placeholder="Contoh: Jl. Desa Makmur No. 10, Kecamatan, Kabupaten"
                  className="w-full min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 disabled:bg-slate-50"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">URL Web App Google Apps Script (/exec)</label>
                <input
                  type="url"
                  disabled={!isAdmin}
                  value={gasUrlDraft}
                  onChange={(e) => setGasUrlDraft(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="w-full min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Token API (Opsional)</label>
                <input
                  type="password"
                  disabled={!isAdmin}
                  autoComplete="off"
                  value={apiTokenDraft}
                  onChange={(e) => setApiTokenDraft(e.target.value)}
                  placeholder="Harus sama dengan Script Properties API_TOKEN"
                  className="w-full min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Logo URL atau Unggah</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={logoUrl.startsWith('data:') ? 'Gambar logo diunggah (PNG)' : logoUrl}
                    onChange={(e) => setLogoUrl(e.target.value)}
                    placeholder="https://.../logo.png"
                    className="flex-1 min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 disabled:bg-slate-50"
                  />
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => void handleLogoUpload(e)}
                  />
                  <button
                    type="button"
                    disabled={!isAdmin}
                    onClick={() => logoInputRef.current?.click()}
                    className="min-h-[38px] shrink-0 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-45"
                    title="Unggah Logo"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Warna Utama Tema</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    disabled={!isAdmin}
                    value={isValidHexColor(themeColor) ? themeColor : DEFAULT_THEME_COLOR}
                    onChange={(e) => setThemeColor(e.target.value)}
                    className="w-9 h-9 rounded border border-slate-200 cursor-pointer disabled:opacity-50"
                  />
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={themeColor}
                    onChange={(e) => setThemeColor(e.target.value)}
                    className="flex-1 min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 disabled:bg-slate-50"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Warna Aksen</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    disabled={!isAdmin}
                    value={isValidHexColor(accentColor) ? accentColor : DEFAULT_ACCENT_COLOR}
                    onChange={(e) => setAccentColor(e.target.value)}
                    className="w-9 h-9 rounded border border-slate-200 cursor-pointer disabled:opacity-50"
                  />
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={accentColor}
                    onChange={(e) => setAccentColor(e.target.value)}
                    className="flex-1 min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 disabled:bg-slate-50"
                  />
                </div>
              </div>
            </div>

            {pingSummary && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-900 flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
                <span>{pingSummary}</span>
              </div>
            )}

            {workspaceFolders && (
              <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] text-sky-900 space-y-0.5">
                <p className="font-bold">Struktur Folder Drive Aktif:</p>
                <p className="font-mono text-[10px]">
                  Bukti_GPS: {workspaceFolders.Bukti_GPS || '-'} · Nota_OCR: {workspaceFolders.Nota_OCR || '-'} · Laporan_PDF: {workspaceFolders.Laporan_PDF || '-'}
                </p>
              </div>
            )}

            {/* Tombol Utama Aktivasi */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!isAdmin || testingPing}
                onClick={() => void handleTestAndLockTenant()}
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-45"
              >
                <ShieldCheck className="w-4 h-4" />
                {testingPing ? 'Menguji Ping...' : 'Tes & Kunci Tenant (ping)'}
              </button>
              <button
                type="button"
                disabled={!isAdmin || initLoading}
                onClick={() => void handleInitWorkspace()}
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-45"
              >
                <FolderPlus className="w-4 h-4" />
                {initLoading ? 'Menyiapkan Drive...' : 'Inisialisasi Folder Drive (initWorkspace)'}
              </button>
            </div>

            {/* Aksi Code.gs & Profil JSON */}
            <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyCode()}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Salin Code.gs
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCode}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Unduh Code.gs
                </button>
                <button
                  type="button"
                  onClick={() => setShowCode((v) => !v)}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  {showCode ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  {showCode ? 'Tutup Kode' : 'Lihat Code.gs'}
                </button>
                <a
                  href="/code.gs"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Buka Raw Code.gs
                </a>
                <button
                  type="button"
                  onClick={handleExportProfile}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Ekspor JSON Profil
                </button>
                <input
                  ref={jsonInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => void handleImportProfileFile(e)}
                />
                <button
                  type="button"
                  disabled={!isAdmin}
                  onClick={() => jsonInputRef.current?.click()}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Impor JSON Profil
                </button>
              </div>

              <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeTokenInExport}
                  onChange={(e) => setIncludeTokenInExport(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Sertakan Token API saat ekspor JSON profil (khusus cadangan privat Admin)
              </label>

              {showCode && (
                <textarea
                  readOnly
                  rows={14}
                  value={masterCodeGs}
                  onFocus={(e) => e.target.select()}
                  className="w-full rounded-xl border border-slate-200 bg-slate-900 p-3 font-mono text-[10px] leading-relaxed text-emerald-300"
                />
              )}

              <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-600 leading-relaxed space-y-1">
                <p className="font-bold text-slate-800">Urutan aktivasi 1 Google Sheets untuk 2 Aplikasi:</p>
                <ol className="list-decimal list-inside space-y-0.5">
                  <li>Klik <strong>Salin Code.gs</strong> lalu tempel ke <strong>Extensions → Apps Script</strong> di Google Sheets koperasi Anda.</li>
                  <li>Opsional: tambahkan Script Properties <code className="font-mono">API_TOKEN</code> untuk proteksi aksi admin/internal.</li>
                  <li>Deploy sebagai <strong>Web App</strong> (Execute as: <strong>Me</strong>, Who has access: <strong>Anyone</strong>) dan tempel URL <code className="font-mono">/exec</code> di atas.</li>
                  <li>Klik <strong>Tes &amp; Kunci Tenant (ping)</strong> lalu <strong>Inisialisasi Folder Drive (initWorkspace)</strong>. Tab <code className="font-mono">_config</code>, <code className="font-mono">Katalog_Publik</code>, dan <code className="font-mono">Order_Marketplace</code> otomatis terbuat.</li>
                </ol>
              </div>
            </div>

            {/* Reset / Ganti Koperasi */}
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
              {!confirmReset ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-amber-950">
                    Ingin pindah ke koperasi lain atau kembali ke data contoh?
                  </p>
                  <button
                    type="button"
                    disabled={!isAdmin}
                    onClick={() => setConfirmReset(true)}
                    className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-45"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Ganti Koperasi / Reset ke Demo
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-red-900">
                    Konfirmasi Reset ke Mode Demo ("KDKMP Digital")? Data lokal tenant aktif akan dibersihkan dari memori dan sesi dialihkan ke workspace Demo terisolasi.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleConfirmResetDemo()}
                      className="min-h-[34px] rounded-lg bg-red-700 px-3 text-xs font-bold text-white hover:bg-red-800"
                    >
                      Ya, Reset ke Demo
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="min-h-[34px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Batal
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
