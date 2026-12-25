import React from 'react';
import { Copy, Printer } from 'lucide-react';
import { Modal } from './Modal';
import { copyToClipboard } from '../lib/format';

interface ReceiptModalProps {
  open: boolean;
  title: string;
  content: string;
  onClose: () => void;
  onPrint: (text: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  open,
  title,
  content,
  onClose,
  onPrint,
  onNotify,
}) => {
  const handleCopy = async () => {
    const ok = await copyToClipboard(content);
    onNotify(ok ? 'Teks berhasil disalin.' : 'Gagal menyalin teks.', ok ? 'success' : 'error');
  };

  return (
    <Modal open={open} title={title} onClose={onClose}>
      <div className="space-y-4">
        <pre className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 font-mono text-[11px] leading-relaxed text-slate-800 whitespace-pre-wrap overflow-x-auto">
          {content}
        </pre>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" />
            Salin Teks
          </button>
          <button
            type="button"
            onClick={() => onPrint(content)}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-red-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-red-800 transition-colors whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak / PDF
          </button>
        </div>
      </div>
    </Modal>
  );
};
