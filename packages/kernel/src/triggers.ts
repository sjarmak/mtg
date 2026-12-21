/**
 * CR 603 triggered abilities: which printed triggers a run of events fired, and
 * putting them on the stack.
 *
 * This is not `replacement-effects.ts`, and the difference is the one that file
 * already draws. A `ReplaceableEvent` is a *proposal* the pipeline may rewrite
 * or delete before the kernel carries it out; a `GameEvent` is a *record* of
 * something that already happened. A trigger reads records. It never changes
 * the event it read: it puts a new object on the stack (CR 113.7a) that
 * resolves later, after state-based actions and before anybody gets priority.
 * "Enters tapped" and "enters with a counter" are replacement effects and live
 * over there; `zones.ts` says so at the arrival itself.
 *
 * Source conditions and the bounded event conditions all read events the
 * kernel already emitted. Exalted retains the sole attacker from
 * `attackersDeclared`, `selfDealsCombatDamageToCreature` retains the damaged
 * creature from `damageDealt`, and `selfBlocksCreature` retains the attacker
 * from one block pairing. The two other-creature entry conditions retain the
 * arriving creature too, because Hamletback Goliath and Trostani read its live
 * characteristics at resolution. Other board- and event-scanning conditions
 * (another permanent entering, a spell being cast, a step beginning, life
 * being gained, a card being drawn, an opponent taking noncombat damage)
 * retain no referent because none of this slice's effects need one.
 */
import type {
  Card,
  Color,
  KeywordAbility,
  ManaCost,
  StateTriggerCondition,
  TriggerCondition,
  TriggeredAbility,
} from '@mtg/dsl';
import { parseCard, phyrexianPips } from '@mtg/dsl';
import { emblemTriggersFrom } from './emblems';
import { hasQuickEmblem, quickEmblemTriggersFrom } from './quick-emblems';
import { creaturesEnteringCauseTriggers, creaturesEnteringDontTrigger } from './game-rules';
import { staticPlayerRuleApplies } from './player-rules';
import { lastTurnSpellsHold } from './transform';
import { effectiveCardColors } from './families/wave21-kld-aer-helpers';
import {
  COLOR_CAST_TRIGGER_CONDITIONS,
  TRIGGERING_CREATURE_CONDITIONS,
  TRIGGERING_PLAYER_CONDITIONS,
  TRIGGER_POWER_THRESHOLD,
  canonicalJson,
  cardManaValue,
  isCastable,
  isOpponentCreatureDiesReturnAbility,
  isReturnOwnedCreatureUnlessOpponentPaysLifeAbility,
  isSacrificeEnchantedPermanentUnlessControllerPaysManaValueAbility,
  isSourceLinkedMatchingPlayCompletionAbility,
  isSoulbondAbility,
  manaValue,
  printedCardTypes,
  resolveX,
} from '@mtg/dsl';
import { counterCount } from './continuous';
import type { GameEvent } from './events';
import type { ObjectId, PlayerId } from './ids';
import { abilityObjectId } from './ids';
import {
  abilitiesOf,
  characteristicsOf,
  conditionHolds,
  controllerOf,
  copiableValuesOf,
  derivedCharacteristics,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
  toughnessOf,
  triggerBearingPermanents,
} from './layers';
import { pairCandidates } from './pairing';
import { staticPlayerRuleInstances } from './player-rules';
import type {
  Attack,
  Block,
  DelayedCounterPlacement,
  DelayedCreatureDeathTrigger,
  DelayedRebound,
  EncodedCipherLink,
  DelayedTokenDeparture,
  DelayedSpellCopy,
  DelayedSpellCopyTrigger,
  DelayedZoneChange,
  EntryCounterKind,
  GameObject,
  GameState,
  IntrinsicTriggerCondition,
  LinkedExileReference,
  PendingTriggerOrder,
  PendingMiracle,
  SourceCharacteristics,
  StackEntry,
  Target,
  TriggerContext,
} from './state';
import { targetIsCurrentIncarnation } from './target-incarnations';
import { apnapOrder, copiableCardOf, lastKnownCopiableCardOf, PHASE_OF } from './state';
import { stonehewerAvatarId } from './momir';
import type { Trace } from './trace';
import { emit, withState } from './trace';
import { isSuspended, suspendAbilityOf } from './suspend';
import { tryObject } from './zones';
import { siegeValuesOf } from './siege';
import { lookupObject } from './object-table';
import { structuredTriggerMatches } from './structured-trigger';
import { spellCard } from './stack-spell';

/** A printed trigger whose condition was met, before it is on the stack. */
export interface PendingTrigger {
  readonly sourceOid: ObjectId;
  /** Copiable source values retained from the exact incarnation that fired. */
  readonly sourceCard: Card;
  /** Index into `sourceCard.abilities`. */
  readonly index: number;
  readonly condition: TriggerCondition | StateTriggerCondition['kind'] | IntrinsicTriggerCondition;
  /** CR 603.3a: the player who controlled the source as it triggered. */
  readonly controller: PlayerId;
  /**
   * The creature this trigger retained from its own event — exalted's lone
   * attacker, a creature from an entry event, the creature the source just
   * dealt combat damage to, the attacker it just blocked, or the larger
   * creature it just met in a block. Absent on ordinary source triggers.
   */
  readonly triggeringCreature?: ObjectId;
  /** Battlefield incarnation paired with `triggeringCreature` under CR 400.7. */
  readonly triggeringCreatureIncarnation?: number;
  /** Power retained from the triggering event, updated with departure LKI. */
  readonly triggeringCreaturePower?: number;
  /** Toughness retained from the triggering event, updated with departure LKI. */
  readonly triggeringCreatureToughness?: number;
  /** Final post-replacement amount of the damage event. */
  readonly triggeringDamageAmount?: number;
  readonly triggeringLifeLossAmount?: number;
  /** X bound from the triggering event (e.g. CR 701.31 Monstrosity X). */
  readonly x?: number;
  readonly triggeringSpellChosenColorCount?: number;
  /** Player fixed on the source incarnation when the damage event occurred. */
  readonly chosenPlayer?: PlayerId;
  /** The player named by the triggering event, never a CR 115 target. */
  readonly triggeringPlayer?: PlayerId;
  /** Soul Tithe's fallback host if its Aura leaves before resolution. */
  readonly enchantedPermanent?: ObjectId;
  readonly enchantedPermanentIncarnation?: number;
  /** The spell or ability whose target choice caused this trigger. */
  readonly triggeringStackObject?: ObjectId;
  readonly sourceCharacteristics: SourceCharacteristics;
  /** Battlefield incarnation retained when the trigger fired, if it had one. */
  readonly sourceBattlefieldIncarnation?: number;
  /** Exact source incarnation in its current zone when the trigger fired. */
  readonly sourceIncarnationAtStackCreation?: number;
  /** Source-linked exile captured from the source's last battlefield state. */
  readonly sourceLinkedExile?: readonly LinkedExileReference[];
  /** A created one-shot trigger rather than a printed triggered ability. */
  readonly delayedZoneChange?: DelayedZoneChange;
  readonly tokenLinkedExile?: NonNullable<GameState['tokenLinkedExiles']>[number];
  /** CR 310.11b's intrinsic Siege trigger rather than a printed ability. */
  readonly siegeDefeat?: true;
  readonly sagaChapter?: true;
  readonly cascadeManaValue?: number;
  readonly bloodthirstGrant?: { readonly spell: ObjectId; readonly count: number };
  /** CR 702.94a's reflexive trigger, created when the drawn card was revealed. */
  readonly miracle?: PendingMiracle;
  readonly livingWeapon?: true;
  readonly forMirrodin?: true;
  readonly jobSelect?: true;
  readonly bushido?: { readonly count: number; readonly incarnation: number };
  readonly flanking?: { readonly blockerOid: ObjectId; readonly blockerIncarnation: number };
  readonly soulshift?: { readonly count: number };
  readonly afterlife?: { readonly count: number };
  readonly mobilize?: { readonly count: number };
  readonly mentor?: { readonly sourceIncarnation: number; readonly maxPower: number };
  readonly training?: { readonly incarnation: number };
  readonly stonehewer?: {
    readonly creatureOid: ObjectId;
    readonly creatureIncarnation: number;
    readonly manaValue: number;
  };
  readonly recurrence?: { readonly counter: EntryCounterKind; readonly incarnation: number };
  readonly suspendTrigger?: { readonly kind: 'tick' | 'cast'; readonly incarnation: number };
  readonly evokeSacrifice?: { readonly incarnation: number };
  readonly echoTrigger?: { readonly incarnation: number; readonly cost: ManaCost };
  readonly cumulativeUpkeepTrigger?: {
    readonly incarnation: number;
    readonly ability: Extract<KeywordAbility, { readonly kind: 'cumulativeUpkeep' }>;
  };
  readonly exploitTrigger?: { readonly incarnation: number };
  readonly partnerWithTrigger?: { readonly incarnation: number; readonly partnerWith: string };
  readonly vanishingTrigger?: { readonly kind: 'tick' | 'sacrifice'; readonly incarnation: number };
  readonly haunt?: { readonly incarnation: number };
  readonly renownCount?: number;
  readonly evolveEntered?: {
    readonly oid?: ObjectId;
    readonly incarnation?: number;
    readonly power: number;
    readonly toughness: number;
  };
  readonly graftEntered?: {
    readonly oid: ObjectId;
    readonly incarnation: number;
  };
  readonly annihilator?: { readonly count: number; readonly defendingPlayer: PlayerId };
  readonly afflict?: { readonly count: number; readonly defendingPlayer: PlayerId };
  readonly ward?: {
    readonly mana?: ManaCost;
    readonly payLife?: number;
    readonly discardCards?: number;
    readonly sacrificePermanent?: {
      readonly kind: 'creature' | 'permanent' | 'nonlandPermanent' | 'food';
      readonly count: number;
    };
    readonly triggeringStackObject: ObjectId;
  };
  readonly replicateTrigger?: { readonly spellOid: ObjectId; readonly copies: number };
  readonly delayedCounterPlacement?: DelayedCounterPlacement;
  readonly delayedTokenDeparture?: DelayedTokenDeparture;
  readonly delayedSpellCopy?: DelayedSpellCopyTrigger;
  readonly delayedRebound?: DelayedRebound;
  readonly encodedCipher?: EncodedCipherLink;
  readonly delayedCreatureDeath?: DelayedCreatureDeathTrigger;
  readonly delayedLifeGainLoss?: { readonly amount: number };
  readonly delayedDeathLifeGain?: { readonly amount: number };
  readonly reflexiveDestroy?: true;
  readonly damageRetaliation?: {
    readonly creatureOid: ObjectId;
    readonly creatureIncarnation: number;
  };
}

function attackDebuffsFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'attackersDeclared') return [];
  return state.attackDebuffs
    .filter((rule) => rule.controller !== event.player)
    .flatMap((rule) =>
      event.attacks.flatMap((attack): readonly PendingTrigger[] => {
        const creature = tryObject(state, attack.oid);
        if (creature?.zone !== 'battlefield' || !isCreatureObject(state, attack.oid)) return [];
        const debuffAbility = {
          kind: 'triggered' as const,
          condition: 'selfAttacks' as const,
          effects: [
            {
              kind: 'pumpUntilEndOfTurn' as const,
              power: -1,
              toughness: 0,
              target: { kind: 'triggeringCreature' as const },
            },
          ],
        };
        return [
          {
            sourceOid: rule.sourceOid,
            sourceCard: {
              ...rule.sourceCard,
              abilities: rule.sourceCard.abilities.map((ability, index) =>
                index === rule.sourceAbilityIndex ? debuffAbility : ability,
              ),
            },
            index: rule.sourceAbilityIndex,
            condition: 'selfAttacks',
            controller: rule.controller,
            triggeringCreature: attack.oid,
            triggeringCreatureIncarnation: creature.incarnation ?? 0,
            chosenPlayer: rule.controller,
            sourceCharacteristics: rule.sourceCharacteristics,
            sourceBattlefieldIncarnation: rule.sourceBattlefieldIncarnation,
            sourceIncarnationAtStackCreation: rule.sourceBattlefieldIncarnation,
          },
        ];
      }),
    );
}

function damageRetaliationsFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (
    event.type !== 'damageDealt' ||
    !event.combat ||
    event.amount <= 0 ||
    event.target.kind !== 'permanent'
  ) {
    return [];
  }
  const damaged = tryObject(state, event.target.oid);
  const creature = tryObject(state, event.sourceOid);
  if (
    damaged?.zone !== 'battlefield' ||
    creature?.zone !== 'battlefield' ||
    !isCreatureObject(state, event.sourceOid)
  ) {
    return [];
  }
  const damagedOid = event.target.oid;
  return state.damageRetaliations
    .filter(
      (rule) =>
        rule.sourceOid === damagedOid && rule.sourceBattlefieldIncarnation === (damaged.incarnation ?? 0),
    )
    .map((rule) => {
      const retaliationAbility = {
        kind: 'triggered' as const,
        condition: 'selfIsDealtDamage' as const,
        effects: [
          {
            kind: 'destroyPermanent' as const,
            target: { kind: 'triggeringCreature' as const },
          },
        ],
      };
      return {
        sourceOid: rule.sourceOid,
        sourceCard: {
          ...rule.sourceCard,
          abilities: rule.sourceCard.abilities.map((ability, index) =>
            index === rule.sourceAbilityIndex ? retaliationAbility : ability,
          ),
        },
        index: rule.sourceAbilityIndex,
        condition: 'selfIsDealtDamage',
        controller: rule.controller,
        triggeringCreature: event.sourceOid,
        triggeringCreatureIncarnation: creature.incarnation ?? 0,
        triggeringDamageAmount: event.amount,
        chosenPlayer: rule.controller,
        sourceCharacteristics: rule.sourceCharacteristics,
        sourceBattlefieldIncarnation: rule.sourceBattlefieldIncarnation,
        sourceIncarnationAtStackCreation: damaged.incarnation ?? 0,
        damageRetaliation: {
          creatureOid: event.sourceOid,
          creatureIncarnation: creature.incarnation ?? 0,
        },
      };
    });
}

function interveningIfHolds(
  state: GameState,
  ability: TriggeredAbility,
  sourceOid: ObjectId,
  controller: PlayerId,
  triggeringCreature?: ObjectId,
): boolean {
  if (!lastTurnSpellsHold(state, ability)) return false;
  if (ability.interveningIf === undefined) return true;
  if (ability.interveningIf.kind === 'triggeringPermanentIsCreature') {
    return triggeringCreature !== undefined && hasCardType(state, triggeringCreature, 'creature');
  }
  if (ability.interveningIf.kind === 'triggeringCreatureEnteredThisTurn') {
    if (triggeringCreature === undefined) return false;
    const inc = lookupObject(state.objects, triggeringCreature)?.incarnation ?? 0;
    return (state.turn.permanentsEnteredThisTurn ?? []).some(
      (entry) => entry.oid === triggeringCreature && entry.incarnation === inc,
    );
  }
  return conditionHolds(
    { state, battlefield: state.battlefield, map: derivedCharacteristics(state) },
    ability.interveningIf,
    sourceOid,
    controller,
  );
}

interface ConditionMatch {
  readonly oid: ObjectId;
  readonly condition: TriggerCondition;
  readonly structuredIndex?: number;
  readonly beforeDeparture?: GameState;
  /** This beginningOfEndStep carrier represents the atomic each-combat opponent-sacrifice hook. */
  readonly opponentSacrificeCombat?: true;
  /** This controlledCreatureDies carrier uses the opposing-source bundle. */
  readonly opponentCreatureDeathReturn?: true;
  /** This controlledCreatureDies carrier uses the owned-creature death return bundle. */
  readonly ownedCreatureDeathReturn?: true;
  /** This selfDealsCombatDamageToPlayer match came from noncombat damage. */
  readonly noncombatDamage?: true;
  /** The damage recipient was this permanent's controller, not the permanent itself. */
  readonly controllerWasDealtDamage?: true;
  /** Colors of the spell that supplied a controller-scoped cast match. */
  readonly spellColors?: readonly Color[];
  readonly spellIsHistoric?: true;
  readonly spellWasKicked?: true;
  readonly departedWasHistoric?: true;
  /** The physical card moved from a graveyard to the stack for this cast. */
  readonly castFromGraveyard?: true;
  /** Owner of the spell that triggered a cast-from-graveyard event. */
  readonly triggeringOwner?: PlayerId;
  /** Printed name retained from a spell cast or land played event. */
  readonly triggeringCardName?: string;
  readonly triggeringCreature?: ObjectId;
  readonly triggeringCreatureIncarnation?: number;
  readonly triggeringCreaturePower?: number;
  readonly triggeringCreatureToughness?: number;
  readonly triggeringDamageAmount?: number;
  readonly triggeringLifeLossAmount?: number;
  readonly x?: number;
  readonly chosenPlayer?: PlayerId;
  readonly triggeringPlayer?: PlayerId;
  readonly enchantedPermanent?: ObjectId;
  readonly enchantedPermanentIncarnation?: number;
  readonly tappedLandIsNonbasic?: true;
  /** This each-player match came from the active player's draw step. */
  readonly enchantedControllerDrawStep?: true;
  readonly triggeringStackObject?: ObjectId;
  readonly castCreatureSubtypes?: readonly string[];
  readonly castCreatureSpell?: ObjectId;
  /** Source characteristics for `opponentDealtDamageByControlledSource`. */
  readonly damageSourceColors?: readonly Color[];
  readonly damageSourceCardTypes?: readonly string[];
  readonly damageSourceController?: PlayerId;
  /** Basic land types on the permanent whose entry supplied this match. */
  readonly enteredLandSubtypes?: readonly string[];
  readonly enteredCreatureSubtypes?: readonly string[];
  /**
   * Subtypes of one controlled attacker for the engine-only filtered attack
   * bundle. Presence distinguishes this board scan from reflexive selfAttacks.
   */
  readonly attackingCreatureSubtypes?: readonly string[];
  readonly blockedCreatureKeywords?: readonly string[];
  readonly attackingCreatureKeywords?: readonly string[];
  /** New face name emitted by `permanentTransformed`. */
  readonly transformedToName?: string;
}

/**
 * The unique battlefield objects one spell or ability just made targets.
 *
 * Ordinary target slots are recorded directly on the event. A plural slot
 * stays on its stack entry as
 * `multiTargets`, so the scan reads both representations before deduplicating.
 * CR 603.2c fires once per spell or ability, not once per slot that happens to
 * repeat the same object.
 */
function becameTargetMatches(
  state: GameState,
  stackOid: ObjectId,
  targets: readonly (Target | null)[],
  includeMultiTargets = true,
  castingPlayer?: PlayerId,
): readonly ConditionMatch[] {
  const entry = state.stack.find((candidate) => candidate.oid === stackOid);
  const currentOrdinaryOids =
    entry === undefined
      ? null
      : new Set(
          entry.targets.flatMap((target, index) =>
            target?.kind === 'permanent' &&
            targetIsCurrentIncarnation(state, target, entry.targetIncarnations?.[index])
              ? [target.oid]
              : [],
          ),
        );
  const currentPluralOids =
    entry?.multiTargets === undefined
      ? []
      : Object.entries(entry.multiTargets).flatMap(([effectIndex, members]) =>
          members.flatMap((target, memberIndex) =>
            target.kind === 'permanent' &&
            targetIsCurrentIncarnation(
              state,
              target,
              entry.multiTargetIncarnations?.[Number(effectIndex)]?.[memberIndex],
            )
              ? [target.oid]
              : [],
          ),
        );
  const currentTargetOids =
    currentOrdinaryOids === null ? null : new Set([...currentOrdinaryOids, ...currentPluralOids]);
  const oids = [
    ...targets.flatMap((target) =>
      target?.kind === 'permanent' && (currentTargetOids === null || currentTargetOids.has(target.oid))
        ? [target.oid]
        : [],
    ),
    ...(includeMultiTargets ? currentPluralOids : []),
  ];
  const isSpell = entry !== undefined && entry.ability === null;
  const isInstantOrSorcerySpell =
    isSpell &&
    (() => {
      const card = tryObject(state, entry.oid)?.card;
      return card !== undefined && (card.kind === 'instant' || card.kind === 'sorcery');
    })();
  return [...new Set(oids)].flatMap((oid): ConditionMatch[] => {
    const matches: ConditionMatch[] = [
      { oid, condition: 'selfBecomesTarget' },
      ...attachedHostTargetMatches(state, oid, isSpell),
    ];
    const target = tryObject(state, oid);
    if (isInstantOrSorcerySpell && target?.zone === 'battlefield' && isCreatureObject(state, oid)) {
      const targetController = controllerOf(state, oid);
      for (const watcher of triggerBearingPermanents(state)) {
        if (controllerOf(state, watcher) === targetController) {
          matches.push({
            oid: watcher,
            condition: 'controlledCreatureBecomesTargetOfInstantOrSorcerySpell',
            triggeringCreature: oid,
            triggeringCreatureIncarnation: target.incarnation ?? 0,
          });
        }
      }
    }
    if (
      castingPlayer !== undefined &&
      target?.zone === 'battlefield' &&
      castingPlayer === controllerOf(state, oid)
    ) {
      matches.push({ oid, condition: 'youCastSpellTargetingSelf' });
    }
    if (entry !== undefined && target !== undefined && entry.controller !== controllerOf(state, oid)) {
      matches.push({
        oid,
        condition: 'selfBecomesTargetByOpponent',
        triggeringStackObject: stackOid,
      });
    }
    return matches;
  });
}

/** Aura sources whose current attachment is the permanent that became a target. */
function attachedHostTargetMatches(
  state: GameState,
  host: ObjectId,
  isSpell = false,
): readonly ConditionMatch[] {
  return state.battlefield.flatMap((oid): ConditionMatch[] =>
    lookupObject(state.objects, oid)?.attachedTo === host
      ? [
          { oid, condition: 'enchantedCreatureBecomesTarget' },
          ...(isSpell ? [{ oid, condition: 'enchantedCreatureBecomesTargetOfSpell' as const }] : []),
        ]
      : [],
  );
}

/** Aura sources currently attached to the land that genuinely became tapped. */
function attachedLandTapMatches(state: GameState, host: ObjectId): readonly ConditionMatch[] {
  const triggeringPlayer = controllerOf(state, host);
  return state.battlefield.flatMap((oid): ConditionMatch[] =>
    lookupObject(state.objects, oid)?.attachedTo === host
      ? [
          { oid, condition: 'enchantedLandBecomesTapped', triggeringPlayer },
          { oid, condition: 'enchantedPermanentBecomesTapped', triggeringPlayer },
        ]
      : [],
  );
}

