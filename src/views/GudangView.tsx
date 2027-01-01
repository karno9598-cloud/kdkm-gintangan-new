import React, { useEffect, useMemo, useState } from 'react';
import {
  ClipboardList,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Lock,
  PackageCheck,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Store,
} from 'lucide-react';
import type { GoodsReceipt, MarketplaceOrder, Product, StockLog } from '../types';
import { copyToClipboard, formatDateTimeID, formatRp, isSafeHttpUrl, safeNum } from '../lib/format';
import { Modal } from '../components/Modal';
import { GoodsReceiptSection } from '../components/GoodsReceiptSection';
import { MarketplaceOrdersPanel } from '../components/MarketplaceOrdersPanel';

interface GudangViewProps {
  products: Product[];
  stockLogs: StockLog[];
  goodsReceipts: GoodsReceipt[];
  activeUserName: string;
  activeUserRole: string;
  readOnly: boolean;
  isAdmin: boolean;
  soFormUrl: string;
  poFormUrl: string;
  onSaveFormUrls: (urls: { gudangSoFormUrl?: string; gudangPoFormUrl?: string }) => void;
  onMutateStock: (payload: {
    productId: string;
    type: StockLog['type'];
    qty: number;
    batch: string;
    note: string;
  }) => void;
  onUpdateProductPrice?: (payload: {
    productId: string;
    buyPrice: number;
    sellPrice: number;
    note?: string;
  }) => void;
  onSaveGoodsReceipt: (receipt: GoodsReceipt, updateStock: boolean) => void;
  onOpenTelegramReceipt?: (receipt: GoodsReceipt) => void;
  onOpenPhoto: (src: string, title: string) => void;
  onPrintBA: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
  marketplaceOrders?: MarketplaceOrder[];
  marketplaceConnected?: boolean;
  marketplaceLoading?: boolean;
  marketplaceTenantMismatch?: string | null;
  marketplaceProcessingId?: string | null;
  martAppUrl?: string;
  publishingCatalog?: boolean;
  onToggleProductMart?: (productId: string, nextPublish: boolean) => void;
  onPublishCatalogToMart?: () => Promise<void> | void;
  onRefreshMarketplaceOrders?: () => Promise<void> | void;
  onProcessMarketplaceOrder?: (order: MarketplaceOrder) => Promise<void> | void;
  onOpenCloudSettings?: () => void;
}

