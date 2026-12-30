import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Check,
  Download,
  ImagePlus,
  Loader2,
  MapPin,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  SwitchCamera,
  X,
} from 'lucide-react';
import { cleanFileName, downloadDataUrl, formatMapCameraTime, getWibParts } from '../lib/format';
import {
  GINTANGAN_PRESET,
  loadOsmTileImage,
  renderGpsWatermarkCanvas,
  reverseGeocodeCoords,
} from '../lib/gpsWatermark';

export interface WatermarkedCaptureResult {
  photo: string;
  lat: number | null;
  lng: number | null;
  alamat: string;
  wilayah: string;
  timestampText: string;
  reWatermark?: boolean;
}

interface LiveGpsCameraProps {
  value: string;
  onCapture: (result: WatermarkedCaptureResult) => void;
  noteText: string;
  badgeText?: string;
  filePrefix?: string;
  readOnly?: boolean;
  autoStart?: boolean;
  compact?: boolean;
  initialFacingMode?: 'environment' | 'user';
  allowLocationEdit?: boolean;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const LiveGpsCamera: React.FC<LiveGpsCameraProps> = ({
  value,
  onCapture,
  noteText,
  badgeText = 'GPS Map Camera',
  filePrefix = 'sarpras',
  readOnly = false,
  autoStart = false,
  compact = false,
  initialFacingMode = 'environment',
  allowLocationEdit = true,
  onNotify,
}) => {
  const initialWib = getWibParts(new Date());
  const [dateStr, setDateStr] = useState(initialWib.dateStr);
  const [timeStr, setTimeStr] = useState(initialWib.timeStr);

  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [wilayah, setWilayah] = useState('Blimbingsari, Banyuwangi');
  const [negara, setNegara] = useState('Indonesia');
  const [alamat, setAlamat] = useState('');
  const [gpsTone, setGpsTone] = useState<'ok' | 'warn' | 'err'>('warn');
  const [gpsText, setGpsText] = useState('Mendeteksi koordinat GPS...');
  const [isCustomGeo, setIsCustomGeo] = useState(false);

  // Geolocation editor state
  const [showGeoEditor, setShowGeoEditor] = useState(false);
  const [draftWilayah, setDraftWilayah] = useState('');
  const [draftNegara, setDraftNegara] = useState('Indonesia');
  const [draftAlamat, setDraftAlamat] = useState('');
  const [draftLat, setDraftLat] = useState('');
  const [draftLng, setDraftLng] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);

  const [streaming, setStreaming] = useState(false);
  const [startingCam, setStartingCam] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>(initialFacingMode);
  const [camError, setCamError] = useState('');
  const [mapPreviewUrl, setMapPreviewUrl] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mapImgRef = useRef<HTMLImageElement | null>(null);
  const capturedSourceRef = useRef<{ source: HTMLCanvasElement; w: number; h: number } | null>(null);
  const capturedWibRef = useRef<{ dateStr: string; timeStr: string } | null>(null);
  const lastGeoKeyRef = useRef('');
  const manualGeoOverrideRef = useRef(false);
  const watchIdRef = useRef<number | null>(null);
  const cancelTileRef = useRef<(() => void) | null>(null);
  const cameraReqIdRef = useRef(0);

  const stopStream = useCallback(() => {
    cameraReqIdRef.current += 1;
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setStreaming(false);
  }, []);

  const loadTile = useCallback((la: number, ln: number, onDone?: (img: HTMLImageElement | null) => void) => {
    if (cancelTileRef.current) cancelTileRef.current();
    cancelTileRef.current = loadOsmTileImage(la, ln, (img) => {
      mapImgRef.current = img;
      setMapPreviewUrl(img ? img.src : '');
      onDone?.(img);
    });
  }, []);