/**
 * Was this object a creature at the moment its condition is asked about?
 *
 * Asked of the layer system while the object is still on the battlefield, and
 * of its printed face once it has left. The fallback is not a shortcut: state-
 * based actions run *before* the trigger scan (`reduce.ts`'s `settle`), so a
 * creature that died to the very damage that fired the trigger is already in a
 * graveyard by the time this is asked, and `characteristicsOf` has nothing left
 * to read. `lastKnownSourceCharacteristics` carries colors and subtypes but no
 * card types, so the printed kind is the last-known answer available.
 *
 * Two callers, one question asked at two different moments: `damageDealt`
 * asks it of the *recipient*, already resolved by the time the event is
 * scanned; `permanentEntered` asks it of the *arriving* object, which is
 * already on the battlefield by the time that event fires (`zones.ts`), so
 * both reads land on the same branch.
 */
function wasCreature(state: GameState, oid: ObjectId): boolean {
  const object = tryObject(state, oid);
  if (object === undefined) return false;
  return object.zone === 'battlefield'
    ? isCreatureObject(state, oid)
    : lastKnownCopiableCardOf(object).kind === 'creature';
}

/**
 * A creature's layered power, or `null` when the object is not one.
 *
 * Two callers ask it at two moments: `blockersDeclared`, for the two halves of
 * a block, and `permanentEntered`, for the power threshold on an arrival.
 *
 * `characteristicsOf` throws on an id it cannot find, and this runs over a
 * `blockersDeclared` event that may be several events behind the current state
 * — a blocker destroyed by a first-strike replacement before the scan reaches
 * this event is gone by now — so the lookup is guarded rather than assumed. A
 * missing body reports `null` and the pairing it belonged to is simply not a
 * match, which is the same answer CR 509.1 gives: a creature that has left
 * combat is not blocking anything.
 */
function combatPower(state: GameState, oid: ObjectId): number | null {
  if (tryObject(state, oid) === undefined) return null;
  if (!isCreatureObject(state, oid)) return null;
  return characteristicsOf(state, oid).power;
}

/**
 * CR 509.1: the two halves of one block, filtered by power.
 *
 * One match per qualifying *creature*, not per block, because the condition
 * names a creature and CR 603.2 fires a trigger once per event that satisfies
 * it — a double block by two larger creatures gives the attacker two triggers
 * with two different referents, and each larger blocker also gives itself none,
 * since the source it blocked is the smaller one.
 *
 * Strictly greater in both directions, so equal power produces nothing at all
 * rather than firing both sides. That is the design intent stated on the
 * condition in `@mtg/dsl`'s vocabulary: the mechanic rewards standing in front
 * of something bigger, and two equal creatures trading is the ordinary combat
 * it is meant to be an alternative to.
 *
 * Power is read here, at declaration, and never again. A pump resolving later
 * in the declare-blockers step does not retroactively add or remove a trigger,
 * which matches how CR 509.1a checks its own legality: at the moment blockers
 * are declared, against the characteristics that exist then.
 */
function greaterPowerMatches(state: GameState, block: Block): readonly ConditionMatch[] {
  const attackerPower = combatPower(state, block.attacker);
  if (attackerPower === null) return [];
  const matches: ConditionMatch[] = [];
  for (const blockerOid of block.blockers) {
    const blockerPower = combatPower(state, blockerOid);
    if (blockerPower === null) continue;
    if (attackerPower > blockerPower) {
      matches.push({
        oid: blockerOid,
        condition: 'selfBlocksOrIsBlockedByGreaterPower',
        triggeringCreature: block.attacker,
      });
    }
    if (blockerPower > attackerPower) {
      matches.push({
        oid: block.attacker,
        condition: 'selfBlocksOrIsBlockedByGreaterPower',
        triggeringCreature: blockerOid,
      });
    }
  }
  return matches;
}

/**
 * One pairing of a block for `selfBlocksOrIsBlockedByCreature`: `oid` is the
 * source and `other` the creature on the far side. Power and toughness are
 * retained as of the declaration, the fallback for an effect that runs after
 * `other` has left the battlefield (CR 608.2h).
 */
function pairedCreatureMatch(state: GameState, oid: ObjectId, other: ObjectId): ConditionMatch {
  return {
    oid,
    condition: 'selfBlocksOrIsBlockedByCreature',
    triggeringCreature: other,
    triggeringCreaturePower: powerOf(state, other),
    triggeringCreatureToughness: toughnessOf(state, other),
  };
}

/** Whether one attack is aimed at a source controller or their planeswalker. */
function attacksControllerOrPlaneswalker(state: GameState, attack: Attack, controller: PlayerId): boolean {
  if (typeof attack.defender === 'number') return attack.defender === controller;
  return (
    attack.defender.kind === 'planeswalker' &&
    controllerOf(state, attack.defender.oid) === controller &&
    hasCardType(state, attack.defender.oid, 'planeswalker')
  );
}

/**
 * Which condition one event satisfies, and for which objects.
 *
 * Nine events answer the whole trigger vocabulary: `permanentEntered` (which
 * every arrival emits, tokens included, since `mtg-4vf`), a `zoneChanged` from
 * the battlefield to a graveyard (which covers destruction, lethal damage and
 * zero toughness alike, because all three route through `moveObject`),
 * `attackersDeclared`, `damageDealt`, `stepBegan`, `spellCast`,
 * `blockersDeclared`, `lifeChanged` and `cardDrawn`. Every other event answers none, and the
 * default says so rather than asserting: `GameEvent` grows for reasons that
 * have nothing to do with this file.
 *
 * The source-scanning conditions (`selfEnters`, `selfAttacks`, `selfDies`,
 * `selfDealsCombatDamageToCreature`, `selfDealsCombatDamageToPlayer`,
 * `selfBlocks`, `selfEntersOrAttacks`) match against the event's own object.
 * `selfEntersOrAttacks` is the one that answers two of those events rather than
 * one, and it answers each of them exactly once: it is emitted beside
 * `selfEnters` on an arrival and beside `selfAttacks` on a declaration, so a
 * permanent that enters and later attacks fires it twice, in two events, and a
 * permanent that does one of the two fires it once. The board-scanning
 * conditions (`controlledCreatureAttacksAlone`,
 * `anotherControlledPermanentEnters`, `controlledCreatureEnters`,
 * `anotherControlledCreatureEnters`,
 * `beginningOfYourUpkeep`, `beginningOfEachPlayersUpkeep`,
 * `beginningOfYourEndStep`, `youCastSpell`,
 * `youCastInstantOrSorcery`, `youGainLife`, `youDrawCard`,
 * `anotherControlledCreatureWithPowerThreeOrGreaterEnters`) enumerate every
 * permanent this player controls, because the ability that might hold the
 * condition is not the event's own object — the generic per-object ability-list
 * check in `collectTriggers` decides which of those permanents actually print
 * it.
 *
 * Two conditions scan wider than one player's half of the board, and each says
 * why at its own arm. The five `aPlayerCasts<Color>Spell` members scan every
 * permanent in play, because the printed line says "a player" and the M11
 * artifact cycle sits on either seat's battlefield reading both.
 * `opponentDealtNoncombatDamage` scans on the inverse filter — every permanent
 * whose controller is *not* the damaged player — because "an opponent" is said
 * from each permanent's controller's side, and the damaged player's own
 * permanents are the ones that must stay silent.
 */
