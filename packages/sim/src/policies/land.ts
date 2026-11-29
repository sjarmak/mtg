/**
 * Land-drop policy.
 *
 * Two questions: should we spend the turn's land drop at all, and which land.
 * The first is a curve question (keep making drops while anything in hand is
 * still out of reach); the second is a color-screw question (play the land
 * that unlocks the most uncastable pips in hand). With `sequenceTappedLands`
 * on, a tie on the second is broken by tempo: a land that enters tapped costs
 * nothing on a turn the hand could not have spent its mana anyway.
 */
import type { Card, Color } from '@mtg/dsl';
import { cardManaValue, COLORS, manaValue } from '@mtg/dsl';
import type { Action, GameState, PlayerId } from '@mtg/kernel';
import {
  availableMana,
  conditionHolds,
  derivedCharacteristics,
  getObject,
  hasSubtype,
  landsControlledBy,
  producibleColors,
} from '@mtg/kernel';
import type { LandPolicyConfig } from '../config';

type PlayLandAction = Extract<Action, { type: 'playLand' }>;
type LandCard = Extract<Card, { kind: 'land' }>;

/** Colored pips in hand that the lands already in play cannot produce. */
function missingPips(state: GameState, player: PlayerId): Readonly<Record<Color, number>> {
  const producible = new Set<Color>();
  for (const land of landsControlledBy(state, player)) {
    if (land.card.kind !== 'land') continue;
    for (const color of land.card.producesMana) {
      if (color !== 'C') producible.add(color);
    }
  }
  const missing: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  for (const oid of state.players[player].hand) {
    const card = getObject(state, oid).card;
    if (card.kind === 'land') continue;
    for (const color of COLORS) {
      if (card.manaCost[color] > 0 && !producible.has(color)) missing[color] += card.manaCost[color];
    }
  }
  return missing;
}

/** True when something in hand still costs more than the lands we control. */
function hasUncastableCard(state: GameState, player: PlayerId, lands: number): boolean {
  for (const oid of state.players[player].hand) {
    const card = getObject(state, oid).card;
    if (card.kind === 'land') continue;
    if (cardManaValue(card) > lands) return true;
  }
  return false;
}

/**
 * True when this land, played now, enters tapped. A shockland reads as
 * untapped, because the greedy entry policy pays its life whenever that is
 * legal (`rtr-shockland-policy.test.ts`).
 */
function entersTappedNow(
  state: GameState,
  player: PlayerId,
  land: LandCard,
  oid: PlayLandAction['oid'],
): boolean {
  const entry = land.entryReplacement;
  if (entry === undefined) return false;
  if (entry.kind === 'entersTapped') return true;
  if (entry.kind === 'entersTappedUnless') {
    return !conditionHolds(
      { state, battlefield: state.battlefield, map: derivedCharacteristics(state) },
      entry.condition,
      oid,
      player,
    );
  }
  if (entry.kind !== 'entersTappedUnlessControlsLandSubtype') return false;
  return !landsControlledBy(state, player).some((controlled) =>
    entry.landTypes.some((type) => hasSubtype(state, controlled.oid, type)),
  );
}

/**
 * The most mana the hand's spells could spend together this turn, out of
 * `mana`, counting a spell only when every color it needs is in `colors`.
 *
 * Read from the hand, not from the kernel's cast options, because those list
 * only what the mana already in play pays for: the question here is what one
 * more mana would add. An X spell spends whatever is left.
 */
function spendableMana(state: GameState, player: PlayerId, mana: number, colors: ReadonlySet<Color>): number {
  const reachable = Array.from({ length: mana + 1 }, (_, spend) => spend === 0);
  for (const oid of state.players[player].hand) {
    const card = getObject(state, oid).card;
    if (card.kind === 'land') continue;
    if (COLORS.some((color) => card.manaCost[color] > 0 && !colors.has(color))) continue;
    const cost = manaValue(card.manaCost);
    if (cost > mana) continue;
    if (card.manaCost.hasX) return mana;
    for (let spend = mana; spend >= cost; spend -= 1) {
      if (reachable[spend - cost]) reachable[spend] = true;
    }
  }
  return reachable.lastIndexOf(true);
}

/** True when playing this untapped land lets the hand spend more mana this turn. */
function extraManaSpends(state: GameState, player: PlayerId, land: LandCard): boolean {
  const mana = availableMana(state, player);
  const colors = new Set(producibleColors(state, player));
  const without = spendableMana(state, player, mana, colors);
  for (const color of land.producesMana) {
    if (color !== 'C') colors.add(color);
  }
  return spendableMana(state, player, mana + 1, colors) > without;
}

/**
 * Picks the land drop to make, or `null` to skip it.
 *
 * Skipping matters: at saturation, holding a land keeps a card in hand rather
 * than converting it into a dead permanent, and the discard policy will pitch
 * it if the hand overflows.
 */
export function chooseLandDrop(
  state: GameState,
  player: PlayerId,
  options: readonly PlayLandAction[],
  config: LandPolicyConfig,
): PlayLandAction | null {
  const first = options[0];
  if (first === undefined) return null;

  const lands = landsControlledBy(state, player).length;
  const below = lands < config.saturationLands;
  const climbing = config.keepDroppingForUncastables && hasUncastableCard(state, player, lands);
  const overflowing = state.players[player].hand.length > state.config.maximumHandSize;
  if (!below && !climbing && !overflowing) return null;

  const missing = missingPips(state, player);
  let best = first;
  let bestScore = Number.NEGATIVE_INFINITY;
  const tied: { readonly option: PlayLandAction; readonly land: LandCard }[] = [];
  for (const option of options) {
    const card = getObject(state, option.oid).card;
    if (card.kind !== 'land') continue;
    let score = 0;
    for (const color of card.producesMana) {
      if (color !== 'C') score += missing[color] * config.colorNeedWeight;
    }
    if (score > bestScore) {
      bestScore = score;
      best = option;
      tied.length = 0;
    }
    if (score === bestScore) tied.push({ option, land: card });
  }
  if (config.sequenceTappedLands !== true) return best;

  const tapped = tied.find(({ land, option }) => entersTappedNow(state, player, land, option.oid));
  const untapped = tied.find(({ land, option }) => !entersTappedNow(state, player, land, option.oid));
  if (tapped === undefined || untapped === undefined) return best;
  return extraManaSpends(state, player, untapped.land) ? untapped.option : tapped.option;
}
