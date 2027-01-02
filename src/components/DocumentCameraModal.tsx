import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, ImagePlus, SwitchCamera } from 'lucide-react';
import { compressImageFile } from '../lib/format';
import { Modal } from './Modal';

export type CameraDocType = 'KTP' | 'KK' | 'SELFIE';

interface DocumentCameraModalProps {
  open: boolean;
  docType: CameraDocType;
  onClose: () => void;
  onCapture: (dataUrl: string, docType: CameraDocType) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const DocumentCameraModal: React.FC<DocumentCameraModalProps> = ({
  open,
  docType,
  onClose,
  onCapture,
  onNotify,
}) => {
  const isSelfie = docType === 'SELFIE';
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>(
    isSelfie ? 'user' : 'environment'
  );
  const [streaming, setStreaming] = useState(false);
  const [starting, setStarting] = useState(false);
  const [camError, setCamError] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraReqIdRef = useRef(0);

  useEffect(() => {
    if (open) {
      setFacingMode(docType === 'SELFIE' ? 'user' : 'environment');
    }
  }, [open, docType]);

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

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCamError('Kamera langsung tidak didukung di browser ini. Gunakan tombol Upload / Kamera HP.');
        return;
      }
      stopStream();
      const reqId = cameraReqIdRef.current;
      setCamError('');
      setStarting(true);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        });
        // If modal closed or user flipped camera while awaiting permission, release stream immediately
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
            // Safari/iOS may reject play() with AbortError during rapid switching; video autoPlay handles it
          }
        }
        if (reqId === cameraReqIdRef.current) {
          setStreaming(true);
        }
      } catch (err) {
        if (reqId !== cameraReqIdRef.current) return;
        const msg =
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Izin kamera ditolak. Izinkan akses kamera di browser atau gunakan Upload / Kamera HP.'
            : 'Tidak dapat membuka kamera langsung. Pastikan perangkat memiliki kamera atau gunakan Upload.';
        setCamError(msg);
      } finally {
        if (reqId === cameraReqIdRef.current) {
          setStarting(false);
        }
      }
    },
    [stopStream]
  );

  useEffect(() => {
    if (!open) {
      stopStream();
      setCamError('');
      return;
    }
    void startCamera(facingMode);
    return () => {
      stopStream();
    };
  }, [open, facingMode, startCamera, stopStream]);

  const handleClose = () => {
    stopStream();
    onClose();
  };

  const handleFlip = () => {
    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
  };

  const handleSnap = () => {
    const video = videoRef.current;
    if (!video || !streaming) return;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) {
      onNotify('Tunggu sebentar hingga gambar kamera tampil penuh.', 'warning');
      return;
    }
    const maxDim = 1024;
    const scale = Math.min(1, maxDim / Math.max(vw, vh, 1));
    const outW = Math.max(1, Math.round(vw * scale));
    const outH = Math.max(1, Math.round(vh * scale));

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      onNotify('Gagal mengambil gambar dari kamera.', 'error');
      return;
    }
    if (facingMode === 'user') {
      ctx.translate(outW, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, outW, outH);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    stopStream();
    onClose();
    onCapture(dataUrl, docType);
  };

  const handleFallbackFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 1024, 0.78);
      stopStream();
      onClose();
      onCapture(compressed, docType);
    } catch {
      onNotify('Gagal membaca file foto.', 'error');
    }
  };

  const modalTitle =
    docType === 'SELFIE'
      ? 'Kamera Foto Wajah / Selfie Petani'
      : docType === 'KK'
        ? 'Kamera Foto Kartu Keluarga (KK)'
        : 'Kamera Foto KTP';
  const shortLabel = docType === 'SELFIE' ? 'Wajah / Selfie' : docType;

  return (
    <Modal open={open} title={modalTitle} onClose={handleClose} maxWidth="max-w-xl">
      <div className="space-y-3">
        <div className="relative w-full overflow-hidden rounded-2xl border border-slate-300 bg-slate-950 aspect-[4/3]">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className={`w-full h-full object-cover ${streaming ? 'block' : 'hidden'} ${
              facingMode === 'user' ? '-scale-x-100' : ''
            }`}
          />

          {streaming && (
            <>
              <div
                className={`absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold text-white tracking-wide ${
                  isSelfie ? 'bg-emerald-700/90' : 'bg-red-700/90'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-white" />
                Kamera {shortLabel}
              </div>

              {isSelfie ? (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="w-44 h-56 sm:w-52 sm:h-64 rounded-full border-2 border-dashed border-emerald-300/90 shadow-[0_0_0_999px_rgba(2,6,23,0.38)]" />
                </div>
              ) : (
                <div className="absolute inset-5 sm:inset-7 rounded-xl border-2 border-dashed border-white/75 pointer-events-none" />
              )}

              <div className="absolute inset-x-3 bottom-2.5 text-center pointer-events-none">
                <span className="inline-block rounded-lg bg-slate-950/75 px-3 py-1 text-[11px] font-medium text-white">
                  {isSelfie
                    ? 'Posisikan wajah petani pembeli di dalam bingkai oval. Gunakan tombol Balik jika memakai kamera belakang.'
                    : `Posisikan ${docType} dalam bingkai — posisi bebas, otomatis diluruskan & di-crop`}
                </span>
              </div>
            </>
          )}

          {!streaming && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center text-slate-300 gap-2">
              <Camera className="w-8 h-8 text-slate-400" />
              <p className="text-xs font-semibold text-white">
                {starting ? `Membuka kamera ${shortLabel}...` : `Kamera ${shortLabel}`}
              </p>
              <p className="text-[11px] text-slate-300 max-w-xs leading-relaxed">
                {camError || 'Menghubungkan ke kamera perangkat...'}
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {streaming ? (
            <>
              <button
                type="button"
                onClick={handleSnap}
                className={`flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-white ${
                  isSelfie ? 'bg-emerald-700 hover:bg-emerald-800' : 'bg-red-700 hover:bg-red-800'
                }`}
              >
                <Camera className="w-4 h-4" />
                Ambil Foto {shortLabel}
              </button>
              <button
                type="button"
                onClick={handleFlip}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <SwitchCamera className="w-4 h-4" />
                {facingMode === 'user' ? 'Kamera Belakang' : 'Kamera Depan'}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={starting}
              onClick={() => void startCamera(facingMode)}
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-45"
            >
              <Camera className="w-4 h-4" />
              {starting ? 'Membuka Kamera...' : 'Coba Buka Kamera Lagi'}
            </button>
          )}

          <label className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
            <ImagePlus className="w-4 h-4" />
            Kamera HP / Galeri
            <input
              type="file"
              accept="image/*"
              capture={isSelfie ? 'user' : 'environment'}
              className="hidden"
              onChange={handleFallbackFile}
            />
          </label>

          <button
            type="button"
            onClick={handleClose}
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <CameraOff className="w-4 h-4" />
            Tutup
          </button>
        </div>
      </div>
    </Modal>
  );
};
