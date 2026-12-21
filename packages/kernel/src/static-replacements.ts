/**
 * The static-ability seam into CR 614: a printed static whose modification
 * replaces an event rather than changing a characteristic.
 *
 * ## Why this is not `state.continuous`
 *
 * `cost.ts` argues the identical shape for the identical reason, one layer
 * over. A `StaticModification` used to compile one-to-one to a
 * `ContinuousEffect` (`effectForModification`, `abilities.ts`) and the layer
 * walk was its only consumer, so the union carried exactly the three
 * modifications CR 613 knows how to apply. A replacement is not one of those:
 * CR 614 rewrites an event *before* it happens and never asks what an object is,
 * and there is no layer for it to sit in. So the replacement members of
 * `STATIC_MODIFICATION_KINDS` compile here instead. Battlefield replacements
 * register in `GameState.replacements` through `completeArrival`
 * (`zones.ts`) and expire through `moveObject`; Obstinate Baloth's third member
 * functions in hand and is compiled only for the proposed discard, then passed
 * as an ephemeral `additionalEffect` to the same pipeline.
 *
 * ## What was already here
 *
 * All of the machinery below the registration. `applyReplacements`
 * (`replacement.ts`) already sequenced CR 614.5, CR 614.15 and CR 616.1;
 * `ReplacementModification` already carried `multiplyDamage` and
 * `multiplyLifeGain`; `applyDamageModification` already multiplied. What did
 * not exist was any way for a *card* to put one of those in
 * `state.replacements`: the three writers were regeneration (an activated
 * ability, `destruction.ts`), an intrinsic tapped land (`zones.ts`, filtered
 * straight back out) and an ephemeral protection shield that is passed as
 * `additionalEffects` and never persisted (`damage.ts`). This file is that
 * missing arrow. The hand compiler below is the parallel arrow for a printed
 * static whose explicit zone is not the battlefield.
 *
 * ## Controller is baked at registration
 *
 * `RegisteredCostModifier` already decided this and the same caveat holds:
 * `controller` is read once, when the permanent arrives, so a permanent that
 * changes controller afterward keeps registering its replacement for the
 * player who controlled it on entry. That matters for `doubleLifeGain`, whose
 * trigger names a player. It is a real limitation and it is the existing one
 * rather than a new one — the DSL prints no way to steal a permanent, so
 * nothing in a generated set can reach it.
 */
import type { Ability, Card } from '@mtg/dsl';
import { isAuraCard } from '@mtg/dsl';
import {
  assertNever,
  printedCardTypes,
  isCombatStaticModification,
  isDamagePreventionStaticModification,
  isLayeredStaticModification,
  isTransformStaticModification,
} from '@mtg/dsl';
import type { ReplacementStaticModification } from '@mtg/dsl';
import { staticReplacementId } from './ids';
import { counterCount } from './continuous';
import type { ObjectId, PlayerId } from './ids';
import { printedCardSubtypes } from './characteristics';
import { characteristicsOf, controllerOf } from './layers';
import type { ReplacementEffect } from './replacement-effects';
import { copiableCardOf } from './state';
import type { GameState } from './state';
import { lookupObject } from './object-table';

