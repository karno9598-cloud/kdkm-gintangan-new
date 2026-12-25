import React from 'react';
import { Download } from 'lucide-react';
import { Modal } from './Modal';
import { cleanFileName, downloadDataUrl } from '../lib/format';

interface PhotoModalProps {
  src: string;
  title: string;
  onClose: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const PhotoModal: React.FC<PhotoModalProps> = ({ src, title, onClose, onNotify }) => {
  const handleDownload = () => {
    const ok = downloadDataUrl(src, `${cleanFileName(title || 'foto_kdkmp')}.jpg`);
    onNotify(ok ? 'Gambar berhasil diunduh.' : 'Gagal mengunduh gambar.', ok ? 'success' : 'error');
  };

  return (
    <Modal open={Boolean(src)} title={title || 'Pratinjau Foto'} onClose={onClose} maxWidth="max-w-xl">
      <div className="space-y-4">
        <div className="rounded-xl border border-slate-200 bg-slate-100 overflow-hidden flex items-center justify-center">
          <img
            src={src}
            alt={title}
            className="w-full max-h-[65dvh] object-contain"
            referrerPolicy="no-referrer"
          />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-800 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Unduh JPG
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            Tutup
          </button>
        </div>
      </div>
    </Modal>
  );
};
