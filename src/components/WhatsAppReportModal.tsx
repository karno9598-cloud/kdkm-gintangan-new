import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  ImagePlus,
  Loader2,
  MessageCircle,
  Save,
  Send,
  Share2,
} from 'lucide-react';
import type {
  AttendanceRecord,
  Employee,
  GoodsReceipt,
  ShiftRecord,
  ShiftSettings,
} from '../types';
import {
  cleanFileName,
  compressImageFile,
  copyToClipboard,
  downloadDataUrl,
} from '../lib/format';
import {
  buildAttendanceWaCaption,
  buildCloseShiftWaCaption,
  buildGoodsReceiptWaCaption,
  buildWaCollageDataUrl,
  countEmployeeWorkDays,
  DEFAULT_WA_BRANCH_LABEL,
  DEFAULT_WA_BRANCH_SLUG,
  fetchTelegramStatus,
  resolveWaCcTags,
  resolveWaManagerName,
  sendTelegramReport,
  shareToWhatsAppNative,
  type CollagePhotoSlot,
  type TelegramGatewayStatus,
} from '../lib/whatsappReport';
import { Modal } from './Modal';

export type WaReportTarget =
  | {
      kind: 'attendance';
      record: AttendanceRecord;
    }
  | {
      kind: 'close-shift';
      shift: ShiftRecord;
    }
  | {
      kind: 'goods-receipt';
      receipt: GoodsReceipt;
    };

interface WhatsAppReportModalProps {
  open: boolean;
  target: WaReportTarget | null;
  employees: Employee[];
  attendance: AttendanceRecord[];
  shiftSettings?: ShiftSettings;
  isAdmin?: boolean;
  adminToken?: string | null;
  onClose: () => void;
  onSaveWaSettings?: (patch: Partial<ShiftSettings>) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const WhatsAppReportModal: React.FC<WhatsAppReportModalProps> = ({
  open,
  target,
  employees,
  attendance,
  shiftSettings,
  isAdmin = false,
  onClose,
  onSaveWaSettings,
  onNotify,
}) => {
  const [managerName, setManagerName] = useState('');
  const [ccTags, setCcTags] = useState('');
  const [workDayCount, setWorkDayCount] = useState(1);
  const [debitOverride, setDebitOverride] = useState('');
  const [sendMode, setSendMode] = useState<'collage' | 'separate'>('separate');
  const [gformPhoto, setGformPhoto] = useState('');
  const [collageDataUrl, setCollageDataUrl] = useState<string | null>(null);
  const [collageBusy, setCollageBusy] = useState(false);
  const [sendingGateway, setSendingGateway] = useState(false);
  const [gatewayStatus, setGatewayStatus] = useState<TelegramGatewayStatus | null>(null);
  const [lastSentOk, setLastSentOk] = useState<string | null>(null);

  const gformFileRef = useRef<HTMLInputElement | null>(null);
  const lastInitKeyRef = useRef<string>('');
  const targetInitKey =
    open && target
      ? target.kind === 'attendance'
        ? `att:${target.record.id}`
        : target.kind === 'close-shift'
          ? `shf:${target.shift.id}`
          : `grc:${target.receipt.id}`
      : '';

  useEffect(() => {
    if (!open || !target || !targetInitKey) {
      lastInitKeyRef.current = '';
      return;
    }
    if (lastInitKeyRef.current === targetInitKey) {
      return;
    }
    lastInitKeyRef.current = targetInitKey;

    setManagerName(resolveWaManagerName(employees, shiftSettings));
    setCcTags(resolveWaCcTags(shiftSettings, gatewayStatus?.defaultCcTags));
    setGformPhoto('');
    setLastSentOk(null);
    setSendMode('separate');
    if (target.kind === 'attendance') {
      const matchedEmp = employees.find(
        (e) => e.name.trim().toLowerCase() === target.record.employeeName.trim().toLowerCase()
      );
      setWorkDayCount(
        countEmployeeWorkDays(
          attendance,
          target.record.employeeName,
          target.record.timestampISO,
          matchedEmp
        )
      );
      setDebitOverride('');
    } else if (target.kind === 'close-shift') {
      const sh = target.shift;
      const cash =
        sh.totalKasStruk !== undefined && sh.totalKasStruk > 0 ? sh.totalKasStruk : sh.tunai || 0;
      const qris = sh.totalQrisStruk !== undefined ? sh.totalQrisStruk : sh.nonTunai || 0;
      const omset =
        sh.totalOmsetStruk !== undefined && sh.totalOmsetStruk > 0
          ? sh.totalOmsetStruk
          : sh.nilaiStrukCloseShift !== undefined && sh.nilaiStrukCloseShift > 0
            ? sh.nilaiStrukCloseShift
            : cash + qris;
      const inferredDebit = Math.max(0, Math.round(omset - cash - qris));
      setDebitOverride(inferredDebit > 0 ? String(inferredDebit) : '');
    } else {
      setDebitOverride('');
    }
  }, [open, target, targetInitKey, employees, attendance, shiftSettings, gatewayStatus?.defaultCcTags]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void fetchTelegramStatus().then((st) => {
      if (!active || !st) return;
      setGatewayStatus(st);
      if (typeof shiftSettings?.waCcTags !== 'string' && st.defaultCcTags) {
        setCcTags(st.defaultCcTags.replace(/\r\n/g, '\n').trim());
      }
    });
    return () => {
      active = false;
    };
  }, [open, shiftSettings?.waCcTags]);

