import type { AppState } from '../types';
import { DEFAULT_WA_CC_TAGS } from './whatsappReport';
import { normalizeScheduleShift } from './schedule';

export function createDefaultState(): AppState {
  return {
    cashBooks: {
      retail: 1250000,
      simpin: 3400000,
      subsidi: 450000,
    },
    products: [
      {
        id: 'P001',
        sku: 'BRS-SPHP-5',
        name: 'Beras SPHP 5kg',
        category: 'Subsidi',
        buyPrice: 56000,
        sellPrice: 62500,
        stock: 45,
        inTransit: 20,
        minStock: 15,
        unit: 'Sak',
        batch: 'LOT-BRS-2612',
        expDate: '2027-06-30',
        syncStatus: 'synced',
      },
      {
        id: 'P002',
        sku: 'LPG-3KG',
        name: 'LPG 3kg (Melon)',
        category: 'Subsidi',
        buyPrice: 16000,
        sellPrice: 18000,
        stock: 28,
        inTransit: 30,
        minStock: 10,
        unit: 'Tabung',
        batch: 'LOT-LPG-2612',
        expDate: '-',
        syncStatus: 'synced',
      },
      {
        id: 'P003',
        sku: 'MYK-1L',
        name: 'Minyakita 1 Liter',
        category: 'Reguler',
        buyPrice: 14500,
        sellPrice: 16500,
        stock: 60,
        inTransit: 0,
        minStock: 20,
        unit: 'Pouch',
        batch: 'LOT-MYK-2611',
        expDate: '2027-05-15',
        syncStatus: 'synced',
      },
      {
        id: 'P004',
        sku: 'GLA-1KG',
        name: 'Gula Pasir 1kg',
        category: 'Reguler',
        buyPrice: 15500,
        sellPrice: 17500,
        stock: 8,
        inTransit: 25,
        minStock: 15,
        unit: 'Bungkus',
        batch: 'LOT-GLA-2610',
        expDate: '2027-08-01',
        syncStatus: 'synced',
      },
      {
        id: 'P005',
        sku: 'TLR-1KG',
        name: 'Telur Ayam 1kg',
        category: 'Reguler',
        buyPrice: 25000,
        sellPrice: 28000,
        stock: 22,
        inTransit: 0,
        minStock: 10,
        unit: 'Kg',
        batch: 'LOT-TLR-2612',
        expDate: '2027-01-05',
        syncStatus: 'synced',
      },
      {
        id: 'P006',
        sku: 'PPK-UREA-50',
        name: 'Pupuk Urea Bersubsidi 50kg',
        category: 'Subsidi',
        buyPrice: 105000,
        sellPrice: 112500,
        stock: 40,
        inTransit: 20,
        minStock: 10,
        unit: 'Sak',
        batch: 'LOT-UREA-2701',
        expDate: '2028-12-31',
        syncStatus: 'synced',
      },
      {
        id: 'P007',
        sku: 'PPK-NPK-50',
        name: 'Pupuk NPK Phonska Bersubsidi 50kg',
        category: 'Subsidi',
        buyPrice: 107500,
        sellPrice: 115000,
        stock: 35,
        inTransit: 20,
        minStock: 10,
        unit: 'Sak',
        batch: 'LOT-NPK-2701',
        expDate: '2028-12-31',
        syncStatus: 'synced',
      },
      {
        id: 'P008',
        sku: 'PPK-NPKK-50',
        name: 'Pupuk NPK Formula Khusus 50kg',
        category: 'Subsidi',
        buyPrice: 155000,
        sellPrice: 165000,
        stock: 15,
        inTransit: 0,
        minStock: 5,
        unit: 'Sak',
        batch: 'LOT-NPKK-2701',
        expDate: '2028-12-31',
        syncStatus: 'synced',
      },
      {
        id: 'P009',
        sku: 'PPK-ORG-40',
        name: 'Pupuk Organik Petroganik 40kg',
        category: 'Subsidi',
        buyPrice: 28000,
        sellPrice: 32000,
        stock: 25,
        inTransit: 0,
        minStock: 5,
        unit: 'Sak',
        batch: 'LOT-ORG-2701',
        expDate: '2028-12-31',
        syncStatus: 'synced',
      },
    ],
    members: [
      {
        id: 'M001',
        name: 'H. Ahmad Suryanto',
        nik: '3510081205750001',
        kk: '3510081205050011',
        phone: '081234567890',
        address: 'Dusun Krajan RT 02 RW 01',
        savings: { pokok: 100000, wajib: 600000, sukarela: 1250000 },
        syncStatus: 'synced',
      },
      {
        id: 'M002',
        name: 'Siti Aminah',
        nik: '3510084508820002',
        kk: '3510081409100022',
        phone: '085234567891',
        address: 'Dusun Gumuk Agung RT 01 RW 03',
        savings: { pokok: 100000, wajib: 450000, sukarela: 500000 },
        syncStatus: 'synced',
      },
      {
        id: 'M003',
        name: 'Budi Santoso',
        nik: '3510082103900003',
        kk: '3510082201150033',
        phone: '082134567892',
        address: 'Dusun Kedungrejo RT 04 RW 02',
        savings: { pokok: 100000, wajib: 300000, sukarela: 200000 },
        syncStatus: 'synced',
      },
    ],
    loans: [],
    transactions: [],
    subsidyRecords: [],
    rdkkRecipients: [],
    employees: [
      {
        id: 'EMP-MGR-01',
        name: 'Moh. Ghozainul Ilmi',
        role: 'Manager',
        workDays: [1, 2, 3, 4, 5],
        defaultShift: 'Shift Pagi',
        tanggalMulaiKerja: '2026-12-29',
        dateOverrides: {},
        active: true,
        syncStatus: 'pending',
      },
      {
        id: 'EMP-ASM-01',
        name: 'Rizki Ayu Faiqotul Himma',
        role: 'Assistant Manager',
        workDays: [1, 2, 3, 6, 0],
        defaultShift: 'Shift Siang',
        tanggalMulaiKerja: '2026-11-16',
        dateOverrides: {},
        active: true,
        syncStatus: 'pending',
      },
    ],
    attendance: [],
    stockLogs: [],
    goodsReceipts: [],
    sarpras: [
      {
        id: 'SRP001',
        kode: 'SRP-001',
        nama: 'Timbangan Digital 30kg',
        kategori: 'Peralatan Toko',
        jumlah: 2,
        lokasi: 'Area Kasir',
        kondisi: 'Baik',
        tglCekTerakhir: '2026-12-18',
        catatan: 'Akurasi normal',
        foto: '',
        syncStatus: 'synced',
      },
      {
        id: 'SRP002',
        kode: 'SRP-002',
        nama: 'Showcase Chiller 2 Pintu',
        kategori: 'Elektronik',
        jumlah: 1,
        lokasi: 'Depan Kasir',
        kondisi: 'Perlu Perbaikan',
        tglCekTerakhir: '2026-12-10',
        catatan: 'Karet pintu mulai longgar',
        foto: '',
        syncStatus: 'synced',
      },
    ],
    vehicles: [
      {
        id: 'VEH001',
        kode: 'KND-001',
        nama: 'Pick Up Operasional L300',
        nopol: 'P 8421 VI',
        jenis: 'Mobil Box / Pick Up',
        driverUtama: 'Hendro Pratama',
        odometerKm: 42150,
        kapasitasTangkiLiter: 47,
        status: 'Siap Operasional',
        servisBerikutnyaKm: 45000,
        servisBerikutnyaTgl: '2027-02-15',
        masaStnk: '2027-08-20',
        catatan: 'Angkutan sembako, beras SPHP, dan distribusi LPG 3kg',
        foto: '',
        syncStatus: 'synced',
      },
      {
        id: 'VEH002',
        kode: 'KND-002',
        nama: 'Motor Roda 3 Viar Karya',
        nopol: 'P 3194 QK',
        jenis: 'Motor Operasional',
        driverUtama: 'Hendro Pratama',
        odometerKm: 12840,
        kapasitasTangkiLiter: 12,
        status: 'Siap Operasional',
        servisBerikutnyaKm: 14000,
        servisBerikutnyaTgl: '2027-01-25',
        masaStnk: '2027-05-10',
        catatan: 'Pengantaran cepat area layanan koperasi',
        foto: '',
        syncStatus: 'synced',
      },
    ],
    vehicleLogs: [],
    activeShift: null,
    shiftSettings: {
      googleFormUrl: '',
      tokenListrikFormUrl: '',
      transferApnFormUrl: '',
      gudangSoFormUrl: '',
      gudangPoFormUrl: '',
      waManagerName: '',
      waCcTags: DEFAULT_WA_CC_TAGS,
      waBranchLabel: '',
      waBranchSlug: '',
    },
    shifts: [],
    activeLogin: null,
    loginLogs: [],
    cashLogs: [],
    auditLogs: [],
    reportArchives: [],
    adminRequests: [],
  };
}

