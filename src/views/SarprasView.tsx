import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  MapPin,
  Plus,
  Search,
  Wrench,
  AlertTriangle,
} from 'lucide-react';
import type { AuditLog, SarprasItem } from '../types';
import { formatDateTimeID, getCurrentWIBText, isSafeHttpUrl } from '../lib/format';
import { LiveGpsCamera, type WatermarkedCaptureResult } from '../components/LiveGpsCamera';
import { Modal } from '../components/Modal';

export interface SarprasSavePayload {
  id?: string;
  nama: string;
  kategori: string;
  jumlah: number;
  lokasi: string;
  kondisi: SarprasItem['kondisi'];
  catatan: string;
  foto: string;
  lat?: number | null;
  lng?: number | null;
  alamat?: string;
  lastPhotoTimestamp?: string;
}

export interface SarprasInspectPayload {
  id: string;
  kondisi: SarprasItem['kondisi'];
  catatan: string;
  foto: string;
  lat?: number | null;
  lng?: number | null;
  alamat?: string;
  lastPhotoTimestamp?: string;
}

interface SarprasViewProps {
  items: SarprasItem[];
  activityLogs: AuditLog[];
  isAdmin?: boolean;
  readOnly: boolean;
  onSaveItem: (item: SarprasSavePayload) => void;
  onInspectItem: (payload: SarprasInspectPayload) => void;
  onDeleteItem: (id: string) => void;
  onOpenPhoto: (src: string, title: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

const emptyCaptureMeta = {
  lat: null as number | null,
  lng: null as number | null,
  alamat: '',
  timestampText: '',
};

export const SarprasView: React.FC<SarprasViewProps> = ({
  items,
  activityLogs,
  isAdmin = false,
  readOnly,
  onSaveItem,
  onInspectItem,
  onDeleteItem,
  onOpenPhoto,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [filterKondisi, setFilterKondisi] = useState<'Semua' | SarprasItem['kondisi']>('Semua');
  const [liveClock, setLiveClock] = useState(() => getCurrentWIBText());

  // Quick inline live camera panel
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickTargetId, setQuickTargetId] = useState<string>('__new__');
  const [quickNama, setQuickNama] = useState('');
  const [quickLokasi, setQuickLokasi] = useState('Area Koperasi');
  const [quickKategori, setQuickKategori] = useState('Peralatan Toko');
  const [quickKondisi, setQuickKondisi] = useState<SarprasItem['kondisi']>('Baik');
  const [quickCatatan, setQuickCatatan] = useState('');
  const [quickFoto, setQuickFoto] = useState('');
  const [quickMeta, setQuickMeta] = useState(emptyCaptureMeta);

  // Add / Edit modal
  const [editItem, setEditItem] = useState<SarprasItem | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [nama, setNama] = useState('');
  const [kategori, setKategori] = useState('Peralatan Toko');
  const [jumlah, setJumlah] = useState(1);
  const [lokasi, setLokasi] = useState('');
  const [kondisi, setKondisi] = useState<SarprasItem['kondisi']>('Baik');
  const [catatan, setCatatan] = useState('');
  const [foto, setFoto] = useState('');
  const [meta, setMeta] = useState(emptyCaptureMeta);

  // Inspect modal
  const [checkItem, setCheckItem] = useState<SarprasItem | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setLiveClock(getCurrentWIBText()), 1000);
    return () => clearInterval(timer);
  }, []);

  const stats = useMemo(() => {
    const totalAset = items.length;
    const totalUnit = items.reduce((s, x) => s + (Number(x.jumlah) || 0), 0);
    const baik = items.filter((x) => x.kondisi === 'Baik').length;
    const perbaikan = items.filter((x) => x.kondisi === 'Perlu Perbaikan').length;
    const rusak = items.filter((x) => x.kondisi === 'Rusak').length;
    const berfoto = items.filter((x) => Boolean(x.foto || x.driveUrl)).length;
    return { totalAset, totalUnit, baik, perbaikan, rusak, berfoto };
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(
      (s) =>
        (filterKondisi === 'Semua' || s.kondisi === filterKondisi) &&
        (!q ||
          s.nama.toLowerCase().includes(q) ||
          s.kode.toLowerCase().includes(q) ||
          s.lokasi.toLowerCase().includes(q) ||
          s.kategori.toLowerCase().includes(q))
    );
  }, [items, filterKondisi, search]);

  const selectedQuickItem = useMemo(
    () => (quickTargetId !== '__new__' ? items.find((i) => i.id === quickTargetId) || null : null),
    [items, quickTargetId]
  );

  const quickWatermarkNote = selectedQuickItem
    ? `Inspeksi ${selectedQuickItem.kode} · ${selectedQuickItem.nama} · ${quickKondisi}`
    : `${quickNama.trim() || 'Aset Baru'} · ${quickLokasi.trim() || 'KDKMP'} · ${quickKondisi}`;

  const formWatermarkNote = editItem
    ? `${nama.trim() || editItem.nama} (${editItem.kode}) · ${lokasi.trim() || editItem.lokasi} · ${kondisi}`
    : `${nama.trim() || 'Aset Baru'} · ${lokasi.trim() || 'KDKMP'} · ${kondisi}`;

  const checkWatermarkNote = checkItem
    ? `Inspeksi ${checkItem.kode} · ${checkItem.nama} · ${kondisi}`
    : 'Inspeksi Sarpras';

  const openAdd = () => {
    setEditItem(null);
    setNama('');
    setKategori('Peralatan Toko');
    setJumlah(1);
    setLokasi('');
    setKondisi('Baik');
    setCatatan('');
    setFoto('');
    setMeta(emptyCaptureMeta);
    setShowForm(true);
  };

  const openEdit = (item: SarprasItem) => {
    setEditItem(item);
    setNama(item.nama);
    setKategori(item.kategori);
    setJumlah(item.jumlah);
    setLokasi(item.lokasi);
    setKondisi(item.kondisi);
    setCatatan(item.catatan);
    setFoto(item.foto);
    setMeta({
      lat: item.lat ?? null,
      lng: item.lng ?? null,
      alamat: item.alamat || '',
      timestampText: item.lastPhotoTimestamp || '',
    });
    setShowForm(true);
  };

  const openCheck = (item: SarprasItem) => {
    setCheckItem(item);
    setKondisi(item.kondisi);
    setCatatan(item.catatan);
    setFoto(item.foto);
    setMeta({
      lat: item.lat ?? null,
      lng: item.lng ?? null,
      alamat: item.alamat || '',
      timestampText: item.lastPhotoTimestamp || '',
    });
  };

  const handleQuickCapture = (res: WatermarkedCaptureResult) => {
    setQuickFoto(res.photo);
    setQuickMeta({
      lat: res.lat,
      lng: res.lng,
      alamat: res.alamat,
      timestampText: res.timestampText,
    });
  };

  const handleModalCapture = (res: WatermarkedCaptureResult) => {
    setFoto(res.photo);
    setMeta({
      lat: res.lat,
      lng: res.lng,
      alamat: res.alamat,
      timestampText: res.timestampText,
    });
  };

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    if (!quickFoto) {
      onNotify('Ambil foto live ber-watermark terlebih dahulu.', 'warning');
      return;
    }

    if (selectedQuickItem) {
      onInspectItem({
        id: selectedQuickItem.id,
        kondisi: quickKondisi,
        catatan: quickCatatan.trim() || `Inspeksi live (${quickKondisi})`,
        foto: quickFoto,
        lat: quickMeta.lat,
        lng: quickMeta.lng,
        alamat: quickMeta.alamat,
        lastPhotoTimestamp: quickMeta.timestampText,
      });
    } else {
      if (!quickNama.trim()) {
        onNotify('Nama aset baru wajib diisi.', 'error');
        return;
      }
      onSaveItem({
        nama: quickNama.trim(),
        kategori: quickKategori.trim() || 'Peralatan Toko',
        jumlah: 1,
        lokasi: quickLokasi.trim() || 'Area Koperasi',
        kondisi: quickKondisi,
        catatan: quickCatatan.trim() || 'Dokumentasi live kamera Sarpras',
        foto: quickFoto,
        lat: quickMeta.lat,
        lng: quickMeta.lng,
        alamat: quickMeta.alamat,
        lastPhotoTimestamp: quickMeta.timestampText,
      });
    }

    setQuickFoto('');
    setQuickCatatan('');
    setQuickNama('');
    setQuickMeta(emptyCaptureMeta);
  };

  return (
    <div className="space-y-4">
      {/* Live KPI & Clock Strip */}
      <section className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden">
        <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Sarana &amp; Prasarana (Sarpras) Live</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Inventaris, inspeksi harian, dan dokumentasi kamera langsung dengan watermark GPS.
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs font-semibold text-slate-700">
            <span className="inline-flex items-center gap-1.5 text-emerald-700">
              <span className="w-2 h-2 rounded-full bg-emerald-600" />
              Aktif
            </span>
            <span className="inline-flex items-center gap-1 text-slate-500 tabular-nums">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              {liveClock}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
          <div className="px-4 py-3.5 sm:px-5">
            <p className="text-xs font-medium text-slate-500">Total Aset</p>
            <p className="mt-1 text-lg font-extrabold text-slate-900 tabular-nums">{stats.totalAset}</p>
          </div>
          <div className="px-4 py-3.5 sm:px-5">
            <p className="text-xs font-medium text-slate-500">Total Unit</p>
            <p className="mt-1 text-lg font-extrabold text-slate-900 tabular-nums">{stats.totalUnit}</p>
          </div>
          <div className="px-4 py-3.5 sm:px-5">
            <p className="text-xs font-medium text-emerald-700 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> Baik
            </p>
            <p className="mt-1 text-lg font-extrabold text-emerald-800 tabular-nums">{stats.baik}</p>
          </div>
          <div className="px-4 py-3.5 sm:px-5">
            <p className="text-xs font-medium text-amber-700 flex items-center gap-1">
              <Wrench className="w-3.5 h-3.5" /> Perlu Perbaikan
            </p>
            <p className="mt-1 text-lg font-extrabold text-amber-800 tabular-nums">{stats.perbaikan}</p>
          </div>
          <div className="px-4 py-3.5 sm:px-5 col-span-2 sm:col-span-1">
            <p className="text-xs font-medium text-red-700 flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" /> Rusak ({stats.berfoto} foto)
            </p>
            <p className="mt-1 text-lg font-extrabold text-red-800 tabular-nums">{stats.rusak}</p>
          </div>
        </div>
      </section>

      {/* Inline Search, Filter & Action Bar */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari aset, kode, kategori, atau lokasi..."
            className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={filterKondisi}
            onChange={(e) => setFilterKondisi(e.target.value as 'Semua' | SarprasItem['kondisi'])}
            className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 focus:bg-white"
          >
            <option value="Semua">Semua Kondisi</option>
            <option value="Baik">Baik</option>
            <option value="Perlu Perbaikan">Perlu Perbaikan</option>
            <option value="Rusak">Rusak</option>
          </select>
          <button
            type="button"
            disabled={readOnly}
            onClick={() => setQuickOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 min-h-[42px] rounded-xl border px-3.5 py-2 text-xs font-semibold whitespace-nowrap disabled:opacity-45 transition-colors ${
              quickOpen
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            {quickOpen ? 'Tutup Kamera Live' : 'Kamera Live'}
          </button>
          <button
            type="button"
            disabled={readOnly}
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 min-h-[42px] rounded-xl bg-red-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-45 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Tambah Aset
          </button>
        </div>
      </div>

      {/* Inline Live Camera + GPS Watermark Panel */}
      {quickOpen && (
        <form
          onSubmit={handleQuickSubmit}
          className="rounded-2xl border border-slate-300 bg-white p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start"
        >
          <div className="lg:col-span-7">
            <LiveGpsCamera
              value={quickFoto}
              onCapture={handleQuickCapture}
              noteText={quickWatermarkNote}
              badgeText="Sarpras GPS Cam"
              filePrefix={selectedQuickItem ? `sarpras_${selectedQuickItem.kode}` : 'sarpras_baru'}
              readOnly={readOnly}
              autoStart
              onNotify={onNotify}
            />
          </div>
          <div className="lg:col-span-5 space-y-3">
            <div>
              <h4 className="text-sm font-bold text-slate-900">Dokumentasi &amp; Inspeksi Cepat (Live)</h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Pilih aset untuk inspeksi langsung atau tambah aset baru dari foto watermark ini.
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Target Aset</label>
              <select
                value={quickTargetId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setQuickTargetId(nextId);
                  const found = items.find((i) => i.id === nextId);
                  if (found) setQuickKondisi(found.kondisi);
                }}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
              >
                <option value="__new__">+ Tambah Aset Baru</option>
                {items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.kode} — {item.nama} ({item.lokasi})
                  </option>
                ))}
              </select>
            </div>

            {quickTargetId === '__new__' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Aset</label>
                  <input
                    type="text"
                    required
                    value={quickNama}
                    onChange={(e) => setQuickNama(e.target.value)}
                    placeholder="Contoh: Showcase Minuman 2 Pintu"
                    className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Kategori</label>
                    <input
                      type="text"
                      value={quickKategori}
                      onChange={(e) => setQuickKategori(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Lokasi</label>
                    <input
                      type="text"
                      value={quickLokasi}
                      onChange={(e) => setQuickLokasi(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Kondisi Saat Ini</label>
              <select
                value={quickKondisi}
                onChange={(e) => setQuickKondisi(e.target.value as SarprasItem['kondisi'])}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
              >
                <option value="Baik">Baik</option>
                <option value="Perlu Perbaikan">Perlu Perbaikan</option>
                <option value="Rusak">Rusak</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan</label>
              <input
                type="text"
                value={quickCatatan}
                onChange={(e) => setQuickCatatan(e.target.value)}
                placeholder="Keterangan kondisi fisik aset"
                className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
              />
            </div>
            <button
              type="submit"
              disabled={readOnly || !quickFoto}
              className="w-full min-h-[44px] rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-45"
            >
              {selectedQuickItem ? 'Simpan Inspeksi Live' : 'Simpan Aset Baru'}
            </button>
          </div>
        </form>
      )}

      {/* Asset Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Tidak ada aset yang sesuai filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((s) => {
            const statusTextTone =
              s.kondisi === 'Baik'
                ? 'text-emerald-700'
                : s.kondisi === 'Rusak'
                  ? 'text-red-700'
                  : 'text-amber-700';
            const statusDotTone =
              s.kondisi === 'Baik'
                ? 'bg-emerald-500'
                : s.kondisi === 'Rusak'
                  ? 'bg-red-500'
                  : 'bg-amber-500';
            return (
              <div key={s.id} className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-col gap-3">
                <div className="flex items-start gap-3">
                  {s.foto ? (
                    <button
                      type="button"
                      onClick={() => onOpenPhoto(s.foto, `Sarpras_${s.kode}`)}
                      className="w-16 h-16 rounded-xl overflow-hidden border border-slate-200 shrink-0 bg-slate-100 hover:opacity-90"
                    >
                      <img src={s.foto} alt={s.nama} className="w-full h-full object-cover" />
                    </button>
                  ) : s.driveUrl && isSafeHttpUrl(s.driveUrl) ? (
                    <a
                      href={s.driveUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-16 h-16 rounded-xl border border-blue-200 bg-blue-50 text-blue-700 text-[10px] font-bold flex items-center justify-center text-center shrink-0"
                    >
                      Drive
                    </a>
                  ) : (
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => openCheck(s)}
                      className="w-16 h-16 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-slate-500 text-[10px] font-semibold flex flex-col items-center justify-center gap-1 shrink-0 hover:bg-slate-100 disabled:opacity-60"
                    >
                      <Camera className="w-4 h-4" />
                      Foto
                    </button>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono text-[11px] text-slate-400">{s.kode}</span>
                      <span className={`inline-flex items-center gap-1.5 font-bold text-[11px] ${statusTextTone}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${statusDotTone}`} />
                        {s.kondisi}
                      </span>
                    </div>
                    <h4 className="mt-1 text-sm font-bold text-slate-900 truncate">{s.nama}</h4>
                    <p className="mt-0.5 text-xs text-slate-500 truncate">
                      {s.kategori} · {s.jumlah} unit · {s.lokasi}
                    </p>
                  </div>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">{s.catatan || '-'}</p>

                {typeof s.lat === 'number' && typeof s.lng === 'number' && (
                  <p className="text-[11px] text-slate-400 font-mono flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-red-600 shrink-0" />
                    {s.lat.toFixed(6)}, {s.lng.toFixed(6)}
                  </p>
                )}

                <div className="mt-auto pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 tabular-nums truncate">
                    {s.lastPhotoTimestamp || `Cek: ${s.tglCekTerakhir || '-'}`}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => openEdit(s)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => openCheck(s)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-45"
                    >
                      <Camera className="w-3 h-3" />
                      Cek
                    </button>
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => onDeleteItem(s.id)}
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

      {/* Live Sarpras Activity & Inspection History — Khusus Admin */}
      {isAdmin && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">Log Aktivitas &amp; Inspeksi Sarpras (Live)</h3>
            <span className="text-xs text-slate-500 tabular-nums">{activityLogs.length} aktivitas</span>
          </div>
          <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto clean-scroll">
            {activityLogs.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                Belum ada aktivitas inspeksi Sarpras. Setiap perubahan langsung tercatat di sini.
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

      {/* Add / Edit Aset Modal with Live GPS Camera */}
      <Modal
        open={showForm}
        title={editItem ? `Edit Aset — ${editItem.kode}` : 'Tambah Aset Sarpras'}
        onClose={() => setShowForm(false)}
        maxWidth="max-w-lg"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSaveItem({
              id: editItem?.id,
              nama: nama.trim(),
              kategori: kategori.trim(),
              jumlah: Math.max(1, jumlah),
              lokasi: lokasi.trim(),
              kondisi,
              catatan: catatan.trim(),
              foto,
              lat: meta.lat,
              lng: meta.lng,
              alamat: meta.alamat,
              lastPhotoTimestamp: meta.timestampText,
            });
            setShowForm(false);
          }}
          className="space-y-3"
        >
          <input
            type="text"
            required
            value={nama}
            onChange={(e) => setNama(e.target.value)}
            placeholder="Nama aset"
            className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
          />
          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="text"
              required
              value={kategori}
              onChange={(e) => setKategori(e.target.value)}
              placeholder="Kategori"
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            />
            <input
              type="number"
              min={1}
              required
              value={jumlah}
              onChange={(e) => setJumlah(Math.max(1, parseInt(e.target.value, 10) || 1))}
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              required
              value={lokasi}
              onChange={(e) => setLokasi(e.target.value)}
              placeholder="Lokasi aset"
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            />
            <select
              value={kondisi}
              onChange={(e) => setKondisi(e.target.value as SarprasItem['kondisi'])}
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            >
              <option value="Baik">Baik</option>
              <option value="Perlu Perbaikan">Perlu Perbaikan</option>
              <option value="Rusak">Rusak</option>
            </select>
          </div>
          <input
            type="text"
            value={catatan}
            onChange={(e) => setCatatan(e.target.value)}
            placeholder="Catatan kondisi"
            className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
          />

          <LiveGpsCamera
            value={foto}
            onCapture={handleModalCapture}
            noteText={formWatermarkNote}
            badgeText="Sarpras GPS Cam"
            filePrefix={editItem ? `sarpras_${editItem.kode}` : 'sarpras_aset'}
            compact
            readOnly={readOnly}
            onNotify={onNotify}
          />

          <button
            type="submit"
            className="w-full min-h-[44px] rounded-xl bg-red-700 text-sm font-bold text-white hover:bg-red-800"
          >
            Simpan Aset
          </button>
        </form>
      </Modal>

      {/* Daily Inspection Modal with Live GPS Camera */}
      <Modal
        open={Boolean(checkItem)}
        title={`Inspeksi Live — ${checkItem?.kode || ''}`}
        onClose={() => setCheckItem(null)}
        maxWidth="max-w-lg"
      >
        {checkItem && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onInspectItem({
                id: checkItem.id,
                kondisi,
                catatan: catatan.trim(),
                foto,
                lat: meta.lat,
                lng: meta.lng,
                alamat: meta.alamat,
                lastPhotoTimestamp: meta.timestampText,
              });
              setCheckItem(null);
            }}
            className="space-y-3"
          >
            <p className="text-xs text-slate-700 font-bold">
              {checkItem.nama} <span className="font-normal text-slate-500">· {checkItem.lokasi}</span>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <select
                value={kondisi}
                onChange={(e) => setKondisi(e.target.value as SarprasItem['kondisi'])}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
              >
                <option value="Baik">Baik</option>
                <option value="Perlu Perbaikan">Perlu Perbaikan</option>
                <option value="Rusak">Rusak</option>
              </select>
              <input
                type="text"
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
                placeholder="Hasil inspeksi"
                className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
              />
            </div>

            <LiveGpsCamera
              value={foto}
              onCapture={handleModalCapture}
              noteText={checkWatermarkNote}
              badgeText="Sarpras GPS Cam"
              filePrefix={`inspeksi_${checkItem.kode}`}
              compact
              autoStart
              readOnly={readOnly}
              onNotify={onNotify}
            />

            <button
              type="submit"
              className="w-full min-h-[44px] rounded-xl bg-emerald-700 text-sm font-bold text-white hover:bg-emerald-800"
            >
              Simpan Inspeksi
            </button>
          </form>
        )}
      </Modal>
    </div>
  );
};
