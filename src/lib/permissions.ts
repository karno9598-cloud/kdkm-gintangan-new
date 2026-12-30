import type { Role, TabId } from '../types';

export const PORTAL_POSITIONS = [
  'Manager',
  'Assistant Manager',
  'Pramuniaga',
  'Kasir',
  'Driver',
] as const;

export type PortalPosition = (typeof PORTAL_POSITIONS)[number];

export interface PositionPermissions {
  positionLabel: string;
  allowedTabs: TabId[];
  isAdmin: boolean;
  isReadOnly: boolean;
  isPendingAdminAuth: boolean;
  canOpenShiftOnLogin: boolean;
  canUseShiftQuickActions: boolean;
  canViewUserActivityHistory: boolean;
  canViewAuditTrail: boolean;
  canUseAdminTools: boolean;
  canDeleteArchive: boolean;
  summaryTitle: string;
  summaryMenus: string[];
  summaryNote: string;
}

const ALL_TABS: TabId[] = [
  'dashboard',
  'pos',
  'subsidi',
  'absensi',
  'simpan-pinjam',
  'gudang',
  'sarpras',
  'kendaraan',
  'open-shift',
  'close-shift',
  'keuangan',
  'laporan',
];

const KASIR_TABS: TabId[] = ['dashboard', 'open-shift', 'close-shift', 'pos', 'subsidi', 'absensi'];
const PRAMUNIAGA_TABS: TabId[] = [
  'dashboard',
  'open-shift',
  'close-shift',
  'pos',
  'subsidi',
  'gudang',
  'absensi',
];
const DRIVER_TABS: TabId[] = [
  'dashboard',
  'open-shift',
  'close-shift',
  'gudang',
  'sarpras',
  'kendaraan',
  'absensi',
];
const PENGAWAS_TABS: TabId[] = [
  'dashboard',
  'pos',
  'subsidi',
  'simpan-pinjam',
  'gudang',
  'sarpras',
  'kendaraan',
  'absensi',
  'keuangan',
  'laporan',
];

export function normalizePortalPosition(raw?: string | null): PortalPosition {
  const val = (raw || '').trim();
  const lower = val.toLowerCase();
  if (lower.includes('assistant') || lower.includes('asisten')) return 'Assistant Manager';
  if (lower.includes('manager') || lower.includes('admin') || lower.includes('pengurus')) {
    return 'Manager';
  }
  if (lower.includes('pramuniaga') || lower.includes('staf') || lower.includes('operasional')) {
    return 'Pramuniaga';
  }
  if (lower.includes('driver') || lower.includes('supir') || lower.includes('sopir')) {
    return 'Driver';
  }
  return 'Kasir';
}

export function getPositionSummary(positionRaw?: string | null): {
  title: string;
  menus: string[];
  note: string;
  canOpenShiftOnLogin: boolean;
} {
  const pos = normalizePortalPosition(positionRaw);
  switch (pos) {
    case 'Manager':
      return {
        title: 'Manager (Admin / Akses Penuh)',
        menus: [
          'Semua Menu & Submenu Operasional + Armada',
          'Log Absensi Otomatis & Riwayat Login Portal',
          'Atur Karyawan, Jadwal Shift & Kuota Libur',
          'History Aktivitas User, Cloud Sync & Ekspor',
        ],
        note: 'Setara Admin penuh. Memerlukan verifikasi username & password Admin saat login untuk memantau absensi portal, aktivitas user, dan mengatur jadwal.',
        canOpenShiftOnLogin: true,
      };
    case 'Assistant Manager':
      return {
        title: 'Assistant Manager (Operasional Lengkap)',
        menus: [
          'POS, Subsidi & Open/Close Shift',
          'Simpan Pinjam, Gudang (FEFO), Sarpras & Kendaraan',
          'Buku Kas (3 Pos), Arsip Laporan & Jadwal Shift',
          'Tanpa Log Absensi/Login & Pengaturan Admin',
        ],
        note: 'Merangkap seluruh menu operasional koperasi dan armada tanpa hak akses Admin maupun pantauan absensi/login karyawan lain.',
        canOpenShiftOnLogin: true,
      };
    case 'Pramuniaga':
      return {
        title: 'Pramuniaga (Kasir + Gudang Barang)',
        menus: [
          'Dashboard Ringkas Shift, POS & Gudang',
          'Open Shift, Close Shift (OCR) & Sistem POS',
          'Distribusi Subsidi (OCR KTP & KK)',
          'Gudang (FEFO), Jadwal Shift & Request Admin',
        ],
        note: 'Mencakup seluruh tugas kasir sekaligus pengelolaan keluar-masuk serta opname barang di gudang.',
        canOpenShiftOnLogin: true,
      };
    case 'Kasir':
      return {
        title: 'Kasir (Transaksi, Shift & Subsidi)',
        menus: [
          'Dashboard Ringkas Shift, POS & Subsidi',
          'Open Shift & Close Shift (OCR)',
          'Sistem POS (Kasir) & Distribusi Subsidi',
          'Jadwal Shift & Request Admin',
        ],
        note: 'Fokus layanan kasir harian, buka/tutup shift, penjualan POS, serta penyaluran barang bersubsidi.',
        canOpenShiftOnLogin: true,
      };
    case 'Driver':
      return {
        title: 'Driver (Shift, Gudang, Sarpras & Kendaraan)',
        menus: [
          'Dashboard Stok, Shift, Sarpras & Armada',
          'Open Shift & Close Shift (OCR)',
          'Kendaraan, Perawatan & Konsumsi BBM',
          'Gudang (FEFO), Sarana Prasarana & Jadwal',
        ],
        note: 'Mencakup absensi masuk/pulang, buka/tutup shift saat login maupun dari menu, gudang barang, sarpras, pencatatan kendaraan, servis berkala, dan konsumsi BBM.',
        canOpenShiftOnLogin: true,
      };
  }
}