function conditionsFrom(
  state: GameState,
  event: GameEvent,
  sacrificed: Set<ObjectId>,
  castFromGraveyard: boolean,
  cohort: readonly ObjectId[] = [],
  firstCreatureOfLibraryMove = false,
  tappedForMana = false,
): readonly ConditionMatch[] {
  switch (event.type) {
    case 'manaProduced':
      // The land was tapped for this mana; a ritual or a second color of one tap is not a tap.
      return triggerBearingPermanents(state).flatMap((oid): ConditionMatch[] => {
        const out: ConditionMatch[] = [];
        const oidCtrl = controllerOf(state, oid);
        if (tappedForMana) {
          out.push({
            oid,
            condition: 'aPlayerTapsLandForMana',
            triggeringPlayer: event.player,
            ...(characteristicsOf(state, event.sourceOid).supertypes.includes('basic')
              ? {}
              : { tappedLandIsNonbasic: true as const }),
          });
          out.push({
            oid,
            condition: oidCtrl === event.player ? 'youTapLandForMana' : 'opponentTapsLandForMana',
            triggeringPlayer: event.player,
            triggeringCreature: event.sourceOid,
          });
        }
        if (
          oidCtrl === event.player &&
          tryObject(state, event.sourceOid) !== undefined &&
          hasCardType(state, event.sourceOid, 'land') &&
          tryObject(state, oid)?.chosenColors?.includes(event.color as Color) === true
        ) {
          out.push({
            oid,
            condition: 'landAbilityAddsChosenColorMana',
            triggeringPlayer: event.player,
          });
        }
        return out;
      });
    case 'permanentEntered': {
      const enteredIsCreature = wasCreature(state, event.oid);
      if (
        enteredIsCreature &&
        (creaturesEnteringDontTrigger(state) ||
          !creaturesEnteringCauseTriggers(state) ||
          staticPlayerRuleApplies(state, 0, 'creaturesEnteringDontCauseTriggers') ||
          staticPlayerRuleApplies(state, 1, 'creaturesEnteringDontCauseTriggers'))
      ) {
        return [];
      }
      // CR 603.2 checks the condition against the game as it stands immediately
      // after the event, and `zones.ts` emits this one with the object already
      // on the battlefield, so the power is the layered power an anthem or a
      // -2/-0 effect has already had its say about. `combatPower` guards the
      // lookup for the reason it guards a blocker's: the object may be gone.
      const enteredPower = enteredIsCreature ? combatPower(state, event.oid) : null;
      const enteredToughness = enteredIsCreature ? toughnessOf(state, event.oid) : null;
      const enteredIsBig = enteredPower !== null && enteredPower >= TRIGGER_POWER_THRESHOLD;
      // Only a permanent that can hold a triggered ability can answer an
      // arrival, and one arrival used to name the whole board (#307).
      const bearers = triggerBearingPermanents(state);
      const enteredIsLand = hasCardType(state, event.oid, 'land');
      const enteredLandSubtypes = enteredIsLand ? characteristicsOf(state, event.oid).subtypes : [];
      const enteredCreatureSubtypes = enteredIsCreature ? characteristicsOf(state, event.oid).subtypes : [];
      const landSources = enteredIsLand
        ? bearers.filter((oid) => controllerOf(state, oid) === event.controller)
        : [];
      const landSubtypeSources =
        enteredLandSubtypes.length === 0
          ? []
          : [...landSources, ...state.players[event.controller].graveyard].map((oid): ConditionMatch => ({
              oid,
              condition: 'controlledLandSubtypeEnters',
              enteredLandSubtypes,
            }));
      const controlledCreatureSources = enteredIsCreature
        ? bearers
            .filter((oid) => controllerOf(state, oid) === event.controller)
            .flatMap((oid): ConditionMatch[] => [
              {
                oid,
                condition: 'controlledCreatureEnters',
                triggeringCreature: event.oid,
                ...(enteredPower === null ? {} : { triggeringCreaturePower: enteredPower }),
                ...(enteredToughness === null ? {} : { triggeringCreatureToughness: enteredToughness }),
              },
              ...(enteredPower !== null && enteredPower >= 4
                ? [{ oid, condition: 'controlledCreatureWithPowerFourOrGreaterEnters' as const }]
                : []),
            ])
        : [];
      const others = bearers
        .filter((oid) => oid !== event.oid && controllerOf(state, oid) === event.controller)
        .flatMap((oid): ConditionMatch[] => [
          { oid, condition: 'anotherControlledPermanentEnters' },
          ...(enteredIsCreature
            ? [
                {
                  oid,
                  condition: 'anotherControlledCreatureEnters' as const,
                  triggeringCreature: event.oid,
                  ...(enteredToughness === null ? {} : { triggeringCreatureToughness: enteredToughness }),
                },
              ]
            : []),
          ...(enteredIsBig
            ? [{ oid, condition: 'anotherControlledCreatureWithPowerThreeOrGreaterEnters' as const }]
            : []),
          ...(enteredCreatureSubtypes.length === 0
            ? []
            : [
                {
                  oid,
                  condition: 'anotherControlledCreatureSubtypeEnters' as const,
                  enteredCreatureSubtypes,
                },
              ]),
        ]);
      const allOtherCreatureSources =
        enteredPower === null
          ? []
          : bearers
              .filter((oid) => oid !== event.oid)
              .map((oid): ConditionMatch => ({
                oid,
                condition: 'anotherCreatureEnters',
                triggeringCreature: event.oid,
                triggeringCreaturePower: enteredPower,
              }));
      const enteredChosenX = tryObject(state, event.oid)?.enteredChosenX;
      return [
        {
          oid: event.oid,
          condition: 'selfEnters',
          ...(enteredChosenX !== undefined ? { x: enteredChosenX } : {}),
        },
        { oid: event.oid, condition: 'selfEntersOrAttacks' },
        { oid: event.oid, condition: 'selfEntersOrTransformsInto' },
        ...(enteredIsLand
          ? bearers
              .filter((oid) => {
                if (controllerOf(state, oid) === event.controller) return false;
                const enteredName = characteristicsOf(state, event.oid).name;
                return (tryObject(state, oid)?.linkedExile ?? []).some((ref) => {
                  const exiled = tryObject(state, ref.oid);
                  return (
                    exiled?.zone === 'exile' &&
                    exiled.linkedExileId === ref.linkId &&
                    exiled.card.name === enteredName
                  );
                });
              })
              .map((oid): ConditionMatch => ({
                oid,
                condition: 'landWithLinkedExileNameEntersUnderOpponent',
                triggeringPlayer: event.controller,
              }))
          : []),
        ...controlledCreatureSources,
        ...(enteredIsLand
          ? [...landSources, ...state.players[event.controller].graveyard].map((oid): ConditionMatch => ({
              oid,
              condition: 'controlledLandEnters',
            }))
          : []),
        ...landSubtypeSources,
        ...others,
        ...allOtherCreatureSources,
      ];
    }
    case 'permanentTransformed':
      return [
        { oid: event.oid, condition: 'selfTransformsInto', transformedToName: event.to },
        { oid: event.oid, condition: 'selfEntersOrTransformsInto', transformedToName: event.to },
      ];
    case 'stepBegan': {
      if (
        event.step !== 'upkeep' &&
        event.step !== 'draw' &&
        event.step !== 'end' &&
        event.step !== 'beginCombat'
      )
        return [];
      const mine =
        event.step === 'draw' || event.step === 'beginCombat'
          ? []
          : state.battlefield
              .filter((oid) => controllerOf(state, oid) === event.active)
              .map((oid): ConditionMatch => ({
                oid,
                condition: event.step === 'upkeep' ? 'beginningOfYourUpkeep' : 'beginningOfYourEndStep',
              }));
      const eachUpkeep =
        event.step === 'upkeep'
          ? state.battlefield.flatMap((oid): ConditionMatch[] => {
              const out: ConditionMatch[] = [
                {
                  oid,
                  condition: 'beginningOfEachPlayersUpkeep',
                  triggeringPlayer: event.active,
                },
              ];
              const host = tryObject(state, oid)?.attachedTo;
              if (
                host !== undefined &&
                tryObject(state, host)?.zone === 'battlefield' &&
                controllerOf(state, host) === event.active
              ) {
                out.push({
                  oid,
                  condition: 'beginningOfEnchantedPermanentsControllersUpkeep',
                  triggeringPlayer: event.active,
                });
              }
              return out;
            })
          : [];
      const eachDrawStep =
        event.step === 'draw'
          ? state.battlefield.map((oid): ConditionMatch => ({
              oid,
              condition: 'beginningOfEachPlayersUpkeep',
              triggeringPlayer: event.active,
              enchantedControllerDrawStep: true,
            }))
          : [];
      const eachDrawStepTrigger =
        event.step === 'draw'
          ? state.battlefield.map((oid): ConditionMatch => ({
              oid,
              condition: 'beginningOfEachPlayersDrawStep',
              triggeringPlayer: event.active,
            }))
          : [];
      const eachCombat =
        event.step === 'beginCombat'
          ? state.battlefield
              .filter((oid) =>
                characteristicsOf(state, oid).abilities.some(
                  (ability) =>
                    ability.kind === 'triggered' &&
                    ability.opponentMaySacrificeCreatureThenTapAndCounterSelf === true,
                ),
              )
              .map((oid): ConditionMatch => ({
                oid,
                condition: 'beginningOfEndStep',
                opponentSacrificeCombat: true,
              }))
          : [];
      // "At the beginning of the end step" is every permanent on the
      // battlefield, whoever controls it — the printed word is "the", not
      // "your". Two scans over the one event rather than a widened filter,
      // because a card that prints the filtered line and a card that prints
      // this one both fire on the active player's turn and only this one fires
      // on the other player's, and a single scan cannot say both.
      const everyone =
        event.step === 'end'
          ? state.battlefield.map((oid): ConditionMatch => ({ oid, condition: 'beginningOfEndStep' }))
          : [];
      const eachEndStep =
        event.step === 'end'
          ? state.battlefield.flatMap((oid): ConditionMatch[] => {
              const controller = controllerOf(state, oid);
              return [
                { oid, condition: 'beginningOfEachPlayersEndStep', triggeringPlayer: event.active },
                ...(controller !== event.active
                  ? [
                      {
                        oid,
                        condition: 'beginningOfEachOpponentsEndStep' as const,
                        triggeringPlayer: event.active,
                      },
                    ]
                  : []),
              ];
            })
          : [];
      const enchantedPlayerUpkeepMatches =
        event.step === 'upkeep'
          ? state.battlefield
              .filter((oid) => lookupObject(state.objects, oid)?.attachedToPlayer === event.active)
              .map((oid): ConditionMatch => ({ oid, condition: 'enchantedPlayerUpkeep' }))
          : [];
      return [
        ...mine,
        ...eachUpkeep,
        ...eachDrawStep,
        ...eachDrawStepTrigger,
        ...eachCombat,
        ...everyone,
        ...eachEndStep,
        ...enchantedPlayerUpkeepMatches,
      ];
    }
    case 'spellCast': {
      const cast = tryObject(state, event.oid);
      const isInstantOrSorcery =
        cast !== undefined && (cast.card.kind === 'instant' || cast.card.kind === 'sorcery');
      // CR 105.2: the spell's colors, one condition each, so a white-blue spell
      // answers two members once apiece rather than one member twice. Read off
      // the printed card because a spell on the stack is not a permanent — the
      // layer system does not reach it, and nothing in this vocabulary changes
      // a spell's color while it is there.
      const castColors = cast === undefined ? [] : effectiveCardColors(state, cast.card);
      const castIsHistoric =
        cast !== undefined &&
        (printedCardTypes(cast.card).includes('artifact') ||
          cast.card.supertypes.includes('legendary') ||
          cast.card.subtypes.includes('Saga'));
      const castWasKicked = (cast?.kicked ?? 0) > 0;
      const colorConditions = castColors.map((color) => COLOR_CAST_TRIGGER_CONDITIONS[color]);
      const graveyardHistoricWatchers = castIsHistoric
        ? state.players[event.player].graveyard
            .filter((oid) =>
              copiableValuesOf(state, oid).abilities.some(
                (ability) =>
                  ability.kind === 'triggered' &&
                  ability.triggerZone === 'graveyard' &&
                  ability.condition === 'youCastSpell' &&
                  ability.spellIsHistoric === true,
              ),
            )
            .map((oid): ConditionMatch => ({
              oid,
              condition: 'youCastSpell',
              spellColors: castColors,
              spellIsHistoric: true,
              ...(castWasKicked ? { spellWasKicked: true } : {}),
            }))
        : [];
      return [
        ...(cast?.zone === 'stack' ? [{ oid: event.oid, condition: 'youCastThisSpell' as const }] : []),
        ...(isInstantOrSorcery
          ? state.battlefield
              .filter((oid) => lookupObject(state.objects, oid)?.attachedToPlayer === event.player)
              .map((oid): ConditionMatch => ({ oid, condition: 'enchantedPlayerCastsInstantOrSorcery' }))
          : []),
        ...becameTargetMatches(state, event.oid, event.targets, true, event.player),
        ...graveyardHistoricWatchers,
        ...state.battlefield
          .filter((oid) => controllerOf(state, oid) === event.player)
          .flatMap((oid): ConditionMatch[] => [
            {
              oid,
              condition: 'youCastSpell',
              spellColors: castColors,
              ...(castIsHistoric ? { spellIsHistoric: true } : {}),
              ...(castWasKicked ? { spellWasKicked: true } : {}),
              ...(cast === undefined ? {} : { triggeringCardName: cast.card.name }),
              ...(cast?.card.kind === 'creature'
                ? { castCreatureSubtypes: cast.card.subtypes, castCreatureSpell: event.oid }
                : {}),
            },
            ...(isInstantOrSorcery ? [{ oid, condition: 'youCastInstantOrSorcery' as const }] : []),
            ...(isInstantOrSorcery &&
            cast !== undefined &&
            state.players[event.player].graveyard.some(
              (gyOid) => tryObject(state, gyOid)?.card.name === cast.card.name,
            )
              ? [{ oid, condition: 'controlledInstantOrSorcerySameNameInGraveyard' as const }]
              : []),
            ...(cast !== undefined && cast.card.kind !== 'creature'
              ? [{ oid, condition: 'youCastNoncreatureSpell' as const }]
              : []),
            ...(cast !== undefined && 'manaCost' in cast.card && phyrexianPips(cast.card.manaCost).length > 0
              ? [
                  {
                    oid,
                    condition: 'youCastPhyrexianSpell' as const,
                    triggeringPlayer: event.player,
                    triggeringDamageAmount: manaValue(cast.card.manaCost),
                  },
                ]
              : []),
          ]),
        // The whole battlefield, not the caster's half: the printed line on the
        // M11 artifact cycle says "a player", so a permanent the other seat
        // controls answers this event too.
        ...state.battlefield.flatMap((oid): ConditionMatch[] =>
          colorConditions.map((condition): ConditionMatch => ({ oid, condition })),
        ),
        ...(castFromGraveyard
          ? state.battlefield.map((oid): ConditionMatch => ({
              oid,
              condition: 'youCastSpell',
              castFromGraveyard: true,
              triggeringPlayer: event.player,
              ...(cast === undefined ? {} : { triggeringOwner: cast.owner }),
            }))
          : []),
      ];
    }
    case 'landPlayed': {
      const played = tryObject(state, event.oid);
      if (played === undefined) return [];
      return state.battlefield
        .filter((oid) => controllerOf(state, oid) === event.player)
        .filter((oid) =>
          characteristicsOf(state, oid).abilities.some(isSourceLinkedMatchingPlayCompletionAbility),
        )
        .map((oid): ConditionMatch => ({
          oid,
          condition: 'youCastSpell',
          triggeringCardName: played.card.name,
        }));
    }
    case 'spellCopied':
    case 'abilityActivated':
    case 'triggerTargetsChosen':
      return becameTargetMatches(state, event.oid, event.targets);
    case 'spellTargetsChanged':
      return becameTargetMatches(state, event.oid, event.targets, false);
    case 'blockersDeclared':
      return event.blocks.flatMap((block, blockIndex): ConditionMatch[] => [
        ...block.blockers.flatMap((oid): ConditionMatch[] => [
          // CR 509.3a: the unqualified "blocks" event occurs once for the
          // creature this combat, even when an effect lets it block more than
          // one attacker. Preserve first-pair order without a mutable seen set.
          ...(event.blocks.slice(0, blockIndex).some((earlier) => earlier.blockers.includes(oid))
            ? []
            : [
                { oid, condition: 'selfBlocks' as const },
                ...attachedHostCombatMatches(state, oid),
                ...attachedHostBlockMatches(state, oid),
              ]),
          { oid, condition: 'selfAttacksOrBlocks' as const },
          // CR 509.3b: a condition naming "a creature" fires per pairing and
          // retains that attacker without turning it into a CR 115 target.
          {
            oid,
            condition: 'selfBlocksCreature',
            triggeringCreature: block.attacker,
            blockedCreatureKeywords: characteristicsOf(state, block.attacker).keywords,
          },
          {
            oid: block.attacker,
            condition: 'selfBecomesBlockedByCreature',
            triggeringCreature: oid,
          },
          // CR 509.3c: the source blocked the attacker, so the attacker is the referent.
          pairedCreatureMatch(state, oid, block.attacker),
          // CR 509.3d: a creature blocked the source, so that blocker is the referent.
          pairedCreatureMatch(state, block.attacker, oid),
          {
            oid: block.attacker,
            condition: 'selfBecomesBlockedByCreature' as const,
            triggeringCreature: oid,
            triggeringCreaturePower: powerOf(state, oid),
            triggeringCreatureToughness: toughnessOf(state, oid),
          },
        ]),
        ...greaterPowerMatches(state, block),
      ]);
    case 'lifeChanged': {
      if (event.delta < 0) {
        return state.battlefield
          .filter((oid) => controllerOf(state, oid) !== event.player)
          .map((oid): ConditionMatch => ({
            oid,
            condition: 'opponentLosesLife',
            triggeringPlayer: event.player,
            triggeringDamageAmount: -event.delta,
            triggeringLifeLossAmount: -event.delta,
          }));
      }
      // `gainLife` (`damage.ts`) is the only source of a `'gainLife'` or
      // `'lifelink'` reason, and it early-returns on a non-positive amount, so
      // every event reaching this branch is a real gain, never a loss dressed
      // as one.
      if (event.reason !== 'gainLife' && event.reason !== 'lifelink') {
        return [];
      }
      return state.battlefield
        .filter((oid) => controllerOf(state, oid) === event.player)
        .map((oid): ConditionMatch => ({
          oid,
          condition: 'youGainLife',
          triggeringDamageAmount: event.delta,
        }));
    }
    case 'cardDrawn':
      // One event per card, emitted only after that card reaches the hand.
      // Keep the drawing seat on opposing triggers, never the hidden card.
      return state.battlefield.map((oid): ConditionMatch =>
        controllerOf(state, oid) === event.player
          ? { oid, condition: 'youDrawCard' }
          : { oid, condition: 'opponentDrawsCard', triggeringPlayer: event.player },
      );
    case 'libraryShuffled':
      return triggerBearingPermanents(state)
        .filter((oid) => controllerOf(state, oid) !== event.player)
        .map((oid): ConditionMatch => ({
          oid,
          condition: 'opponentShufflesLibrary',
          triggeringPlayer: event.player,
        }));
    case 'spellCountered': {
      const counterObj = lookupObject(state.objects, event.by);
      const counterController =
        counterObj === undefined
          ? undefined
          : counterObj.zone === 'battlefield'
            ? controllerOf(state, event.by)
            : counterObj.owner;
      if (counterController === undefined) return [];
      return triggerBearingPermanents(state)
        .filter((oid) => controllerOf(state, oid) === counterController)
        .map((oid): ConditionMatch => ({ oid, condition: 'controlledSpellOrAbilityCountersSpell' }));
    }
    case 'permanentTapped':
      return attachedLandTapMatches(state, event.oid);
    case 'permanentUntapped':
      return [{ oid: event.oid, condition: 'selfBecomesUntapped' }];
    case 'becameMonstrous':
      return [{ oid: event.oid, condition: 'selfBecomesMonstrous', x: event.count }];
    case 'creatureMutated':
      return [{ oid: event.oid, condition: 'selfMutates' }];
    case 'becameRenowned': {
      const controller = controllerOf(state, event.oid);
      const isCreature = hasCardType(state, event.oid, 'creature');
      return [
        { oid: event.oid, condition: 'selfBecomesRenowned' },
        ...(isCreature
          ? triggerBearingPermanents(state)
              .filter((oid) => controllerOf(state, oid) === controller)
              .map((oid): ConditionMatch => ({ oid, condition: 'controlledCreatureBecomesRenowned' }))
          : []),
      ];
    }
    case 'cardsDiscarded': {
      // The event batches the cards one effect discarded, while the printed
      // condition names one card. Repeat the source match once per oid so two
      // cards discarded together create two independent triggers, retaining
      // the same discarding player on each.
      const opposingSources = state.battlefield.filter((oid) => controllerOf(state, oid) !== event.player);
      return event.oids.flatMap(() =>
        opposingSources.map((oid): ConditionMatch => ({
          oid,
          condition: 'opponentDiscardsCard',
          triggeringPlayer: event.player,
        })),
      );
    }
    case 'counterRemoved':
      if (event.counter !== 'plusOnePlusOne') return [];
      return Array.from({ length: event.count }, (): ConditionMatch => ({
        oid: event.oid,
        condition: 'selfPlusOnePlusOneCounterRemoved',
      }));
    case 'zoneChanged': {
      const graveyardEntryMatches: readonly ConditionMatch[] =
        event.from === 'graveyard' && event.to === 'battlefield'
          ? [{ oid: event.oid, condition: 'selfEntersFromGraveyard' }]
          : event.from === 'graveyard' && event.to === 'hand'
            ? [{ oid: event.oid, condition: 'selfPutIntoHandFromGraveyard' }]
            : [];
      const movedObj = tryObject(state, event.oid);
      const fromAnywhereMatches: readonly ConditionMatch[] =
        event.to === 'graveyard'
          ? [
              { oid: event.oid, condition: 'selfPutIntoGraveyardFromAnywhere' },
              ...(event.from === 'library'
                ? [{ oid: event.oid, condition: 'selfPutIntoGraveyardFromLibrary' as const }]
                : []),
              ...(movedObj?.token === true
                ? []
                : state.battlefield.flatMap((oid): ConditionMatch[] => {
                    const controller = controllerOf(state, oid);
                    return controller === event.owner
                      ? [{ oid, condition: 'cardPutIntoYourGraveyardFromAnywhere' }]
                      : [
                          {
                            oid,
                            condition: 'cardPutIntoOpponentsGraveyardFromAnywhere',
                            triggeringPlayer: event.owner,
                          },
                        ];
                  })),
            ]
          : graveyardEntryMatches;
      if (event.from === 'library' && event.to === 'graveyard' && firstCreatureOfLibraryMove) {
        // "Your graveyard from your library": the card's owner is the seat whose
        // permanents watch, and a mill that put several creature cards there at
        // once is one trigger for each watcher (CR 603.2c), not one per card.
        const watchers = triggerBearingPermanents(state).filter(
          (oid) => controllerOf(state, oid) === event.owner,
        );
        return [
          ...fromAnywhereMatches,
          ...watchers.map((oid): ConditionMatch => ({
            oid,
            condition: 'youCreatureCardsPutIntoGraveyardFromLibrary',
          })),
        ];
      }
      if (event.from === 'graveyard' && event.to === 'battlefield' && wasCreature(state, event.oid)) {
        const power = combatPower(state, event.oid);
        const watchers = triggerBearingPermanents(state).filter(
          (oid) => controllerOf(state, oid) === event.owner,
        );
        return watchers.map((oid): ConditionMatch => ({
          oid,
          condition: 'creatureEntersFromYourGraveyard',
          triggeringCreature: event.oid,
          ...(power === null ? {} : { triggeringCreaturePower: power }),
        }));
      }
      if (event.from !== 'battlefield') return fromAnywhereMatches;
      const departedCard = tryObject(state, event.oid)?.card;
      const departedIsHistoric =
        departedCard !== undefined &&
        (departedCard.kind === 'artifact' ||
          (departedCard.kind === 'creature' && departedCard.artifact) ||
          departedCard.supertypes.includes('legendary') ||
          departedCard.subtypes.includes('Saga'));
      const attachedLeaveMatches: readonly ConditionMatch[] = (event.attachedSources ?? []).map(
        (oid): ConditionMatch => ({
          oid,
          condition: 'enchantedPermanentLeavesBattlefield',
          ...(departedIsHistoric ? { departedWasHistoric: true } : {}),
        }),
      );
      const departureMatches: readonly ConditionMatch[] = [
        ...fromAnywhereMatches,
        ...attachedLeaveMatches,
        { oid: event.oid, condition: 'selfLeavesBattlefield' },
        ...(event.to === 'graveyard'
          ? [{ oid: event.oid, condition: 'selfPutIntoGraveyardFromBattlefield' as const }]
          : []),
      ];
      if (event.to !== 'graveyard') return departureMatches;
      // One departure, two printed conditions, and the narrower one is a
      // filter on the wider rather than a replacement for it: a card printing
      // `selfDies` still fires on a sacrifice, because "dies" in CR 700.4 is
      // the zone change and says nothing about the cause.
      // `delete` rather than `has`: the id is consumed by the zone change it
      // belongs to, so a permanent sacrificed, returned and destroyed inside one
      // scan window is read correctly both times.
      const selfMatches: readonly ConditionMatch[] = sacrificed.delete(event.oid)
        ? [
            { oid: event.oid, condition: 'selfDies' },
            { oid: event.oid, condition: 'selfSacrificed' },
            ...(PHASE_OF[state.turn.step] === 'combat'
              ? [{ oid: event.oid, condition: 'selfDiesDuringCombat' as const }]
              : []),
          ]
        : [
            { oid: event.oid, condition: 'selfDies' },
            { oid: event.oid, condition: 'selfDiesNotSacrificed' },
            ...(PHASE_OF[state.turn.step] === 'combat'
              ? [{ oid: event.oid, condition: 'selfDiesDuringCombat' as const }]
              : []),
          ];
      const departed = tryObject(state, event.oid);
      const dyingSubtypes =
        departed?.lastKnownSourceCharacteristics?.subtypes ??
        (departed !== undefined ? departed.card.subtypes : undefined);
      const auraMatches = (event.attachedSources ?? []).flatMap((oid): ConditionMatch[] => [
        {
          oid,
          condition: 'enchantedCreatureDies',
          triggeringCreature: event.oid,
          ...(event.departingBattlefieldIncarnation === undefined
            ? {}
            : { triggeringCreatureIncarnation: event.departingBattlefieldIncarnation }),
          ...(event.departingCreaturePower === undefined
            ? {}
            : { triggeringCreaturePower: event.departingCreaturePower }),
          ...(event.departingCreatureToughness === undefined
            ? {}
            : { triggeringCreatureToughness: event.departingCreatureToughness }),
          enchantedPermanent: event.oid,
          enchantedPermanentIncarnation: (event.departingBattlefieldIncarnation ?? 0) + 1,
          ...(event.lastKnownController === undefined ? {} : { triggeringPlayer: event.lastKnownController }),
        },
        {
          oid,
          condition: 'equippedCreatureDies',
          ...(dyingSubtypes === undefined ? {} : { enteredCreatureSubtypes: dyingSubtypes }),
        },
        { oid, condition: 'enchantedPermanentPutIntoGraveyard' },
      ]);
      const lastKnownController = departed?.lastKnownController;
      const departingCreaturePower = event.departingCreaturePower;
      const departingCreatureToughness = event.departingCreatureToughness;
      const departingBattlefieldIncarnation = event.departingBattlefieldIncarnation;
      // CR 603.10a: a leaves-the-battlefield ability looks back in time, so
      // the dying creature is a candidate for its own "a creature you control
      // dies" (#355), and so is every permanent that left in the same
      // simultaneous event (#365). Those already gone are read from their
      // last-known abilities and controller, as `selfDies` is.
      const lookingBack = [...new Set([event.oid, ...state.battlefield, ...cohort])];
      const controlledCreatureMatches: readonly ConditionMatch[] =
        departingCreaturePower === undefined ||
        departingBattlefieldIncarnation === undefined ||
        lastKnownController === undefined
          ? []
          : lookingBack
              .filter((oid) => controllerAsTriggered(state, oid) === lastKnownController)
              .map((oid): ConditionMatch => ({
                oid,
                condition: 'controlledCreatureDies',
                triggeringCreature: event.oid,
                triggeringCreatureIncarnation: departingBattlefieldIncarnation,
                triggeringCreaturePower: departingCreaturePower,
                ...(departingCreatureToughness === undefined
                  ? {}
                  : { triggeringCreatureToughness: departingCreatureToughness }),
              }));
      const opponentCreatureMatches: readonly ConditionMatch[] =
        departingCreaturePower === undefined ||
        departingBattlefieldIncarnation === undefined ||
        lastKnownController === undefined
          ? []
          : lookingBack
              .filter((oid) => {
                const controller = controllerAsTriggered(state, oid);
                return controller !== null && controller !== lastKnownController;
              })
              .map((oid): ConditionMatch => ({
                oid,
                condition: 'controlledCreatureDies',
                opponentCreatureDeathReturn: true,
                triggeringCreature: event.oid,
                triggeringCreatureIncarnation: departingBattlefieldIncarnation,
                triggeringCreaturePower: departingCreaturePower,
                ...(departingCreatureToughness === undefined
                  ? {}
                  : { triggeringCreatureToughness: departingCreatureToughness }),
              }));
      const ownedCreatureMatches: readonly ConditionMatch[] =
        departingCreaturePower === undefined ||
        departingBattlefieldIncarnation === undefined ||
        departed === undefined
          ? []
          : lookingBack
              .filter((oid) => oid !== event.oid && controllerAsTriggered(state, oid) === departed.owner)
              .map((oid): ConditionMatch => ({
                oid,
                condition: 'controlledCreatureDies',
                ownedCreatureDeathReturn: true,
                triggeringCreature: event.oid,
                triggeringCreatureIncarnation: departingBattlefieldIncarnation,
                triggeringCreaturePower: departingCreaturePower,
                ...(departingCreatureToughness === undefined
                  ? {}
                  : { triggeringCreatureToughness: departingCreatureToughness }),
              }));
      return [
        ...departureMatches,
        ...selfMatches,
        ...auraMatches,
        ...controlledCreatureMatches,
        ...opponentCreatureMatches,
        ...ownedCreatureMatches,
      ];
    }
    case 'damageDealt': {
      const damagedPermanent =
        event.target.kind === 'permanent' ? tryObject(state, event.target.oid) : undefined;
      const damagedOid = event.target.kind === 'permanent' ? event.target.oid : undefined;
      const received: readonly ConditionMatch[] =
        damagedOid !== undefined && event.amount > 0
          ? [
              {
                oid: damagedOid,
                condition: 'selfIsDealtDamage',
                triggeringDamageAmount: event.amount,
                ...(damagedPermanent?.chosenPlayer === undefined
                  ? {}
                  : { chosenPlayer: damagedPermanent.chosenPlayer }),
              },
              // Hot Soup: each Equipment attached to the damaged permanent.
              ...state.battlefield
                .filter((oid) => lookupObject(state.objects, oid)?.attachedTo === damagedOid)
                .map((oid): ConditionMatch => ({ oid, condition: 'equippedCreatureIsDealtDamage' })),
              // Spiteful Shadows: each Aura attached to the damaged permanent.
              ...state.battlefield
                .filter((oid) => lookupObject(state.objects, oid)?.attachedTo === damagedOid)
                .map((oid): ConditionMatch => ({
                  oid,
                  condition: 'enchantedCreatureIsDealtDamage',
                  triggeringCreature: damagedOid,
                  triggeringCreatureIncarnation: damagedPermanent?.incarnation ?? 0,
                  triggeringDamageAmount: event.amount,
                })),
            ]
          : [];
      const damagedPlayer = event.target.kind === 'player' ? event.target.player : undefined;
      const damageSourceObj = tryObject(state, event.sourceOid);
      const damageSourceSubtypes =
        damageSourceObj === undefined
          ? []
          : damageSourceObj.zone === 'battlefield'
            ? hasCardType(state, event.sourceOid, 'creature')
              ? characteristicsOf(state, event.sourceOid).subtypes
              : []
            : (damageSourceObj.lastKnownSourceCharacteristics?.subtypes ?? damageSourceObj.card.subtypes);
      const controllerReceived: readonly ConditionMatch[] =
        damagedPlayer !== undefined && event.amount > 0
          ? state.battlefield
              .filter((oid) => controllerOf(state, oid) === damagedPlayer)
              .flatMap((oid): readonly ConditionMatch[] => [
                {
                  oid,
                  condition: 'selfIsDealtDamage',
                  controllerWasDealtDamage: true,
                },
                ...(damageSourceSubtypes.length > 0
                  ? [
                      {
                        oid,
                        condition: 'subtypeCreatureDealsDamageToYou' as const,
                        triggeringCreature: event.sourceOid,
                        enteredCreatureSubtypes: damageSourceSubtypes,
                      },
                    ]
                  : []),
              ])
          : [];
      // `combat` is the flag `applyDamage` carries through the replacement
      // pipeline, so damage from a spell or an activated ability answers
      // neither branch below. The two branches after it are the two shapes
      // `DamageTarget` has: a player, or a permanent that also has to be a
      // creature, because a planeswalker is a permanent too.
      if (!event.combat) {
        // The complement of the two combat branches below, and the one board
        // scan in this file that runs on an inverted filter: the seat that took
        // the damage is exactly the seat that must not fire, because "an
        // opponent" is said from each permanent's own controller's side. A
        // permanent damaged by a noncombat source answers nothing here — the
        // printed condition names a player.
        if (event.target.kind !== 'player') return received;
        const damaged = event.target.player;
        const srcObj = lookupObject(state.objects, event.sourceOid);
        const srcCard = srcObj === undefined ? undefined : (srcObj.faceCard ?? srcObj.card);
        const isSpellOrPw =
          srcCard !== undefined &&
          (srcCard.kind === 'instant' || srcCard.kind === 'sorcery' || srcCard.kind === 'planeswalker');
        const srcColors: readonly Color[] =
          srcObj === undefined ? [] : characteristicsOf(state, event.sourceOid).colors;
        const graveyardSpellPwMatches: readonly ConditionMatch[] =
          event.amount <= 0 || !isSpellOrPw
            ? []
            : ([0, 1] as const)
                .filter((owner) => owner !== damaged && srcObj !== undefined && srcObj.controller === owner)
                .flatMap((owner) =>
                  state.players[owner].graveyard.map((oid): ConditionMatch => ({
                    oid,
                    condition: 'opponentDealtDamageBySpellOrPlaneswalkerYouControl',
                    damageSourceColors: srcColors,
                  })),
                );
        const sourceObj = tryObject(state, event.sourceOid);
        const sourceController =
          sourceObj !== undefined && sourceObj.zone === 'battlefield'
            ? controllerOf(state, event.sourceOid)
            : sourceObj?.controller;
        const sourceTraits =
          sourceObj !== undefined && sourceObj.zone === 'battlefield'
            ? characteristicsOf(state, event.sourceOid)
            : undefined;
        const sourceColors = sourceTraits?.colors ?? sourceObj?.card.colors ?? [];
        const sourceCardTypes =
          sourceTraits?.cardTypes ?? (sourceObj ? printedCardTypes(sourceObj.card) : []);
        const opponentOwners = state.players.filter((p) => p.id !== damaged);
        const gyPhoenixMatches: readonly ConditionMatch[] =
          sourceController !== undefined && sourceController !== damaged
            ? opponentOwners.flatMap((owner) =>
                owner.graveyard.map((oid): ConditionMatch => ({
                  oid,
                  condition: 'opponentDealtDamageByControlledSource',
                  damageSourceColors: sourceColors,
                  damageSourceCardTypes: sourceCardTypes,
                  damageSourceController: sourceController,
                })),
              )
            : [];
        const bfSourceMatches: readonly ConditionMatch[] =
          sourceController !== undefined && sourceController !== damaged
            ? state.battlefield
                .filter((oid) => controllerOf(state, oid) === sourceController)
                .map((oid): ConditionMatch => ({
                  oid,
                  condition: 'opponentDealtDamageByControlledSource',
                  damageSourceColors: sourceColors,
                  damageSourceCardTypes: sourceCardTypes,
                  damageSourceController: sourceController,
                }))
            : [];
        const damageSourceController =
          tryObject(state, event.sourceOid) === undefined ? undefined : controllerOf(state, event.sourceOid);
        return [
          ...received,
          ...controllerReceived,
          {
            oid: event.sourceOid,
            condition: 'selfDealsCombatDamageToPlayer',
            noncombatDamage: true,
            triggeringPlayer: damaged,
          },
          ...(() => {
            const sourceCtrl =
              damageSourceController ?? state.stack.find((e) => e.oid === event.sourceOid)?.controller;
            return [
              ...state.battlefield
                .filter((oid) => controllerOf(state, oid) !== damaged)
                .flatMap((oid): ConditionMatch[] => [
                  { oid, condition: 'opponentDealtNoncombatDamage' },
                  ...(sourceCtrl !== undefined && sourceCtrl === controllerOf(state, oid) && event.amount > 0
                    ? [{ oid, condition: 'controlledSourceDealsDamageToOpponent' as const }]
                    : []),
                ]),
              ...(sourceCtrl !== undefined && sourceCtrl !== damaged && event.amount > 0
                ? [{ oid: event.sourceOid, condition: 'selfDealsDamageToOpponent' as const }]
                : []),
            ];
          })(),
          ...graveyardSpellPwMatches,
          ...bfSourceMatches,
          ...gyPhoenixMatches,
        ];
      }
      if (event.target.kind === 'player') {
        const damageSource = tryObject(state, event.sourceOid);
        const damagedPlayerSeat = event.target.player;
        const graveyardCombatMatches: readonly ConditionMatch[] =
          event.amount <= 0
            ? []
            : state.players[damagedPlayerSeat].graveyard.map((oid): ConditionMatch => ({
                oid,
                condition: 'combatDamageDealtToYouOrPlaneswalkerYouControl',
              }));
        const controlledCreatureMatches: readonly ConditionMatch[] =
          event.amount <= 0 || damageSource?.zone !== 'battlefield' || !wasCreature(state, event.sourceOid)
            ? []
            : state.battlefield
                .filter((oid) => controllerOf(state, oid) === controllerOf(state, event.sourceOid))
                .map((oid): ConditionMatch => ({
                  oid,
                  condition: 'controlledCreatureDealsCombatDamageToPlayer',
                  triggeringCreature: event.sourceOid,
                  triggeringCreatureIncarnation: damageSource.incarnation ?? 0,
                  triggeringDamageAmount: event.amount,
                }));
        return [
          ...received,
          ...controllerReceived,
          ...graveyardCombatMatches,
          {
            oid: event.sourceOid,
            condition: 'selfDealsCombatDamageToPlayer',
            triggeringPlayer: event.target.player,
            triggeringDamageAmount: event.amount,
          },
          ...controlledCreatureMatches,
          ...(event.amount <= 0
            ? []
            : state.battlefield
                .filter((oid) => lookupObject(state.objects, oid)?.attachedTo === event.sourceOid)
                .flatMap((oid): ConditionMatch[] => [
                  {
                    oid,
                    condition: 'equippedCreatureDealsCombatDamageToPlayer',
                    triggeringPlayer: (event.target as { readonly player: PlayerId }).player,
                  },
                  {
                    oid,
                    condition: 'enchantedCreatureDealsCombatDamageToPlayer',
                    triggeringPlayer: (event.target as { readonly player: PlayerId }).player,
                  },
                ])),
          ...(event.amount > 0 && controllerOf(state, event.sourceOid) !== event.target.player
            ? [
                { oid: event.sourceOid, condition: 'selfDealsDamageToOpponent' as const },
                ...state.battlefield
                  .filter((oid) => controllerOf(state, oid) === controllerOf(state, event.sourceOid))
                  .map((oid): ConditionMatch => ({
                    oid,
                    condition: 'controlledSourceDealsDamageToOpponent',
                  })),
              ]
            : []),
        ];
      }
      if (event.amount > 0 && hasCardType(state, event.target.oid, 'planeswalker')) {
        const pwController = controllerOf(state, event.target.oid);
        return [
          ...received,
          ...state.players[pwController].graveyard.map((oid): ConditionMatch => ({
            oid,
            condition: 'combatDamageDealtToYouOrPlaneswalkerYouControl',
          })),
        ];
      }
      if (!wasCreature(state, event.target.oid)) return received;
      return [
        ...received,
        {
          oid: event.sourceOid,
          condition: 'selfDealsCombatDamageToCreature',
          triggeringCreature: event.target.oid,
        },
        ...(event.amount > 0 && wasCreature(state, event.sourceOid)
          ? state.battlefield
              .filter((oid) => controllerOf(state, oid) === controllerOf(state, event.sourceOid))
              .map((oid): ConditionMatch => ({
                oid,
                condition: 'controlledCreatureDealsCombatDamageToCreature',
              }))
          : []),
      ];
    }
    case 'attackersDeclared': {
      const loneAttack = event.attacks[0];
      const defendingPlayer =
        loneAttack === undefined ? undefined : defendingPlayerOfAttack(state, loneAttack);
      return [
        ...event.attacks.flatMap((attack): ConditionMatch[] => [
          { oid: attack.oid, condition: 'selfAttacks', triggeringCreature: attack.oid },
          { oid: attack.oid, condition: 'selfAttacksOrBlocks' },
          { oid: attack.oid, condition: 'selfEntersOrAttacks' },
          ...state.battlefield
            .filter((oid) => controllerOf(state, oid) === event.player)
            .map((oid): ConditionMatch => ({ oid, condition: 'controlledCreatureAttacks' })),
          ...(event.attacks.length >= 3
            ? [{ oid: attack.oid, condition: 'selfAndTwoOthersAttack' as const }]
            : []),
          ...(event.attacks.length >= 4
            ? [{ oid: attack.oid, condition: 'selfAndThreeOthersAttack' as const }]
            : []),
          ...attachedHostCombatMatches(state, attack.oid),
          ...attachedHostAttackMatches(state, attack.oid, event.attacks.length === 1),
        ]),
        ...(event.attacks.length >= 1
          ? state.battlefield
              .filter((oid) => controllerOf(state, oid) === event.player)
              .map((oid): ConditionMatch => ({
                oid,
                condition: 'oneOrMoreControlledCreaturesAttack',
              }))
          : []),
        ...(event.attacks.length === 1 && loneAttack !== undefined && defendingPlayer !== undefined
          ? [
              {
                oid: loneAttack.oid,
                condition: 'selfAttacksAlone' as const,
                triggeringPlayer: defendingPlayer,
              },
            ]
          : []),
        ...(event.attacks.length >= 1
          ? state.battlefield
              .filter((oid) => controllerOf(state, oid) === event.player)
              .map((oid): ConditionMatch => ({
                oid,
                condition: 'oneOrMoreControlledCreaturesAttack',
              }))
          : []),
        ...(event.attacks.length === 1 && loneAttack !== undefined
          ? state.battlefield
              .filter((oid) => controllerOf(state, oid) === event.player)
              .map((oid): ConditionMatch => ({
                oid,
                condition: 'controlledCreatureAttacksAlone',
                triggeringCreature: loneAttack.oid,
              }))
          : []),
        ...event.attacks.flatMap((attack) =>
          state.battlefield
            .filter((oid) => attacksControllerOrPlaneswalker(state, attack, controllerOf(state, oid)))
            .map((oid): ConditionMatch => ({
              oid,
              condition: 'creatureAttacksYouOrPlaneswalkerYouControl',
              triggeringPlayer: event.player,
              triggeringCreature: attack.oid,
              attackingCreatureKeywords: characteristicsOf(state, attack.oid).keywords,
            })),
        ),
        ...event.attacks.flatMap((attack): ConditionMatch[] => {
          if (!hasCardType(state, attack.oid, 'creature')) return [];
          const attackingCreatureSubtypes = characteristicsOf(state, attack.oid).subtypes;
          return state.battlefield
            .filter((oid) => controllerOf(state, oid) === event.player)
            .filter((oid) =>
              characteristicsOf(state, oid).abilities.some(
                (ability) =>
                  ability.kind === 'triggered' &&
                  ability.attackingCreatureSubtype !== undefined &&
                  attackingCreatureSubtypes.includes(ability.attackingCreatureSubtype),
              ),
            )
            .map((oid): ConditionMatch => ({
              oid,
              condition: 'selfAttacks',
              attackingCreatureSubtypes,
              triggeringCreature: attack.oid,
            }));
        }),
      ];
    }
    case 'cardCycled':
      return [
        {
          oid: event.oid,
          condition: 'selfIsCycled',
          ...(event.x === undefined ? {} : { x: event.x }),
        },
      ];
    case 'creatureExerted':
      return state.battlefield
        .filter((oid) => controllerOf(state, oid) === event.player)
        .map((oid): ConditionMatch => ({ oid, condition: 'youExertACreature' }));
    default:
      return [];
  }
}

