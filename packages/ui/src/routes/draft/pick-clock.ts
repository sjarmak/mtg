/**
 * An optional clock on each pick, which takes a card for you when it runs out.
 *
 * MTGO times every pick and takes a card when the time is up, so one player who
 * walks away cannot hold a pod. The lab drafts against bots that never wait,
 * so the clock is **off unless switched on**, and the switch is per browser,
 * kept the way `./rating-switch.ts` keeps its own. A store that cannot keep it
 * reads as off: an unasked-for clock taking cards is worse than a lost setting.
 *
 * # What the time is
 *
 * A full pack is the hardest read and the last card is no read at all, so the
 * allowance follows the cards left: `PICK_CLOCK_BASE_SECONDS` plus
 * `PICK_CLOCK_SECONDS_PER_CARD` for each card in the pack. Fifteen cards get 80
 * seconds and one card gets 10.
 *
 * # What running out takes
 *
 * The card you selected, if you selected one; otherwise the first card in the
 * order the pack is drawn in, which is best rated first wherever the format
 * states a rating. Either way it goes through the same `onPick` a press does,
 * so the session, the link and the replay all see an ordinary pick, and seed
 * plus picks stays the whole record of the draft.
 *
 * The time source is a parameter, so a test moves a clock rather than waiting
 * on one.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { readStored, writeStored } from '../deck/local-store';

export const PICK_CLOCK_KEY = 'mtg.draft.clock';
export const PICK_CLOCK_BASE_SECONDS = 5;
export const PICK_CLOCK_SECONDS_PER_CARD = 5;
/** Below this many seconds left the countdown is drawn as a warning. */
export const PICK_CLOCK_WARNING_SECONDS = 10;
/** How often the countdown is redrawn. A second is the unit it shows. */
const TICK_MS = 250;

/** Only an explicit 'on' is on, including when the store throws. */
export function readPickClockEnabled(): boolean {
  return readStored(PICK_CLOCK_KEY) === 'on';
}

/** False means the setting will not survive a reload. */
export function writePickClockEnabled(enabled: boolean): boolean {
  return writeStored(PICK_CLOCK_KEY, enabled ? 'on' : 'off');
}

/** The seconds a pick from a pack of this size is allowed. */
export function pickAllowanceSeconds(packSize: number): number {
  return PICK_CLOCK_BASE_SECONDS + PICK_CLOCK_SECONDS_PER_CARD * Math.max(0, packSize);
}

/** Whole seconds left, never below zero, rounded up so 0 means time is up. */
export function secondsLeft(packSize: number, shownAt: number, now: number): number {
  const leftMs = pickAllowanceSeconds(packSize) * 1000 - (now - shownAt);
  return Math.max(0, Math.ceil(leftMs / 1000));
}

/** `1:05`, `0:09`. */
export function clockText(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${String(minutes)}:${rest < 10 ? '0' : ''}${String(rest)}`;
}

/** What a screen reader hears, which is the time and not the digits. */
export function clockLabel(seconds: number): string {
  return `Pick clock: ${String(seconds)} ${seconds === 1 ? 'second' : 'seconds'} left`;
}

export interface PickClockSwitch {
  readonly enabled: boolean;
  setEnabled(enabled: boolean): void;
}

export function usePickClockSwitch(): PickClockSwitch {
  const [enabled, setState] = useState<boolean>(readPickClockEnabled);
  const setEnabled = useCallback((next: boolean): void => {
    writePickClockEnabled(next);
    setState(next);
  }, []);
  return { enabled, setEnabled };
}

/**
 * The countdown for the pack identified by `packKey`, or `null` when the clock
 * is off.
 *
 * A new `packKey`, or switching the clock on, restarts it, and `onExpire` is called once per pack: the
 * pick it makes changes the key, and a key that has already expired is not
 * expired again if the pick somehow does not land.
 */
export function usePickClock(options: {
  readonly enabled: boolean;
  readonly packKey: string;
  readonly packSize: number;
  readonly onExpire: () => void;
  readonly now?: () => number;
}): number | null {
  const now = options.now ?? Date.now;
  const nowRef = useRef(now);
  nowRef.current = now;
  const expire = useRef(options.onExpire);
  expire.current = options.onExpire;
  // Switching the clock on restarts it, rather than starting it part-way
  // through a pack that was shown minutes ago and taking a card at once.
  const key = `${options.enabled ? 'on' : 'off'}/${options.packKey}`;
  const [shown, setShown] = useState<{ readonly key: string; readonly at: number }>(() => ({
    key,
    at: now(),
  }));
  const [, setTick] = useState(0);
  const expiredKey = useRef<string | null>(null);
  const started = shown.key === key ? shown.at : null;

  useEffect(() => {
    if (shown.key !== key) setShown({ key, at: nowRef.current() });
  }, [key, shown.key]);

  useEffect(() => {
    if (!options.enabled || started === null) return undefined;
    const timer = setInterval(() => {
      setTick((tick) => tick + 1);
      if (expiredKey.current === options.packKey) return;
      if (secondsLeft(options.packSize, started, nowRef.current()) > 0) return;
      expiredKey.current = options.packKey;
      expire.current();
    }, TICK_MS);
    return (): void => clearInterval(timer);
  }, [options.enabled, options.packKey, options.packSize, started]);

  if (!options.enabled) return null;
  return secondsLeft(options.packSize, started ?? now(), now());
}
