import type { Card, CardFilter, Color, Effect } from '@mtg/dsl';
import {
  cardManaValue,
  COLORS,
  effectsForActivatedAbility,
  isAttachingAbility,
  isLiteralAmount,
} from '@mtg/dsl';
import type { Action, AgentView, GameState, ObjectId, PlayerId } from '@mtg/kernel';
import { currentActivatedAbilityAt, getObject, landsControlledBy, tryObject } from '@mtg/kernel';
import type { GreedyBotConfig } from '../config';
import { printedCardValue } from '../evaluate';

type ScryAction = Extract<Action, { type: 'scry' | 'surveil' }>;
type SearchAction = Extract<Action, { type: 'searchLibrary' }>;
type CardFilterClause = CardFilter | NonNullable<CardFilter['anyOf']>[number];
export type SearchLibraryEffect = Extract<Effect, { kind: 'searchLibrary' }>;

const BASIC_LAND_COLOR: Readonly<Record<string, Color>> = {
  Plains: 'W',
  Island: 'U',
  Swamp: 'B',
  Mountain: 'R',
  Forest: 'G',
};

function cardTypesOf(card: Card): readonly Card['kind'][] {
  if (card.kind === 'creature' && card.artifact === true) return ['creature', 'artifact'];
  if (card.kind === 'land' && card.artifact === true) return ['land', 'artifact'];
  return [card.kind];
}

function cardMatchesFilterClause(card: Card, filter: CardFilterClause): boolean {
  const types = cardTypesOf(card);
  if (filter.cardTypes !== undefined && !filter.cardTypes.some((type) => types.includes(type))) return false;
  if (filter.excludeCardTypes !== undefined && filter.excludeCardTypes.some((type) => types.includes(type))) {
    return false;
  }
  if (filter.subtypes !== undefined && !filter.subtypes.some((subtype) => card.subtypes.includes(subtype))) {
    return false;
  }
  if (
    filter.supertypes !== undefined &&
    !filter.supertypes.some((supertype) => card.supertypes.includes(supertype))
  ) {
    return false;
  }
  if (filter.colors !== undefined && !filter.colors.some((color) => card.colors.includes(color)))
    return false;
  if (filter.colorless === true && card.colors.length !== 0) return false;
  if (filter.historic === true) {
    const historic =
      types.includes('artifact') || card.supertypes.includes('legendary') || card.subtypes.includes('Saga');
    if (!historic) return false;
  }
  if (
    filter.keywords !== undefined &&
    !filter.keywords.some(
      (keyword) =>
        card.keywords.some((printed) => printed === keyword) ||
        (card.keywordAbilities ?? []).some((ability) => ability.kind === keyword),
    )
  ) {
    return false;
  }
  if (filter.names !== undefined && !filter.names.includes(card.name)) return false;
  if (filter.manaValue !== undefined && cardManaValue(card) !== filter.manaValue) return false;
  if (filter.maxManaValue !== undefined && cardManaValue(card) > filter.maxManaValue) return false;
  if (filter.minManaValue !== undefined && cardManaValue(card) < filter.minManaValue) return false;
  if (filter.maxPower !== undefined && (card.kind !== 'creature' || card.power > filter.maxPower))
    return false;
  return true;
}

export function cardMatchesPrintedFilter(card: Card, filter: CardFilter): boolean {
  if (filter.anyOf !== undefined) {
    return filter.anyOf.some((alternative) => cardMatchesFilterClause(card, alternative));
  }
  return cardMatchesFilterClause(card, filter);
}

function searchFiltersOf(effect: SearchLibraryEffect): readonly CardFilter[] {
  if (effect.filter !== undefined) return [effect.filter];
  return (effect.filterQuotas ?? []).map((quota) => quota.filter);
}

/**
 * Visible-info check for whether `player`'s library could possibly yield a card
 * for `effect`. An empty library cannot match anything; if every card in the
 * library happens to be visible (e.g., a single-card revealed library), match
 * them directly; if any card is concealed, return `true` without peeking.
 */
