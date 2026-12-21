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
  freeCastFromHandPermissionApplies,
  getObject,
  hasLandStation,
  hasSubtype,
  landsControlledBy,
  producibleColors,
} from '@mtg/kernel';
import type { LandPolicyConfig } from '../config';
import { controlledColorCounts, momirLandPlayScore, momirTargetLands, shouldClimbPastTarget } from './momir';

type PlayLandAction = Extract<Action, { type: 'playLand' }>;
type LandCard = Extract<Card, { kind: 'land' }>;

/** The player's commander when it is sitting in the command zone, plus its current tax. */
function commandZoneCommander(
  state: GameState,
  player: PlayerId,
): { readonly card: Card; readonly tax: number } | null {
  const commander = state.commander;
  if (commander === undefined) return null;
  const obj = getObject(state, commander.cards[player]);
  if (obj.zone !== 'command') return null;
  return { card: obj.card, tax: 2 * commander.casts[player] };
}

/** Colored pips in hand (and command zone) that the lands already in play cannot produce. */
function missingPips(state: GameState, player: PlayerId): Readonly<Record<Color, number>> {
  const producible = new Set<Color>();
  for (const land of landsControlledBy(state, player)) {
    if (land.card.kind !== 'land') continue;
    for (const color of land.card.producesMana) {
      if (color !== 'C') producible.add(color);
    }
  }
  const missing: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  const addCardPips = (card: Card): void => {
    if (card.kind === 'land') return;
    for (const color of COLORS) {
      if (card.manaCost[color] > 0 && !producible.has(color)) missing[color] += card.manaCost[color];
    }
  };
  for (const oid of state.players[player].hand) {
    addCardPips(getObject(state, oid).card);
  }
  const cmd = commandZoneCommander(state, player);
  if (cmd !== null) addCardPips(cmd.card);
  return missing;
}

