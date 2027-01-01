import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Minus,
  Pencil,
  Plus,
  ScanText,
  Search,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import type { CartItem, MarketplaceOrder, Product, Role, SubsidyRecord, Transaction } from '../types';
import { formatRp, safeNum } from '../lib/format';
import { LiveGpsCamera } from '../components/LiveGpsCamera';
import { MarketplaceOrdersPanel } from '../components/MarketplaceOrdersPanel';
import { getDailyTransactionSummary, runTransferOcr, type TransferOcrData } from '../lib/reconcile';

interface POSViewProps {
  products: Product[];
  transactions?: Transaction[];
  subsidyRecords?: SubsidyRecord[];
  role: Role;
  readOnly: boolean;
  isAdmin?: boolean;
  defaultCashier?: string;
  onOpenPriceEditor?: () => void;
  onCheckout: (payload: {
    items: CartItem[];
    method: Transaction['method'];
    paid: number;
    cashier: string;
    transferNominal?: number;
    transferPhoto?: string;
    paymentRefCode?: string;
    paymentChannel?: string;
    paymentTimeText?: string;
    paymentSender?: string;
    paymentNote?: string;
  }) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
  marketplaceOrders?: MarketplaceOrder[];
  marketplaceConnected?: boolean;
  marketplaceLoading?: boolean;
  marketplaceTenantMismatch?: string | null;
  marketplaceProcessingId?: string | null;
  martAppUrl?: string;
  onRefreshMarketplaceOrders?: () => Promise<void> | void;
  onProcessMarketplaceOrder?: (order: MarketplaceOrder) => Promise<void> | void;
  onOpenCloudSettings?: () => void;
}

