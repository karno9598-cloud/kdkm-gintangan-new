import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Fuel,
  Gauge,
  Plus,
  Route,
  Search,
  Truck,
  Wrench,
} from 'lucide-react';
import type { AuditLog, VehicleItem, VehicleLog } from '../types';
import { formatDateTimeID, formatRp, isSafeHttpUrl, safeNum } from '../lib/format';
import { LiveGpsCamera, type WatermarkedCaptureResult } from '../components/LiveGpsCamera';
import { Modal } from '../components/Modal';

export interface VehicleSavePayload {
  id?: string;
  nama: string;
  nopol: string;
  jenis: VehicleItem['jenis'];
  driverUtama: string;
  odometerKm: number;
  kapasitasTangkiLiter?: number;
  status: VehicleItem['status'];
  servisBerikutnyaKm?: number;
  servisBerikutnyaTgl?: string;
  masaStnk?: string;
  catatan: string;
  foto: string;
}

export interface VehicleLogPayload {
  vehicleId: string;
  type: VehicleLog['type'];
  driverName: string;
  odometerKm: number;
  fuelType?: VehicleLog['fuelType'];
  liters?: number;
  cost: number;
  serviceCategory?: string;
  workshop?: string;
  nextServiceKm?: number;
  nextServiceDate?: string;
  nextVehicleStatus?: VehicleItem['status'];
  rute?: string;
  note: string;
  photo: string;
  lat?: number | null;
  lng?: number | null;
  alamat?: string;
}