export function libraryMayContainMatch(
  state: GameState,
  player: PlayerId,
  effect: SearchLibraryEffect,
): boolean {
  const library = state.players[player].library;
  if (library.length === 0) return false;
  const visible: Card[] = [];
  for (const oid of library) {
    const object = tryObject(state, oid);
    if (object === undefined) return true;
    visible.push(object.card);
  }
  const filters = searchFiltersOf(effect);
  return visible.some((card) => filters.some((filter) => cardMatchesPrintedFilter(card, filter)));
}

function putsOnBattlefield(destination: SearchLibraryEffect['destination']): boolean {
  if (destination === 'battlefield' || destination === 'battlefieldTapped') return true;
  return typeof destination === 'object' && destination.kind === 'oneAndRest';
}

function fetchableColorsOfClause(filter: CardFilterClause): readonly Color[] | null {
  const subtypeColors = (filter.subtypes ?? [])
    .map((subtype) => BASIC_LAND_COLOR[subtype])
    .filter((color): color is Color => color !== undefined);
  if (subtypeColors.length > 0) return [...new Set(subtypeColors)];
  if (filter.cardTypes?.includes('land')) return COLORS;
  return null;
}

function fetchableColorsOfFilter(filter: CardFilter): readonly Color[] | null {
  if (filter.anyOf !== undefined) {
    const colors = new Set<Color>();
    let foundLand = false;
    for (const alternative of filter.anyOf) {
      const part = fetchableColorsOfClause(alternative);
      if (part === null) continue;
      foundLand = true;
      for (const color of part) colors.add(color);
    }
    return foundLand ? [...colors] : null;
  }
  return fetchableColorsOfClause(filter);
}

function fetchableColorsOfSearch(effect: SearchLibraryEffect): readonly Color[] | null {
  const colors = new Set<Color>();
  let foundLand = false;
  for (const filter of searchFiltersOf(effect)) {
    const part = fetchableColorsOfFilter(filter);
    if (part === null) continue;
    foundLand = true;
    for (const color of part) colors.add(color);
  }
  return foundLand ? [...colors] : null;
}

/** True when `effect` searches the controller's library for land(s) to put onto the battlefield. */
export function isBattlefieldLandSearch(effect: SearchLibraryEffect): boolean {
  return (
    effect.searcher !== 'thatPermanentsController' &&
    putsOnBattlefield(effect.destination) &&
    fetchableColorsOfSearch(effect) !== null
  );
}

/** Baseline score for a generic `searchLibrary` effect, respecting visible empty/exhausted libraries. */
export function genericSearchLibraryScore(
  state: GameState,
  player: PlayerId,
  effect: SearchLibraryEffect,
  cardDrawValue: number,
): number {
  if (effect.searcher === 'thatPermanentsController') return 0;
  if (!libraryMayContainMatch(state, player, effect)) return 0;
  const count =
    effect.filterQuotas !== undefined
      ? effect.filterQuotas.reduce((sum, quota) => sum + quota.count, 0)
      : effect.count === undefined || !isLiteralAmount(effect.count)
        ? 1
        : effect.count;
  return count * cardDrawValue;
}

function battlefieldLandCount(effect: SearchLibraryEffect): number {
  if (effect.filterQuotas !== undefined) {
    return effect.filterQuotas.reduce(
      (sum, quota) => sum + (fetchableColorsOfFilter(quota.filter) !== null ? quota.count : 0),
      0,
    );
  }
  if (typeof effect.destination === 'object' && effect.destination.kind === 'oneAndRest') return 1;
  return effect.count === undefined || !isLiteralAmount(effect.count) ? 1 : effect.count;
}