  const closeShiftSlots: CollagePhotoSlot[] = useMemo(() => {
    if (!target || target.kind !== 'close-shift') return [];
    const sh = target.shift;
    return [
      { label: 'Struk Close Shift', src: sh.strukPhoto || undefined },
      { label: 'Sisa Token Listrik', src: sh.tokenListrikPhoto || undefined },
      {
        label: gformPhoto ? 'Bukti Google Form' : 'Bukti Transfer / Form',
        src: gformPhoto || sh.buktiTransferPhoto || sh.closeSelfiePhoto || undefined,
      },
      { label: 'Foto CCTV', src: sh.cctvPhoto || sh.closeSelfiePhoto || undefined },
    ];
  }, [target, gformPhoto]);

  useEffect(() => {
    if (!open || !target || target.kind !== 'close-shift') {
      setCollageDataUrl(null);
      return;
    }
    let cancelled = false;
    setCollageBusy(true);
    void buildWaCollageDataUrl(closeShiftSlots).then((url) => {
      if (cancelled) return;
      setCollageDataUrl(url);
      setCollageBusy(false);
    });
    return () => {
      cancelled = true;
    };
  }, [open, target, closeShiftSlots]);

  const caption = useMemo(() => {
    if (!target) return '';
    if (target.kind === 'attendance') {
      const matchedEmp = employees.find(
        (e) => e.name.trim().toLowerCase() === target.record.employeeName.trim().toLowerCase()
      );
      return buildAttendanceWaCaption({
        attendanceType: target.record.status,
        employeeName: target.record.employeeName,
        employeeRole: matchedEmp?.role,
        managerName: managerName.trim() || resolveWaManagerName(employees, shiftSettings),
        workDayCount,
        timestampISO: target.record.timestampISO,
        branchSlug: shiftSettings?.waBranchSlug || DEFAULT_WA_BRANCH_SLUG,
        ccTags: ccTags.trim(),
        note: target.record.note,
      });
    }
    if (target.kind === 'goods-receipt') {
      return buildGoodsReceiptWaCaption({
        receipt: target.receipt,
        branchLabel: shiftSettings?.waBranchLabel || DEFAULT_WA_BRANCH_LABEL,
        ccTags: ccTags.trim(),
      });
    }
    const parsedDebit = debitOverride.trim() !== '' ? Number(debitOverride) : undefined;
    return buildCloseShiftWaCaption({
      shift: target.shift,
      debitOverride: Number.isFinite(parsedDebit) ? parsedDebit : undefined,
      branchLabel: shiftSettings?.waBranchLabel || DEFAULT_WA_BRANCH_LABEL,
      ccTags: ccTags.trim(),
    });
  }, [target, managerName, employees, shiftSettings, workDayCount, ccTags, debitOverride]);

  if (!target) return null;

  const isCloseShift = target.kind === 'close-shift';
  const isGoodsReceipt = target.kind === 'goods-receipt';
  const fileBase = isCloseShift
    ? `Laporan_Close_Shift_${cleanFileName(target.shift.id)}`
    : isGoodsReceipt
      ? `Terima_Barang_${cleanFileName(target.receipt.docNumber || target.receipt.id)}`
      : `Absen_${cleanFileName(target.record.status)}_${cleanFileName(target.record.employeeName)}`;

  const receiptPhotos = isGoodsReceipt
    ? [...(target.receipt.handoverPhotos || []), ...(target.receipt.documentPhotos || [])]
        .filter((p) => p.photo && p.photo.startsWith('data:image/'))
        .slice(0, 4)
    : [];