interface KendaraanViewProps {
  vehicles: VehicleItem[];
  vehicleLogs: VehicleLog[];
  activityLogs: AuditLog[];
  defaultDriverName?: string;
  isAdmin?: boolean;
  readOnly: boolean;
  onSaveVehicle: (payload: VehicleSavePayload) => void;
  onDeleteVehicle: (id: string) => void;
  onAddLog: (payload: VehicleLogPayload) => void;
  onOpenPhoto: (src: string, title: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

type KendaraanTab = 'bbm' | 'perawatan' | 'armada';

const SERVICE_CATEGORIES = [
  'Ganti Oli Mesin & Filter',
  'Servis Berkala',
  'Ban / Velg / Balancing',
  'Rem, Kopling & Kaki-Kaki',
  'Aki & Kelistrikan',
  'KIR / Pajak & Surat',
  'Cuci & Kebersihan Unit',
  'Perbaikan Lainnya',
];

export const KendaraanView: React.FC<KendaraanViewProps> = ({
  vehicles,
  vehicleLogs,
  activityLogs,
  defaultDriverName = '',
  isAdmin = false,
  readOnly,
  onSaveVehicle,
  onDeleteVehicle,
  onAddLog,
  onOpenPhoto,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<KendaraanTab>('bbm');
  const [vehicleFilter, setVehicleFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  // BBM form state
  const [bbmVehicleId, setBbmVehicleId] = useState<string>(() => vehicles[0]?.id || '');
  const [bbmDriver, setBbmDriver] = useState(defaultDriverName);
  const [bbmOdometer, setBbmOdometer] = useState<string>('');
  const [bbmFuelType, setBbmFuelType] =
    useState<NonNullable<VehicleLog['fuelType']>>('Solar / Bio Solar');
  const [bbmLiters, setBbmLiters] = useState<string>('');
  const [bbmCost, setBbmCost] = useState<string>('');
  const [bbmSpbu, setBbmSpbu] = useState('');
  const [bbmRute, setBbmRute] = useState('');
  const [bbmNote, setBbmNote] = useState('');
  const [bbmPhoto, setBbmPhoto] = useState('');
  const [bbmMeta, setBbmMeta] = useState<{ lat: number | null; lng: number | null; alamat: string }>({
    lat: null,
    lng: null,
    alamat: '',
  });

  // Perawatan & Operasional form state
  const [srvVehicleId, setSrvVehicleId] = useState<string>(() => vehicles[0]?.id || '');
  const [srvLogType, setSrvLogType] = useState<'Perawatan' | 'Operasional'>('Perawatan');
  const [srvDriver, setSrvDriver] = useState(defaultDriverName);
  const [srvOdometer, setSrvOdometer] = useState<string>('');
  const [srvCategory, setSrvCategory] = useState(SERVICE_CATEGORIES[0]);
  const [srvWorkshop, setSrvWorkshop] = useState('');
  const [srvCost, setSrvCost] = useState<string>('');
  const [srvNextKm, setSrvNextKm] = useState<string>('');
  const [srvNextDate, setSrvNextDate] = useState<string>('');
  const [srvNextStatus, setSrvNextStatus] = useState<VehicleItem['status']>('Siap Operasional');
  const [srvRute, setSrvRute] = useState('');
  const [srvNote, setSrvNote] = useState('');
  const [srvPhoto, setSrvPhoto] = useState('');
  const [srvMeta, setSrvMeta] = useState<{ lat: number | null; lng: number | null; alamat: string }>({
    lat: null,
    lng: null,
    alamat: '',
  });

  // Add / Edit Armada Modal
  const [showVehicleForm, setShowVehicleForm] = useState(false);
  const [editVehicle, setEditVehicle] = useState<VehicleItem | null>(null);
  const [vNama, setVNama] = useState('');
  const [vNopol, setVNopol] = useState('');
  const [vJenis, setVJenis] = useState<VehicleItem['jenis']>('Mobil Box / Pick Up');
  const [vDriver, setVDriver] = useState(defaultDriverName);
  const [vOdometer, setVOdometer] = useState('0');
  const [vTangki, setVTangki] = useState('45');
  const [vStatus, setVStatus] = useState<VehicleItem['status']>('Siap Operasional');
  const [vNextKm, setVNextKm] = useState('');
  const [vNextDate, setVNextDate] = useState('');
  const [vStnk, setVStnk] = useState('');
  const [vCatatan, setVCatatan] = useState('');
  const [vFoto, setVFoto] = useState('');

  const selectedBbmVehicle = useMemo(
    () => vehicles.find((v) => v.id === bbmVehicleId) || vehicles[0] || null,
    [vehicles, bbmVehicleId]
  );
  const selectedSrvVehicle = useMemo(
    () => vehicles.find((v) => v.id === srvVehicleId) || vehicles[0] || null,
    [vehicles, srvVehicleId]
  );

  // Real-time efficiency preview for BBM form
  const bbmPreview = useMemo(() => {
    if (!selectedBbmVehicle) return null;
    const prevKm = safeNum(selectedBbmVehicle.odometerKm, 0);
    const nextKm = safeNum(bbmOdometer, 0);
    const liters = safeNum(bbmLiters, 0);
    const cost = safeNum(bbmCost, 0);
    const distance = nextKm > prevKm ? nextKm - prevKm : 0;
    const kmPerL = distance > 0 && liters > 0 ? distance / liters : 0;
    const pricePerL = liters > 0 && cost > 0 ? cost / liters : 0;
    return { prevKm, distance, kmPerL, pricePerL };
  }, [selectedBbmVehicle, bbmOdometer, bbmLiters, bbmCost]);

  // Fleet & Logs KPIs
  const stats = useMemo(() => {
    const siapCount = vehicles.filter((v) => v.status === 'Siap Operasional').length;
    const servisCount = vehicles.filter(
      (v) => v.status === 'Servis / Perawatan' || v.status === 'Rusak'
    ).length;
    const dueServiceCount = vehicles.filter((v) => {
      const kmDue =
        typeof v.servisBerikutnyaKm === 'number' &&
        v.servisBerikutnyaKm > 0 &&
        v.odometerKm >= v.servisBerikutnyaKm;
      const dateDue =
        Boolean(v.servisBerikutnyaTgl) &&
        v.servisBerikutnyaTgl! <= new Date().toISOString().slice(0, 10);
      return kmDue || dateDue;
    }).length;

    const bbmLogs = vehicleLogs.filter((l) => l.type === 'BBM');
    const totalLiters = bbmLogs.reduce((s, l) => s + safeNum(l.liters, 0), 0);
    const totalBbmCost = bbmLogs.reduce((s, l) => s + safeNum(l.cost, 0), 0);
    const effList = bbmLogs
      .map((l) => safeNum(l.efficiencyKmPerLiter, 0))
      .filter((n) => n > 0 && n < 100);
    const avgEff = effList.length > 0 ? effList.reduce((a, b) => a + b, 0) / effList.length : 0;

    const maintLogs = vehicleLogs.filter((l) => l.type === 'Perawatan');
    const totalMaintCost = maintLogs.reduce((s, l) => s + safeNum(l.cost, 0), 0);

    return {
      totalUnits: vehicles.length,
      siapCount,
      servisCount,
      dueServiceCount,
      totalLiters,
      totalBbmCost,
      avgEff,
      totalMaintCost,
      maintCount: maintLogs.length,
    };
  }, [vehicles, vehicleLogs]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vehicleLogs.filter((l) => {
      if (subTab === 'bbm' && l.type !== 'BBM') return false;
      if (subTab === 'perawatan' && l.type === 'BBM') return false;
      if (vehicleFilter !== 'ALL' && l.vehicleId !== vehicleFilter) return false;
      if (!q) return true;
      return (
        l.vehicleName.toLowerCase().includes(q) ||
        l.nopol.toLowerCase().includes(q) ||
        l.driverName.toLowerCase().includes(q) ||
        (l.serviceCategory || '').toLowerCase().includes(q) ||
        (l.workshop || '').toLowerCase().includes(q) ||
        (l.rute || '').toLowerCase().includes(q) ||
        l.note.toLowerCase().includes(q)
      );
    });
  }, [vehicleLogs, subTab, vehicleFilter, search]);

  const openAddVehicle = () => {
    setEditVehicle(null);
    setVNama('');
    setVNopol('');
    setVJenis('Mobil Box / Pick Up');
    setVDriver(defaultDriverName);
    setVOdometer('0');
    setVTangki('45');
    setVStatus('Siap Operasional');
    setVNextKm('');
    setVNextDate('');
    setVStnk('');
    setVCatatan('');
    setVFoto('');
    setShowVehicleForm(true);
  };

  const openEditVehicle = (v: VehicleItem) => {
    setEditVehicle(v);
    setVNama(v.nama);
    setVNopol(v.nopol);
    setVJenis(v.jenis);
    setVDriver(v.driverUtama);
    setVOdometer(String(v.odometerKm));
    setVTangki(v.kapasitasTangkiLiter ? String(v.kapasitasTangkiLiter) : '');
    setVStatus(v.status);
    setVNextKm(v.servisBerikutnyaKm ? String(v.servisBerikutnyaKm) : '');
    setVNextDate(v.servisBerikutnyaTgl || '');
    setVStnk(v.masaStnk || '');
    setVCatatan(v.catatan);
    setVFoto(v.foto);
    setShowVehicleForm(true);
  };

  const handleSubmitBbm = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    if (!selectedBbmVehicle) {
      onNotify('Tambahkan data kendaraan armada terlebih dahulu.', 'warning');
      return;
    }
    const odo = safeNum(bbmOdometer, 0);
    const liters = safeNum(bbmLiters, 0);
    const cost = safeNum(bbmCost, 0);
    if (odo <= 0 || liters <= 0 || cost <= 0) {
      onNotify('Odometer (KM), jumlah liter, dan biaya BBM wajib lebih dari 0.', 'error');
      return;
    }
    if (odo < selectedBbmVehicle.odometerKm) {
      onNotify(
        `Odometer baru (${odo.toLocaleString('id-ID')} km) tidak boleh lebih kecil dari KM terakhir (${selectedBbmVehicle.odometerKm.toLocaleString('id-ID')} km).`,
        'warning'
      );
      return;
    }

    onAddLog({
      vehicleId: selectedBbmVehicle.id,
      type: 'BBM',
      driverName: bbmDriver.trim() || defaultDriverName || 'Driver',
      odometerKm: odo,
      fuelType: bbmFuelType,
      liters,
      cost,
      workshop: bbmSpbu.trim(),
      rute: bbmRute.trim(),
      note: bbmNote.trim() || `Isi ${bbmFuelType} ${liters} L`,
      photo: bbmPhoto,
      lat: bbmMeta.lat,
      lng: bbmMeta.lng,
      alamat: bbmMeta.alamat,
    });

    setBbmOdometer('');
    setBbmLiters('');
    setBbmCost('');
    setBbmSpbu('');
    setBbmRute('');
    setBbmNote('');
    setBbmPhoto('');
    setBbmMeta({ lat: null, lng: null, alamat: '' });
  };

  const handleSubmitService = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    if (!selectedSrvVehicle) {
      onNotify('Tambahkan data kendaraan armada terlebih dahulu.', 'warning');
      return;
    }
    const odo = safeNum(srvOdometer, selectedSrvVehicle.odometerKm);
    const cost = Math.max(0, safeNum(srvCost, 0));
    if (odo < selectedSrvVehicle.odometerKm) {
      onNotify(
        `Odometer baru (${odo.toLocaleString('id-ID')} km) tidak boleh lebih kecil dari KM terakhir (${selectedSrvVehicle.odometerKm.toLocaleString('id-ID')} km).`,
        'warning'
      );
      return;
    }

    onAddLog({
      vehicleId: selectedSrvVehicle.id,
      type: srvLogType,
      driverName: srvDriver.trim() || defaultDriverName || 'Driver',
      odometerKm: odo,
      cost,
      serviceCategory: srvLogType === 'Perawatan' ? srvCategory : 'Perjalanan / Pengiriman',
      workshop: srvWorkshop.trim(),
      nextServiceKm: safeNum(srvNextKm, 0) > 0 ? safeNum(srvNextKm, 0) : undefined,
      nextServiceDate: srvNextDate || undefined,
      nextVehicleStatus: srvNextStatus,
      rute: srvRute.trim(),
      note:
        srvNote.trim() ||
        (srvLogType === 'Perawatan'
          ? `${srvCategory}${srvWorkshop.trim() ? ` di ${srvWorkshop.trim()}` : ''}`
          : `Pengantaran ${srvRute.trim() || 'operasional'}`),
      photo: srvPhoto,
      lat: srvMeta.lat,
      lng: srvMeta.lng,
      alamat: srvMeta.alamat,
    });

    setSrvOdometer('');
    setSrvCost('');
    setSrvWorkshop('');
    setSrvNextKm('');
    setSrvNextDate('');
    setSrvRute('');
    setSrvNote('');
    setSrvPhoto('');
    setSrvMeta({ lat: null, lng: null, alamat: '' });
  };

  return (
    <div className="space-y-4">
      {/* KPI Header */}
      <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Kendaraan, Perawatan &amp; Konsumsi Bahan Bakar
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Pantau armada operasional, odometer, pengisian BBM (km/L), dan jadwal servis berkala.
            </p>
          </div>
          {!readOnly && (
            <button
              type="button"
              onClick={openAddVehicle}
              className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl bg-red-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-800 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Armada
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
          <div className="px-4 py-3 sm:px-5">
            <p className="text-xs font-medium text-slate-500">Armada Aktif</p>
            <p className="mt-1 text-lg font-extrabold text-slate-900 tabular-nums">
              {stats.siapCount} / {stats.totalUnits} unit
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
              {stats.dueServiceCount > 0
                ? `${stats.dueServiceCount} perlu servis berkala`
                : stats.servisCount > 0
                  ? `${stats.servisCount} sedang perawatan`
                  : 'Semua unit siap jalan'}
            </p>
          </div>
          <div className="px-4 py-3 sm:px-5">
            <p className="text-xs font-medium text-slate-500">Konsumsi BBM</p>
            <p className="mt-1 text-lg font-extrabold text-emerald-700 tabular-nums">
              {stats.totalLiters.toLocaleString('id-ID', { maximumFractionDigits: 1 })} L
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
              Total biaya {formatRp(stats.totalBbmCost)}
            </p>
          </div>
          <div className="px-4 py-3 sm:px-5">
            <p className="text-xs font-medium text-slate-500">Rata-Rata Efisiensi</p>
            <p className="mt-1 text-lg font-extrabold text-slate-900 tabular-nums">
              {stats.avgEff > 0 ? `${stats.avgEff.toFixed(1)} km/L` : '-'}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">Dihitung dari selisih odometer</p>
          </div>
          <div className="px-4 py-3 sm:px-5">
            <p className="text-xs font-medium text-slate-500">Biaya Perawatan</p>
            <p className="mt-1 text-lg font-extrabold text-amber-700 tabular-nums">
              {formatRp(stats.totalMaintCost)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
              {stats.maintCount} catatan servis
            </p>
          </div>
        </div>
      </section>

      {/* Sub-navigation Tabs */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1 overflow-x-auto">
          {(
            [
              { id: 'bbm', label: 'Konsumsi BBM', icon: Fuel },
              { id: 'perawatan', label: 'Perawatan & Operasional', icon: Wrench },
              { id: 'armada', label: `Daftar Armada (${vehicles.length})`, icon: Truck },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                  active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {subTab !== 'armada' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari log, driver, bengkel..."
                className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs text-slate-900 focus:bg-white"
              />
            </div>
            <select
              value={vehicleFilter}
              onChange={(e) => setVehicleFilter(e.target.value)}
              className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 focus:bg-white"
            >
              <option value="ALL">Semua Armada</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.kode} · {v.nopol}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* TAB 1: KONSUMSI BBM */}
      {subTab === 'bbm' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <form
            onSubmit={handleSubmitBbm}
            className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3.5"
          >
            <div>
              <h4 className="text-sm font-bold text-slate-900">Catat Pengisian Bahan Bakar (BBM)</h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Masukkan odometer terkini untuk memantau konsumsi km/liter dan foto nota SPBU.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kendaraan *</label>
                <select
                  value={selectedBbmVehicle?.id || ''}
                  onChange={(e) => setBbmVehicleId(e.target.value)}
                  disabled={readOnly || vehicles.length === 0}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                >
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.nopol} — {v.nama}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Driver *</label>
                <input
                  type="text"
                  required
                  value={bbmDriver}
                  disabled={readOnly}
                  onChange={(e) => setBbmDriver(e.target.value)}
                  placeholder="Nama driver"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Odometer Sekarang (KM) *
                </label>
                <input
                  type="number"
                  required
                  min={selectedBbmVehicle?.odometerKm || 0}
                  value={bbmOdometer}
                  disabled={readOnly}
                  onChange={(e) => setBbmOdometer(e.target.value)}
                  placeholder={
                    selectedBbmVehicle
                      ? `Min. ${selectedBbmVehicle.odometerKm}`
                      : 'Contoh: 42400'
                  }
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis BBM *</label>
                <select
                  value={bbmFuelType}
                  disabled={readOnly}
                  onChange={(e) =>
                    setBbmFuelType(e.target.value as NonNullable<VehicleLog['fuelType']>)
                  }
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                >
                  <option value="Solar / Bio Solar">Solar / Bio Solar</option>
                  <option value="Dexlite">Dexlite</option>
                  <option value="Pertamina Dex">Pertamina Dex</option>
                  <option value="Pertalite">Pertalite</option>
                  <option value="Pertamax">Pertamax</option>
                  <option value="Lainnya">Lainnya</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Jumlah (Liter) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.1"
                  required
                  value={bbmLiters}
                  disabled={readOnly}
                  onChange={(e) => setBbmLiters(e.target.value)}
                  placeholder="20"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Total Biaya (Rp) *</label>
                <input
                  type="number"
                  min="1000"
                  required
                  value={bbmCost}
                  disabled={readOnly}
                  onChange={(e) => setBbmCost(e.target.value)}
                  placeholder="136000"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                />
              </div>
            </div>

            {bbmPreview && (
              <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 tabular-nums">
                <span>
                  KM Terakhir: <strong className="text-slate-900">{bbmPreview.prevKm.toLocaleString('id-ID')} km</strong>
                </span>
                {bbmPreview.distance > 0 && (
                  <span>
                    Tempuh: <strong className="text-slate-900">+{bbmPreview.distance.toLocaleString('id-ID')} km</strong>
                    {bbmPreview.kmPerL > 0 ? ` · ${bbmPreview.kmPerL.toFixed(1)} km/L` : ''}
                  </span>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={bbmSpbu}
                disabled={readOnly}
                onChange={(e) => setBbmSpbu(e.target.value)}
                placeholder="Nama SPBU / Lokasi"
                className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
              />
              <input
                type="text"
                value={bbmRute}
                disabled={readOnly}
                onChange={(e) => setBbmRute(e.target.value)}
                placeholder="Rute / Keperluan pengiriman"
                className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
              />
            </div>

            <input
              type="text"
              value={bbmNote}
              disabled={readOnly}
              onChange={(e) => setBbmNote(e.target.value)}
              placeholder="Catatan tambahan (opsional)"
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            />

            <div>
              <p className="text-xs font-semibold text-slate-700 mb-1.5">
                Foto Nota SPBU / Odometer (Kamera GPS)
              </p>
              <LiveGpsCamera
                value={bbmPhoto}
                onCapture={(res: WatermarkedCaptureResult) => {
                  setBbmPhoto(res.photo);
                  setBbmMeta({ lat: res.lat, lng: res.lng, alamat: res.alamat });
                }}
                noteText={`BBM ${selectedBbmVehicle?.nopol || ''} · ${bbmOdometer || selectedBbmVehicle?.odometerKm || 0} km · ${bbmLiters || 0}L`}
                badgeText="Nota BBM GPS"
                filePrefix={`bbm_${selectedBbmVehicle?.kode || 'knd'}`}
                compact
                readOnly={readOnly}
                onNotify={onNotify}
              />
            </div>

            <button
              type="submit"
              disabled={readOnly || !selectedBbmVehicle}
              className="w-full min-h-[44px] rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-45"
            >
              Simpan Pengisian BBM
            </button>
          </form>

          {/* BBM Logs Table */}
          <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900">Riwayat Konsumsi Bahan Bakar</h4>
              <span className="text-xs text-slate-500 tabular-nums">{filteredLogs.length} catatan</span>
            </div>

            {filteredLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Belum ada catatan pengisian BBM yang sesuai filter.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredLogs.map((l) => (
                  <div key={l.id} className="px-4 py-3.5 sm:px-5 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      {l.photo ? (
                        <button
                          type="button"
                          onClick={() => onOpenPhoto(l.photo, `BBM_${l.nopol}_${l.id}`)}
                          className="w-12 h-12 rounded-xl overflow-hidden border border-slate-200 shrink-0 bg-slate-100 hover:opacity-90"
                        >
                          <img src={l.photo} alt={l.vehicleName} className="w-full h-full object-cover" />
                        </button>
                      ) : l.driveUrl && isSafeHttpUrl(l.driveUrl) ? (
                        <a
                          href={l.driveUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-12 h-12 rounded-xl border border-blue-200 bg-blue-50 text-blue-700 text-[10px] font-bold flex items-center justify-center shrink-0"
                        >
                          Drive
                        </a>
                      ) : (
                        <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center shrink-0">
                          <Fuel className="w-5 h-5" />
                        </div>
                      )}

                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs font-bold text-slate-900 truncate">
                          {l.vehicleName} · <span className="font-mono text-slate-600">{l.nopol}</span>
                        </p>
                        <p className="text-xs text-slate-700 tabular-nums">
                          {l.fuelType || 'BBM'} · <strong>{safeNum(l.liters, 0)} L</strong> · Odo{' '}
                          {l.odometerKm.toLocaleString('id-ID')} km
                          {typeof l.efficiencyKmPerLiter === 'number' && l.efficiencyKmPerLiter > 0
                            ? ` · ${l.efficiencyKmPerLiter.toFixed(1)} km/L`
                            : ''}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {formatDateTimeID(l.date)} · {l.driverName}
                          {l.workshop ? ` · ${l.workshop}` : ''}
                          {l.rute ? ` · ${l.rute}` : ''}
                        </p>
                        {l.note && <p className="text-[11px] text-slate-600">{l.note}</p>}
                      </div>
                    </div>

                    <div className="text-right shrink-0 tabular-nums">
                      <p className="text-sm font-bold text-emerald-700">{formatRp(l.cost)}</p>
                      <p className="text-[11px] text-slate-400">
                        {l.syncStatus === 'synced' ? 'Tersinkron' : 'Pending'}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PERAWATAN & OPERASIONAL */}
      {subTab === 'perawatan' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <form
            onSubmit={handleSubmitService}
            className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-slate-900">Catat Perawatan / Operasional</h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Rekam servis rutin, ganti oli, perbaikan, atau rute perjalanan harian armada.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100">
              {(['Perawatan', 'Operasional'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setSrvLogType(t)}
                  className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                    srvLogType === t
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t === 'Perawatan' ? 'Perawatan / Servis' : 'Perjalanan / Kirim'}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kendaraan *</label>
                <select
                  value={selectedSrvVehicle?.id || ''}
                  onChange={(e) => setSrvVehicleId(e.target.value)}
                  disabled={readOnly || vehicles.length === 0}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                >
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.nopol} — {v.nama}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Driver *</label>
                <input
                  type="text"
                  required
                  value={srvDriver}
                  disabled={readOnly}
                  onChange={(e) => setSrvDriver(e.target.value)}
                  placeholder="Nama driver"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Odometer (KM) *
                </label>
                <input
                  type="number"
                  required
                  min={selectedSrvVehicle?.odometerKm || 0}
                  value={srvOdometer}
                  disabled={readOnly}
                  onChange={(e) => setSrvOdometer(e.target.value)}
                  placeholder={
                    selectedSrvVehicle ? String(selectedSrvVehicle.odometerKm) : '42150'
                  }
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Status Armada Setelahnya
                </label>
                <select
                  value={srvNextStatus}
                  disabled={readOnly}
                  onChange={(e) => setSrvNextStatus(e.target.value as VehicleItem['status'])}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                >
                  <option value="Siap Operasional">Siap Operasional</option>
                  <option value="Dalam Perjalanan">Dalam Perjalanan</option>
                  <option value="Servis / Perawatan">Servis / Perawatan</option>
                  <option value="Rusak">Rusak</option>
                </select>
              </div>
            </div>

            {srvLogType === 'Perawatan' ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Jenis Perawatan *
                    </label>
                    <select
                      value={srvCategory}
                      disabled={readOnly}
                      onChange={(e) => setSrvCategory(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                    >
                      {SERVICE_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Biaya Perawatan (Rp)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={srvCost}
                      disabled={readOnly}
                      onChange={(e) => setSrvCost(e.target.value)}
                      placeholder="350000"
                      className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    value={srvWorkshop}
                    disabled={readOnly}
                    onChange={(e) => setSrvWorkshop(e.target.value)}
                    placeholder="Nama bengkel"
                    className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                  />
                  <input
                    type="number"
                    min="0"
                    value={srvNextKm}
                    disabled={readOnly}
                    onChange={(e) => setSrvNextKm(e.target.value)}
                    placeholder="Servis berikut (KM)"
                    className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                  />
                  <input
                    type="date"
                    value={srvNextDate}
                    disabled={readOnly}
                    onChange={(e) => setSrvNextDate(e.target.value)}
                    title="Tanggal servis berikutnya"
                    className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                  />
                </div>
              </>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  required
                  value={srvRute}
                  disabled={readOnly}
                  onChange={(e) => setSrvRute(e.target.value)}
                  placeholder="Rute pengiriman / tujuan *"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                />
                <input
                  type="number"
                  min="0"
                  value={srvCost}
                  disabled={readOnly}
                  onChange={(e) => setSrvCost(e.target.value)}
                  placeholder="Biaya tol/parkir/kuli (Rp)"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                />
              </div>
            )}

            <input
              type="text"
              value={srvNote}
              disabled={readOnly}
              onChange={(e) => setSrvNote(e.target.value)}
              placeholder={
                srvLogType === 'Perawatan'
                  ? 'Rincian komponen yang diganti / kondisi kendaraan'
                  : 'Muatan barang / hasil pengantaran'
              }
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            />

            <div>
              <p className="text-xs font-semibold text-slate-700 mb-1.5">
                Foto Nota Bengkel / Kondisi Kendaraan (GPS)
              </p>
              <LiveGpsCamera
                value={srvPhoto}
                onCapture={(res: WatermarkedCaptureResult) => {
                  setSrvPhoto(res.photo);
                  setSrvMeta({ lat: res.lat, lng: res.lng, alamat: res.alamat });
                }}
                noteText={`${srvLogType} ${selectedSrvVehicle?.nopol || ''} · ${srvOdometer || selectedSrvVehicle?.odometerKm || 0} km`}
                badgeText="Armada GPS Cam"
                filePrefix={`servis_${selectedSrvVehicle?.kode || 'knd'}`}
                compact
                readOnly={readOnly}
                onNotify={onNotify}
              />
            </div>

            <button
              type="submit"
              disabled={readOnly || !selectedSrvVehicle}
              className="w-full min-h-[44px] rounded-xl bg-red-700 px-4 text-sm font-bold text-white hover:bg-red-800 disabled:opacity-45"
            >
              {srvLogType === 'Perawatan' ? 'Simpan Log Perawatan' : 'Simpan Log Perjalanan'}
            </button>
          </form>

          {/* Perawatan & Operasional List */}
          <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900">
                Riwayat Perawatan, Servis &amp; Perjalanan
              </h4>
              <span className="text-xs text-slate-500 tabular-nums">{filteredLogs.length} catatan</span>
            </div>

            {filteredLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Belum ada catatan perawatan atau perjalanan armada.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredLogs.map((l) => (
                  <div key={l.id} className="px-4 py-3.5 sm:px-5 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      {l.photo ? (
                        <button
                          type="button"
                          onClick={() => onOpenPhoto(l.photo, `${l.type}_${l.nopol}`)}
                          className="w-12 h-12 rounded-xl overflow-hidden border border-slate-200 shrink-0 bg-slate-100 hover:opacity-90"
                        >
                          <img src={l.photo} alt={l.vehicleName} className="w-full h-full object-cover" />
                        </button>
                      ) : l.driveUrl && isSafeHttpUrl(l.driveUrl) ? (
                        <a
                          href={l.driveUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-12 h-12 rounded-xl border border-blue-200 bg-blue-50 text-blue-700 text-[10px] font-bold flex items-center justify-center shrink-0"
                        >
                          Drive
                        </a>
                      ) : (
                        <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                          {l.type === 'Perawatan' ? (
                            <Wrench className="w-5 h-5" />
                          ) : (
                            <Route className="w-5 h-5" />
                          )}
                        </div>
                      )}

                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs font-bold text-slate-900 truncate">
                          {l.serviceCategory || l.type} ·{' '}
                          <span className="font-semibold text-slate-700">
                            {l.vehicleName} ({l.nopol})
                          </span>
                        </p>
                        <p className="text-xs text-slate-600 tabular-nums">
                          Odo {l.odometerKm.toLocaleString('id-ID')} km
                          {l.workshop ? ` · ${l.workshop}` : ''}
                          {l.rute ? ` · Rute: ${l.rute}` : ''}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {formatDateTimeID(l.date)} · {l.driverName}
                          {l.nextServiceKm
                            ? ` · Servis berikut: ${l.nextServiceKm.toLocaleString('id-ID')} km`
                            : ''}
                        </p>
                        {l.note && <p className="text-[11px] text-slate-600">{l.note}</p>}
                      </div>
                    </div>

                    <div className="text-right shrink-0 tabular-nums">
                      <p className="text-sm font-bold text-slate-900">
                        {l.cost > 0 ? formatRp(l.cost) : 'Rp 0'}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {l.syncStatus === 'synced' ? 'Tersinkron' : 'Pending'}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: ARMADA & JADWAL */}
      {subTab === 'armada' && (
        <>
          {vehicles.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-3">
              <p className="text-sm text-slate-500">Belum ada data kendaraan terdaftar.</p>
              {!readOnly && (
                <button
                  type="button"
                  onClick={openAddVehicle}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tambah Armada Pertama
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {vehicles.map((v) => {
                const kmDue =
                  typeof v.servisBerikutnyaKm === 'number' &&
                  v.servisBerikutnyaKm > 0 &&
                  v.odometerKm >= v.servisBerikutnyaKm;
                const statusColor =
                  v.status === 'Siap Operasional'
                    ? 'text-emerald-700'
                    : v.status === 'Dalam Perjalanan'
                      ? 'text-blue-700'
                      : v.status === 'Rusak'
                        ? 'text-red-700'
                        : 'text-amber-700';

                return (
                  <div key={v.id} className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-col gap-3">
                    <div className="flex items-start gap-3">
                      {v.foto ? (
                        <button
                          type="button"
                          onClick={() => onOpenPhoto(v.foto, `Armada_${v.kode}`)}
                          className="w-16 h-16 rounded-xl overflow-hidden border border-slate-200 shrink-0 bg-slate-100"
                        >
                          <img src={v.foto} alt={v.nama} className="w-full h-full object-cover" />
                        </button>
                      ) : v.driveUrl && isSafeHttpUrl(v.driveUrl) ? (
                        <a
                          href={v.driveUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-16 h-16 rounded-xl border border-blue-200 bg-blue-50 text-blue-700 text-[10px] font-bold flex items-center justify-center shrink-0"
                        >
                          Drive
                        </a>
                      ) : (
                        <div className="w-16 h-16 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                          <Truck className="w-6 h-6" />
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-mono text-[11px] text-slate-400">
                            {v.kode} · {v.nopol}
                          </span>
                          <span className={`font-bold text-[11px] ${statusColor}`}>{v.status}</span>
                        </div>
                        <h4 className="mt-1 text-sm font-bold text-slate-900 truncate">{v.nama}</h4>
                        <p className="mt-0.5 text-xs text-slate-500 truncate">
                          {v.jenis} · Driver: {v.driverUtama || '-'}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-100 tabular-nums">
                      <div>
                        <p className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                          <Gauge className="w-3 h-3" /> Odometer
                        </p>
                        <p className="font-bold text-slate-900">{v.odometerKm.toLocaleString('id-ID')} km</p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                          {kmDue ? (
                            <AlertTriangle className="w-3 h-3 text-amber-600" />
                          ) : (
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          )}
                          Jadwal Servis
                        </p>
                        <p className={`font-bold ${kmDue ? 'text-amber-700' : 'text-slate-900'}`}>
                          {v.servisBerikutnyaKm
                            ? `${v.servisBerikutnyaKm.toLocaleString('id-ID')} km`
                            : v.servisBerikutnyaTgl || '-'}
                        </p>
                      </div>
                    </div>

                    <p className="text-xs text-slate-600 leading-relaxed">
                      {v.catatan || '-'}
                      {v.masaStnk ? ` · STNK s/d ${v.masaStnk}` : ''}
                    </p>

                    <div className="mt-auto pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setBbmVehicleId(v.id);
                          setSrvVehicleId(v.id);
                          setSubTab('bbm');
                        }}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
                      >
                        <Fuel className="w-3.5 h-3.5" />
                        Catat BBM
                      </button>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() => openEditVehicle(v)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() => onDeleteVehicle(v.id)}
                          className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100 disabled:opacity-45"
                        >
                          Hapus
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Admin-only Activity History */}
      {isAdmin && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              Log Aktivitas Kendaraan, Servis &amp; BBM (Admin)
            </h3>
            <span className="text-xs text-slate-500 tabular-nums">{activityLogs.length} aktivitas</span>
          </div>
          <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto clean-scroll">
            {activityLogs.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                Belum ada log aktivitas kendaraan tercatat.
              </p>
            ) : (
              activityLogs.slice(0, 20).map((log) => (
                <div key={log.id} className="px-4 py-2.5 sm:px-5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 truncate">
                      {log.action} · <span className="font-mono text-slate-400">{log.refId}</span>
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">{log.detail}</p>
                  </div>
                  <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                    {formatDateTimeID(log.date)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Add / Edit Armada Modal */}
      <Modal
        open={showVehicleForm}
        title={editVehicle ? `Edit Armada — ${editVehicle.kode}` : 'Tambah Kendaraan Operasional'}
        onClose={() => setShowVehicleForm(false)}
        maxWidth="max-w-lg"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSaveVehicle({
              id: editVehicle?.id,
              nama: vNama.trim(),
              nopol: vNopol.trim().toUpperCase(),
              jenis: vJenis,
              driverUtama: vDriver.trim(),
              odometerKm: Math.max(0, safeNum(vOdometer, 0)),
              kapasitasTangkiLiter: safeNum(vTangki, 0) > 0 ? safeNum(vTangki, 0) : undefined,
              status: vStatus,
              servisBerikutnyaKm: safeNum(vNextKm, 0) > 0 ? safeNum(vNextKm, 0) : undefined,
              servisBerikutnyaTgl: vNextDate || undefined,
              masaStnk: vStnk || undefined,
              catatan: vCatatan.trim(),
              foto: vFoto,
            });
            setShowVehicleForm(false);
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              required
              value={vNama}
              onChange={(e) => setVNama(e.target.value)}
              placeholder="Nama kendaraan (misal: Pick Up L300)"
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            />
            <input
              type="text"
              required
              value={vNopol}
              onChange={(e) => setVNopol(e.target.value)}
              placeholder="Plat Nomor (misal: P 8421 VI)"
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm uppercase focus:bg-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <select
              value={vJenis}
              onChange={(e) => setVJenis(e.target.value as VehicleItem['jenis'])}
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            >
              <option value="Mobil Box / Pick Up">Mobil Box / Pick Up</option>
              <option value="Motor Operasional">Motor Operasional</option>
              <option value="Truk / Angkutan">Truk / Angkutan</option>
              <option value="Lainnya">Lainnya</option>
            </select>
            <select
              value={vStatus}
              onChange={(e) => setVStatus(e.target.value as VehicleItem['status'])}
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            >
              <option value="Siap Operasional">Siap Operasional</option>
              <option value="Dalam Perjalanan">Dalam Perjalanan</option>
              <option value="Servis / Perawatan">Servis / Perawatan</option>
              <option value="Rusak">Rusak</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              value={vDriver}
              onChange={(e) => setVDriver(e.target.value)}
              placeholder="Driver utama"
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            />
            <input
              type="number"
              min={0}
              required
              value={vOdometer}
              onChange={(e) => setVOdometer(e.target.value)}
              placeholder="Odometer KM"
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
            />
            <input
              type="number"
              min={1}
              value={vTangki}
              onChange={(e) => setVTangki(e.target.value)}
              placeholder="Tangki (Liter)"
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Servis Berikut (KM)</label>
              <input
                type="number"
                min={0}
                value={vNextKm}
                onChange={(e) => setVNextKm(e.target.value)}
                placeholder="45000"
                className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Tgl Servis Berikutnya</label>
              <input
                type="date"
                value={vNextDate}
                onChange={(e) => setVNextDate(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Masa STNK / KIR</label>
              <input
                type="date"
                value={vStnk}
                onChange={(e) => setVStnk(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
              />
            </div>
          </div>

          <input
            type="text"
            value={vCatatan}
            onChange={(e) => setVCatatan(e.target.value)}
            placeholder="Catatan kondisi unit / kelengkapan surat"
            className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
          />

          <div>
            <p className="text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
              <Camera className="w-3.5 h-3.5 text-slate-500" />
              Foto Unit Kendaraan (Opsional)
            </p>
            <LiveGpsCamera
              value={vFoto}
              onCapture={(res: WatermarkedCaptureResult) => setVFoto(res.photo)}
              noteText={`Armada ${vNopol || vNama || 'KDKMP'}`}
              badgeText="Armada GPS Cam"
              filePrefix={`armada_${editVehicle?.kode || 'baru'}`}
              compact
              readOnly={readOnly}
              onNotify={onNotify}
            />
          </div>

          <button
            type="submit"
            className="w-full min-h-[44px] rounded-xl bg-red-700 text-sm font-bold text-white hover:bg-red-800"
          >
            Simpan Data Kendaraan
          </button>
        </form>
      </Modal>
    </div>
  );
};