/** The player defending one attack, including attacks aimed at their permanent. */
function defendingPlayerOfAttack(state: GameState, attack: Attack): PlayerId | undefined {
  if (attack.defender === 0 || attack.defender === 1) return attack.defender;
  const defender = tryObject(state, attack.defender.oid);
  if (defender === undefined || defender.zone !== 'battlefield') return undefined;
  if (attack.defender.kind === 'battle') return defender.protector;
  return controllerOf(state, attack.defender.oid);
}

/** Aura sources whose current attachment is the creature entering combat. */
function attachedHostCombatMatches(state: GameState, host: ObjectId): readonly ConditionMatch[] {
  const hostController = controllerOf(state, host);
  return state.battlefield.flatMap((oid): ConditionMatch[] =>
    lookupObject(state.objects, oid)?.attachedTo === host
      ? [{ oid, condition: 'enchantedCreatureAttacksOrBlocks', triggeringPlayer: hostController }]
      : [],
  );
}

/** Aura and Equipment sources whose current attachment is a creature declared as an attacker; it is the retained referent. */
function attachedHostAttackMatches(
  state: GameState,
  host: ObjectId,
  alone = false,
): readonly ConditionMatch[] {
  return state.battlefield.flatMap((oid): ConditionMatch[] => {
    if (lookupObject(state.objects, oid)?.attachedTo !== host) return [];
    return [
      { oid, condition: 'enchantedCreatureAttacks', triggeringCreature: host },
      { oid, condition: 'equippedCreatureAttacks', triggeringCreature: host },
      ...(alone
        ? [{ oid, condition: 'equippedCreatureAttacksAlone' as const, triggeringCreature: host }]
        : []),
    ];
  });
}

/** Aura sources whose current attachment is a creature declared as a blocker; it is the retained referent. */
function attachedHostBlockMatches(state: GameState, host: ObjectId): readonly ConditionMatch[] {
  return state.battlefield.flatMap((oid): ConditionMatch[] =>
    lookupObject(state.objects, oid)?.attachedTo === host
      ? [{ oid, condition: 'enchantedCreatureBlocks', triggeringCreature: host }]
      : [],
  );
}

/**
 * CR 603.3a asks who controlled the source when the ability triggered. A
 * permanent still on the battlefield is asked of the layer system, because
 * layer 2 owns control; one that has already left keeps the controller its
 * object record carries, which is what a death trigger needs — the creature is
 * in the graveyard by the time the event is scanned.
 */
function controllerAsTriggered(state: GameState, oid: ObjectId): PlayerId | null {
  const object = tryObject(state, oid);
  if (object === undefined) return null;
  return object.zone === 'battlefield'
    ? controllerOf(state, oid)
    : (object.lastKnownController ?? object.controller);
}

/**
 * CR 603.3b: simultaneous triggers go on the stack in APNAP order, each player
 * choosing among their own. The slice is two-player, so APNAP is "the active
 * player's first", and within one player v1 orders deterministically — the
 * order the events were emitted, then printed ability order — rather than
 * asking. Making that a decision is a fifth `AwaitKind` and a `Decision`
 * variant, which is its own bead.
 */
export function orderTriggers(state: GameState, fired: readonly PendingTrigger[]): readonly PendingTrigger[] {
  return apnapOrder(state).flatMap((player) => fired.filter((trigger) => trigger.controller === player));
}

export function evolveWouldTrigger(
  state: GameState,
  sourceOid: ObjectId,
  entered: { readonly power: number; readonly toughness: number },
): boolean {
  return entered.power > powerOf(state, sourceOid) || entered.toughness > toughnessOf(state, sourceOid);
}

function evolveFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'permanentEntered' || !wasCreature(state, event.oid)) return [];
  const enteredObject = tryObject(state, event.oid);
  if (enteredObject === undefined) return [];
  const entered = { power: powerOf(state, event.oid), toughness: toughnessOf(state, event.oid) };
  return state.battlefield.flatMap((oid): readonly PendingTrigger[] => {
    const object = tryObject(state, oid);
    if (object === undefined || oid === event.oid || object.controller !== event.controller) return [];
    const current = characteristicsOf(state, oid);
    const index = current.keywordAbilities.findIndex((keyword) => keyword.kind === 'evolve');
    if (index < 0 || !evolveWouldTrigger(state, oid, entered)) return [];
    const sourceCard = copiableValuesOf(state, oid);
    return [
      {
        sourceOid: oid,
        sourceCard,
        index: sourceCard.abilities.length + index,
        condition: 'anotherControlledCreatureEnters',
        controller: current.controller,
        triggeringCreature: event.oid,
        triggeringCreatureIncarnation: enteredObject.incarnation ?? 0,
        triggeringCreatureToughness: entered.toughness,
        sourceCharacteristics: {
          colors: [...current.colors],
          subtypes: [...current.subtypes],
          keywords: [...current.keywords],
        },
        sourceBattlefieldIncarnation: object.incarnation ?? 0,
        sourceIncarnationAtStackCreation: object.incarnation ?? 0,
        evolveEntered: {
          oid: event.oid,
          incarnation: enteredObject.incarnation ?? 0,
          power: entered.power,
          toughness: entered.toughness,
        },
      },
    ];
  });
}

function graftFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'permanentEntered' || !wasCreature(state, event.oid)) return [];
  const enteredObject = tryObject(state, event.oid);
  if (enteredObject === undefined) return [];
  return state.battlefield.flatMap((oid): readonly PendingTrigger[] => {
    const object = tryObject(state, oid);
    if (object === undefined || oid === event.oid || counterCount(object.counters, 'plusOnePlusOne') <= 0) {
      return [];
    }
    const current = characteristicsOf(state, oid);
    const sourceCard = copiableValuesOf(state, oid);
    return current.keywordAbilities.flatMap((keyword, index): readonly PendingTrigger[] =>
      keyword.kind !== 'graft'
        ? []
        : [
            {
              sourceOid: oid,
              sourceCard,
              index: sourceCard.abilities.length + index,
              condition: 'anotherCreatureEnters',
              controller: current.controller,
              triggeringCreature: event.oid,
              triggeringCreatureIncarnation: enteredObject.incarnation ?? 0,
              triggeringCreaturePower: powerOf(state, event.oid),
              sourceCharacteristics: {
                colors: [...current.colors],
                subtypes: [...current.subtypes],
                keywords: [...current.keywords],
              },
              sourceBattlefieldIncarnation: object.incarnation ?? 0,
              sourceIncarnationAtStackCreation: object.incarnation ?? 0,
              graftEntered: {
                oid: event.oid,
                incarnation: enteredObject.incarnation ?? 0,
              },
            },
          ],
    );
  });
}

function renownFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'damageDealt' || !event.combat || event.amount <= 0 || event.target.kind !== 'player') {
    return [];
  }
  const object = tryObject(state, event.sourceOid);
  if (object?.zone !== 'battlefield' || object.renowned === true) return [];
  const current = characteristicsOf(state, object.oid);
  const sourceCard = copiableValuesOf(state, object.oid);
  const triggeringPlayer = event.target.player;
  return current.keywordAbilities.flatMap((keyword, index): readonly PendingTrigger[] =>
    keyword.kind !== 'renown'
      ? []
      : [
          {
            sourceOid: object.oid,
            sourceCard,
            index: sourceCard.abilities.length + index,
            condition: 'selfDealsCombatDamageToPlayer',
            controller: current.controller,
            triggeringPlayer,
            sourceCharacteristics: {
              colors: [...current.colors],
              subtypes: [...current.subtypes],
              keywords: [...current.keywords],
            },
            sourceBattlefieldIncarnation: object.incarnation ?? 0,
            sourceIncarnationAtStackCreation: object.incarnation ?? 0,
            renownCount: keyword.count,
          },
        ],
  );
}

/** CR 702.86a-b: each instance of Annihilator N on an attacking creature triggers separately. */
function annihilatorFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'attackersDeclared') return [];
  return event.attacks.flatMap((attack): readonly PendingTrigger[] => {
    const object = tryObject(state, attack.oid);
    if (object?.zone !== 'battlefield') return [];
    const defendingPlayer = defendingPlayerOfAttack(state, attack);
    if (defendingPlayer === undefined) return [];
    const current = characteristicsOf(state, object.oid);
    const sourceCard = copiableValuesOf(state, object.oid);
    return current.keywordAbilities.flatMap((keyword, index): readonly PendingTrigger[] =>
      keyword.kind !== 'annihilator'
        ? []
        : [
            {
              sourceOid: object.oid,
              sourceCard,
              index: sourceCard.abilities.length + index,
              condition: 'selfAttacks',
              controller: current.controller,
              sourceCharacteristics: {
                colors: [...current.colors],
                subtypes: [...current.subtypes],
                keywords: [...current.keywords],
              },
              sourceBattlefieldIncarnation: object.incarnation ?? 0,
              sourceIncarnationAtStackCreation: object.incarnation ?? 0,
              annihilator: { count: keyword.count, defendingPlayer },
            },
          ],
    );
  });
}

/** CR 702.45a-b: Bushido N triggers whenever this creature blocks or becomes blocked. */
function bushidoFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'blockersDeclared') return [];
  const blockedAttackers = [
    ...new Set(event.blocks.filter((block) => block.blockers.length > 0).map((block) => block.attacker)),
  ];
  const blockers = [...new Set(event.blocks.flatMap((block) => block.blockers))];
  const participants = [...new Set([...blockedAttackers, ...blockers])];
  return participants.flatMap((oid): readonly PendingTrigger[] => {
    const object = tryObject(state, oid);
    if (object?.zone !== 'battlefield') return [];
    const current = characteristicsOf(state, oid);
    const sourceCard = copiableValuesOf(state, oid);
    return current.keywordAbilities.flatMap((keyword, index): readonly PendingTrigger[] =>
      keyword.kind !== 'bushido'
        ? []
        : [
            {
              sourceOid: oid,
              sourceCard,
              index: sourceCard.abilities.length + index,
              condition: 'bushido',
              controller: current.controller,
              sourceCharacteristics: {
                colors: [...current.colors],
                subtypes: [...current.subtypes],
                keywords: [...current.keywords],
              },
              sourceBattlefieldIncarnation: object.incarnation ?? 0,
              sourceIncarnationAtStackCreation: object.incarnation ?? 0,
              bushido: { count: keyword.count, incarnation: object.incarnation ?? 0 },
            },
          ],
    );
  });
}

/** CR 702.25a-b: Flanking triggers whenever a creature without flanking blocks this creature. */
function flankingFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'blockersDeclared') return [];
  const fired: PendingTrigger[] = [];
  for (const block of event.blocks) {
    const attacker = tryObject(state, block.attacker);
    if (attacker?.zone !== 'battlefield') continue;
    const current = characteristicsOf(state, attacker.oid);
    const flankingCount = current.keywordAbilities.filter((k) => k.kind === 'flanking').length;
    if (flankingCount === 0) continue;
    const sourceCard = copiableValuesOf(state, attacker.oid);
    for (const blockerOid of block.blockers) {
      const blocker = tryObject(state, blockerOid);
      if (blocker?.zone !== 'battlefield') continue;
      if (characteristicsOf(state, blockerOid).keywordAbilities.some((k) => k.kind === 'flanking')) continue;
      for (let i = 0; i < flankingCount; i += 1) {
        fired.push({
          sourceOid: attacker.oid,
          sourceCard,
          index: sourceCard.abilities.length + i,
          condition: 'flanking',
          controller: current.controller,
          sourceCharacteristics: {
            colors: [...current.colors],
            subtypes: [...current.subtypes],
            keywords: [...current.keywords],
          },
          sourceBattlefieldIncarnation: attacker.incarnation ?? 0,
          sourceIncarnationAtStackCreation: attacker.incarnation ?? 0,
          flanking: { blockerOid, blockerIncarnation: blocker.incarnation ?? 0 },
        });
      }
    }
  }
  return fired;
}

/** CR 702.46a: Soulshift N triggers when this creature dies. */
function soulshiftFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'zoneChanged' || event.from !== 'battlefield' || event.to !== 'graveyard') {
    return [];
  }
  const object = tryObject(state, event.oid);
  if (object?.zone !== 'graveyard' || object.lastKnownSoulshift === undefined) return [];
  const card = object.faceCard ?? object.card;
  return object.lastKnownSoulshift.map((count, index) => ({
    sourceOid: event.oid,
    sourceCard: card,
    index: card.abilities.length + index,
    condition: 'soulshift',
    controller: object.lastKnownController ?? object.owner,
    sourceCharacteristics: object.lastKnownSourceCharacteristics ?? {
      colors: [...card.colors],
      subtypes: [...card.subtypes],
      keywords: [...card.keywords],
    },
    soulshift: { count },
  }));
}

/** CR 702.135a: Afterlife N triggers when this creature dies. */
function afterlifeFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'zoneChanged' || event.from !== 'battlefield' || event.to !== 'graveyard') {
    return [];
  }
  const object = tryObject(state, event.oid);
  if (object?.zone !== 'graveyard' || object.lastKnownAfterlife === undefined) return [];
  const card = object.faceCard ?? object.card;
  return object.lastKnownAfterlife.map((count, index) => ({
    sourceOid: event.oid,
    sourceCard: card,
    index: card.abilities.length + index,
    condition: 'afterlife',
    controller: object.lastKnownController ?? object.owner,
    sourceCharacteristics: object.lastKnownSourceCharacteristics ?? {
      colors: [...card.colors],
      subtypes: [...card.subtypes],
      keywords: [...card.keywords],
    },
    afterlife: { count },
  }));
}

/** CR 702.181a: Mobilize N triggers when this creature attacks. */
function mobilizeFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'attackersDeclared') return [];
  const fired: PendingTrigger[] = [];
  for (const attack of event.attacks) {
    const object = tryObject(state, attack.oid);
    if (object?.zone !== 'battlefield') continue;
    const current = characteristicsOf(state, object.oid);
    const mobilizes = current.keywordAbilities.filter(
      (k): k is Extract<typeof k, { kind: 'mobilize' }> => k.kind === 'mobilize',
    );
    if (mobilizes.length === 0) continue;
    const sourceCard = copiableValuesOf(state, object.oid);
    for (let i = 0; i < mobilizes.length; i += 1) {
      fired.push({
        sourceOid: object.oid,
        sourceCard,
        index: sourceCard.abilities.length + i,
        condition: 'mobilize',
        controller: current.controller,
        sourceCharacteristics: {
          colors: [...current.colors],
          subtypes: [...current.subtypes],
          keywords: [...current.keywords],
        },
        sourceBattlefieldIncarnation: object.incarnation ?? 0,
        sourceIncarnationAtStackCreation: object.incarnation ?? 0,
        mobilize: { count: mobilizes[i]!.count },
      });
    }
  }
  return fired;
}

