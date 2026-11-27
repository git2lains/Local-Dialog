import { Download, X } from 'lucide-react';
import { useEffect } from 'react';
import { triggerDownload } from '../lib/utils.ts';

interface ImageLightboxProps {
  src: string;
  filename: string;
  onClose: () => void;
}

export function ImageLightbox({ src, filename, onClose }: ImageLightboxProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex flex-col items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl flex items-center justify-between mb-3 px-2"
      >
        <span className="text-sm font-medium text-slate-200 truncate">
          {filename}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => triggerDownload(src, filename)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-medium text-white transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            保存原图
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
      <img
        src={src}
        alt={filename}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[82vh] max-w-full rounded-xl object-contain shadow-2xl border border-white/10"
      />
    </div>
  );
}
