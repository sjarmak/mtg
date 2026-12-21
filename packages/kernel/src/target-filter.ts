/**
 * The DSL's `TargetFilter`, evaluated against this board.
 *
 * One module because the same filter is asked twice about the same object at
 * two different moments — `targetChoicesForEffects` enumerates the space as the
 * spell goes on the stack (CR 601.2c) and `isTargetStillLegal` rechecks the
 * chosen target as it resolves (CR 608.2b) — and a kind wired into one and
 * forgotten in the other is the regression `artifact-enchantment-target.test.ts`
 * was written for. Both callers land here.
 *
 * The list-valued characteristic half is compiled to an
 * `ObjectFilter` and handed to `matchesFilter`, the same function the CR 613
 * layer walk uses to decide who an anthem reaches. That is the whole point of
 * `TargetFilterSchema` being a subset of `ObjectFilter` rather than a filter
 * type of its own — a removal spell that says "black creature" and a lord that
 * says "black creature" have to reach the same bodies, and two evaluators would
 * eventually disagree about one of them (`mtg-6y4g`). The numeric mana-value
 * ceiling is checked beside that call because `ObjectFilter` has no numeric
 * range field; it reads copiable values on the battlefield and printed values
 * in a graveyard.
 *
 * The combat half is evaluated here, because it is not a characteristic. CR
 * 506.4 makes "attacking" a property of the *combat* rather than of the object:
 * nothing on the permanent records it, `characteristicsOf` cannot report it,
 * and it stops being true the moment the combat ends. So the filter is answered
 * in two pieces against two sources, and this module is where the seam is.
 */
import type {
  Card,
  Color,
  KeywordAbilityFilter,
  SpellFilter,
  TargetFilter,
  TargetSlotFilter,
} from '@mtg/dsl';
import { assertNever, cardManaValue } from '@mtg/dsl';
import { counterCount, targetObjectFilter } from './continuous';
import { matchesFilter, printedCardCharacteristics } from './characteristics';
import type { ObjectId, PlayerId } from './ids';
import { characteristicsOf, copiableValuesOf } from './layers';
import type { GameState } from './state';
import { spellCard } from './stack-spell';
import { lookupObject } from './object-table';
import { paintersServantAddedColors } from './families/wave21-kld-aer-helpers';

/**
 * The DSL filter as a kernel filter.
 *
 * `undefined` becomes `null` ("no constraint"), which is the identical
 * translation `countMatching` makes for `CountFilter` and `objectsInEffectScope`
 * makes for `EffectScope`: `@mtg/dsl` has zero dependencies and cannot import
 * `ObjectFilter`, so the two shapes are written independently and joined at
 * exactly these seams. `combat` is deliberately dropped — it is not a
 * characteristic and `matchesFilter` has no field for it, so an `ObjectFilter`
 * that carried it would be a filter half the kernel silently ignored.
 *
 * `subtypes` is the whole kernel half of `mtg-nhyv.56`, and that is the point
 * of the subset arrangement rather than an accident of it: `ObjectFilter`
 * already carried the field, `matchesFilter` already read it with `anyOf`, and
 * `printedCharacteristics` already folds a basic land's `basicLandType` in
 * beside its printed subtypes (CR 205.3i). So "untap target Forest" finds a
 * Forest through the same line an anthem finds a Merfolk through, and a Forest
 * is a legal target for it without the card naming a land type the printed
 * card does not carry in `subtypes`.
 *
 * `keywords` is the same story once more (`mtg-nhyv.62`), and it is the field
 * where the subset arrangement pays for itself most plainly. "Each creature
 * with flying" has to mean the creature's *current* keywords, granted ones
 * included, because that is what CR 613 says a permanent has; `matchesFilter`
 * is handed `characteristicsOf`'s answer above, which is the same walk
 * `hasKeyword` returns to `canBlock` in `combat.ts`. So the creature a Spider
 * can be blocked by and the creature its sweep burns are decided by one
 * derivation. A filter evaluated here off `card.keywords` would have printed
 * the same sentence and disagreed with the blocking rules about an enchanted
 * bear.
 */
