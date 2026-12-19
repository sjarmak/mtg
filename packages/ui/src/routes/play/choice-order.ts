/**
 * Smart ordering for non-target choice lists (creature types, colors, basic land
 * types) so what is relevant to the player's board and deck rises to the top.
 *
 * Ordering rule:
 *   1. In play (types/colors on permanents the deciding player controls)
 *   2. In your deck (types/colors on the deciding player's other cards)
 *   3. Remaining options in alphabetical order
 *
 * Every returned `PlayChoice` keeps its original `index` into `decision.options`
 * so the legal-move rail contract is preserved verbatim.
 */
import type { Color } from '@mtg/dsl';
import { BASIC_LAND_COLOR, CREATURE_TYPES } from '@mtg/dsl';
import type { GameState, PlayerId } from '@mtg/kernel';
import {
  characteristicsOf,
  controllerOf,
  copiableValuesOf,
  isCreatureObject,
  lookupObject,
} from '@mtg/kernel';
import type { ObjectView, TableView } from '@mtg/engine';
import type { PlayChoice, PromptSearch } from './prompt';

const CREATURE_TYPE_SET: ReadonlySet<string> = new Set(CREATURE_TYPES);
const CREATURE_TYPE_BY_LOWER: ReadonlyMap<string, string> = new Map(
  CREATURE_TYPES.map((type) => [type.toLocaleLowerCase(), type]),
);

const BASIC_LAND_NAMES = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'] as const;
const BASIC_LAND_BY_LOWER: ReadonlyMap<string, string> = new Map(
  BASIC_LAND_NAMES.map((name) => [name.toLocaleLowerCase(), name]),
);

const COLOR_NAME_TO_CODE: ReadonlyMap<string, Color> = new Map([
  ['white', 'W'],
  ['blue', 'U'],
  ['black', 'B'],
  ['red', 'R'],
  ['green', 'G'],
  ['w', 'W'],
  ['u', 'U'],
  ['b', 'B'],
  ['r', 'R'],
  ['g', 'G'],
]);

function compareAlpha(left: string, right: string): number {
  return left.localeCompare(right, 'en-US');
}

function ownedNonBattlefieldOids(state: GameState, player: PlayerId): readonly string[] {
  const seat = state.players[player];
  const oids: string[] = [...seat.hand, ...seat.library, ...seat.graveyard];
  for (const oid of state.exile) {
    if (lookupObject(state.objects, oid)?.owner === player) oids.push(oid);
  }
  const commanderOid = state.commander?.cards[player];
  if (commanderOid !== undefined && lookupObject(state.objects, commanderOid)?.zone === 'command') {
    oids.push(commanderOid);
  }
  return oids;
}

/** Creature types on permanents the player controls in play, and on their other cards in deck. */
export function collectDslCreatureTypes(
  state: GameState,
  player: PlayerId,
): { readonly inPlay: ReadonlySet<string>; readonly inDeck: ReadonlySet<string> } {
  const inPlay = new Set<string>();
  for (const oid of state.battlefield) {
    if (controllerOf(state, oid) !== player || !isCreatureObject(state, oid)) continue;
    const derived = characteristicsOf(state, oid).subtypes;
    // Changeling / "all creature types" effects populate every CR 205.3m type; use explicit
    // copiable subtypes (e.g. Shapeshifter) so one changeling does not flood "In play".
    const source = derived.length >= CREATURE_TYPES.length ? copiableValuesOf(state, oid).subtypes : derived;
    for (const subtype of source) {
      if (CREATURE_TYPE_SET.has(subtype)) inPlay.add(subtype);
    }
  }
  const inDeck = new Set<string>();
  for (const oid of ownedNonBattlefieldOids(state, player)) {
    const object = lookupObject(state.objects, oid);
    if (object === undefined) continue;
    for (const subtype of object.card.subtypes) {
      if (CREATURE_TYPE_SET.has(subtype) && !inPlay.has(subtype)) inDeck.add(subtype);
    }
  }
  return { inPlay, inDeck };
}