function hasUncastableHandCard(state: GameState, player: PlayerId, lands: number): boolean {
  for (const oid of state.players[player].hand) {
    const card = getObject(state, oid).card;
    if (card.kind === 'land') continue;
    if (cardManaValue(card) > lands) return true;
  }
  return false;
}

/**
 * Visible-information value of searching for land(s) onto the battlefield
 * (e.g. Evolving Wilds, Terramorphic Expanse, Panoramas, slow/pain fetches,
 * Myriad Landscape, Krosan Verge).
 *
 * Distinguishes two things generic dig scoring misses:
 *  - whether any matching card can still be in the library (empty or fully
 *    revealed non-matching libraries score 0);
 *  - whether the sacrificed source already produces mana (cracking Evolving
 *    Wilds always upgrades a 0-mana land into a working colored land, while a
 *    Panorama that already taps for `{C}` is only worth cracking when it fixes
 *    a missing color or ramps net extra lands).
 */
export function battlefieldFetchValue(
  state: GameState,
  player: PlayerId,
  effect: SearchLibraryEffect,
  config: GreedyBotConfig,
  sourceOid?: ObjectId,
  sacrificesSelf = false,
): number {
  if (!isBattlefieldLandSearch(effect)) return 0;
  if (!libraryMayContainMatch(state, player, effect)) return 0;
  const fetchableColors = fetchableColorsOfSearch(effect);
  if (fetchableColors === null) return 0;

  const missing = missingColors(state, player);
  const missingNeed = fetchableColors.reduce((sum, color) => sum + missing[color], 0);
  const colorValue = missingNeed * config.land.colorNeedWeight * config.target.cardDrawValue;

  const sourceCard = sourceOid === undefined ? undefined : tryObject(state, sourceOid)?.card;
  const sacrificesLand = sacrificesSelf && sourceCard?.kind === 'land';
  const sourceProducesMana = sacrificesLand && sourceCard.producesMana.length > 0;
  const foundCount = battlefieldLandCount(effect);
  const netManaLands = sourceProducesMana ? Math.max(0, foundCount - 1) : foundCount;

  const manaLands = landsControlledBy(state, player).filter(
    (land) => land.card.kind === 'land' && land.card.producesMana.length > 0,
  ).length;
  const needsMoreLands =
    manaLands < config.land.saturationLands ||
    (config.land.keepDroppingForUncastables && hasUncastableHandCard(state, player, manaLands));

  let rampValue = 0;
  if (netManaLands > 0) {
    if (needsMoreLands) {
      rampValue = netManaLands * config.target.cardDrawValue;
    } else if (!sourceProducesMana) {
      // A non-mana land like Evolving Wilds sitting idle past saturation still
      // improves mana access and thins the deck when cracked for a basic land.
      rampValue = netManaLands * config.land.colorNeedWeight;
    }
  }
  return colorValue + rampValue;
}

function canonicalFilterKey(filter: CardFilter): string {
  const entries = Object.entries(filter)
    .filter(([, value]) => value !== undefined)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => [key, Array.isArray(value) ? [...value].sort() : value]);
  return JSON.stringify(entries);
}

function isBasicLandFilter(filter: CardFilter): boolean {
  return (
    filter.anyOf === undefined &&
    filter.supertypes?.includes('basic') === true &&
    filter.cardTypes?.includes('land') === true &&
    filter.subtypes === undefined &&
    filter.names === undefined
  );
}

function requiresBasicLand(filter: CardFilter): boolean {
  if (filter.anyOf !== undefined) return filter.anyOf.every((alt) => requiresBasicLand(alt));
  if (filter.supertypes?.includes('basic') !== true) return false;
  return (
    filter.cardTypes?.includes('land') === true ||
    (filter.subtypes ?? []).some((subtype) => BASIC_LAND_COLOR[subtype] !== undefined)
  );
}

export interface SearchExhaustionGuard {
  /** Filters out pure-search activations whose filter was already observed empty in our library. */
  filterView<TView extends AgentView>(view: TView): TView;
  /** Records when a resolved search on our own library leaves zero matching cards behind. */
  record(state: GameState, action: Action): void;
}