export { targetObjectFilter };

function satisfiesManaValueBound(card: Card, filter: TargetSlotFilter): boolean {
  if (filter.exactManaValue !== undefined) return cardManaValue(card) === filter.exactManaValue;
  if (filter.minManaValue !== undefined) return cardManaValue(card) >= filter.minManaValue;
  return filter.maxManaValue === undefined || cardManaValue(card) <= filter.maxManaValue;
}

/** Ultimate Price: exactly one current color, excluding colorless and multicolored objects. */
function satisfiesColorShape(colors: readonly Color[], filter: TargetFilter): boolean {
  return (
    (filter.monocolored !== true || colors.length === 1) &&
    (filter.multicolored !== true || colors.length >= 2)
  );
}

/** CR 506.4: is this permanent an attacking creature right now? */
export function isAttacking(state: GameState, oid: ObjectId): boolean {
  return state.combat.attacks.some((attack) => attack.oid === oid);
}

/** CR 509.1: is this permanent blocking an attacker right now? */
export function isBlocking(state: GameState, oid: ObjectId): boolean {
  return state.combat.blocks.some((block) => block.blockers.includes(oid));
}

/** CR 509.1h: is this attacking creature blocked right now (even if all blockers left)? */
export function isBlocked(state: GameState, oid: ObjectId): boolean {
  return state.combat.blocks.some((block) => block.attacker === oid);
}

/**
 * Does this permanent satisfy the whole filter, characteristics and combat
 * both?
 *
 * Read through `characteristicsOf` rather than off the printed card, for the
 * reason `hasCardType` is: a permanent whose color or card type a continuous
 * effect changed is what it currently is, at both of the two moments this is
 * asked. A Doom Blade aimed at a creature that a later effect turns black has
 * stopped having a legal target, and that is the same sentence CR 608.2b writes
 * about a creature that grows past "power 3 or less".
 */
