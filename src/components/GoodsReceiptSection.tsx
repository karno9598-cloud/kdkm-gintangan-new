import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  ImagePlus,
  Loader2,
  PackageCheck,
  Plus,
  ScanText,
  Search,
  Send,
  Share2,
  Trash2,
} from 'lucide-react';
import type {
  GoodsReceipt,
  GoodsReceiptDocType,
  GoodsReceiptItem,
  GoodsReceiptPhoto,
  GoodsReceiptQuality,
  GoodsReceiptScanMode,
  Product,
} from '../types';
import {
  compressImageFile,
  formatRp,
  genIdempotencyKey,
  getCurrentWIBText,
  getWibParts,
  safeNum,
  triggerDownloadBlob,
} from '../lib/format';
import {
  buildDefaultReceiptPdfName,
  buildGoodsReceiptPdfBlob,
  renderScannedDocumentPreview,
  shareOrDownloadPdf,
} from '../lib/pdfBuilder';
import { GINTANGAN_PRESET } from '../lib/gpsWatermark';
import {
  extractGoodsReceiptFromPhotos,
  matchCatalogProduct,
  normalizeReceiptUnit,
} from '../lib/goodsReceiptOcr';
import { LiveGpsCamera, type WatermarkedCaptureResult } from './LiveGpsCamera';
import { Modal } from './Modal';

interface GoodsReceiptSectionProps {
  products: Product[];
  receipts: GoodsReceipt[];
  activeUserName: string;
  activeUserRole: string;
  readOnly: boolean;
  openCreateSignal?: number;
  onSaveReceipt: (receipt: GoodsReceipt, updateStock: boolean) => void;
  onOpenTelegramReceipt?: (receipt: GoodsReceipt) => void;
  onOpenPhoto: (src: string, title: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

const QUALITY_OPTIONS: GoodsReceiptQuality[] = [
  'Baik',
  'Kurang Baik',
  'Mendekati Kadaluarsa',
  'Rusak / Ditolak',
];

const UNIT_OPTIONS = ['Pcs', 'Sak', 'Tabung', 'Pouch', 'Bungkus', 'Kg', 'Dus', 'Pack', 'Liter', 'Botol'];

const DOC_TYPES: GoodsReceiptDocType[] = ['STB', 'Faktur', 'STB & Faktur'];

const DOC_PHOTO_LABELS: Array<'STB' | 'Faktur' | 'Lampiran'> = ['STB', 'Faktur', 'Lampiran'];

const SCAN_MODE_OPTIONS: Array<{ id: GoodsReceiptScanMode; label: string; desc: string }> = [
  { id: 'scan-color', label: 'Scan Warna', desc: 'Kertas putih bersih, stempel & tanda tangan tetap berwarna tajam' },
  { id: 'scan-bw', label: 'Scan Hitam-Putih', desc: 'Tampilan fotokopi / scanner kontras tinggi untuk arsip cetak' },
  { id: 'original', label: 'Foto Asli', desc: 'Tanpa filter pemutih kertas' },
];

type GoodsReceiptItemDraft = Omit<GoodsReceiptItem, 'quality'> & {
  quality: GoodsReceiptQuality | '';
  autoFilled?: boolean;
  subtotalManual?: boolean;
};

function qualityTextClass(quality: GoodsReceiptQuality | ''): string {
  if (!quality) return 'text-amber-700';
  if (quality === 'Baik') return 'text-emerald-700';
  if (quality === 'Rusak / Ditolak') return 'text-red-700';
  return 'text-amber-700';
}

function qualityDotClass(quality: GoodsReceiptQuality): string {
  if (quality === 'Baik') return 'bg-emerald-600';
  if (quality === 'Rusak / Ditolak') return 'bg-red-600';
  return 'bg-amber-500';
}

function deriveOverallQuality(items: Array<{ quality: GoodsReceiptQuality | '' }>): GoodsReceiptQuality | null {
  if (items.some((i) => !i.quality)) return null;
  if (items.some((i) => i.quality === 'Rusak / Ditolak')) return 'Rusak / Ditolak';
  if (items.some((i) => i.quality === 'Kurang Baik')) return 'Kurang Baik';
  if (items.some((i) => i.quality === 'Mendekati Kadaluarsa')) return 'Mendekati Kadaluarsa';
  return 'Baik';
}

function getDefaultWibDateTimeLocal(): string {
  const parts = getWibParts(new Date());
  return `${parts.dateStr}T${parts.timeStr.slice(0, 5)}`;
}

function formatDateTimeLocalToWibText(dtLocal: string): { iso: string; text: string } {
  const match = dtLocal.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!match) {
    return { iso: new Date().toISOString(), text: getCurrentWIBText() };
  }
  const [, y, m, d, hh, mm] = match;
  const parsed = new Date(`${y}-${m}-${d}T${hh}:${mm}:00+07:00`);
  const iso = Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
  return { iso, text: `${d}/${m}/${y} ${hh}:${mm} WIB` };
}

function createEmptyItemRow(products: Product[]): GoodsReceiptItemDraft {
  const first = products[0];
  return {
    id: genIdempotencyKey('ITM'),
    productId: first?.id || '',
    productName: first?.name || '',
    qty: 1,
    unit: first?.unit || 'Pcs',
    unitPrice: 0,
    subtotal: 0,
    quality: 'Baik',
    batch: first?.batch || '',
    expDate: '',
    note: '',
  };
}

export const GoodsReceiptSection: React.FC<GoodsReceiptSectionProps> = ({
  products,
  receipts,
  activeUserName,
  activeUserRole,
  readOnly,
  openCreateSignal = 0,
  onSaveReceipt,
  onOpenTelegramReceipt,
  onOpenPhoto,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [detailReceipt, setDetailReceipt] = useState<GoodsReceipt | null>(null);
  const [pdfBusyId, setPdfBusyId] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingDocs, setUploadingDocs] = useState(false);

  // Form states
  const [docType, setDocType] = useState<GoodsReceiptDocType>('STB');
  const [docNumber, setDocNumber] = useState('');
  const [receivedAtLocal, setReceivedAtLocal] = useState(getDefaultWibDateTimeLocal());
  const [supplier, setSupplier] = useState('');
  const [receiverName, setReceiverName] = useState(activeUserName || '');
  const [notes, setNotes] = useState('');
  const [updateStock, setUpdateStock] = useState(true);
  const [items, setItems] = useState<GoodsReceiptItemDraft[]>(() => [createEmptyItemRow(products)]);
  const [invoiceTotalOverride, setInvoiceTotalOverride] = useState<number | null>(null);
  const [handoverPhotos, setHandoverPhotos] = useState<GoodsReceiptPhoto[]>([]);
  const [documentPhotos, setDocumentPhotos] = useState<GoodsReceiptPhoto[]>([]);
  const [nextDocTag, setNextDocTag] = useState<'STB' | 'Faktur' | 'Lampiran'>('STB');
  const [scanMode, setScanMode] = useState<GoodsReceiptScanMode>('scan-color');
  const [autoExtractOnUpload, setAutoExtractOnUpload] = useState(true);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrStatus, setOcrStatus] = useState<{
    type: 'success' | 'warning' | 'error';
    message: string;
  } | null>(null);
  const [detailScanMode, setDetailScanMode] = useState<GoodsReceiptScanMode>('scan-color');
  const [scanPreviewBusyId, setScanPreviewBusyId] = useState<string | null>(null);
  const [lastLocation, setLastLocation] = useState<{
    lat: number | null;
    lng: number | null;
    alamat: string;
  }>({
    lat: GINTANGAN_PRESET.lat,
    lng: GINTANGAN_PRESET.lng,
    alamat: 'KDKMP Gintangan Blimbingsari, Banyuwangi',
  });