type BattlefieldReplacementStaticModification = Exclude<
  ReplacementStaticModification,
  | { readonly kind: 'discardedByOpponentEntersBattlefield' }
  | { readonly kind: 'damageCannotReduceControllerLifeBelow' }
  | { readonly kind: 'creaturesYouControlEnterWithPlusOnePlusOneCounterFromGraveyard' }
  | { readonly kind: 'otherCreaturesYouControlEnterWithCountersEqualToPower' }
  | { readonly kind: 'preventDamageToYouFromOpponentSources' }
  | { readonly kind: 'preventDamageToYouFromCreatures' }
  | { readonly kind: 'shuffleIntoLibraryInsteadOfGraveyard' }
  | { readonly kind: 'cantHaveCounters' }
  | { readonly kind: 'exileInsteadOfDying' }
  | { readonly kind: 'opponentsCreaturesEnterTapped' }
  | { readonly kind: 'creaturesYouControlEnterAsCopyOfSelf' }
  | { readonly kind: 'subtypeCombatDamageToPlayerMillsInstead' }
  | { readonly kind: 'creaturesDamagedBySelfExileIfDie' }
  | { readonly kind: 'preventNoncombatDamageToOtherControlledCreatures' }
  | { readonly kind: 'preventDamageFromBlockedCreatures' }
  | { readonly kind: 'redirectAllDamageFromControllerToSelf' }
  | { readonly kind: 'exileNoncastNontokenCreatures' }
  | { readonly kind: 'halveAllDamageRoundedDown' }
  | { readonly kind: 'preventDamageToControlledCreaturesFromControlledSources' }
  | { readonly kind: 'preventDamageFromSelfToRedCreatures' }
  | { readonly kind: 'damageToSelfBecomesPlusOneCounters' }
  | { readonly kind: 'selfCombatDamageToPlayerCountersAndMill' }
>;

export interface StaticReplacementRegistration {
  readonly replacements: readonly ReplacementEffect[];
  /** The state's id counter after minting one id per registered effect. */
  readonly nextId: number;
}

/**
 * One replacement modification as the effect it registers.
 *
 * `selfReplacement` is `false` for every member here. CR 614.15 self-
 * replacements are resolving effects that replace part of their own spell or
 * ability. These are continuous effects from static abilities, including the
 * source-bound prevention shield, so the affected player chooses their order
 * under CR 616.1.
 *
 * `duration` is `whileOnBattlefield`, which is what makes
 * `staticReplacementsRegisteredBy` able to find these again on the way out
 * without matching on the modification kind the way the regeneration sweep
 * does.
 */