/** CR 702.134a: Mentor triggers when this creature attacks, targeting an attacking creature with lesser power. */
function mentorFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'attackersDeclared') return [];
  const attackingOids = event.attacks.map((attack) => attack.oid);
  const fired: PendingTrigger[] = [];
  for (const attack of event.attacks) {
    const object = tryObject(state, attack.oid);
    if (object?.zone !== 'battlefield') continue;
    const current = characteristicsOf(state, object.oid);
    const mentorCount = current.keywordAbilities.filter((k) => k.kind === 'mentor').length;
    if (mentorCount === 0) continue;
    const myPower = powerOf(state, object.oid);
    const hasLesser = attackingOids.some((other) => other !== object.oid && powerOf(state, other) < myPower);
    if (!hasLesser) continue;
    const sourceCard = copiableValuesOf(state, object.oid);
    for (let i = 0; i < mentorCount; i += 1) {
      fired.push({
        sourceOid: object.oid,
        sourceCard,
        index: sourceCard.abilities.length + i,
        condition: 'mentor',
        controller: current.controller,
        sourceCharacteristics: {
          colors: [...current.colors],
          subtypes: [...current.subtypes],
          keywords: [...current.keywords],
        },
        sourceBattlefieldIncarnation: object.incarnation ?? 0,
        sourceIncarnationAtStackCreation: object.incarnation ?? 0,
        mentor: { sourceIncarnation: object.incarnation ?? 0, maxPower: myPower - 1 },
      });
    }
  }
  return fired;
}

/** CR 702.149a: Training triggers when this creature attacks with another creature with greater power. */
function trainingFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'attackersDeclared') return [];
  const fired: PendingTrigger[] = [];
  for (const attack of event.attacks) {
    const object = tryObject(state, attack.oid);
    if (object?.zone !== 'battlefield') continue;
    const current = characteristicsOf(state, object.oid);
    const trainingCount = current.keywordAbilities.filter((k) => k.kind === 'training').length;
    if (trainingCount === 0) continue;
    const myPower = powerOf(state, object.oid);
    const hasGreater = event.attacks.some(
      (other) =>
        other.oid !== object.oid &&
        controllerOf(state, other.oid) === current.controller &&
        powerOf(state, other.oid) > myPower,
    );
    if (!hasGreater) continue;
    const sourceCard = copiableValuesOf(state, object.oid);
    for (let i = 0; i < trainingCount; i += 1) {
      fired.push({
        sourceOid: object.oid,
        sourceCard,
        index: sourceCard.abilities.length + i,
        condition: 'training',
        controller: current.controller,
        sourceCharacteristics: {
          colors: [...current.colors],
          subtypes: [...current.subtypes],
          keywords: [...current.keywords],
        },
        sourceBattlefieldIncarnation: object.incarnation ?? 0,
        sourceIncarnationAtStackCreation: object.incarnation ?? 0,
        training: { incarnation: object.incarnation ?? 0 },
      });
    }
  }
  return fired;
}

/** CR 702.130a-b: each instance of Afflict N triggers separately when that creature becomes blocked. */
function afflictFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'blockersDeclared') return [];
  const blockedAttackers = [
    ...new Set(event.blocks.filter((block) => block.blockers.length > 0).map((block) => block.attacker)),
  ];
  return blockedAttackers.flatMap((attackerOid): readonly PendingTrigger[] => {
    const object = tryObject(state, attackerOid);
    if (object?.zone !== 'battlefield') return [];
    const attack = state.combat?.attacks.find((entry) => entry.oid === attackerOid);
    const defendingPlayer = attack === undefined ? undefined : defendingPlayerOfAttack(state, attack);
    if (defendingPlayer === undefined) return [];
    const current = characteristicsOf(state, object.oid);
    const sourceCard = copiableValuesOf(state, object.oid);
    return current.keywordAbilities.flatMap((keyword, index): readonly PendingTrigger[] =>
      keyword.kind !== 'afflict'
        ? []
        : [
            {
              sourceOid: object.oid,
              sourceCard,
              index: sourceCard.abilities.length + index,
              condition: 'selfBecomesBlocked',
              controller: current.controller,
              sourceCharacteristics: {
                colors: [...current.colors],
                subtypes: [...current.subtypes],
                keywords: [...current.keywords],
              },
              sourceBattlefieldIncarnation: object.incarnation ?? 0,
              sourceIncarnationAtStackCreation: object.incarnation ?? 0,
              afflict: { count: keyword.count, defendingPlayer },
            },
          ],
    );
  });
}

function cascadeFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'spellCast') return [];
  const entry = state.stack.at(-1);
  if (entry?.oid !== event.oid) return [];
  const card = spellCard(state, entry);
  if (!card || !isCastable(card)) return [];
  const spellMv = manaValue(resolveX(card.manaCost, entry.x ?? 0));
  let instances = card.keywordAbilities?.filter(({ kind }) => kind === 'cascade').length ?? 0;
  const spellObj = tryObject(state, event.oid);
  const isColorlessSpell = card.devoid === true || card.colors.length === 0;
  if (spellObj?.castFromHand === true && isColorlessSpell) {
    for (const permOid of state.battlefield) {
      if (controllerOf(state, permOid) !== entry.controller) continue;
      const permCard = copiableValuesOf(state, permOid);
      if (
        permCard.kind === 'creature' &&
        permCard.grantSpellCascade !== undefined &&
        spellMv >= permCard.grantSpellCascade.minManaValue
      ) {
        instances += permCard.grantSpellCascade.count;
      }
    }
  }
  if (hasQuickEmblem(state, 'cascade') && (state.turn.spellsCastThisTurn?.[entry.controller] ?? 0) === 1) {
    instances += 1;
  }
  return Array.from({ length: instances }, () => ({
    sourceOid: event.oid,
    sourceCard: card,
    index: card.abilities.length,
    condition: 'cascade',
    controller: entry.controller,
    sourceCharacteristics: { colors: card.colors, subtypes: card.subtypes, keywords: card.keywords },
    cascadeManaValue: spellMv,
  }));
}

function recurrencesFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'zoneChanged' || event.from !== 'battlefield' || event.to !== 'graveyard') return [];
  const object = tryObject(state, event.oid);
  if (object?.zone !== 'graveyard' || object.lastKnownRecurrence === undefined) return [];
  const characteristics = object.lastKnownSourceCharacteristics;
  return object.lastKnownRecurrence
    .filter((recurrence) => !recurrence.hadCounter)
    .map((recurrence): PendingTrigger => ({
      sourceOid: event.oid,
      sourceCard: object.card,
      index: object.card.abilities.length,
      condition: recurrence.keyword,
      controller: object.lastKnownController ?? object.owner,
      sourceCharacteristics: characteristics ?? { colors: [], subtypes: [] },
      recurrence: {
        counter: recurrence.keyword === 'persist' ? 'minusOneMinusOne' : 'plusOnePlusOne',
        incarnation: object.incarnation ?? 0,
      },
    }));
}

function hauntFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (
    event.type !== 'zoneChanged' ||
    event.to !== 'graveyard' ||
    (event.from !== 'battlefield' && event.from !== 'stack')
  ) {
    return [];
  }
  const object = tryObject(state, event.oid);
  if (object?.zone !== 'graveyard' || object.lastKnownHaunt !== true) return [];
  const card = object.faceCard ?? object.card;
  return [
    {
      sourceOid: event.oid,
      sourceCard: card,
      index: card.abilities.length,
      condition: 'haunt',
      controller: object.lastKnownController ?? object.owner,
      sourceCharacteristics: object.lastKnownSourceCharacteristics ?? {
        colors: [...card.colors],
        subtypes: [...card.subtypes],
        keywords: [...card.keywords],
      },
      haunt: { incarnation: object.incarnation ?? 0 },
    },
  ];
}

function replicateFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'spellCast') return [];
  const entry = state.stack.find((item) => item.oid === event.oid && item.ability === null);
  if (entry === undefined || (entry.replicate ?? 0) <= 0) return [];
  const card = spellCard(state, entry);
  if (card === null || (card.kind !== 'instant' && card.kind !== 'sorcery')) return [];
  return [
    {
      sourceOid: event.oid,
      sourceCard: card,
      index: card.abilities.length,
      condition: 'replicate',
      controller: entry.controller,
      sourceCharacteristics: { colors: [], subtypes: [] },
      replicateTrigger: { spellOid: event.oid, copies: entry.replicate! },
    },
  ];
}

function evokeFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'permanentEntered') return [];
  const object = tryObject(state, event.oid);
  if (object?.zone !== 'battlefield' || object.evoked !== true) return [];
  return [
    {
      sourceOid: event.oid,
      sourceCard: object.card,
      index: object.card.abilities.length,
      condition: 'evoke',
      controller: object.controller,
      sourceCharacteristics: { colors: [], subtypes: [] },
      evokeSacrifice: { incarnation: object.incarnation ?? 0 },
    },
  ];
}

function suspendFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  const trigger = (oid: ObjectId, kind: 'tick' | 'cast', object: GameObject): readonly PendingTrigger[] => [
    {
      sourceOid: oid,
      sourceCard: object.card,
      index: object.card.abilities.length,
      condition: kind === 'tick' ? 'suspendTick' : 'suspendCast',
      controller: object.owner,
      sourceCharacteristics: { colors: [], subtypes: [] },
      suspendTrigger: { kind, incarnation: object.incarnation ?? 0 },
    },
  ];
  if (event.type === 'stepBegan' && event.step === 'upkeep') {
    return state.exile.flatMap((oid) => {
      const object = tryObject(state, oid);
      return object !== undefined && object.owner === event.active && isSuspended(object)
        ? trigger(oid, 'tick', object)
        : [];
    });
  }
  if (event.type === 'timeCounterRemoved' && event.remaining === 0) {
    const object = tryObject(state, event.oid);
    return object?.zone === 'exile' && suspendAbilityOf(object.card) !== undefined
      ? trigger(event.oid, 'cast', object)
      : [];
  }
  return [];
}

function echoFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'stepBegan' || event.step !== 'upkeep') return [];
  const fired: PendingTrigger[] = [];
  for (const oid of state.battlefield) {
    const object = tryObject(state, oid);
    if (object?.zone !== 'battlefield' || object.echoPending !== true) continue;
    const current = characteristicsOf(state, oid);
    if (current.controller !== event.active) continue;
    const echo = current.keywordAbilities.find((ability) => ability.kind === 'echo');
    if (echo?.kind !== 'echo') continue;
    fired.push({
      sourceOid: oid,
      sourceCard: object.card,
      index: object.card.abilities.length,
      condition: 'echo',
      controller: current.controller,
      sourceCharacteristics: {
        colors: [...current.colors],
        subtypes: [...current.subtypes],
        keywords: [...current.keywords],
      },
      echoTrigger: { incarnation: object.incarnation ?? 0, cost: echo.cost },
    });
  }
  return fired;
}

function vanishingFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type === 'stepBegan' && event.step === 'upkeep') {
    const fired: PendingTrigger[] = [];
    for (const oid of state.battlefield) {
      const object = tryObject(state, oid);
      if (object?.zone !== 'battlefield' || counterCount(object.counters, 'time') <= 0) continue;
      const current = characteristicsOf(state, oid);
      if (current.controller !== event.active) continue;
      if (!current.keywordAbilities.some((ability) => ability.kind === 'vanishing')) continue;
      fired.push({
        sourceOid: oid,
        sourceCard: object.card,
        index: object.card.abilities.length,
        condition: 'vanishingTick',
        controller: current.controller,
        sourceCharacteristics: {
          colors: [...current.colors],
          subtypes: [...current.subtypes],
          keywords: [...current.keywords],
        },
        vanishingTrigger: { kind: 'tick', incarnation: object.incarnation ?? 0 },
      });
    }
    return fired;
  }
  if (event.type === 'timeCounterRemoved' && event.remaining === 0) {
    const object = tryObject(state, event.oid);
    if (object?.zone !== 'battlefield') return [];
    const current = characteristicsOf(state, event.oid);
    if (!current.keywordAbilities.some((ability) => ability.kind === 'vanishing')) return [];
    return [
      {
        sourceOid: event.oid,
        sourceCard: object.card,
        index: object.card.abilities.length,
        condition: 'vanishingSacrifice',
        controller: current.controller,
        sourceCharacteristics: {
          colors: [...current.colors],
          subtypes: [...current.subtypes],
          keywords: [...current.keywords],
        },
        vanishingTrigger: { kind: 'sacrifice', incarnation: object.incarnation ?? 0 },
      },
    ];
  }
  return [];
}

function livingWeaponFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'permanentEntered') return [];
  const object = tryObject(state, event.oid);
  if (object?.zone !== 'battlefield') return [];
  const current = characteristicsOf(state, event.oid);
  const fired: PendingTrigger[] = [];
  const base = {
    sourceOid: event.oid,
    sourceCard: object.card,
    index: object.card.abilities.length,
    controller: current.controller,
    sourceCharacteristics: {
      colors: [...current.colors],
      subtypes: [...current.subtypes],
      keywords: [...current.keywords],
    },
    sourceBattlefieldIncarnation: object.incarnation ?? 0,
  };
  if (current.keywordAbilities.some((ability) => ability.kind === 'livingWeapon')) {
    fired.push({ ...base, condition: 'livingWeapon', livingWeapon: true });
  }
  if (current.keywordAbilities.some((ability) => ability.kind === 'forMirrodin')) {
    fired.push({ ...base, condition: 'forMirrodin', forMirrodin: true });
  }
  if (current.keywordAbilities.some((ability) => ability.kind === 'jobSelect')) {
    fired.push({ ...base, condition: 'jobSelect', jobSelect: true });
  }
  if (current.keywordAbilities.some((ability) => ability.kind === 'exploit')) {
    fired.push({ ...base, condition: 'exploit', exploitTrigger: { incarnation: object.incarnation ?? 0 } });
  }
  const partnerWith = current.keywordAbilities.find(
    (ability): ability is Extract<KeywordAbility, { readonly kind: 'partner' }> =>
      ability.kind === 'partner' && ability.partnerWith !== undefined,
  );
  if (partnerWith?.partnerWith !== undefined) {
    fired.push({
      ...base,
      condition: 'partnerWith',
      partnerWithTrigger: { incarnation: object.incarnation ?? 0, partnerWith: partnerWith.partnerWith },
    });
  }
  return fired;
}

function cumulativeUpkeepFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'stepBegan' || event.step !== 'upkeep') return [];
  const fired: PendingTrigger[] = [];
  for (const oid of state.battlefield) {
    const object = tryObject(state, oid);
    if (object?.zone !== 'battlefield') continue;
    const current = characteristicsOf(state, oid);
    if (current.controller !== event.active) continue;
    for (const ability of current.keywordAbilities) {
      if (ability.kind !== 'cumulativeUpkeep') continue;
      fired.push({
        sourceOid: oid,
        sourceCard: object.card,
        index: object.card.abilities.length,
        condition: 'cumulativeUpkeep',
        controller: current.controller,
        sourceCharacteristics: {
          colors: [...current.colors],
          subtypes: [...current.subtypes],
          keywords: [...current.keywords],
        },
        cumulativeUpkeepTrigger: { incarnation: object.incarnation ?? 0, ability },
      });
    }
  }
  return fired;
}

function stonehewerFrom(state: GameState, event: GameEvent): PendingTrigger | null {
  if (event.type !== 'permanentEntered') return null;
  const pool = state.momir?.stonehewerPool;
  if (pool === undefined || pool.length === 0) return null;
  const object = tryObject(state, event.oid);
  if (object?.zone !== 'battlefield') return null;
  if (object.token && object.momirToken !== true) return null;
  if (!isCreatureObject(state, event.oid)) return null;
  const controller = controllerOf(state, event.oid);
  return {
    sourceOid: stonehewerAvatarId(controller),
    sourceCard: object.card,
    index: 0,
    condition: 'stonehewer',
    controller,
    sourceCharacteristics: { colors: [], subtypes: [], keywords: [] },
    stonehewer: {
      creatureOid: event.oid,
      creatureIncarnation: object.incarnation ?? 0,
      manaValue: cardManaValue(copiableCardOf(object)),
    },
  };
}

export function triggersInterchangeable(left: PendingTrigger, right: PendingTrigger): boolean {
  if (left.condition !== right.condition) return false;
  const leftAbility = left.sourceCard.abilities[left.index];
  const rightAbility = right.sourceCard.abilities[right.index];
  if (leftAbility === undefined || rightAbility === undefined) {
    return (
      leftAbility === rightAbility && left.index === right.index && left.sourceCard.id === right.sourceCard.id
    );
  }
  return canonicalJson(leftAbility) === canonicalJson(rightAbility);
}

export function triggerOrderQuestion(
  state: GameState,
  fired: readonly PendingTrigger[],
  settled: readonly PendingTrigger[] = [],
): PendingTriggerOrder | null {
  for (const player of apnapOrder(state)) {
    const group = fired.filter((trigger) => trigger.controller === player);
    if (state.config.triggerOrderStops?.[player] !== true) continue;
    if (group.length < 2 || group.every((trigger) => triggersInterchangeable(trigger, group[0]!))) continue;
    const earlier = fired.slice(
      0,
      fired.findIndex((trigger) => trigger.controller === player),
    );
    const after = fired.filter((trigger) => trigger.controller !== player && !earlier.includes(trigger));
    return { player, before: [...settled, ...earlier], ordered: [], remaining: group, after };
  }
  return null;
}

/** Builds the rules-created trigger for the exact Siege that just reached zero defense. */
/** CR 714.2b: when one or more lore counters are put on a Saga, trigger each chapter reached. */
function sagaChaptersFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'countersPlaced' || event.counter !== 'lore' || event.count <= 0) return [];
  const object = tryObject(state, event.oid);
  if (object?.zone !== 'battlefield') return [];
  const sourceCard = copiableValuesOf(state, event.oid);
  if (
    (sourceCard.kind !== 'enchantment' && !(sourceCard.kind === 'land' && sourceCard.enchantment === true)) ||
    sourceCard.sagaChapters === undefined
  )
    return [];
  const after = counterCount(object.counters, 'lore');
  const before = Math.max(0, after - event.count);
  const current = characteristicsOf(state, event.oid);
  const controller = current.controller;
  const chapterCard: Card = {
    ...sourceCard,
    abilities: sourceCard.sagaChapters.map((chapter) => ({
      kind: 'triggered' as const,
      condition: 'selfEnters' as const,
      effects: chapter.effects,
    })),
  };
  const triggers: PendingTrigger[] = [];
  for (let chapterNum = before + 1; chapterNum <= after; chapterNum += 1) {
    sourceCard.sagaChapters.forEach((chapter, chapterIndex) => {
      if (!chapter.chapters.includes(chapterNum)) return;
      triggers.push({
        sourceOid: event.oid,
        sourceCard: chapterCard,
        index: chapterIndex,
        condition: 'selfEnters',
        controller,
        sourceCharacteristics: {
          colors: [...current.colors],
          subtypes: [...current.subtypes],
          keywords: [...current.keywords],
        },
        sourceBattlefieldIncarnation: object.incarnation ?? 0,
        sourceIncarnationAtStackCreation: object.incarnation ?? 0,
        sagaChapter: true,
      });
    });
  }
  return triggers;
}

function siegeDefeatFrom(state: GameState, event: GameEvent): PendingTrigger | null {
  if (event.type !== 'battleDefeated') return null;
  const object = tryObject(state, event.oid);
  const sourceCard = siegeValuesOf(state, event.oid);
  if (object?.zone !== 'battlefield' || object.siegeDefeatPending !== true || sourceCard === null) {
    return null;
  }
  const current = characteristicsOf(state, event.oid);
  return {
    sourceOid: event.oid,
    sourceCard,
    index: sourceCard.abilities.length,
    condition: 'siegeDefeated',
    controller: current.controller,
    sourceCharacteristics: {
      colors: [...current.colors],
      subtypes: [...current.subtypes],
      keywords: [...current.keywords],
    },
    sourceBattlefieldIncarnation: object.incarnation ?? 0,
    siegeDefeat: true,
  };
}

/**
 * The other permanents that left the battlefield in the same simultaneous
 * event as the departure at `index` (`Trace.departureCohorts`, #365).
 */
function cohortOf(trace: Trace, index: number): readonly ObjectId[] {
  const event = trace.events[index];
  if (event?.type !== 'zoneChanged' || event.from !== 'battlefield') return [];
  const range = trace.departureCohorts?.find(([start, end]) => index >= start && index < end);
  if (range === undefined) return [];
  return trace.events
    .slice(range[0], range[1])
    .flatMap((other) =>
      other.type === 'zoneChanged' && other.from === 'battlefield' && other.oid !== event.oid
        ? [other.oid]
        : [],
    );
}

function structuredConditions(trace: Trace, index: number, state: GameState): readonly ConditionMatch[] {
  const event = trace.events[index];
  if (event === undefined) return [];
  const previous = trace.events[index - 1];
  // The tap event emitted at arrival is for narration, not a tap transition (CR 603.2e).
  if (
    event.type === 'permanentTapped' &&
    previous?.type === 'permanentEntered' &&
    previous.oid === event.oid
  ) {
    return [];
  }
  if (event.type !== 'zoneChanged' || event.from !== 'battlefield')
    return structuredTriggerMatches(state, event, trace.damageBatches?.[index]);
  // Look back across the whole simultaneous departure, including sources that left first.
  const cohort = trace.departureCohorts?.find(([start, end]) => start <= index && index < end);
  const before = trace.beforeDepartures;
  if (before === undefined) return [];
  let first = cohort?.[0] ?? index;
  while (first < index && before[first] === undefined) first++;
  const beforeDeparture = before[first];
  return beforeDeparture === undefined
    ? []
    : structuredTriggerMatches(beforeDeparture, event).map((match) => ({ ...match, beforeDeparture }));
}

/**
 * Whether the event at `index` is the first creature card of one effect's move
 * from a library to its owner's graveyard.
 *
 * An effect that puts several cards there moves them one after another with
 * nothing emitted between, so the unbroken run of library-to-graveyard moves
 * of one owner's cards ending at `index` is one simultaneous event (CR 603.2c:
 * "one or more" triggers once for it). The run's first creature card is the one
 * that answers; a later creature card in the same run does not.
 */