/**
 * Per-bot visible-info memory of library searches that left zero matching cards
 * in our own library (CR 701.19a). Cleared whenever our library grows (cards
 * put back into the library).
 */
export function createSearchExhaustionGuard(): SearchExhaustionGuard {
  const exhaustedAtLength = new Map<string, number>();
  let basicLandExhaustedAt: number | null = null;

  function syncLibrary(state: GameState, player: PlayerId): void {
    const length = state.players[player].library.length;
    for (const [key, recorded] of exhaustedAtLength) {
      if (length > recorded) exhaustedAtLength.delete(key);
    }
    if (basicLandExhaustedAt !== null && length > basicLandExhaustedAt) {
      basicLandExhaustedAt = null;
    }
  }

  function isFilterExhausted(filter: CardFilter): boolean {
    if (exhaustedAtLength.has(canonicalFilterKey(filter))) return true;
    return basicLandExhaustedAt !== null && requiresBasicLand(filter);
  }

  function isEffectExhausted(effect: SearchLibraryEffect): boolean {
    if (effect.searcher === 'thatPermanentsController') return false;
    const filters = searchFiltersOf(effect);
    return filters.length > 0 && filters.every((filter) => isFilterExhausted(filter));
  }

  function allows(state: GameState, option: Action): boolean {
    if (option.type !== 'activateAbility') return true;
    const ability = currentActivatedAbilityAt(state, option.oid, option.abilityIndex);
    if (ability === undefined || isAttachingAbility(ability)) return true;
    const effects = effectsForActivatedAbility(ability, option.mode ?? null).filter(
      (effect) => effect.kind !== 'shuffleLibrary',
    );
    if (effects.length === 0) return true;
    return !effects.every((effect) => effect.kind === 'searchLibrary' && isEffectExhausted(effect));
  }

  function filterView<TView extends AgentView>(view: TView): TView {
    if (view.decision.kind !== 'priority') return view;
    syncLibrary(view.state, view.player);
    if (exhaustedAtLength.size === 0 && basicLandExhaustedAt === null) return view;
    if (view.decision.options.every((option) => allows(view.state, option))) return view;
    const options = view.decision.options.filter((option) => allows(view.state, option));
    if (options.length === 0) return view;
    return {
      ...view,
      decision: {
        ...view.decision,
        options,
      },
    };
  }

  function record(state: GameState, action: Action): void {
    if (action.type !== 'searchLibrary') return;
    const pending = state.pendingSearch;
    if (pending === undefined || pending.player !== action.player || pending.libraryOwner !== action.player) {
      return;
    }
    const filter = pending.filter ?? pending.activeFilterQuota?.filter;
    if (filter === undefined) return;
    const currentLength = state.players[action.player].library.length;
    let remainingLength: number | null = null;
    if (pending.cards.length === 0) {
      remainingLength = currentLength;
    } else if (
      pending.cards.length === 1 &&
      action.found !== null &&
      pending.cards[0] === action.found &&
      pending.destination !== 'libraryTop'
    ) {
      remainingLength = Math.max(0, currentLength - 1);
    }
    if (remainingLength === null) return;
    exhaustedAtLength.set(canonicalFilterKey(filter), remainingLength);
    if (isBasicLandFilter(filter)) basicLandExhaustedAt = remainingLength;
  }

  return { filterView, record };
}

function missingColors(state: GameState, player: PlayerId): Readonly<Record<Color, number>> {
  const produced = availableColors(state, player);
  const missing: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  for (const oid of state.players[player].hand) {
    const card = getObject(state, oid).card;
    if (card.kind === 'land') continue;
    for (const color of COLORS) {
      if (card.manaCost[color] > 0 && !produced.has(color)) missing[color] += card.manaCost[color];
    }
  }
  return missing;
}