/** Colors on permanents the player controls in play, in their hand, and across their deck. */
export function collectDslColors(
  state: GameState,
  player: PlayerId,
): {
  readonly inPlay: ReadonlySet<Color>;
  readonly inHand: ReadonlySet<Color>;
  readonly inDeck: ReadonlySet<Color>;
} {
  const inPlay = new Set<Color>();
  for (const oid of state.battlefield) {
    if (controllerOf(state, oid) !== player) continue;
    for (const color of characteristicsOf(state, oid).colors) inPlay.add(color);
    const object = lookupObject(state.objects, oid);
    if (object?.card.kind === 'land' && object.card.basicLandType !== undefined) {
      inPlay.add(BASIC_LAND_COLOR[object.card.basicLandType]);
    }
  }
  const inHand = new Set<Color>();
  for (const oid of state.players[player].hand) {
    const card = lookupObject(state.objects, oid)?.card;
    if (card === undefined) continue;
    for (const color of card.colors) inHand.add(color);
    if (card.kind === 'land' && card.basicLandType !== undefined) {
      inHand.add(BASIC_LAND_COLOR[card.basicLandType]);
    }
  }
  const inDeck = new Set<Color>();
  for (const oid of ownedNonBattlefieldOids(state, player)) {
    const card = lookupObject(state.objects, oid)?.card;
    if (card === undefined) continue;
    for (const color of card.colors) inDeck.add(color);
    if (card.kind === 'land' && card.basicLandType !== undefined) {
      inDeck.add(BASIC_LAND_COLOR[card.basicLandType]);
    }
  }
  return { inPlay, inHand, inDeck };
}

export interface TaggedCreatureTypeChoice {
  readonly choice: PlayChoice;
  readonly creatureType: string;
}

/**
 * Partitions creature-type choices into `In play`, `In your deck`, and
 * `All creature types` (alphabetical within each group).
 */
export function orderCreatureTypeChoices(
  items: readonly TaggedCreatureTypeChoice[],
  inPlay: ReadonlySet<string>,
  inDeck: ReadonlySet<string>,
): readonly PlayChoice[] {
  const playBucket: TaggedCreatureTypeChoice[] = [];
  const deckBucket: TaggedCreatureTypeChoice[] = [];
  const restBucket: TaggedCreatureTypeChoice[] = [];
  for (const item of items) {
    if (inPlay.has(item.creatureType)) playBucket.push(item);
    else if (inDeck.has(item.creatureType)) deckBucket.push(item);
    else restBucket.push(item);
  }
  const byType = (left: TaggedCreatureTypeChoice, right: TaggedCreatureTypeChoice): number =>
    compareAlpha(left.creatureType, right.creatureType);
  playBucket.sort(byType);
  deckBucket.sort(byType);
  restBucket.sort(byType);
  return [
    ...playBucket.map(({ choice }) => ({ ...choice, section: 'In play' })),
    ...deckBucket.map(({ choice }) => ({ ...choice, section: 'In your deck' })),
    ...restBucket.map(({ choice }) => ({ ...choice, section: 'All creature types' })),
  ];
}

export interface TaggedColorPairChoice {
  readonly choice: PlayChoice;
  readonly colors: readonly [Color, Color];
}

export function orderEntryColorChoices(
  items: readonly TaggedColorPairChoice[],
  inPlay: ReadonlySet<Color>,
  inDeck: ReadonlySet<Color>,
): readonly PlayChoice[] {
  const playBucket: { readonly item: TaggedColorPairChoice; readonly hits: number }[] = [];
  const deckBucket: { readonly item: TaggedColorPairChoice; readonly hits: number }[] = [];
  const restBucket: TaggedColorPairChoice[] = [];
  for (const item of items) {
    const playHits = (inPlay.has(item.colors[0]) ? 1 : 0) + (inPlay.has(item.colors[1]) ? 1 : 0);
    if (playHits > 0) {
      playBucket.push({ item, hits: playHits });
      continue;
    }
    const deckHits = (inDeck.has(item.colors[0]) ? 1 : 0) + (inDeck.has(item.colors[1]) ? 1 : 0);
    if (deckHits > 0) {
      deckBucket.push({ item, hits: deckHits });
      continue;
    }
    restBucket.push(item);
  }
  const byHitsThenLabel = (
    left: { readonly item: TaggedColorPairChoice; readonly hits: number },
    right: { readonly item: TaggedColorPairChoice; readonly hits: number },
  ): number => right.hits - left.hits || compareAlpha(left.item.choice.label, right.item.choice.label);
  playBucket.sort(byHitsThenLabel);
  deckBucket.sort(byHitsThenLabel);
  restBucket.sort((left, right) => compareAlpha(left.choice.label, right.choice.label));
  return [
    ...playBucket.map(({ item }) => ({ ...item.choice, section: 'In play' })),
    ...deckBucket.map(({ item }) => ({ ...item.choice, section: 'In your deck' })),
    ...restBucket.map(({ choice }) => ({ ...choice, section: 'Other colors' })),
  ];
}