  const lastSignalRef = useRef(0);
  const defaultDocNumberRef = useRef('');
  const docCameraInputRef = useRef<HTMLInputElement | null>(null);
  const docGalleryInputRef = useRef<HTMLInputElement | null>(null);

  const resetForm = () => {
    const dt = getDefaultWibDateTimeLocal();
    const dateStamp = dt.slice(0, 10).replace(/-/g, '');
    const seq = String(receipts.length + 1).padStart(2, '0');
    const generatedDocNo = `STB-${dateStamp}-${seq}`;
    defaultDocNumberRef.current = generatedDocNo;
    setDocType('STB');
    setDocNumber(generatedDocNo);
    setReceivedAtLocal(dt);
    setSupplier('');
    setReceiverName(activeUserName || '');
    setNotes('');
    setUpdateStock(true);
    setItems([createEmptyItemRow(products)]);
    setInvoiceTotalOverride(null);
    setHandoverPhotos([]);
    setDocumentPhotos([]);
    setNextDocTag('STB');
    setScanMode('scan-color');
    setAutoExtractOnUpload(true);
    setOcrBusy(false);
    setOcrStatus(null);
    setLastLocation({
      lat: GINTANGAN_PRESET.lat,
      lng: GINTANGAN_PRESET.lng,
      alamat: 'KDKMP Gintangan Blimbingsari, Banyuwangi',
    });
  };

  React.useEffect(() => {
    if (openCreateSignal > 0 && openCreateSignal !== lastSignalRef.current) {
      lastSignalRef.current = openCreateSignal;
      if (!readOnly) {
        resetForm();
        setShowCreateModal(true);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openCreateSignal]);

  const validItems = useMemo(
    () => items.filter((i) => i.productName.trim().length > 0 && safeNum(i.qty, 0) > 0),
    [items]
  );

  const totalQty = useMemo(
    () => validItems.reduce((sum, item) => sum + safeNum(item.qty, 0), 0),
    [validItems]
  );

  const itemsTotalAmount = useMemo(
    () =>
      validItems.reduce((sum, item) => {
        const sub = safeNum(item.subtotal, 0);
        if (sub > 0) return sum + sub;
        return sum + safeNum(item.unitPrice, 0) * safeNum(item.qty, 0);
      }, 0),
    [validItems]
  );

  const effectiveTotalAmount = useMemo(() => {
    if (invoiceTotalOverride !== null && invoiceTotalOverride > 0) {
      return invoiceTotalOverride;
    }
    return itemsTotalAmount;
  }, [invoiceTotalOverride, itemsTotalAmount]);

  const overallQuality = useMemo(() => deriveOverallQuality(validItems), [validItems]);

  const missingQualityCount = useMemo(
    () => validItems.filter((i) => !i.quality).length,
    [validItems]
  );

  const watermarkNoteText = useMemo(() => {
    const { text } = formatDateTimeLocalToWibText(receivedAtLocal);
    const refPart = docNumber.trim() || docType;
    if (validItems.length === 0) {
      return `${refPart} | ${text} | Menunggu rincian barang`;
    }
    const itemSummary = validItems
      .slice(0, 3)
      .map(
        (i) =>
          `${i.productName} ${i.qty}${i.unit ? ` ${i.unit}` : ''} (${i.quality || 'Belum cek quality'})`
      )
      .join(', ');
    const more = validItems.length > 3 ? ` +${validItems.length - 3} brg` : '';
    return `${refPart} | ${text} | ${itemSummary}${more}`;
  }, [docNumber, docType, receivedAtLocal, validItems]);

  const estimatedPdfPages = 1 + handoverPhotos.length + documentPhotos.length;

  const filteredReceipts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return receipts.filter((r) => {
      if (!q) return true;
      return (
        r.docNumber.toLowerCase().includes(q) ||
        r.docType.toLowerCase().includes(q) ||
        r.supplier.toLowerCase().includes(q) ||
        r.receiverName.toLowerCase().includes(q) ||
        r.items.some((i) => i.productName.toLowerCase().includes(q))
      );
    });
  }, [receipts, search]);

  const totalReceivedUnits = useMemo(
    () =>
      receipts.reduce(
        (sum, r) => sum + r.items.reduce((s, item) => s + safeNum(item.qty, 0), 0),
        0
      ),
    [receipts]
  );

  const totalAttachments = useMemo(
    () => receipts.reduce((sum, r) => sum + r.handoverPhotos.length + r.documentPhotos.length, 0),
    [receipts]
  );