  const individualImages: Array<{ dataUrl: string; fileName: string }> = isCloseShift
    ? closeShiftSlots
        .filter((s) => s.src && s.src.startsWith('data:image/'))
        .map((s, idx) => ({
          dataUrl: s.src as string,
          fileName: `${fileBase}_${idx + 1}_${cleanFileName(s.label)}.jpg`,
        }))
    : isGoodsReceipt
      ? receiptPhotos.map((p, idx) => ({
          dataUrl: p.photo,
          fileName: `${fileBase}_${idx + 1}_${cleanFileName(p.label)}.jpg`,
        }))
      : target.record.photo && target.record.photo.startsWith('data:image/')
        ? [{ dataUrl: target.record.photo, fileName: `${fileBase}.jpg` }]
        : [];

  const shareImages: Array<{ dataUrl: string; fileName: string }> =
    isCloseShift && sendMode === 'collage' && collageDataUrl
      ? [{ dataUrl: collageDataUrl, fileName: `${fileBase}_Kolase.jpg` }]
      : individualImages;

  const canUseGateway = Boolean(
    gatewayStatus?.configured &&
      (isCloseShift
        ? gatewayStatus.hasCloseShiftGroup
        : isGoodsReceipt
          ? gatewayStatus.hasGoodsReceiptGroup
          : gatewayStatus.hasAbsenGroup)
  );

  const waWebHref = `https://api.whatsapp.com/send?text=${encodeURIComponent(caption)}`;

  const handleCopy = async () => {
    const ok = await copyToClipboard(caption);
    onNotify(ok ? 'Caption laporan disalin.' : 'Gagal menyalin teks.', ok ? 'success' : 'error');
  };

  const handleDownloadImages = () => {
    if (isCloseShift && sendMode === 'collage' && collageDataUrl) {
      downloadDataUrl(collageDataUrl, `${fileBase}_Kolase.jpg`);
      onNotify('Kolase 2×2 siap diunggah ke grup.', 'success');
      return;
    }
    if (individualImages.length === 0) {
      onNotify('Tidak ada foto lokal yang bisa diunduh.', 'warning');
      return;
    }
    individualImages.forEach((img, idx) => {
      setTimeout(() => {
        downloadDataUrl(img.dataUrl, img.fileName);
      }, idx * 250);
    });
    onNotify(`Mengunduh ${individualImages.length} foto bukti watermark.`, 'success');
  };

  const handleNativeShare = async () => {
    const waImages = isCloseShift ? individualImages : shareImages;
    const res = await shareToWhatsAppNative({
      title: isCloseShift
        ? 'Laporan Close Shift KDKMP'
        : isGoodsReceipt
          ? 'Laporan Terima Barang KDKMP'
          : 'Report Absen Daily KDKMP',
      text: caption,
      images: waImages,
    });
    if (res.ok) {
      setLastSentOk(
        isCloseShift && waImages.length > 0
          ? `Dibagikan sebagai ${waImages.length} foto terpisah + caption ke menu Share / WhatsApp.`
          : 'Dibagikan ke menu Share / Telegram / WhatsApp perangkat.'
      );
      onNotify(
        isCloseShift && waImages.length > 0
          ? `Laporan & ${waImages.length} foto terpisah siap dibagikan.`
          : 'Laporan & foto siap dibagikan.',
        'success'
      );
    } else if (res.reason === 'unsupported') {
      await copyToClipboard(caption);
      onNotify(
        'Perangkat desktop tidak mendukung share file langsung. Teks sudah disalin — unduh foto/kolase atau gunakan Bot Telegram otomatis.',
        'info'
      );
    } else if (res.reason === 'error') {
      onNotify('Gagal membuka menu bagikan. Gunakan Salin Caption & Unduh Foto.', 'warning');
    }
  };

  const handleSendGateway = async () => {
    if (!canUseGateway) return;
    setSendingGateway(true);
    setLastSentOk(null);
    const res = await sendTelegramReport({
      reportKind: target.kind,
      caption,
      images: shareImages,
    });
    setSendingGateway(false);
    if (!res.ok) {
      onNotify(res.error || 'Gagal mengirim laporan lewat Bot Telegram.', 'error');
      return;
    }
    setLastSentOk(
      res.photoCount && res.photoCount > 0
        ? `Terkirim otomatis ke grup Telegram (${res.photoCount} foto + caption).`
        : 'Terkirim otomatis ke grup Telegram.'
    );
    onNotify('Laporan & foto berhasil dikirim otomatis ke grup Telegram!', 'success');
  };

