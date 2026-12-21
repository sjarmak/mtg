/**
 * A second, weaker selector for the objects CR 613 does not reach.
 *
 * CR 611.2c: a continuous effect can modify the characteristics of a
 * permanent, or of an object on the stack. Nothing else. `layers.ts`'s own
 * docblock for `characteristicsOf` says as much, and `printedMap`
 * (`layers.ts:128`) builds the whole `CharacteristicMap` from
 * `state.battlefield` alone — a card in a graveyard, a hand, a library or
 * exile has no derived characteristics to look up, because there is no
 * "currently" for a layer walk to compute. It has exactly what is printed on
 * it.
 *
 * `ObjectFilter` (`continuous.ts`) is the *battlefield* answer to "which
 * objects": eight fields evaluated against a `CharacteristicMap` that only
 * exists for permanents, two of which — `oids`/`excludeOids`, aimed at a
 * specific object by identity, and `controller`, layer 2's output — name
 * facts that only mean what they say while a layer walk is backing them.
 * `PrintedFilter` below is the other five fields and nothing else: the
 * predicate CR 611.2c actually leaves a card with, once it is off the
 * battlefield.
 *
 * It is a distinct interface rather than a reuse of `ObjectFilter`, for the
 * reason `@mtg/engine`'s `RecordedBackend` / `ObservedBackend` split is
 * (`determinism.ts`): the two describe objects that answer different
 * questions, and a shared shape would let a caller hand a battlefield filter
 * to a graveyard read (or the reverse) and have it "type-check" while meaning
 * something the callee never promised. Concretely: `PrintedFilter` has no
 * `oids`, `excludeOids` or `controller` field, so passing one where
 * `selectMatching` (`characteristics.ts`) expects an `ObjectFilter` is a
 * missing-property error, not a filter that silently matches every permanent
 * on the battlefield because those three fields came back `undefined`. A
 * discriminant that fails to typecheck is what a shared shape plus a runtime
 * convention cannot offer.
 *
 * The matching logic itself is not duplicated: a `PrintedFilter` converts to
 * an `ObjectFilter` with the three battlefield-only fields forced to `null`
 * (`objectFilter`'s own "don't care" default), and `matchesFilter` does the
 * any/all-of work it already does for the layered path. What differs between
 * the two paths is which `Characteristics` the caller reads — `printedMap`'s
 * derived values here, `printedCharacteristics` alone there — never how a
 * predicate is applied to them.
 *
 * ## Which zones
 *
 * The bare object-id list a caller needs differs by zone: `graveyard`,
 * `hand` and `library` are ordinary per-player arrays on `PlayerState`;
 * `exile` is a single shared array on `GameState` with no per-player split,
 * so "target player's exile" needs an `owner` filter the others do not; the
 * stack is not an array of cards at all. Resolution-time quantities count one
 * hand or selected graveyards; a hand count needs only the size, not a filter.
 */
import type { Card, CardFilter, CardKind, Color, GrantableKeyword, PumpAmount, Supertype } from '@mtg/dsl';
import { cardManaValue, isEmbalmAbility, isEternalizeAbility } from '@mtg/dsl';
import {
  printedCardCharacteristics,
  printedCharacteristics,
  matchesFilter,
  type Characteristics,
} from './characteristics';
import { objectFilter } from './continuous';
import { objectId, type ObjectId, type PlayerId } from './ids';
import { copiableCardOf } from './state';
import type { GameState } from './state';
import { characteristicsOf } from './layers';
import { paintersServantAddedColors } from './families/wave21-kld-aer-helpers';
import { lookupObject } from './object-table';
import { graveyardMembers } from './zone-members';

/**
 * Re-exported from `zone-members.ts` unchanged: this module's `PrintedFilter`
 * reads its candidates from the same graveyard id list `characteristics.ts`'s
 * CDA arithmetic reads (`applyPtDefine`'s `graveyardCardTypes` count), and
 * `zone-members.ts` is where both sides can import it from without a cycle
 * (`zone-members.ts`'s own docblock explains why this file cannot define it).
 */
export { graveyardMembers };

