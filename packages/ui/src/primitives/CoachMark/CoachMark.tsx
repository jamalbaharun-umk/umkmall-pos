'use client';

import React from 'react';
import { cn } from '../../utils';
import { Button } from '../Button';

/**
 * POS LOCAL ADDITION (owner exception 2026-11-28, UMK-2134, like the charts): one step of a step-by-step guide.
 *
 * It outlines one element of the page (`target`) in the primary blue and puts a short bubble next to it: "1 dari 5",
 * a title, one sentence, and Lanjut (Selesai on the last step) / Kembali / Lewati panduan. It NEVER advances on its
 * own: only the buttons (or Escape, which skips) move it. Without a target (the element is not on the page) the
 * bubble sits at the bottom of the screen with no outline.
 *
 * Not a modal: the page behind stays usable, so the bubble is a labelled group, not a dialog, and it does not
 * trap focus. Text is at least 16 px; `largeText` makes it 20 px (the "Teks besar" switch).
 *
 * UMK-2154 (design 55): below `SHEET_BELOW` (480 px) the bubble is a low sheet across the screen's bottom edge, or
 * its top edge when the bottom would cover the target. Lanjut (Selesai) is the primary, alone on its row in the
 * sheet and beside Kembali in the bubble; "Lewati panduan" is a text button under it (Kembali beside it in the
 * sheet). Every button is one line, 44 px, 12 px radius.
 */
export type CoachMarkProps = {
  /** The element to outline; null or absent places the bubble at the bottom without an outline. */
  target?: Element | null;
  /** 1-based step number and the number of steps. */
  step: number;
  total: number;
  title: string;
  text: string;
  onNext: () => void;
  onBack?: () => void;
  onSkip: () => void;
  largeText?: boolean;
  /** Labels, Indonesian by default. */
  nextLabel?: string;
  doneLabel?: string;
  backLabel?: string;
  skipLabel?: string;
  className?: string;
};

type Box = { top: number; left: number; width: number; height: number };

const GAP = 12;
const BUBBLE_MAX = 360;
/** UMK-2154 (design 55, owner approval 2026-11-30): below this width the bubble is a low sheet on a screen edge. */
export const SHEET_BELOW = 480;

/**
 * Which edge the low sheet docks on: the bottom unless that would cover the target, then the top; a target taller
 * than the space either side leaves the sheet at the bottom. Pure, for tests.
 */
export function sheetEdge(box: Box | null, viewport: { height: number }, sheetHeight: number): 'top' | 'bottom' {
  if (!box) return 'bottom';
  if (box.top + box.height <= viewport.height - sheetHeight) return 'bottom';
  return box.top >= sheetHeight ? 'top' : 'bottom';
}

/** Where the bubble goes: below the target when it fits, else above; never off screen. Pure, for tests. */
export function placeBubble(
  box: Box | null,
  viewport: { width: number; height: number },
  bubbleHeight: number,
): { top: number; left: number; width: number } {
  const width = Math.min(BUBBLE_MAX, viewport.width - 2 * 16);
  if (!box) return { top: viewport.height - bubbleHeight - 16, left: (viewport.width - width) / 2, width };
  const below = box.top + box.height + GAP;
  const above = box.top - GAP - bubbleHeight;
  const top =
    below + bubbleHeight <= viewport.height - 16
      ? below
      : above >= 16
        ? above
        : Math.max(16, viewport.height - bubbleHeight - 16);
  const centre = box.left + box.width / 2 - width / 2;
  const left = Math.min(Math.max(16, centre), viewport.width - width - 16);
  return { top, left, width };
}