  const handleSaveDefaults = () => {
    if (!isAdmin || !onSaveWaSettings) return;
    onSaveWaSettings({
      waManagerName: managerName.trim(),
      waCcTags: ccTags.trim(),
    });
  };

  const handlePickGform = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const file = fileList[0];
    if (!file.type.startsWith('image/')) {
      onNotify('Pilih file gambar JPG/PNG/WebP screenshot Google Form.', 'warning');
      return;
    }
    try {
      const compressed = await compressImageFile(file, 1080, 0.85);
      if (compressed) {
        setGformPhoto(compressed);
        onNotify('Screenshot Google Form dimasukkan ke kolase 2×2.', 'success');
      }
    } catch {
      onNotify('Gagal memproses screenshot Google Form.', 'error');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        isCloseShift
          ? 'Otomatisasi Laporan Grup (Telegram) · Close Shift'
          : isGoodsReceipt
            ? `Otomatisasi Laporan Grup (Telegram) · Terima Barang (${target.receipt.docNumber || target.receipt.id})`
            : `Otomatisasi Laporan Grup (Telegram) · Absen ${target.record.status}`
      }
      maxWidth="max-w-4xl"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Live WhatsApp Bubble Preview */}
        <div className="lg:col-span-6 space-y-3">
          <div className="rounded-2xl border border-emerald-900/20 bg-[#0B141A] p-3.5 sm:p-4">
            <div className="max-w-sm mx-auto rounded-2xl bg-[#005C4B] p-2 text-white shadow-sm space-y-2">
              {isCloseShift ? (
                sendMode === 'collage' ? (
                  <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-white">
                    {collageBusy ? (
                      <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-slate-500">
                        <Loader2 className="w-5 h-5 animate-spin" />
                        <span className="text-[11px] font-semibold">Menyusun kolase 2×2...</span>
                      </div>
                    ) : collageDataUrl ? (
                      <img
                        src={collageDataUrl}
                        alt="Kolase Laporan Close Shift"
                        className="w-full h-full object-cover"
                      />
                    ) : null}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-1 overflow-hidden rounded-xl bg-white p-0.5">
                    {closeShiftSlots.map((slot) => (
                      <div
                        key={slot.label}
                        className="aspect-square bg-slate-100 overflow-hidden flex items-center justify-center"
                      >
                        {slot.src ? (
                          <img src={slot.src} alt={slot.label} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-[10px] font-semibold text-slate-500 text-center px-1">
                            {slot.label}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )
              ) : isGoodsReceipt ? (
                receiptPhotos.length > 0 ? (
                  <div className={`grid gap-1 overflow-hidden rounded-xl bg-white p-0.5 ${receiptPhotos.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
                    {receiptPhotos.map((p, idx) => (
                      <div
                        key={p.id || idx}
                        className="aspect-square bg-slate-100 overflow-hidden flex items-center justify-center"
                      >
                        <img src={p.photo} alt={p.label} className="w-full h-full object-cover" />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl bg-emerald-950/60 px-3 py-6 text-center text-[11px] text-emerald-100/80">
                    Tidak ada foto STB / serah terima lokal tersimpan.
                  </div>
                )
              ) : target.record.photo ? (
                <div className="overflow-hidden rounded-xl bg-slate-900">
                  <img
                    src={target.record.photo}
                    alt={`Absen ${target.record.employeeName}`}
                    className="w-full max-h-[320px] object-cover"
                  />
                </div>
              ) : (
                <div className="rounded-xl bg-emerald-950/60 px-3 py-6 text-center text-[11px] text-emerald-100/80">
                  Tidak ada foto watermark lokal tersimpan di perangkat ini.
                </div>
              )}

              <pre className="px-1.5 pb-1 text-[12px] leading-snug font-sans whitespace-pre-wrap text-white/95">
                {caption}
              </pre>
            </div>
          </div>

          {lastSentOk && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
              <span>{lastSentOk}</span>
            </div>
          )}
        </div>

        {/* Right: Controls & Settings */}
        <div className="lg:col-span-6 space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-slate-900">Pengaturan Pesan Otomatis</h4>
              {isAdmin && onSaveWaSettings && (
                <button
                  type="button"
                  onClick={handleSaveDefaults}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Save className="w-3 h-3" />
                  Simpan Default Teks CC
                </button>
              )}
            </div>

            {isCloseShift ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Format Kirim Gambar
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-200/70 p-1">
                    <button
                      type="button"
                      onClick={() => setSendMode('separate')}
                      className={`rounded-lg py-1.5 text-[11px] font-bold transition-colors ${
                        sendMode === 'separate'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      4 Foto Terpisah
                    </button>
                    <button
                      type="button"
                      onClick={() => setSendMode('collage')}
                      className={`rounded-lg py-1.5 text-[11px] font-bold transition-colors ${
                        sendMode === 'collage'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      1 Gambar Kolase (Telegram)
                    </button>
                  </div>
                  <p className="mt-1 text-[10px] text-slate-500">
                    Bagikan ke WA selalu mengirim masing-masing foto secara terpisah (tidak digabung).
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Debit (Rp, opsional)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={debitOverride}
                      onChange={(e) => setDebitOverride(e.target.value)}
                      placeholder="0 (tampil -)"
                      className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Bukti Google Form (slot 3)
                    </label>
                    <input
                      ref={gformFileRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        void handlePickGform(e.target.files);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => gformFileRef.current?.click()}
                      className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      {gformPhoto ? 'Ganti Screenshot Form' : 'Upload Screenshot Form'}
                    </button>
                  </div>
                </div>
              </div>
            ) : isGoodsReceipt ? (
              <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-600">
                Laporan memuat rincian dokumen <strong>{target.receipt.docNumber || target.receipt.id}</strong> ({target.receipt.items.length} jenis barang) beserta hingga 4 foto bukti serah terima / STB.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Nama Manajer
                  </label>
                  <input
                    type="text"
                    value={managerName}
                    onChange={(e) => setManagerName(e.target.value)}
                    placeholder="Nama Manager KDKMP"
                    className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Hari Masuk Ke-
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={workDayCount}
                    onChange={(e) => setWorkDayCount(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 text-xs tabular-nums"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="wa-modal-cc-textarea" className="block text-[11px] font-semibold text-slate-700">
                Teks CC Laporan Telegram (teks biasa multi-baris)
              </label>
              <textarea
                id="wa-modal-cc-textarea"
                rows={4}
                value={ccTags}
                onChange={(e) => setCcTags(e.target.value)}
                placeholder={'cc\n@~Nama Anggota 1\n@~Nama Anggota 2\n@~Nama Anggota 3'}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed font-sans text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-400 resize-y"
              />
              <p className="text-[10px] leading-relaxed text-slate-500">
                Teks disisipkan apa adanya di akhir pesan tanpa perubahan karakter atau simbol. Klik <strong>Simpan Default Teks CC</strong> untuk menjadikannya default seluruh laporan.
              </p>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="space-y-2">
            {canUseGateway ? (
              <button
                type="button"
                disabled={sendingGateway || (isCloseShift && sendMode === 'collage' && collageBusy)}
                onClick={() => void handleSendGateway()}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {sendingGateway ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                Kirim ke Grup Telegram Sekarang
              </button>
            ) : (
              <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] text-sky-900">
                <strong>Bot Telegram belum dihubungkan untuk laporan ini.</strong> Isi <code className="font-mono">TELEGRAM_BOT_TOKEN</code>,{' '}
                <code className="font-mono">TELEGRAM_CHAT_ID_ABSEN</code>,{' '}
                <code className="font-mono">TELEGRAM_CHAT_ID_CLOSE_SHIFT</code>, dan{' '}
                <code className="font-mono">TELEGRAM_CHAT_ID_TERIMA_BARANG</code> di Secrets server agar laporan terkirim otomatis ke grup Telegram.
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleNativeShare()}
              className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              <Share2 className="w-4 h-4" />
              {isCloseShift
                ? `Bagikan ke WA (${individualImages.length} Foto Terpisah & Caption)`
                : 'Bagikan ke WA (Gambar & Caption)'}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Copy className="w-3.5 h-3.5" />
                Salin Caption
              </button>
              <button
                type="button"
                onClick={handleDownloadImages}
                disabled={isCloseShift && sendMode === 'collage' && collageBusy}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                {isCloseShift && sendMode === 'collage' ? 'Unduh Kolase 2×2' : 'Unduh Foto'}
              </button>
            </div>

            <a
              href={waWebHref}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Bagikan Teks via WhatsApp Web (Alternatif)
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          <p className="text-[11px] leading-relaxed text-slate-500">
            {canUseGateway
              ? 'Gateway Telegram aktif: absensi portal, Close Shift, dan Terima Barang dikirim otomatis ke grup Telegram, atau tekan tombol biru di atas untuk kirim ulang.'
              : 'Sementara Bot Telegram belum dipasang di Secrets, Anda tetap bisa membagikan gambar/foto bukti dan caption secara manual lewat tombol di atas.'}
          </p>
        </div>
      </div>
    </Modal>
  );
};
