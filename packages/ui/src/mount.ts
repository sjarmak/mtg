/**
 * Mounting, kept behind a narrow interface.
 *
 * The workspace tsconfig has no `lib: dom` (packages carry no tsconfig of their
 * own, and adding DOM globally would collide with `@types/node`'s `fetch`,
 * `Event` and friends). So the two DOM facts this package needs — "there is a
 * document" and "it can find an element by id" — are declared structurally
 * here, checked at runtime, and never assumed.
 */
import { createElement, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { ReactNode } from 'react';

/** Structural stand-in for an `Element`: enough to identify a mount point. */
export interface MountTarget {
  readonly nodeType: number;
}

interface DocumentElementLike {
  setAttribute?(name: string, value: string): void;
  removeAttribute?(name: string): void;
}

interface DocumentLike {
  getElementById(id: string): MountTarget | null;
  readonly documentElement?: DocumentElementLike | null;
}

interface ScreenOrientationLike {
  readonly angle?: number;
  readonly type?: string;
  addEventListener?(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}

interface NativeTauriCore {
  readonly invoke?: <T>(cmd: string) => Promise<T>;
}

interface BrowserWindow {
  readonly document: DocumentLike;
  readonly screen?: { readonly orientation?: ScreenOrientationLike | null } | null;
  readonly orientation?: number;
  readonly __TAURI__?: { readonly core?: NativeTauriCore | null } | null;
  addEventListener?(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
  setTimeout?(callback: () => void, ms: number): unknown;
  clearTimeout?(handle: unknown): void;
  setInterval?(callback: () => void, ms: number): unknown;
  clearInterval?(handle: unknown): void;
}

function cameraEdgeOf(win: BrowserWindow): 'left' | 'right' | null {
  const screenAngle = win.screen?.orientation?.angle;
  if (typeof screenAngle === 'number') {
    const normalized = ((screenAngle % 360) + 360) % 360;
    if (normalized === 90) return 'left';
    if (normalized === 270) return 'right';
  }
  if (win.orientation === 90) return 'left';
  if (win.orientation === -90) return 'right';
  const orientationType = win.screen?.orientation?.type;
  if (orientationType === 'landscape-primary') return 'left';
  if (orientationType === 'landscape-secondary') return 'right';
  return null;
}

function watchCameraEdge(win: BrowserWindow): () => void {
  const root = win.document.documentElement;
  if (root === undefined || root === null) return () => undefined;
  let seq = 0;
  let alive = true;
  let lastEdge: 'left' | 'right' | null | undefined = undefined;
  const apply = (edge: 'left' | 'right' | null): void => {
    if (!alive || edge === lastEdge) return;
    lastEdge = edge;
    if (edge === null) root.removeAttribute?.('data-camera-edge');
    else root.setAttribute?.('data-camera-edge', edge);
  };
  const sync = (): void => {
    const mySeq = ++seq;
    const invoke = win.__TAURI__?.core?.invoke;
    if (typeof invoke === 'function') {
      void invoke<'left' | 'right' | null>('camera_edge').then(
        (nativeEdge) => {
          if (mySeq !== seq) return;
          apply(nativeEdge === 'left' || nativeEdge === 'right' ? nativeEdge : null);
        },
        () => {
          if (mySeq === seq) apply(null);
        },
      );
      return;
    }
    apply(cameraEdgeOf(win));
  };
  const timers: unknown[] = [];
  const scheduleSync = (): void => {
    sync();
    const id = win.setTimeout?.(sync, 200);
    if (id !== undefined) timers.push(id);
  };
  sync();
  for (const ms of [150, 500]) {
    const id = win.setTimeout?.(sync, ms);
    if (id !== undefined) timers.push(id);
  }
  // iOS WKWebView fires neither resize nor orientationchange on a 180-degree
  // landscape flip; poll the cheap native scene orientation while mounted.
  const poll = typeof win.__TAURI__?.core?.invoke === 'function' ? win.setInterval?.(sync, 500) : undefined;
  const orientation = win.screen?.orientation;
  orientation?.addEventListener?.('change', scheduleSync);
  win.addEventListener?.('orientationchange', scheduleSync);
  win.addEventListener?.('resize', scheduleSync);
  win.addEventListener?.('pageshow', scheduleSync);
  win.addEventListener?.('focus', scheduleSync);
  return (): void => {
    alive = false;
    for (const id of timers) win.clearTimeout?.(id);
    if (poll !== undefined) win.clearInterval?.(poll);
    orientation?.removeEventListener?.('change', scheduleSync);
    win.removeEventListener?.('orientationchange', scheduleSync);
    win.removeEventListener?.('resize', scheduleSync);
    win.removeEventListener?.('pageshow', scheduleSync);
    win.removeEventListener?.('focus', scheduleSync);
  };
}

function browserWindow(): BrowserWindow | null {
  const candidate: unknown = (globalThis as { readonly window?: unknown }).window;
  if (typeof candidate !== 'object' || candidate === null) return null;
  const partial = candidate as { readonly document?: unknown };
  const doc = partial.document;
  if (typeof doc !== 'object' || doc === null) return null;
  if (typeof (doc as Partial<DocumentLike>).getElementById !== 'function') return null;
  return candidate as BrowserWindow;
}

export interface MountedApp {
  unmount(): void;
}

/** Renders `node` into `#id`. Throws with a specific reason when it cannot. */
export function mount(elementId: string, node: ReactNode): MountedApp {
  const win = browserWindow();
  if (win === null) throw new Error('mount() needs a browser document; this host has no window');
  const target = win.document.getElementById(elementId);
  if (target === null) throw new Error(`mount target #${elementId} is not in the document`);
  const stopWatchingCamera = watchCameraEdge(win);
  const root = createRoot(target as unknown as Parameters<typeof createRoot>[0]);
  root.render(createElement(StrictMode, null, node));
  return {
    unmount: () => {
      stopWatchingCamera();
      root.unmount();
    },
  };
}