function replacementFor(
  modification: BattlefieldReplacementStaticModification,
  id: string,
  source: ObjectId,
  controller: PlayerId,
  timestamp: number,
  sourceBattlefieldIncarnation: number,
): ReplacementEffect {
  const common = {
    id,
    sourceOid: source,
    controller,
    timestamp,
    duration: 'whileOnBattlefield',
    selfReplacement: false,
  } as const;
  switch (modification.kind) {
    case 'addDamageFromControlledSources': {
      const cardTypes: ('instant' | 'sorcery' | 'planeswalker')[] = [
        ...(modification.instantOrSorcerySpells === true ? (['instant', 'sorcery'] as const) : []),
        ...(modification.planeswalkers === true ? (['planeswalker'] as const) : []),
      ];
      return {
        ...common,
        trigger: {
          kind: 'damage',
          toPlayer: null,
          toPermanent: null,
          toController: null,
          toPermanentCardType: null,
          fromSource: null,
          fromSpellSource: { cardTypes, colors: modification.colors ?? [] },
          combatOnly: false,
        },
        modification: { kind: 'addDamage', amount: modification.bonus ?? 0 },
      };
    }
    case 'doubleDamage':
      // Furnace of Rath leaves `fromSpellSource` null. Fire Servant compiles
      // its typed spell filter into the same trigger; matching reads this
      // replacement's source controller live after any layer-2 control change.
      return {
        ...common,
        trigger: {
          kind: 'damage',
          toPlayer: null,
          toPermanent: null,
          toController: null,
          toPermanentCardType: null,
          fromSource: null,
          ...(modification.sourceController === 'you' ? { fromController: controller } : {}),
          fromSpellSource:
            modification.sourceFilter === undefined
              ? null
              : {
                  cardTypes: modification.sourceFilter.cardTypes,
                  colors: modification.sourceFilter.colors,
                },
          combatOnly: false,
        },
        modification: { kind: 'multiplyDamage', factor: 2 },
      };
    case 'doubleLifeGain':
      // Rhox Faithmender: "if *you* would gain life", so the trigger names the
      // controller rather than passing `null`. A null there would double an
      // opponent's life gain too, which is a card nobody printed.
      return {
        ...common,
        trigger: { kind: 'lifeGain', player: controller },
        modification: { kind: 'multiplyLifeGain', factor: 2 },
      };
    case 'addLifeGain':
      return {
        ...common,
        trigger: { kind: 'lifeGain', player: controller },
        modification: { kind: 'addLifeGain', amount: modification.amount },
      };
    case 'doublePlusOnePlusOneCountersOnCreaturesYouControl':
      return {
        ...common,
        trigger: {
          kind: 'counterPlacement',
          controller,
          counter: 'plusOnePlusOne',
          creatureOnly: true,
        },
        modification: { kind: 'multiplyCounterPlacement', factor: 2 },
      };
    case 'addCountersOnControlledPermanents':
      return {
        ...common,
        trigger: {
          kind: 'counterPlacement',
          controller,
          counter: null,
          creatureOnly: false,
          cardTypes: modification.cardTypes,
        },
        modification: { kind: 'addCounterPlacement', extra: modification.extra },
      };
    case 'addCountersOnYou':
      return {
        ...common,
        trigger: {
          kind: 'playerCounterPlacement',
          player: controller,
        },
        modification: { kind: 'addCounterPlacement', extra: modification.extra },
      };
    case 'preventDamageToSelfAndRemoveCounters':
      return {
        ...common,
        trigger: {
          kind: 'damage',
          toPlayer: null,
          toPermanent: source,
          toController: null,
          toPermanentCardType: null,
          fromSource: null,
          fromSpellSource: null,
          combatOnly: false,
        },
        modification: { kind: 'preventDamage', amount: 'all' },
        damageReplacementFollowUp: {
          kind: 'removeCounters',
          counter: modification.counter,
          sourceBattlefieldIncarnation,
          amountFrom: modification.removeOne === true ? 'one' : 'damageEvent',
        },
      };
    case 'preventDamagePutMinusOneCounters':
      return {
        ...common,
        trigger: {
          kind: 'damage',
          toPlayer: null,
          toPermanent: source,
          toController: null,
          toPermanentCardType: null,
          fromSource: null,
          fromSpellSource: null,
          combatOnly: false,
        },
        modification: { kind: 'preventDamage', amount: 'all' },
        damageReplacementFollowUp: {
          kind: 'putMinusOneCounters',
          sourceBattlefieldIncarnation,
          amountFrom: 'preventedDamage',
        },
      };
    case 'preventDamageToYouAndCreaturesYouControl':
      return {
        ...common,
        trigger: {
          kind: 'damage',
          toPlayer: controller,
          toPermanent: null,
          toController: controller,
          toPermanentCardType: 'creature',
          fromSource: null,
          fromSpellSource: null,
          combatOnly: false,
        },
        modification: { kind: 'preventDamage', amount: modification.amount },
      };
    case 'selfDamageCantBePrevented':
    case 'doubleDamageToOpponentsAndPreventHalfToYou':
    case 'preventCombatDamageToSelfAndExileTopLibrary':
    case 'preventAllDamageToSelfDuringYourTurn':
      throw new Error(`Event-local replacement ${modification.kind} handled in damage.ts`);
    case 'ifSelfWouldDiePutOnBottomOfLibrary':
    case 'becomesBasicLandType':
    case 'grantSacrificeSourceDamageAbility':
      throw new Error(`${modification.kind} is handled event-locally, not registered as a replacement`);
    default:
      return assertNever(modification, 'replacementFor');
  }
}

/**
 * The replacement effects one printed ability registers on entry, or none.
 *
 * A triggered or activated ability registers nothing, for `continuousEffectsFor`'s
 * reason: neither is a continuous or replacement effect, and each is read off
 * the printed card at the moment it is used.
 *
 * The combat guard was added by `mtg-t3ik` alongside the layered one, and for
 * the identical reason: `STATIC_MODIFICATION_KINDS` grew a third class that is
 * not `ReplacementStaticModification` either. The explicit hand-active guard
 * then narrows the replacement class to the battlefield-active members before
 * `replacementFor`. Before the combat guard existed, a
 * combat modification (not `isLayeredStaticModification`, since it isn't
 * layered) would have fallen through to `replacementFor` and hit its
 * `assertNever` default at runtime — this file's `ReplacementStaticModification`
 * type already excludes `CombatModification` (`static-modification-class.ts`),
 * so skipping this check would now fail to typecheck instead, but the
 * explicit early return keeps the reason visible here rather than as a type
 * error two functions away.
 */