export function satisfiesTargetFilter(
  state: GameState,
  oid: ObjectId,
  filter: TargetSlotFilter,
  source?: ObjectId,
  chosenX?: number | null,
): boolean {
  const object = lookupObject(state.objects, oid);
  if (filter.orSelf && oid === source && object?.zone === 'battlefield') return true;
  const current = object === undefined ? null : characteristicsOf(state, oid);
  if (object === undefined || current === null) return false;
  const matchesBaseFilter =
    filter.subtypeOrCardType === true && filter.subtypes !== undefined && filter.cardTypes !== undefined
      ? (filter.subtypes.some((subtype) => current.subtypes.includes(subtype)) ||
          filter.cardTypes.some((kind) => current.cardTypes.includes(kind))) &&
        matchesFilter(
          {
            ...targetObjectFilter({ ...filter, subtypes: undefined, cardTypes: undefined }),
            keywordAbilities: filter.keywordAbilities ?? null,
          },
          oid,
          current,
          object.token,
        )
      : matchesFilter(
          { ...targetObjectFilter(filter), keywordAbilities: filter.keywordAbilities ?? null },
          oid,
          current,
          object.token,
        );
  if (
    filter.excludeSubtypes?.some((subtype) => current.subtypes.includes(subtype)) === true ||
    !matchesBaseFilter ||
    !satisfiesColorShape(current.colors, filter)
  ) {
    return false;
  }
  if (filter.tapped === true && !object.tapped) return false;
  if (
    filter.historic === true &&
    !current.cardTypes.includes('artifact') &&
    !current.supertypes.includes('legendary') &&
    !current.subtypes.includes('Saga')
  ) {
    return false;
  }
  if (filter.manaValueEqualsChosenX === true) {
    if (
      chosenX === undefined ||
      chosenX === null ||
      cardManaValue(copiableValuesOf(state, oid)) !== chosenX
    ) {
      return false;
    }
  }
  if (filter.putIntoGraveyardFromBattlefieldThisTurn === true) {
    const obj = lookupObject(state.objects, oid);
    if (
      obj === undefined ||
      !state.turn.battlefieldToGraveyardThisTurn.some(
        (entry) => entry.oid === oid && entry.incarnation === (obj.incarnation ?? 0),
      )
    ) {
      return false;
    }
  }
  if (filter.powerAtMostChosenX === true) {
    if (chosenX === undefined || chosenX === null || current.power === null || current.power > chosenX) {
      return false;
    }
  }
  if (filter.faceDown === true && object.faceDown !== true) return false;
  if (filter.colorless === true && current.colors.length !== 0) return false;
  if (filter.plusOneCounter === true && (object.counters.plusOnePlusOne ?? 0) <= 0) return false;
  if (filter.tapped === true && object.tapped !== true) return false;
  if (!satisfiesManaValueBound(copiableValuesOf(state, oid), filter)) return false;
  if (filter.levelUp === true) {
    const printed = copiableValuesOf(state, oid);
    if (printed.kind !== 'creature' || printed.levelUp === undefined) return false;
  }
  if (
    filter.dealtDamageThisTurn === true &&
    !(state.turn.damageSourcesThisTurn ?? []).some(
      (source) => source.oid === oid && source.incarnation === (object.incarnation ?? 0),
    )
  ) {
    return false;
  }
  if (filter.dealtDamageToYouThisTurn === true) {
    const you = source === undefined ? undefined : lookupObject(state.objects, source)?.controller;
    if (
      you === undefined ||
      !(state.turn.damageSourcesToPlayersThisTurn ?? []).some(
        (entry) =>
          entry.oid === oid && entry.incarnation === (object.incarnation ?? 0) && entry.player === you,
      )
    ) {
      return false;
    }
  }
  if (filter.hasCounter !== undefined && counterCount(object.counters, filter.hasCounter as never) < 1) {
    return false;
  }
  if (
    filter.wasDealtDamageThisTurn === true &&
    !(state.turn.damagedThisTurn ?? []).some(
      (damaged) => damaged.oid === oid && damaged.incarnation === (object.incarnation ?? 0),
    )
  ) {
    return false;
  }
  const combat = filter.combat;
  if (combat === undefined) return true;
  switch (combat) {
    case 'attacking':
      return isAttacking(state, oid);
    case 'blocking':
      return isBlocking(state, oid);
    case 'blocked':
      return isBlocked(state, oid);
    case 'attackingOrBlocking':
      return isAttacking(state, oid) || isBlocking(state, oid);
    default:
      return assertNever(combat, 'satisfiesTargetFilter');
  }
}

/** Does a card in a non-battlefield public zone satisfy its printed filter? */
export function publicZoneCardSatisfiesFilter(
  state: GameState,
  oid: ObjectId,
  filter: TargetSlotFilter,
  zone: 'graveyard' | 'exile',
): boolean {
  const object = lookupObject(state.objects, oid);
  if (
    object?.zone !== zone ||
    filter.combat !== undefined ||
    filter.tapped !== undefined ||
    filter.dealtDamageThisTurn !== undefined ||
    filter.dealtDamageToYouThisTurn !== undefined ||
    filter.wasDealtDamageThisTurn !== undefined ||
    filter.levelUp !== undefined
  )
    return false;
  if (filter.hasFlashback === true && !('flashback' in object.card && object.card.flashback !== undefined)) {
    return false;
  }
  const baseCurrent = printedCardCharacteristics(object.card, object.owner);
  const extraColors = paintersServantAddedColors(state);
  const current =
    extraColors.length === 0
      ? baseCurrent
      : { ...baseCurrent, colors: [...new Set([...baseCurrent.colors, ...extraColors])] };
  return (
    matchesFilter(
      { ...targetObjectFilter(filter), keywordAbilities: filter.keywordAbilities ?? null },
      oid,
      current,
      object.token,
    ) &&
    satisfiesColorShape(current.colors, filter) &&
    satisfiesManaValueBound(object.card, filter)
  );
}