  const handleUpdateItem = (id: string, patch: Partial<GoodsReceiptItemDraft>) => {
    setItems((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const next: GoodsReceiptItemDraft = { ...row, ...patch };
        if ('unitPrice' in patch) {
          const qtyVal = safeNum(next.qty, 0);
          const priceVal = Math.max(0, safeNum(patch.unitPrice, 0));
          next.unitPrice = priceVal;
          next.subtotalManual = false;
          next.subtotal = qtyVal * priceVal;
        } else if ('subtotal' in patch) {
          next.subtotal = Math.max(0, safeNum(patch.subtotal, 0));
          next.subtotalManual = true;
        } else if ('qty' in patch && !next.subtotalManual) {
          const qtyVal = safeNum(next.qty, 0);
          const priceVal = safeNum(next.unitPrice, 0);
          if (priceVal > 0) {
            next.subtotal = qtyVal * priceVal;
          }
        }
        return next;
      })
    );
  };

  const handleSelectProduct = (rowId: string, selectedProductId: string) => {
    if (!selectedProductId) {
      handleUpdateItem(rowId, { productId: '', productName: '' });
      return;
    }
    const found = products.find((p) => p.id === selectedProductId);
    if (found) {
      handleUpdateItem(rowId, {
        productId: found.id,
        productName: found.name,
        unit: found.unit || 'Pcs',
        batch: found.batch || '',
      });
    }
  };

  const handleHandoverCapture = (res: WatermarkedCaptureResult) => {
    if (!res.photo) return;
    const newPhoto: GoodsReceiptPhoto = {
      id: genIdempotencyKey('HOV'),
      photo: res.photo,
      label: 'Serah Terima',
      caption: validItems.length > 0
        ? `${validItems.length} brg · Total ${totalQty} unit · ${overallQuality}`
        : `Foto serah terima (${docType})`,
      capturedAt: res.timestampText || getCurrentWIBText(),
      lat: res.lat,
      lng: res.lng,
      alamat: res.alamat,
    };
    setHandoverPhotos((prev) => [...prev, newPhoto]);
    setLastLocation({
      lat: res.lat ?? GINTANGAN_PRESET.lat,
      lng: res.lng ?? GINTANGAN_PRESET.lng,
      alamat: res.alamat || 'KDKMP Gintangan Blimbingsari, Banyuwangi',
    });
    onNotify(`Foto watermark serah terima #${handoverPhotos.length + 1} ditambahkan.`, 'success');
  };

  const runInvoiceOcr = async (
    targetPhotos: GoodsReceiptPhoto[],
    mode: 'auto-append' | 'replace'
  ) => {
    if (targetPhotos.length === 0 || ocrBusy) return;
    setOcrBusy(true);
    setOcrStatus(null);
    try {
      const result = await extractGoodsReceiptFromPhotos(targetPhotos);
      if (!result.ok) {
        setOcrStatus({ type: 'error', message: result.error });
        onNotify(result.error, 'warning');
        return;
      }

      const { data } = result;
      const filledFields: string[] = [];

      if (data.docType) {
        setDocType(data.docType);
        filledFields.push('jenis dokumen');
      }

      if (
        data.docNumber &&
        (mode === 'replace' || !docNumber.trim() || docNumber.trim() === defaultDocNumberRef.current)
      ) {
        setDocNumber(data.docNumber);
        filledFields.push('no. dokumen');
      }

      if (data.receivedDate) {
        setReceivedAtLocal((prev) => {
          const currentTime = /^\d{4}-\d{2}-\d{2}T(\d{2}:\d{2})/.exec(prev)?.[1] || '09:00';
          const nextTime = data.receivedTime || currentTime;
          return `${data.receivedDate}T${nextTime}`;
        });
        filledFields.push('tanggal terima');
      }

      if (data.supplier && (mode === 'replace' || !supplier.trim())) {
        setSupplier(data.supplier);
        filledFields.push('supplier/pengirim');
      }

      if (data.notes) {
        setNotes((prev) => {
          const existing = prev.trim();
          if (mode === 'replace' || !existing) return data.notes;
          if (existing.toLowerCase().includes(data.notes.toLowerCase())) return existing;
          return `${existing}\n${data.notes}`;
        });
      }

      let mappedItems: GoodsReceiptItemDraft[] = [];
      if (data.items.length > 0) {
        mappedItems = data.items.map((it) => {
          const matched = matchCatalogProduct(it.productName, products);
          const unit = normalizeReceiptUnit(it.unit || matched?.unit || 'Pcs', UNIT_OPTIONS);
          const qty = Math.max(1, safeNum(it.qty, 1));
          const rawUnitPrice = Math.max(0, Math.round(safeNum(it.unitPrice, 0)));
          const rawSubtotal = Math.max(0, Math.round(safeNum(it.subtotal, 0)));
          const unitPrice = rawUnitPrice > 0 ? rawUnitPrice : rawSubtotal > 0 ? Math.round(rawSubtotal / qty) : 0;
          const subtotal = rawSubtotal > 0 ? rawSubtotal : unitPrice > 0 ? unitPrice * qty : 0;
          const subtotalManual = rawSubtotal > 0 && unitPrice > 0 && rawSubtotal !== unitPrice * qty;
          return {
            id: genIdempotencyKey('ITM'),
            productId: matched?.id || '',
            productName: matched ? matched.name : it.productName.trim(),
            qty,
            unit,
            unitPrice,
            subtotal,
            subtotalManual,
            // Quality intentionally left blank for manual inspection by staff
            quality: '',
            batch: it.batch.trim() || matched?.batch || '',
            expDate: it.expDate.trim(),
            note: it.note.trim(),
            autoFilled: true,
          };
        });

        setItems((prev) => {
          const isSingleUntouchedDefault =
            prev.length === 1 &&
            !prev[0].autoFilled &&
            safeNum(prev[0].qty, 0) === 1 &&
            !prev[0].note?.trim() &&
            !prev[0].expDate?.trim() &&
            (prev[0].productId === (products[0]?.id || '') || !prev[0].productName.trim());

          if (mode === 'replace' || isSingleUntouchedDefault) {
            return mappedItems;
          }

          const existingKeys = new Set(
            prev.map((r) => `${r.productName.trim().toLowerCase()}|${safeNum(r.qty, 0)}|${r.unit.toLowerCase()}`)
          );
          const uniqueNew = mappedItems.filter(
            (r) =>
              !existingKeys.has(
                `${r.productName.trim().toLowerCase()}|${safeNum(r.qty, 0)}|${r.unit.toLowerCase()}`
              )
          );
          return uniqueNew.length > 0 ? [...prev, ...uniqueNew] : prev;
        });
        filledFields.push(`${mappedItems.length} barang`);
      }

      const extractedTotal = Math.max(0, Math.round(safeNum(data.totalAmount, 0)));
      const mappedSum = mappedItems.reduce((s, r) => s + safeNum(r.subtotal, 0), 0);
      if (extractedTotal > 0) {
        if (mode === 'replace' || mappedSum !== extractedTotal) {
          setInvoiceTotalOverride(extractedTotal !== mappedSum ? extractedTotal : null);
        }
        filledFields.push(`total harga (${formatRp(extractedTotal)})`);
      } else if (mode === 'replace') {
        setInvoiceTotalOverride(null);
      }

      if (filledFields.length === 0) {
        const msg =
          'Foto berhasil dipindai, namun teks faktur/STB belum terbaca jelas. Coba foto lebih terang dan lurus.';
        setOcrStatus({ type: 'warning', message: msg });
        onNotify(msg, 'warning');
      } else {
        const reminder =
          mappedItems.length > 0
            ? ' Silakan pilih Quality secara manual pada setiap barang.'
            : '';
        const msg = `Berhasil mengisi otomatis: ${filledFields.join(', ')}.${reminder}`;
        setOcrStatus({ type: 'success', message: msg });
        onNotify(msg, 'success');
      }
    } finally {
      setOcrBusy(false);
    }
  };

  const handleUploadDocFiles = async (
    fileList: FileList | null,
    tag: 'STB' | 'Faktur' | 'Lampiran'
  ) => {
    if (!fileList || fileList.length === 0) return;
    setUploadingDocs(true);
    let added: GoodsReceiptPhoto[] = [];
    try {
      const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
      if (files.length === 0) {
        onNotify('Pilih file gambar (JPG/PNG/WebP) untuk dokumen STB atau Faktur.', 'warning');
        return;
      }
      const capturedAt = getCurrentWIBText();
      for (const f of files) {
        const compressed = await compressImageFile(f, 1500, 0.85);
        if (compressed) {
          added.push({
            id: genIdempotencyKey('DOC'),
            photo: compressed,
            label: tag,
            caption: f.name.replace(/\.[^.]+$/, ''),
            capturedAt,
          });
        }
      }
      if (added.length > 0) {
        setDocumentPhotos((prev) => [...prev, ...added]);
        onNotify(`${added.length} foto ${tag} ditambahkan ke antrean PDF.`, 'success');
      } else {
        onNotify('Gagal memproses foto yang dipilih.', 'error');
      }
    } catch {
      onNotify('Terjadi kesalahan saat membaca file foto.', 'error');
    } finally {
      setUploadingDocs(false);
    }

    if (added.length > 0 && autoExtractOnUpload && !ocrBusy) {
      await runInvoiceOcr(added, 'auto-append');
    }
  };

  const moveDocPhoto = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= documentPhotos.length) return;
    setDocumentPhotos((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const buildDraftReceipt = (): GoodsReceipt | null => {
    if (validItems.length === 0) {
      onNotify('Tambahkan minimal 1 barang dengan jumlah lebih dari 0.', 'error');
      return null;
    }
    const missingQuality = validItems.filter((i) => !i.quality);
    if (missingQuality.length > 0) {
      onNotify(
        `Silakan pilih Quality secara manual pada ${missingQuality.length} barang sebelum melanjutkan.`,
        'warning'
      );
      return null;
    }
    const { iso, text } = formatDateTimeLocalToWibText(receivedAtLocal);
    const id = genIdempotencyKey('GRC');
    const cleanDocNumber = docNumber.trim() || `${docType.replace(/[^A-Z]/g, '')}-${id.slice(-6)}`;
    const normalizedItems: GoodsReceiptItem[] = validItems.map((i) => {
      const qty = Math.max(1, safeNum(i.qty, 1));
      const unitPrice = Math.max(0, Math.round(safeNum(i.unitPrice, 0)));
      const rawSub = Math.max(0, Math.round(safeNum(i.subtotal, 0)));
      const subtotal = rawSub > 0 ? rawSub : unitPrice > 0 ? unitPrice * qty : 0;
      return {
        id: i.id,
        productId: i.productId,
        productName: i.productName.trim(),
        qty,
        unit: i.unit.trim() || 'Pcs',
        unitPrice: unitPrice > 0 ? unitPrice : undefined,
        subtotal: subtotal > 0 ? subtotal : undefined,
        quality: i.quality as GoodsReceiptQuality,
        batch: i.batch?.trim() || '',
        expDate: i.expDate?.trim() || '',
        note: i.note?.trim() || '',
      };
    });
    const draftTotalAmount =
      invoiceTotalOverride !== null && invoiceTotalOverride > 0
        ? Math.round(invoiceTotalOverride)
        : normalizedItems.reduce((sum, it) => sum + safeNum(it.subtotal, 0), 0);
    const draft: GoodsReceipt = {
      id,
      docType,
      docNumber: cleanDocNumber,
      receivedAtISO: iso,
      receivedAtText: text,
      supplier: supplier.trim() || 'Supplier Umum',
      receiverName: receiverName.trim() || activeUserName || 'Petugas Gudang',
      receiverRole: activeUserRole || 'Pramuniaga',
      location: lastLocation.alamat || 'KDKMP Gintangan Blimbingsari, Banyuwangi',
      lat: lastLocation.lat,
      lng: lastLocation.lng,
      items: normalizedItems,
      totalAmount: draftTotalAmount > 0 ? draftTotalAmount : undefined,
      overallQuality: deriveOverallQuality(normalizedItems) || 'Baik',
      handoverPhotos,
      documentPhotos,
      notes: notes.trim(),
      scanMode,
      stockUpdated: updateStock,
      pdfFileName: '',
      syncStatus: 'pending',
    };
    draft.pdfFileName = buildDefaultReceiptPdfName(draft);
    return draft;
  };

  const handleDownloadPreviewPdf = async () => {
    const draft = buildDraftReceipt();
    if (!draft) return;
    setPreviewBusy(true);
    try {
      const blob = await buildGoodsReceiptPdfBlob(draft);
      triggerDownloadBlob(blob, draft.pdfFileName);
      onNotify(`Preview PDF berhasil dibuat (${estimatedPdfPages} halaman).`, 'success');
    } catch {
      onNotify('Gagal membuat file PDF. Pastikan foto valid.', 'error');
    } finally {
      setPreviewBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    const draft = buildDraftReceipt();
    if (!draft) return;
    if (!supplier.trim()) {
      onNotify('Nama supplier / pengirim wajib diisi.', 'warning');
      return;
    }
    setSaving(true);
    try {
      // Automatically build and download PDF upon saving
      const blob = await buildGoodsReceiptPdfBlob(draft);
      onSaveReceipt(draft, updateStock);
      triggerDownloadBlob(blob, draft.pdfFileName);
      setShowCreateModal(false);
    } catch {
      onSaveReceipt(draft, updateStock);
      setShowCreateModal(false);
      onNotify('Data tersimpan, namun unduh otomatis PDF gagal. Coba unduh dari riwayat.', 'warning');
    } finally {
      setSaving(false);
    }
  };

  const handlePreviewScannedDoc = async (
    photo: GoodsReceiptPhoto,
    idx: number,
    mode: GoodsReceiptScanMode,
    docRef?: string
  ) => {
    setScanPreviewBusyId(photo.id);
    try {
      const processed = await renderScannedDocumentPreview(photo.photo, mode);
      const modeLabel =
        mode === 'scan-bw'
          ? 'Scan Hitam-Putih'
          : mode === 'scan-color'
            ? 'Scan Warna'
            : 'Foto Asli';
      onOpenPhoto(processed, `${photo.label} #${idx + 1} (${modeLabel})${docRef ? ` · ${docRef}` : ''}`);
    } catch {
      onOpenPhoto(photo.photo, `${photo.label} #${idx + 1}`);
    } finally {
      setScanPreviewBusyId(null);
    }
  };

  const handleExportSavedPdf = async (
    receipt: GoodsReceipt,
    mode: 'download' | 'share',
    overrideScanMode?: GoodsReceiptScanMode
  ) => {
    setPdfBusyId(receipt.id);
    try {
      const blob = await buildGoodsReceiptPdfBlob(receipt, overrideScanMode);
      const filename = receipt.pdfFileName || buildDefaultReceiptPdfName(receipt);
      if (mode === 'share') {
        const res = await shareOrDownloadPdf(blob, filename);
        onNotify(
          res === 'shared' ? `Dokumen PDF ${filename} siap dibagikan.` : `PDF diunduh: ${filename}`,
          'success'
        );
      } else {
        triggerDownloadBlob(blob, filename);
        onNotify(`PDF berhasil diunduh: ${filename}`, 'success');
      }
    } catch {
      onNotify('Gagal membuat dokumen PDF dari arsip ini.', 'error');
    } finally {
      setPdfBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Compact Stats + Toolbar */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="grid grid-cols-3 divide-x divide-slate-100 border-b border-slate-100">
          <div className="px-4 py-3 sm:px-5">
            <p className="text-[11px] font-semibold text-slate-500">Arsip STB &amp; Faktur</p>
            <p className="mt-0.5 text-lg font-extrabold tabular-nums text-slate-900">
              {receipts.length}
            </p>
          </div>
          <div className="px-4 py-3 sm:px-5">
            <p className="text-[11px] font-semibold text-slate-500">Total Unit Diterima</p>
            <p className="mt-0.5 text-lg font-extrabold tabular-nums text-emerald-700">
              {totalReceivedUnits.toLocaleString('id-ID')}
            </p>
          </div>
          <div className="px-4 py-3 sm:px-5">
            <p className="text-[11px] font-semibold text-slate-500">Lampiran Foto PDF</p>
            <p className="mt-0.5 text-lg font-extrabold tabular-nums text-slate-900">
              {totalAttachments}
            </p>
          </div>
        </div>
        <div className="p-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari no. STB/faktur, supplier, penerima, atau barang..."
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
            />
          </div>
          <button
            type="button"
            disabled={readOnly}
            onClick={() => {
              resetForm();
              setShowCreateModal(true);
            }}
            className="inline-flex items-center justify-center gap-1.5 min-h-[42px] rounded-xl bg-red-700 px-4 py-2 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <Camera className="w-4 h-4" />
            Terima Barang (STB / Faktur)
          </button>
        </div>
      </div>

      {/* History List */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Riwayat Penerimaan Barang (STB &amp; Faktur)
            </h3>
            <p className="text-xs text-slate-500">
              Setiap serah terima otomatis menghasilkan dokumen PDF lengkap beserta foto watermark dan scan multi-halaman.
            </p>
          </div>
        </div>

        {filteredReceipts.length === 0 ? (
          <div className="px-4 py-12 text-center space-y-2">
            <PackageCheck className="w-9 h-9 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">
              {receipts.length === 0
                ? 'Belum ada data penerimaan barang.'
                : 'Tidak ada dokumen yang cocok dengan pencarian.'}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Gunakan tombol &ldquo;Terima Barang (STB / Faktur)&rdquo; untuk mencatat waktu, barang, quantity, quality, foto watermark serah terima, dan menggabungkan foto STB/Faktur menjadi PDF otomatis.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredReceipts.map((r) => {
              const rTotalQty = r.items.reduce((s, i) => s + safeNum(i.qty, 0), 0);
              const rTotalAmount =
                safeNum(r.totalAmount, 0) > 0
                  ? safeNum(r.totalAmount, 0)
                  : r.items.reduce(
                      (s, i) => s + (safeNum(i.subtotal, 0) || safeNum(i.unitPrice, 0) * safeNum(i.qty, 0)),
                      0
                    );
              const allPhotos = [...r.handoverPhotos, ...r.documentPhotos];
              const isBusy = pdfBusyId === r.id;
              return (
                <div key={r.id} className="p-4 sm:px-5 space-y-3 hover:bg-slate-50/40">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span className="font-mono text-xs font-bold text-slate-900">
                          {r.docNumber}
                        </span>
                        <span className="text-xs font-semibold text-slate-500">
                          {r.docType}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${qualityTextClass(
                            r.overallQuality
                          )}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${qualityDotClass(r.overallQuality)}`} />
                          {r.overallQuality}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 tabular-nums">
                        {r.receivedAtText} · Supplier: <span className="font-semibold text-slate-800">{r.supplier}</span> · Penerima: <span className="font-semibold text-slate-800">{r.receiverName}</span>
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {r.items.slice(0, 3).map((i) => `${i.productName} (${i.qty} ${i.unit} · ${i.quality})`).join(' | ')}
                        {r.items.length > 3 ? ` +${r.items.length - 3} barang lainnya` : ''}
                        {' '}· Total <span className="font-semibold tabular-nums text-slate-700">{rTotalQty} unit</span>
                        {rTotalAmount > 0 && (
                          <>
                            {' '}· <span className="font-bold tabular-nums text-emerald-700">{formatRp(rTotalAmount)}</span>
                          </>
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setDetailScanMode(r.scanMode ?? 'scan-color');
                          setDetailReceipt(r);
                        }}
                        className="inline-flex items-center gap-1 min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Detail
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleExportSavedPdf(r, 'download')}
                        className="inline-flex items-center gap-1 min-h-[36px] rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        Unduh PDF
                      </button>
                      {onOpenTelegramReceipt && (
                        <button
                          type="button"
                          onClick={() => onOpenTelegramReceipt(r)}
                          className="inline-flex items-center gap-1 min-h-[36px] rounded-xl border border-sky-200 bg-sky-50 px-3 text-xs font-semibold text-sky-800 hover:bg-sky-100"
                          title={`Kirim laporan Telegram untuk ${r.docNumber || r.id}`}
                        >
                          <Send className="w-3.5 h-3.5" />
                          Telegram
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleExportSavedPdf(r, 'share')}
                        className="inline-flex items-center gap-1 min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        Bagikan
                      </button>
                    </div>
                  </div>

                  {allPhotos.length > 0 && (
                    <div className="flex items-center gap-2 overflow-x-auto clean-scroll pb-1">
                      {allPhotos.slice(0, 6).map((p, idx) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() =>
                            onOpenPhoto(
                              p.photo,
                              `${p.label} #${idx + 1} · ${r.docNumber}`
                            )
                          }
                          className="group relative shrink-0 w-16 h-16 rounded-lg overflow-hidden border border-slate-200 bg-slate-100"
                          title={`Lihat ${p.label}`}
                        >
                          <img
                            src={p.photo}
                            alt={p.label}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          />
                          <span className="absolute inset-x-0 bottom-0 bg-slate-900/75 px-1 py-0.5 text-[9px] font-bold text-white truncate">
                            {p.label === 'Serah Terima' ? 'WM' : p.label}
                          </span>
                        </button>
                      ))}
                      {allPhotos.length > 6 && (
                        <span className="text-[11px] font-semibold text-slate-500 pl-1 whitespace-nowrap">
                          +{allPhotos.length - 6} foto
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* CREATE MODAL */}
      <Modal
        open={showCreateModal}
        title="Terima Barang (STB / Faktur) & PDF Otomatis"
        onClose={() => {
          if (!saving) setShowCreateModal(false);
        }}
        maxWidth="max-w-4xl"
      >
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Section 1: Metadata */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
              <h4 className="text-xs font-bold text-slate-800">
                1. Waktu &amp; Identitas Dokumen
              </h4>
              <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                {formatDateTimeLocalToWibText(receivedAtLocal).text}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Jenis Dokumen
                </label>
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
                  {DOC_TYPES.map((dt) => (
                    <button
                      key={dt}
                      type="button"
                      onClick={() => {
                        setDocType(dt);
                        if (dt === 'Faktur') setNextDocTag('Faktur');
                        else if (dt === 'STB') setNextDocTag('STB');
                      }}
                      className={`min-h-[34px] rounded-lg px-2 text-[11px] font-bold transition-colors whitespace-nowrap ${
                        docType === dt
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {dt === 'STB & Faktur' ? 'Keduanya' : dt}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nomor STB / Faktur
                </label>
                <input
                  type="text"
                  required
                  value={docNumber}
                  onChange={(e) => setDocNumber(e.target.value)}
                  placeholder="Contoh: STB-20261225-01"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Waktu Penerimaan (WIB)
                </label>
                <input
                  type="datetime-local"
                  required
                  value={receivedAtLocal}
                  onChange={(e) => setReceivedAtLocal(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
                />
              </div>

              <div className="sm:col-span-2 lg:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Supplier / Pengirim / Kurir *
                </label>
                <input
                  type="text"
                  required
                  value={supplier}
                  onChange={(e) => setSupplier(e.target.value)}
                  placeholder="Contoh: Bulog Banyuwangi / PT Sumber Pangan (Supir: Pak Joko)"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Penerima Barang
                </label>
                <input
                  type="text"
                  required
                  value={receiverName}
                  onChange={(e) => setReceiverName(e.target.value)}
                  placeholder="Nama petugas penerima"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
                />
              </div>
            </div>
          </section>

          {/* Section 2: Items Table */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
              <div>
                <h4 className="text-xs font-bold text-slate-800">
                  2. Daftar Barang, Quantity, Harga &amp; Quality
                </h4>
                <p className="text-[11px] text-slate-500 tabular-nums">
                  {validItems.length} barang · Total {totalQty} unit
                  {effectiveTotalAmount > 0 && (
                    <>
                      {' '}· Total Harga{' '}
                      <span className="font-bold text-emerald-700">{formatRp(effectiveTotalAmount)}</span>
                    </>
                  )}{' '}
                  · Kondisi umum:{' '}
                  {overallQuality ? (
                    <span className={`font-bold ${qualityTextClass(overallQuality)}`}>
                      {overallQuality}
                    </span>
                  ) : (
                    <span className="font-bold text-amber-700">
                      Menunggu pilihan Quality manual ({missingQualityCount} barang)
                    </span>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setItems((prev) => [...prev, createEmptyItemRow(products)])}
                className="inline-flex items-center gap-1 min-h-[34px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-50"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Barang
              </button>
            </div>

            <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 overflow-hidden bg-slate-50/40">
              {items.map((row, idx) => (
                <div key={row.id} className="p-3 space-y-2.5 bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                        Barang #{idx + 1}
                      </span>
                      {row.autoFilled && (
                        <span className="text-[10px] font-bold text-sky-700">
                          · Otomatis dari scan
                        </span>
                      )}
                      {!row.quality && (
                        <span className="text-[10px] font-bold text-amber-700">
                          · Pilih Quality manual
                        </span>
                      )}
                    </div>
                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setItems((prev) => prev.filter((x) => x.id !== row.id))}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 hover:underline"
                      >
                        <Trash2 className="w-3 h-3" />
                        Hapus
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <div className="sm:col-span-5 space-y-1.5">
                      <select
                        value={row.productId || ''}
                        onChange={(e) => handleSelectProduct(row.id, e.target.value)}
                        className="w-full min-h-[38px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 focus:bg-white"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} (Stok: {p.stock} {p.unit})
                          </option>
                        ))}
                        <option value="">-- Barang lain / input manual --</option>
                      </select>
                      {!row.productId && (
                        <input
                          type="text"
                          required
                          value={row.productName}
                          onChange={(e) => handleUpdateItem(row.id, { productName: e.target.value })}
                          placeholder="Tulis nama barang..."
                          className="w-full min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900"
                        />
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:col-span-3 gap-2">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5 sm:sr-only">
                          Qty
                        </label>
                        <input
                          type="number"
                          min={1}
                          required
                          value={row.qty}
                          onChange={(e) =>
                            handleUpdateItem(row.id, { qty: Math.max(0, safeNum(e.target.value, 0)) })
                          }
                          placeholder="Qty"
                          className="w-full min-h-[38px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-bold tabular-nums text-slate-900 focus:bg-white"
                        />
                      </div>
                      <div>
                        <select
                          value={row.unit}
                          onChange={(e) => handleUpdateItem(row.id, { unit: e.target.value })}
                          className="w-full min-h-[38px] rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs text-slate-900 focus:bg-white"
                        >
                          {row.unit && !UNIT_OPTIONS.includes(row.unit) && (
                            <option value={row.unit}>{row.unit}</option>
                          )}
                          {UNIT_OPTIONS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="sm:col-span-4">
                      <select
                        required
                        value={row.quality}
                        onChange={(e) =>
                          handleUpdateItem(row.id, {
                            quality: e.target.value as GoodsReceiptQuality | '',
                          })
                        }
                        className={`w-full min-h-[38px] rounded-lg border px-2.5 text-xs font-bold focus:bg-white ${
                          !row.quality
                            ? 'border-amber-400 bg-amber-50 text-amber-800 focus:border-amber-500 focus:ring-2 focus:ring-amber-200'
                            : `border-slate-200 bg-slate-50 ${qualityTextClass(row.quality)}`
                        }`}
                      >
                        {(!row.quality || row.autoFilled) && (
                          <option value="" className="text-slate-600">
                            -- Pilih Quality (Manual) --
                          </option>
                        )}
                        {QUALITY_OPTIONS.map((q) => (
                          <option key={q} value={q} className="text-slate-900">
                            Quality: {q}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <div className="sm:col-span-4">
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                        Harga Satuan (Rp)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={row.unitPrice && row.unitPrice > 0 ? row.unitPrice : ''}
                        onChange={(e) =>
                          handleUpdateItem(row.id, {
                            unitPrice: Math.max(0, Math.round(safeNum(e.target.value, 0))),
                          })
                        }
                        placeholder="0"
                        className="w-full min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold tabular-nums text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                        Subtotal Harga (Rp){row.subtotalManual ? ' · manual' : ''}
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={row.subtotal && row.subtotal > 0 ? row.subtotal : ''}
                        onChange={(e) =>
                          handleUpdateItem(row.id, {
                            subtotal: Math.max(0, Math.round(safeNum(e.target.value, 0))),
                          })
                        }
                        placeholder="Otomatis (qty × harga)"
                        className="w-full min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-bold tabular-nums text-emerald-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-200 focus:border-emerald-600"
                      />
                    </div>
                    <div className="sm:col-span-4 flex flex-col justify-end">
                      <div className="min-h-[36px] rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 flex items-center justify-between text-[11px]">
                        <span className="text-slate-500">Nilai baris</span>
                        <span className="font-bold tabular-nums text-slate-900">
                          {formatRp(
                            safeNum(row.subtotal, 0) > 0
                              ? safeNum(row.subtotal, 0)
                              : safeNum(row.unitPrice, 0) * safeNum(row.qty, 0)
                          )}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <input
                      type="text"
                      value={row.batch || ''}
                      onChange={(e) => handleUpdateItem(row.id, { batch: e.target.value })}
                      placeholder="No. Batch / Lot (opsional)"
                      className="sm:col-span-3 min-h-[34px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-mono text-slate-800 focus:bg-white"
                    />
                    <input
                      type="date"
                      value={row.expDate || ''}
                      onChange={(e) => handleUpdateItem(row.id, { expDate: e.target.value })}
                      aria-label="Tanggal Kedaluwarsa"
                      className="sm:col-span-3 min-h-[34px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] tabular-nums text-slate-800 focus:bg-white"
                    />
                    <input
                      type="text"
                      value={row.note || ''}
                      onChange={(e) => handleUpdateItem(row.id, { note: e.target.value })}
                      placeholder="Catatan kondisi barang (contoh: kemasan rapi / 1 dus penyok)"
                      className="sm:col-span-6 min-h-[34px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] text-slate-800 focus:bg-white"
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* Ringkasan Sub Harga & Total Faktur */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div className="space-y-0.5 text-xs">
                <p className="font-bold text-slate-800">Ringkasan Harga Penerimaan</p>
                <p className="text-[11px] text-slate-500 tabular-nums">
                  Jumlah subtotal barang: <span className="font-semibold text-slate-800">{formatRp(itemsTotalAmount)}</span>
                  {invoiceTotalOverride !== null && invoiceTotalOverride > 0 && invoiceTotalOverride !== itemsTotalAmount && (
                    <span className="text-amber-700"> · berbeda dari grand total faktur (cek diskon/PPN/ongkir)</span>
                  )}
                </p>
              </div>
              <div className="w-full sm:w-56">
                <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                  Total Tagihan Faktur (Rp) — opsional
                </label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={invoiceTotalOverride !== null && invoiceTotalOverride > 0 ? invoiceTotalOverride : ''}
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    if (!raw) {
                      setInvoiceTotalOverride(null);
                      return;
                    }
                    const parsed = Math.max(0, Math.round(safeNum(raw, 0)));
                    setInvoiceTotalOverride(parsed > 0 ? parsed : null);
                  }}
                  placeholder={itemsTotalAmount > 0 ? String(itemsTotalAmount) : 'Otomatis jumlah subtotal'}
                  className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-extrabold tabular-nums text-emerald-800 focus:outline-none focus:ring-2 focus:ring-emerald-200 focus:border-emerald-600"
                />
              </div>
            </div>

            <label className="flex items-start gap-2.5 pt-1 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={updateStock}
                onChange={(e) => setUpdateStock(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-red-700 focus:ring-red-600"
              />
              <span className="text-xs text-slate-700">
                Otomatis tambahkan stok gudang &amp; catat <span className="font-semibold">Log Mutasi Masuk</span> untuk barang katalog yang berkualitas <span className="font-semibold text-emerald-700">Baik</span>.
              </span>
            </label>
          </section>

          {/* Section 3: Watermark Camera for Handover */}
          <section className="space-y-3">
            <div className="pb-1.5 border-b border-slate-100">
              <h4 className="text-xs font-bold text-slate-800">
                3. Kamera Watermark Serah Terima Barang ({handoverPhotos.length} foto)
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Watermark otomatis menampilkan GPS, waktu WIB, ringkasan barang, quantity, dan quality. Anda bisa mengambil lebih dari 1 foto serah terima.
              </p>
              <p className="mt-1.5 rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5 font-mono text-[10px] text-slate-700 break-words">
                Watermark aktif: {watermarkNoteText}
              </p>
            </div>

            <LiveGpsCamera
              value=""
              onCapture={handleHandoverCapture}
              noteText={watermarkNoteText}
              badgeText="Serah Terima Barang"
              filePrefix={`stb_${docNumber || 'barang'}`}
              compact
              initialFacingMode="environment"
              onNotify={onNotify}
            />

            {handoverPhotos.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {handoverPhotos.map((p, idx) => (
                  <div
                    key={p.id}
                    className="rounded-xl border border-slate-200 overflow-hidden bg-white"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenPhoto(p.photo, `Foto Watermark #${idx + 1}`)}
                      className="block w-full aspect-video bg-slate-100 overflow-hidden"
                    >
                      <img src={p.photo} alt={`Watermark ${idx + 1}`} className="w-full h-full object-cover" />
                    </button>
                    <div className="p-2 flex items-center justify-between gap-1">
                      <div className="min-w-0">
                        <p className="text-[10px] font-bold text-slate-800 truncate">
                          Watermark #{idx + 1}
                        </p>
                        <p className="text-[9px] text-slate-500 truncate">{p.capturedAt}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setHandoverPhotos((prev) => prev.filter((x) => x.id !== p.id))
                        }
                        className="p-1 text-red-700 hover:bg-red-50 rounded-lg shrink-0"
                        title="Hapus foto"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Section 4: Multi-photo upload / camera scan for STB / Faktur -> Auto PDF */}
          <section className="space-y-3">
            <div className="pb-1.5 border-b border-slate-100">
              <h4 className="text-xs font-bold text-slate-800">
                4. Foto Dokumen STB / Faktur Multi-Halaman → Otomatis PDF ({documentPhotos.length} foto)
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Ambil foto langsung dari kamera atau pilih beberapa foto sekaligus. Semua foto akan otomatis digabung berurutan menjadi 1 dokumen PDF.
              </p>
            </div>

            {/* Mode Scan Dokumen PDF + Auto-Fill OCR */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-bold text-slate-800">
                  Mode Hasil Scan PDF (Otomatis Hapus Bayangan &amp; Putihkan Kertas)
                </p>
                <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-0.5">
                  {SCAN_MODE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setScanMode(opt.id)}
                      className={`min-h-[30px] rounded-md px-2.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
                        scanMode === opt.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                {SCAN_MODE_OPTIONS.find((o) => o.id === scanMode)?.desc} — halaman STB/Faktur dicetak penuh ukuran A4 agar mirip hasil scan dokumen asli.
              </p>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-slate-200/80">
                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoExtractOnUpload}
                    onChange={(e) => setAutoExtractOnUpload(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-red-700 focus:ring-red-600"
                  />
                  <span className="text-[11px] text-slate-700 leading-snug">
                    <span className="font-bold text-slate-900">Isi otomatis dari foto Faktur / STB</span>{' '}
                    (supplier/pengirim/kurir, no. dokumen, tanggal, daftar barang &amp; harga).{' '}
                    <span className="font-semibold text-amber-800">Quality tetap diisi manual.</span>
                  </span>
                </label>

                <button
                  type="button"
                  disabled={ocrBusy || uploadingDocs || documentPhotos.length === 0}
                  onClick={() => void runInvoiceOcr(documentPhotos, 'replace')}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[36px] rounded-lg bg-sky-700 px-3 text-[11px] font-bold text-white hover:bg-sky-800 disabled:opacity-45 whitespace-nowrap shrink-0"
                >
                  {ocrBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ScanText className="w-3.5 h-3.5" />
                  )}
                  {ocrBusy ? 'Membaca Faktur...' : 'Baca & Isi Ulang dari Foto'}
                </button>
              </div>

              {ocrBusy && (
                <div className="flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] font-semibold text-sky-900">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-sky-700" />
                  <span>
                    Sedang membaca foto Faktur/STB &amp; mengisi daftar barang beserta supplier/pengirim otomatis...
                  </span>
                </div>
              )}

              {!ocrBusy && ocrStatus && (
                <div
                  className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] leading-snug ${
                    ocrStatus.type === 'success'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : ocrStatus.type === 'warning'
                        ? 'border-amber-200 bg-amber-50 text-amber-900'
                        : 'border-red-200 bg-red-50 text-red-900'
                  }`}
                >
                  {ocrStatus.type === 'success' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0 text-emerald-700" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                  )}
                  <span>{ocrStatus.message}</span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
                {DOC_PHOTO_LABELS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setNextDocTag(tag)}
                    className={`min-h-[32px] rounded-lg px-2.5 text-[11px] font-bold ${
                      nextDocTag === tag
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Label: {tag}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={docCameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    void handleUploadDocFiles(e.target.files, nextDocTag);
                    e.target.value = '';
                  }}
                />
                <input
                  ref={docGalleryInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    void handleUploadDocFiles(e.target.files, nextDocTag);
                    e.target.value = '';
                  }}
                />

                <button
                  type="button"
                  disabled={uploadingDocs}
                  onClick={() => docCameraInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl bg-slate-900 px-3.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Foto dari Kamera
                </button>
                <button
                  type="button"
                  disabled={uploadingDocs}
                  onClick={() => docGalleryInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  {uploadingDocs ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ImagePlus className="w-3.5 h-3.5" />
                  )}
                  Upload Banyak Foto
                </button>
              </div>
            </div>

            {documentPhotos.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-6 text-center text-xs text-slate-500">
                Belum ada foto STB / Faktur. Anda bisa mengambil foto berulang kali dari kamera atau memilih banyak foto sekaligus untuk otomatis digabung ke PDF.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                {documentPhotos.map((p, idx) => (
                  <div
                    key={p.id}
                    className="rounded-xl border border-slate-200 overflow-hidden bg-white flex flex-col"
                  >
                    <button
                      type="button"
                      disabled={scanPreviewBusyId === p.id}
                      onClick={() => void handlePreviewScannedDoc(p, idx, scanMode, docNumber)}
                      className="relative block w-full aspect-[3/4] bg-slate-100 overflow-hidden"
                      title="Klik untuk lihat hasil scan PDF"
                    >
                      <img src={p.photo} alt={`${p.label} ${idx + 1}`} className="w-full h-full object-cover" />
                      <span className="absolute top-1.5 left-1.5 rounded-md bg-slate-900/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                        Hal. {1 + handoverPhotos.length + idx + 1}
                      </span>
                      <span className="absolute inset-x-1.5 bottom-1.5 rounded-md bg-slate-900/80 px-1.5 py-0.5 text-[10px] font-semibold text-white text-center">
                        {scanPreviewBusyId === p.id
                          ? 'Memproses scan...'
                          : scanMode === 'original'
                            ? 'Lihat Foto Asli'
                            : 'Lihat Hasil Scan'}
                      </span>
                    </button>
                    <div className="p-2 space-y-1.5">
                      <select
                        value={p.label}
                        onChange={(e) =>
                          setDocumentPhotos((prev) =>
                            prev.map((x) =>
                              x.id === p.id
                                ? { ...x, label: e.target.value as 'STB' | 'Faktur' | 'Lampiran' }
                                : x
                            )
                          )
                        }
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-800"
                      >
                        {DOC_PHOTO_LABELS.map((tag) => (
                          <option key={tag} value={tag}>
                            {tag}
                          </option>
                        ))}
                      </select>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveDocPhoto(idx, -1)}
                            className="p-1 rounded hover:bg-slate-100 text-slate-600 disabled:opacity-30"
                            title="Geser kiri"
                          >
                            <ArrowLeft className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === documentPhotos.length - 1}
                            onClick={() => moveDocPhoto(idx, 1)}
                            className="p-1 rounded hover:bg-slate-100 text-slate-600 disabled:opacity-30"
                            title="Geser kanan"
                          >
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setDocumentPhotos((prev) => prev.filter((x) => x.id !== p.id))
                          }
                          className="p-1 rounded hover:bg-red-50 text-red-700"
                          title="Hapus halaman"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Section 5: Notes & Auto PDF Summary */}
          <section className="space-y-3 pt-2 border-t border-slate-200">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Catatan Umum Serah Terima (opsional)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Contoh: Seluruh barang sesuai PO, diterima lengkap tanpa selisih."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
              />
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-slate-700">
                <FileText className="w-4 h-4 text-red-700 shrink-0" />
                <span>
                  PDF otomatis (<strong className="tabular-nums">{estimatedPdfPages} halaman</strong>): 1 hal. rincian STB/Faktur
                  {handoverPhotos.length > 0 ? ` + ${handoverPhotos.length} foto watermark` : ''}
                  {documentPhotos.length > 0 ? ` + ${documentPhotos.length} foto dokumen` : ''}
                  {effectiveTotalAmount > 0 && (
                    <>
                      {' '}· Total <strong className="tabular-nums text-emerald-700">{formatRp(effectiveTotalAmount)}</strong>
                    </>
                  )}
                </span>
              </div>
              <span className="font-mono text-[10px] text-slate-500">
                {buildDefaultReceiptPdfName({ docType, docNumber, id: 'BARU' })}
              </span>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                disabled={previewBusy || saving}
                onClick={handleDownloadPreviewPdf}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                {previewBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                Unduh Preview PDF
              </button>
              <button
                type="submit"
                disabled={saving || previewBusy}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-xl bg-red-700 px-5 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                Simpan Serah Terima &amp; Buat PDF
              </button>
            </div>
          </section>
        </form>
      </Modal>

      {/* DETAIL MODAL */}
      <Modal
        open={Boolean(detailReceipt)}
        title={
          detailReceipt
            ? `${detailReceipt.docType} · ${detailReceipt.docNumber}`
            : 'Detail Penerimaan'
        }
        onClose={() => setDetailReceipt(null)}
        maxWidth="max-w-3xl"
      >
        {detailReceipt && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs border-b border-slate-100 pb-3">
              <div>
                <p className="text-slate-500">Waktu Terima</p>
                <p className="font-semibold text-slate-900 tabular-nums mt-0.5">
                  {detailReceipt.receivedAtText}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Supplier / Pengirim</p>
                <p className="font-semibold text-slate-900 mt-0.5">{detailReceipt.supplier}</p>
              </div>
              <div>
                <p className="text-slate-500">Penerima</p>
                <p className="font-semibold text-slate-900 mt-0.5">
                  {detailReceipt.receiverName} ({detailReceipt.receiverRole})
                </p>
              </div>
              <div>
                <p className="text-slate-500">Kondisi Umum</p>
                <p className={`font-bold mt-0.5 ${qualityTextClass(detailReceipt.overallQuality)}`}>
                  {detailReceipt.overallQuality}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto clean-scroll rounded-xl border border-slate-200">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Barang</th>
                    <th className="px-3 py-2 font-semibold text-right">Qty</th>
                    <th className="px-3 py-2 font-semibold text-right">Harga Satuan</th>
                    <th className="px-3 py-2 font-semibold text-right">Subtotal</th>
                    <th className="px-3 py-2 font-semibold">Quality</th>
                    <th className="px-3 py-2 font-semibold">Batch / Exp</th>
                    <th className="px-3 py-2 font-semibold">Catatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {detailReceipt.items.map((item) => {
                    const rowSubtotal =
                      safeNum(item.subtotal, 0) > 0
                        ? safeNum(item.subtotal, 0)
                        : safeNum(item.unitPrice, 0) * safeNum(item.qty, 0);
                    return (
                      <tr key={item.id}>
                        <td className="px-3 py-2 font-semibold text-slate-900">{item.productName}</td>
                        <td className="px-3 py-2 text-right font-bold tabular-nums text-slate-900">
                          {item.qty} {item.unit}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-700">
                          {safeNum(item.unitPrice, 0) > 0 ? formatRp(item.unitPrice) : '-'}
                        </td>
                        <td className="px-3 py-2 text-right font-bold tabular-nums text-emerald-800">
                          {rowSubtotal > 0 ? formatRp(rowSubtotal) : '-'}
                        </td>
                        <td className={`px-3 py-2 font-bold ${qualityTextClass(item.quality)}`}>
                          {item.quality}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                          {[item.batch, item.expDate ? `Exp ${item.expDate}` : '']
                            .filter(Boolean)
                            .join(' · ') || '-'}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{item.note || '-'}</td>
                      </tr>
                    );
                  })}
                </tbody>
                {(() => {
                  const detailTotal =
                    safeNum(detailReceipt.totalAmount, 0) > 0
                      ? safeNum(detailReceipt.totalAmount, 0)
                      : detailReceipt.items.reduce(
                          (s, i) =>
                            s + (safeNum(i.subtotal, 0) || safeNum(i.unitPrice, 0) * safeNum(i.qty, 0)),
                          0
                        );
                  if (detailTotal <= 0) return null;
                  return (
                    <tfoot className="bg-slate-50 border-t border-slate-200">
                      <tr>
                        <td colSpan={3} className="px-3 py-2 text-right font-bold text-slate-700">
                          Total Harga Faktur
                        </td>
                        <td className="px-3 py-2 text-right font-extrabold tabular-nums text-emerald-800">
                          {formatRp(detailTotal)}
                        </td>
                        <td colSpan={3} />
                      </tr>
                    </tfoot>
                  );
                })()}
              </table>
            </div>

            {detailReceipt.notes && (
              <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                <span className="font-bold">Catatan:</span> {detailReceipt.notes}
              </p>
            )}

            {detailReceipt.handoverPhotos.length > 0 && (
              <div className="space-y-2">
                <h5 className="text-xs font-bold text-slate-800">
                  Foto Watermark Serah Terima ({detailReceipt.handoverPhotos.length})
                </h5>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {detailReceipt.handoverPhotos.map((p, idx) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onOpenPhoto(p.photo, `Watermark #${idx + 1} · ${detailReceipt.docNumber}`)}
                      className="rounded-xl border border-slate-200 overflow-hidden bg-slate-100 aspect-video"
                    >
                      <img src={p.photo} alt={`Watermark ${idx + 1}`} className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {detailReceipt.documentPhotos.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h5 className="text-xs font-bold text-slate-800">
                    Dokumen STB / Faktur ({detailReceipt.documentPhotos.length})
                  </h5>
                  <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
                    {SCAN_MODE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDetailScanMode(opt.id)}
                        className={`min-h-[28px] rounded-md px-2 text-[10px] font-bold whitespace-nowrap ${
                          detailScanMode === opt.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {detailReceipt.documentPhotos.map((p, idx) => (
                    <button
                      key={p.id}
                      type="button"
                      disabled={scanPreviewBusyId === p.id}
                      onClick={() =>
                        void handlePreviewScannedDoc(p, idx, detailScanMode, detailReceipt.docNumber)
                      }
                      className="relative rounded-xl border border-slate-200 overflow-hidden bg-slate-100 aspect-[3/4]"
                    >
                      <img src={p.photo} alt={`${p.label} ${idx + 1}`} className="w-full h-full object-cover" />
                      <span className="absolute bottom-1.5 left-1.5 rounded bg-slate-900/80 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {scanPreviewBusyId === p.id ? 'Scan...' : `${p.label} #${idx + 1}`}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100">
              {onOpenTelegramReceipt && (
                <button
                  type="button"
                  onClick={() => onOpenTelegramReceipt(detailReceipt)}
                  className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl border border-sky-200 bg-sky-50 px-4 text-xs font-bold text-sky-800 hover:bg-sky-100"
                >
                  <Send className="w-3.5 h-3.5" />
                  Laporan Telegram
                </button>
              )}
              <button
                type="button"
                disabled={pdfBusyId === detailReceipt.id}
                onClick={() => handleExportSavedPdf(detailReceipt, 'share', detailScanMode)}
                className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <Share2 className="w-3.5 h-3.5" />
                Bagikan PDF
              </button>
              <button
                type="button"
                disabled={pdfBusyId === detailReceipt.id}
                onClick={() => handleExportSavedPdf(detailReceipt, 'download', detailScanMode)}
                className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl bg-red-700 px-4 text-xs font-bold text-white hover:bg-red-800"
              >
                {pdfBusyId === detailReceipt.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                Unduh PDF ({SCAN_MODE_OPTIONS.find((o) => o.id === detailScanMode)?.label})
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