export function normalizeState(raw: unknown): AppState {
  const base = createDefaultState();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<AppState>;
  return {
    cashBooks:
      r.cashBooks && typeof r.cashBooks === 'object'
        ? {
            retail: Number.isFinite(Number(r.cashBooks.retail)) ? Number(r.cashBooks.retail) : base.cashBooks.retail,
            simpin: Number.isFinite(Number(r.cashBooks.simpin)) ? Number(r.cashBooks.simpin) : base.cashBooks.simpin,
            subsidi: Number.isFinite(Number(r.cashBooks.subsidi)) ? Number(r.cashBooks.subsidi) : base.cashBooks.subsidi,
          }
        : base.cashBooks,
    products: (() => {
      const rawProducts =
        Array.isArray(r.products) && r.products.length > 0 ? r.products : base.products;
      const hasFertilizer = rawProducts.some((p) =>
        /\b(pupuk|urea|phonska|npk|organik|petroganik|za)\b/i.test(
          `${p?.name || ''} ${p?.sku || ''}`
        )
      );
      if (hasFertilizer) return rawProducts;
      const existingIds = new Set(rawProducts.map((p) => p?.id));
      const starterFertilizers = base.products.filter(
        (p) =>
          /\b(pupuk|urea|phonska|npk|organik|petroganik)\b/i.test(p.name) &&
          !existingIds.has(p.id)
      );
      return [...rawProducts, ...starterFertilizers];
    })(),
    members: Array.isArray(r.members) && r.members.length > 0 ? r.members : base.members,
    loans: Array.isArray(r.loans) ? r.loans : [],
    transactions: Array.isArray(r.transactions) ? r.transactions : [],
    subsidyRecords: Array.isArray(r.subsidyRecords) ? r.subsidyRecords : [],
    rdkkRecipients: Array.isArray(r.rdkkRecipients) ? r.rdkkRecipients : [],
    employees: (() => {
      const rawEmps = Array.isArray(r.employees) && r.employees.length > 0 ? r.employees : null;
      const legacyIds = new Set(['E001', 'E002', 'E003', 'E004', 'E005', 'E006', 'E007']);
      const isLegacySeed =
        rawEmps !== null &&
        rawEmps.length > 0 &&
        rawEmps.every((emp) => legacyIds.has(emp?.id || ''));
      const sourceEmps = !rawEmps || isLegacySeed ? base.employees : rawEmps;
      return sourceEmps.map((emp) => {
        const normalizedShift = normalizeScheduleShift(
          typeof emp.defaultShift === 'string' ? emp.defaultShift : ''
        );
        return {
          ...emp,
          workDays: Array.isArray(emp.workDays)
            ? emp.workDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
            : [1, 2, 3, 4, 5],
          defaultShift: normalizedShift,
          dateOverrides:
            emp.dateOverrides && typeof emp.dateOverrides === 'object' ? emp.dateOverrides : {},
          active: emp.active !== false,
        };
      });
    })(),
    attendance: Array.isArray(r.attendance) ? r.attendance : [],
    stockLogs: Array.isArray(r.stockLogs) ? r.stockLogs : [],
    goodsReceipts: Array.isArray(r.goodsReceipts) ? r.goodsReceipts : [],
    sarpras: Array.isArray(r.sarpras) ? r.sarpras : [],
    vehicles: Array.isArray(r.vehicles) && r.vehicles.length > 0 ? r.vehicles : base.vehicles,
    vehicleLogs: Array.isArray(r.vehicleLogs) ? r.vehicleLogs : [],
    activeShift: r.activeShift && typeof r.activeShift === 'object' ? r.activeShift : null,
    shiftSettings:
      r.shiftSettings && typeof r.shiftSettings === 'object'
        ? {
            googleFormUrl:
              typeof r.shiftSettings.googleFormUrl === 'string' ? r.shiftSettings.googleFormUrl : '',
            tokenListrikFormUrl:
              typeof r.shiftSettings.tokenListrikFormUrl === 'string'
                ? r.shiftSettings.tokenListrikFormUrl
                : '',
            transferApnFormUrl:
              typeof r.shiftSettings.transferApnFormUrl === 'string'
                ? r.shiftSettings.transferApnFormUrl
                : '',
            gudangSoFormUrl:
              typeof r.shiftSettings.gudangSoFormUrl === 'string'
                ? r.shiftSettings.gudangSoFormUrl
                : '',
            gudangPoFormUrl:
              typeof r.shiftSettings.gudangPoFormUrl === 'string'
                ? r.shiftSettings.gudangPoFormUrl
                : '',
            waManagerName:
              typeof r.shiftSettings.waManagerName === 'string'
                ? r.shiftSettings.waManagerName
                : '',
            waCcTags:
              typeof r.shiftSettings.waCcTags === 'string'
                ? r.shiftSettings.waCcTags
                : DEFAULT_WA_CC_TAGS,
            waBranchLabel:
              typeof r.shiftSettings.waBranchLabel === 'string'
                ? r.shiftSettings.waBranchLabel
                : '',
            waBranchSlug:
              typeof r.shiftSettings.waBranchSlug === 'string'
                ? r.shiftSettings.waBranchSlug
                : '',
          }
        : {
            googleFormUrl: '',
            tokenListrikFormUrl: '',
            transferApnFormUrl: '',
            gudangSoFormUrl: '',
            gudangPoFormUrl: '',
            waManagerName: '',
            waCcTags: DEFAULT_WA_CC_TAGS,
            waBranchLabel: '',
            waBranchSlug: '',
          },
    shifts: Array.isArray(r.shifts) ? r.shifts : [],
    activeLogin: r.activeLogin && typeof r.activeLogin === 'object' ? r.activeLogin : null,
    loginLogs: Array.isArray(r.loginLogs) ? r.loginLogs : [],
    cashLogs: Array.isArray(r.cashLogs) ? r.cashLogs : [],
    auditLogs: Array.isArray(r.auditLogs) ? r.auditLogs : [],
    reportArchives: Array.isArray(r.reportArchives) ? r.reportArchives : [],
    adminRequests: Array.isArray(r.adminRequests) ? r.adminRequests : [],
  };
}