/** Does a card in a graveyard satisfy its printed filter? */
export function graveyardCardSatisfiesFilter(
  state: GameState,
  oid: ObjectId,
  filter: TargetSlotFilter,
): boolean {
  return publicZoneCardSatisfiesFilter(state, oid, filter, 'graveyard');
}

/**
 * The same filter asked about a spell on the stack, which is a different object
 * in a different zone.
 *
 * Printed characteristics rather than derived ones, and that is not a shortcut:
 * `characteristicsOf` walks the CR 613 layer system, and the layer system
 * applies to permanents on the battlefield (CR 613.1). A spell on the stack has
 * no entry in that walk, so asking it there would answer about an object the
 * map does not hold. `zone-filter.ts` reads a card in a non-battlefield zone
 * the same way and for the same reason.
 *
 * A combat role never reaches here: `checkSpellFilter` refuses the field on a
 * `spellFilter` outright, because nothing on the stack is attacking. A keyword
 * never reaches here either, and the reason is this paragraph rather than a
 * second one — printed values are the only honest answer off the battlefield,
 * so "with flying" would mean something narrower here than it means in the one
 * place the field is admitted, and one field must not have two meanings.
 */
export function spellSatisfiesFilter(
  state: GameState,
  oid: ObjectId,
  filter: SpellFilter & KeywordAbilityFilter,
  chooser?: PlayerId,
): boolean {
  if (
    filter.tapped !== undefined ||
    filter.dealtDamageThisTurn !== undefined ||
    filter.dealtDamageToYouThisTurn !== undefined ||
    filter.wasDealtDamageThisTurn !== undefined ||
    filter.levelUp !== undefined
  )
    return false;
  const entry = state.stack.find((candidate) => candidate.oid === oid && candidate.ability === null);
  if (entry === undefined) return false;
  const card = spellCard(state, entry);
  if (card === null) return false;
  const printed = printedCardCharacteristics(card, entry.controller);
  const extraTypes: string[] = [];
  if (printed.cardTypes.includes('creature')) {
    for (const bfOid of state.battlefield) {
      const bfObj = lookupObject(state.objects, bfOid);
      if (bfObj === undefined || bfObj.chosenCreatureType === undefined) continue;
      if (bfObj.controller !== entry.controller) continue;
      const bfCard = bfObj.faceCard ?? bfObj.copiableCard ?? bfObj.card;
      if (
        bfCard.abilities.some(
          (ab) =>
            ab.kind === 'static' &&
            ab.modification.kind === 'addChosenCreatureType' &&
            ab.modification.allZones === true,
        )
      ) {
        if (
          !printed.subtypes.includes(bfObj.chosenCreatureType) &&
          !extraTypes.includes(bfObj.chosenCreatureType)
        ) {
          extraTypes.push(bfObj.chosenCreatureType);
        }
      }
    }
  }
  const extraColors = paintersServantAddedColors(state);
  const current = {
    ...printed,
    ...(extraTypes.length === 0 ? {} : { subtypes: [...printed.subtypes, ...extraTypes] }),
    ...(extraColors.length === 0 ? {} : { colors: [...new Set([...printed.colors, ...extraColors])] }),
  };
  const matchesBaseSpellFilter =
    filter.subtypeOrCardType === true && filter.subtypes !== undefined && filter.cardTypes !== undefined
      ? (filter.subtypes.some((subtype) => current.subtypes.includes(subtype)) ||
          filter.cardTypes.some((kind) => current.cardTypes.includes(kind))) &&
        matchesFilter(
          targetObjectFilter({ ...filter, subtypes: undefined, cardTypes: undefined }),
          oid,
          current,
          lookupObject(state.objects, oid)?.token ?? false,
        )
      : filter.supertypeOrCardType === true &&
          filter.supertypes !== undefined &&
          filter.cardTypes !== undefined
        ? (filter.supertypes.some((sup) => current.supertypes.includes(sup)) ||
            filter.cardTypes.some((kind) => current.cardTypes.includes(kind))) &&
          matchesFilter(
            targetObjectFilter({ ...filter, supertypes: undefined, cardTypes: undefined }),
            oid,
            current,
            lookupObject(state.objects, oid)?.token ?? false,
          )
        : matchesFilter(
            targetObjectFilter(filter),
            oid,
            current,
            lookupObject(state.objects, oid)?.token ?? false,
          );
  const allEntryTargets = [...entry.targets, ...Object.values(entry.multiTargets ?? {}).flat()].filter(
    (t): t is NonNullable<typeof t> => t !== null,
  );
  const matchesTargetSubject =
    filter.targetSubject === undefined ||
    allEntryTargets.some((t) => {
      if (filter.targetSubject === 'youOrPermanentYouControl') {
        if (chooser === undefined) return false;
        if (t.kind === 'player') return t.player === chooser;
        return t.kind === 'permanent' && characteristicsOf(state, t.oid).controller === chooser;
      }
      if (t.kind !== 'permanent') return false;
      const chars = characteristicsOf(state, t.oid);
      switch (filter.targetSubject) {
        case 'creature':
          return chars.cardTypes.includes('creature');
        case 'creatureYouControl':
          return (
            chooser !== undefined && chars.controller === chooser && chars.cardTypes.includes('creature')
          );
        case 'enchantment':
          return chars.cardTypes.includes('enchantment');
        case 'permanentYouControl':
          return chooser !== undefined && chars.controller === chooser;
        case 'landYouControl':
          return chooser !== undefined && chars.controller === chooser && chars.cardTypes.includes('land');
        default:
          return false;
      }
    });
  const stackObj = lookupObject(state.objects, oid);
  return (
    filter.excludeSubtypes?.some((subtype) => current.subtypes.includes(subtype)) !== true &&
    matchesBaseSpellFilter &&
    matchesTargetSubject &&
    satisfiesColorShape(current.colors, filter) &&
    satisfiesSpellManaValue(spellManaValue(card, entry.x), filter) &&
    (filter.hasXInManaCost !== true || ('manaCost' in card && card.manaCost.hasX)) &&
    (filter.castFromGraveyard !== true || stackObj?.castFromGraveyard === true) &&
    (filter.wasKicked !== true || (entry.kicked ?? 0) > 0) &&
    (filter.noManaSpent !== true || stackObj?.noManaSpentToCast === true) &&
    (filter.targetsPlayer !== true ||
      entry.targets.some((target) => target !== null && target.kind === 'player')) &&
    (filter.nthSpellCastThisTurn === undefined || entry.castOrderThisTurn === filter.nthSpellCastThisTurn) &&
    (filter.targetsYou !== true ||
      (chooser !== undefined && allEntryTargets.some((t) => t.kind === 'player' && t.player === chooser)))
  );
}

/** CR 202.3e: on the stack each `{X}` in the cost counts as the chosen X, so `{X}{X}` adds twice X. */
function spellManaValue(card: Card, x: number | null): number {
  const symbols = 'manaCost' in card && card.manaCost.hasX ? (card.manaCost.xSymbols ?? 1) : 0;
  return cardManaValue(card) + (x === null ? 0 : x * symbols);
}

function satisfiesSpellManaValue(value: number, filter: SpellFilter): boolean {
  if (filter.manaValue !== undefined) return value === filter.manaValue;
  if (filter.minManaValue !== undefined) return value >= filter.minManaValue;
  return filter.maxManaValue === undefined || value <= filter.maxManaValue;
}
