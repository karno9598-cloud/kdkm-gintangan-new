import type { AppState } from '../types';
import { normalizeScheduleShift } from './schedule';

export function createDefaultState(): AppState {
  const nowIso = new Date().toISOString();
  const monthKey = nowIso.slice(0, 7);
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
    loans: [
      {
        id: 'L001',
        memberId: 'M002',
        amount: 3000000,
        paidAmount: 1200000,
        tenor: 10,
        status: 'Aktif',
        purpose: 'Modal usaha anyaman bambu',
        createdAt: nowIso,
        syncStatus: 'synced',
      },
    ],
    transactions: [
      {
        id: 'TRX-20261221-A1',
        date: nowIso,
        items: [{ id: 'P003', name: 'Minyakita 1 Liter', qty: 2, price: 16500 }],
        total: 33000,
        paid: 50000,
        change: 17000,
        method: 'Tunai',
        cashier: 'Rina Wulandari',
        syncStatus: 'synced',
      },
    ],
    subsidyRecords: [
      {
        id: 'SUB-20261221-01',
        date: nowIso,
        monthKey,
        nik: '3510081205750001',
        kk: '3510081205050011',
        name: 'H. Ahmad Suryanto',
        address: 'Dusun Krajan RT 02 RW 01',
        itemId: 'P002',
        itemName: 'LPG 3kg (Melon)',
        qty: 1,
        total: 18000,
        ktpPhoto: '',
        kkPhoto: '',
        verifiedBy: 'admin',
        syncStatus: 'synced',
      },
    ],
    employees: [
      {
        id: 'E001',
        name: 'Rina Wulandari',
        role: 'Kasir',
        workDays: [2, 3, 4, 5, 6],
        defaultShift: 'Shift Pagi',
        dateOverrides: {},
        active: true,
        syncStatus: 'synced',
      },
      {
        id: 'E002',
        name: 'Dewi Lestari',
        role: 'Assistant Manager',
        workDays: [0, 1, 4, 5, 6],
        defaultShift: 'Shift Pagi',
        dateOverrides: {},
        active: true,
        syncStatus: 'synced',
      },
      {
        id: 'E003',
        name: 'Hendro Pratama',
        role: 'Driver',
        workDays: [0, 1, 2, 3, 6],
        defaultShift: 'Shift Pagi',
        dateOverrides: {},
        active: true,
        syncStatus: 'synced',
      },
      {
        id: 'E004',
        name: 'Bambang Supriyanto',
        role: 'Assistant Manager',
        workDays: [2, 3, 4, 5, 6],
        defaultShift: 'Shift Siang',
        dateOverrides: {},
        active: true,
        syncStatus: 'synced',
      },
      {
        id: 'E005',
        name: 'Agus Setiawan',
        role: 'Pramuniaga',
        workDays: [0, 1, 4, 5, 6],
        defaultShift: 'Shift Siang',
        dateOverrides: {},
        active: true,
        syncStatus: 'synced',
      },
      {
        id: 'E006',
        name: 'Siti Nurhaliza',
        role: 'Pramuniaga',
        workDays: [0, 1, 2, 3, 6],
        defaultShift: 'Shift Siang',
        dateOverrides: {},
        active: true,
        syncStatus: 'synced',
      },
      {
        id: 'E007',
        name: 'Ahmad Fauzi',
        role: 'Manager',
        workDays: [1, 2, 3, 4, 5],
        defaultShift: 'Shift Pagi',
        dateOverrides: {},
        active: true,
        syncStatus: 'synced',
      },
    ],
    attendance: [
      {
        id: 'ATT-001',
        employeeId: 'E001',
        employeeName: 'Rina Wulandari',
        status: 'Hadir',
        timestampISO: nowIso,
        timestampText: '21/12/2026 07:45 WIB',
        location: 'KDKMP Gintangan Blimbingsari, Banyuwangi',
        lat: -8.338872,
        lng: 114.307032,
        photo: '',
        syncStatus: 'synced',
      },
    ],
    stockLogs: [
      {
        id: 'LOG-001',
        date: nowIso,
        productId: 'P001',
        productName: 'Beras SPHP 5kg',
        type: 'Masuk',
        qty: 20,
        note: 'Droping Bulog Banyuwangi',
        batch: 'LOT-BRS-2612',
        syncStatus: 'synced',
      },
    ],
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
        catatan: 'Pengantaran cepat area Desa Gintangan & Blimbingsari',
        foto: '',
        syncStatus: 'synced',
      },
    ],
    vehicleLogs: [
      {
        id: 'VLOG-001',
        vehicleId: 'VEH001',
        vehicleName: 'Pick Up Operasional L300',
        nopol: 'P 8421 VI',
        date: nowIso,
        type: 'BBM',
        driverName: 'Hendro Pratama',
        odometerKm: 42150,
        prevOdometerKm: 41890,
        fuelType: 'Solar / Bio Solar',
        liters: 25,
        cost: 170000,
        efficiencyKmPerLiter: 10.4,
        workshop: 'SPBU Rogojampi',
        rute: 'Droping Gudang Bulog - KDKMP Gintangan',
        note: 'Pengisian penuh sebelum distribusi pagi',
        photo: '',
        syncStatus: 'synced',
      },
    ],
    activeShift: null,
    shiftSettings: {
      googleFormUrl: '',
      tokenListrikFormUrl: '',
      transferApnFormUrl: '',
      gudangSoFormUrl: '',
      gudangPoFormUrl: '',
    },
    shifts: [],
    activeLogin: null,
    loginLogs: [],
    cashLogs: [
      {
        id: 'CSH-001',
        date: nowIso,
        book: 'retail',
        type: 'Masuk',
        amount: 33000,
        refId: 'TRX-20261221-A1',
        note: 'Penjualan POS',
        syncStatus: 'synced',
      },
    ],
    auditLogs: [
      {
        id: 'AUD-001',
        date: nowIso,
        role: 'admin',
        action: 'Inisialisasi Sistem',
        refId: 'SYSTEM',
        detail: 'Sistem KDKMP Gintangan Blimbingsari, Banyuwangi siap digunakan',
        syncStatus: 'synced',
      },
    ],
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
    products: Array.isArray(r.products) && r.products.length > 0 ? r.products : base.products,
    members: Array.isArray(r.members) && r.members.length > 0 ? r.members : base.members,
    loans: Array.isArray(r.loans) ? r.loans : base.loans,
    transactions: Array.isArray(r.transactions) ? r.transactions : [],
    subsidyRecords: Array.isArray(r.subsidyRecords) ? r.subsidyRecords : [],
    employees: (() => {
      const rawEmps = Array.isArray(r.employees) && r.employees.length > 0 ? r.employees : null;
      const isLegacy3Seed =
        rawEmps &&
        rawEmps.length === 3 &&
        rawEmps[0]?.id === 'E001' &&
        rawEmps[1]?.id === 'E002' &&
        rawEmps[2]?.id === 'E003' &&
        rawEmps[1]?.name === 'Agus Setiawan' &&
        rawEmps[1]?.role === 'Pramuniaga';
      const sourceEmps = !rawEmps || isLegacy3Seed ? base.employees : rawEmps;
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
    vehicleLogs: Array.isArray(r.vehicleLogs) ? r.vehicleLogs : base.vehicleLogs,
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
          }
        : {
            googleFormUrl: '',
            tokenListrikFormUrl: '',
            transferApnFormUrl: '',
            gudangSoFormUrl: '',
            gudangPoFormUrl: '',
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