  const burnWatermarkFromSource = useCallback(
    (
      source: CanvasImageSource,
      w: number,
      h: number,
      override?: {
        wilayah: string;
        negara: string;
        alamat: string;
        lat: string;
        lng: string;
        mapImg: HTMLImageElement | null;
        dateStr?: string;
        timeStr?: string;
        reWatermark?: boolean;
      }
    ) => {
      const cv = canvasRef.current;
      if (!cv) return false;
      const wib =
        override?.dateStr && override?.timeStr
          ? { dateStr: override.dateStr, timeStr: override.timeStr }
          : getWibParts(new Date());
      const useWilayah = override ? override.wilayah : wilayah;
      const useNegara = override ? override.negara : negara;
      const useAlamat = override ? override.alamat : alamat;
      const useLat = override ? override.lat : lat;
      const useLng = override ? override.lng : lng;
      const useMap = override ? override.mapImg : mapImgRef.current;

      const dataUrl = renderGpsWatermarkCanvas({
        source,
        sourceWidth: w,
        sourceHeight: h,
        canvas: cv,
        mapImg: useMap,
        badgeText,
        wilayah: useWilayah,
        negara: useNegara,
        alamat: useAlamat,
        lat: useLat,
        lng: useLng,
        dateStr: wib.dateStr,
        timeStr: wib.timeStr,
        noteText,
        mirrorHorizontal: false,
      });
      if (!dataUrl) {
        onNotify('Gagal memproses watermark foto.', 'error');
        return false;
      }
      capturedWibRef.current = wib;
      onCapture({
        photo: dataUrl,
        lat: useLat !== '' && Number.isFinite(Number(useLat)) ? Number(useLat) : null,
        lng: useLng !== '' && Number.isFinite(Number(useLng)) ? Number(useLng) : null,
        alamat: useAlamat,
        wilayah: useWilayah,
        timestampText: formatMapCameraTime(wib.dateStr, wib.timeStr),
        ...(override?.reWatermark ? { reWatermark: true } : {}),
      });
      return true;
    },
    [alamat, badgeText, lat, lng, negara, noteText, onCapture, onNotify, wilayah]
  );

  const reWatermarkIfPresent = useCallback(
    (nextGeo: {
      wilayah: string;
      negara: string;
      alamat: string;
      lat: string;
      lng: string;
      mapImg: HTMLImageElement | null;
    }) => {
      if (!capturedSourceRef.current || !value) return false;
      const { source, w, h } = capturedSourceRef.current;
      return burnWatermarkFromSource(source, w, h, {
        ...nextGeo,
        dateStr: capturedWibRef.current?.dateStr,
        timeStr: capturedWibRef.current?.timeStr,
        reWatermark: true,
      });
    },
    [burnWatermarkFromSource, value]
  );

