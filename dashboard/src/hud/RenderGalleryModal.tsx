import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { shortAgentLabel } from '../lib/palette';
import { ALL_RENDERS, CHIEF_OF_STAFF_RENDER, type RenderAsset } from '../lib/renders';
import { inertProps, trapTab } from './keyboard';
import { IconButton, PRIMARY_BUTTON, QUIET_BUTTON } from './ui';

interface RenderGalleryModalProps {
  open: boolean;
  /** Agents with a task in this session. Only these, and the hub, can be shown in the colony. */
  agentsWithTasks?: ReadonlySet<string>;
  onClose: () => void;
  onFocusAgent: (agentName: string) => void;
  /** Speaks through the app's live region. */
  onAnnounce?: (message: string) => void;
}

const NO_AGENTS: ReadonlySet<string> = new Set();
const HUB_NAME = CHIEF_OF_STAFF_RENDER.agentName!;
const AGENT_BUILDINGS = ALL_RENDERS.filter(
  (asset) => asset.isBuilding && asset.agentName !== HUB_NAME,
).length;

function getSubtitle(asset: RenderAsset): string {
  return asset.agentName
    ? shortAgentLabel(asset.agentName)
    : 'Carries work between the hub and each building';
}

export function RenderGalleryModal(props: RenderGalleryModalProps) {
  return props.open ? <Gallery {...props} /> : null;
}

function Gallery({
  agentsWithTasks = NO_AGENTS,
  onClose,
  onFocusAgent,
  onAnnounce,
}: RenderGalleryModalProps) {
  const [enlargedIndex, setEnlargedIndex] = useState<number | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const enlargedRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const enlarged = enlargedIndex === null ? null : ALL_RENDERS[enlargedIndex] ?? null;
  const isEnlarged = enlarged !== null;

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  const step = useCallback(
    (delta: number) => {
      if (enlargedIndex === null) return;
      const next = (enlargedIndex + delta + ALL_RENDERS.length) % ALL_RENDERS.length;
      setEnlargedIndex(next);
      onAnnounce?.(`${ALL_RENDERS[next]!.title}, ${next + 1} of ${ALL_RENDERS.length}`);
    },
    [enlargedIndex, onAnnounce],
  );

  // Focus goes back to the card of the image that was showing, not the one first opened.
  const closeEnlarged = useCallback(() => {
    const asset = enlargedIndex === null ? undefined : ALL_RENDERS[enlargedIndex];
    setEnlargedIndex(null);
    window.requestAnimationFrame(() => {
      panelRef.current
        ?.querySelector<HTMLElement>(`[data-render-id="${asset?.id}"]`)
        ?.focus();
    });
  }, [enlargedIndex]);

  // Capture phase: the gallery is on top of everything, so it gets Esc and the arrows first.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        if (isEnlarged) closeEnlarged();
        else onClose();
      } else if (isEnlarged && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
        event.preventDefault();
        step(event.key === 'ArrowRight' ? 1 : -1);
      } else {
        const root = isEnlarged ? enlargedRef.current : panelRef.current;
        if (root) trapTab(event, root);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isEnlarged, closeEnlarged, onClose, step]);

  const canShow = (asset: RenderAsset): boolean =>
    asset.agentName !== null && (asset.agentName === HUB_NAME || agentsWithTasks.has(asset.agentName));

  // Close first: whoever shows the agent decides where focus goes next.
  const show = (asset: RenderAsset) => {
    onClose();
    onFocusAgent(asset.agentName!);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 md:p-6"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="gallery-title"
        {...inertProps(isEnlarged)}
        className="flex max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-hud-line-strong bg-hud-panel shadow-popover"
      >
        <div className="flex items-start justify-between gap-3 border-b border-hud-line px-4 py-3 md:px-5">
          <div>
            <h2 id="gallery-title" className="text-base font-semibold text-white">
              Colony gallery
            </h2>
            <p className="mt-0.5 text-xs text-slate-300">
              The Chief of Staff hub, the bot and the {AGENT_BUILDINGS} agent buildings.
            </p>
          </div>
          <IconButton ref={closeRef} label="Close gallery" onClick={onClose}>
            <X aria-hidden="true" className="h-5 w-5" />
          </IconButton>
        </div>

        <div className="colony-scroll grid min-h-0 flex-1 auto-rows-max grid-cols-1 gap-4 overflow-y-auto p-4 min-[640px]:grid-cols-2 min-[1024px]:grid-cols-3 md:p-5">
          {ALL_RENDERS.map((asset, index) => (
            <article
              key={asset.id}
              className="overflow-hidden rounded-xl border border-hud-line bg-hud-raised"
            >
              <button
                type="button"
                data-render-id={asset.id}
                aria-label={`Enlarge ${asset.title}`}
                onClick={() => setEnlargedIndex(index)}
                className="block w-full bg-hud-sunken outline-offset-[-2px] transition hover:bg-hud-panel"
              >
                <RenderImage src={asset.cutoutUrl} alt={asset.alt} className="aspect-[4/3] w-full p-4" />
              </button>
              <div className="flex min-h-[72px] flex-wrap items-center justify-between gap-x-3 gap-y-2 p-3">
                <div className="min-w-0">
                  <h3 className="text-[13px] font-semibold text-white">{asset.title}</h3>
                  <p className="mt-0.5 text-xs text-slate-300">{getSubtitle(asset)}</p>
                </div>
                {asset.agentName && (
                  <ShowInColony canShow={canShow(asset)} onShow={() => show(asset)} />
                )}
              </div>
            </article>
          ))}
        </div>
      </div>

      {enlarged && enlargedIndex !== null && (
        <EnlargedImage
          rootRef={enlargedRef}
          asset={enlarged}
          position={`${enlargedIndex + 1} of ${ALL_RENDERS.length}`}
          canShow={canShow(enlarged)}
          onShow={() => show(enlarged)}
          onStep={step}
          onClose={closeEnlarged}
        />
      )}
    </div>
  );
}