function availableColors(state: GameState, player: PlayerId): ReadonlySet<Color> {
  const produced = new Set<Color>();
  const lands = [
    ...landsControlledBy(state, player).map((land) => land.card),
    ...state.players[player].hand.map((oid) => getObject(state, oid).card),
  ];
  for (const card of lands) {
    if (card.kind !== 'land') continue;
    for (const color of card.producesMana) if (color !== 'C') produced.add(color);
  }
  return produced;
}

function cardChoiceValue(state: GameState, player: PlayerId, card: Card, config: GreedyBotConfig): number {
  if (card.kind !== 'land') {
    const produced = availableColors(state, player);
    const unsupported = COLORS.reduce(
      (count, color) => count + (produced.has(color) ? 0 : card.manaCost[color]),
      0,
    );
    return unsupported === 0 ? printedCardValue(config.cast, card) : 0;
  }

  const missing = missingColors(state, player);
  const need = card.producesMana.reduce((sum, color) => sum + (color === 'C' ? 0 : missing[color]), 0);
  const handLands = state.players[player].hand.filter(
    (oid) => getObject(state, oid).card.kind === 'land',
  ).length;
  const landCount = landsControlledBy(state, player).length + handLands;
  const curveNeed = Math.max(0, config.land.saturationLands - landCount);
  return config.land.colorNeedWeight * (need + curveNeed);
}

function tieBreak(left: ObjectId, right: ObjectId): number {
  return left.localeCompare(right);
}

/** Choose the highest-value card among the options shown by a scry decision. */
export function chooseScry(view: AgentView, config: GreedyBotConfig): ScryAction {
  const options = [...view.decision.options].filter(
    (action): action is ScryAction => action.type === 'scry' || action.type === 'surveil',
  );
  const drawBaseline = config.cast.spellBaseValue;
  const utility = (action: ScryAction): number =>
    action.top.reduce(
      (sum, oid, index) =>
        sum +
        (cardChoiceValue(view.state, view.player, getObject(view.state, oid).card, config) - drawBaseline) /
          (index + 1),
      0,
    );
  const chosen = options.reduce<ScryAction | null>((best, action) => {
    const value = utility(action);
    const bestValue = best === null ? Number.NEGATIVE_INFINITY : utility(best);
    if (best === null || value > bestValue) return action;
    if (value < bestValue) return best;
    return JSON.stringify(
      action.top.concat(action.type === 'scry' ? action.bottom : action.graveyard),
    ).localeCompare(JSON.stringify(best.top.concat(best.type === 'scry' ? best.bottom : best.graveyard))) < 0
      ? action
      : best;
  }, null);
  if (chosen === null) throw new Error('greedy bot: scry offered no legal option');
  return chosen;
}

/** Choose the highest-value card among the cards currently offered by a tutor. */
export function chooseSearchLibrary(view: AgentView, config: GreedyBotConfig): SearchAction {
  const options = view.decision.options.filter(
    (action) => action.type === 'searchLibrary' && action.found !== null,
  ) as SearchAction[];
  const chosen = options.reduce<SearchAction | null>((best, action) => {
    const card = getObject(view.state, action.found!).card;
    if (best === null) return action;
    const value = cardChoiceValue(view.state, view.player, card, config);
    const bestValue = cardChoiceValue(
      view.state,
      view.player,
      getObject(view.state, best.found!).card,
      config,
    );
    return value > bestValue || (value === bestValue && tieBreak(action.found!, best.found!) < 0)
      ? action
      : best;
  }, null);
  const accept = view.decision.options.find(
    (action): action is SearchAction => action.type === 'searchLibrary' && action.answer === 'accept',
  );
  const fallback = accept ?? view.decision.options[0];
  if (chosen !== null) return chosen;
  if (fallback === undefined) throw new Error('greedy bot: search offered no legal option');
  return fallback as SearchAction;
}