export function orderManaColorChoices(
  items: readonly { readonly choice: PlayChoice; readonly color: Color | 'C' }[],
  state: GameState,
  player: PlayerId,
): readonly PlayChoice[] {
  const { inPlay, inHand, inDeck } = collectDslColors(state, player);
  const rank = (color: Color | 'C'): number =>
    color === 'C' ? 2 : inPlay.has(color) || inHand.has(color) ? 0 : inDeck.has(color) ? 1 : 2;
  return [...items].sort((left, right) => rank(left.color) - rank(right.color)).map(({ choice }) => choice);
}

/**
 * Visible card names for free-text card-name prompts (battlefield first, then
 * graveyards, exile, and the deciding player's own hand — never hidden libraries
 * or the opponent's hand).
 */
export function visibleCardNameSuggestions(state: GameState, player: PlayerId): readonly string[] {
  const onBoard = new Set<string>();
  for (const oid of state.battlefield) {
    const object = lookupObject(state.objects, oid);
    if (object !== undefined && !object.token) onBoard.add(object.card.name);
  }
  const other = new Set<string>();
  const addVisible = (oid: string): void => {
    const object = lookupObject(state.objects, oid);
    if (object === undefined || object.token) return;
    if (!onBoard.has(object.card.name)) other.add(object.card.name);
  };
  for (const oid of state.players[player].hand) addVisible(oid);
  for (const seat of state.players) {
    for (const oid of seat.graveyard) addVisible(oid);
  }
  for (const oid of state.exile) addVisible(oid);
  return [...[...onBoard].sort(compareAlpha), ...[...other].sort(compareAlpha)];
}

function subtypesFromTypeLine(typeLine: string): readonly string[] {
  const dash = typeLine.indexOf('—');
  const split = dash >= 0 ? typeLine.slice(dash + 1) : typeLine.split(' - ')[1];
  if (split === undefined) return [];
  return split
    .split(/\s+/u)
    .map((word) => word.trim())
    .filter((word) => word.length > 0);
}

function extractCreatureTypeLabel(label: string): string | null {
  const stripped = label
    .trim()
    .replace(/^choose\s+(?:creature\s+type\s+)?/iu, '')
    .trim();
  return CREATURE_TYPE_BY_LOWER.get(stripped.toLocaleLowerCase()) ?? null;
}

function extractBasicLandLabel(label: string): string | null {
  const stripped = label
    .trim()
    .replace(/^choose\s+(?:basic\s+land\s+type\s+)?/iu, '')
    .trim();
  return BASIC_LAND_BY_LOWER.get(stripped.toLocaleLowerCase()) ?? null;
}

function extractColorLabel(label: string): Color | null {
  const stripped = label
    .trim()
    .replace(/^choose\s+(?:color\s+)?/iu, '')
    .replace(/^\{([WUBRG])\}$/iu, '$1')
    .trim();
  return COLOR_NAME_TO_CODE.get(stripped.toLocaleLowerCase()) ?? null;
}

function backendObjectsOf(
  view: TableView,
  viewer: number,
): { readonly inPlay: readonly ObjectView[]; readonly inZones: readonly ObjectView[] } {
  const seat = view.seats[viewer];
  if (seat === undefined) return { inPlay: [], inZones: [] };
  return {
    inPlay: seat.battlefield,
    inZones: [...(seat.hand ?? []), ...seat.graveyard, ...seat.exile, ...(seat.commandZone ?? [])],
  };
}

/**
 * Reorders Forge / backend flat choice lists when they represent creature types,
 * basic land types, or colors, and attaches a search descriptor for long lists.
 */