/**
 * A declarative "which cards" predicate for a zone CR 613 does not reach.
 *
 * Every field is `T[] | null`, matching `ObjectFilter`'s "don't care"
 * convention for the same reason: `null` keeps the record free of
 * `undefined` so it canonicalizes and clones cleanly, and a list field
 * matches on *any* of its values except `keywords`, which requires *all* of
 * them.
 *
 * `maxManaValue` is the one field that is not a list and the one this file
 * checks itself rather than delegating to `matchesFilter`. Both halves of that
 * follow from where a mana value lives: `Characteristics` does not carry one,
 * so `ObjectFilter` has nothing to compare against, and putting one there would
 * mean deciding what a copy effect and a layer-1 record do to a mana value —
 * a real CR 613 question with real consequences on the battlefield, and one
 * that no card in a library or a graveyard is asking. CR 202.3b reads the mana
 * value off the printed cost, and a card in a zone CR 613 does not reach has
 * nothing but its printed cost, so this predicate is complete where it stands.
 *
 * `names` is the second field checked here rather than through
 * `matchesFilter`, and for the mirror-image reason. `Characteristics` *does*
 * carry a name, but `ObjectFilter` has no field that reads it, and adding one
 * would be a battlefield question — layer 1 copy effects are exactly the rule
 * that makes a permanent's name differ from its card's, so a name filter over
 * the battlefield would have to say which of the two it meant. A card in a
 * library or a graveyard is not being copied by anything, so the printed name
 * on the card is the only name there is, and comparing it here keeps the
 * ambiguity out of a shape that would have to answer it.
 */
export interface PrintedFilter {
  readonly cardTypes: readonly CardKind[] | null;
  /**
   * Card types this filter refuses, checked with `none of`.
   *
   * `ObjectFilter.excludeCardTypes` over a hidden zone, and the argument it
   * makes there carries over unchanged: Duress reads "a noncreature, nonland
   * card", and the positive spelling of that is a list of the other card types
   * that stops meaning what the card says the day a new one is added. The
   * predicate is already written — `matchesFilter` reads this field off the
   * spread `objectFilter` builds — so this line and the `null` below are the
   * whole of the kernel's side of it.
   *
   * `excludeColors` is not here beside it, matching the DSL `CardFilter` it
   * converts from: the color negation is a battlefield clause (Doom Blade) and
   * no clause reaching a library, a graveyard or a revealed hand names a color
   * it refuses. `ObjectFilter` carries it, so the day one does this is one line.
   */
  readonly excludeCardTypes: readonly CardKind[] | null;
  readonly subtypes: readonly string[] | null;
  readonly supertypes: readonly Supertype[] | null;
  readonly excludeSupertypes?: readonly Supertype[] | null;
  readonly colors: readonly Color[] | null;
  readonly colorless: true | null;
  readonly historic: true | null;
  readonly hasEmbalmOrEternalize?: true | null;
  /** Any listed parameterless keyword, across both printed keyword stores. */
  readonly keywords: readonly GrantableKeyword[] | null;
  /** CR 201.2's exact printed names, matched on any of them; `null` is no constraint. */
  readonly names: readonly string[] | null;
  /** CR 202.3's exact mana value; `null` is no equality constraint. */
  readonly manaValue: number | null;
  /** An inclusive upper bound on CR 202.3's mana value; `null` is no bound. */
  readonly maxManaValue: number | null;
  readonly minManaValue: number | null;
  readonly maxPower: number | null;
}

/** Matches every card, wherever it prints from. */
export const ANY_CARD: PrintedFilter = {
  cardTypes: null,
  excludeCardTypes: null,
  subtypes: null,
  supertypes: null,
  excludeSupertypes: null,
  colors: null,
  colorless: null,
  historic: null,
  keywords: null,
  names: null,
  manaValue: null,
  maxManaValue: null,
  minManaValue: null,
  maxPower: null,
};

/** A `PrintedFilter` with the unmentioned fields left as "don't care". */
export function printedFilter(patch: Partial<PrintedFilter>): PrintedFilter {
  return { ...ANY_CARD, ...patch };
}

