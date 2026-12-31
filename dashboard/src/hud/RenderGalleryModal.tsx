import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Crosshair, Images, X } from 'lucide-react';
import { ALL_RENDERS, type RenderAsset } from '../lib/renders';

interface RenderGalleryModalProps {
  open: boolean;
  onClose: () => void;
  onFocusAgent: (agentName: string) => void;
}

export function RenderGalleryModal({
  open,
  onClose,
  onFocusAgent,
}: RenderGalleryModalProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const activeAsset: RenderAsset | null =
    activeIndex !== null ? ALL_RENDERS[activeIndex] ?? null : null;

  const stepLightbox = useCallback((delta: number) => {
    setActiveIndex((prev) => {
      if (prev === null) return null;
      return (prev + delta + ALL_RENDERS.length) % ALL_RENDERS.length;
    });
  }, []);

  useEffect(() => {
    if (!open) {
      setActiveIndex(null);
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        if (activeIndex !== null) {
          setActiveIndex(null);
        } else {
          onClose();
        }
        return;
      }

      if (activeIndex !== null) {
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          stepLightbox(1);
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault();
          stepLightbox(-1);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, activeIndex, onClose, stepLightbox]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Colony 3D Render Gallery"
      className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[#090d14]/80 p-4 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          if (activeIndex !== null) setActiveIndex(null);
          else onClose();
        }
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#101620]/95 shadow-glass">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-purple-500/30 to-orange-500/30 text-orange-200 ring-1 ring-white/15">
              <Images className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                Colony Concept Renders
              </h2>
              <p className="text-[11px] text-slate-400">
                {ALL_RENDERS.length} verified 3D assets — Hub, Worker Bot & 8 Specialist Sectors
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close render gallery"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Grid */}
        <div className="colony-scroll grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-5 sm:grid-cols-2 lg:grid-cols-3">
          {ALL_RENDERS.map((asset, idx) => (
            <article
              key={asset.id}
              className="group flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0d121b] transition hover:-translate-y-0.5 hover:border-white/25"
              style={{ boxShadow: `inset 0 1px 0 ${asset.accentHex}33` }}
            >
              <button
                type="button"
                onClick={() => setActiveIndex(idx)}
                aria-label={`Enlarge ${asset.title}`}
                className="relative aspect-square w-full overflow-hidden bg-[#181e28] text-left"
              >
                <img
                  src={asset.src}
                  alt={asset.alt}
                  loading="lazy"
                  className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#0d121b] via-[#0d121b]/45 to-transparent" />
                <span
                  className="absolute left-2.5 top-2.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold backdrop-blur-md"
                  style={{
                    borderColor: `${asset.accentHex}70`,
                    backgroundColor: 'rgba(13, 18, 27, 0.78)',
                    color: '#f8fafc',
                  }}
                >
                  {asset.category}
                </span>
              </button>

              <div className="flex flex-1 items-center justify-between gap-2 p-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: asset.accentHex }}
                    />
                    <h3 className="truncate text-xs font-semibold text-white">
                      {asset.title}
                    </h3>
                  </div>
                  <p className="mt-0.5 truncate text-[10px] text-slate-400">
                    {asset.subtitle}
                  </p>
                </div>

                {asset.isBuilding && asset.agentName && (
                  <button
                    type="button"
                    onClick={() => {
                      onFocusAgent(asset.agentName!);
                      onClose();
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-[10px] font-medium text-slate-200 transition hover:border-orange-400/50 hover:bg-orange-500/20 hover:text-orange-100"
                  >
                    <Crosshair className="h-3 w-3" />
                    Focus in Colony
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      </div>

      {/* Lightbox View */}
      {activeAsset && activeIndex !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Lightbox: ${activeAsset.title}`}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#06090e]/92 p-4 backdrop-blur-lg"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveIndex(null);
          }}
        >
          <button
            type="button"
            onClick={() => stepLightbox(-1)}
            aria-label="Previous render"
            className="absolute left-4 top-1/2 -translate-y-1/2 rounded-full border border-white/20 bg-[#121822]/90 p-2.5 text-slate-100 shadow-lg transition hover:bg-white/15"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>

          <div className="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/20 bg-[#101620] shadow-glass">
            <button
              type="button"
              onClick={() => setActiveIndex(null)}
              aria-label="Close lightbox"
              className="absolute right-3 top-3 z-10 rounded-full border border-white/15 bg-[#0d1117]/80 p-1.5 text-slate-200 backdrop-blur-md transition hover:bg-white/15"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="relative flex items-center justify-center bg-[#181e28]">
              <img
                src={activeAsset.src}
                alt={activeAsset.alt}
                className="max-h-[68vh] w-full object-contain"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-5 py-3.5">
              <div>
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: activeAsset.accentHex }}
                  />
                  <h3 className="text-sm font-semibold text-white">
                    {activeAsset.title}
                  </h3>
                  <span className="rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300">
                    {activeAsset.category}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  {activeAsset.subtitle} · {activeIndex + 1} / {ALL_RENDERS.length}
                </p>
              </div>

              {activeAsset.isBuilding && activeAsset.agentName && (
                <button
                  type="button"
                  onClick={() => {
                    onFocusAgent(activeAsset.agentName!);
                    setActiveIndex(null);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-3.5 py-2 text-xs font-semibold text-white shadow transition hover:bg-orange-400"
                >
                  <Crosshair className="h-3.5 w-3.5" />
                  Focus in Colony
                </button>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => stepLightbox(1)}
            aria-label="Next render"
            className="absolute right-4 top-1/2 -translate-y-1/2 rounded-full border border-white/20 bg-[#121822]/90 p-2.5 text-slate-100 shadow-lg transition hover:bg-white/15"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
      )}
    </div>
  );
}