function startsCreatureLibraryMove(trace: Trace, index: number): boolean {
  const event = trace.events[index];
  if (event?.type !== 'zoneChanged' || event.from !== 'library' || event.to !== 'graveyard') return false;
  const isCreatureCard = (at: number): boolean => {
    const moved = trace.events[at];
    if (moved?.type !== 'zoneChanged') return false;
    return hasCardType(trace.eventStates?.[at] ?? trace.state, moved.oid, 'creature');
  };
  if (!isCreatureCard(index)) return false;
  for (let at = index - 1; at >= 0; at--) {
    const earlier = trace.events[at];
    if (
      earlier?.type !== 'zoneChanged' ||
      earlier.from !== 'library' ||
      earlier.to !== 'graveyard' ||
      earlier.owner !== event.owner
    )
      return true;
    if (isCreatureCard(at)) return false;
  }
  return true;
}

function exertReflexiveTriggersFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'creatureExerted') return [];
  const object = tryObject(state, event.oid);
  if (object === undefined || object.zone !== 'battlefield') return [];
  const current = characteristicsOf(state, event.oid);
  const copied = copiableValuesOf(state, event.oid);
  const sourceCard: Card = { ...copied, abilities: [...current.abilities] };
  const triggers: PendingTrigger[] = [];
  for (const [index, ability] of sourceCard.abilities.entries()) {
    if (ability.kind !== 'exertOnAttack' || ability.effects.length === 0) continue;
    triggers.push({
      sourceOid: event.oid,
      sourceCard,
      index,
      condition: 'selfExerted',
      controller: event.player,
      sourceCharacteristics: current,
      sourceBattlefieldIncarnation: object.incarnation ?? 0,
      sourceIncarnationAtStackCreation: object.incarnation ?? 0,
    });
  }
  return triggers;
}

/**
 * Every printed trigger fired by the events from `from` onward, in the order
 * they belong on the stack.
 *
 * The watermark is an index into the trace's own events rather than state,
 * which is sound because `settle` is the only caller and never returns while an
 * event is unscanned.
 */
export function collectTriggers(trace: Trace, from: number): readonly PendingTrigger[] {
  let fired: readonly PendingTrigger[] = [];
  // CR 701.17b's half of `selfDiesNotSacrificed`, carried forward across the
  // scan rather than looked up per event, because a sacrifice is two events:
  // `permanentSacrificed` is emitted and the `zoneChanged` follows it
  // (`reduce.ts`). The id is *consumed* when its zone change is read, so a
  // permanent sacrificed, returned and then destroyed inside one scan window
  // gets the right answer both times — a plain accumulating set would call the
  // second death a sacrifice too.
  const sacrificed = new Set<ObjectId>();
  const firedOnce = new Set<string>();
  for (const [offset, event] of trace.events.slice(from).entries()) {
    const eventIndex = from + offset;
    const eventState = trace.eventStates?.[eventIndex] ?? trace.state;
    const state = eventState;
    if (event.type === 'permanentSacrificed') sacrificed.add(event.oid);
    if (
      event.type === 'zoneChanged' &&
      event.departingBattlefieldIncarnation !== undefined &&
      (event.departingCreaturePower !== undefined || event.departingCreatureToughness !== undefined)
    ) {
      const departingBattlefieldIncarnation = event.departingBattlefieldIncarnation;
      const departingCharacteristics = {
        ...(event.departingCreaturePower === undefined
          ? {}
          : { triggeringCreaturePower: event.departingCreaturePower }),
        ...(event.departingCreatureToughness === undefined
          ? {}
          : { triggeringCreatureToughness: event.departingCreatureToughness }),
      };
      fired = fired.map((trigger) =>
        trigger.triggeringCreature === event.oid &&
        trigger.triggeringCreatureIncarnation === departingBattlefieldIncarnation
          ? { ...trigger, ...departingCharacteristics }
          : trigger,
      );
    }
    fired = [...fired, ...delayedZoneChangesFrom(state, event)];
    fired = [
      ...fired,
      ...tokenLinkedExilesFrom(state, event).filter(
        (trigger) => !fired.some((earlier) => earlier.tokenLinkedExile?.id === trigger.tokenLinkedExile?.id),
      ),
    ];
    fired = [...fired, ...attackDebuffsFrom(state, event)];
    fired = [...fired, ...emblemTriggersFrom(state, event)];
    fired = [...fired, ...quickEmblemTriggersFrom(state, event)];
    // Keranos, God of Storms: reveal the first card drawn on each of your turns.
    if (
      event.type === 'cardDrawn' &&
      state.turn.number > 0 &&
      state.turn.active === event.player &&
      state.turn.cardsDrawnThisTurn?.[event.player] === 1
    ) {
      const drawnObj = lookupObject(state.objects, event.oid);
      if (drawnObj !== undefined) {
        const isLand = drawnObj.card.kind === 'land';
        for (const sourceOid of state.battlefield) {
          if (controllerOf(state, sourceOid) !== event.player) continue;
          const hasKeranos = abilitiesOf(state, sourceOid).some(
            (ab) =>
              ab.kind === 'staticPlayerRule' && ab.rule === 'revealFirstDrawEachTurnLandDrawsNonlandDamages',
          );
          if (!hasKeranos) continue;
          const syntheticCard = parseCard({
            kind: 'enchantment',
            id: `keranos-reveal-${sourceOid}`,
            name: lookupObject(state.objects, sourceOid)?.card.name ?? 'Keranos',
            rarity: 'mythic',
            set: { code: 'JOU', collectorNumber: 151 },
            manaCost: {},
            abilities: [
              {
                kind: 'triggered',
                condition: 'structured',
                event: { kind: 'draws', controller: 'you' },
                effects: isLand
                  ? [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }]
                  : [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
              },
            ],
          });
          fired = [
            ...fired,
            {
              sourceOid,
              sourceCard: syntheticCard,
              index: 0,
              condition: 'structured',
              controller: event.player,
              sourceCharacteristics: { colors: ['U', 'R'], subtypes: ['God'], keywords: [] },
            },
          ];
        }
      }
    }
    fired = [...fired, ...damageRetaliationsFrom(state, event)];
    const siegeDefeat = siegeDefeatFrom(state, event);
    if (siegeDefeat !== null) fired = [...fired, siegeDefeat];
    fired = [...fired, ...sagaChaptersFrom(state, event)];
    fired = [...fired, ...cascadeFrom(state, event)];
    fired = [...fired, ...replicateFrom(state, event)];
    fired = [...fired, ...livingWeaponFrom(state, event)];
    const stonehewer = stonehewerFrom(state, event);
    if (stonehewer !== null) fired = [...fired, stonehewer];
    fired = [
      ...fired,
      ...recurrencesFrom(state, event),
      ...hauntFrom(state, event),
      ...suspendFrom(state, event),
      ...evokeFrom(state, event),
      ...echoFrom(state, event),
      ...cumulativeUpkeepFrom(state, event),
      ...vanishingFrom(state, event),
    ];
    fired = [...fired, ...renownFrom(state, event)];
    fired = [...fired, ...evolveFrom(state, event)];
    fired = [...fired, ...graftFrom(state, event)];
    fired = [...fired, ...annihilatorFrom(state, event)];
    fired = [...fired, ...exertReflexiveTriggersFrom(state, event)];
    fired = [...fired, ...afflictFrom(state, event)];
    fired = [...fired, ...bushidoFrom(state, event)];
    fired = [...fired, ...flankingFrom(state, event)];
    fired = [...fired, ...soulshiftFrom(state, event)];
    fired = [...fired, ...afterlifeFrom(state, event)];
    fired = [...fired, ...mobilizeFrom(state, event)];
    fired = [...fired, ...mentorFrom(state, event)];
    fired = [...fired, ...trainingFrom(state, event)];
    fired = [...fired, ...delayedCounterPlacementsFrom(state, event)];
    fired = [...fired, ...delayedTokenDeparturesFrom(state, event)];
    fired = [...fired, ...delayedSpellCopiesFrom(state, event)];
    fired = [...fired, ...delayedReboundsFrom(state, event)];
    fired = [...fired, ...encodedCiphersFrom(state, event)];
    fired = [...fired, ...delayedCreatureDeathsFrom(state, event)];
    fired = [...fired, ...delayedLifeGainLossFrom(state, event)];
    fired = [...fired, ...delayedOpponentGraveyardLifeLossFrom(state, event)];
    fired = [...fired, ...delayedLifeGainLossFrom(state, event), ...delayedDeathLifeGainFrom(state, event)];
    fired = [...fired, ...turnDelayedTriggersFrom(state, event)];
    // A real cast is recorded as the physical card's move to the stack and
    // then `spellCast`, adjacently (`pushSpell`). A copied-card cast emits only
    // `spellCast` (`pushCopiedCardSpell`). Reading that public event sequence
    // keeps cast origin attributable without widening GameEvent or the replay
    // schema, and the id/to checks reject unrelated preceding zone changes.
    const previous = trace.events[from + offset - 1];
    const castFromGraveyard =
      event.type === 'spellCast' &&
      previous?.type === 'zoneChanged' &&
      previous.oid === event.oid &&
      previous.from === 'graveyard' &&
      previous.to === 'stack';
    const namedMatches = conditionsFrom(
      state,
      event,
      sacrificed,
      castFromGraveyard,
      cohortOf(trace, eventIndex),
      startsCreatureLibraryMove(trace, eventIndex),
      event.type === 'manaProduced' &&
        previous?.type === 'permanentTapped' &&
        previous.oid === event.sourceOid &&
        tryObject(state, event.sourceOid) !== undefined &&
        hasCardType(state, event.sourceOid, 'land'),
    );
    for (const match of namedMatches) {
      if (match.condition !== 'selfBecomesTargetByOpponent' || match.triggeringStackObject === undefined) {
        continue;
      }
      const object = tryObject(eventState, match.oid);
      if (object?.zone !== 'battlefield') continue;
      const current = characteristicsOf(eventState, object.oid);
      const sourceCard = copiableValuesOf(eventState, object.oid);
      for (const [index, keyword] of current.keywordAbilities.entries()) {
        if (keyword.kind !== 'ward') continue;
        fired = [
          ...fired,
          {
            sourceOid: object.oid,
            sourceCard,
            index: sourceCard.abilities.length + index,
            condition: 'selfBecomesTargetByOpponent',
            controller: current.controller,
            sourceCharacteristics: {
              colors: [...current.colors],
              subtypes: [...current.subtypes],
              keywords: [...current.keywords],
            },
            sourceBattlefieldIncarnation: object.incarnation ?? 0,
            sourceIncarnationAtStackCreation: object.incarnation ?? 0,
            ward: {
              ...(keyword.mana === undefined ? {} : { mana: keyword.mana }),
              ...(keyword.payLife === undefined ? {} : { payLife: keyword.payLife }),
              ...(keyword.discardCards === undefined ? {} : { discardCards: keyword.discardCards }),
              ...(keyword.sacrificePermanent === undefined
                ? {}
                : { sacrificePermanent: keyword.sacrificePermanent }),
              triggeringStackObject: match.triggeringStackObject,
            },
          },
        ];
      }
    }
    for (const match of [...namedMatches, ...structuredConditions(trace, eventIndex, eventState)]) {
      const state = match.beforeDeparture ?? eventState;
      const object = tryObject(state, match.oid);
      const destinationZoneTrigger =
        match.condition === 'selfPutIntoGraveyardFromAnywhere' ||
        match.condition === 'selfPutIntoGraveyardFromLibrary' ||
        match.condition === 'selfPutIntoHandFromGraveyard' ||
        match.condition === 'selfIsCycled';
      const sourceCastTrigger = match.condition === 'youCastThisSpell' && object?.zone === 'stack';
      const graveyardSourceTrigger =
        (match.condition === 'controlledLandSubtypeEnters' ||
          match.condition === 'controlledLandEnters' ||
          match.condition === 'combatDamageDealtToYouOrPlaneswalkerYouControl' ||
          match.condition === 'opponentDealtDamageBySpellOrPlaneswalkerYouControl' ||
          match.condition === 'youCastSpell' ||
          match.condition === 'structured') &&
        object?.zone === 'graveyard';
      const exileSourceTrigger = match.condition === 'structured' && object?.zone === 'exile';
      const commandSourceTrigger = match.condition === 'structured' && object?.zone === 'command';
      const controller = sourceCastTrigger
        ? object.controller
        : destinationZoneTrigger || graveyardSourceTrigger || exileSourceTrigger || commandSourceTrigger
          ? (object?.owner ?? null)
          : controllerAsTriggered(state, match.oid);
      if (object === undefined || controller === null) continue;
      // Most candidates print no trigger for this condition at all: an arrival
      // names every permanent on its controller's side (`conditionsFrom`), and
      // a battlefield of Goblin tokens has nothing to say about it. On the
      // battlefield the abilities read below are `characteristicsOf`'s, which
      // `abilitiesOf` returns too (plus emblem mana abilities, never
      // triggered), so this skips exactly the candidates the loop would skip —
      // before the layer lookups that made each arrival cost the whole board
      // (#307).
      if (
        object.zone === 'battlefield' &&
        !graveyardSourceTrigger &&
        !abilitiesOf(state, match.oid).some(
          (ability) => ability.kind === 'triggered' && ability.condition === match.condition,
        )
      ) {
        continue;
      }
      const current =
        object.zone === 'battlefield' || destinationZoneTrigger
          ? characteristicsOf(state, match.oid)
          : undefined;
      const copied =
        graveyardSourceTrigger || exileSourceTrigger || commandSourceTrigger
          ? copiableValuesOf(state, match.oid)
          : object.zone === 'battlefield' || destinationZoneTrigger
            ? copiableValuesOf(state, match.oid)
            : lastKnownCopiableCardOf(object);
      const sourceCharacteristics =
        graveyardSourceTrigger || exileSourceTrigger || commandSourceTrigger || sourceCastTrigger
          ? { colors: [...copied.colors], subtypes: [...copied.subtypes], keywords: [...copied.keywords] }
          : (current ?? object.lastKnownSourceCharacteristics);
      if (sourceCharacteristics === undefined) continue;
      const sourceCard: Card =
        graveyardSourceTrigger || exileSourceTrigger || commandSourceTrigger || sourceCastTrigger
          ? copied
          : current === undefined
            ? { ...copied, abilities: [...(object.lastKnownAbilities ?? copied.abilities)] }
            : { ...copied, abilities: [...current.abilities] };
      for (const [index, ability] of sourceCard.abilities.entries()) {
        if (ability.kind !== 'triggered' || ability.condition !== match.condition) continue;
        if (
          (ability.condition === 'selfTransformsInto' ||
            (ability.condition === 'selfEntersOrTransformsInto' && match.transformedToName !== undefined)) &&
          ability.transformsIntoName !== match.transformedToName
        ) {
          continue;
        }
        if (match.structuredIndex !== undefined && index !== match.structuredIndex) continue;
        if (isOpponentCreatureDiesReturnAbility(ability) !== (match.opponentCreatureDeathReturn === true)) {
          continue;
        }
        if (
          isReturnOwnedCreatureUnlessOpponentPaysLifeAbility(ability) !==
          (match.ownedCreatureDeathReturn === true)
        ) {
          continue;
        }
        if (
          (ability.opponentMaySacrificeCreatureThenTapAndCounterSelf === true) !==
          (match.opponentSacrificeCombat === true)
        ) {
          continue;
        }
        if (
          (ability.enchantedControllerDrawStepAdditionalDraw === true) !==
          (match.enchantedControllerDrawStep === true)
        ) {
          continue;
        }
        if (match.noncombatDamage === true && ability.includesNoncombatDamage !== true) continue;
        if (
          ability.blockedCreatureKeyword !== undefined &&
          match.blockedCreatureKeywords?.includes(ability.blockedCreatureKeyword) !== true
        ) {
          continue;
        }
        if (
          ability.attackerExcludeKeyword !== undefined &&
          match.attackingCreatureKeywords?.includes(ability.attackerExcludeKeyword) === true
        ) {
          continue;
        }
        if (
          ability.damageSourceColors !== undefined &&
          !ability.damageSourceColors.some((color) => match.damageSourceColors?.includes(color) === true)
        ) {
          continue;
        }
        const isFilteredAttackMatch = match.attackingCreatureSubtypes !== undefined;
        const isFilteredAttackAbility = ability.attackingCreatureSubtype !== undefined;
        if (isFilteredAttackMatch !== isFilteredAttackAbility) continue;
        if (
          isFilteredAttackMatch &&
          match.attackingCreatureSubtypes?.includes(ability.attackingCreatureSubtype!) !== true
        ) {
          continue;
        }
        if (
          match.condition === 'youCastSpell' &&
          (match.castFromGraveyard === true) !==
            (ability.castFromGraveyardByAnyPlayer === true || ability.castFromGraveyard === true)
        ) {
          continue;
        }
        if (
          ability.castFromGraveyard === true &&
          (match.triggeringPlayer !== controller || match.triggeringOwner !== controller)
        ) {
          continue;
        }
        if (ability.castOfChosenCreatureType === true) {
          const chosenType = object.chosenCreatureType;
          if (chosenType === undefined || match.castCreatureSubtypes?.includes(chosenType) !== true) {
            continue;
          }
        }
        if (ability.condition === 'opponentDealtDamageByControlledSource') {
          const filter = ability.damageSourceFilter;
          if (
            filter === undefined ||
            match.damageSourceController !== controller ||
            match.damageSourceColors?.some((c) => filter.colors.includes(c)) !== true
          ) {
            continue;
          }
          const types = match.damageSourceCardTypes ?? [];
          const matchesKind =
            (filter.instantOrSorcerySpells === true &&
              (types.includes('instant') || types.includes('sorcery'))) ||
            (filter.planeswalkers === true && types.includes('planeswalker'));
          if (!matchesKind) continue;
        }
        if (isSourceLinkedMatchingPlayCompletionAbility(ability)) {
          const playedName = match.triggeringCardName;
          const hasMatchingLink =
            playedName !== undefined &&
            (object.linkedExile ?? []).some((reference) => {
              const linked = tryObject(state, reference.oid);
              return (
                linked?.zone === 'exile' &&
                linked.linkedExileId === reference.linkId &&
                linked.card.name === playedName
              );
            });
          if (!hasMatchingLink) continue;
        }
        if (
          (match.controllerWasDealtDamage === true) !==
          (ability.controllerDamageRemovesSourceCounter !== undefined)
        ) {
          continue;
        }
        if (
          ability.triggeringPlayerIsEnchantedCreatureController === true &&
          (match.triggeringPlayer === undefined ||
            object.attachedTo === undefined ||
            controllerOf(state, object.attachedTo) !== match.triggeringPlayer)
        ) {
          continue;
        }
        if (
          ability.triggeringPlayerIsOpponent === true &&
          (match.triggeringPlayer === undefined || match.triggeringPlayer === controller)
        ) {
          continue;
        }
        if (
          ability.triggeringPlayerIsChosenPlayer === true &&
          (match.triggeringPlayer === undefined || object.chosenPlayer !== match.triggeringPlayer)
        ) {
          continue;
        }
        if (ability.tappedLandIsNonbasic === true && match.tappedLandIsNonbasic !== true) continue;
        if (
          ability.tappedLandSubtype !== undefined &&
          (match.triggeringCreature === undefined ||
            !hasSubtype(state, match.triggeringCreature, ability.tappedLandSubtype))
        ) {
          continue;
        }
        if (
          ability.triggeringPlayerHandAtMost !== undefined &&
          (match.triggeringPlayer === undefined ||
            state.players[match.triggeringPlayer].hand.length > ability.triggeringPlayerHandAtMost)
        ) {
          continue;
        }
        if (
          match.condition === 'controlledLandSubtypeEnters' &&
          (ability.landSubtype === undefined ||
            match.enteredLandSubtypes?.includes(ability.landSubtype) !== true ||
            (ability.triggerZone === 'graveyard'
              ? object.zone !== 'graveyard'
              : object.zone !== 'battlefield'))
        ) {
          continue;
        }
        if (
          (match.condition === 'structured' || match.condition === 'controlledLandEnters') &&
          (ability.event?.kind === 'hauntedCreatureDies'
            ? object.zone !== 'exile' &&
              !(ability.event.orSelfEnters === true && object.zone === 'battlefield')
            : ability.triggerZone === 'graveyard'
              ? object.zone !== 'graveyard'
              : ability.triggerZone === 'commandOrBattlefield'
                ? object.zone !== 'battlefield' && object.zone !== 'command'
                : object.zone !== 'battlefield')
        ) {
          continue;
        }
        if (
          (match.condition === 'anotherControlledCreatureSubtypeEnters' ||
            match.condition === 'subtypeCreatureDealsDamageToYou') &&
          (ability.creatureSubtype === undefined ||
            match.enteredCreatureSubtypes?.includes(ability.creatureSubtype) !== true)
        ) {
          continue;
        }
        if (
          match.condition === 'equippedCreatureDies' &&
          ability.equippedCreatureSubtype !== undefined &&
          match.enteredCreatureSubtypes?.includes(ability.equippedCreatureSubtype) !== true
        ) {
          continue;
        }
        if (!interveningIfHolds(state, ability, match.oid, controller, match.triggeringCreature)) continue;
        if (ability.triggerOnceEachTurn === true) {
          const onceKey = `${String(match.oid)}:${String(object.incarnation ?? 0)}:${String(index)}`;
          if ((state.turn.triggeredOnceThisTurn ?? []).includes(onceKey) || firedOnce.has(onceKey)) {
            continue;
          }
          firedOnce.add(onceKey);
        }
        // CR 702.95a's intervening "if": both creatures are unpaired. Checked as the
        // trigger fires; `answerSoulbondPair` checks it again as the ability resolves.
        if (isSoulbondAbility(ability)) {
          const partners = pairCandidates(state, match.oid, controller);
          if (
            match.triggeringCreature === undefined
              ? partners.length === 0
              : !partners.includes(match.triggeringCreature)
          )
            continue;
        }
        if (
          ability.spellColors !== undefined &&
          !ability.spellColors.some((color) => match.spellColors?.includes(color) === true)
        ) {
          continue;
        }
        const bloodthirstGrant = ability.castCreatureSpellGainsBloodthirst;
        if (
          bloodthirstGrant !== undefined &&
          (match.castCreatureSpell === undefined ||
            match.castCreatureSubtypes?.includes(bloodthirstGrant.subtype) !== true)
        ) {
          continue;
        }
        if (ability.spellIsMulticolored === true && (match.spellColors?.length ?? 0) < 2) continue;
        if (ability.spellIsColorless === true && match.spellColors?.length !== 0) continue;
        if (ability.spellIsHistoric === true && match.spellIsHistoric !== true) continue;
        if (ability.ifHistoric === true && match.departedWasHistoric !== true) continue;
        if (ability.spellWasKicked === true && match.spellWasKicked !== true) continue;
        const chosenColorCount =
          ability.spellSharesChosenColors === true
            ? (match.spellColors?.filter((color) => object.chosenColors?.includes(color) === true).length ??
              0)
            : undefined;
        if (ability.spellSharesChosenColors === true && chosenColorCount === 0) continue;
        const allSourceLinkedExile =
          object.zone === 'battlefield' ? object.linkedExile : object.lastKnownLinkedExile;
        const sourceLinkedExile = isSourceLinkedMatchingPlayCompletionAbility(ability)
          ? (allSourceLinkedExile ?? []).filter((reference) => {
              const linked = tryObject(state, reference.oid);
              return (
                linked?.zone === 'exile' &&
                linked.linkedExileId === reference.linkId &&
                linked.card.name === match.triggeringCardName
              );
            })
          : allSourceLinkedExile;
        const sourceBattlefieldIncarnation =
          object.zone === 'battlefield' ? (object.incarnation ?? 0) : undefined;
        const sourceIncarnationAtStackCreation = object.incarnation ?? 0;
        const triggeringCreature =
          match.triggeringCreature === undefined ? undefined : tryObject(state, match.triggeringCreature);
        if (
          match.triggeringCreature !== undefined &&
          (triggeringCreature === undefined ||
            (match.triggeringCreatureIncarnation === undefined && triggeringCreature.zone !== 'battlefield'))
        ) {
          throw new Error(
            `${match.condition} retained ${match.triggeringCreature}, which was not a battlefield object when it triggered`,
          );
        }
        const builtTrigger: PendingTrigger = {
          sourceOid: match.oid,
          sourceCard,
          index,
          condition: match.condition,
          controller,
          ...(match.triggeringCreature === undefined
            ? {}
            : {
                triggeringCreature: match.triggeringCreature,
                triggeringCreatureIncarnation:
                  match.triggeringCreatureIncarnation ?? triggeringCreature?.incarnation ?? 0,
                ...(match.triggeringCreaturePower === undefined
                  ? {}
                  : { triggeringCreaturePower: match.triggeringCreaturePower }),
                ...(match.triggeringCreatureToughness === undefined
                  ? {}
                  : { triggeringCreatureToughness: match.triggeringCreatureToughness }),
              }),
          ...(match.triggeringPlayer === undefined ? {} : { triggeringPlayer: match.triggeringPlayer }),
          ...(match.enchantedPermanent !== undefined
            ? {
                enchantedPermanent: match.enchantedPermanent,
                enchantedPermanentIncarnation: match.enchantedPermanentIncarnation ?? 0,
              }
            : isSacrificeEnchantedPermanentUnlessControllerPaysManaValueAbility(ability) &&
                object.attachedTo !== undefined
              ? {
                  enchantedPermanent: object.attachedTo,
                  enchantedPermanentIncarnation: tryObject(state, object.attachedTo)?.incarnation ?? 0,
                }
              : {}),
          ...(match.triggeringDamageAmount === undefined
            ? {}
            : { triggeringDamageAmount: match.triggeringDamageAmount }),
          ...(match.triggeringLifeLossAmount === undefined
            ? {}
            : { triggeringLifeLossAmount: match.triggeringLifeLossAmount }),
          ...(match.x === undefined ? {} : { x: match.x }),
          ...(chosenColorCount === undefined ? {} : { triggeringSpellChosenColorCount: chosenColorCount }),
          ...(match.chosenPlayer === undefined ? {} : { chosenPlayer: match.chosenPlayer }),
          ...(match.triggeringStackObject === undefined
            ? {}
            : { triggeringStackObject: match.triggeringStackObject }),
          sourceCharacteristics: {
            colors: [...sourceCharacteristics.colors],
            subtypes: [...sourceCharacteristics.subtypes],
            keywords: [...(sourceCharacteristics.keywords ?? sourceCard.keywords)],
            ...('counters' in sourceCharacteristics && sourceCharacteristics.counters !== undefined
              ? { counters: { ...sourceCharacteristics.counters } }
              : {}),
          },
          ...(sourceBattlefieldIncarnation === undefined ? {} : { sourceBattlefieldIncarnation }),
          sourceIncarnationAtStackCreation,
          ...(sourceLinkedExile === undefined ? {} : { sourceLinkedExile: [...sourceLinkedExile] }),
          ...(bloodthirstGrant === undefined || match.castCreatureSpell === undefined
            ? {}
            : { bloodthirstGrant: { spell: match.castCreatureSpell, count: bloodthirstGrant.count } }),
        };
        let copies = 1;
        if (event.type === 'permanentEntered' && object.zone === 'battlefield') {
          const enteredObj = tryObject(state, event.oid);
          if (enteredObj?.zone === 'battlefield' && controllerOf(state, event.oid) === controller) {
            const enteredSubtypes = characteristicsOf(state, event.oid).subtypes;
            for (const doublerOid of state.battlefield) {
              if (controllerOf(state, doublerOid) !== controller) continue;
              for (const ab of abilitiesOf(state, doublerOid)) {
                if (
                  ab.kind === 'staticPlayerRule' &&
                  ab.rule === 'doubleControlledSubtypeEntryTriggers' &&
                  ab.triggerSubtype !== undefined &&
                  enteredSubtypes.includes(ab.triggerSubtype)
                ) {
                  copies += 1;
                }
              }
            }
          }
          if (
            hasCardType(eventState, event.oid, 'artifact') ||
            hasCardType(eventState, event.oid, 'creature')
          ) {
            copies += staticPlayerRuleInstances(
              eventState,
              controller,
              'artifactOrCreatureEtbTriggersAdditionalTime',
            ).length;
          }
          copies += staticPlayerRuleInstances(
            eventState,
            controller,
            'permanentEtbTriggersAdditionalTime',
          ).length;
        }
        if (
          event.type === 'damageDealt' &&
          object.zone === 'battlefield' &&
          event.target.kind === 'permanent' &&
          event.amount > 0 &&
          tryObject(eventState, event.target.oid)?.zone === 'battlefield' &&
          controllerOf(eventState, event.target.oid) === controller &&
          wasCreature(eventState, event.target.oid)
        ) {
          copies += staticPlayerRuleInstances(
            eventState,
            controller,
            'controlledCreatureDamageTriggersAdditionalTime',
          ).length;
        }
        for (let c = 0; c < copies; c += 1) fired = [...fired, builtTrigger];
      }
    }
  }
  return orderTriggers(trace.state, fired);
}