/** Read printed cards, never battlefield characteristics. A cast preview may exclude the spell from hand. */
export function countZoneCards(
  state: GameState,
  controller: PlayerId,
  amount: Extract<PumpAmount, { kind: 'countZoneCards' }>,
  castingFromHand?: ObjectId,
): number {
  const sign = 'negative' in amount ? -1 : 1;
  if (amount.zone === 'hand') {
    const hand = state.players[controller].hand;
    return sign * (hand.length - (castingFromHand !== undefined && hand.includes(castingFromHand) ? 1 : 0));
  }
  const members = graveyardMembers(state, amount.whose === 'each' ? 'each' : controller);
  const count =
    amount.cardTypes === undefined
      ? members.length
      : selectPrinted(state, members, printedFilter({ cardTypes: amount.cardTypes })).length;
  return sign * count;
}

/**
 * Every id in `members` the filter currently matches, in `members` order.
 *
 * "Currently" means against printed values: each candidate's
 * `printedCharacteristics` are computed fresh from its `card`, never looked
 * up in a `CharacteristicMap`, because no such map exists for a card that is
 * not a permanent or an object on the stack.
 */
export function selectPrinted(
  state: GameState,
  members: readonly ObjectId[],
  filter: PrintedFilter,
): readonly ObjectId[] {
  const {
    maxPower: _creaturePowerCap,
    excludeSupertypes,
    hasEmbalmOrEternalize: _hasEmbalmOrEternalize,
    ...printedBounds
  } = filter;
  const asObjectFilter = objectFilter({
    ...printedBounds,
    ...(excludeSupertypes === undefined || excludeSupertypes === null ? {} : { excludeSupertypes }),
    keywords: null,
  });
  return members.filter((oid) => {
    const object = lookupObject(state.objects, oid);
    if (object === undefined) return false;
    // CR 202.3b, checked here rather than inside `matchesFilter`: the cost is
    // on the card and the characteristics record has no field for it. A land
    // has no mana cost at all, and CR 202.3a makes its mana value zero, which
    // is what `cardManaValue` answers for one -- so "with mana value 2 or less"
    // finds a land, exactly as the printed clause does.
    const card = copiableCardOf(object);
    const basePrinted = printedCharacteristics(object);
    const extraColors = paintersServantAddedColors(state);
    const printedWithColors =
      extraColors.length === 0
        ? basePrinted
        : {
            ...basePrinted,
            colors: [...new Set([...basePrinted.colors, ...extraColors])],
          };
    if (filter.colorless === true && printedWithColors.colors.length !== 0) return false;
    if (filter.historic === true) {
      if (
        !printedWithColors.cardTypes.includes('artifact') &&
        !printedWithColors.supertypes.includes('legendary') &&
        !printedWithColors.subtypes.includes('Saga')
      )
        return false;
    }
    if (
      filter.keywords !== null &&
      !filter.keywords.some(
        (keyword) =>
          card.keywords.some((printed) => printed === keyword) ||
          (card.keywordAbilities ?? []).some((ability) => ability.kind === keyword),
      )
    ) {
      return false;
    }
    if (filter.manaValue !== null && cardManaValue(card) !== filter.manaValue) return false;
    if (filter.maxManaValue !== null && cardManaValue(card) > filter.maxManaValue) return false;
    if (filter.minManaValue !== null && cardManaValue(card) < filter.minManaValue) return false;
    if (
      filter.excludeSupertypes !== undefined &&
      filter.excludeSupertypes !== null &&
      filter.excludeSupertypes.some((st) => card.supertypes.includes(st))
    ) {
      return false;
    }
    if (
      filter.hasEmbalmOrEternalize === true &&
      !card.abilities.some((a) => isEmbalmAbility(a) || isEternalizeAbility(a))
    ) {
      return false;
    }
    if (
      filter.maxPower !== null &&
      (!printedWithColors.cardTypes.includes('creature') ||
        characteristicsOf(state, oid).power > filter.maxPower)
    ) {
      return false;
    }
    // CR 201.2, checked the same way and for the reason the interface gives:
    // the comparison is on the printed name character for character, which is
    // what "cards named Squadron Hawk" asks for.
    if (filter.names !== null && !filter.names.includes(card.name)) return false;
    return matchesFilter(asObjectFilter, oid, printedWithColors, object.token);
  });
}