  const applyPreset = useCallback(() => {
    manualGeoOverrideRef.current = true;
    setIsCustomGeo(true);
    const nextLat = String(GINTANGAN_PRESET.lat);
    const nextLng = String(GINTANGAN_PRESET.lng);
    setLat(nextLat);
    setLng(nextLng);
    setWilayah(GINTANGAN_PRESET.wilayah);
    setNegara(GINTANGAN_PRESET.negara);
    setAlamat(GINTANGAN_PRESET.alamat);
    setDraftLat(nextLat);
    setDraftLng(nextLng);
    setDraftWilayah(GINTANGAN_PRESET.wilayah);
    setDraftNegara(GINTANGAN_PRESET.negara);
    setDraftAlamat(GINTANGAN_PRESET.alamat);
    setGpsTone('ok');
    setGpsText('Preset KDKMP Gintangan Blimbingsari, Banyuwangi aktif');
    if (GINTANGAN_PRESET.lat !== null && GINTANGAN_PRESET.lng !== null) {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        reWatermarkIfPresent({
          wilayah: GINTANGAN_PRESET.wilayah,
          negara: GINTANGAN_PRESET.negara,
          alamat: GINTANGAN_PRESET.alamat,
          lat: nextLat,
          lng: nextLng,
          mapImg: mapImgRef.current,
        });
      }, 1500);
      loadTile(GINTANGAN_PRESET.lat, GINTANGAN_PRESET.lng, (img) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        reWatermarkIfPresent({
          wilayah: GINTANGAN_PRESET.wilayah,
          negara: GINTANGAN_PRESET.negara,
          alamat: GINTANGAN_PRESET.alamat,
          lat: nextLat,
          lng: nextLng,
          mapImg: img,
        });
      });
    }
  }, [loadTile, reWatermarkIfPresent]);

  const startGps = useCallback(
    (forceLive = false) => {
      if (forceLive) {
        manualGeoOverrideRef.current = false;
        setIsCustomGeo(false);
        lastGeoKeyRef.current = '';
      }
      if (!navigator.geolocation) {
        if (!manualGeoOverrideRef.current) {
          setGpsTone('err');
          setGpsText('GPS tidak didukung — gunakan Edit Lokasi atau Preset Gintangan');
        }
        return;
      }
      if (watchIdRef.current !== null) {
        try {
          navigator.geolocation.clearWatch(watchIdRef.current);
        } catch {
          // ignore
        }
      }
      if (!manualGeoOverrideRef.current) {
        setGpsTone('warn');
        setGpsText('Mengambil lokasi GPS...');
      }

      const onPos = async (pos: GeolocationPosition) => {
        if (manualGeoOverrideRef.current) return;
        const la = Number(pos.coords.latitude.toFixed(6));
        const ln = Number(pos.coords.longitude.toFixed(6));
        setLat(String(la));
        setLng(String(ln));
        setGpsTone('ok');
        setGpsText(`GPS live: ${la}, ${ln} (±${Math.round(pos.coords.accuracy)} m)`);
        loadTile(la, ln);

        const key = `${la.toFixed(4)},${ln.toFixed(4)}`;
        if (key !== lastGeoKeyRef.current) {
          lastGeoKeyRef.current = key;
          const geo = await reverseGeocodeCoords(la, ln);
          if (manualGeoOverrideRef.current) return;
          setAlamat(geo.displayName);
          setWilayah(geo.wilayah);
          setNegara(geo.negara);
        }
      };

      navigator.geolocation.getCurrentPosition(
        onPos,
        () => {
          if (manualGeoOverrideRef.current) return;
          setGpsTone('warn');
          setGpsText('Izin GPS belum aktif — gunakan Edit Lokasi atau Preset Gintangan');
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
      );
      watchIdRef.current = navigator.geolocation.watchPosition(onPos, () => {}, {
        enableHighAccuracy: true,
        timeout: 25000,
        maximumAge: 15000,
      });
    },
    [loadTile]
  );

  const openGeoEditor = () => {
    setDraftWilayah(wilayah);
    setDraftNegara(negara || 'Indonesia');
    setDraftAlamat(alamat);
    setDraftLat(lat);
    setDraftLng(lng);
    setShowGeoEditor(true);
  };

  const handleLookupAddress = async () => {
    const la = Number(draftLat.trim().replace(',', '.'));
    const ln = Number(draftLng.trim().replace(',', '.'));
    if (!draftLat.trim() || !draftLng.trim() || !Number.isFinite(la) || !Number.isFinite(ln)) {
      onNotify('Isi Latitude dan Longitude yang valid terlebih dahulu.', 'warning');
      return;
    }
    if (la < -90 || la > 90 || ln < -180 || ln > 180) {
      onNotify('Koordinat di luar jangkauan (Lat -90..90, Long -180..180).', 'warning');
      return;
    }
    setLookupLoading(true);
    try {
      const geo = await reverseGeocodeCoords(la, ln);
      setDraftWilayah(geo.wilayah);
      setDraftNegara(geo.negara);
      setDraftAlamat(geo.displayName);
      loadTile(la, ln);
      onNotify('Alamat berhasil ditemukan dari koordinat.', 'success');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleApplyGeoEdit = () => {
    const nextWilayah = draftWilayah.trim() || 'Lokasi GPS';
    const nextNegara = draftNegara.trim() || 'Indonesia';
    const nextAlamat = draftAlamat.trim();
    const rawLat = draftLat.trim().replace(',', '.');
    const rawLng = draftLng.trim().replace(',', '.');

    let finalLat = '';
    let finalLng = '';
    if (rawLat !== '' || rawLng !== '') {
      const la = Number(rawLat);
      const ln = Number(rawLng);
      if (
        rawLat === '' ||
        rawLng === '' ||
        !Number.isFinite(la) ||
        !Number.isFinite(ln) ||
        la < -90 ||
        la > 90 ||
        ln < -180 ||
        ln > 180
      ) {
        onNotify('Koordinat Lat/Long tidak valid. Contoh: -8.338872 dan 114.307032.', 'error');
        return;
      }
      finalLat = la.toFixed(6);
      finalLng = ln.toFixed(6);
    }

    manualGeoOverrideRef.current = true;
    setIsCustomGeo(true);
    setWilayah(nextWilayah);
    setNegara(nextNegara);
    setAlamat(nextAlamat);
    setLat(finalLat);
    setLng(finalLng);
    setGpsTone('ok');
    setGpsText(
      `Lokasi watermark diedit: ${nextWilayah}${finalLat && finalLng ? ` (${finalLat}, ${finalLng})` : ''}`
    );
    setShowGeoEditor(false);

    const finalize = (img: HTMLImageElement | null) => {
      const updated = reWatermarkIfPresent({
        wilayah: nextWilayah,
        negara: nextNegara,
        alamat: nextAlamat,
        lat: finalLat,
        lng: finalLng,
        mapImg: img,
      });
      onNotify(
        updated
          ? 'Lokasi geolocation pada watermark foto berhasil diperbarui.'
          : 'Lokasi watermark disimpan dan akan diterapkan saat foto diambil / diunggah.'
      );
    };

    if (finalLat && finalLng) {
      const la = Number(finalLat);
      const ln = Number(finalLng);
      const coordChanged = finalLat !== lat || finalLng !== lng || !mapImgRef.current;
      if (coordChanged) {
        let settled = false;
        const timer = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          finalize(mapImgRef.current);
        }, 1800);
        loadTile(la, ln, (img) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          finalize(img);
        });
      } else {
        finalize(mapImgRef.current);
      }
    } else {
      mapImgRef.current = null;
      setMapPreviewUrl('');
      finalize(null);
    }
  };

  const handleUseRealGps = () => {
    setShowGeoEditor(false);
    startGps(true);
    onNotify('Menggunakan kembali lokasi GPS asli perangkat.', 'info');
  };

  const startCamera = useCallback(
    async (mode: 'environment' | 'user' = facingMode) => {
      if (readOnly) return;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCamError('Kamera langsung tidak tersedia di browser ini. Gunakan tombol Upload / Galeri.');
        onNotify('Gunakan Upload / Galeri karena kamera langsung tidak tersedia.', 'warning');
        return;
      }
      stopStream();
      const reqId = cameraReqIdRef.current;
      setCamError('');
      setStartingCam(true);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        if (reqId !== cameraReqIdRef.current) {
          for (const track of stream.getTracks()) {
            try {
              track.stop();
            } catch {
              // ignore
            }
          }
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          try {
            await videoRef.current.play();
          } catch {
            // Safari/iOS may reject play() with AbortError during rapid switching; autoPlay handles it
          }
        }
        if (reqId === cameraReqIdRef.current) {
          setStreaming(true);
        }
      } catch (err) {
        if (reqId !== cameraReqIdRef.current) return;
        const msg =
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Izin kamera ditolak. Izinkan kamera atau gunakan tombol Upload / Galeri.'
            : 'Kamera gagal dibuka. Gunakan tombol Upload / Galeri sebagai cadangan.';
        setCamError(msg);
        onNotify(msg, 'warning');
      } finally {
        if (reqId === cameraReqIdRef.current) {
          setStartingCam(false);
        }
      }
    },
    [facingMode, onNotify, readOnly, stopStream]
  );

  const flipCamera = useCallback(() => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    if (streaming) {
      void startCamera(next);
    }
  }, [facingMode, startCamera, streaming]);

  // Live WIB ticking clock
  useEffect(() => {
    const timer = setInterval(() => {
      const w = getWibParts(new Date());
      setDateStr(w.dateStr);
      setTimeStr(w.timeStr);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Auto GPS watch
  useEffect(() => {
    startGps();
    return () => {
      if (watchIdRef.current !== null) {
        try {
          navigator.geolocation.clearWatch(watchIdRef.current);
        } catch {
          // ignore
        }
      }
      if (cancelTileRef.current) cancelTileRef.current();
    };
  }, [startGps]);

  // Optional auto-start live camera
  useEffect(() => {
    if (autoStart && !value && !readOnly) {
      void startCamera(facingMode);
    }
    return () => {
      stopStream();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const copySourceToOffscreenCanvas = (src: CanvasImageSource, w: number, h: number): HTMLCanvasElement | null => {
    if (w <= 0 || h <= 0) return null;
    const maxCap = 1440;
    let cw = w;
    let ch = h;
    if (cw > maxCap || ch > maxCap) {
      if (cw > ch) {
        ch = Math.round((ch * maxCap) / cw);
        cw = maxCap;
      } else {
        cw = Math.round((cw * maxCap) / ch);
        ch = maxCap;
      }
    }
    const snap = document.createElement('canvas');
    snap.width = cw;
    snap.height = ch;
    const sctx = snap.getContext('2d');
    if (!sctx) return null;
    sctx.drawImage(src, 0, 0, cw, ch);
    return snap;
  };

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video || !streaming) return;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) {
      onNotify('Tunggu sebentar hingga kamera siap.', 'warning');
      return;
    }
    const snap = document.createElement('canvas');
    snap.width = vw;
    snap.height = vh;
    const sctx = snap.getContext('2d');
    if (!sctx) return;
    if (facingMode === 'user') {
      sctx.translate(vw, 0);
      sctx.scale(-1, 1);
    }
    sctx.drawImage(video, 0, 0, vw, vh);
    stopStream();
    capturedSourceRef.current = { source: snap, w: vw, h: vh };
    const ok = burnWatermarkFromSource(snap, vw, vh);
    if (ok) onNotify('Foto live dengan watermark GPS berhasil diambil.');
  };

  const handleUploadFallback = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || readOnly) return;

    stopStream();
    if (typeof createImageBitmap === 'function') {
      try {
        const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
        const snap = copySourceToOffscreenCanvas(bmp, bmp.width, bmp.height);
        bmp.close?.();
        if (snap) {
          capturedSourceRef.current = { source: snap, w: snap.width, h: snap.height };
          const ok = burnWatermarkFromSource(snap, snap.width, snap.height);
          if (ok) onNotify('Foto galeri diberi watermark GPS. Anda dapat mengedit lokasi bila perlu.');
          return;
        }
      } catch {
        // fallback below
      }
    }

    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const snap = copySourceToOffscreenCanvas(img, img.naturalWidth || img.width, img.naturalHeight || img.height);
      URL.revokeObjectURL(url);
      if (snap) {
        capturedSourceRef.current = { source: snap, w: snap.width, h: snap.height };
        const ok = burnWatermarkFromSource(snap, snap.width, snap.height);
        if (ok) onNotify('Foto galeri diberi watermark GPS. Anda dapat mengedit lokasi bila perlu.');
      } else {
        onNotify('Gagal memproses gambar.', 'error');
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      onNotify('Gagal memuat gambar.', 'error');
    };
    img.src = url;
  };

  const handleRetake = () => {
    capturedSourceRef.current = null;
    capturedWibRef.current = null;
    void startCamera(facingMode);
  };

  const handleShareOrSave = async () => {
    if (!value) return;
    const fname = `${cleanFileName(filePrefix)}_${Date.now()}.jpg`;
    if (navigator.canShare) {
      try {
        const res = await fetch(value);
        const blob = await res.blob();
        const file = new File([blob], fname, { type: 'image/jpeg' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: badgeText });
          return;
        }
      } catch {
        // fallback download
      }
    }
    downloadDataUrl(value, fname);
    onNotify('Foto watermark diunduh.');
  };

  const latDisplay = lat !== '' && Number.isFinite(Number(lat)) ? Number(lat).toFixed(6) : '-';
  const lngDisplay = lng !== '' && Number.isFinite(Number(lng)) ? Number(lng).toFixed(6) : '-';

  return (
    <div className="space-y-2.5">
      <canvas ref={canvasRef} className="hidden" />

      {/* Live GPS status bar */}
      <div
        className={`rounded-xl border px-3 py-2 text-[11px] font-medium flex flex-wrap items-center justify-between gap-2 ${
          gpsTone === 'ok'
            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
            : gpsTone === 'warn'
              ? 'border-amber-200 bg-amber-50 text-amber-800'
              : 'border-red-200 bg-red-50 text-red-800'
        }`}
      >
        <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
          <MapPin className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{gpsText}</span>
        </span>
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {allowLocationEdit && !readOnly && (
            <button
              type="button"
              onClick={() => (showGeoEditor ? setShowGeoEditor(false) : openGeoEditor())}
              className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold inline-flex items-center gap-1 ${
                showGeoEditor
                  ? 'border-slate-800 bg-slate-900 text-white'
                  : 'border-current/25 bg-white/85 hover:bg-white'
              }`}
            >
              <Pencil className="w-3 h-3" />
              Edit Lokasi
            </button>
          )}
          <button
            type="button"
            onClick={() => startGps(true)}
            title="Deteksi ulang GPS asli perangkat"
            className="rounded-md border border-current/25 bg-white/70 px-2 py-0.5 text-[10px] font-semibold hover:bg-white"
          >
            <RefreshCw className="w-3 h-3 inline mr-1" />
            GPS
          </button>
          <button
            type="button"
            onClick={applyPreset}
            className="rounded-md border border-current/25 bg-white/70 px-2 py-0.5 text-[10px] font-semibold hover:bg-white"
          >
            Preset Gintangan
          </button>
        </div>
      </div>

      {/* Inline Geolocation Watermark Editor */}
      {allowLocationEdit && !readOnly && showGeoEditor && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="font-bold text-slate-900 inline-flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-red-700" />
              Edit Lokasi Geolocation Watermark
            </p>
            <button
              type="button"
              onClick={() => setShowGeoEditor(false)}
              className="p-1 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-200/70"
              aria-label="Tutup editor lokasi"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-[11px] text-slate-600 leading-relaxed">
            Berlaku untuk kamera live maupun upload galeri.{' '}
            {capturedSourceRef.current && value
              ? 'Klik Terapkan untuk langsung memperbarui watermark pada foto di bawah.'
              : 'Atur lokasi sebelum memotret atau sesudah foto diambil.'}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Nama Lokasi / Wilayah (Judul Watermark)
              </label>
              <input
                type="text"
                value={draftWilayah}
                onChange={(e) => setDraftWilayah(e.target.value)}
                placeholder="Contoh: Blimbingsari, Banyuwangi"
                className="w-full min-h-[38px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-red-700"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Negara</label>
              <input
                type="text"
                value={draftNegara}
                onChange={(e) => setDraftNegara(e.target.value)}
                placeholder="Indonesia"
                className="w-full min-h-[38px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-red-700"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Alamat Lengkap pada Watermark
            </label>
            <textarea
              rows={2}
              value={draftAlamat}
              onChange={(e) => setDraftAlamat(e.target.value)}
              placeholder="Contoh: Jl. Raya Gintangan, Dusun Krajan, Blimbingsari, Banyuwangi 68462"
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 resize-y focus:border-red-700"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Latitude
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={draftLat}
                onChange={(e) => setDraftLat(e.target.value)}
                placeholder="-8.338872"
                className="w-full min-h-[38px] rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs text-slate-900 focus:border-red-700"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Longitude
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={draftLng}
                onChange={(e) => setDraftLng(e.target.value)}
                placeholder="114.307032"
                className="w-full min-h-[38px] rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs text-slate-900 focus:border-red-700"
              />
            </div>
            <div className="sm:col-span-4">
              <button
                type="button"
                disabled={lookupLoading}
                onClick={() => void handleLookupAddress()}
                className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                {lookupLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Search className="w-3.5 h-3.5" />
                )}
                Cari Alamat
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={applyPreset}
                className="min-h-[34px] rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                Preset Gintangan
              </button>
              {isCustomGeo && (
                <button
                  type="button"
                  onClick={handleUseRealGps}
                  className="min-h-[34px] rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Pakai GPS Asli
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={handleApplyGeoEdit}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-3.5 text-xs font-bold text-white hover:bg-red-800"
            >
              <Check className="w-3.5 h-3.5" />
              Terapkan ke Watermark
            </button>
          </div>
        </div>
      )}

      {/* Live Viewfinder / Captured Preview */}
      <div
        className={`relative w-full overflow-hidden rounded-2xl border border-slate-300 bg-slate-950 ${
          compact ? 'aspect-[4/3]' : 'aspect-[4/3] sm:aspect-video'
        }`}
      >
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className={`w-full h-full object-cover ${streaming ? 'block' : 'hidden'} ${
            facingMode === 'user' ? '-scale-x-100' : ''
          }`}
        />

        {/* Live HUD watermark preview over video stream */}
        {streaming && (
          <>
            <div className="absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full bg-red-700/90 px-2.5 py-1 text-[10px] font-bold text-white tracking-wide">
              <span className="w-2 h-2 rounded-full bg-white" />
              LIVE
            </div>
            <div className="absolute top-2.5 right-2.5 rounded-md bg-slate-950/80 px-2.5 py-1 text-[10px] font-bold text-white">
              {badgeText}
            </div>
            <div className="absolute inset-x-2.5 bottom-2.5 flex items-end gap-2 pointer-events-none">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-md overflow-hidden border border-white/70 bg-slate-800 shrink-0 relative">
                {mapPreviewUrl ? (
                  <img
                    src={mapPreviewUrl}
                    alt="Peta mini"
                    className="w-full h-full object-cover"
                    crossOrigin="anonymous"
                  />
                ) : (
                  <div className="w-full h-full bg-slate-800" />
                )}
                <span className="w-2.5 h-2.5 rounded-full bg-red-600 border border-white absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" />
              </div>
              <div className="flex-1 min-w-0 rounded-md bg-slate-950/75 px-2.5 py-1.5 text-white leading-tight">
                <p className="text-[11px] font-bold truncate">{wilayah || 'Lokasi GPS'}</p>
                <p className="text-[10px] font-semibold truncate">{negara || 'Indonesia'}</p>
                <p className="text-[9px] text-slate-200 truncate font-mono">
                  Lat {latDisplay} · Long {lngDisplay}
                </p>
                <p className="text-[9px] text-slate-200 truncate">
                  {formatMapCameraTime(dateStr, timeStr)}
                </p>
                <p className="text-[9px] text-white/95 truncate">
                  Note: {noteText || 'Dokumentasi Sarpras'}
                </p>
              </div>
            </div>
          </>
        )}

        {/* Captured watermarked photo */}
        {!streaming && value && (
          <img src={value} alt="Foto ber-watermark GPS" className="w-full h-full object-cover" />
        )}

        {/* Idle placeholder */}
        {!streaming && !value && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center text-slate-300 gap-2">
            <Camera className="w-8 h-8 text-slate-400" />
            <p className="text-xs font-semibold text-white">
              {startingCam ? 'Menyalakan kamera live...' : 'Kamera Live + Watermark GPS'}
            </p>
            <p className="text-[11px] text-slate-400 max-w-xs">
              {camError || 'Klik Buka Kamera Live untuk memotret langsung dengan stempel peta, koordinat, dan waktu WIB.'}
            </p>
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2">
        {streaming ? (
          <>
            <button
              type="button"
              onClick={handleCaptureFrame}
              className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-red-700 px-4 py-2 text-xs font-bold text-white hover:bg-red-800"
            >
              <Camera className="w-4 h-4" />
              Ambil Foto Watermark
            </button>
            <button
              type="button"
              onClick={flipCamera}
              title="Balik kamera depan/belakang"
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <SwitchCamera className="w-4 h-4" />
              Balik
            </button>
            <button
              type="button"
              onClick={stopStream}
              title="Matikan kamera"
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <CameraOff className="w-4 h-4" />
              Tutup
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={readOnly || startingCam}
              onClick={handleRetake}
              className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-45"
            >
              {value ? <RotateCcw className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
              {value ? 'Foto Ulang Live' : startingCam ? 'Membuka...' : 'Buka Kamera Live'}
            </button>
            <label
              className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 ${
                readOnly ? 'opacity-45 pointer-events-none' : 'cursor-pointer'
              }`}
            >
              <ImagePlus className="w-4 h-4" />
              Galeri
              <input
                type="file"
                accept="image/*"
                className="hidden"
                disabled={readOnly}
                onChange={handleUploadFallback}
              />
            </label>
            {value && allowLocationEdit && !readOnly && capturedSourceRef.current && (
              <button
                type="button"
                onClick={openGeoEditor}
                title="Ubah lokasi geolocation pada watermark foto ini"
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Pencil className="w-4 h-4" />
                Edit Lokasi
              </button>
            )}
            {value && (
              <button
                type="button"
                onClick={handleShareOrSave}
                title="Unduh atau bagikan foto watermark"
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {typeof navigator.canShare === 'function' ? (
                  <Share2 className="w-4 h-4" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                Unduh
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
};
