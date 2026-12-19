import { createElement, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { PlayerId } from '@mtg/kernel';
import type { D20CanvasContext, DieTint } from './d20-renderer';
import { d20PoseAt, drawD20Frame, frontMostFaceValue } from './d20-renderer';
import type { OpeningRoll } from './opening-roll';
import { finalRound, openingRollText, ROLL_MS } from './opening-roll';
import type { SeatNames } from './position';

export const ROLL_LABEL = 'Roll for first';
export const SKIP_ROLL_LABEL = 'Skip the roll';
export const BEGIN_LABEL = 'Begin';
type Phase = 'ready' | 'rolling' | 'settled';

export interface OpeningRollProps {
  readonly roll: OpeningRoll;
  readonly names: SeatNames;
  readonly viewer: PlayerId;
  readonly onDone: () => void;
}

interface CanvasLike {
  width: number;
  height: number;
  getBoundingClientRect?: () => { readonly width: number; readonly height: number };
  getContext?: (type: '2d') => D20CanvasContext | null;
  setAttribute?: (name: string, value: string) => void;
}

interface FontFaceSetLike {
  load?: (font: string, text?: string) => Promise<unknown>;
}

interface ResizeObserverLike {
  observe(target: unknown): void;
  disconnect(): void;
}

interface RuntimeHost {
  readonly devicePixelRatio?: number;
  readonly navigator?: { readonly userAgent?: string };
  readonly performance?: { now(): number };
  readonly requestAnimationFrame?: (cb: (timestamp: number) => void) => number;
  readonly cancelAnimationFrame?: (id: number) => void;
  readonly matchMedia?: (query: string) => { readonly matches: boolean };
  readonly ResizeObserver?: new (cb: () => void) => ResizeObserverLike;
  readonly document?: { readonly fonts?: FontFaceSetLike };
}

function runtimeHost(): RuntimeHost {
  return globalThis as unknown as RuntimeHost;
}

function isJsdom(): boolean {
  return /jsdom/i.test(runtimeHost().navigator?.userAgent ?? '');
}

function nowMs(): number {
  const perf = runtimeHost().performance;
  return perf ? perf.now() : Date.now();
}

function prefersReducedMotion(): boolean {
  try {
    return runtimeHost().matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  } catch {
    return false;
  }
}

function paintCanvas(canvas: CanvasLike | null, progress: number, value: number, tint: DieTint): void {
  const pose = d20PoseAt(progress, value, tint);
  const frontFace = frontMostFaceValue(pose.rotation);
  if (canvas === null) return;
  canvas.setAttribute?.('data-front-face', String(frontFace));
  canvas.setAttribute?.('data-progress', progress.toFixed(3));
  if (isJsdom()) return;
  let ctx: D20CanvasContext | null = null;
  try {
    ctx = canvas.getContext?.('2d') ?? null;
  } catch {
    return;
  }
  if (ctx === null) return;
  const host = runtimeHost();
  const dpr = Math.min(3, Math.max(1, host.devicePixelRatio ?? 1));
  const rect = canvas.getBoundingClientRect?.();
  const cssWidth = rect && rect.width > 0 ? rect.width : 160;
  const cssHeight = rect && rect.height > 0 ? rect.height : 160;
  const pxWidth = Math.max(1, Math.round(cssWidth * dpr));
  const pxHeight = Math.max(1, Math.round(cssHeight * dpr));
  if (canvas.width !== pxWidth || canvas.height !== pxHeight) {
    canvas.width = pxWidth;
    canvas.height = pxHeight;
  }
  drawD20Frame(ctx, pxWidth, pxHeight, pose, tint);
}

export function OpeningRollBeat(props: OpeningRollProps): ReactElement {
  const { roll, names, viewer, onDone } = props;
  const [phase, setPhase] = useState<Phase>('ready');
  // Animate the deciding faces once. Ties still count in the result, but do not delay it.
  const pair = finalRound(roll);
  const opponent: PlayerId = viewer === 0 ? 1 : 0;
  const opponentValue = pair[opponent];
  const viewerValue = pair[viewer];
  const opponentCanvasRef = useRef<CanvasLike | null>(null);
  const viewerCanvasRef = useRef<CanvasLike | null>(null);
  const progressRef = useRef(0);

  useEffect(() => {
    const paintBoth = (progress: number): void => {
      progressRef.current = progress;
      paintCanvas(opponentCanvasRef.current, progress, opponentValue, 'pink');
      paintCanvas(viewerCanvasRef.current, progress, viewerValue, 'purple');
    };

    if (phase === 'ready') {
      paintBoth(0);
    } else if (phase === 'settled') {
      paintBoth(1);
    }

    const host = runtimeHost();
    let canceled = false;
    const repaintCurrent = (): void => {
      if (!canceled) paintBoth(progressRef.current);
    };

    const fonts = host.document?.fonts;
    if (fonts?.load !== undefined) {
      void fonts.load('700 24px "MTG D20 Numerals"', '0123456789').then(repaintCurrent, () => undefined);
    }

    let observer: ResizeObserverLike | undefined;
    if (host.ResizeObserver !== undefined) {
      observer = new host.ResizeObserver(repaintCurrent);
      if (opponentCanvasRef.current !== null) observer.observe(opponentCanvasRef.current);
      if (viewerCanvasRef.current !== null) observer.observe(viewerCanvasRef.current);
    }

    if (phase !== 'rolling') {
      return () => {
        canceled = true;
        observer?.disconnect();
      };
    }

    if (prefersReducedMotion()) {
      paintBoth(1);
      setPhase('settled');
      return () => {
        canceled = true;
        observer?.disconnect();
      };
    }

    const startedAt = nowMs();
    let rafId: number | undefined;
    const step = (): void => {
      if (canceled) return;
      const elapsed = nowMs() - startedAt;
      const progress = Math.min(1, Math.max(0, elapsed / ROLL_MS));
      paintBoth(progress);
      if (progress >= 1) {
        setPhase('settled');
        return;
      }
      if (host.requestAnimationFrame !== undefined) {
        rafId = host.requestAnimationFrame(step);
      }
    };

    paintBoth(0);
    if (host.requestAnimationFrame !== undefined) {
      rafId = host.requestAnimationFrame(step);
    }
    const timer = setTimeout(() => {
      if (canceled) return;
      paintBoth(1);
      setPhase('settled');
    }, ROLL_MS);

    return () => {
      canceled = true;
      observer?.disconnect();
      clearTimeout(timer);
      if (rafId !== undefined) host.cancelAnimationFrame?.(rafId);
    };
  }, [phase, opponentValue, viewerValue]);

  const settle = (): void => setPhase('settled');
  const settled = phase === 'settled';

  const die = (
    value: number,
    tint: DieTint,
    seatWinner: boolean,
    ref: { current: CanvasLike | null },
  ): ReactElement =>
    createElement(
      'div',
      {
        className: 'mtg-d20-stage',
        'data-tint': tint,
        'data-winner': settled && seatWinner ? 'true' : undefined,
        'aria-hidden': true,
      },
      createElement('canvas', {
        ref: (el: unknown) => {
          ref.current = el as CanvasLike | null;
        },
        className: 'mtg-d20__canvas',
      }),
      createElement('span', { className: 'mtg-d20__pip' }, settled ? String(value) : ''),
    );

  return createElement(
    'section',
    {
      className: 'mtg-opening-roll',
      role: 'dialog',
      'aria-modal': true,
      'aria-label': ROLL_LABEL,
      'data-phase': phase,
      style: { '--d20-roll-time': `${String(ROLL_MS)}ms` },
      onClick: phase === 'rolling' ? settle : undefined,
    },
    createElement(
      'div',
      { className: 'mtg-opening-roll__table' },
      createElement(
        'div',
        { className: 'mtg-opening-roll__seat', 'data-seat': 'opponent' },
        createElement('p', { className: 'mtg-opening-roll__name' }, names[opponent]),
        die(opponentValue, 'pink', roll.winner === opponent, opponentCanvasRef),
      ),
      createElement(
        'div',
        { className: 'mtg-opening-roll__seat', 'data-seat': 'viewer' },
        createElement('p', { className: 'mtg-opening-roll__name' }, names[viewer]),
        die(viewerValue, 'purple', roll.winner === viewer, viewerCanvasRef),
      ),
    ),
    settled
      ? createElement(
          'p',
          { className: 'mtg-opening-roll__sentence', role: 'status' },
          openingRollText(roll, names),
        )
      : createElement('p', { className: 'mtg-opening-roll__sentence', 'aria-hidden': true }, '\u00A0'),
    createElement(
      'div',
      { className: 'mtg-opening-roll__actions' },
      phase === 'ready'
        ? createElement(
            'button',
            {
              type: 'button',
              className: 'mtg-btn',
              'data-variant': 'primary',
              onClick: () => setPhase('rolling'),
            },
            ROLL_LABEL,
          )
        : settled
          ? createElement(
              'button',
              { type: 'button', className: 'mtg-btn', 'data-variant': 'primary', onClick: onDone },
              BEGIN_LABEL,
            )
          : createElement(
              'button',
              { type: 'button', className: 'mtg-btn', onClick: settle },
              SKIP_ROLL_LABEL,
            ),
    ),
  );
}