export const POSView: React.FC<POSViewProps> = ({
  products,
  transactions = [],
  subsidyRecords = [],
  role,
  readOnly,
  isAdmin = false,
  defaultCashier,
  onOpenPriceEditor,
  onCheckout,
  onNotify,
  marketplaceOrders = [],
  marketplaceConnected = false,
  marketplaceLoading = false,
  marketplaceTenantMismatch = null,
  marketplaceProcessingId = null,
  martAppUrl,
  onRefreshMarketplaceOrders,
  onProcessMarketplaceOrder,
  onOpenCloudSettings,
}) => {
  const [posTab, setPosTab] = useState<'kasir' | 'marketplace'>('kasir');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'Semua' | 'Reguler' | 'Subsidi'>('Semua');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [method, setMethod] = useState<Transaction['method']>('Tunai');
  const [paidInput, setPaidInput] = useState<string>('');
  const [cashier, setCashier] = useState(
    defaultCashier || (role === 'admin' ? 'Manager' : 'Kasir')
  );

  // Bukti Transfer & QRIS OCR state
  const [transferPhoto, setTransferPhoto] = useState('');
  const [transferNominalInput, setTransferNominalInput] = useState('');
  const [paymentRefCode, setPaymentRefCode] = useState('');
  const [paymentChannel, setPaymentChannel] = useState('');
  const [paymentTimeText, setPaymentTimeText] = useState('');
  const [paymentSender, setPaymentSender] = useState('');
  const [paymentNote, setPaymentNote] = useState('');
  const [tfOcrLoading, setTfOcrLoading] = useState(false);
  const [tfOcrMessage, setTfOcrMessage] = useState<{
    text: string;
    tone: 'info' | 'ok' | 'warn';
    suggestedData?: TransferOcrData;
  } | null>(null);
  const [allowMismatchSubmit, setAllowMismatchSubmit] = useState(false);

  useEffect(() => {
    if (defaultCashier) {
      setCashier((prev) =>
        !prev || prev === 'Kasir' || prev === 'Manager' ? defaultCashier : prev
      );
    }
  }, [defaultCashier]);

  // Keep cart prices automatically aligned if Admin/Manager changes a product price live
  useEffect(() => {
    setCart((prev) => {
      if (prev.length === 0) return prev;
      let changed = false;
      const next = prev.map((item) => {
        const prod = products.find((p) => p.id === item.id);
        if (!prod) return item;
        const latestPrice = safeNum(prod.sellPrice);
        if (latestPrice !== safeNum(item.price)) {
          changed = true;
          return { ...item, price: latestPrice, name: prod.name };
        }
        return item;
      });
      return changed ? next : prev;
    });
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter(
      (p) =>
        (category === 'Semua' || p.category === category) &&
        (!q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q))
    );
  }, [products, category, search]);

  const subtotal = useMemo(
    () => cart.reduce((sum, item) => sum + safeNum(item.qty) * safeNum(item.price), 0),
    [cart]
  );

  const dailySummary = useMemo(
    () => getDailyTransactionSummary(transactions, subsidyRecords),
    [transactions, subsidyRecords]
  );

  const isNonCash = method === 'Transfer' || method === 'QRIS';
  const isQris = method === 'QRIS';
  const effectivePaid = method === 'Tunai' ? (paidInput === '' ? subtotal : safeNum(paidInput, 0)) : subtotal;
  const change = method === 'Tunai' ? Math.max(0, effectivePaid - subtotal) : 0;

  const nominalTfVal = Math.max(0, safeNum(transferNominalInput, 0));
  const hasNominalTf = transferNominalInput.trim() !== '';
  const allDailyWithCurrent = dailySummary.allTransactionsTotal + subtotal;
  const posMethodDailyWithCurrent = (isQris ? dailySummary.posQris : dailySummary.posTransfer) + subtotal;

  const matchesCurrentCart = hasNominalTf && subtotal > 0 && nominalTfVal === subtotal;
  const matchesAllDailyWithCurrent =
    hasNominalTf && allDailyWithCurrent > 0 && nominalTfVal === allDailyWithCurrent;
  const matchesAllDailyRecorded =
    hasNominalTf && dailySummary.allTransactionsTotal > 0 && nominalTfVal === dailySummary.allTransactionsTotal;
  const matchesPosMethodDaily =
    hasNominalTf && posMethodDailyWithCurrent > 0 && nominalTfVal === posMethodDailyWithCurrent;

  const isTransferOverallMatch =
    matchesCurrentCart ||
    matchesAllDailyWithCurrent ||
    matchesAllDailyRecorded ||
    matchesPosMethodDaily;

  const diffCurrentCart = nominalTfVal - subtotal;
  const diffAllDaily = nominalTfVal - allDailyWithCurrent;

  useEffect(() => {
    setAllowMismatchSubmit(false);
  }, [transferNominalInput, subtotal, method]);

  const buildNoteFromOcr = (data: TransferOcrData): string => {
    const noteParts = [
      data.statusTransaksi ? `Status: ${data.statusTransaksi}` : '',
      data.namaPenerima ? `Ke: ${data.namaPenerima}` : '',
      data.ringkasan || '',
    ].filter(Boolean);
    return noteParts.join(' · ').slice(0, 180);
  };

  const applyOcrDataToFields = (data: TransferOcrData, overwriteAll: boolean) => {
    const nominal = safeNum(data.nominalTransfer, 0);
    if (nominal > 0 && (overwriteAll || transferNominalInput.trim() === '')) {
      setTransferNominalInput(String(nominal));
    }
    if (data.kodeTransaksi && (overwriteAll || paymentRefCode.trim() === '')) {
      setPaymentRefCode(data.kodeTransaksi);
    }
    if (data.bankAtauAplikasi && (overwriteAll || paymentChannel.trim() === '')) {
      setPaymentChannel(data.bankAtauAplikasi);
    }
    if (data.waktuTransfer && (overwriteAll || paymentTimeText.trim() === '')) {
      setPaymentTimeText(data.waktuTransfer);
    }
    if (data.namaPengirim && (overwriteAll || paymentSender.trim() === '')) {
      setPaymentSender(data.namaPengirim);
    }
    const autoNote = buildNoteFromOcr(data);
    if (autoNote && (overwriteAll || paymentNote.trim() === '')) {
      setPaymentNote(autoNote);
    }
  };

  const handleScanTransferOcr = async (
    photoDataUrl: string,
    options?: { forceOverwrite?: boolean }
  ) => {
    if (!photoDataUrl || readOnly) return;
    const methodLabel = isQris ? 'QRIS' : 'Transfer Bank';
    setTfOcrLoading(true);
    setTfOcrMessage({
      text: `Membaca kode transaksi, nominal & detail struk ${methodLabel} dengan OCR...`,
      tone: 'info',
    });
    try {
      const json = await runTransferOcr(photoDataUrl);
      if (!json.ok || !json.data) {
        setTfOcrMessage({
          text: json.error || `OCR belum bisa membaca struk ${methodLabel}. Silakan isi data manual.`,
          tone: 'warn',
        });
        return;
      }
      const data = json.data;
      const nominal = safeNum(data.nominalTransfer, 0);
      const hasAnyDetail = Boolean(
        nominal > 0 ||
          data.kodeTransaksi ||
          data.bankAtauAplikasi ||
          data.waktuTransfer ||
          data.namaPengirim ||
          data.ringkasan
      );
      if (!hasAnyDetail) {
        setTfOcrMessage({
          text: `Data pada foto struk ${methodLabel} belum terbaca jelas. Coba foto lebih terang/tegak atau isi manual.`,
          tone: 'warn',
        });
        return;
      }

      const infoParts = [
        nominal > 0 ? formatRp(nominal) : '',
        data.kodeTransaksi ? `Kode ${data.kodeTransaksi}` : '',
        data.bankAtauAplikasi,
        data.waktuTransfer,
      ].filter(Boolean);
      const summaryText = infoParts.join(' · ');

      const hasExistingInput =
        transferNominalInput.trim() !== '' || paymentRefCode.trim() !== '';
      const shouldOverwrite = Boolean(options?.forceOverwrite) || !hasExistingInput;

      if (shouldOverwrite) {
        applyOcrDataToFields(data, Boolean(options?.forceOverwrite));
        if (nominal > 0) {
          const matched =
            (subtotal > 0 && nominal === subtotal) ||
            (allDailyWithCurrent > 0 && nominal === allDailyWithCurrent) ||
            (dailySummary.allTransactionsTotal > 0 && nominal === dailySummary.allTransactionsTotal);
          setTfOcrMessage({
            text: `Terbaca ${summaryText}. Data struk terisi otomatis — ${
              matched ? 'COCOK dengan nilai transaksi.' : 'periksa kecocokan dengan total transaksi.'
            }`,
            tone: matched ? 'ok' : 'warn',
          });
          onNotify(
            `OCR Struk ${methodLabel}: ${formatRp(nominal)}${
              data.kodeTransaksi ? ` (${data.kodeTransaksi})` : ''
            }${matched ? ' · Cocok' : ' · Cek selisih'}.`,
            matched ? 'success' : 'warning'
          );
        } else {
          setTfOcrMessage({
            text: `Detail terbaca (${summaryText}), namun nominal belum jelas. Mohon lengkapi nominal manual.`,
            tone: 'warn',
          });
          onNotify(`Detail struk ${methodLabel} terisi; mohon cek nominal.`, 'warning');
        }
      } else {
        setTfOcrMessage({
          text: `Terbaca ${summaryText}. Klik Terapkan untuk mengisi ulang seluruh kolom.`,
          tone: 'info',
          suggestedData: data,
        });
      }
    } catch {
      setTfOcrMessage({
        text: `Gagal menghubungi layanan OCR. Silakan ketik data struk ${methodLabel} manual.`,
        tone: 'warn',
      });
    } finally {
      setTfOcrLoading(false);
    }
  };

  const addToCart = (product: Product) => {
    if (readOnly) {
      onNotify('Mode Pengawas (Read-Only): tidak dapat membuat transaksi.', 'warning');
      return;
    }
    if (safeNum(product.stock) <= 0) {
      onNotify('Stok barang habis.', 'error');
      return;
    }
    setCart((prev) => {
      const existing = prev.find((x) => x.id === product.id);
      if (existing) {
        if (existing.qty + 1 > safeNum(product.stock)) {
          onNotify(`Stok tersedia hanya ${product.stock} ${product.unit}.`, 'warning');
          return prev;
        }
        return prev.map((x) => (x.id === product.id ? { ...x, qty: x.qty + 1 } : x));
      }
      return [...prev, { id: product.id, name: product.name, qty: 1, price: safeNum(product.sellPrice) }];
    });
  };

  const changeQty = (productId: string, delta: number) => {
    if (readOnly) return;
    const prod = products.find((p) => p.id === productId);
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.id !== productId) return item;
          const nextQty = item.qty + delta;
          if (prod && nextQty > safeNum(prod.stock)) {
            onNotify(`Melebihi stok tersedia (${prod.stock}).`, 'warning');
            return item;
          }
          return { ...item, qty: nextQty };
        })
        .filter((item) => item.qty > 0)
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || cart.length === 0) return;
    if (method === 'Tunai' && effectivePaid < subtotal) {
      onNotify('Uang diterima kurang dari total pembayaran.', 'error');
      return;
    }
    if (isNonCash && hasNominalTf && !isTransferOverallMatch && !allowMismatchSubmit) {
      onNotify(
        `Nominal bukti ${isQris ? 'QRIS' : 'Transfer'} (${formatRp(nominalTfVal)}) tidak cocok dengan nilai transaksi (${formatRp(subtotal)}). Centang konfirmasi selisih jika tetap ingin lanjut.`,
        'warning'
      );
      return;
    }
    for (const item of cart) {
      const prod = products.find((p) => p.id === item.id);
      if (!prod || safeNum(prod.stock) < item.qty) {
        onNotify(`Stok ${item.name} tidak mencukupi.`, 'error');
        return;
      }
    }
    onCheckout({
      items: cart,
      method,
      paid: effectivePaid,
      cashier: cashier.trim() || role,
      ...(isNonCash && hasNominalTf ? { transferNominal: nominalTfVal } : {}),
      ...(isNonCash && transferPhoto ? { transferPhoto } : {}),
      ...(isNonCash && paymentRefCode.trim() ? { paymentRefCode: paymentRefCode.trim() } : {}),
      ...(isNonCash && paymentChannel.trim() ? { paymentChannel: paymentChannel.trim() } : {}),
      ...(isNonCash && paymentTimeText.trim() ? { paymentTimeText: paymentTimeText.trim() } : {}),
      ...(isNonCash && paymentSender.trim() ? { paymentSender: paymentSender.trim() } : {}),
      ...(isNonCash && paymentNote.trim() ? { paymentNote: paymentNote.trim() } : {}),
    });
    setCart([]);
    setPaidInput('');
    setTransferPhoto('');
    setTransferNominalInput('');
    setPaymentRefCode('');
    setPaymentChannel('');
    setPaymentTimeText('');
    setPaymentSender('');
    setPaymentNote('');
    setTfOcrMessage(null);
    setAllowMismatchSubmit(false);
  };

  const newMarketplaceCount = useMemo(
    () => marketplaceOrders.filter((o) => o.statusOrder === 'BARU').length,
    [marketplaceOrders]
  );

  return (
    <div className="space-y-4">
      <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-1 gap-1">
        <button
          type="button"
          onClick={() => setPosTab('kasir')}
          className={`min-h-[36px] rounded-lg px-3.5 text-xs font-bold transition-colors whitespace-nowrap ${
            posTab === 'kasir'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          Kasir POS
        </button>
        <button
          type="button"
          onClick={() => setPosTab('marketplace')}
          className={`inline-flex items-center gap-1.5 min-h-[36px] rounded-lg px-3.5 text-xs font-bold transition-colors whitespace-nowrap ${
            posTab === 'marketplace'
              ? 'bg-emerald-700 text-white'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <ShoppingBag className="w-3.5 h-3.5" />
          Pesanan Marketplace
          {newMarketplaceCount > 0 && (
            <span
              className={`ml-0.5 rounded px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums ${
                posTab === 'marketplace'
                  ? 'bg-white/20 text-white'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {newMarketplaceCount}
            </span>
          )}
        </button>
      </div>

      {posTab === 'marketplace' ? (
        <MarketplaceOrdersPanel
          orders={marketplaceOrders}
          products={products}
          connected={marketplaceConnected}
          martAppUrl={martAppUrl}
          loading={marketplaceLoading}
          tenantMismatchError={marketplaceTenantMismatch}
          processingOrderId={marketplaceProcessingId}
          sourceView="pos"
          onRefresh={() => onRefreshMarketplaceOrders?.()}
          onProcessOrder={(order) => onProcessMarketplaceOrder?.(order)}
          onOpenCloudSettings={onOpenCloudSettings}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      <div className="lg:col-span-8 space-y-4">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-3.5 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari produk atau SKU..."
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm text-slate-900 focus:border-red-700"
            />
          </div>
          <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1 shrink-0">
            {(['Semua', 'Reguler', 'Subsidi'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  category === cat
                    ? 'bg-white text-slate-900 font-semibold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
          {isAdmin && !readOnly && onOpenPriceEditor && (
            <button
              type="button"
              onClick={onOpenPriceEditor}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Pencil className="w-3.5 h-3.5 text-red-700" />
              Ubah Harga
            </button>
          )}
        </div>

        {/* Ringkasan Nilai Transaksi Hari Ini (WIB) untuk pantauan cepat kasir */}
        <div className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0 divide-slate-100">
          <div className="px-4 py-3">
            <p className="text-xs text-slate-500">POS Hari Ini ({dailySummary.posCount})</p>
            <p className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">{formatRp(dailySummary.posTotal)}</p>
          </div>
          <div className="px-4 py-3">
            <p className="text-xs text-slate-500">Transfer Hari Ini</p>
            <p className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">{formatRp(dailySummary.posTransfer)}</p>
          </div>
          <div className="px-4 py-3">
            <p className="text-xs text-slate-500">QRIS Hari Ini</p>
            <p className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">{formatRp(dailySummary.posQris)}</p>
          </div>
          <div className="px-4 py-3 bg-slate-50/70">
            <p className="text-xs font-medium text-slate-600">
              Total Hari Ini ({dailySummary.allTransactionsCount})
            </p>
            <p className="text-sm font-bold text-emerald-700 tabular-nums mt-0.5">
              {formatRp(dailySummary.allTransactionsTotal)}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
          {filteredProducts.length === 0 ? (
            <div className="col-span-full rounded-2xl border border-slate-200/90 bg-white p-8 text-center text-sm text-slate-500">
              Produk tidak ditemukan.
            </div>
          ) : (
            filteredProducts.map((p) => {
              const out = safeNum(p.stock) <= 0;
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={out || readOnly}
                  onClick={() => addToCart(p)}
                  className="text-left rounded-2xl border border-slate-200/90 bg-white p-4 hover:border-slate-300 hover:bg-slate-50/50 disabled:opacity-45 disabled:cursor-not-allowed transition-colors flex flex-col justify-between gap-3 min-h-[124px]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span className={p.category === 'Subsidi' ? 'text-red-800 font-medium' : 'text-slate-600 font-medium'}>
                        {p.category}
                      </span>
                      <span className={`tabular-nums ${out ? 'text-red-700 font-semibold' : 'text-slate-500'}`}>
                        {p.stock} {p.unit}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm font-semibold text-slate-900 leading-snug">{p.name}</p>
                    <p className="mt-0.5 font-mono text-xs text-slate-400">{p.sku}</p>
                  </div>
                  <p className="text-sm font-bold text-slate-900 tabular-nums">{formatRp(p.sellPrice)}</p>
                </button>
              );
            })
          )}
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="lg:col-span-4 rounded-2xl border border-slate-200/90 bg-white overflow-hidden lg:sticky lg:top-20"
      >
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">Keranjang Belanja</h3>
          <button
            type="button"
            disabled={cart.length === 0 || readOnly}
            onClick={() => {
              setCart([]);
              setPaidInput('');
            }}
            className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:text-red-800 disabled:opacity-40"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Kosongkan
          </button>
        </div>

        <div className="px-5 divide-y divide-slate-100 max-h-[260px] overflow-y-auto clean-scroll">
          {cart.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              Pilih produk di sebelah kiri untuk memulai transaksi.
            </p>
          ) : (
            cart.map((item) => (
              <div key={item.id} className="py-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 truncate">{item.name}</p>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {formatRp(item.price)} x {item.qty} = {formatRp(item.price * item.qty)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => changeQty(item.id, -1)}
                    className="w-8 h-8 inline-flex items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
                    aria-label="Kurangi jumlah"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-6 text-center text-xs font-semibold tabular-nums">{item.qty}</span>
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => changeQty(item.id, 1)}
                    className="w-8 h-8 inline-flex items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
                    aria-label="Tambah jumlah"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="p-5 border-t border-slate-100 space-y-3.5 bg-slate-50/40">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">Total Bayar</span>
            <span className="text-xl font-bold text-slate-900 tabular-nums">{formatRp(subtotal)}</span>
          </div>

          <div>
            <label htmlFor="pos-method" className="block text-xs font-semibold text-slate-700 mb-1">
              Metode Pembayaran
            </label>
            <select
              id="pos-method"
              disabled={readOnly}
              value={method}
              onChange={(e) => {
                const next = e.target.value as Transaction['method'];
                setMethod(next);
                if (next !== 'Tunai') setPaidInput('');
                if (next === 'Tunai') {
                  setTfOcrMessage(null);
                  setAllowMismatchSubmit(false);
                } else {
                  setAllowMismatchSubmit(false);
                }
              }}
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900"
            >
              <option value="Tunai">Tunai</option>
              <option value="QRIS">QRIS</option>
              <option value="Transfer">Transfer Bank</option>
            </select>
          </div>

          {method === 'Tunai' && (
            <div>
              <label htmlFor="pos-paid" className="block text-xs font-semibold text-slate-700 mb-1">
                Uang Diterima (Rp)
              </label>
              <input
                id="pos-paid"
                type="number"
                min={0}
                disabled={readOnly}
                value={paidInput}
                onChange={(e) => setPaidInput(e.target.value)}
                placeholder={String(subtotal)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm tabular-nums text-slate-900"
              />
              {cart.length > 0 && (
                <div className="mt-1.5 flex items-center justify-between text-xs">
                  <span className="text-slate-500">Kembalian</span>
                  <span className={`font-bold tabular-nums ${effectivePaid < subtotal ? 'text-red-700' : 'text-emerald-700'}`}>
                    {effectivePaid < subtotal
                      ? `Kurang ${formatRp(subtotal - effectivePaid)}`
                      : formatRp(change)}
                  </span>
                </div>
              )}
            </div>
          )}

          {isNonCash && (
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    {isQris ? 'Kamera OCR Bukti Pembayaran QRIS' : 'Kamera OCR Bukti Transfer Bank'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {isQris
                      ? 'Foto struk/layar QRIS untuk isi otomatis kode transaksi, nominal & detail'
                      : 'Foto struk transfer untuk isi otomatis kode transaksi, nominal & detail'}
                  </p>
                </div>
                {transferPhoto && (
                  <button
                    type="button"
                    disabled={readOnly || tfOcrLoading}
                    onClick={() => void handleScanTransferOcr(transferPhoto, { forceOverwrite: true })}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50 shrink-0"
                  >
                    {tfOcrLoading ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <ScanText className="w-3 h-3" />
                    )}
                    Scan Ulang
                  </button>
                )}
              </div>

              <LiveGpsCamera
                value={transferPhoto}
                onCapture={(res) => {
                  setTransferPhoto(res.photo);
                  void handleScanTransferOcr(res.photo, { forceOverwrite: true });
                }}
                noteText={`POS ${isQris ? 'QRIS' : 'Transfer'} · Tagihan ${formatRp(subtotal)}`}
                badgeText={isQris ? 'Bukti QRIS POS' : 'Bukti TF POS'}
                filePrefix={isQris ? 'pos_qris' : 'pos_transfer'}
                compact
                readOnly={readOnly}
                onNotify={onNotify}
              />

              {tfOcrMessage && (
                <div
                  className={`rounded-xl border px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
                    tfOcrMessage.tone === 'ok'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : tfOcrMessage.tone === 'warn'
                        ? 'border-amber-200 bg-amber-50 text-amber-800'
                        : 'border-blue-200 bg-blue-50 text-blue-800'
                  }`}
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    {tfOcrLoading && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                    <span>{tfOcrMessage.text}</span>
                  </span>
                  {tfOcrMessage.suggestedData && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!tfOcrMessage.suggestedData) return;
                        applyOcrDataToFields(tfOcrMessage.suggestedData, true);
                        setTfOcrMessage({
                          text: 'Seluruh data struk dari OCR telah diterapkan.',
                          tone: 'ok',
                        });
                      }}
                      className="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800 shrink-0"
                    >
                      Terapkan Semua
                    </button>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="pos-tf-nominal" className="block text-xs font-semibold text-slate-700 mb-1">
                    {isQris ? 'Nominal QRIS (Rp)' : 'Nominal Transfer (Rp)'}
                  </label>
                  <input
                    id="pos-tf-nominal"
                    type="number"
                    min={0}
                    disabled={readOnly}
                    value={transferNominalInput}
                    onChange={(e) => setTransferNominalInput(e.target.value)}
                    placeholder={subtotal > 0 ? String(subtotal) : 'Otomatis dari OCR'}
                    className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums text-slate-900 focus:bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="pos-pay-ref" className="block text-xs font-semibold text-slate-700 mb-1">
                    Kode Transaksi / Ref / RRN
                  </label>
                  <input
                    id="pos-pay-ref"
                    type="text"
                    disabled={readOnly}
                    value={paymentRefCode}
                    onChange={(e) => setPaymentRefCode(e.target.value)}
                    placeholder="Otomatis dari OCR"
                    className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-mono text-slate-900 focus:bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="pos-pay-channel" className="block text-xs font-semibold text-slate-700 mb-1">
                    {isQris ? 'Aplikasi / Issuer QRIS' : 'Bank / Aplikasi'}
                  </label>
                  <input
                    id="pos-pay-channel"
                    type="text"
                    disabled={readOnly}
                    value={paymentChannel}
                    onChange={(e) => setPaymentChannel(e.target.value)}
                    placeholder={isQris ? 'GoPay, Dana, BRImo...' : 'BRImo, BCA, Mandiri...'}
                    className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 focus:bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="pos-pay-time" className="block text-xs font-semibold text-slate-700 mb-1">
                    Waktu di Struk
                  </label>
                  <input
                    id="pos-pay-time"
                    type="text"
                    disabled={readOnly}
                    value={paymentTimeText}
                    onChange={(e) => setPaymentTimeText(e.target.value)}
                    placeholder="Tanggal & jam struk"
                    className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs tabular-nums text-slate-900 focus:bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="pos-pay-sender" className="block text-xs font-semibold text-slate-700 mb-1">
                    Pengirim / Atas Nama
                  </label>
                  <input
                    id="pos-pay-sender"
                    type="text"
                    disabled={readOnly}
                    value={paymentSender}
                    onChange={(e) => setPaymentSender(e.target.value)}
                    placeholder="Nama pembayar"
                    className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 focus:bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="pos-pay-note" className="block text-xs font-semibold text-slate-700 mb-1">
                    Keterangan / Info Lain
                  </label>
                  <input
                    id="pos-pay-note"
                    type="text"
                    disabled={readOnly}
                    value={paymentNote}
                    onChange={(e) => setPaymentNote(e.target.value)}
                    placeholder="Status / penerima / catatan"
                    className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 focus:bg-white"
                  />
                </div>
              </div>

              {hasNominalTf && (
                <div
                  className={`rounded-xl border p-3 space-y-1.5 text-xs ${
                    isTransferOverallMatch
                      ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                      : 'border-red-200 bg-red-50/70 text-red-950'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-bold">
                    {isTransferOverallMatch ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                        <span className="text-emerald-800">Cocok dengan Transaksi</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
                        <span className="text-red-800">Tidak Cocok / Selisih</span>
                      </>
                    )}
                  </div>
                  <div className="space-y-1 text-[11px] tabular-nums">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600">Transaksi ini ({formatRp(subtotal)})</span>
                      <span className={`font-bold ${matchesCurrentCart ? 'text-emerald-700' : 'text-red-700'}`}>
                        {matchesCurrentCart
                          ? 'Cocok'
                          : `${diffCurrentCart > 0 ? '+' : ''}${formatRp(diffCurrentCart)}`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600">
                        Total {isQris ? 'QRIS' : 'Transfer'} hari ini ({formatRp(posMethodDailyWithCurrent)})
                      </span>
                      <span className={`font-bold ${matchesPosMethodDaily ? 'text-emerald-700' : 'text-slate-700'}`}>
                        {matchesPosMethodDaily ? 'Cocok' : formatRp(nominalTfVal - posMethodDailyWithCurrent)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600">
                        Seluruh transaksi hari ini ({formatRp(allDailyWithCurrent)})
                      </span>
                      <span
                        className={`font-bold ${
                          matchesAllDailyWithCurrent || matchesAllDailyRecorded
                            ? 'text-emerald-700'
                            : 'text-slate-700'
                        }`}
                      >
                        {matchesAllDailyWithCurrent || matchesAllDailyRecorded
                          ? 'Cocok'
                          : `${diffAllDaily > 0 ? '+' : ''}${formatRp(diffAllDaily)}`}
                      </span>
                    </div>
                  </div>
                  {!isTransferOverallMatch && (
                    <label className="pt-1.5 border-t border-red-200/80 flex items-start gap-2 cursor-pointer text-[11px] font-semibold text-red-900">
                      <input
                        type="checkbox"
                        checked={allowMismatchSubmit}
                        onChange={(e) => setAllowMismatchSubmit(e.target.checked)}
                        className="mt-0.5 accent-red-700"
                      />
                      <span>Tetap proses transaksi meski nilai bukti selisih</span>
                    </label>
                  )}
                </div>
              )}
            </div>
          )}

          <div>
            <label htmlFor="pos-cashier" className="block text-xs font-semibold text-slate-700 mb-1">
              Kasir
            </label>
            <input
              id="pos-cashier"
              type="text"
              disabled={readOnly}
              value={cashier}
              onChange={(e) => setCashier(e.target.value)}
              required
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900"
            />
          </div>

          <button
            type="submit"
            disabled={cart.length === 0 || readOnly}
            className="w-full min-h-[46px] rounded-xl bg-red-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-800 disabled:opacity-45 transition-colors"
          >
            Bayar &amp; Cetak Struk
          </button>
        </div>
      </form>
        </div>
      )}
    </div>
  );
};