/** True when something in hand (or the command zone) still costs more than the lands we control. */
function hasUncastableCard(state: GameState, player: PlayerId, lands: number): boolean {
  for (const oid of state.players[player].hand) {
    const card = getObject(state, oid).card;
    if (card.kind === 'land') continue;
    if (cardManaValue(card) > lands) return true;
  }
  const cmd = commandZoneCommander(state, player);
  if (cmd !== null && cmd.card.kind !== 'land' && cardManaValue(cmd.card) + cmd.tax > lands) {
    return true;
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
  if (entry.kind === 'entersTappedUnlessCondition') {
    const cond = entry.condition;
    if (cond.kind === 'opponentsAtLeast') return state.players.length - 1 < cond.count;
    if (cond.kind === 'anyPlayerLifeAtMost') return !state.players.some((seat) => seat.life <= cond.life);
    if (cond.kind === 'controlsPlaneswalker') {
      return !state.battlefield.some(
        (candidate) =>
          getObject(state, candidate).controller === player &&
          getObject(state, candidate).card.kind === 'planeswalker',
      );
    }
    return false;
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
  const addSpell = (card: Card, extraCost: number): boolean => {
    if (card.kind === 'land') return false;
    if (COLORS.some((color) => card.manaCost[color] > 0 && !colors.has(color))) return false;
    const cost = manaValue(card.manaCost) + extraCost;
    if (cost > mana) return false;
    if (card.manaCost.hasX) return true;
    for (let spend = mana; spend >= cost; spend -= 1) {
      if (reachable[spend - cost]) reachable[spend] = true;
    }
    return false;
  };
  for (const oid of state.players[player].hand) {
    if (addSpell(getObject(state, oid).card, 0)) return mana;
  }
  const cmd = commandZoneCommander(state, player);
  if (cmd !== null && addSpell(cmd.card, cmd.tax)) return mana;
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
 * Maximum mana the hand can spend this turn given `mana` total mana and exact
 * per-color source counts (`sourceCounts`), so multi-pip spells like `{1}{B}{B}`
 * are only counted when at least two black sources are available.
 */
function spendableManaWithCounts(
  state: GameState,
  player: PlayerId,
  mana: number,
  sourceCounts: Readonly<Record<Color, number>>,
): number {
  const reachable = Array.from({ length: mana + 1 }, (_, spend) => spend === 0);
  const addSpell = (card: Card, extraCost: number): boolean => {
    if (card.kind === 'land') return false;
    if (COLORS.some((color) => card.manaCost[color] > sourceCounts[color])) return false;
    const cost = manaValue(card.manaCost) + extraCost;
    if (cost > mana) return false;
    if (card.manaCost.hasX) return true;
    for (let spend = mana; spend >= cost; spend -= 1) {
      if (reachable[spend - cost]) reachable[spend] = true;
    }
    return false;
  };
  for (const oid of state.players[player].hand) {
    if (addSpell(getObject(state, oid).card, 0)) return mana;
  }
  const cmd = commandZoneCommander(state, player);
  if (cmd !== null && addSpell(cmd.card, cmd.tax)) return mana;
  return reachable.lastIndexOf(true);
}

/**
 * Battle Box / land-station land drop selector.
 *
 * Playing from the outside-the-game land station costs no card from hand, so we
 * always take a land drop while any land remains in the station. Selection
 * balances three Battle Box priorities:
 *   1. Fixing stranded colored pips in hand (including multi-pip costs like {W}{W}
 *      that exceed current controlled sources, weighted higher for nearer-curve spells).
 *   2. Tempo: playing an untapped basic when +1 untapped mana lets the hand spend
 *      more mana this turn, versus banking a tapped allied dual when tempo is free.
 *   3. Broad 5-color coverage so future topdecks from the shared box stay castable.
 */
function chooseLandStationDrop(
  state: GameState,
  player: PlayerId,
  options: readonly PlayLandAction[],
  config: LandPolicyConfig,
): PlayLandAction {
  const lands = landsControlledBy(state, player);
  const landCount = lands.length;
  const sourceCounts: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  const untappedCounts: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  for (const land of lands) {
    if (land.card.kind !== 'land') continue;
    for (const color of land.card.producesMana) {
      if (color === 'C') continue;
      sourceCounts[color] += 1;
      if (!land.tapped) untappedCounts[color] += 1;
    }
  }
  const currentMana = availableMana(state, player);
  const baselineSpend = spendableManaWithCounts(state, player, currentMana, untappedCounts);

  // Stranded pip need per color: both 0-source colors and multi-pip deficits
  // (e.g. needing {B}{B} while controlling only one black source), weighted by
  // how soon the spell can be cast.
  const strandedNeed: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  const totalHandPips: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  const addCardNeed = (card: Card): void => {
    if (card.kind === 'land') return;
    const mv = cardManaValue(card);
    const urgency = mv <= landCount + 1 ? 2.5 : mv <= landCount + 2 ? 1.6 : 1.0;
    for (const color of COLORS) {
      const pips = card.manaCost[color];
      if (pips <= 0) continue;
      totalHandPips[color] += pips;
      const deficit = pips - sourceCounts[color];
      if (deficit > 0) {
        const firstSourceBoost = sourceCounts[color] === 0 ? 1.5 : 1.0;
        strandedNeed[color] += deficit * urgency * firstSourceBoost;
      }
    }
  };
  for (const oid of state.players[player].hand) {
    addCardNeed(getObject(state, oid).card);
  }
  const cmd = commandZoneCommander(state, player);
  if (cmd !== null) addCardNeed(cmd.card);

  const weight = Math.max(1, config.colorNeedWeight);
  let best = options[0]!;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const option of options) {
    const obj = getObject(state, option.oid);
    if (obj.card.kind !== 'land') continue;
    const land = obj.card;
    const tapped = entersTappedNow(state, player, land, option.oid);
    let spendsNow = false;
    if (!tapped) {
      const nextCounts = { ...untappedCounts };
      for (const color of land.producesMana) {
        if (color !== 'C') nextCounts[color] += 1;
      }
      spendsNow = spendableManaWithCounts(state, player, currentMana + 1, nextCounts) > baselineSpend;
    }

    let colorScore = 0;
    let newColors = 0;
    for (const color of land.producesMana) {
      if (color === 'C') continue;
      colorScore += strandedNeed[color] * weight;
      colorScore += totalHandPips[color] * 0.25;
      if (sourceCounts[color] === 0) {
        newColors += 1;
        colorScore += 1.25;
      } else {
        colorScore += 0.35 / (sourceCounts[color] + 1);
      }
    }

    // Tempo vs dual-sequencing:
    // - If an untapped land lets us spend more mana RIGHT NOW, reward it strongly.
    // - Otherwise, prefer spending a tapped dual now so untapped basics stay banked
    //   for turns where the extra mana unlocks a cast.
    const tempoScore = spendsNow
      ? 4.0 * weight
      : tapped
        ? (1.2 + (newColors >= 2 ? 0.6 : 0)) * (weight / 2)
        : 0;
    const stationBonus = obj.zone === 'landStation' ? 0.05 : 0;
    const score = colorScore + tempoScore + stationBonus;
    if (score > bestScore) {
      bestScore = score;
      best = option;
    }
  }
  return best;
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
  const handSize = state.players[player].hand.length;
  const overflowing = handSize > state.config.maximumHandSize;

  if (state.momir !== undefined) {
    const target = momirTargetLands(state.momir.pool);
    const jhoiraTarget = state.momir.jhoiraPool === undefined ? target : Math.min(9, target + 3);
    const shouldPlay =
      lands < target ||
      overflowing ||
      (handSize >= 2 && (lands < jhoiraTarget || shouldClimbPastTarget(state.momir.pool, lands)));
    if (!shouldPlay) return null;

    const colorCounts = controlledColorCounts(state, player);
    let best = first;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (const option of options) {
      const card = getObject(state, option.oid).card;
      if (card.kind !== 'land') continue;
      const score = momirLandPlayScore(colorCounts, card);
      if (score > bestScore) {
        bestScore = score;
        best = option;
      }
    }
    return best;
  }

  if (hasLandStation(state)) {
    const hasStationOption = options.some((option) => getObject(state, option.oid).zone === 'landStation');
    if (hasStationOption) return chooseLandStationDrop(state, player, options, config);
  }

  const freeFromHand = freeCastFromHandPermissionApplies(state, player);
  const saturationLands =
    state.commander !== undefined
      ? Math.max(config.saturationLands, 8)
      : freeFromHand
        ? Math.min(config.saturationLands, 3)
        : config.saturationLands;
  const below = lands < saturationLands;
  const climbing =
    !freeFromHand && config.keepDroppingForUncastables && hasUncastableCard(state, player, lands);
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