/** Converts the DSL's optional card-filter fields to the kernel's total form. */
export function printedFilterOf(filter: CardFilter): PrintedFilter {
  return printedFilter({
    cardTypes: filter.cardTypes ?? null,
    excludeCardTypes: filter.excludeCardTypes ?? null,
    subtypes: filter.subtypes ?? null,
    supertypes: filter.supertypes ?? null,
    excludeSupertypes: filter.excludeSupertypes ?? null,
    colors: filter.colors ?? null,
    colorless: filter.colorless ?? null,
    historic: filter.historic ?? null,
    hasEmbalmOrEternalize: filter.hasEmbalmOrEternalize ?? null,
    keywords: filter.keywords ?? null,
    names: filter.names ?? null,
    manaValue: filter.manaValue ?? null,
    maxManaValue: filter.maxManaValue ?? null,
    minManaValue: filter.minManaValue ?? null,
    maxPower: filter.maxPower ?? null,
  });
}

/** Selects matching printed cards from any already-scoped zone member list. */
export function selectPrintedByCardFilter(
  state: GameState,
  members: readonly ObjectId[],
  filter: CardFilter,
): readonly ObjectId[] {
  const base = selectPrinted(state, members, printedFilterOf(filter));
  if (filter.anyOf === undefined) return base;
  return base.filter((oid) =>
    filter.anyOf?.some(
      (alternative) => selectPrinted(state, [oid], printedFilterOf(alternative)).length === 1,
    ),
  );
}

function matchesPrintedFilterForCard(card: Card, printed: Characteristics, filter: PrintedFilter): boolean {
  const {
    maxPower: _creaturePowerCap,
    excludeSupertypes,
    hasEmbalmOrEternalize: _hasEmbalmOrEternalize,
    ...printedBounds
  } = filter;
  const asObjectFilter = objectFilter({
    ...printedBounds,
    ...(excludeSupertypes === undefined || excludeSupertypes === null ? {} : { excludeSupertypes }),
    keywords: null,
  });
  if (filter.colorless === true && printed.colors.length !== 0) return false;
  if (filter.historic === true) {
    if (
      !printed.cardTypes.includes('artifact') &&
      !printed.supertypes.includes('legendary') &&
      !printed.subtypes.includes('Saga')
    )
      return false;
  }
  if (
    filter.keywords !== null &&
    !filter.keywords.some(
      (keyword) =>
        card.keywords.some((printedKeyword) => printedKeyword === keyword) ||
        (card.keywordAbilities ?? []).some((ability) => ability.kind === keyword),
    )
  ) {
    return false;
  }
  if (filter.manaValue !== null && cardManaValue(card) !== filter.manaValue) return false;
  if (filter.maxManaValue !== null && cardManaValue(card) > filter.maxManaValue) return false;
  if (filter.minManaValue !== null && cardManaValue(card) < filter.minManaValue) return false;
  if (
    filter.maxPower !== null &&
    (!printed.cardTypes.includes('creature') || printed.power > filter.maxPower)
  ) {
    return false;
  }
  if (filter.names !== null && !filter.names.includes(card.name)) return false;
  return matchesFilter(asObjectFilter, objectId(0), printed, false);
}

export function cardMatchesCardFilter(card: Card, controller: PlayerId, filter: CardFilter): boolean {
  const base = printedCardCharacteristics(card, controller);
  const creature = card.kind === 'planeswalker' ? card.offBattlefieldCreature : undefined;
  const printed =
    creature === undefined
      ? base
      : {
          ...base,
          power: creature.power,
          toughness: creature.toughness,
          cardTypes: base.cardTypes.includes('creature')
            ? base.cardTypes
            : [...base.cardTypes, 'creature' as const],
          subtypes: [
            ...base.subtypes,
            ...creature.subtypes.filter((subtype) => !base.subtypes.includes(subtype)),
          ],
        };
  if (filter.anyOf !== undefined) {
    return filter.anyOf.some((alternative) =>
      matchesPrintedFilterForCard(card, printed, printedFilterOf(alternative)),
    );
  }
  return matchesPrintedFilterForCard(card, printed, printedFilterOf(filter));
}
