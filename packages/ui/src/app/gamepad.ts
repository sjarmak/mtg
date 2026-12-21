/**
 * Handheld / Retroid Pocket 6 gamepad and analog-stick navigation.
 *
 * Zero overhead on desktop/iOS devices without a connected controller: `requestAnimationFrame`
 * polling runs ONLY while `navigator.getGamepads()` reports a connected controller.
 * Uses structural DOM types so the package builds cleanly with `lib: dom` disabled.
 */
import { useEffect } from 'react';

export type Direction = 'up' | 'down' | 'left' | 'right';

export interface RectLike {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

export interface SpatialCandidate<T> {
  readonly item: T;
  readonly rect: RectLike;
}

export interface StickState {
  direction: Direction | null;
  changedAt: number;
  lastFiredAt: number;
}

export interface GamepadButtonLike {
  readonly pressed?: boolean;
  readonly value?: number;
}

export interface GamepadLike {
  readonly connected?: boolean;
  readonly axes?: readonly number[];
  readonly buttons?: readonly GamepadButtonLike[];
}

export interface DomElementLike {
  readonly tagName?: string;
  readonly disabled?: boolean;
  readonly open?: boolean;
  readonly textContent?: string | null;
  scrollTop: number;
  scrollLeft: number;
  readonly scrollHeight?: number;
  readonly clientHeight?: number;
  readonly scrollWidth?: number;
  readonly clientWidth?: number;
  readonly parentElement?: DomElementLike | null;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  getBoundingClientRect(): RectLike;
  querySelector(selector: string): DomElementLike | null;
  querySelectorAll(selector: string): Iterable<DomElementLike>;
  closest?(selector: string): DomElementLike | null;
  contains?(other: DomElementLike | null): boolean;
  focus?(options?: { preventScroll?: boolean }): void;
  scrollIntoView?(options?: { block?: 'nearest'; inline?: 'nearest' }): void;
  scrollBy?(x: number, y: number): void;
  click?(): void;
  dispatchEvent?(event: unknown): boolean;
}

export interface DomDocumentLike {
  readonly body?: DomElementLike | null;
  readonly documentElement?: DomElementLike | null;
  readonly activeElement?: DomElementLike | null;
  querySelector(selector: string): DomElementLike | null;
  querySelectorAll(selector: string): Iterable<DomElementLike>;
  dispatchEvent?(event: unknown): boolean;
}

export interface GamepadHostLike {
  readonly document?: DomDocumentLike;
  readonly navigator?: { readonly getGamepads?: () => readonly (GamepadLike | null | undefined)[] };
  readonly performance?: { now(): number };
  readonly requestAnimationFrame?: (cb: (now: number) => void) => number;
  readonly cancelAnimationFrame?: (id: number) => void;
  readonly KeyboardEvent?: new (
    type: string,
    init?: {
      readonly key?: string;
      readonly code?: string;
      readonly bubbles?: boolean;
      readonly cancelable?: boolean;
    },
  ) => unknown;
  getComputedStyle?(el: DomElementLike): {
    readonly display?: string;
    readonly visibility?: string;
    readonly overflowX?: string;
    readonly overflowY?: string;
  };
  addEventListener?(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}

const DIRECTION_REPEAT_DELAY_MS = 260;
const DIRECTION_REPEAT_INTERVAL_MS = 110;
const STICK_DEADZONE = 0.45;
const SCROLL_STICK_DEADZONE = 0.25;
const SCROLL_PX_PER_FRAME = 16;

const MODAL_SCOPE_SELECTORS = [
  '.mtg-fullview',
  '.mtg-opening-roll',
  '.mtg-cardpeek',
  '.mtg-ask-flyout',
  '.mtg-jhoira-panel',
  '.mtg-scry-panel',
  '.mtg-scry',
  '.mtg-hand-prompt',
  'dialog[open]',
] as const;

const FOCUSABLE_SELECTOR = [
  'button:not(:disabled)',
  '[role="button"]:not([aria-disabled="true"])',
  'a[href]',
  'select:not(:disabled)',
  'input:not(:disabled)',
  'summary',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/** Maps analog stick X/Y axes to a cardinal direction outside `deadzone`. */
export function readStickDirection(x: number, y: number, deadzone = STICK_DEADZONE): Direction | null {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  if (ax < deadzone && ay < deadzone) return null;
  if (ax >= ay) return x < 0 ? 'left' : 'right';
  return y < 0 ? 'up' : 'down';
}

/**
 * Rate-limits held directional inputs: fires immediately on edge, waits `260ms`
 * before first repeat, then fires every `110ms`.
 */
export function shouldRepeatDirection(state: StickState, dir: Direction | null, nowMs: number): boolean {
  if (dir === null) {
    state.direction = null;
    return false;
  }
  if (state.direction !== dir) {
    state.direction = dir;
    state.changedAt = nowMs;
    state.lastFiredAt = nowMs;
    return true;
  }
  if (
    nowMs - state.changedAt >= DIRECTION_REPEAT_DELAY_MS &&
    nowMs - state.lastFiredAt >= DIRECTION_REPEAT_INTERVAL_MS
  ) {
    state.lastFiredAt = nowMs;
    return true;
  }
  return false;
}

/**
 * Picks the nearest candidate in `direction` from `currentRect` using a primary
 * forward cone (`crossDelta <= primaryDelta * 2 + 32`), falling back to any
 * candidate strictly in that half-plane if none lies inside the cone.
 */
export function pickSpatialTarget<T>(
  currentRect: RectLike | null,
  candidates: readonly SpatialCandidate<T>[],
  direction: Direction,
): T | null {
  if (candidates.length === 0) return null;
  if (currentRect === null) return candidates[0]!.item;

  const cx = currentRect.left + currentRect.width / 2;
  const cy = currentRect.top + currentRect.height / 2;

  let bestConeItem: T | null = null;
  let bestConeScore = Number.POSITIVE_INFINITY;
  let bestHalfItem: T | null = null;
  let bestHalfScore = Number.POSITIVE_INFINITY;

  for (const candidate of candidates) {
    const r = candidate.rect;
    const nx = r.left + r.width / 2;
    const ny = r.top + r.height / 2;

    let primaryDelta = 0;
    let crossDelta = 0;
    if (direction === 'right') {
      primaryDelta = nx - cx;
      crossDelta = Math.abs(ny - cy);
    } else if (direction === 'left') {
      primaryDelta = cx - nx;
      crossDelta = Math.abs(ny - cy);
    } else if (direction === 'down') {
      primaryDelta = ny - cy;
      crossDelta = Math.abs(nx - cx);
    } else {
      primaryDelta = cy - ny;
      crossDelta = Math.abs(nx - cx);
    }

    if (primaryDelta <= 2) continue;
    const score = primaryDelta + 2.5 * crossDelta;
    if (crossDelta <= primaryDelta * 2 + 32 && score < bestConeScore) {
      bestConeScore = score;
      bestConeItem = candidate.item;
    }
    if (score < bestHalfScore) {
      bestHalfScore = score;
      bestHalfItem = candidate.item;
    }
  }

  return bestConeItem ?? bestHalfItem;
}

function isElementVisible(host: GamepadHostLike, el: DomElementLike): boolean {
  if (el.getAttribute('aria-hidden') === 'true') return false;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const style = host.getComputedStyle?.(el);
  if (style?.display === 'none' || style?.visibility === 'hidden') return false;
  return true;
}

function isInteractiveUsable(host: GamepadHostLike, el: DomElementLike): boolean {
  if (el.disabled === true || el.getAttribute('aria-disabled') === 'true') return false;
  return isElementVisible(host, el);
}

function resolveActiveScope(host: GamepadHostLike, doc: DomDocumentLike): DomElementLike | DomDocumentLike {
  for (const selector of MODAL_SCOPE_SELECTORS) {
    const nodes = [...doc.querySelectorAll(selector)];
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      const node = nodes[i]!;
      if (isElementVisible(host, node)) return node;
    }
  }
  return doc;
}

function hasOpenModal(host: GamepadHostLike, doc: DomDocumentLike): boolean {
  return resolveActiveScope(host, doc) !== doc;
}

function collectScopeCandidates(
  host: GamepadHostLike,
  doc: DomDocumentLike,
): SpatialCandidate<DomElementLike>[] {
  const scope = resolveActiveScope(host, doc);
  const out: SpatialCandidate<DomElementLike>[] = [];
  for (const el of scope.querySelectorAll(FOCUSABLE_SELECTOR)) {
    if (isInteractiveUsable(host, el)) {
      out.push({ item: el, rect: el.getBoundingClientRect() });
    }
  }
  return out;
}

function firstVisible(
  host: GamepadHostLike,
  root: DomDocumentLike | DomElementLike,
  selector: string,
): DomElementLike | null {
  for (const el of root.querySelectorAll(selector)) {
    if (isInteractiveUsable(host, el)) return el;
  }
  return null;
}

function scopeContains(scope: DomElementLike | DomDocumentLike, el: DomElementLike): boolean {
  if ('contains' in scope && typeof scope.contains === 'function') {
    return scope.contains(el);
  }
  return true;
}

function focusElement(el: DomElementLike): void {
  el.focus?.({ preventScroll: false });
  el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}

function dispatchKey(host: GamepadHostLike, target: DomElementLike | DomDocumentLike, key: string): void {
  const Ctor = host.KeyboardEvent;
  if (typeof Ctor !== 'function') return;
  const event = new Ctor('keydown', {
    key,
    code: key === ' ' ? 'Space' : key,
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent?.(event);
}

function triggerPassOrContinue(host: GamepadHostLike, doc: DomDocumentLike): boolean {
  const roll = firstVisible(host, doc, '.mtg-opening-roll');
  if (roll !== null) {
    roll.click?.();
    return true;
  }

  for (const promptSel of [
    '.mtg-target-bar',
    '.mtg-ask-flyout',
    '.mtg-hand-prompt',
    '.mtg-scry',
    'dialog[open]',
  ]) {
    const prompt = doc.querySelector(promptSel);
    if (prompt !== null && isElementVisible(host, prompt)) {
      const primary = firstVisible(host, prompt, "button[data-variant='primary']");
      if (primary !== null) {
        primary.click?.();
        return true;
      }
    }
  }

  const passBtn = firstVisible(host, doc, '.mtg-pass > button');
  if (passBtn !== null) {
    passBtn.click?.();
    return true;
  }

  const standalonePass = firstVisible(
    host,
    doc,
    "button[aria-label*='Pass'], button[aria-label*='Continue']",
  );
  if (standalonePass !== null) {
    standalonePass.click?.();
    return true;
  }

  dispatchKey(host, doc, ' ');
  return true;
}

function findScrollableAncestor(
  host: GamepadHostLike,
  start: DomElementLike | null | undefined,
): DomElementLike | null {
  let cursor = start ?? null;
  while (cursor !== null) {
    const sh = cursor.scrollHeight ?? 0;
    const ch = cursor.clientHeight ?? 0;
    const sw = cursor.scrollWidth ?? 0;
    const cw = cursor.clientWidth ?? 0;
    const st = host.getComputedStyle?.(cursor);
    const overflowY = st?.overflowY ?? '';
    const overflowX = st?.overflowX ?? '';
    const canY = sh > ch + 2 && overflowY !== 'hidden' && overflowY !== 'clip';
    const canX = sw > cw + 2 && overflowX !== 'hidden' && overflowX !== 'clip';
    if (canY || canX) return cursor;
    cursor = cursor.parentElement ?? null;
  }
  return null;
}

function applyRightStickScroll(
  host: GamepadHostLike,
  doc: DomDocumentLike,
  axX: number,
  axY: number,
): boolean {
  const dx = Math.abs(axX) >= SCROLL_STICK_DEADZONE ? axX * SCROLL_PX_PER_FRAME : 0;
  const dy = Math.abs(axY) >= SCROLL_STICK_DEADZONE ? axY * SCROLL_PX_PER_FRAME : 0;
  if (dx === 0 && dy === 0) return false;

  const target =
    findScrollableAncestor(host, doc.activeElement) ??
    firstVisible(host, doc, '.mtg-work__scroll') ??
    firstVisible(host, doc, '.mtg-shell__main') ??
    firstVisible(host, doc, '.mtg-rail__body') ??
    findScrollableAncestor(host, doc.body);
  if (target === null) return false;

  if (typeof target.scrollBy === 'function') {
    target.scrollBy(dx, dy);
  } else {
    target.scrollLeft += dx;
    target.scrollTop += dy;
  }
  return true;
}

function findButtonByText(host: GamepadHostLike, doc: DomDocumentLike, label: string): DomElementLike | null {
  const expected = label.trim().toLowerCase();
  for (const btn of doc.querySelectorAll('button')) {
    if (!isInteractiveUsable(host, btn)) continue;
    const text = (btn.textContent ?? '').trim().toLowerCase();
    if (text === expected) return btn;
  }
  return null;
}

function cyclePlayZones(host: GamepadHostLike, doc: DomDocumentLike): void {
  const inPlay = doc.querySelector('.mtg-play') !== null;
  if (!inPlay) {
    const tabs = [...doc.querySelectorAll('.mtg-tabs__tab, .mtg-subnav__tab')].filter((el) =>
      isInteractiveUsable(host, el),
    );
    if (tabs.length === 0) return;
    const active = doc.activeElement ?? null;
    const idx = active === null ? -1 : tabs.indexOf(active);
    const prev = idx <= 0 ? tabs[tabs.length - 1]! : tabs[idx - 1]!;
    focusElement(prev);
    prev.click?.();
    return;
  }

  const groups: readonly (readonly DomElementLike[])[] = [
    [
      ...doc.querySelectorAll(
        ".mtg-slot[data-slot='hand'] .mtg-card, .mtg-slot[data-slot='hand'] [role='button']",
      ),
    ].filter((el) => isInteractiveUsable(host, el)),
    [...doc.querySelectorAll('.mtg-land-station__card, .mtg-land-station__toggle')].filter((el) =>
      isInteractiveUsable(host, el),
    ),
    [
      ...doc.querySelectorAll(".mtg-board__side[data-seat='you'] .mtg-slot[data-slot='play'] .mtg-card"),
    ].filter((el) => isInteractiveUsable(host, el)),
    [
      ...doc.querySelectorAll(".mtg-board__side[data-seat='opponent'] .mtg-slot[data-slot='play'] .mtg-card"),
    ].filter((el) => isInteractiveUsable(host, el)),
  ];

  const active = doc.activeElement ?? null;
  const currentGroup = active === null ? -1 : groups.findIndex((g) => g.includes(active));
  for (let offset = 1; offset <= groups.length; offset += 1) {
    const candidateGroup = groups[(currentGroup + offset + groups.length) % groups.length]!;
    if (candidateGroup.length > 0) {
      focusElement(candidateGroup[0]!);
      return;
    }
  }
}

export interface GamepadSessionState {
  prevButtons: boolean[];
  readonly dirState: StickState;
}

export function createGamepadSessionState(): GamepadSessionState {
  return {
    prevButtons: [],
    dirState: { direction: null, changedAt: 0, lastFiredAt: 0 },
  };
}

function isButtonDown(pad: GamepadLike, index: number): boolean {
  const btn = pad.buttons?.[index];
  if (btn === undefined) return false;
  return btn.pressed === true || (btn.value ?? 0) > 0.5;
}

function markGamepadActive(doc: DomDocumentLike): void {
  doc.documentElement?.setAttribute('data-mtg-gamepad', 'true');
}

/**
 * Processes one frame of gamepad state against `doc` and `host`.
 * Exported directly so unit tests can exercise all button and stick mappings deterministically.
 */
export function stepGamepadFrame(
  host: GamepadHostLike,
  pad: GamepadLike,
  state: GamepadSessionState,
  nowMs: number,
): void {
  const doc = host.document;
  if (doc === undefined) return;

  const buttons = pad.buttons ?? [];
  const risingEdge = (index: number): boolean =>
    isButtonDown(pad, index) && state.prevButtons[index] !== true;

  let dir: Direction | null = null;
  if (isButtonDown(pad, 12)) dir = 'up';
  else if (isButtonDown(pad, 13)) dir = 'down';
  else if (isButtonDown(pad, 14)) dir = 'left';
  else if (isButtonDown(pad, 15)) dir = 'right';
  else dir = readStickDirection(pad.axes?.[0] ?? 0, pad.axes?.[1] ?? 0);

  if (shouldRepeatDirection(state.dirState, dir, nowMs) && dir !== null) {
    markGamepadActive(doc);
    const candidates = collectScopeCandidates(host, doc);
    const active = doc.activeElement ?? null;
    const scope = resolveActiveScope(host, doc);
    const activeInScope =
      active !== null &&
      active !== doc.body &&
      active !== doc.documentElement &&
      scopeContains(scope, active) &&
      candidates.some((c) => c.item === active);
    const filtered = activeInScope ? candidates.filter((c) => c.item !== active) : candidates;
    const currentRect = activeInScope && active !== null ? active.getBoundingClientRect() : null;
    const next = pickSpatialTarget(currentRect, filtered, dir);
    if (next !== null) focusElement(next);
  }

  if (applyRightStickScroll(host, doc, pad.axes?.[2] ?? 0, pad.axes?.[3] ?? 0)) {
    markGamepadActive(doc);
  }

  if (risingEdge(0)) {
    markGamepadActive(doc);
    const scope = resolveActiveScope(host, doc);
    const active = doc.activeElement ?? null;
    const canActivateFocused =
      active !== null &&
      active !== doc.body &&
      active !== doc.documentElement &&
      scopeContains(scope, active) &&
      isInteractiveUsable(host, active);
    if (canActivateFocused) {
      active.click?.();
    } else {
      triggerPassOrContinue(host, doc);
    }
  }

  if (risingEdge(5)) {
    markGamepadActive(doc);
    triggerPassOrContinue(host, doc);
  }

  if (risingEdge(7)) {
    markGamepadActive(doc);
    const scope = resolveActiveScope(host, doc);
    const primary = firstVisible(host, scope, "button[data-variant='primary']");
    if (primary !== null) primary.click?.();
    else triggerPassOrContinue(host, doc);
  }

  if (risingEdge(1)) {
    markGamepadActive(doc);
    const hadModal = hasOpenModal(host, doc);
    dispatchKey(host, doc.activeElement ?? doc, 'Escape');
    if (!hadModal) {
      const backBtn = firstVisible(host, doc, '.mtg-limited__back');
      backBtn?.click?.();
    }
  }

  if (risingEdge(4)) {
    markGamepadActive(doc);
    cyclePlayZones(host, doc);
  }

  if (risingEdge(2)) {
    markGamepadActive(doc);
    const inspectBtn = findButtonByText(host, doc, 'Inspect');
    const momirBtn = firstVisible(host, doc, ".mtg-avatar-action[data-ready='true']");
    const readerBtn = firstVisible(host, doc, "button[aria-label='Open card reader']");
    if (inspectBtn !== null) inspectBtn.click?.();
    else if (momirBtn !== null) momirBtn.click?.();
    else readerBtn?.click?.();
  }

  if (risingEdge(3)) {
    markGamepadActive(doc);
    const undoBtn = firstVisible(host, doc, "button[aria-label*='Undo'], button[title*='Undo']");
    undoBtn?.click?.();
  }

  if (risingEdge(8)) {
    markGamepadActive(doc);
    const logBtn = firstVisible(host, doc, "button[aria-label='Open game log']");
    logBtn?.click?.();
  }

  if (risingEdge(9)) {
    markGamepadActive(doc);
    const gameBtn =
      firstVisible(host, doc, "button[aria-label*='Game'], button[aria-label*='Settings']") ??
      findButtonByText(host, doc, 'Game');
    gameBtn?.click?.();
  }

  for (let i = 0; i < buttons.length; i += 1) {
    state.prevButtons[i] = isButtonDown(pad, i);
  }
}

function anyGamepadConnected(host: GamepadHostLike): boolean {
  const pads = host.navigator?.getGamepads?.();
  if (pads === undefined) return false;
  for (const pad of pads) {
    if (pad !== null && pad !== undefined && pad.connected !== false) return true;
  }
  return false;
}

/**
 * Mounts handheld / Retroid Pocket 6 gamepad polling only while a gamepad is connected,
 * clearing the `[data-mtg-gamepad='true']` highlight attribute on touch/pointer input.
 */
export function useGamepadNavigation(): void {
  useEffect((): (() => void) | undefined => {
    const host = globalThis as unknown as GamepadHostLike;
    if (typeof host.addEventListener !== 'function' || typeof host.requestAnimationFrame !== 'function') {
      return undefined;
    }

    const session = createGamepadSessionState();
    let rafId: number | null = null;

    const tick = (now: number): void => {
      const pads = host.navigator?.getGamepads?.() ?? [];
      let activePad: GamepadLike | null = null;
      for (const pad of pads) {
        if (pad !== null && pad !== undefined && pad.connected !== false) {
          activePad = pad;
          break;
        }
      }
      if (activePad === null) {
        rafId = null;
        return;
      }
      stepGamepadFrame(host, activePad, session, host.performance?.now() ?? now);
      rafId = host.requestAnimationFrame?.(tick) ?? null;
    };

    const ensureRunning = (): void => {
      if (rafId === null && anyGamepadConnected(host)) {
        rafId = host.requestAnimationFrame?.(tick) ?? null;
      }
    };

    const onDisconnect = (): void => {
      if (!anyGamepadConnected(host) && rafId !== null) {
        host.cancelAnimationFrame?.(rafId);
        rafId = null;
      }
    };

    const onPointerDown = (): void => {
      host.document?.documentElement?.removeAttribute('data-mtg-gamepad');
    };

    host.addEventListener('gamepadconnected', ensureRunning);
    host.addEventListener('gamepaddisconnected', onDisconnect);
    host.addEventListener('pointerdown', onPointerDown);
    ensureRunning();

    return (): void => {
      if (rafId !== null) host.cancelAnimationFrame?.(rafId);
      host.removeEventListener?.('gamepadconnected', ensureRunning);
      host.removeEventListener?.('gamepaddisconnected', onDisconnect);
      host.removeEventListener?.('pointerdown', onPointerDown);
    };
  }, []);
}