function replacementsForAbility(
  ability: Ability,
  source: ObjectId,
  controller: PlayerId,
  counter: number,
  sourceBattlefieldIncarnation: number,
): ReplacementEffect | null {
  if (ability.kind !== 'static') return null;
  const modification = ability.modification;
  if (
    isLayeredStaticModification(modification) ||
    isCombatStaticModification(modification) ||
    isDamagePreventionStaticModification(modification) ||
    isTransformStaticModification(modification)
  )
    return null;
  // This replacement functions from the printed card in its owner's hand. It
  // is compiled event-locally by `handDiscardReplacementsFor` below and must
  // never be registered by the battlefield arrival path.
  if (modification.kind === 'discardedByOpponentEntersBattlefield') return null;
  // Likewise functions from the graveyard and is compiled for each proposed
  // entry by `graveyardEntryCounterReplacementsFor`.
  if (modification.kind === 'creaturesYouControlEnterWithPlusOnePlusOneCounterFromGraveyard') return null;
  // Likewise event-local so current controller and live power are read at entry time.
  if (modification.kind === 'otherCreaturesYouControlEnterWithCountersEqualToPower') return null;
  // This one reads current life, controller and copied abilities for every
  // proposed damage event, so `damage.ts` compiles it event-locally instead of
  // freezing a registered record when the permanent enters.
  if (modification.kind === 'damageCannotReduceControllerLifeBelow') return null;
  // Likewise event-local: `damage.ts` rebuilds it for each damage event so the reduction never
  // behaves as a spent pool.
  if (
    modification.kind === 'preventDamageToYouFromOpponentSources' ||
    modification.kind === 'shuffleIntoLibraryInsteadOfGraveyard' ||
    modification.kind === 'cantHaveCounters' ||
    modification.kind === 'selfDamageCantBePrevented' ||
    modification.kind === 'doubleDamageToOpponentsAndPreventHalfToYou' ||
    modification.kind === 'preventCombatDamageToSelfAndExileTopLibrary' ||
    modification.kind === 'exileInsteadOfDying' ||
    modification.kind === 'preventDamageToYouAndCreaturesYouControl' ||
    modification.kind === 'opponentsCreaturesEnterTapped' ||
    modification.kind === 'ifSelfWouldDiePutOnBottomOfLibrary' ||
    modification.kind === 'becomesBasicLandType' ||
    modification.kind === 'grantSacrificeSourceDamageAbility' ||
    modification.kind === 'creaturesYouControlEnterAsCopyOfSelf' ||
    modification.kind === 'subtypeCombatDamageToPlayerMillsInstead' ||
    modification.kind === 'preventDamageToYouFromCreatures' ||
    modification.kind === 'creaturesDamagedBySelfExileIfDie' ||
    modification.kind === 'preventNoncombatDamageToOtherControlledCreatures' ||
    modification.kind === 'preventDamageFromBlockedCreatures' ||
    modification.kind === 'redirectAllDamageFromControllerToSelf' ||
    modification.kind === 'exileNoncastNontokenCreatures' ||
    modification.kind === 'preventAllDamageToSelfDuringYourTurn' ||
    modification.kind === 'halveAllDamageRoundedDown' ||
    modification.kind === 'preventDamageToControlledCreaturesFromControlledSources' ||
    modification.kind === 'preventDamageFromSelfToRedCreatures' ||
    modification.kind === 'damageToSelfBecomesPlusOneCounters' ||
    modification.kind === 'selfCombatDamageToPlayerCountersAndMill' ||
    (modification.kind === 'addDamageFromControlledSources' && modification.bonus === undefined)
  ) {
    return null;
  }
  return replacementFor(
    modification,
    staticReplacementId(counter),
    source,
    controller,
    // CR 613.7's timestamp rule reused for CR 614.15's ordering: the moment the
    // permanent entered, which is what `nextId` is at registration time. Two
    // doublers therefore apply oldest-first under `earliestTimestamp`, and the
    // order does not change the product.
    counter,
    sourceBattlefieldIncarnation,
  );
}