export const GudangView: React.FC<GudangViewProps> = ({
  products,
  stockLogs,
  goodsReceipts,
  activeUserName,
  activeUserRole,
  readOnly,
  isAdmin,
  soFormUrl,
  poFormUrl,
  onSaveFormUrls,
  onMutateStock,
  onUpdateProductPrice,
  onSaveGoodsReceipt,
  onOpenTelegramReceipt,
  onOpenPhoto,
  onPrintBA,
  onNotify,
  marketplaceOrders = [],
  marketplaceConnected = false,
  marketplaceLoading = false,
  marketplaceTenantMismatch = null,
  marketplaceProcessingId = null,
  martAppUrl,
  publishingCatalog = false,
  onToggleProductMart,
  onPublishCatalogToMart,
  onRefreshMarketplaceOrders,
  onProcessMarketplaceOrder,
  onOpenCloudSettings,
}) => {
  const [subTab, setSubTab] = useState<'stok' | 'terima' | 'marketplace'>('stok');
  const [openCreateSignal, setOpenCreateSignal] = useState(0);
  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [productId, setProductId] = useState(products[0]?.id || '');
  const [type, setType] = useState<StockLog['type']>('Masuk');
  const [qty, setQty] = useState('10');
  const [batch, setBatch] = useState('');
  const [note, setNote] = useState('');

  const [priceTarget, setPriceTarget] = useState<Product | null>(null);
  const [buyPriceInput, setBuyPriceInput] = useState('');
  const [sellPriceInput, setSellPriceInput] = useState('');
  const [priceNote, setPriceNote] = useState('');

  const openPriceModal = (product: Product) => {
    if (!isAdmin || readOnly) {
      onNotify('Hanya Admin / Manager terverifikasi yang dapat mengubah harga barang.', 'error');
      return;
    }
    setPriceTarget(product);
    setBuyPriceInput(String(safeNum(product.buyPrice, 0)));
    setSellPriceInput(String(safeNum(product.sellPrice, 0)));
    setPriceNote('');
  };

  const handleSubmitPrice = (e: React.FormEvent) => {
    e.preventDefault();
    if (!priceTarget || !onUpdateProductPrice || !isAdmin || readOnly) return;
    const nextBuy = Math.round(safeNum(buyPriceInput, -1));
    const nextSell = Math.round(safeNum(sellPriceInput, -1));
    if (nextBuy < 0 || nextSell < 0) {
      onNotify('Harga beli dan harga jual wajib berupa angka 0 atau lebih.', 'error');
      return;
    }
    if (nextBuy === safeNum(priceTarget.buyPrice) && nextSell === safeNum(priceTarget.sellPrice)) {
      onNotify('Tidak ada perubahan harga untuk disimpan.', 'info');
      setPriceTarget(null);
      return;
    }
    onUpdateProductPrice({
      productId: priceTarget.id,
      buyPrice: nextBuy,
      sellPrice: nextSell,
      note: priceNote.trim() || undefined,
    });
    setPriceTarget(null);
  };

  const [soDraft, setSoDraft] = useState(soFormUrl);
  const [poDraft, setPoDraft] = useState(poFormUrl);
  useEffect(() => {
    setSoDraft(soFormUrl);
  }, [soFormUrl]);
  useEffect(() => {
    setPoDraft(poFormUrl);
  }, [poFormUrl]);

  const safeSoUrl = soFormUrl && isSafeHttpUrl(soFormUrl) ? soFormUrl : '';
  const safePoUrl = poFormUrl && isSafeHttpUrl(poFormUrl) ? poFormUrl : '';

  const handleSaveGudangForms = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      onNotify('Hanya Admin terverifikasi yang berwenang memasukkan link G-Form Gudang.', 'error');
      return;
    }
    const nextSo = soDraft.trim();
    const nextPo = poDraft.trim();
    if (nextSo && !isSafeHttpUrl(nextSo)) {
      onNotify('Link G-Form SO harus diawali https:// atau http:// yang valid.', 'error');
      return;
    }
    if (nextPo && !isSafeHttpUrl(nextPo)) {
      onNotify('Link G-Form PO harus diawali https:// atau http:// yang valid.', 'error');
      return;
    }
    onSaveFormUrls({ gudangSoFormUrl: nextSo, gudangPoFormUrl: nextPo });
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.batch || '').toLowerCase().includes(q)
    );
  }, [products, search]);

  return (
    <div className="space-y-4">
      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-1 gap-1">
          <button
            type="button"
            onClick={() => setSubTab('stok')}
            className={`min-h-[36px] rounded-lg px-3.5 text-xs font-bold transition-colors whitespace-nowrap ${
              subTab === 'stok'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            Stok &amp; Mutasi
          </button>
          <button
            type="button"
            onClick={() => setSubTab('terima')}
            className={`inline-flex items-center gap-1.5 min-h-[36px] rounded-lg px-3.5 text-xs font-bold transition-colors whitespace-nowrap ${
              subTab === 'terima'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <PackageCheck className="w-3.5 h-3.5" />
            Penerimaan Barang (STB &amp; Faktur)
            {goodsReceipts.length > 0 && (
              <span
                className={`ml-0.5 font-mono text-[10px] tabular-nums ${
                  subTab === 'terima' ? 'text-slate-300' : 'text-slate-500'
                }`}
              >
                ({goodsReceipts.length})
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('marketplace')}
            className={`inline-flex items-center gap-1.5 min-h-[36px] rounded-lg px-3.5 text-xs font-bold transition-colors whitespace-nowrap ${
              subTab === 'marketplace'
                ? 'bg-emerald-700 text-white'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            Pesanan Marketplace
            {marketplaceOrders.filter((o) => o.statusOrder === 'BARU').length > 0 && (
              <span
                className={`ml-0.5 rounded px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums ${
                  subTab === 'marketplace'
                    ? 'bg-white/20 text-white'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {marketplaceOrders.filter((o) => o.statusOrder === 'BARU').length}
              </span>
            )}
          </button>
        </div>

        {subTab === 'stok' && (
          <button
            type="button"
            disabled={readOnly}
            onClick={() => {
              setSubTab('terima');
              setOpenCreateSignal((n) => n + 1);
            }}
            className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl bg-red-700 px-3.5 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-45 whitespace-nowrap"
          >
            <PackageCheck className="w-3.5 h-3.5" />
            Terima Barang (STB)
          </button>
        )}
      </div>

      {subTab === 'marketplace' ? (
        <MarketplaceOrdersPanel
          orders={marketplaceOrders}
          products={products}
          connected={marketplaceConnected}
          martAppUrl={martAppUrl}
          loading={marketplaceLoading}
          tenantMismatchError={marketplaceTenantMismatch}
          processingOrderId={marketplaceProcessingId}
          sourceView="gudang"
          onRefresh={() => onRefreshMarketplaceOrders?.()}
          onProcessOrder={(order) => onProcessMarketplaceOrder?.(order)}
          onOpenCloudSettings={onOpenCloudSettings}
        />
      ) : subTab === 'terima' ? (
        <GoodsReceiptSection
          products={products}
          receipts={goodsReceipts}
          activeUserName={activeUserName}
          activeUserRole={activeUserRole}
          readOnly={readOnly}
          openCreateSignal={openCreateSignal}
          onSaveReceipt={onSaveGoodsReceipt}
          onOpenTelegramReceipt={onOpenTelegramReceipt}
          onOpenPhoto={onOpenPhoto}
          onNotify={onNotify}
        />
      ) : (
        <>
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari barang, SKU, atau batch..."
                className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {isAdmin && !readOnly && onPublishCatalogToMart && (
                <button
                  type="button"
                  disabled={publishingCatalog}
                  onClick={() => void onPublishCatalogToMart()}
                  className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap"
                >
                  {publishingCatalog ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Store className="w-3.5 h-3.5" />
                  )}
                  {publishingCatalog ? 'Menyinkronkan Mart...' : 'Sinkron ke KDKMP Mart'}
                </button>
              )}
              <button
                type="button"
                disabled={readOnly}
                onClick={() => {
                  setProductId(products[0]?.id || '');
                  setType('Masuk');
                  setQty('10');
                  setBatch('');
                  setNote('');
                  setShowModal(true);
                }}
                className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-45 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Mutasi / Opname
              </button>
              <button
                type="button"
                onClick={onPrintBA}
                className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                Cetak BA
              </button>
            </div>
          </div>

      {/* Link Google Form Gudang: SO & PO (Hanya Admin yang berwenang input) */}
      <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3 sm:px-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            {isAdmin ? (
              <ShieldCheck className="w-4 h-4 text-red-700 shrink-0" />
            ) : (
              <Lock className="w-4 h-4 text-slate-500 shrink-0" />
            )}
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Link Google Form Gudang (SO &amp; PO)
              </h3>
              <p className="text-xs text-slate-500">
                {isAdmin
                  ? 'Wewenang Admin: atur link Stock Opname (SO) dan Purchase Order (PO).'
                  : 'Tautan pengisian SO dan PO yang telah diatur oleh Admin.'}
              </p>
            </div>
          </div>
          {!isAdmin && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
              <Lock className="w-3.5 h-3.5" />
              Khusus Admin untuk edit link
            </span>
          )}
        </div>

        {isAdmin ? (
          <form onSubmit={handleSaveGudangForms}>
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-100">
              {/* Link G-Form SO */}
              <div className="p-4 sm:px-5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="gudang-gform-so"
                    className="text-xs font-bold text-slate-900 flex items-center gap-1.5"
                  >
                    <ClipboardList className="w-3.5 h-3.5 text-emerald-700" />
                    Link G-Form SO (Stock Opname)
                  </label>
                  {safeSoUrl && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyToClipboard(safeSoUrl);
                          onNotify(ok ? 'Link G-Form SO disalin.' : 'Gagal menyalin link.', ok ? 'success' : 'error');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Copy className="w-3 h-3" />
                        Salin
                      </button>
                      <a
                        href={safeSoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Buka SO
                      </a>
                    </div>
                  )}
                </div>
                <input
                  id="gudang-gform-so"
                  type="url"
                  value={soDraft}
                  onChange={(e) => setSoDraft(e.target.value)}
                  placeholder="https://docs.google.com/forms/..."
                  className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-200 focus:border-emerald-600"
                />
                {soFormUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setSoDraft('');
                      onSaveFormUrls({ gudangSoFormUrl: '' });
                    }}
                    className="text-[11px] font-semibold text-red-700 hover:underline"
                  >
                    Hapus link G-Form SO
                  </button>
                )}
              </div>

              {/* Link G-Form PO */}
              <div className="p-4 sm:px-5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="gudang-gform-po"
                    className="text-xs font-bold text-slate-900 flex items-center gap-1.5"
                  >
                    <ShoppingBag className="w-3.5 h-3.5 text-blue-700" />
                    Link G-Form PO (Purchase Order)
                  </label>
                  {safePoUrl && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyToClipboard(safePoUrl);
                          onNotify(ok ? 'Link G-Form PO disalin.' : 'Gagal menyalin link.', ok ? 'success' : 'error');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Copy className="w-3 h-3" />
                        Salin
                      </button>
                      <a
                        href={safePoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-800"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Buka PO
                      </a>
                    </div>
                  )}
                </div>
                <input
                  id="gudang-gform-po"
                  type="url"
                  value={poDraft}
                  onChange={(e) => setPoDraft(e.target.value)}
                  placeholder="https://docs.google.com/forms/..."
                  className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-600"
                />
                {poFormUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setPoDraft('');
                      onSaveFormUrls({ gudangPoFormUrl: '' });
                    }}
                    className="text-[11px] font-semibold text-red-700 hover:underline"
                  >
                    Hapus link G-Form PO
                  </button>
                )}
              </div>
            </div>

            <div className="px-4 py-3 sm:px-5 border-t border-slate-100 bg-slate-50/60 flex justify-end">
              <button
                type="submit"
                className="min-h-[40px] rounded-xl bg-slate-900 px-4 text-xs font-bold text-white hover:bg-slate-800 whitespace-nowrap"
              >
                Simpan Link G-Form Gudang
              </button>
            </div>
          </form>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-100">
            {[
              {
                title: 'Link G-Form SO (Stock Opname)',
                url: safeSoUrl,
                btn: 'bg-emerald-700 hover:bg-emerald-800',
                btnText: 'Buka G-Form SO',
              },
              {
                title: 'Link G-Form PO (Purchase Order)',
                url: safePoUrl,
                btn: 'bg-blue-700 hover:bg-blue-800',
                btnText: 'Buka G-Form PO',
              },
            ].map((item) => (
              <div key={item.title} className="p-4 sm:px-5 space-y-2">
                <p className="text-xs font-bold text-slate-900">{item.title}</p>
                {item.url ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] text-slate-500 truncate font-mono flex-1 min-w-0">
                      {item.url}
                    </p>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyToClipboard(item.url);
                          onNotify(ok ? `Link ${item.title} disalin.` : 'Gagal menyalin link.', ok ? 'success' : 'error');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Copy className="w-3 h-3" />
                        Salin
                      </button>
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[11px] font-semibold text-white ${item.btn}`}
                      >
                        <ExternalLink className="w-3 h-3" />
                        {item.btnText}
                      </a>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-amber-700">Belum diisi oleh Admin.</p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto clean-scroll">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
              <tr>
                <th className="px-4 py-3 sm:px-5 font-semibold">SKU &amp; Barang</th>
                <th className="px-4 py-3 font-semibold text-right">Harga Beli</th>
                <th className="px-4 py-3 font-semibold text-right">Harga Jual</th>
                <th className="px-4 py-3 font-semibold">Batch / Kedaluwarsa</th>
                <th className="px-4 py-3 font-semibold text-right">Tersedia</th>
                <th className="px-4 py-3 font-semibold text-right">In-Transit</th>
                <th className="px-4 py-3 font-semibold text-center">Status</th>
                <th className="px-4 py-3 font-semibold text-center">KDKMP Mart</th>
                {isAdmin && !readOnly && (
                  <th className="px-4 py-3 sm:px-5 font-semibold text-right">Aksi</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((p) => {
                const low = safeNum(p.stock) <= safeNum(p.minStock);
                const margin = safeNum(p.sellPrice) - safeNum(p.buyPrice);
                const published = p.publishToMart !== false;
                return (
                  <tr key={p.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3 sm:px-5">
                      <p className="font-semibold text-slate-900">{p.name}</p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {p.sku} · {p.category}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                      {formatRp(p.buyPrice)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      <p className="font-bold text-slate-900">{formatRp(p.sellPrice)}</p>
                      <p
                        className={`text-[10px] font-medium ${
                          margin < 0 ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        Margin {margin >= 0 ? '+' : ''}
                        {formatRp(margin)}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-mono text-[11px] text-slate-700">{p.batch || '-'}</p>
                      <p className="text-[11px] text-slate-500">Exp: {p.expDate || '-'}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums text-slate-900">
                      {p.stock} {p.unit}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-blue-700">
                      {safeNum(p.inTransit)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${low ? 'text-amber-700' : 'text-emerald-700'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${low ? 'bg-amber-500' : 'bg-emerald-500'}`} />
                        {low ? 'Perlu Reorder' : 'Aman'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center">
                      {isAdmin && !readOnly && onToggleProductMart ? (
                        <button
                          type="button"
                          onClick={() => onToggleProductMart(p.id, !published)}
                          title={published ? 'Klik untuk arsipkan dari etalase KDKMP Mart' : 'Klik untuk tampilkan di etalase KDKMP Mart'}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                            published
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              : 'border-slate-200 bg-slate-100 text-slate-500 hover:bg-slate-200'
                          }`}
                        >
                          {published ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                          {published ? 'Tampil' : 'Arsip'}
                        </button>
                      ) : (
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                            published ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {published ? 'Tampil' : 'Arsip'}
                        </span>
                      )}
                    </td>
                    {isAdmin && !readOnly && (
                      <td className="px-4 py-3 sm:px-5 text-right">
                        <button
                          type="button"
                          onClick={() => openPriceModal(p)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 hover:border-slate-300 whitespace-nowrap"
                        >
                          <Pencil className="w-3 h-3 text-red-700" />
                          Ubah Harga
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100">
          <h3 className="text-sm font-bold text-slate-900">Log Mutasi Gudang</h3>
        </div>
        <div className="divide-y divide-slate-100">
          {stockLogs.slice(0, 10).map((l) => (
            <div key={l.id} className="px-4 py-3 sm:px-5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900">
                  {l.productName} <span className="font-normal text-slate-500">· {l.type}</span>
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 truncate">
                  {formatDateTimeID(l.date)} · {l.note} · Batch {l.batch}
                </p>
              </div>
              <span
                className={`text-sm font-bold tabular-nums shrink-0 ${
                  l.qty >= 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {l.qty >= 0 ? `+${l.qty}` : l.qty}
              </span>
            </div>
          ))}
        </div>
      </div>
        </>
      )}

      <Modal open={showModal} title="Mutasi / Stock Opname" onClose={() => setShowModal(false)} maxWidth="max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onMutateStock({
              productId,
              type,
              qty: Math.max(0, safeNum(qty, 0)),
              batch: batch.trim(),
              note: note.trim() || type,
            });
            setShowModal(false);
          }}
          className="space-y-3"
        >
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Produk</label>
            <select
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (Stok: {p.stock})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as StockLog['type'])}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
              >
                <option value="Masuk">Restock Masuk (+)</option>
                <option value="Keluar">Keluar / Retur (-)</option>
                <option value="Rusak">Barang Rusak (-)</option>
                <option value="Opname">Set Stok Fisik</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Jumlah</label>
              <input
                type="number"
                min={0}
                required
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Batch / Lot (opsional)</label>
            <input
              type="text"
              value={batch}
              onChange={(e) => setBatch(e.target.value)}
              placeholder="Contoh: LOT-BRS-2701"
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan / Surat Jalan</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Alasan mutasi"
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            />
          </div>
          <button
            type="submit"
            className="w-full min-h-[44px] rounded-xl bg-red-700 text-sm font-bold text-white hover:bg-red-800"
          >
            Simpan Mutasi
          </button>
        </form>
      </Modal>

      <Modal
        open={Boolean(priceTarget)}
        title="Ubah Harga Barang (Admin / Manager)"
        onClose={() => setPriceTarget(null)}
        maxWidth="max-w-md"
      >
        {priceTarget && (() => {
          const draftBuy = Math.round(safeNum(buyPriceInput, 0));
          const draftSell = Math.round(safeNum(sellPriceInput, 0));
          const margin = draftSell - draftBuy;
          const marginPct = draftBuy > 0 ? (margin / draftBuy) * 100 : 0;
          const sellDiff = draftSell - safeNum(priceTarget.sellPrice, 0);
          return (
            <form onSubmit={handleSubmitPrice} className="space-y-3.5 text-xs">
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <p className="text-sm font-bold text-slate-900">{priceTarget.name}</p>
                <p className="font-mono text-[11px] text-slate-500 mt-0.5">
                  {priceTarget.sku} · {priceTarget.category} · Stok {priceTarget.stock}{' '}
                  {priceTarget.unit}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="edit-buy-price"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Harga Beli (Rp) *
                  </label>
                  <input
                    id="edit-buy-price"
                    type="number"
                    min={0}
                    step={100}
                    required
                    value={buyPriceInput}
                    onChange={(e) => setBuyPriceInput(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm tabular-nums text-slate-900 focus:border-red-700"
                  />
                  <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                    Sebelumnya: {formatRp(priceTarget.buyPrice)}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="edit-sell-price"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Harga Jual (Rp) *
                  </label>
                  <input
                    id="edit-sell-price"
                    type="number"
                    min={0}
                    step={100}
                    required
                    value={sellPriceInput}
                    onChange={(e) => setSellPriceInput(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold tabular-nums text-slate-900 focus:border-red-700"
                  />
                  <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                    Sebelumnya: {formatRp(priceTarget.sellPrice)}
                    {sellDiff !== 0 && (
                      <span
                        className={`ml-1 font-semibold ${
                          sellDiff > 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        ({sellDiff > 0 ? '+' : ''}
                        {formatRp(sellDiff)})
                      </span>
                    )}
                  </p>
                </div>
              </div>

              <div
                className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-2 tabular-nums ${
                  margin < 0
                    ? 'border-red-200 bg-red-50 text-red-900'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                }`}
              >
                <span className="font-semibold">
                  {margin < 0 ? 'Peringatan: Harga jual di bawah harga beli' : 'Estimasi Margin per Unit'}
                </span>
                <strong className="font-bold">
                  {margin >= 0 ? '+' : ''}
                  {formatRp(margin)}
                  {draftBuy > 0 ? ` (${marginPct.toFixed(1)}%)` : ''}
                </strong>
              </div>

              <div>
                <label
                  htmlFor="edit-price-note"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Alasan / Catatan Perubahan Harga (opsional)
                </label>
                <input
                  id="edit-price-note"
                  type="text"
                  value={priceNote}
                  onChange={(e) => setPriceNote(e.target.value)}
                  placeholder="Contoh: penyesuaian harga supplier / HET terbaru"
                  className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-red-700"
                />
              </div>

              <p className="text-[11px] text-slate-500">
                Harga baru otomatis langsung berlaku di POS kasir seluruh perangkat dan tersinkron ke
                Google Sheets.
              </p>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPriceTarget(null)}
                  className="flex-1 min-h-[42px] rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 min-h-[42px] rounded-xl bg-red-700 text-xs font-bold text-white hover:bg-red-800"
                >
                  Simpan Harga Baru
                </button>
              </div>
            </form>
          );
        })()}
      </Modal>
    </div>
  );
};