/**
 * Every triggered ability that would fire if `attacks` were declared now.
 *
 * A forecast rather than a record: nothing is emitted, no state moves, and the
 * caller is a bot policy deciding whether an attack is worth making. It exists
 * so that question is answered by the matcher that will actually answer it a
 * moment later (`conditionsFrom`'s `attackersDeclared` arm, plus
 * `collectTriggers`' printed-ability filter) rather than by a second list of
 * attack-shaped condition names kept in another package. Six conditions reach
 * an attacking creature and one of them sits on an Aura attached to it; a
 * seventh added to the matcher is answered here the day it is added, which a
 * copied list is not.
 *
 * The declaration is hypothetical, so the two conditions that read the shape of
 * the whole declaration — `selfAttacksAlone` and `selfAndThreeOthersAttack` —
 * answer for the list passed in and not for the attack the policy eventually
 * makes. A policy asking about one creature at a time therefore hears "attacks
 * alone" answered yes; that is the permissive direction, and the cost of being
 * wrong is one attack made rather than one attack missed.
 */
export function attackDeclarationTriggers(
  state: GameState,
  player: PlayerId,
  attacks: readonly Attack[],
): readonly PendingTrigger[] {
  return collectTriggers({ state, events: [{ type: 'attackersDeclared', player, attacks }] }, 0);
}

/** Every CR 603.8 ability whose current board condition is true and not already stacked. */
export function collectStateTriggers(state: GameState): readonly PendingTrigger[] {
  const fired: PendingTrigger[] = [];
  for (const sourceOid of state.battlefield) {
    const object = tryObject(state, sourceOid);
    if (object === undefined) continue;
    const controller = controllerOf(state, sourceOid);
    const current = characteristicsOf(state, sourceOid);
    const sourceCard: Card = { ...copiableValuesOf(state, sourceOid), abilities: [...current.abilities] };
    for (const [index, ability] of sourceCard.abilities.entries()) {
      if (ability.kind !== 'stateTriggered') continue;
      const alreadyOnStack = state.stack.some(
        (entry) =>
          entry.ability?.sourceOid === sourceOid &&
          entry.ability.index === index &&
          entry.sourceBattlefieldIncarnation === (object.incarnation ?? 0),
      );
      if (alreadyOnStack) continue;
      const condition = ability.condition;
      if (condition.kind === 'selfLoyaltyAtMost') {
        if (counterCount(object.counters, 'loyalty') > condition.count) continue;
      } else if (condition.kind === 'selfCountersAtLeast') {
        if (counterCount(object.counters, condition.counter) < condition.count) continue;
      } else if (condition.kind === 'controllerIsNotOwner') {
        if (controller === object.owner) continue;
      } else {
        const hasRequiredCounter = state.battlefield.some(
          (candidate) =>
            controllerOf(state, candidate) === controller &&
            counterCount(lookupObject(state.objects, candidate)!.counters, condition.counter) > 0,
        );
        if (hasRequiredCounter) continue;
      }
      fired.push({
        sourceOid,
        sourceCard,
        index,
        condition: condition.kind,
        controller,
        sourceCharacteristics: {
          colors: [...current.colors],
          subtypes: [...current.subtypes],
        },
        sourceBattlefieldIncarnation: object.incarnation ?? 0,
        ...(object.linkedExile === undefined ? {} : { sourceLinkedExile: [...object.linkedExile] }),
      });
    }
  }
  return fired;
}

function tokenLinkedExilesFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'zoneChanged' || event.from !== 'battlefield') return [];
  return (state.tokenLinkedExiles ?? [])
    .filter(
      (reference) =>
        !reference.triggered &&
        reference.tokens.some(
          (token) => token.oid === event.oid && token.incarnation === event.departingBattlefieldIncarnation,
        ),
    )
    .map((reference) => ({
      sourceOid: reference.sourceOid,
      sourceCard: reference.sourceCard,
      index: reference.sourceAbilityIndex,
      controller: reference.controller,
      condition: 'selfLeavesBattlefield' as const,
      sourceCharacteristics: {
        colors: [...reference.sourceCard.colors],
        subtypes: 'subtypes' in reference.sourceCard ? [...reference.sourceCard.subtypes] : [],
      },
      tokenLinkedExile: reference,
    }));
}

/** Delayed records due on this exact step-begin event. */
function delayedZoneChangesFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'stepBegan' || (event.step !== 'end' && event.step !== 'upkeep')) return [];
  return (state.delayedZoneChanges ?? [])
    .filter((delayed) => {
      if (delayed.dueTurn > event.turn) return false;
      if ('when' in delayed && delayed.when === 'nextControllerUpkeep') {
        return event.step === 'upkeep' && event.active === delayed.controller;
      }
      return event.step === 'end';
    })
    .map((delayed): PendingTrigger => ({
      sourceOid: delayed.sourceOid,
      sourceCard: delayed.sourceCard,
      index: delayed.sourceAbilityIndex,
      condition:
        'when' in delayed && delayed.when === 'nextControllerUpkeep'
          ? 'beginningOfYourUpkeep'
          : 'beginningOfEndStep',
      controller: delayed.controller,
      sourceCharacteristics: {
        colors: [...delayed.sourceCard.colors],
        subtypes: 'subtypes' in delayed.sourceCard ? [...delayed.sourceCard.subtypes] : [],
      },
      delayedZoneChange: delayed,
    }));
}

/** Delayed counter records due on this exact end-step-begin event. */
function delayedCounterPlacementsFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'stepBegan' || event.step !== 'end') return [];
  return (state.delayedCounterPlacements ?? [])
    .filter((delayed) => delayed.dueTurn <= event.turn)
    .map((delayed): PendingTrigger => ({
      sourceOid: delayed.sourceOid,
      sourceCard: delayed.sourceCard,
      index: delayed.sourceAbilityIndex,
      condition: 'beginningOfEndStep',
      controller: delayed.controller,
      sourceCharacteristics: {
        colors: [...delayed.sourceCard.colors],
        subtypes: 'subtypes' in delayed.sourceCard ? [...delayed.sourceCard.subtypes] : [],
      },
      delayedCounterPlacement: delayed,
    }));
}

function delayedTokenDeparturesFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'stepBegan') return [];
  return (state.delayedTokenDepartures ?? [])
    .filter(
      (delayed) =>
        delayed.dueTurn <= event.turn &&
        event.step === (delayed.when === 'nextEndStep' ? 'end' : 'endCombat'),
    )
    .map((delayed): PendingTrigger => ({
      sourceOid: delayed.sourceOid,
      sourceCard: delayed.sourceCard,
      index: delayed.sourceAbilityIndex,
      condition: 'beginningOfEndStep',
      controller: delayed.controller,
      sourceCharacteristics: {
        colors: [...delayed.sourceCard.colors],
        subtypes: 'subtypes' in delayed.sourceCard ? [...delayed.sourceCard.subtypes] : [],
      },
      delayedTokenDeparture: delayed,
    }));
}

/** Controller-bound, one-shot triggers created by Chandra's resolved effect, plus turn-long copy listeners. */
function delayedSpellCopiesFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'spellCast') return [];
  const spell = tryObject(state, event.oid);
  if (spell?.card.kind !== 'instant' && spell?.card.kind !== 'sorcery') return [];
  const oneShot = (state.delayedSpellCopies ?? [])
    .filter((delayed: DelayedSpellCopy) => delayed.controller === event.player)
    .map((delayed): PendingTrigger => ({
      sourceOid: delayed.sourceOid,
      sourceCard: delayed.sourceCard,
      index: delayed.sourceAbilityIndex,
      condition: 'youCastInstantOrSorcery',
      controller: delayed.controller,
      sourceCharacteristics: {
        colors: [...delayed.sourceCard.colors],
        subtypes: 'subtypes' in delayed.sourceCard ? [...delayed.sourceCard.subtypes] : [],
      },
      delayedSpellCopy: { ...delayed, spellOid: event.oid },
    }));
  const turnWide = (state.turn.copyInstantOrSorceryThisTurn ?? [])
    .filter((entry) => entry.controller === event.player)
    .map((entry): PendingTrigger => ({
      sourceOid: entry.sourceOid,
      sourceCard: entry.sourceCard,
      index: 0,
      condition: 'youCastInstantOrSorcery',
      controller: entry.controller,
      sourceCharacteristics: {
        colors: [...entry.sourceCard.colors],
        subtypes: 'subtypes' in entry.sourceCard ? [...entry.sourceCard.subtypes] : [],
      },
      delayedSpellCopy: {
        id: entry.id,
        controller: entry.controller,
        sourceOid: entry.sourceOid,
        sourceCard: entry.sourceCard,
        sourceAbilityIndex: 0,
        spellOid: event.oid,
      },
    }));
  return [...oneShot, ...turnWide];
}

/** CR 603.7: one-shot delayed dies-this-turn triggers watching a specific creature incarnation. */
function delayedCreatureDeathsFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'zoneChanged' || event.from !== 'battlefield' || event.to !== 'graveyard') return [];
  const incarnation = event.departingBattlefieldIncarnation ?? 0;
  const diedController = event.lastKnownController ?? event.owner;
  return (state.delayedCreatureDeaths ?? [])
    .filter(
      (delayed) =>
        delayed.watchedOid === event.oid &&
        delayed.watchedIncarnation === incarnation &&
        delayed.turn === state.turn.number,
    )
    .map((delayed): PendingTrigger => ({
      sourceOid: delayed.sourceOid,
      sourceCard: delayed.sourceCard,
      index: delayed.sourceAbilityIndex,
      condition: 'selfDies',
      controller: delayed.controller,
      sourceCharacteristics: {
        colors: [...delayed.sourceCard.colors],
        subtypes: 'subtypes' in delayed.sourceCard ? [...delayed.sourceCard.subtypes] : [],
      },
      delayedCreatureDeath: { ...delayed, diedController },
    }));
}

/** CR 603.7: turn-scoped delayed triggers created by resolving spells/abilities this turn. */
function turnDelayedTriggersFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  const entries = state.turn.turnDelayedTriggers;
  if (entries === undefined || entries.length === 0) return [];
  const out: PendingTrigger[] = [];
  for (const rule of entries) {
    const syntheticAbility = {
      kind: 'triggered' as const,
      condition: 'selfEnters' as const,
      effects: [...rule.effects],
    };
    const syntheticCard = {
      ...rule.sourceCard,
      abilities: [...rule.sourceCard.abilities, syntheticAbility],
    };
    const idx = rule.sourceCard.abilities.length;
    const baseTrigger = {
      sourceOid: rule.sourceOid,
      sourceCard: syntheticCard,
      index: idx,
      condition: 'selfEnters' as const,
      controller: rule.controller,
      sourceCharacteristics: rule.sourceCharacteristics,
      sourceBattlefieldIncarnation: rule.sourceBattlefieldIncarnation,
      sourceIncarnationAtStackCreation: rule.sourceBattlefieldIncarnation,
    };
    if (rule.watch === 'youCastSpell' && event.type === 'spellCast' && event.player === rule.controller) {
      out.push(baseTrigger);
    } else if (
      rule.watch === 'youCastCreatureSpell' &&
      event.type === 'spellCast' &&
      event.player === rule.controller &&
      tryObject(state, event.oid)?.card.kind === 'creature'
    ) {
      out.push(baseTrigger);
    } else if (
      rule.watch === 'creatureYouControlEnters' &&
      event.type === 'permanentEntered' &&
      controllerOf(state, event.oid) === rule.controller &&
      isCreatureObject(state, event.oid)
    ) {
      const entered = tryObject(state, event.oid);
      out.push({
        ...baseTrigger,
        triggeringCreature: event.oid,
        triggeringCreatureIncarnation: entered?.incarnation ?? 0,
      });
    } else if (rule.watch === 'creatureAttacks' && event.type === 'attackersDeclared') {
      for (const attack of event.attacks) {
        const atk = tryObject(state, attack.oid);
        if (atk?.zone === 'battlefield' && isCreatureObject(state, attack.oid)) {
          out.push({
            ...baseTrigger,
            triggeringCreature: attack.oid,
            triggeringCreatureIncarnation: atk.incarnation ?? 0,
          });
        }
      }
    }
  }
  return out;
}

/** CR 603.7a/c: turn-scoped delayed triggers fired whenever `player` gains life (Vizkopa Guildmage). */
function delayedLifeGainLossFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (
    event.type !== 'lifeChanged' ||
    (event.reason !== 'gainLife' && event.reason !== 'lifelink') ||
    event.delta <= 0
  ) {
    return [];
  }
  return (state.turn.lifeGainLossListeners ?? [])
    .filter((listener) => listener.player === event.player)
    .map((listener): PendingTrigger => ({
      sourceOid: listener.sourceOid,
      sourceCard: listener.sourceCard,
      index: 0,
      condition: 'selfEnters',
      controller: listener.player,
      sourceCharacteristics: {
        colors: [...listener.sourceCard.colors],
        subtypes: 'subtypes' in listener.sourceCard ? [...listener.sourceCard.subtypes] : [],
      },
      delayedLifeGainLoss: { amount: event.delta },
    }));
}

/** CR 603.7 / Duskmantle Guildmage: opponent graveyard life-loss listeners active this turn. */
function delayedOpponentGraveyardLifeLossFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'zoneChanged' || event.to !== 'graveyard') return [];
  const listeners = state.turn.opponentGraveyardLifeLossThisTurn;
  if (listeners === undefined || listeners.length === 0) return [];
  const moved = tryObject(state, event.oid);
  if (moved === undefined) return [];
  return listeners
    .filter((listener) => listener.controller !== moved.owner)
    .map((listener, idx): PendingTrigger => ({
      sourceOid: event.oid,
      sourceCard: moved.card,
      index: moved.card.abilities.length + idx,
      condition: 'selfEnters',
      controller: listener.controller,
      sourceCharacteristics: { colors: [], subtypes: [] },
      delayedLifeGainLoss: { amount: listener.amount },
    }));
}
function delayedDeathLifeGainFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (
    event.type !== 'zoneChanged' ||
    event.from !== 'battlefield' ||
    event.to !== 'graveyard' ||
    event.departingCreaturePower === undefined
  ) {
    return [];
  }
  return (state.turn.creatureDeathLifeGainListeners ?? []).map((listener): PendingTrigger => ({
    sourceOid: listener.sourceOid,
    sourceCard: listener.sourceCard,
    index: 0,
    condition: 'selfEnters',
    controller: listener.player,
    sourceCharacteristics: {
      colors: [...listener.sourceCard.colors],
      subtypes: 'subtypes' in listener.sourceCard ? [...listener.sourceCard.subtypes] : [],
    },
    delayedDeathLifeGain: { amount: listener.amount },
  }));
}

/** CR 702.88a: one-shot upkeep triggers created by resolving spells with rebound. */
function delayedReboundsFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'stepBegan' || event.step !== 'upkeep') return [];
  return (state.delayedRebounds ?? [])
    .filter((delayed) => delayed.controller === event.active)
    .map((delayed): PendingTrigger => ({
      sourceOid: delayed.oid,
      sourceCard: delayed.sourceCard,
      index: delayed.sourceCard.abilities.length,
      condition: 'rebound',
      controller: delayed.controller,
      sourceCharacteristics: {
        colors: [...delayed.sourceCard.colors],
        subtypes: [...delayed.sourceCard.subtypes],
      },
      delayedRebound: delayed,
    }));
}

/** CR 702.99b: whenever an encoded creature deals combat damage to a player, its controller may cast a copy of the encoded card. */
function encodedCiphersFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (event.type !== 'damageDealt' || !event.combat || event.amount <= 0 || event.target.kind !== 'player') {
    return [];
  }
  const sourceObj = tryObject(state, event.sourceOid);
  if (sourceObj?.zone !== 'battlefield') return [];
  const hostIncarnation = sourceObj.incarnation ?? 0;
  const hostController = controllerOf(state, event.sourceOid);
  return (state.encodedCiphers ?? [])
    .filter((link) => {
      if (link.hostOid !== event.sourceOid || link.hostIncarnation !== hostIncarnation) return false;
      const exiled = tryObject(state, link.exiledOid);
      return exiled?.zone === 'exile' && (exiled.incarnation ?? 0) === link.exiledIncarnation;
    })
    .map((link): PendingTrigger => ({
      sourceOid: link.hostOid,
      sourceCard: link.sourceCard,
      index: link.sourceCard.abilities.length,
      condition: 'cipher',
      controller: hostController,
      sourceCharacteristics: {
        colors: [...link.sourceCard.colors],
        subtypes: [...link.sourceCard.subtypes],
      },
      encodedCipher: link,
    }));
}