/**
 * Intrinsic replacement effects the named card contributes to one proposed
 * discard while it is still in hand. They are passed to `applyReplacements`
 * as additional effects and are never written into `GameState.replacements`.
 */
export function handDiscardReplacementsFor(
  card: Card,
  source: ObjectId,
  owner: PlayerId,
): readonly ReplacementEffect[] {
  return card.abilities.flatMap((ability) => {
    if (ability.kind !== 'static' || ability.modification.kind !== 'discardedByOpponentEntersBattlefield') {
      return [];
    }
    return [
      {
        id: `intrinsic:${source}:opponent-discard`,
        sourceOid: source,
        controller: owner,
        timestamp: -1,
        duration: 'whileInHand',
        selfReplacement: true,
        trigger: { kind: 'discard', oid: source, player: owner, byOpponent: true },
        modification: { kind: 'putDiscardedOntoBattlefield' },
      },
    ];
  });
}

/**
 * The CR 614.1c "enters with an additional +1/+1 counter" effects that cards in
 * `controller`'s graveyard contribute to one proposed entry (Dearly Departed).
 *
 * The printed card is the source of truth while it is in the graveyard, so a
 * layer-1 copy or a battlefield-only continuous effect cannot change what it
 * says. The entering object is read through its printed card, subtypes
 * included changeling's (CR 702.73), because it has not yet entered and
 * layers do not apply to it. Each source in the graveyard is a separate
 * replacement, so two of them add two counters. The effects are passed to
 * `applyReplacements` for this one entry and never stored in the state.
 */
export function graveyardEntryCounterReplacementsFor(
  state: GameState,
  entering: ObjectId,
  controller: PlayerId,
  enteringCard: Card,
): readonly ReplacementEffect[] {
  if (!printedCardTypes(enteringCard).includes('creature')) return [];
  const subtypes = printedCardSubtypes(enteringCard);
  return state.players[controller].graveyard.flatMap((oid) => {
    const source = lookupObject(state.objects, oid);
    if (source === undefined) return [];
    return copiableCardOf(source).abilities.flatMap((ability, index) => {
      if (
        ability.kind !== 'static' ||
        ability.modification.kind !== 'creaturesYouControlEnterWithPlusOnePlusOneCounterFromGraveyard' ||
        !subtypes.includes(ability.modification.subtype)
      ) {
        return [];
      }
      return [
        {
          id: `intrinsic:${oid}:graveyard-entry-counter:${String(index)}:${entering}`,
          sourceOid: oid,
          controller,
          // Every member adds one counter, so the order they apply in is moot.
          timestamp: 1,
          duration: 'whileOnBattlefield' as const,
          selfReplacement: false,
          trigger: { kind: 'enters' as const, oid: entering, controller },
          modification: { kind: 'entersWithCounters' as const, counter: 'plusOnePlusOne' as const, count: 1 },
        },
      ];
    });
  });
}

/**
 * CR 614.1c battlefield-active entry replacements such as Master Biomancer:
 * each other creature entering under the source's current controller's control
 * enters with additional counters equal to the source's current power and as
 * an additional creature subtype. Evaluated event-locally so control changes
 * and layer-7 power modifications are always read live at entry time.
 */
