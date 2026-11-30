import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CoachMark, placeBubble, sheetEdge } from './index';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('placeBubble (UMK-2134)', () => {
  const vp = { width: 375, height: 800 };
  it('puts the bubble under the target when it fits, else above, never off screen', () => {
    expect(placeBubble({ top: 100, left: 20, width: 100, height: 40 }, vp, 200)).toEqual({
      top: 152,
      left: 16,
      width: 343,
    });
    expect(placeBubble({ top: 700, left: 20, width: 100, height: 40 }, vp, 200).top).toBe(488);
    expect(placeBubble({ top: 100, left: 20, width: 100, height: 650 }, vp, 200).top).toBe(584);
  });
  it('without a target sits at the bottom, centred', () => {
    expect(placeBubble(null, { width: 1280, height: 800 }, 200)).toEqual({ top: 584, left: 460, width: 360 });
  });
});

describe('sheetEdge (UMK-2154)', () => {
  const vp = { height: 640 };
  it('docks at the bottom unless that covers the target, then at the top', () => {
    expect(sheetEdge(null, vp, 180)).toBe('bottom');
    expect(sheetEdge({ top: 60, left: 0, width: 300, height: 44 }, vp, 180)).toBe('bottom');
    expect(sheetEdge({ top: 520, left: 0, width: 300, height: 44 }, vp, 180)).toBe('top');
  });
  it('a target taller than the space either side keeps the sheet at the bottom', () => {
    expect(sheetEdge({ top: 100, left: 0, width: 300, height: 500 }, vp, 180)).toBe('bottom');
  });
});

describe('CoachMark (UMK-2134)', () => {
  let root: Root | undefined;
  let host: HTMLDivElement;
  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
  });
  const render = (el: React.ReactElement) => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root!.render(el));
    return host;
  };
  const buttons = () => [...host.querySelectorAll('button')].map((b) => b.textContent);

  it('shows the step, never a dialog, and moves only on a button', () => {
    const onNext = vi.fn();
    const onBack = vi.fn();
    const onSkip = vi.fn();
    render(
      <CoachMark step={2} total={5} title="Lihat total" text="Total dihitung sistem." onNext={onNext} onBack={onBack} onSkip={onSkip} />,
    );
    expect(host.textContent).toContain('2 dari 5');
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(buttons()).toEqual(['Kembali', 'Lanjut', 'Lewati panduan']);
    host.querySelectorAll('button')[1].click();
    host.querySelectorAll('button')[0].click();
    host.querySelectorAll('button')[2].click();
    expect([onNext.mock.calls.length, onBack.mock.calls.length, onSkip.mock.calls.length]).toEqual([1, 1, 1]);
    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(onSkip).toHaveBeenCalledTimes(2);
  });

  it('says Selesai on the last step, hides Kembali on the first, and grows the text on request', () => {
    render(<CoachMark step={1} total={1} title="T" text="X" largeText onNext={() => {}} onBack={() => {}} onSkip={() => {}} />);
    expect(buttons()).toEqual(['Selesai', 'Lewati panduan']);
    expect(host.querySelector('[data-coach-mark]')!.className).toContain('text-ds-h5-desktop');
  });

  it('below 480 px is a low sheet: Lanjut first, then Kembali and Lewati as text buttons (UMK-2154)', () => {
    const width = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 360 });
    try {
      render(<CoachMark step={2} total={3} title="T" text="X" onNext={() => {}} onBack={() => {}} onSkip={() => {}} />);
      const mark = host.querySelector('[data-coach-mark]') as HTMLElement;
      expect(mark.dataset.coachSheet).toBe('bottom');
      expect(mark.className).toContain('inset-x-0');
      expect(mark.style.top).toBe('');
      expect(buttons()).toEqual(['Lanjut', 'Kembali', 'Lewati panduan']);
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
    }
  });

  it('outlines the target when there is one', () => {
    const target = document.createElement('button');
    document.body.appendChild(target);
    render(<CoachMark target={target} step={1} total={3} title="T" text="X" onNext={() => {}} onSkip={() => {}} />);
    expect(host.querySelector('[data-coach-outline]')).not.toBeNull();
    target.remove();
  });
});
