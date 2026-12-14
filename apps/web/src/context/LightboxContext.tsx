import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

export interface LightboxImage {
  id: string;
  url: string;
  thumbUrl: string;
  filename: string;
  entryDate?: string;
  entryExcerpt?: string;
  location?: string | null;
  caption?: string | null;
}

interface LightboxContextValue {
  openLightbox: (images: LightboxImage[], startIndex?: number) => void;
  closeLightbox: () => void;
}

const LightboxContext = createContext<LightboxContextValue | null>(null);

export function LightboxProvider({ children }: { children: React.ReactNode }) {
  const [images, setImages] = useState<LightboxImage[]>([]);
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const touchStartX = useRef<number | null>(null);
  const navigate = useNavigate();

  const isOpen = images.length > 0;
  const current = images[index];

  const closeLightbox = useCallback(() => {
    setImages([]);
    setIndex(0);
    setZoom(1);
  }, []);

  const openLightbox = useCallback((list: LightboxImage[], startIndex = 0) => {
    setImages(list);
    setIndex(Math.max(0, Math.min(startIndex, list.length - 1)));
    setZoom(1);
  }, []);

  const goPrev = useCallback(() => {
    setZoom(1);
    setIndex((i) => (i > 0 ? i - 1 : images.length - 1));
  }, [images.length]);

  const goNext = useCallback(() => {
    setZoom(1);
    setIndex((i) => (i < images.length - 1 ? i + 1 : 0));
  }, [images.length]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeLightbox();
      else if (e.key === 'ArrowLeft' && images.length > 1) goPrev();
      else if (e.key === 'ArrowRight' && images.length > 1) goNext();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, images.length, closeLightbox, goPrev, goNext]);

  return (
    <LightboxContext.Provider value={{ openLightbox, closeLightbox }}>
      {children}
      {isOpen && current && (
        <div
          className="fixed inset-0 z-[1000] flex flex-col bg-black/92 backdrop-blur-sm text-white select-none"
          onTouchStart={(e) => {
            touchStartX.current = e.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            if (touchStartX.current === null || images.length <= 1) return;
            const dx = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
            if (dx > 50) goPrev();
            else if (dx < -50) goNext();
            touchStartX.current = null;
          }}
        >
          {/* Top bar */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
            <div className="text-xs text-white/75 tabular-nums flex items-center gap-3">
              <span>
                {index + 1} / {images.length}
              </span>
              {current.entryDate && <span className="font-medium text-white">{current.entryDate}</span>}
              {current.location && <span className="hidden sm:inline text-white/60">· {current.location}</span>}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                className="p-2 rounded-lg hover:bg-white/10 text-white/80 hover:text-white transition"
                title="缩小"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
                className="p-2 rounded-lg hover:bg-white/10 text-white/80 hover:text-white transition"
                title="放大"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <a
                href={`${current.url}?download=1`}
                download={current.filename}
                className="p-2 rounded-lg hover:bg-white/10 text-white/80 hover:text-white transition"
                title="下载原图"
              >
                <Download className="w-4 h-4" />
              </a>
              <button
                type="button"
                onClick={closeLightbox}
                className="p-2 rounded-lg hover:bg-white/10 text-white/80 hover:text-white transition"
                title="关闭 (Esc)"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Image area */}
          <div
            className="relative flex-1 flex items-center justify-center overflow-auto p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) closeLightbox();
            }}
          >
            {images.length > 1 && (
              <button
                type="button"
                onClick={goPrev}
                className="absolute left-3 z-10 p-2.5 rounded-full bg-black/50 hover:bg-black/80 text-white transition"
                title="上一张 (←)"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
            )}

            <img
              src={current.url}
              alt={current.caption || current.filename}
              style={{ transform: `scale(${zoom})` }}
              className="max-h-full max-w-full object-contain rounded transition-transform duration-150"
            />

            {images.length > 1 && (
              <button
                type="button"
                onClick={goNext}
                className="absolute right-3 z-10 p-2.5 rounded-full bg-black/50 hover:bg-black/80 text-white transition"
                title="下一张 (→)"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            )}
          </div>

          {/* Bottom caption & jump to entry */}
          {(current.entryExcerpt || current.entryDate || current.caption) && (
            <div className="px-5 py-3.5 border-t border-white/10 bg-black/60 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="text-sm text-white/85 line-clamp-2 max-w-3xl">
                {current.caption && <span className="text-white/60 mr-2">[{current.caption}]</span>}
                {current.entryExcerpt}
              </div>
              {current.entryDate && (
                <button
                  type="button"
                  onClick={() => {
                    const dt = current.entryDate!;
                    closeLightbox();
                    navigate(`/?date=${dt}`);
                  }}
                  className="shrink-0 inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white transition"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  查看当天日记
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </LightboxContext.Provider>
  );
}

export function useLightbox(): LightboxContextValue {
  const ctx = useContext(LightboxContext);
  if (!ctx) throw new Error('useLightbox must be used inside LightboxProvider');
  return ctx;
}