export function getPositionPermissions(
  positionRaw: string | null | undefined,
  role: Role,
  isAdminAuthenticated: boolean
): PositionPermissions {
  const pos = normalizePortalPosition(positionRaw);
  const summary = getPositionSummary(pos);

  if (isAdminAuthenticated) {
    return {
      positionLabel: pos === 'Manager' ? 'Manager (Admin)' : `${pos} (Mode Admin)`,
      allowedTabs: ALL_TABS,
      isAdmin: true,
      isReadOnly: false,
      isPendingAdminAuth: false,
      canOpenShiftOnLogin: true,
      canUseShiftQuickActions: true,
      canViewUserActivityHistory: true,
      canViewAuditTrail: true,
      canUseAdminTools: true,
      canDeleteArchive: true,
      summaryTitle: summary.title,
      summaryMenus: summary.menus,
      summaryNote: summary.note,
    };
  }

  if (role === 'pengawas') {
    return {
      positionLabel: 'Pengawas (Read-Only)',
      allowedTabs: PENGAWAS_TABS,
      isAdmin: false,
      isReadOnly: true,
      isPendingAdminAuth: false,
      canOpenShiftOnLogin: false,
      canUseShiftQuickActions: false,
      canViewUserActivityHistory: false,
      canViewAuditTrail: false,
      canUseAdminTools: false,
      canDeleteArchive: false,
      summaryTitle: summary.title,
      summaryMenus: summary.menus,
      summaryNote: summary.note,
    };
  }

  switch (pos) {
    case 'Manager':
      return {
        positionLabel: 'Manager (Belum Verifikasi Admin)',
        allowedTabs: ALL_TABS,
        isAdmin: false,
        isReadOnly: false,
        isPendingAdminAuth: true,
        canOpenShiftOnLogin: true,
        canUseShiftQuickActions: true,
        canViewUserActivityHistory: false,
        canViewAuditTrail: false,
        canUseAdminTools: false,
        canDeleteArchive: false,
        summaryTitle: summary.title,
        summaryMenus: summary.menus,
        summaryNote: summary.note,
      };
    case 'Assistant Manager':
      return {
        positionLabel: 'Assistant Manager',
        allowedTabs: ALL_TABS,
        isAdmin: false,
        isReadOnly: false,
        isPendingAdminAuth: false,
        canOpenShiftOnLogin: true,
        canUseShiftQuickActions: true,
        canViewUserActivityHistory: false,
        canViewAuditTrail: false,
        canUseAdminTools: false,
        canDeleteArchive: false,
        summaryTitle: summary.title,
        summaryMenus: summary.menus,
        summaryNote: summary.note,
      };
    case 'Pramuniaga':
      return {
        positionLabel: 'Pramuniaga',
        allowedTabs: PRAMUNIAGA_TABS,
        isAdmin: false,
        isReadOnly: false,
        isPendingAdminAuth: false,
        canOpenShiftOnLogin: true,
        canUseShiftQuickActions: true,
        canViewUserActivityHistory: false,
        canViewAuditTrail: false,
        canUseAdminTools: false,
        canDeleteArchive: false,
        summaryTitle: summary.title,
        summaryMenus: summary.menus,
        summaryNote: summary.note,
      };
    case 'Kasir':
      return {
        positionLabel: 'Kasir',
        allowedTabs: KASIR_TABS,
        isAdmin: false,
        isReadOnly: false,
        isPendingAdminAuth: false,
        canOpenShiftOnLogin: true,
        canUseShiftQuickActions: true,
        canViewUserActivityHistory: false,
        canViewAuditTrail: false,
        canUseAdminTools: false,
        canDeleteArchive: false,
        summaryTitle: summary.title,
        summaryMenus: summary.menus,
        summaryNote: summary.note,
      };
    case 'Driver':
      return {
        positionLabel: 'Driver',
        allowedTabs: DRIVER_TABS,
        isAdmin: false,
        isReadOnly: false,
        isPendingAdminAuth: false,
        canOpenShiftOnLogin: true,
        canUseShiftQuickActions: true,
        canViewUserActivityHistory: false,
        canViewAuditTrail: false,
        canUseAdminTools: false,
        canDeleteArchive: false,
        summaryTitle: summary.title,
        summaryMenus: summary.menus,
        summaryNote: summary.note,
      };
  }
}