function useBox(target: Element | null | undefined): Box | null {
  const [box, setBox] = React.useState<Box | null>(null);
  React.useLayoutEffect(() => {
    if (!target) {
      setBox(null);
      return;
    }
    target.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    let frame = 0;
    const read = () => {
      const r = target.getBoundingClientRect();
      setBox((b) =>
        b && b.top === r.top && b.left === r.left && b.width === r.width && b.height === r.height
          ? b
          : { top: r.top, left: r.left, width: r.width, height: r.height },
      );
    };
    const tick = () => {
      read();
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return box;
}

export function CoachMark({
  target,
  step,
  total,
  title,
  text,
  onNext,
  onBack,
  onSkip,
  largeText,
  nextLabel = 'Lanjut',
  doneLabel = 'Selesai',
  backLabel = 'Kembali',
  skipLabel = 'Lewati panduan',
  className,
}: CoachMarkProps) {
  const box = useBox(target);
  const bubble = React.useRef<HTMLDivElement>(null);
  const [height, setHeight] = React.useState(200);
  const [viewport, setViewport] = React.useState({ width: 1024, height: 768 });
  const titleId = React.useId();
  const last = step >= total;

  React.useLayoutEffect(() => {
    const read = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    read();
    window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, []);
  React.useLayoutEffect(() => {
    if (bubble.current) setHeight(bubble.current.offsetHeight);
  }, [step, text, largeText, viewport.width]);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onSkip();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onSkip]);
  // The bubble takes focus on each step, so a keyboard or screen-reader user hears the step.
  React.useEffect(() => {
    bubble.current?.focus({ preventScroll: true });
  }, [step]);

  const sheet = viewport.width < SHEET_BELOW;
  const place = placeBubble(box, viewport, height);
  const edge = sheetEdge(box, viewport, height);
  const back = Boolean(onBack) && step > 1;
  const button = 'h-11 rounded-[12px] whitespace-nowrap';
  const counter = (
    <p className={cn('shrink-0 text-default-secondary', largeText ? 'text-ds-h6-desktop' : 'text-ds-paragraph-desktop')}>
      {step} dari {total}
    </p>
  );

  return (
    <>
      {box && (
        <div
          aria-hidden
          data-coach-outline=""
          className="pointer-events-none fixed z-ds-overlay rounded-ds-lg border-2 border-default-brand"
          style={{ top: box.top - 4, left: box.left - 4, width: box.width + 8, height: box.height + 8 }}
        />
      )}
      <div
        ref={bubble}
        role="group"
        aria-roledescription="panduan"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-coach-mark=""
        data-coach-sheet={sheet ? edge : undefined}
        className={cn(
          'fixed z-ds-overlay flex flex-col border-default-brand bg-default-primary shadow-lg outline-none',
          sheet
            ? cn(
                'inset-x-0 max-h-[50svh] gap-2 overflow-y-auto px-4 py-3',
                edge === 'bottom'
                  ? 'bottom-0 rounded-t-ds-lg border-t pb-[max(0.75rem,env(safe-area-inset-bottom))]'
                  : 'top-0 rounded-b-ds-lg border-b pt-[max(0.75rem,env(safe-area-inset-top))]',
              )
            : 'gap-3 rounded-ds-lg border p-4',
          largeText ? 'text-ds-h5-desktop' : 'text-ds-paragraph-desktop',
          className,
        )}
        style={sheet ? undefined : { top: place.top, left: place.left, width: place.width }}
      >
        {sheet ? (
          // The low sheet keeps the count on the title's line, to stay low.
          <div className="flex items-baseline justify-between gap-3">
            <p id={titleId} className="font-semibold text-default-primary">
              {title}
            </p>
            {counter}
          </div>
        ) : (
          <>
            {counter}
            <p id={titleId} className="font-semibold text-default-primary">
              {title}
            </p>
          </>
        )}
        <p className="text-default-primary">{text}</p>
        {/* Design 55: the primary on its own row (Kembali beside it in the bubble), "Lewati" a text link under it. */}
        <div className="flex flex-row items-center justify-end gap-2">
          {!sheet && back && (
            <Button type="outline" color="primary" width="auto" className={button} onClick={onBack}>
              {backLabel}
            </Button>
          )}
          <Button type="primary" color="primary" width="auto" className={cn(button, sheet && 'w-full')} onClick={onNext}>
            {last ? doneLabel : nextLabel}
          </Button>
        </div>
        <div className={cn('-my-1 flex flex-row items-center gap-2', sheet && back ? 'justify-between' : 'justify-end')}>
          {sheet && back && (
            <Button type="text" color="primary" width="auto" className={button} onClick={onBack}>
              {backLabel}
            </Button>
          )}
          <Button type="text" color="primary" width="auto" className={button} onClick={onSkip}>
            {skipLabel}
          </Button>
        </div>
      </div>
    </>
  );
}