/**
 * The referent a fired trigger retained, or `null` when it retained none.
 *
 * The condition and retained field are assembled here so one cannot disagree
 * with the other on the stack.
 */
function readsCombatDamageAmount(trigger: PendingTrigger): boolean {
  const ability = trigger.sourceCard.abilities[trigger.index];
  return (
    ability?.kind === 'triggered' &&
    ability.effects.some(
      (effect) =>
        ((effect.kind === 'millCards' || effect.kind === 'createToken' || effect.kind === 'drawCards') &&
          typeof effect.count !== 'number' &&
          effect.count.kind === 'triggeringDamageAmount') ||
        (effect.kind === 'getEnergy' &&
          typeof effect.amount !== 'number' &&
          effect.amount.kind === 'triggeringDamageAmount'),
    )
  );
}

/** Sanguine Bond / Sunbond: a life-gain trigger whose effect says "that much" / "that many". */
function readsLifeGainAmount(trigger: PendingTrigger): boolean {
  const ability = trigger.sourceCard.abilities[trigger.index];
  return (
    ability?.kind === 'triggered' &&
    ability.effects.some(
      (effect) =>
        effect.kind === 'putCountersEqualToLifeGainedOnSelf' ||
        (effect.kind === 'loseLife' &&
          typeof effect.amount !== 'number' &&
          effect.amount.kind === 'triggeringDamageAmount'),
    )
  );
}

function contextFor(trigger: PendingTrigger): TriggerContext | null {
  if (trigger.condition === 'opponentLosesLife') {
    return {
      kind: 'opponentLosesLife',
      triggeringPlayer: trigger.triggeringPlayer ?? (trigger.controller === 0 ? 1 : 0),
      triggeringLifeLossAmount: trigger.triggeringLifeLossAmount ?? 0,
    };
  }
  if (trigger.condition === 'youGainLife') {
    // The amount rides the retained-amount field the damage triggers use, and only
    // an ability that reads it keeps a context.
    if (!readsLifeGainAmount(trigger)) return null;
    if (trigger.triggeringDamageAmount === undefined) {
      throw new Error('life-gain trigger retained no life amount');
    }
    return { kind: 'youGainLife', triggeringDamageAmount: trigger.triggeringDamageAmount };
  }
  if (trigger.damageRetaliation !== undefined) {
    return {
      kind: 'selfIsDealtDamage',
      triggeringDamageAmount: trigger.triggeringDamageAmount ?? 0,
      chosenPlayer: trigger.controller,
      triggeringCreature: trigger.damageRetaliation.creatureOid,
      triggeringCreatureIncarnation: trigger.damageRetaliation.creatureIncarnation,
    };
  }
  if (trigger.triggeringSpellChosenColorCount !== undefined) {
    if (trigger.condition !== 'youCastSpell') {
      throw new Error('chosen-color count retained outside a youCastSpell trigger');
    }
    return {
      kind: 'youCastSpell',
      triggeringPlayer: trigger.controller,
      triggeringSpellChosenColorCount: trigger.triggeringSpellChosenColorCount,
    };
  }
  if (trigger.condition === 'selfDealsCombatDamageToPlayer') {
    if (trigger.triggeringPlayer === undefined) {
      throw new Error('selfDealsCombatDamageToPlayer retained no damaged player');
    }
    const retainsAmount = readsCombatDamageAmount(trigger);
    if (retainsAmount && trigger.triggeringDamageAmount === undefined) {
      throw new Error('damage-linked combat trigger retained no damage amount');
    }
    return {
      kind: trigger.condition,
      triggeringPlayer: trigger.triggeringPlayer,
      ...(retainsAmount ? { triggeringDamageAmount: trigger.triggeringDamageAmount } : {}),
    };
  }
  if (trigger.condition === 'structured') {
    if (
      trigger.triggeringDamageAmount === undefined &&
      trigger.triggeringPlayer === undefined &&
      trigger.triggeringCreature === undefined
    ) {
      return null;
    }
    return {
      kind: 'structured',
      ...(trigger.triggeringDamageAmount === undefined
        ? {}
        : { triggeringDamageAmount: trigger.triggeringDamageAmount }),
      ...(trigger.triggeringPlayer === undefined ? {} : { triggeringPlayer: trigger.triggeringPlayer }),
      ...(trigger.triggeringCreature === undefined
        ? {}
        : {
            triggeringCreature: trigger.triggeringCreature,
            triggeringCreatureIncarnation: trigger.triggeringCreatureIncarnation ?? 0,
          }),
    };
  }
  if (
    trigger.triggeringDamageAmount !== undefined &&
    trigger.condition !== 'controlledCreatureDealsCombatDamageToPlayer' &&
    trigger.condition !== 'enchantedCreatureIsDealtDamage'
  ) {
    if (trigger.condition !== 'selfIsDealtDamage') {
      throw new Error('triggeringDamageAmount retained on non-damage trigger');
    }
    return {
      kind: 'selfIsDealtDamage',
      triggeringDamageAmount: trigger.triggeringDamageAmount,
      chosenPlayer: trigger.chosenPlayer ?? trigger.controller,
    };
  }
  if (trigger.triggeringPlayer !== undefined) {
    const kind = TRIGGERING_PLAYER_CONDITIONS.find((condition) => condition === trigger.condition);
    if (kind === undefined || kind === 'selfDealsCombatDamageToPlayer' || kind === 'opponentLosesLife') {
      throw new Error(`${trigger.condition} retained a player without being a player-referent condition`);
    }
    return {
      kind,
      triggeringPlayer: trigger.triggeringPlayer,
      ...(trigger.enchantedPermanent === undefined
        ? {}
        : {
            enchantedPermanent: trigger.enchantedPermanent,
            enchantedPermanentIncarnation: trigger.enchantedPermanentIncarnation ?? 0,
          }),
    };
  }
  if (trigger.triggeringStackObject !== undefined) {
    return {
      kind: 'selfBecomesTargetByOpponent',
      triggeringStackObject: trigger.triggeringStackObject,
    };
  }
  if (trigger.triggeringCreature === undefined) return null;
  if (trigger.triggeringCreatureIncarnation === undefined) {
    throw new Error(`${trigger.condition} retained a creature without its battlefield incarnation`);
  }
  const kind = TRIGGERING_CREATURE_CONDITIONS.find((condition) => condition === trigger.condition);
  if (kind === undefined) {
    throw new Error(`${trigger.condition} retained a creature without being a creature-referent condition`);
  }
  if (kind === 'anotherCreatureEnters' && trigger.triggeringCreaturePower === undefined) {
    throw new Error('anotherCreatureEnters retained a creature without its power');
  }
  if (kind === 'anotherControlledCreatureEnters' && trigger.triggeringCreatureToughness === undefined) {
    throw new Error('anotherControlledCreatureEnters retained a creature without its toughness');
  }
  if (
    kind === 'controlledCreatureDealsCombatDamageToPlayer' &&
    trigger.triggeringDamageAmount === undefined
  ) {
    throw new Error('controlled combat-damage trigger retained no damage amount');
  }
  return {
    kind,
    triggeringCreature: trigger.triggeringCreature,
    triggeringCreatureIncarnation: trigger.triggeringCreatureIncarnation,
    ...(trigger.triggeringCreaturePower === undefined
      ? {}
      : { triggeringCreaturePower: trigger.triggeringCreaturePower }),
    ...(trigger.triggeringCreatureToughness === undefined
      ? {}
      : { triggeringCreatureToughness: trigger.triggeringCreatureToughness }),
    ...(trigger.triggeringDamageAmount === undefined
      ? {}
      : { triggeringDamageAmount: trigger.triggeringDamageAmount }),
  };
}

/**
 * Puts fired triggers on the stack as objects of their own (CR 113.7a), and
 * records that each one fired.
 *
 * Each entry mints an id from the same monotonic counter every other id comes
 * from, so an ability object can never collide with a card — and it is only an
 * id: an ability on the stack has no `GameObject`, which is why `resolveTop`
 * branches on `entry.ability` before it looks one up.
 *
 * `abilityTriggered` is emitted here, one per entry, for the reason
 * `abilityActivated` is emitted in `pushAbility` rather than in the reducer:
 * the id the event reports is minted on this line, and an event assembled
 * anywhere else would be quoting a number it had to be told. The entries go on
 * one at a time rather than as a batch so each event follows the state that
 * carries it, which is what a replay reading the log step by step needs.
 */
export function enqueueFightTriggers(trace: Trace, first: ObjectId, second: ObjectId): Trace {
  const state = trace.state;
  const fighters = [first, second];
  const fired: PendingTrigger[] = [];
  for (const sourceOid of state.battlefield) {
    const sourceObj = lookupObject(state.objects, sourceOid);
    if (sourceObj === undefined || sourceObj.zone !== 'battlefield') continue;
    const sourceTraits = characteristicsOf(state, sourceOid);
    const sourceController = sourceTraits.controller;
    const liveAbilities = sourceTraits.abilities;
    const sourceCard: Card = { ...copiableValuesOf(state, sourceOid), abilities: [...liveAbilities] };
    const sourceCharacteristics = {
      colors: [...sourceTraits.colors],
      subtypes: [...sourceTraits.subtypes],
      keywords: [...sourceTraits.keywords],
    };
    liveAbilities.forEach((ability, index) => {
      if (ability.kind !== 'triggered' || ability.condition !== 'structured') return;
      if (ability.event?.kind !== 'creatureFights') return;
      const relation = ability.event.controller;
      for (const fighter of fighters) {
        const fighterObj = lookupObject(state.objects, fighter);
        if (fighterObj === undefined) continue;
        const fighterController = controllerOf(state, fighter);
        const matchesController =
          relation === undefined ||
          (relation === 'you'
            ? fighterController === sourceController
            : fighterController !== sourceController);
        if (!matchesController) continue;
        fired.push({
          sourceOid,
          sourceCard,
          index,
          condition: 'structured',
          controller: sourceController,
          sourceCharacteristics,
          triggeringCreature: fighter,
          triggeringCreatureIncarnation: fighterObj.incarnation ?? 0,
          sourceBattlefieldIncarnation: sourceObj.incarnation ?? 0,
        });
      }
    });
  }
  return fired.length === 0 ? trace : putTriggersOnStack(trace, fired);
}

export function putTriggersOnStack(trace: Trace, fired: readonly PendingTrigger[]): Trace {
  let current = trace;
  for (const trigger of fired) {
    const state = current.state;
    const oid = abilityObjectId(state.nextId);
    const entry: StackEntry = {
      oid,
      controller: trigger.controller,
      targets: [],
      ability: { sourceOid: trigger.sourceOid, index: trigger.index },
      sourceCard: trigger.sourceCard,
      mode: null,
      triggerContext: contextFor(trigger),
      x: trigger.x ?? null,
      sourceCharacteristics: trigger.sourceCharacteristics,
      ...(trigger.reflexiveDestroy === undefined ? {} : { reflexiveDestroy: true }),
      ...(trigger.sourceBattlefieldIncarnation === undefined
        ? {}
        : { sourceBattlefieldIncarnation: trigger.sourceBattlefieldIncarnation }),
      ...(trigger.sourceIncarnationAtStackCreation === undefined
        ? {}
        : { sourceIncarnationAtStackCreation: trigger.sourceIncarnationAtStackCreation }),
      ...(trigger.sourceLinkedExile === undefined
        ? {}
        : { sourceLinkedExile: [...trigger.sourceLinkedExile] }),
      ...(trigger.delayedZoneChange === undefined ? {} : { delayedZoneChange: trigger.delayedZoneChange }),
      ...(trigger.tokenLinkedExile === undefined ? {} : { tokenLinkedExile: trigger.tokenLinkedExile }),
      ...(trigger.siegeDefeat === undefined ? {} : { siegeDefeat: true }),
      ...(trigger.sagaChapter === undefined ? {} : { sagaChapter: true }),
      ...(trigger.cascadeManaValue === undefined ? {} : { cascadeManaValue: trigger.cascadeManaValue }),
      ...(trigger.bloodthirstGrant === undefined ? {} : { bloodthirstGrant: trigger.bloodthirstGrant }),
      ...(trigger.miracle === undefined ? {} : { miracle: trigger.miracle }),
      ...(trigger.livingWeapon === undefined ? {} : { livingWeapon: true }),
      ...(trigger.forMirrodin === undefined ? {} : { forMirrodin: true }),
      ...(trigger.jobSelect === undefined ? {} : { jobSelect: true }),
      ...(trigger.bushido === undefined ? {} : { bushido: trigger.bushido }),
      ...(trigger.flanking === undefined ? {} : { flanking: trigger.flanking }),
      ...(trigger.soulshift === undefined ? {} : { soulshift: trigger.soulshift }),
      ...(trigger.afterlife === undefined ? {} : { afterlife: trigger.afterlife }),
      ...(trigger.mobilize === undefined ? {} : { mobilize: trigger.mobilize }),
      ...(trigger.mentor === undefined ? {} : { mentor: trigger.mentor }),
      ...(trigger.training === undefined ? {} : { training: trigger.training }),
      ...(trigger.stonehewer === undefined ? {} : { stonehewer: trigger.stonehewer }),
      ...(trigger.recurrence === undefined ? {} : { recurrence: trigger.recurrence }),
      ...(trigger.suspendTrigger === undefined ? {} : { suspendTrigger: trigger.suspendTrigger }),
      ...(trigger.evokeSacrifice === undefined ? {} : { evokeSacrifice: trigger.evokeSacrifice }),
      ...(trigger.echoTrigger === undefined ? {} : { echoTrigger: trigger.echoTrigger }),
      ...(trigger.cumulativeUpkeepTrigger === undefined
        ? {}
        : { cumulativeUpkeepTrigger: trigger.cumulativeUpkeepTrigger }),
      ...(trigger.exploitTrigger === undefined ? {} : { exploitTrigger: trigger.exploitTrigger }),
      ...(trigger.partnerWithTrigger === undefined ? {} : { partnerWithTrigger: trigger.partnerWithTrigger }),
      ...(trigger.vanishingTrigger === undefined ? {} : { vanishingTrigger: trigger.vanishingTrigger }),
      ...(trigger.haunt === undefined ? {} : { haunt: trigger.haunt }),
      ...(trigger.renownCount === undefined ? {} : { renownCount: trigger.renownCount }),
      ...(trigger.evolveEntered === undefined ? {} : { evolveEntered: trigger.evolveEntered }),
      ...(trigger.graftEntered === undefined ? {} : { graftEntered: trigger.graftEntered }),
      ...(trigger.annihilator === undefined ? {} : { annihilator: trigger.annihilator }),
      ...(trigger.afflict === undefined ? {} : { afflict: trigger.afflict }),
      ...(trigger.ward === undefined ? {} : { ward: trigger.ward }),
      ...(trigger.replicateTrigger === undefined ? {} : { replicateTrigger: trigger.replicateTrigger }),
      ...(trigger.delayedCounterPlacement === undefined
        ? {}
        : { delayedCounterPlacement: trigger.delayedCounterPlacement }),
      ...(trigger.delayedTokenDeparture === undefined
        ? {}
        : { delayedTokenDeparture: trigger.delayedTokenDeparture }),
      ...(trigger.delayedSpellCopy === undefined ? {} : { delayedSpellCopy: trigger.delayedSpellCopy }),
      ...(trigger.delayedRebound === undefined ? {} : { delayedRebound: trigger.delayedRebound }),
      ...(trigger.encodedCipher === undefined ? {} : { encodedCipher: trigger.encodedCipher }),
      ...(trigger.delayedCreatureDeath === undefined
        ? {}
        : { delayedCreatureDeath: trigger.delayedCreatureDeath }),
      ...(trigger.delayedLifeGainLoss === undefined
        ? {}
        : { delayedLifeGainLoss: trigger.delayedLifeGainLoss }),
      ...(trigger.delayedDeathLifeGain === undefined
        ? {}
        : { delayedDeathLifeGain: trigger.delayedDeathLifeGain }),
      ...(trigger.triggeringStackObject === undefined
        ? {}
        : { triggeringStackOid: trigger.triggeringStackObject }),
    };
    const consumedZoneChange = consumeDelayedZoneChange(state, trigger.delayedZoneChange?.id);
    const consumedCounter = consumeDelayedCounterPlacement(
      consumedZoneChange,
      trigger.delayedCounterPlacement?.id,
    );
    const consumedDeparture = consumeDelayedTokenDeparture(
      consumedCounter,
      trigger.delayedTokenDeparture?.id,
    );
    const consumedSpellCopy = consumeDelayedSpellCopy(consumedDeparture, trigger.delayedSpellCopy?.id);
    const consumedRebound = consumeDelayedRebound(consumedSpellCopy, trigger.delayedRebound?.id);
    const consumed = consumeDelayedCreatureDeath(consumedRebound, trigger.delayedCreatureDeath?.id);
    const triggeredAbility = trigger.sourceCard.abilities[trigger.index];
    const recordsOnceKey =
      triggeredAbility?.kind === 'triggered' &&
      (triggeredAbility.triggerOnceEachTurn === true ||
        (triggeredAbility.event?.kind === 'becomesTarget' &&
          triggeredAbility.event.firstTimeEachTurn === true) ||
        (triggeredAbility.event?.kind === 'scry' && triggeredAbility.event.firstTimeEachTurn === true) ||
        (triggeredAbility.event?.kind === 'casts' && triggeredAbility.event.firstOfTurn === true));
    const onceKey = `${String(trigger.sourceOid)}:${String(trigger.sourceBattlefieldIncarnation ?? 0)}:${String(trigger.index)}`;
    const recordsFirstAttack =
      triggeredAbility?.kind === 'triggered' &&
      (
        triggeredAbility as {
          readonly event?: { readonly firstTimeEachTurn?: true; readonly kind?: string };
        }
      ).event?.kind === 'attacks' &&
      (
        triggeredAbility as {
          readonly event?: { readonly firstTimeEachTurn?: true };
        }
      ).event?.firstTimeEachTurn === true;
    const pushed = withState(current, {
      ...consumed,
      ...(recordsFirstAttack || recordsOnceKey
        ? {
            turn: {
              ...consumed.turn,
              ...(recordsFirstAttack
                ? {
                    firstAttackTriggeredThisTurn: [
                      ...(consumed.turn.firstAttackTriggeredThisTurn ?? []),
                      trigger.sourceOid,
                    ],
                  }
                : {}),
              ...(recordsOnceKey
                ? {
                    triggeredOnceThisTurn: [...(consumed.turn.triggeredOnceThisTurn ?? []), onceKey],
                  }
                : {}),
            },
          }
        : {}),
      ...(trigger.tokenLinkedExile === undefined
        ? {}
        : {
            tokenLinkedExiles: (consumed.tokenLinkedExiles ?? []).map((reference) =>
              reference.id === trigger.tokenLinkedExile!.id ? { ...reference, triggered: true } : reference,
            ),
          }),
      nextId: state.nextId + 1,
      stack: [...state.stack, entry],
    });
    current = emit(pushed, {
      type: 'abilityTriggered',
      player: trigger.controller,
      oid,
      source: trigger.sourceOid,
      index: trigger.index,
      condition: trigger.condition,
    });
  }
  return current;
}

/** Consumes a one-shot delayed dies-this-turn trigger when it reaches the stack. */
function consumeDelayedCreatureDeath(state: GameState, id: number | undefined): GameState {
  if (id === undefined || state.delayedCreatureDeaths === undefined) return state;
  const remaining = state.delayedCreatureDeaths.filter((delayed) => delayed.id !== id);
  const { delayedCreatureDeaths: _consumed, ...withoutDelayed } = state;
  return remaining.length === 0 ? withoutDelayed : { ...withoutDelayed, delayedCreatureDeaths: remaining };
}

/** Consumes a one-shot delayed rebound trigger when it reaches the stack. */
function consumeDelayedRebound(state: GameState, id: number | undefined): GameState {
  if (id === undefined || state.delayedRebounds === undefined) return state;
  const remaining = state.delayedRebounds.filter((delayed) => delayed.id !== id);
  const { delayedRebounds: _consumed, ...withoutDelayed } = state;
  return remaining.length === 0 ? withoutDelayed : { ...withoutDelayed, delayedRebounds: remaining };
}

/** Consumes a one-shot next-spell copy when its trigger reaches the stack. */
function consumeDelayedSpellCopy(state: GameState, id: number | undefined): GameState {
  if (id === undefined || state.delayedSpellCopies === undefined) return state;
  const remaining = state.delayedSpellCopies.filter((delayed) => delayed.id !== id);
  const { delayedSpellCopies: _consumed, ...withoutDelayed } = state;
  return remaining.length === 0 ? withoutDelayed : { ...withoutDelayed, delayedSpellCopies: remaining };
}

function consumeDelayedTokenDeparture(state: GameState, id: number | undefined): GameState {
  if (id === undefined || state.delayedTokenDepartures === undefined) return state;
  const remaining = state.delayedTokenDepartures.filter((delayed) => delayed.id !== id);
  const { delayedTokenDepartures: _consumed, ...withoutDelayed } = state;
  return remaining.length === 0 ? withoutDelayed : { ...withoutDelayed, delayedTokenDepartures: remaining };
}

/** Consumes a one-shot delayed counter record when its trigger is stacked. */
function consumeDelayedCounterPlacement(state: GameState, id: number | undefined): GameState {
  if (id === undefined || state.delayedCounterPlacements === undefined) return state;
  const remaining = state.delayedCounterPlacements.filter((delayed) => delayed.id !== id);
  const { delayedCounterPlacements: _consumed, ...withoutDelayed } = state;
  return remaining.length === 0 ? withoutDelayed : { ...withoutDelayed, delayedCounterPlacements: remaining };
}

/** Consumes a one-shot record when its trigger is put on the stack. */
function consumeDelayedZoneChange(state: GameState, id: number | undefined): GameState {
  if (id === undefined || state.delayedZoneChanges === undefined) return state;
  const remaining = state.delayedZoneChanges.filter((delayed) => delayed.id !== id);
  const { delayedZoneChanges: _consumed, ...withoutDelayed } = state;
  return remaining.length === 0 ? withoutDelayed : { ...withoutDelayed, delayedZoneChanges: remaining };
}