export function battlefieldEntryCounterAndSubtypeReplacementsFor(
  state: GameState,
  entering: ObjectId,
  controller: PlayerId,
  enteringCard: Card,
): readonly ReplacementEffect[] {
  if (!printedCardTypes(enteringCard).includes('creature')) return [];
  const turnCounters: readonly ReplacementEffect[] = (state.turn.additionalEntryCountersThisTurn ?? [])
    .filter(
      (
        entry,
      ): entry is typeof entry & {
        readonly counter: 'plusOnePlusOne' | 'minusOneMinusOne' | 'charge' | 'wish' | 'lore';
      } =>
        entry.controller === controller &&
        (entry.counter === 'plusOnePlusOne' ||
          entry.counter === 'minusOneMinusOne' ||
          entry.counter === 'charge' ||
          entry.counter === 'wish' ||
          entry.counter === 'lore'),
    )
    .map((entry, index) => ({
      id: `turn-entry-counter:${String(index)}:${entering}`,
      sourceOid: entering,
      controller,
      timestamp: Number.MAX_SAFE_INTEGER - index,
      duration: 'endOfTurn' as const,
      selfReplacement: false,
      trigger: { kind: 'enters' as const, oid: entering, controller },
      modification: {
        kind: 'entersWithCounters' as const,
        counter: entry.counter,
        count: entry.count,
      },
    }));
  return [
    ...turnCounters,
    ...state.battlefield.flatMap((oid) => {
      if (oid === entering) return [];
      const source = lookupObject(state.objects, oid);
      if (source === undefined || controllerOf(state, oid) !== controller) return [];
      const abilities = copiableCardOf(source).abilities;
      const power = Math.max(0, characteristicsOf(state, oid).power ?? 0);
      const plusOneCount = counterCount(source.counters, 'plusOnePlusOne');
      return abilities.flatMap((ability, index): ReplacementEffect[] => {
        if (
          ability.kind === 'staticPlayerRule' &&
          ability.rule === 'otherCreaturesYouControlEnterWithCountersEqualToSourceCounters'
        ) {
          if (plusOneCount <= 0) return [];
          return [
            {
              id: `intrinsic:${oid}:battlefield-entry-source-counters:${String(index)}:${entering}`,
              sourceOid: oid,
              controller,
              timestamp: source.battlefieldTimestamp ?? 0,
              duration: 'whileOnBattlefield' as const,
              selfReplacement: false,
              trigger: { kind: 'enters' as const, oid: entering, controller },
              modification: {
                kind: 'entersWithCounters' as const,
                counter: 'plusOnePlusOne' as const,
                count: plusOneCount,
              },
            },
          ];
        }
        if (
          ability.kind === 'staticPlayerRule' &&
          ability.rule === 'eachOtherWizardCreatureYouControlEntersWithPlusOneCounter'
        ) {
          const isWizard =
            enteringCard.subtypes.includes('Wizard') ||
            (enteringCard.keywordAbilities ?? []).some((kw) => kw.kind === 'changeling');
          if (!isWizard) return [];
          return [
            {
              id: `intrinsic:${oid}:battlefield-entry-wizard-counter:${String(index)}:${entering}`,
              sourceOid: oid,
              controller,
              timestamp: source.battlefieldTimestamp ?? 0,
              duration: 'whileOnBattlefield' as const,
              selfReplacement: false,
              trigger: { kind: 'enters' as const, oid: entering, controller },
              modification: {
                kind: 'entersWithCounters' as const,
                counter: 'plusOnePlusOne' as const,
                count: 1,
              },
            },
          ];
        }
        if (
          ability.kind === 'staticPlayerRule' &&
          ability.rule === 'chosenTypeOtherControlledEntersPlusCounter'
        ) {
          const chosenType = source.chosenCreatureType;
          if (chosenType === undefined) return [];
          const hasChosen =
            enteringCard.subtypes.includes(chosenType) ||
            (enteringCard.keywordAbilities ?? []).some((kw) => kw.kind === 'changeling');
          if (!hasChosen) return [];
          return [
            {
              id: `intrinsic:${oid}:battlefield-entry-chosen-type-counter:${String(index)}:${entering}`,
              sourceOid: oid,
              controller,
              timestamp: source.battlefieldTimestamp ?? 0,
              duration: 'whileOnBattlefield' as const,
              selfReplacement: false,
              trigger: { kind: 'enters' as const, oid: entering, controller },
              modification: {
                kind: 'entersWithCounters' as const,
                counter: 'plusOnePlusOne' as const,
                count: 1,
              },
            },
          ];
        }
        if (
          ability.kind !== 'static' ||
          ability.modification.kind !== 'otherCreaturesYouControlEnterWithCountersEqualToPower'
        ) {
          return [];
        }
        return [
          {
            id: `intrinsic:${oid}:battlefield-entry-counter-subtype:${String(index)}:${entering}`,
            sourceOid: oid,
            controller,
            timestamp: source.battlefieldTimestamp ?? 0,
            duration: 'whileOnBattlefield' as const,
            selfReplacement: false,
            trigger: { kind: 'enters' as const, oid: entering, controller },
            modification: {
              kind: 'entersWithCountersAndSubtype' as const,
              counter: ability.modification.counter,
              count: power,
              subtype: ability.modification.subtype,
            },
          },
        ];
      });
    }),
  ];
}