function EnlargedImage({
  rootRef,
  asset,
  position,
  canShow,
  onShow,
  onStep,
  onClose,
}: {
  rootRef: React.RefObject<HTMLDivElement>;
  asset: RenderAsset;
  position: string;
  canShow: boolean;
  onShow: () => void;
  onStep: (delta: number) => void;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={asset.title}
      className="fixed inset-0 z-10 flex items-center justify-center bg-black/80 p-3 md:p-6"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-hud-line-strong bg-hud-panel shadow-popover">
        <div className="flex items-center justify-between gap-2 border-b border-hud-line px-4 py-2">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-white">{asset.title}</h3>
            <p className="text-xs text-slate-300">{getSubtitle(asset)}</p>
          </div>
          <IconButton ref={closeRef} label="Close image" onClick={onClose}>
            <X aria-hidden="true" className="h-5 w-5" />
          </IconButton>
        </div>
        <RenderImage
          key={asset.id}
          src={asset.src}
          alt={asset.alt}
          className="aspect-square max-h-[68vh] min-h-0 w-full bg-hud-sunken"
        />
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hud-line px-4 py-2.5">
          <div className="flex items-center gap-1">
            <IconButton label="Previous image" onClick={() => onStep(-1)}>
              <ChevronLeft aria-hidden="true" className="h-5 w-5" />
            </IconButton>
            <span className="min-w-14 text-center text-xs tabular-nums text-slate-300">{position}</span>
            <IconButton label="Next image" onClick={() => onStep(1)}>
              <ChevronRight aria-hidden="true" className="h-5 w-5" />
            </IconButton>
          </div>
          {asset.agentName && <ShowInColony canShow={canShow} onShow={onShow} isPrimary />}
        </div>
      </div>
    </div>
  );
}

function ShowInColony({
  canShow,
  onShow,
  isPrimary = false,
}: {
  canShow: boolean;
  onShow: () => void;
  isPrimary?: boolean;
}) {
  if (!canShow) return <p className="text-xs text-slate-400">No task in this session</p>;
  return (
    <button
      type="button"
      onClick={onShow}
      className={`${isPrimary ? PRIMARY_BUTTON : QUIET_BUTTON} h-9 whitespace-nowrap px-3 text-xs`}
    >
      Show in colony
    </button>
  );
}

/** Whole subject, never cropped. Same size while loading and when the file is missing. */
function RenderImage({ src, alt, className }: { src: string; alt: string; className: string }) {
  const [hasFailed, setHasFailed] = useState(false);
  return (
    <span className={`flex items-center justify-center ${className}`}>
      {hasFailed ? (
        <span className="text-xs text-slate-300">Couldn&apos;t load this image.</span>
      ) : (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          onError={() => setHasFailed(true)}
          className="max-h-full max-w-full object-contain"
        />
      )}
    </span>
  );
}