export function orderBackendChoices(
  choices: readonly PlayChoice[],
  view: TableView,
  viewer: number,
): { readonly choices: readonly PlayChoice[]; readonly searchable: PromptSearch | null } {
  const selectable = choices.filter((choice) => choice.kind === 'other' && choice.oids.length === 0);
  const auxiliary = choices.filter((choice) => choice.kind !== 'other' || choice.oids.length > 0);
  if (selectable.length === 0) return { choices, searchable: null };

  // 1. Creature type list (e.g. Adaptive Automaton, Cavern of Souls, Coat of Arms)
  if (selectable.length >= 20) {
    const matched: TaggedCreatureTypeChoice[] = [];
    const unmatched: PlayChoice[] = [];
    for (const choice of selectable) {
      const creatureType = extractCreatureTypeLabel(choice.label);
      if (creatureType !== null) matched.push({ choice, creatureType });
      else unmatched.push(choice);
    }
    if (matched.length / selectable.length >= 0.8) {
      const { inPlay: playObjects, inZones } = backendObjectsOf(view, viewer);
      const inPlay = new Set<string>();
      for (const object of playObjects) {
        if (!/\bCreature\b/iu.test(object.typeLine)) continue;
        for (const subtype of subtypesFromTypeLine(object.typeLine)) {
          const canonical = CREATURE_TYPE_BY_LOWER.get(subtype.toLocaleLowerCase());
          if (canonical !== undefined) inPlay.add(canonical);
        }
      }
      const inDeck = new Set<string>();
      for (const object of inZones) {
        for (const subtype of subtypesFromTypeLine(object.typeLine)) {
          const canonical = CREATURE_TYPE_BY_LOWER.get(subtype.toLocaleLowerCase());
          if (canonical !== undefined && !inPlay.has(canonical)) inDeck.add(canonical);
        }
      }
      return {
        choices: [...orderCreatureTypeChoices(matched, inPlay, inDeck), ...unmatched, ...auxiliary],
        searchable: { label: 'Search creature types', placeholder: 'Search creature types…' },
      };
    }
  }

  // 2. Basic land type list
  if (selectable.length >= 4 && selectable.length <= 6) {
    const landMatches = selectable.map((choice) => ({
      choice,
      land: extractBasicLandLabel(choice.label),
    }));
    if (landMatches.every((entry) => entry.land !== null)) {
      const { inPlay: playObjects, inZones } = backendObjectsOf(view, viewer);
      const inPlay = new Set<string>();
      for (const object of playObjects) {
        for (const subtype of subtypesFromTypeLine(object.typeLine)) {
          const canonical = BASIC_LAND_BY_LOWER.get(subtype.toLocaleLowerCase());
          if (canonical !== undefined) inPlay.add(canonical);
        }
      }
      const inDeck = new Set<string>();
      for (const object of inZones) {
        for (const subtype of subtypesFromTypeLine(object.typeLine)) {
          const canonical = BASIC_LAND_BY_LOWER.get(subtype.toLocaleLowerCase());
          if (canonical !== undefined && !inPlay.has(canonical)) inDeck.add(canonical);
        }
      }
      const rank = (land: string): number => (inPlay.has(land) ? 0 : inDeck.has(land) ? 1 : 2);
      const ordered = [...landMatches]
        .sort((left, right) => rank(left.land!) - rank(right.land!) || compareAlpha(left.land!, right.land!))
        .map(({ choice }) => choice);
      return { choices: [...ordered, ...auxiliary], searchable: null };
    }
  }

  // 3. Color choice list
  if (selectable.length >= 4 && selectable.length <= 6) {
    const colorMatches = selectable.map((choice) => ({
      choice,
      color: extractColorLabel(choice.label),
    }));
    if (colorMatches.every((entry) => entry.color !== null)) {
      const { inPlay: playObjects, inZones } = backendObjectsOf(view, viewer);
      const colorsFromObjects = (objects: readonly ObjectView[]): ReadonlySet<Color> => {
        const colors = new Set<Color>();
        for (const object of objects) {
          for (const color of object.characteristics?.colors ?? []) colors.add(color);
          for (const subtype of subtypesFromTypeLine(object.typeLine)) {
            const land = BASIC_LAND_BY_LOWER.get(subtype.toLocaleLowerCase());
            if (land !== undefined) {
              const map: Readonly<Record<string, Color>> = {
                Plains: 'W',
                Island: 'U',
                Swamp: 'B',
                Mountain: 'R',
                Forest: 'G',
              };
              const mapped = map[land];
              if (mapped !== undefined) colors.add(mapped);
            }
          }
          for (const match of (object.characteristics?.manaCost ?? '').matchAll(/\{([WUBRG])(?:\}|\/)/gu)) {
            const code = match[1] as Color | undefined;
            if (code !== undefined) colors.add(code);
          }
        }
        return colors;
      };
      const inPlay = colorsFromObjects(playObjects);
      const inDeck = colorsFromObjects(inZones);
      const rank = (color: Color): number => (inPlay.has(color) ? 0 : inDeck.has(color) ? 1 : 2);
      const ordered = [...colorMatches]
        .sort((left, right) => rank(left.color!) - rank(right.color!))
        .map(({ choice }) => choice);
      return { choices: [...ordered, ...auxiliary], searchable: null };
    }
  }

  return { choices, searchable: null };
}
