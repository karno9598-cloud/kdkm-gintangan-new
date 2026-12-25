import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Download,
  ImagePlus,
  MapPin,
  RefreshCw,
  RotateCcw,
  Share2,
  SwitchCamera,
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

  const [streaming, setStreaming] = useState(false);
  const [startingCam, setStartingCam] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>(initialFacingMode);
  const [camError, setCamError] = useState('');
  const [mapPreviewUrl, setMapPreviewUrl] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mapImgRef = useRef<HTMLImageElement | null>(null);
  const capturedSourceRef = useRef<{ source: CanvasImageSource; w: number; h: number } | null>(null);
  const lastGeoKeyRef = useRef('');
  const watchIdRef = useRef<number | null>(null);
  const cancelTileRef = useRef<(() => void) | null>(null);

  const stopStream = useCallback(() => {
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

  const loadTile = useCallback((la: number, ln: number) => {
    if (cancelTileRef.current) cancelTileRef.current();
    cancelTileRef.current = loadOsmTileImage(la, ln, (img) => {
      mapImgRef.current = img;
      setMapPreviewUrl(img ? img.src : '');
    });
  }, []);

  const applyPreset = useCallback(() => {
    setLat(String(GINTANGAN_PRESET.lat));
    setLng(String(GINTANGAN_PRESET.lng));
    setWilayah(GINTANGAN_PRESET.wilayah);
    setNegara(GINTANGAN_PRESET.negara);
    setAlamat(GINTANGAN_PRESET.alamat);
    setGpsTone('ok');
    setGpsText('Preset KDKMP Gintangan Blimbingsari, Banyuwangi aktif');
    if (GINTANGAN_PRESET.lat !== null && GINTANGAN_PRESET.lng !== null) {
      loadTile(GINTANGAN_PRESET.lat, GINTANGAN_PRESET.lng);
    }
  }, [loadTile]);

  const startGps = useCallback(() => {
    if (!navigator.geolocation) {
      setGpsTone('err');
      setGpsText('GPS tidak didukung — gunakan Preset Gintangan');
      return;
    }
    if (watchIdRef.current !== null) {
      try {
        navigator.geolocation.clearWatch(watchIdRef.current);
      } catch {
        // ignore
      }
    }
    setGpsTone('warn');
    setGpsText('Mengambil lokasi GPS...');

    const onPos = async (pos: GeolocationPosition) => {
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
        setAlamat(geo.displayName);
        setWilayah(geo.wilayah);
        setNegara(geo.negara);
      }
    };

    navigator.geolocation.getCurrentPosition(
      onPos,
      () => {
        setGpsTone('warn');
        setGpsText('Izin GPS belum aktif — klik Preset Gintangan bila perlu');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
    watchIdRef.current = navigator.geolocation.watchPosition(onPos, () => {}, {
      enableHighAccuracy: true,
      timeout: 25000,
      maximumAge: 15000,
    });
  }, [loadTile]);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user' = facingMode) => {
      if (readOnly) return;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCamError('Kamera langsung tidak tersedia di browser ini. Gunakan tombol Upload / Galeri.');
        onNotify('Gunakan Upload / Galeri karena kamera langsung tidak tersedia.', 'warning');
        return;
      }
      stopStream();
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
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setStreaming(true);
      } catch (err) {
        const msg =
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Izin kamera ditolak. Izinkan kamera atau gunakan tombol Upload / Galeri.'
            : 'Kamera gagal dibuka. Gunakan tombol Upload / Galeri sebagai cadangan.';
        setCamError(msg);
        onNotify(msg, 'warning');
      } finally {
        setStartingCam(false);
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

  const burnWatermarkFromSource = useCallback(
    (source: CanvasImageSource, w: number, h: number, mirrorHorizontal = false) => {
      const cv = canvasRef.current;
      if (!cv) return;
      const nowWib = getWibParts(new Date());
      const dataUrl = renderGpsWatermarkCanvas({
        source,
        sourceWidth: w,
        sourceHeight: h,
        canvas: cv,
        mapImg: mapImgRef.current,
        badgeText,
        wilayah,
        negara,
        alamat,
        lat,
        lng,
        dateStr: nowWib.dateStr,
        timeStr: nowWib.timeStr,
        noteText,
        mirrorHorizontal,
      });
      if (!dataUrl) {
        onNotify('Gagal memproses watermark foto.', 'error');
        return;
      }
      capturedSourceRef.current = { source, w, h };
      onCapture({
        photo: dataUrl,
        lat: lat !== '' && Number.isFinite(Number(lat)) ? Number(lat) : null,
        lng: lng !== '' && Number.isFinite(Number(lng)) ? Number(lng) : null,
        alamat,
        wilayah,
        timestampText: formatMapCameraTime(nowWib.dateStr, nowWib.timeStr),
      });
    },
    [alamat, badgeText, lat, lng, negara, noteText, onCapture, onNotify, wilayah]
  );

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video || !streaming) return;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) {
      onNotify('Tunggu sebentar hingga kamera siap.', 'warning');
      return;
    }
    // Draw raw video frame onto offscreen canvas so retaking/re-watermarking works even after stream stops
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
    burnWatermarkFromSource(snap, vw, vh, false);
    onNotify('Foto live dengan watermark GPS berhasil diambil.');
  };

  const handleUploadFallback = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || readOnly) return;

    stopStream();
    if (typeof createImageBitmap === 'function') {
      try {
        const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
        burnWatermarkFromSource(bmp, bmp.width, bmp.height, false);
        onNotify('Foto galeri diberi watermark GPS.');
        return;
      } catch {
        // fallback below
      }
    }

    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      burnWatermarkFromSource(img, img.naturalWidth || img.width, img.naturalHeight || img.height, false);
      URL.revokeObjectURL(url);
      onNotify('Foto galeri diberi watermark GPS.');
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      onNotify('Gagal memuat gambar.', 'error');
    };
    img.src = url;
  };

  const handleRetake = () => {
    capturedSourceRef.current = null;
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
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={startGps}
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
            <div className="absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full bg-red-600/90 px-2.5 py-1 text-[10px] font-bold text-white tracking-wide">
              <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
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
              {camError || 'Klik Buka Kamera Live untuk memotret aset langsung dengan stempel peta, koordinat, dan waktu WIB.'}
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