/**
 * Every replacement effect a card's printed abilities register when it enters
 * the battlefield, plus the counter the caller must write back. Mirrors
 * `staticEffectsFor` (`abilities.ts`) exactly, over the other array.
 */
export function staticReplacementsFor(
  card: Card,
  source: ObjectId,
  controller: PlayerId,
  nextId: number,
  sourceBattlefieldIncarnation: number,
  attachedToPlayer?: PlayerId,
): StaticReplacementRegistration {
  const replacements: ReplacementEffect[] = [];
  let counter = nextId;
  if (
    isAuraCard(card) &&
    card.aura.doubleDamageToEnchantedPlayer === true &&
    attachedToPlayer !== undefined
  ) {
    replacements.push({
      id: `static-replacement:${source}:${sourceBattlefieldIncarnation}:${counter}`,
      sourceOid: source,
      controller,
      timestamp: counter,
      duration: 'whileOnBattlefield',
      selfReplacement: false,
      trigger: {
        kind: 'damage',
        toPlayer: attachedToPlayer,
        toPermanent: null,
        toController: null,
        toPermanentCardType: null,
        fromSource: null,
        fromSpellSource: null,
        combatOnly: false,
      },
      modification: { kind: 'multiplyDamage', factor: 2 },
    });
    counter += 1;
  }
  for (const ability of card.abilities) {
    const effect = replacementsForAbility(ability, source, controller, counter, sourceBattlefieldIncarnation);
    if (effect === null) continue;
    replacements.push(effect);
    counter += 1;
  }
  return { replacements, nextId: counter };
}

/**
 * Adds one battlefield permanent's static replacement effects to a state.
 *
 * One owner rather than two call sites doing it themselves, for the reason
 * `registerCostModifiers` and `registerStatics` both state: `completeArrival`
 * is the choke point every real arrival goes through and `scenario()` writes
 * battlefield objects directly, so both must register the same records or a
 * scenario-built Furnace of Rath does nothing in exactly the tests written to
 * prove it works.
 */
export function registerStaticReplacements(state: GameState, oid: ObjectId): GameState {
  const object = lookupObject(state.objects, oid);
  if (object === undefined) return state;
  const registration = staticReplacementsFor(
    copiableCardOf(object),
    oid,
    controllerOf(state, oid),
    state.nextId,
    object.incarnation ?? 0,
    object.attachedToPlayer,
  );
  if (registration.replacements.length === 0) return state;
  return {
    ...state,
    replacements: [...state.replacements, ...registration.replacements],
    nextId: registration.nextId,
  };
}

/**
 * Replacement effects a permanent registered on entry, dropped when it leaves.
 *
 * Keyed on the duration as well as the source, so the sweep cannot reach the
 * ephemeral shields and the intrinsic entry effects that share this array and
 * are not registered here: `damage.ts`'s protection shields are passed as
 * `additionalEffects` and never persisted, and `zones.ts`'s
 * `intrinsic:<oid>:entry` is filtered out by the arrival that created it.
 */
export function staticReplacementsRegisteredBy(
  replacements: readonly ReplacementEffect[],
  source: ObjectId,
): readonly ReplacementEffect[] {
  return replacements.filter(
    (effect) => effect.sourceOid === source && effect.duration === 'whileOnBattlefield',
  );
}
