/**
 * The agent seam: what the kernel is asking, what the legal answers are, and
 * whether a submitted answer is legal.
 *
 * `pendingDecision` is the only question the kernel ever asks. Agents (greedy
 * bots today, an LLM referee later) receive the decision, pick an action, and
 * hand it back; they never touch state. `validateAction` is the guard that
 * makes that safe — it re-derives legality from the state rather than trusting
 * the enumerated list, so an agent that constructs its own declaration (needed
 * when a declaration space is too large to enumerate) is checked just as hard.
 */
import { isEntryForcedTapped } from './battlefield-entry';
import { canPayLifeOrSacrificeCreatureForCost } from './game-rules';
import { stackHasSplitSecond } from './families/pareto24c-keywords';
import {
  canCastForetold,
  foretellAbilityOf,
  foretellCostError,
  modalBonusConditionHolds,
} from './families/pareto26d-commander-keywords';
import {
  canCastDisturb,
  canCastMadness,
  disturbAbilityOf,
  madnessAbilityOf,
  saddleAbilityOf,
  saddleMountCandidates,
} from './families/pareto35d-mechanics-pack';
import type {
  ActivatedAbility,
  BasicLandType,
  Card,
  CardFilter,
  CastableCard,
  Color,
  CounterKind,
  Effect,
  EntryCharacteristicMode,
  GrantableKeyword,
  InstantCard,
  ManaCost,
  SorceryCard,
  TargetFilter,
} from '@mtg/dsl';
import {
  adventureFaceOf,
  cardManaValue,
  modalBackFaceOf,
  modalLandFaceOf,
  printedEntryReplacement,
  assertNever,
  canonicalJson,
  COLORS,
  settlePhyrexian,
  effectsForActivatedAbility,
  repeatableModeChoices,
  selectedSpellModes,
  isAttachingAbility,
  isAuraCard,
  isCastable,
  isLoyaltyAbility,
  isGuildFeudAbility,
  isReturnOwnedCreatureUnlessOpponentPaysLifeAbility,
  isManaAbility,
  isStaticManaProduces,
  isReturnAnotherCreatureOrSacrificeSelfAbility,
  isSpellCard,
  isSplitRoom,
  isTargetedBite,
  isTargetedFight,
  isVariableLoyaltyCost,
  manaValue,
  MAX_CHOSEN_X,
  MAX_SCRY_COUNT,
  MAX_SURVEIL_COUNT,
  openingHandActionOf,
  printedCardTypes,
  CREATURE_TYPES,
  BASIC_LAND_TYPES,
  renderCastingRestriction,
  renderOpponentLifeLossCastingRestriction,
  effectChoosesTarget,
  isPermanentCard,
  spellEffectsFor,
} from '@mtg/dsl';
import { counterCount } from './continuous';
import { mayCastExiledCard, mayCastExiledCardWithoutMana, mayPlayExiledLand } from './exile-casting';
import { lifeLostByOpponentsThisTurn } from './life-history';
import { optionalSacrificeCandidate } from './reflexive-destroy';
import {
  attackRequirement,
  attacksCompletable,
  blockRequirementCoverage,
  blockRequirements,
  blockRequirementsReachable,
  maximizeBlockRequirements,
  requiredAttackers,
} from './combat-declarations';
import { countTargetInstances } from './target-count';
import {
  hasPluralTargets,
  minimumPluralChoice,
  isPluralTargetEffect,
  shouldStagePluralTargets,
  validatePluralTargets,
} from './plural-targets';
import type { DamageAllocationDecision, PluralTargetsDecision } from './plural-decisions';
import { hasGrantedElementalEvokeFour } from './families/pareto43b-commander-wave4';
import { playerHasCoven } from './families/pareto45c-commander-wave6';
import { damageAllocationDecision, pluralTargetsDecision } from './plural-decisions';
import { equipmentOpponentsCantCastDuringYourTurn, isLegalAuraHost, isLegalHost } from './attach';
import { bestowAuraOf } from './bestow';
import { canBeTargetedBy, canPlayerBeTargetedBy, isProtectedFrom } from './keyword-abilities';
import type {
  Action,
  AttackDeclaration,
  BlockDeclaration,
  CastFaceChoice,
  CastingCostChoice,
} from './actions';
import { actionCastFace, castFaceFields, castFaceOf, MAX_CARD_NAME_LENGTH } from './actions';
import {
  attackCohortRestriction,
  attackersNeedingOrder,
  blockerCapacity,
  blockersNeedingAttackerOrder,
  canBlock,
  combatDefenders,
  eligibleAttackers,
  eligibleBlockers,
  isLegalCombatDefender,
  validateBlocks,
} from './combat';
import { isAttackDefenderProhibitedByAura, isAttackDefenderProhibitedByStatic } from './combat-state';
import { damageOrderClasses } from './damage-order';
import { damagePreventionRange } from './damage';
import type { DamageRecipient } from './replacement-effects';
import type { Enumerated } from './enumerate';
import {
  cartesian,
  combinations,
  DEFAULT_ENUMERATION_CAP,
  distinctPermutations,
  permutations,
  subsets,
  subsetsUpToSize,
} from './enumerate';
import { honoursDistinctSlots, isTargetStillLegal, sameTarget } from './effects';
import { convokePayments, costAfterConvoke } from './convoke';
import { costAfterDelve, delveFodderCount, delvePayments } from './delve';
import { cardHasImprovise, costAfterImprovise, improviseArtifactCount, improvisePayments } from './improvise';
import {
  effectiveActivationManaCost,
  effectiveFlashbackCost,
  effectiveManaCost,
  maxPayableX,
  replicateUnitCost,
  selectedCastingManaCost,
} from './cost';
import type { ObjectId, PlayerId } from './ids';
import {
  activatedAbilitiesProhibited,
  nonManaActivatedAbilitiesProhibited,
  abilitiesOf,
  characteristicsOf,
  conditionHolds,
  controlledBy,
  currentActivatedAbilityAt,
  controllerOf,
  derivedCharacteristics,
  hasCardType,
  hasKeyword,
  hasSubtype,
  isCreatureObject,
  keywordAbilitiesOf,
  powerOf,
} from './layers';
import { opponentOf } from './ids';
import { nameOf } from './backend-naming';
import { availableMana, canPay, landProducesOnBattlefield, resolveManaProduces } from './mana';
import { jhoiraOptions, momirOptions, validateJhoira, validateMomir } from './momir';
import { suspendAbilityOf, suspendCostError } from './suspend';
import { castMorphError, morphAbilityOf, turnFaceUpError } from './morph';
import { roomDoorOptions, unlockDoorError } from './pareto27b-triggers-split';
import { activateNinjutsuError, ninjutsuAbilityOf, unblockedAttackersOf } from './ninjutsu';
import { canPayAttackTaxes } from './attack-tax';
import { anyColorCombinationAmount } from './mana-ability';
import type { SpellOnStack } from './may-choice';
import { spellAwaitingMay } from './may-choice';
import type { TolledStackObject } from './unless-choice';
import { stackAwaitingUnless } from './unless-choice';
import { canMulligan, cardsToBottom } from './mulligan';
import { eligibleOpeningHandActionCards } from './opening-hand';
import type { LegendCollision } from './sba';
import { pendingLegendCollision } from './sba';
import type {
  AttackerOrder,
  Block,
  CombatDefender,
  DamageAllocations,
  EntryCounterKind,
  GameObject,
  GameState,
  ManaColor,
  PendingPermanentUntap,
  PendingPermanentUntapChoice,
  PendingBattlefieldChoice,
  PendingPopulate,
  PendingPopulateCandidate,
  PendingCardCopyCast,
  PendingFreeCast,
  Target,
  ZoneId,
} from './state';
import { copiableCardOf, isMainPhase } from './state';
import { currentSoulbondPartners } from './pairing';
import { isAttacking, satisfiesTargetFilter } from './target-filter';
import {
  multipleTargetCandidates,
  everySlotHasAChoice,
  targetChoicesFor,
  targetChoicesForActivation,
  targetChoicesForEffects,
} from './target-choices';
import { playerOf } from './trace';
import { activationLimitKey } from './transform';
import {
  cardHasCyclingAbility,
  cleanupDiscardCount,
  flashCastingPermissionApplies,
  freeCastFromHandPermissionApplies,
  mayPayZeroForSpell,
  landPlaysAllowed,
  mayPlayLandFromGraveyard,
  mayPlayLandFromLibraryTop,
  staticPlayerRuleApplies,
  staticPlayerRuleInstances,
  targetingTaxAmount,
} from './player-rules';
import {
  canActivateCreatureAbilitiesAsThoughHaste,
  isNoncreatureSpellBlockedByGameRule,
  opponentAllCreaturesAttackIfOneAttacks,
  playerMaxOneSpellPerTurn,
} from './game-rules';
import {
  legalTriggerModes,
  optionalTriggerOnTop,
  triggerAwaitingMode,
  triggerAwaitingTargets,
  triggerTargetChoices,
} from './trigger-choice';
import type { TriggerOnStack } from './trigger-choice';
import { returnAnotherCreatureCandidates } from './return-another-creature';
import { stackEntryTargetingController } from './abilities';
import { canUntapObject, getObject, tryObject } from './zones';
import { selectPrintedByCardFilter } from './zone-filter';
import { isDetained } from './detention';
import { spellCard } from './stack-spell';
import { lookupObject, tableObjects } from './object-table';

/** One eligible blocker and every attacker it may legally block. */
export interface BlockCandidates {
  readonly blocker: ObjectId;
  /** Whether this creature may be assigned to one attacker or several. */
  readonly capacity: 'one' | 'any';
  /** Finite upper bound when a creature can block more than one attacker, but not any number. */
  readonly maxBlocks?: number;
  /** Never empty: a creature that can block nothing is not a candidate list. */
  readonly attackers: readonly ObjectId[];
}

export type Decision =
  | {
      /** A copy-as-entry replacement: every legal creature plus decline. */
      readonly kind: 'entryCopy';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly creatures: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** A mandatory permanent choice made by an as-entry counter replacement. */
      readonly kind: 'entryCounter';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly permanents: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** A required choice among complete copiable forms before entry. */
      readonly kind: 'entryCharacteristics';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly modes: readonly EntryCharacteristicMode[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** An optional counter replacement answered before entry. */
      readonly kind: 'entryOptionalCounter';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly counter: EntryCounterKind;
      readonly count: number;
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** An optional life payment answered before entry. */
      readonly kind: 'entryPayLife';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly life: number;
      readonly forcedTapped?: true;
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** An optional reveal-subtype-from-hand answered before entry (Secluded Glen). */
      readonly kind: 'entryRevealSubtype';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly subtype: string;
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'entryLandSacrifice';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** A mandatory player choice made before a permanent enters. */
      readonly kind: 'entryPlayer';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'entryCreatureType';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'entryBasicLandType';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** A mandatory exactly-two-color choice made before a permanent enters. */
      readonly kind: 'entryColors';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** CR 303.4f's mandatory, non-targeted host choice for an entering Aura. */
      readonly kind: 'entryAura';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly permanents: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** The remaining objects in one controller's CR 613.7m timestamp order. */
      readonly kind: 'entryTimestampOrder';
      readonly player: PlayerId;
      readonly ordered: readonly ObjectId[];
      readonly remaining: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** CR 615.7: one source's share of a finite simultaneous-damage shield. */
      readonly kind: 'damagePrevention';
      readonly player: PlayerId;
      readonly effectId: string;
      readonly source: {
        readonly sourceOid: ObjectId;
        readonly damage: number;
        readonly recipient?: DamageRecipient;
      };
      readonly remaining: number;
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** The complete target tuple a resolving Redirect or copy effect may use. */
      readonly kind: 'spellTargets';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly targets: readonly (Target | null)[];
      readonly multiTargets?: Readonly<Record<number, readonly Target[]>>;
      readonly damageAllocations?: DamageAllocations;
      readonly options: readonly Action[];
      readonly complete: boolean;
    }
  | {
      /** One filtered card from a hand during resolution. */
      readonly kind: 'revealedHandChoice';
      readonly player: PlayerId;
      readonly owner: PlayerId;
      readonly privatePlacement?: true;
      /** Eligible subset only; the pending record retains the complete reveal. */
      readonly cards: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** Every complete declaration that can cast the revealed card for zero mana. */
      readonly kind: 'freeCast';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      /** Whether leaving the card in its current zone is a legal answer. */
      readonly optional: boolean;
      readonly options: readonly Action[];
      readonly complete: boolean;
    }
  | {
      /**
       * Card-authored actions available after every hand is kept and before
       * turn 1. Cards are in stable hand order and the final option explicitly
       * finishes this player's action round.
       */
      readonly kind: 'openingHandAction';
      readonly player: PlayerId;
      readonly cards: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** CR 201.4: free text, not an enumeration of hidden or format card names. */
      readonly kind: 'cardName';
      readonly player: PlayerId;
      /** Earlier APNAP choices, public to players choosing later (CR 101.4b). */
      readonly chosen: readonly { readonly player: PlayerId; readonly name: string }[];
      readonly input: {
        readonly kind: 'text';
        readonly label: 'Card name';
        readonly minLength: 1;
        readonly maxLength: typeof MAX_CARD_NAME_LENGTH;
      };
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** Remaining canonical matches from a resolving named three-zone search. */
      readonly kind: 'namedZoneExile';
      readonly player: PlayerId;
      readonly targetPlayer: PlayerId;
      readonly name: string;
      readonly cards: readonly ObjectId[];
      readonly chosen: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** CR 701.18: every ordered partition of the visible top window. */
      readonly kind: 'scry';
      readonly player: PlayerId;
      readonly cards: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'surveil';
      readonly player: PlayerId;
      readonly cards: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'topLibraryOrder';
      readonly player: PlayerId;
      readonly cards: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'topLibraryShuffle';
      readonly player: PlayerId;
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'topLibrarySelect';
      readonly player: PlayerId;
      readonly cards: readonly ObjectId[];
      readonly eligible: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'topLibraryPartition';
      readonly player: PlayerId;
      readonly cards: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'topLibraryPile';
      readonly player: PlayerId;
      readonly piles: readonly [readonly ObjectId[], readonly ObjectId[]];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** Every found card that may be assigned to the destination plan's `one` arm. */
      readonly kind: 'searchDestination';
      readonly player: PlayerId;
      readonly cards: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /**
       * CR 701.19a: every card in the searcher's library the filter matches,
       * plus failing to find.
       *
       * `cards` is the *legal* answers and not the library, which is the whole
       * of this decision's concealment story — a seat reading its own decision
       * learns the matching cards, which CR 701.19a entitles it to, and the
       * other seat is never offered the decision at all, because the per-seat
       * projection strips `pendingSearch` out of a position the way it already
       * strips `pendingScry`. That sentence deliberately does not name the
       * projection function: `visibility.test.ts` keeps a ledger of the kernel
       * files allowed to so much as spell it, and it reads the source as text,
       * so a mention in a comment is a file claiming a right it does not have.
       *
       * `complete` is always `true`: the option list is one entry per match
       * plus one, so it is linear in the library and nothing here needs the
       * bound `scry`'s factorial enumeration is held to.
       */
      readonly kind: 'searchLibrary';
      readonly player: PlayerId;
      readonly cards: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /**
       * Every card in a graveyard a `chooseFromGraveyard` filter matches, plus
       * taking none.
       *
       * The decision above with its concealment story removed. `cards` is the
       * legal answers here too, but a graveyard is a public zone (CR 400.2), so
       * that list names nothing the other seat could not already read off the
       * table — which is why this position is *not* stripped from the other
       * seat's projection and why the search's paragraph about who may see the
       * list has no counterpart here.
       *
       * `complete` is always `true` for the search's reason: one option per
       * match plus one, linear in the graveyards, nothing to truncate.
       */
      readonly kind: 'graveyardChoice';
      readonly player: PlayerId;
      readonly cards: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** Mandatory current controlled-permanent choice; no decline arm. */
      readonly kind: 'battlefieldChoice';
      readonly player: PlayerId;
      readonly permanents: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** CR 702.95a: pair the source with one of `partners`, or decline; the last option declines. */
      readonly kind: 'soulbondPair';
      readonly player: PlayerId;
      readonly source: ObjectId;
      readonly partners: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'optionalSacrifice';
      readonly player: PlayerId;
      readonly permanents: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** CR 701.30's mandatory, non-targeting controlled creature-token choice. */
      readonly kind: 'populate';
      readonly player: PlayerId;
      readonly tokens: readonly ObjectId[];
      readonly options: readonly (
        Extract<Action, { type: 'choosePopulateToken' }> | Extract<Action, { type: 'concede' }>
      )[];
      readonly complete: true;
    }
  | {
      /**
       * CR 701.17a: which of the affected player's own filtered permanents a
       * resolving `sacrificePermanent` takes.
       *
       * The graveyard choice above with the zone swapped for the battlefield —
       * same public-zone reasoning, same "not stripped from the other seat's
       * projection" consequence — and `legendRuleDecision`'s shape otherwise:
       * one option per filtered candidate and no "take none" arm, because CR
       * 701.17a is mandatory whenever `permanents` is non-empty (an empty list
       * never reaches here at all; `applyResolutionEffects` resolves that case
       * without pausing).
       *
       * `permanents` names the candidates rather than `cards`, matching this
       * kind's own pending record (`PendingPermanentSacrifice`) rather than
       * `graveyardChoice`'s field name — a permanent and a graveyard card are
       * different enough objects that reusing the name would read as a copy-
       * paste rather than a deliberate reuse of the shape.
       *
       * `complete` is always `true`: one option per currently eligible
       * permanent, linear in the board, nothing to truncate.
       */
      readonly kind: 'permanentSacrifice';
      readonly player: PlayerId;
      readonly permanents: readonly ObjectId[];
      readonly remaining: number;
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'permanentPiles';
      readonly player: PlayerId;
      readonly phase: 'separate' | 'choose';
      readonly next: ObjectId | null;
      readonly piles: readonly [readonly ObjectId[], readonly ObjectId[]];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'permanentToKeep';
      readonly player: PlayerId;
      readonly cardType: 'artifact' | 'battle' | 'creature' | 'enchantment' | 'land' | 'planeswalker';
      readonly permanents: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** A canonical prefix choice for a non-targeted group untap. */
      readonly kind: 'permanentUntap';
      readonly player: PlayerId;
      readonly permanents: readonly ObjectId[];
      readonly remaining: number;
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'proliferate';
      readonly player: PlayerId;
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /**
       * CR 103.4: keep this opening hand, or shuffle it back and draw another.
       *
       * `count` is what a keep costs — one card to the bottom per mulligan
       * already taken — and it is on the decision rather than left to be derived
       * from `mulligans`, because a hand can be shorter than the mulligan count
       * when a small library ran out and the number a keep must name is the
       * smaller of the two.
       */
      readonly kind: 'mulligan';
      readonly player: PlayerId;
      /** Mulligans this seat has already taken. */
      readonly mulligans: number;
      /** Cards a keep puts on the bottom of the library. */
      readonly count: number;
      readonly hand: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'priority';
      readonly player: PlayerId;
      readonly options: readonly Action[];
      readonly complete: boolean;
    }
  | {
      /** A resolving stack object is choosing one of its printed mana colors. */
      readonly kind: 'manaColor';
      readonly player: PlayerId;
      readonly colors: readonly ManaColor[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** A resolving stack object is naming the color of a protection grant. */
      readonly kind: 'protectionColor';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly colors: readonly Color[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** A resolving stack object is naming the basic land type for a land-type override. */
      readonly kind: 'basicLandType';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly landTypes: readonly BasicLandType[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** A resolving stack object is naming one of a printed list of keywords to grant. */
      readonly kind: 'grantKeyword';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly keywords: readonly GrantableKeyword[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** CR 702.52: player may draw normally or dredge an eligible card from their graveyard. */
      readonly kind: 'dredge';
      readonly player: PlayerId;
      readonly candidates: readonly { readonly oid: ObjectId; readonly count: number }[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /** A resolving damage redirect is naming the source it applies to. */
      readonly kind: 'damageSource';
      readonly player: PlayerId;
      readonly sources: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'tapOrUntap';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'resolutionChoice';
      readonly player: PlayerId;
      readonly prompt: string;
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'adjustCounterKind';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly counter: CounterKind;
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'payEnergy';
      readonly player: PlayerId;
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'payXReveal';
      readonly player: PlayerId;
      readonly maxX: number;
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'linkedExileCreature';
      readonly player: PlayerId;
      readonly candidates: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'declareAttackers';
      readonly player: PlayerId;
      readonly defender: PlayerId;
      readonly defenders: readonly CombatDefender[];
      readonly eligible: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'declareBlockers';
      readonly player: PlayerId;
      readonly attackers: readonly ObjectId[];
      readonly eligible: readonly ObjectId[];
      /**
       * Per blocker, every attacker it may legally be assigned to (CR 509.1a).
       *
       * `options` is the declaration space and is exponential; this is the same
       * legality read one creature at a time, so its size is blockers x
       * attackers and no cap can reach it. It exists because the exponential
       * list is the wrong thing for a surface to read a creature's candidates
       * off: `mtg-y1t.2` measured a three-attacker, eight-blocker board where
       * the 512-option prefix mentions three of the eight blockers in no option
       * at all and offers 13 of the 24 legal pairs, so a roster built from
       * `options` silently drops creatures that can block.
       *
       * It is not a second opinion about who may block what. `blockerDecision`
       * builds the declaration space out of exactly this list, so the two agree
       * by construction rather than by agreement.
       */
      readonly candidates: readonly BlockCandidates[];
      readonly options: readonly Action[];
      // Built complete today, but kept `boolean`: autopass's settledChoice refuses a
      // truncated blocker list, and its tests build one (mtg-lab issue 263).
      readonly complete: boolean;
    }
  | {
      readonly kind: 'orderBlockers';
      readonly player: PlayerId;
      readonly blocks: readonly Block[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'orderAttackers';
      readonly player: PlayerId;
      readonly blocks: readonly AttackerOrder[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'discard';
      readonly player: PlayerId;
      readonly count: number;
      readonly hand: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /**
       * CR 701.8: which cards a resolution discards, and out of whose hand.
       *
       * `hand` is not always this seat's. Under a `chooseDiscard` the effect's
       * controller is asked about the opponent's cards, `owner` names whose
       * they are, and `revealed` records that CR 701.16a already showed them —
       * which is what makes offering this decision legal rather than a leak. A
       * surface reads `revealed` to decide whether it may print the card faces
       * to the seat being asked; a `discardCards` sets it false, and there the
       * seat is the owner and is entitled to its own hand anyway.
       *
       * `count` is already clamped to `hand` by the time the decision is built
       * (`scry.ts` performs the take-everything case rather than banking it),
       * so a surface never has to re-derive CR 701.8a's "as many as possible".
       *
       * `hand` is what may be *chosen*, which is the whole revealed hand on
       * every card that prints no filter and a subset of it on Duress. It is
       * never the seat's current hand: read `PendingHandDiscard` for the two
       * lists and which surface wants which.
       *
       * Distinct from `discard` above, which is CR 514.1's cleanup: that one
       * derives its count from `config.maximumHandSize` and finishes a step,
       * this one carries a printed count and resumes a spell.
       */
      readonly kind: 'handDiscard';
      readonly player: PlayerId;
      readonly owner: PlayerId;
      readonly count: number;
      readonly hand: readonly ObjectId[];
      readonly unlessSingleOids?: readonly ObjectId[];
      readonly revealed: boolean;
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /**
       * CR 603.3d: aim a triggered ability that is being put on the stack.
       *
       * `oid` is the ability object; `source` and `abilityIndex` are the printed
       * text behind it, carried so a prompt can print the line and a bot can
       * score the effects without walking the stack for them.
       */
      readonly kind: 'triggerTargets';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly source: ObjectId;
      readonly abilityIndex: number;
      readonly options: readonly Action[];
      readonly complete: boolean;
    }
  | {
      /**
       * CR 603.3c: choose the mode of a modal triggered ability being put on
       * the stack (mtg-lab #145). `modes` lists the printed mode indexes that
       * can be chosen, which are those whose targets all have a legal choice.
       */
      readonly kind: 'triggerMode';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly source: ObjectId;
      readonly abilityIndex: number;
      readonly modes: readonly number[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | PluralTargetsDecision
  | DamageAllocationDecision
  | {
      /**
       * Answer a triggered ability's yes/no choice as it resolves.
       *
       * `targets` is what the ability was aimed at when it went on the stack,
       * which is the half of the question the options themselves cannot show:
       * the two options are "yes" and "no", and what is being said yes to is the
       * printed line pointed at these. Most uses are CR 603.3b optional
       * triggers; Faerie Impostor reuses the shape for its optional return
       * cost, whose declined branch sacrifices the source.
       */
      readonly kind: 'optionalTrigger';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly source: ObjectId;
      readonly abilityIndex: number;
      readonly targets: readonly (Target | null)[];
      readonly options: readonly Action[];
      readonly complete: boolean;
    }
  | {
      /** CR 702.94a: whether to reveal the first card drawn this turn for its miracle cost. */
      readonly kind: 'miracleReveal';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      /**
       * CR 601.2c: take a spell's "you may", or leave it, as it resolves.
       *
       * `optionalTrigger`'s shape (`mtg-bc2.152.4`), widened from a triggered
       * ability to a spell and from "always the controller" to whichever
       * player the card names — `player` here is who is asked, which need not
       * be who cast it, so a punisher spell's "an opponent may..." is
       * addressed to the right seat. No `source`/`abilityIndex`: a spell is
       * its own source, so `oid` is the whole of what a prompt needs to look
       * the question up, the way `targets` is what it needs to show what is
       * being said yes to.
       */
      readonly kind: 'may';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly targets: readonly (Target | null)[];
      readonly options: readonly Action[];
      readonly complete: boolean;
    }
  | {
      /**
       * CR 118.8: pay a spell's printed toll and stop it, or let it happen.
       *
       * `may`'s shape aimed at the other side of the table, and `cost` is the
       * one field it adds. A prompt cannot render this question without the
       * price — "do you want to stop it" is not a decision until the player is
       * told what stopping it costs — and the price is on the card rather than
       * in the option list, which holds two actions that differ by a boolean.
       * `player` is derived from `targets` rather than named by the card
       * (`unless-choice.ts`), so it is never the spell's controller.
       */
      readonly kind: 'unless';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly cost: ManaCost;
      readonly lifeCost?: number;
      readonly discardCards?: number;
      readonly targets: readonly (Target | null)[];
      readonly options: readonly Action[];
      readonly complete: boolean;
    }
  | {
      /**
       * CR 704.5j: which of the same-named legendary permanents you keep.
       *
       * The only decision raised by a state-based action, and the only one whose
       * asked player is neither the active player nor the holder of priority.
       * `name` and `candidates` are on the decision because the option list
       * cannot carry them: every option is the same act pointed at a different
       * permanent, so a prompt with only the actions has nothing to put in its
       * headline.
       *
       * `complete` is unconditionally true, and no cap is threaded in. The
       * option list is the candidate list — one permanent, one option — so its
       * length is the number of same-named legends one player controls, which is
       * bounded by the battlefield and is two on every board anyone has played.
       */
      readonly kind: 'legendRule';
      readonly player: PlayerId;
      readonly name: string;
      readonly candidates: readonly ObjectId[];
      readonly options: readonly Action[];
      readonly complete: boolean;
    }
  | {
      readonly kind: 'triggerOrder';
      readonly player: PlayerId;
      readonly ordered: readonly TriggerOrderEntry[];
      readonly remaining: readonly TriggerOrderEntry[];
      readonly options: readonly Action[];
      readonly complete: true;
    }
  | {
      readonly kind: 'commanderReturn';
      readonly player: PlayerId;
      readonly options: readonly Action[];
      readonly complete: boolean;
    }
  | {
      readonly kind: 'exertChoice';
      readonly player: PlayerId;
      readonly oid: ObjectId;
      readonly options: readonly Extract<Action, { readonly type: 'chooseExert' }>[];
      readonly complete: true;
    };

/**
 * CR 307.1: your turn, a main phase, an empty stack, and priority.
 *
 * Named and extracted because two different rules ask for it: a sorcery is cast
 * at this window, and CR 702.6b's equip is activated only at it. A second copy
 * would be a second chance for the two to disagree about what a main phase is.
 */
function atSorcerySpeed(state: GameState, player: PlayerId): boolean {
  return (
    state.turn.active === player &&
    isMainPhase(state.turn.step) &&
    state.stack.length === 0 &&
    state.turn.priority === player
  );
}

function castingRuleBlocks(state: GameState, player: PlayerId): boolean {
  return state.turnPlayerRules.some((rule) => rule.rule === 'cantCastSpells' && rule.player === player);
}

function castPermissionError(state: GameState, player: PlayerId): string | undefined {
  if (castingRuleBlocks(state, player)) return "you can't cast spells this turn";
  const inCombat =
    state.turn.step === 'beginCombat' ||
    state.turn.step === 'declareAttackers' ||
    state.turn.step === 'declareBlockers' ||
    state.turn.step === 'firstStrikeDamage' ||
    state.turn.step === 'combatDamage' ||
    state.turn.step === 'endCombat';
  if (inCombat && staticPlayerRuleApplies(state, player, 'playersCantCastSpellsDuringCombat')) {
    return "players can't cast spells during combat";
  }
  if (staticPlayerRuleApplies(state, player, 'cantCastSpellsIfAttackedWithCreatureThisTurn')) {
    return "you can't cast spells after attacking with a creature this turn";
  }
  if (staticPlayerRuleApplies(state, player, 'cantCastMoreThanOneSpellEachTurn')) {
    return "you can't cast more than one spell each turn";
  }
  if (
    state.turn.active !== player &&
    (staticPlayerRuleApplies(state, player, 'cantCastOrActivateArtifactCreatureEnchantmentOnOpponentsTurn') ||
      staticPlayerRuleApplies(state, player, 'cantCastSpellsDuringYourTurn'))
  ) {
    return "you can't cast spells during an opponent's turn";
  }
  if (
    (state.turn.spellsCastThisTurn?.[player] ?? 0) >= 1 &&
    state.battlefield.some((oid) => {
      const obj = lookupObject(state.objects, oid);
      if (obj?.attachedToPlayer !== player) return false;
      const c = obj.copiableCard ?? obj.faceCard ?? obj.card;
      return isAuraCard(c) && c.aura.enchantedPlayerOneSpellPerTurn === true;
    })
  ) {
    return "you can't cast more than one spell each turn";
  }
  if (equipmentOpponentsCantCastDuringYourTurn(state, player)) {
    return "opponents can't cast spells during that Equipment's controller's turn";
  }
  if (!atSorcerySpeed(state, player) && staticPlayerRuleApplies(state, player, 'castSpellsOnlyAsSorcery')) {
    return 'you can cast spells only any time you could cast a sorcery';
  }
  return undefined;
}

function spellNameBlockedByLinkedExile(state: GameState, player: PlayerId, card: CastableCard): boolean {
  const subjectName = canonicalCardName(card.name);
  if (
    (state.cantCastCardNamesUntilNextTurn ?? []).some(
      (entry) => entry.opponent === player && canonicalCardName(entry.cardName) === subjectName,
    )
  ) {
    return true;
  }
  return state.battlefield.some((sourceOid) => {
    if (controllerOf(state, sourceOid) === player) return false;
    const hasRule = abilitiesOf(state, sourceOid).some(
      (ability) =>
        ability.kind === 'staticPlayerRule' &&
        (ability.rule === 'opponentsCantCastSameNameAsLinkedExile' ||
          ability.rule === 'opponentsCantCastSameNameAsCardExiledWithSource' ||
          ability.rule === 'opponentsCantCastChosenName'),
    );
    if (!hasRule) return false;
    const source = lookupObject(state.objects, sourceOid);
    if (source === undefined) return false;
    if (
      source.chosenCardName !== undefined &&
      canonicalCardName(source.chosenCardName) === subjectName &&
      abilitiesOf(state, sourceOid).some(
        (ability) => ability.kind === 'staticPlayerRule' && ability.rule === 'opponentsCantCastChosenName',
      )
    ) {
      return true;
    }
    const departureMatches = (source.returnFromExileOnDeparture ?? []).some((entry) => {
      const exiled = lookupObject(state.objects, entry.oid);
      return (
        exiled?.zone === 'exile' &&
        (exiled.incarnation ?? 0) === entry.incarnation &&
        canonicalCardName(exiled.card.name) === subjectName
      );
    });
    if (departureMatches) return true;
    return (source.linkedExile ?? []).some((entry) => {
      const exiled = lookupObject(state.objects, entry.oid);
      return (
        exiled?.zone === 'exile' &&
        exiled.linkedExileId === entry.linkId &&
        canonicalCardName(exiled.card.name) === subjectName
      );
    });
  });
}

function spellNameBlockedByChosenName(state: GameState, card: CastableCard): boolean {
  const subjectName = canonicalCardName(card.name);
  return state.battlefield.some((sourceOid) => {
    const chosen = lookupObject(state.objects, sourceOid)?.chosenCardName;
    if (chosen === undefined || canonicalCardName(chosen) !== subjectName) return false;
    return abilitiesOf(state, sourceOid).some(
      (ability) => ability.kind === 'staticPlayerRule' && ability.rule === 'chosenNameSpellsCantBeCast',
    );
  });
}

function cardCastingRestrictionError(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
): string | undefined {
  if (spellNameBlockedByChosenName(state, card)) {
    return "spells with the chosen name can't be cast";
  }
  if (
    state.turn.playersCantCastNoncreatureSpellsThisTurn?.includes(player) === true &&
    card.kind !== 'creature'
  ) {
    return "you can't cast noncreature spells this turn";
  }
  if (spellNameBlockedByLinkedExile(state, player, card)) {
    return "opponents can't cast spells with the same name as the exiled card";
  }
  if (
    staticPlayerRuleInstances(state, player, 'opponentsCantCastSpellsOfChosenColor').some((instance) => {
      const chosen = tryObject(state, instance.sourceOid)?.chosenColors ?? [];
      return card.colors.some((color) => chosen.includes(color));
    })
  ) {
    return "you can't cast spells of the chosen color";
  }
  if (
    card.kind !== 'creature' &&
    state.cantCastNoncreatureUntilNextTurn?.some((entry) => entry.player === player) === true
  ) {
    return "you can't cast noncreature spells until your opponent's next turn";
  }
  if (
    card.kind !== 'creature' &&
    isNoncreatureSpellBlockedByGameRule(state, manaValue(card.manaCost), card.manaCost.hasX)
  ) {
    return "that noncreature spell can't be cast";
  }
  if (playerMaxOneSpellPerTurn(state, player) && (state.turn.spellsCastThisTurn?.[player] ?? 0) >= 1) {
    return "you can't cast more than one spell each turn";
  }
  if (card.additionalCost !== undefined && 'returnPermanentToHand' in card.additionalCost) {
    const filter = card.additionalCost.returnPermanentToHand.filter;
    const hasBounceable = state.battlefield.some((permOid) => {
      if (controllerOf(state, permOid) !== player) return false;
      const types = filter.cardTypes;
      return types === undefined || types.some((t) => hasCardType(state, permOid, t));
    });
    if (!hasBounceable) return 'you control no permanent to return to its owner’s hand as an additional cost';
  }
  if (
    card.kind === 'creature' &&
    card.opponentsLifeLostThisTurnCasting === true &&
    lifeLostByOpponentsThisTurn(state, player) === 0
  ) {
    return renderOpponentLifeLossCastingRestriction(card.name);
  }
  const restriction = card.castingRestriction;
  if (restriction === undefined) return undefined;
  switch (restriction.kind) {
    case 'prohibitedPlayerTurns':
      return state.turn.active === player && restriction.turns.includes(playerOf(state, player).turnsBegun)
        ? renderCastingRestriction(restriction, card.name)
        : undefined;
    case 'onlyIfControlsLegendaryCreatureOrPlaneswalker':
      return state.battlefield.some(
        (oid) =>
          controllerOf(state, oid) === player &&
          satisfiesTargetFilter(state, oid, {
            supertypes: ['legendary'],
            cardTypes: ['creature', 'planeswalker'],
          }),
      )
        ? undefined
        : renderCastingRestriction(restriction, card.name);
    case 'onlyIf': {
      const context = { state, battlefield: state.battlefield, map: derivedCharacteristics(state) };
      return conditionHolds(context, restriction.condition, oid, player)
        ? undefined
        : renderCastingRestriction(restriction, card.name);
    }
  }
}

function conditionalFlashApplies(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
): boolean {
  if (card.conditionalFlash === undefined) return false;
  const context = { state, battlefield: state.battlefield, map: derivedCharacteristics(state) };
  return conditionHolds(context, card.conditionalFlash.condition, oid, player);
}

function hasTemporaryGraveyardCastPermission(state: GameState, player: PlayerId, oid: ObjectId): boolean {
  const object = lookupObject(state.objects, oid);
  return (
    object?.zone === 'graveyard' &&
    object.graveyardCastPermission?.player === player &&
    object.graveyardCastPermission.turn === state.turn.number &&
    state.turn.step !== 'cleanup'
  );
}

function mayCastFromGraveyard(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
): boolean {
  if (hasTemporaryGraveyardCastPermission(state, player, oid)) return true;
  if (
    (card.kind === 'instant' || card.kind === 'sorcery') &&
    state.emblems.some(
      (emblem) => emblem.controller === player && 'castInstantAndSorceryFromGraveyardExile' in emblem.spec,
    )
  ) {
    return true;
  }
  if (
    isPermanentCard(card) &&
    state.turn.active === player &&
    staticPlayerRuleApplies(state, player, 'playOneOfEachPermanentTypeFromGraveyardEachTurn')
  ) {
    return true;
  }
  if (state.playLandsAndCastSpellsFromGraveyardThisTurn?.includes(player) === true) {
    return true;
  }
  if (
    (state.turn.castSubtypeFromGraveyardThisTurn ?? []).some(
      (entry) =>
        entry.player === player &&
        (card.subtypes.includes(entry.subtype) ||
          card.keywordAbilities?.some((k) => k.kind === 'changeling') === true),
    )
  ) {
    return true;
  }
  if (card.kind === 'creature' && state.turn.active === player) {
    const used = state.turn.usedGraveyardSubtypeCastSources ?? [];
    const hasUnusedSubtypeGrant = staticPlayerRuleInstances(
      state,
      player,
      'castOneCreatureOfSubtypeFromGraveyardEachTurn',
    ).some((instance) => {
      const sourceObj = lookupObject(state.objects, instance.sourceOid);
      if (sourceObj === undefined) return false;
      const key = `${instance.sourceOid}:${String(sourceObj.incarnation ?? 0)}`;
      if (used.includes(key)) return false;
      const ability = abilitiesOf(state, instance.sourceOid)[instance.abilityIndex];
      if (ability?.kind !== 'staticPlayerRule' || ability.subtype === undefined) return false;
      return (
        card.subtypes.includes(ability.subtype) ||
        card.keywordAbilities?.some((k) => k.kind === 'changeling') === true
      );
    });
    if (hasUnusedSubtypeGrant) return true;
  }
  if (
    cardHasCyclingAbility(card) &&
    staticPlayerRuleApplies(state, player, 'castCyclingSpellsFromGraveyard')
  ) {
    return true;
  }
  if (
    isPermanentCard(card) &&
    state.turn.active === player &&
    playerHasUnusedBroodshipGraveyardCast(state, player) &&
    state.battlefield.some((bOid) => controllerOf(state, bOid) === player && hasCardType(state, bOid, 'land'))
  ) {
    return true;
  }
  if (card.castFromGraveyard === undefined) return false;
  if (card.castFromGraveyard.condition === undefined) return true;
  const context = { state, battlefield: state.battlefield, map: derivedCharacteristics(state) };
  return conditionHolds(context, card.castFromGraveyard.condition, oid, player);
}

function castTimingError(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
): string | undefined {
  const permission = castPermissionError(state, player);
  if (permission !== undefined) return permission;
  const restriction = cardCastingRestrictionError(state, player, oid, card);
  if (restriction !== undefined) return restriction;
  if (
    card.kind === 'instant' ||
    card.keywordAbilities?.some((ability) => ability.kind === 'flash') === true ||
    atSorcerySpeed(state, player) ||
    flashCastingPermissionApplies(state, player, oid, card) ||
    (card.kind === 'sorcery' &&
      state.castSorceriesAsThoughFlashUntilNextTurn?.some((entry) => entry.player === player) === true) ||
    conditionalFlashApplies(state, player, oid, card) ||
    card.flashWithAdditionalCost !== undefined ||
    (card.kind === 'enchantment' && card.flashUnlessCleanupSacrifice === true) ||
    (printedCardTypes(card).includes('creature') &&
      state.mayCastCreatureSpellsWithFlashThisTurn?.includes(player) === true)
  ) {
    return undefined;
  }
  return 'wrong timing for this card type';
}

/**
 * The X values worth offering for one card, or the single `undefined` slot a
 * card with no X carries — so `castOptions` can loop over one list either
 * way rather than branching its whole body on `hasX`.
 *
 * Bounded by `cap` the same way `cartesian` bounds target combinations,
 * because a spell with a large affordable range would otherwise multiply the
 * enumeration by that range on its own, uncapped by anything else in this
 * function. `complete` reports the truncation the same way `cartesian`'s
 * does, so a sweep that ran out of room here can tell.
 */
function xOptionsFor(
  state: GameState,
  player: PlayerId,
  card: CastableCard,
  cap: number,
  oid?: ObjectId,
): { readonly values: readonly (number | undefined)[]; readonly complete: boolean } {
  const hasGraveyardExileX = spellExileFromGraveyardRequirement(card, 'mana') === 'X';
  const hasPayXLife = spellPayXLifeRequirement(card, 'mana');
  const shoalAlt =
    card.alternativeCost?.kind === 'exileFromHand' && card.alternativeCost.manaValueEqualsX === true
      ? card.alternativeCost
      : undefined;
  if (!card.manaCost.hasX && !hasGraveyardExileX && !hasPayXLife) {
    if (
      card.kind === 'creature' &&
      staticPlayerRuleApplies(state, player, 'creatureSpellsMayPayExtraManaForCounters')
    ) {
      const baseCost = effectiveManaCost(state, player, card);
      if (!canPay(state, player, baseCost)) return { values: [], complete: true };
      const values: (number | undefined)[] = [undefined];
      for (let extra = 1; extra <= Math.min(MAX_CHOSEN_X, cap); extra += 1) {
        if (!canPay(state, player, effectiveManaCost(state, player, card, extra))) break;
        values.push(extra);
      }
      return { values, complete: true };
    }
    return { values: [undefined], complete: true };
  }
  if (shoalAlt !== undefined && !hasGraveyardExileX && !hasPayXLife) {
    const manaMax = maxPayableX(state, player, card, oid);
    const allowed = new Set<number>();
    if (manaMax !== null) {
      const manaCeiling = Math.min(manaMax, MAX_CHOSEN_X);
      for (let v = 0; v <= manaCeiling; v += 1) allowed.add(v);
    }
    if (oid !== undefined) {
      for (const candidate of exileCandidates(state, player, oid, shoalAlt.color)) {
        const mv = cardManaValue(getObject(state, candidate).card);
        if (mv >= 0 && mv <= MAX_CHOSEN_X) allowed.add(mv);
      }
    }
    const sorted = [...allowed].sort((a, b) => a - b);
    const bounded = sorted.slice(0, cap + 1);
    return { values: bounded, complete: bounded.length === sorted.length };
  }
  let max = MAX_CHOSEN_X;
  if (card.manaCost.hasX) {
    const manaMax = maxPayableX(state, player, card, oid);
    if (manaMax === null) return { values: [], complete: true };
    max = Math.min(max, manaMax);
  }
  if (hasGraveyardExileX) {
    const graveyardMax =
      oid === undefined
        ? playerOf(state, player).graveyard.length
        : spellGraveyardExileCandidates(state, player, oid).length;
    max = Math.min(max, graveyardMax);
  }
  if (hasPayXLife) {
    const lifeMax = canPayLifeOrSacrificeCreatureForCost(state)
      ? Math.max(0, playerOf(state, player).life)
      : 0;
    max = Math.min(max, lifeMax);
  }
  // `MAX_CHOSEN_X` is a legality bound, not an enumeration bound, so it
  // narrows the range before `cap` does and never marks the result
  // incomplete: an X above it is a value `validateCast` refuses, not one this
  // function ran out of room for. Reporting it as truncation would tell a
  // sweep the kernel has more legal casts here than it does. Without this the
  // enumeration would offer casts its own validator throws on, which is the
  // one disagreement between the two lists this file exists to prevent.
  const announceable = Math.min(max, MAX_CHOSEN_X);
  const bounded = Math.min(announceable, cap);
  return {
    values: Array.from({ length: bounded + 1 }, (_, index) => index),
    complete: bounded === announceable,
  };
}

/**
 * The mode indices worth offering for one card, or the single `undefined`
 * slot a non-modal card carries — `xOptionsFor`'s shape, so `castOptions` can
 * loop over one list either way rather than branching on whether the card is
 * modal. CR 700.2 caps a mode list at `MAX_MODES` (6) in the schema itself
 * (`@mtg/dsl`'s `modal.ts`), an order of magnitude under any cap this file
 * enforces, so there is nothing here for `cap` to bound.
 */
function isEntwinedChoice(card: CastableCard, mode: number | undefined): boolean {
  return (
    (card.kind === 'instant' || card.kind === 'sorcery') &&
    card.entwine !== undefined &&
    card.modes !== undefined &&
    mode === card.modes.length
  );
}

function conditionalModesConditionMet(
  state: GameState,
  player: PlayerId,
  card: CastableCard,
  kicked: number | undefined,
): boolean {
  if ((card.kind !== 'instant' && card.kind !== 'sorcery') || card.conditionalModes === undefined) {
    return false;
  }
  switch (card.conditionalModes.condition) {
    case 'controlCommander': {
      const cmdOid = state.commander?.cards[player];
      if (cmdOid === undefined) return false;
      const obj = lookupObject(state.objects, cmdOid);
      return obj !== undefined && obj.zone === 'battlefield' && controllerOf(state, cmdOid) === player;
    }
    case 'kicked':
      return kicked !== undefined && kicked > 0;
    case 'controlWizard':
      return state.battlefield.some(
        (oid) =>
          controllerOf(state, oid) === player && characteristicsOf(state, oid).subtypes.includes('Wizard'),
      );
    case 'controlArtifactAndEnchantment': {
      let hasArt = false;
      let hasEnch = false;
      for (const oid of state.battlefield) {
        if (controllerOf(state, oid) !== player) continue;
        const types = characteristicsOf(state, oid).cardTypes;
        if (types.includes('artifact')) hasArt = true;
        if (types.includes('enchantment')) hasEnch = true;
        if (hasArt && hasEnch) return true;
      }
      return false;
    }
    case 'descendedThisTurn':
      return (state.turn.graveyardEntriesThisTurn ?? []).some((entry) => {
        const obj = lookupObject(state.objects, entry.oid);
        if (obj === undefined || obj.owner !== player) return false;
        const kind = obj.card.kind;
        return (
          kind === 'creature' ||
          kind === 'artifact' ||
          kind === 'enchantment' ||
          kind === 'land' ||
          kind === 'planeswalker'
        );
      });
    case 'opponentGraveyardAtLeastEight':
      return playerOf(state, opponentOf(player)).graveyard.length >= 8;
    case 'additionalCostPaid':
      return true;
  }
}

function modeOptionsFor(
  card: CastableCard,
  state?: GameState,
  player?: PlayerId,
  kicked?: number,
): readonly (number | undefined)[] {
  if (card.modes === undefined) return [undefined];
  if (card.modeRange !== undefined) {
    if (card.modeRange.allowRepeat === true) {
      return repeatableModeChoices(card.modes.length, card.modeRange.min);
    }
    return Array.from({ length: 2 ** card.modes.length }, (_, choice) => choice).filter(
      (choice) => selectedSpellModes(card, choice) !== undefined,
    );
  }
  const modalBonus = card.kind === 'instant' || card.kind === 'sorcery' ? card.modalBonus : undefined;
  if (modalBonus !== undefined) {
    const unlocked =
      state !== undefined &&
      player !== undefined &&
      modalBonusConditionHolds(state, player, modalBonus.condition, kicked);
    const maxAllowed = unlocked
      ? modalBonus.unlockedMax === 'anyNumber'
        ? card.modes.length
        : modalBonus.unlockedMax
      : 1;
    const minAllowed =
      unlocked && !modalBonus.optional && modalBonus.unlockedMax !== 'anyNumber' ? modalBonus.unlockedMax : 1;
    return Array.from({ length: 2 ** card.modes.length }, (_, choice) => choice).filter((choice) => {
      const selected = selectedSpellModes(card, choice);
      return selected !== undefined && selected.length >= minAllowed && selected.length <= maxAllowed;
    });
  }
  if ((card.kind === 'instant' || card.kind === 'sorcery') && card.conditionalModes !== undefined) {
    const cond = card.conditionalModes;
    const all = Array.from({ length: 2 ** card.modes.length }, (_, choice) => choice).filter(
      (choice) => selectedSpellModes(card, choice) !== undefined,
    );
    if (state === undefined || player === undefined) {
      return all;
    }
    const met = conditionalModesConditionMet(state, player, card, kicked);
    return all.filter((choice) => {
      const count = selectedSpellModes(card, choice)?.length ?? 0;
      if (!met) return count === 1;
      return cond.optional === true
        ? count === 1 || (count >= cond.min && count <= cond.max)
        : count >= cond.min && count <= cond.max;
    });
  }
  const base = card.modes.map((_, index) => index);
  return (card.kind === 'instant' || card.kind === 'sorcery') && card.entwine !== undefined
    ? [...base, card.modes.length]
    : base;
}

/**
 * Builds one `castSpell` action. `x`, `mode` and `multiTargets` are each
 * independently optional and `exactOptionalPropertyTypes` forbids writing
 * `undefined` into any of the three slots (`actions.ts`'s docblock on `x`),
 * so each is folded in through a conditional spread that omits the key
 * entirely when the value is `undefined` rather than setting it to
 * `undefined` — the same construction `pushSpell` (`stack.ts`) and
 * `ApplyContext` (`effects.ts`) already use for their own optional fields,
 * and the one this replaced a three-field-only four-branch `if` chain with:
 * a fourth optional field would have doubled that chain to eight branches
 * for no reader benefit over the spread saying the same thing once.
 */
function buildCastAction(
  player: PlayerId,
  oid: ObjectId,
  targets: readonly (Target | null)[],
  x: number | undefined,
  mode: number | undefined,
  multiTargets: Readonly<Record<number, readonly Target[]>> | undefined,
  damageAllocations: DamageAllocations | undefined,
  castingCost: CastingCostChoice | undefined,
  sacrifices: readonly ObjectId[] | undefined,
  discards: readonly ObjectId[] | undefined,
  face?: CastFaceChoice,
  kicked?: number,
  lifePaid?: readonly Color[],
  exiles?: readonly ObjectId[],
  reveals?: readonly ObjectId[],
  exiledFromGraveyard?: readonly ObjectId[],
  replicate?: number,
  buyback?: true,
  tappedPermanents?: readonly ObjectId[],
): Extract<Action, { type: 'castSpell' }> {
  return {
    type: 'castSpell',
    player,
    oid,
    targets,
    ...castFaceFields(face),
    ...(x !== undefined ? { x } : {}),
    ...(mode !== undefined ? { mode } : {}),
    ...(multiTargets !== undefined ? { multiTargets } : {}),
    ...(damageAllocations !== undefined ? { damageAllocations } : {}),
    ...(castingCost !== undefined ? { castingCost } : {}),
    ...(sacrifices !== undefined ? { sacrifices } : {}),
    ...(discards !== undefined ? { discards } : {}),
    ...(kicked !== undefined ? { kicked } : {}),
    ...(replicate !== undefined ? { replicate } : {}),
    ...(buyback !== undefined ? { buyback } : {}),
    ...(tappedPermanents !== undefined ? { tappedPermanents } : {}),
    ...(lifePaid !== undefined ? { lifePaid } : {}),
    ...(exiles !== undefined ? { exiles } : {}),
    ...(reveals !== undefined ? { reveals } : {}),
    ...(exiledFromGraveyard !== undefined ? { exiledFromGraveyard } : {}),
  };
}

/** Exploration Broodship 8+: whether controller has an unused once-per-turn graveyard permanent cast this turn. */
function playerHasUnusedBroodshipGraveyardCast(state: GameState, player: PlayerId): boolean {
  const used = state.turn.broodshipGraveyardCastUsedSourceOids ?? [];
  return staticPlayerRuleInstances(state, player, 'explorationBroodshipStationEightTier').some((instance) => {
    const src = lookupObject(state.objects, instance.sourceOid);
    if (src === undefined || counterCount(src.counters, 'charge') < 8) return false;
    const key = `${instance.sourceOid}:${String(src.incarnation ?? 0)}`;
    return !used.includes(key);
  });
}

/** Deeproot Historian: whether a graveyard card has retrace (printed or granted to Merfolk/Druid cards). */
function cardHasRetrace(state: GameState, player: PlayerId, card: CastableCard): boolean {
  if ((card.kind === 'instant' || card.kind === 'sorcery') && card.retrace === true) return true;
  if (!staticPlayerRuleApplies(state, player, 'merfolkAndDruidGraveyardCardsHaveRetrace')) return false;
  return (
    card.subtypes.includes('Merfolk') ||
    card.subtypes.includes('Druid') ||
    card.keywordAbilities?.some((k) => k.kind === 'changeling') === true
  );
}

/** The filtered permanent payment belonging to the selected casting price (or kicker/buyback). */
function spellSacrificeRequirement(
  card: CastableCard,
  castingCost: CastingCostChoice,
  buyback?: true,
  kicked?: number,
  fromGraveyard?: boolean,
  entwined?: boolean,
  state?: GameState,
  player?: PlayerId,
) {
  if (
    fromGraveyard === true &&
    castingCost === 'mana' &&
    isPermanentCard(card) &&
    state !== undefined &&
    player !== undefined &&
    state.turn.active === player &&
    card.castFromGraveyard === undefined &&
    playerHasUnusedBroodshipGraveyardCast(state, player) &&
    !staticPlayerRuleApplies(state, player, 'playOneOfEachPermanentTypeFromGraveyardEachTurn') &&
    state.playLandsAndCastSpellsFromGraveyardThisTurn?.includes(player) !== true
  ) {
    return {
      filter: { cardTypes: ['land' as const] },
      count: 1,
    };
  }
  if (
    entwined === true &&
    (card.kind === 'instant' || card.kind === 'sorcery') &&
    card.entwine?.sacrificeLands !== undefined
  ) {
    return {
      filter: { cardTypes: ['land' as const] },
      count: card.entwine.sacrificeLands,
    };
  }
  if (
    fromGraveyard === true &&
    castingCost === 'mana' &&
    card.castFromGraveyard?.sacrificeCreatures !== undefined
  ) {
    return {
      filter: { cardTypes: ['creature' as const] },
      count: card.castFromGraveyard.sacrificeCreatures,
    };
  }
  if (castingCost === 'alternative') {
    return card.alternativeCost !== undefined && 'sacrificeMatching' in card.alternativeCost
      ? card.alternativeCost.sacrificeMatching
      : undefined;
  }
  if ((kicked ?? 0) > 0 && card.kicker?.sacrificeMatching !== undefined) {
    return card.kicker.sacrificeMatching;
  }
  if (
    castingCost === 'flashback' &&
    (card.kind === 'instant' || card.kind === 'sorcery') &&
    card.flashbackCost?.sacrificeMatching !== undefined
  ) {
    return card.flashbackCost.sacrificeMatching;
  }
  if (buyback === true && card.buyback?.sacrificeMatching !== undefined) {
    return card.buyback.sacrificeMatching;
  }
  const cost = card.additionalCost;
  return cost !== undefined && 'sacrificeMatching' in cost ? cost.sacrificeMatching : undefined;
}

function matchesSacrificePayment(
  state: GameState,
  oid: ObjectId,
  payment: { readonly filter: TargetFilter; readonly alternateFilter?: TargetFilter | undefined },
): boolean {
  return (
    satisfiesTargetFilter(state, oid, payment.filter) ||
    (payment.alternateFilter !== undefined && satisfiesTargetFilter(state, oid, payment.alternateFilter))
  );
}

function spellDiscardOrPayLifeRequirement(card: CastableCard, castingCost: CastingCostChoice) {
  if (castingCost === 'alternative') return undefined;
  const cost = card.additionalCost;
  return cost !== undefined && 'discardOrPayLife' in cost ? cost.discardOrPayLife : undefined;
}

/** The hand-card payment belonging to the selected casting price. */
function spellDiscardRequirement(
  card: CastableCard,
  castingCost: CastingCostChoice,
  buyback?: true,
  mode?: number,
): { readonly count: number; readonly filter?: CardFilter } | undefined {
  if (castingCost === 'alternative') return undefined;
  let count = 0;
  let filter: CardFilter | undefined;
  const cost = card.additionalCost;
  if (cost !== undefined && 'discard' in cost) count += cost.discard;
  else if (cost !== undefined && 'discardMatching' in cost) {
    count += 1;
    filter = cost.discardMatching;
  }
  if (castingCost === 'retrace') {
    count += 1;
    filter = { cardTypes: ['land'] };
  }
  if (castingCost === 'jumpStart') count += 1;
  if (
    castingCost === 'flashback' &&
    (card.kind === 'instant' || card.kind === 'sorcery') &&
    card.flashbackCost?.discard !== undefined
  ) {
    count += card.flashbackCost.discard;
  }
  if (buyback === true && card.buyback?.discard !== undefined) count += card.buyback.discard;
  if (
    mode !== undefined &&
    (card.kind === 'instant' || card.kind === 'sorcery') &&
    card.escalate?.discardCards !== undefined
  ) {
    const selectedModes = selectedSpellModes(card, mode);
    if (selectedModes !== undefined && selectedModes.length > 1) {
      count += card.escalate.discardCards * (selectedModes.length - 1);
    }
  }
  return count > 0 ? { count, ...(filter === undefined ? {} : { filter }) } : undefined;
}

/** The untapped permanent cohort tapped to pay a flashback, escalate, or additional cost. */
function spellTapRequirement(card: CastableCard, castingCost: CastingCostChoice, mode?: number) {
  if (
    mode !== undefined &&
    (card.kind === 'instant' || card.kind === 'sorcery') &&
    card.escalate?.tapControlledCreatures !== undefined
  ) {
    const selectedModes = selectedSpellModes(card, mode);
    if (selectedModes !== undefined && selectedModes.length > 1) {
      return {
        filter: { cardTypes: ['creature' as const] },
        count: card.escalate.tapControlledCreatures * (selectedModes.length - 1),
      };
    }
  }
  if (
    castingCost === 'flashback' &&
    (card.kind === 'instant' || card.kind === 'sorcery') &&
    card.flashbackCost?.tapMatching !== undefined
  ) {
    return card.flashbackCost.tapMatching;
  }
  if (castingCost === 'alternative') {
    return card.alternativeCost?.kind === 'manaAndTapMatching' ? card.alternativeCost.tapMatching : undefined;
  }
  const cost = card.additionalCost;
  return cost !== undefined && 'tapMatching' in cost ? cost.tapMatching : undefined;
}

function spellTapPayments(
  state: GameState,
  player: PlayerId,
  card: CastableCard,
  castingCost: CastingCostChoice,
  cap: number,
  mode?: number,
): Enumerated<readonly ObjectId[]> {
  const requirement = spellTapRequirement(card, castingCost, mode);
  if (requirement === undefined) return { items: [[]], complete: true };
  const candidates = state.battlefield.filter(
    (oid) =>
      controllerOf(state, oid) === player &&
      !getObject(state, oid).tapped &&
      satisfiesTargetFilter(state, oid, requirement.filter),
  );
  return combinations(candidates, requirement.count, cap);
}

function validateSpellTaps(
  state: GameState,
  player: PlayerId,
  card: CastableCard,
  castingCost: CastingCostChoice,
  offered: readonly ObjectId[],
  mode?: number,
): string | null {
  const requirement = spellTapRequirement(card, castingCost, mode);
  const wanted = requirement?.count ?? 0;
  if (offered.length !== wanted) {
    return requirement === undefined
      ? `this spell taps nothing as an additional cost, and ${String(offered.length)} was offered`
      : `the cost taps ${String(wanted)} untapped matching permanents, and ${String(offered.length)} was offered`;
  }
  if (requirement === undefined) return null;
  const eligible = new Set(
    state.battlefield.filter(
      (oid) =>
        controllerOf(state, oid) === player &&
        !getObject(state, oid).tapped &&
        satisfiesTargetFilter(state, oid, requirement.filter),
    ),
  );
  const seen = new Set<ObjectId>();
  for (const oid of offered) {
    if (seen.has(oid)) return `${oid} was offered twice`;
    seen.add(oid);
    if (!eligible.has(oid)) {
      return `${oid} is not an untapped matching permanent you control`;
    }
  }
  return null;
}

/** The hand-card reveal payment belonging to the selected casting price. */
function spellRevealRequirement(card: CastableCard, castingCost: CastingCostChoice): CardFilter | undefined {
  if (castingCost === 'alternative') return undefined;
  const cost = card.additionalCost;
  return cost !== undefined && 'revealMatching' in cost ? cost.revealMatching : undefined;
}

/** Optional reveal-or-pay-extra-mana additional cost (e.g. Silvergill Adept). */
function spellRevealOrPayRequirement(card: CastableCard, castingCost: CastingCostChoice) {
  if (castingCost === 'alternative') return undefined;
  const cost = card.additionalCost;
  return cost !== undefined && 'revealMatchingOrPayMana' in cost ? cost.revealMatchingOrPayMana : undefined;
}

/** Optional reveal-from-hand additional cost with no mana surcharge (e.g. Orator of Ojutai). */
function spellOptionalRevealRequirement(
  card: CastableCard,
  castingCost: CastingCostChoice,
): CardFilter | undefined {
  if (castingCost === 'alternative') return undefined;
  const cost = card.additionalCost;
  return cost !== undefined && 'optionalRevealFromHand' in cost ? cost.optionalRevealFromHand : undefined;
}

/** The fixed-count graveyard-card exile payment belonging to the selected casting price. */
function spellFixedExileFromGraveyardRequirement(card: CastableCard, castingCost: CastingCostChoice) {
  if (castingCost === 'alternative') return undefined;
  if (castingCost === 'escape' && card.escape !== undefined) {
    return { count: card.escape.exileCount, filter: undefined };
  }
  const cost = card.additionalCost;
  return cost !== undefined && 'exileFromGraveyard' in cost ? cost.exileFromGraveyard : undefined;
}

function spellExileFromGraveyardCandidates(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  filter: CardFilter | undefined,
): readonly ObjectId[] {
  // CR 601.2a: the spell moves to the stack before costs are paid, so it can never exile itself.
  const graveyard = playerOf(state, player).graveyard.filter((candidate) => candidate !== oid);
  return filter === undefined ? graveyard : selectPrintedByCardFilter(state, graveyard, filter);
}

function spellExileFromGraveyardPayments(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
  castingCost: CastingCostChoice,
  cap: number,
): Enumerated<readonly ObjectId[]> {
  const requirement = spellFixedExileFromGraveyardRequirement(card, castingCost);
  if (requirement === undefined) {
    if (
      castingCost !== 'alternative' &&
      card.additionalCost !== undefined &&
      'optionalExileFromGraveyardForManaReduction' in card.additionalCost
    ) {
      const filter = card.additionalCost.optionalExileFromGraveyardForManaReduction.filter;
      const candidates = spellExileFromGraveyardCandidates(state, player, oid, filter);
      const items: (readonly ObjectId[])[] = [];
      let complete = true;
      for (let count = 0; count <= candidates.length; count += 1) {
        if (items.length >= cap) {
          complete = false;
          break;
        }
        const batch = combinations(candidates, count, cap - items.length);
        items.push(...batch.items);
        if (!batch.complete) {
          complete = false;
          break;
        }
      }
      return { items, complete };
    }
    return { items: [[]], complete: true };
  }
  return combinations(
    spellExileFromGraveyardCandidates(state, player, oid, requirement.filter),
    requirement.count,
    cap,
  );
}

function validateSpellExileFromGraveyard(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
  castingCost: CastingCostChoice,
  offered: readonly ObjectId[],
  delve: readonly ObjectId[] | undefined,
): string | null {
  const requirement = spellFixedExileFromGraveyardRequirement(card, castingCost);
  if (requirement === undefined) {
    if (
      castingCost !== 'alternative' &&
      card.additionalCost !== undefined &&
      'optionalExileFromGraveyardForManaReduction' in card.additionalCost
    ) {
      const filter = card.additionalCost.optionalExileFromGraveyardForManaReduction.filter;
      const eligible = new Set(spellExileFromGraveyardCandidates(state, player, oid, filter));
      const delved = new Set(delve ?? []);
      const seen = new Set<ObjectId>();
      for (const candidate of offered) {
        if (seen.has(candidate)) return `${candidate} was offered twice`;
        seen.add(candidate);
        if (delved.has(candidate)) return `${candidate} cannot pay both delve and an additional exile cost`;
        if (!eligible.has(candidate)) return `${candidate} is not an eligible card in your graveyard`;
      }
      return null;
    }
    return offered.length === 0
      ? null
      : `this spell exiles nothing from your graveyard as an additional cost, and ${String(offered.length)} was offered`;
  }
  if (offered.length !== requirement.count) {
    return `the additional cost exiles ${String(requirement.count)} matching card(s) from your graveyard, and ${String(offered.length)} was offered`;
  }
  const eligible = new Set(spellExileFromGraveyardCandidates(state, player, oid, requirement.filter));
  const delved = new Set(delve ?? []);
  const seen = new Set<ObjectId>();
  for (const candidate of offered) {
    if (seen.has(candidate)) return `${candidate} was offered twice`;
    seen.add(candidate);
    if (delved.has(candidate)) return `${candidate} cannot pay both delve and an additional exile cost`;
    if (!eligible.has(candidate)) return `${candidate} is not an eligible card in your graveyard`;
  }
  return null;
}

function revealCandidates(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  filter: CardFilter,
): readonly ObjectId[] {
  const hand = playerOf(state, player).hand.filter((candidate) => candidate !== oid);
  return selectPrintedByCardFilter(state, hand, filter);
}

function spellRevealPayments(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
  castingCost: CastingCostChoice,
  cap: number,
): Enumerated<readonly ObjectId[]> {
  const orPay = spellRevealOrPayRequirement(card, castingCost);
  if (orPay !== undefined) {
    const candidates = revealCandidates(state, player, oid, orPay.filter);
    const all: (readonly ObjectId[])[] = [[], ...candidates.map((candidate) => [candidate])];
    return { items: all.slice(0, cap), complete: all.length <= cap };
  }
  const optionalReveal = spellOptionalRevealRequirement(card, castingCost);
  if (optionalReveal !== undefined) {
    const candidates = revealCandidates(state, player, oid, optionalReveal);
    const all: (readonly ObjectId[])[] = [[], ...candidates.map((candidate) => [candidate])];
    return { items: all.slice(0, cap), complete: all.length <= cap };
  }
  const filter = spellRevealRequirement(card, castingCost);
  if (filter === undefined) return { items: [[]], complete: true };
  return combinations(revealCandidates(state, player, oid, filter), 1, cap);
}

function validateSpellReveals(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
  castingCost: CastingCostChoice,
  offered: readonly ObjectId[],
): string | null {
  const orPay = spellRevealOrPayRequirement(card, castingCost);
  if (orPay !== undefined) {
    if (offered.length === 0) return null;
    if (offered.length !== 1) {
      return `the additional cost reveals at most one matching card from your hand, and ${String(offered.length)} was offered`;
    }
    return revealCandidates(state, player, oid, orPay.filter).includes(offered[0]!)
      ? null
      : `${offered[0]!} is not another matching card in your hand`;
  }
  const optionalReveal = spellOptionalRevealRequirement(card, castingCost);
  if (optionalReveal !== undefined) {
    if (offered.length === 0) return null;
    if (offered.length !== 1) {
      return `the additional cost reveals at most one matching card from your hand, and ${String(offered.length)} was offered`;
    }
    return revealCandidates(state, player, oid, optionalReveal).includes(offered[0]!)
      ? null
      : `${offered[0]!} is not another matching card in your hand`;
  }
  const filter = spellRevealRequirement(card, castingCost);
  if (filter === undefined) {
    return offered.length === 0
      ? null
      : `this spell reveals nothing from hand, and ${String(offered.length)} was offered`;
  }
  if (offered.length !== 1) {
    return `the additional cost reveals one matching card from your hand, and ${String(offered.length)} was offered`;
  }
  return revealCandidates(state, player, oid, filter).includes(offered[0]!)
    ? null
    : `${offered[0]!} is not another matching card in your hand`;
}

function spellExileFromGraveyardRequirement(
  card: CastableCard,
  castingCost: CastingCostChoice,
): 'X' | undefined {
  if (castingCost === 'alternative' || (card.kind !== 'instant' && card.kind !== 'sorcery')) {
    return undefined;
  }
  const cost = card.additionalCost;
  return cost !== undefined && 'exileCardsFromGraveyard' in cost ? cost.exileCardsFromGraveyard : undefined;
}

function spellPayXLifeRequirement(card: CastableCard, castingCost: CastingCostChoice): boolean {
  if (castingCost === 'alternative' || (card.kind !== 'instant' && card.kind !== 'sorcery')) {
    return false;
  }
  return card.additionalCost !== undefined && 'payXLife' in card.additionalCost;
}

function spellGraveyardExileCandidates(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
): readonly ObjectId[] {
  return playerOf(state, player).graveyard.filter((candidate) => candidate !== oid);
}

function spellExileColor(card: CastableCard, castingCost: CastingCostChoice): Color | undefined {
  if (castingCost === 'alternative' && card.alternativeCost?.kind === 'exileFromHand') {
    return card.alternativeCost.color;
  }
  if (castingCost !== 'evoke') return undefined;
  const evoke = card.keywordAbilities?.find((ability) => ability.kind === 'evoke');
  return evoke?.kind === 'evoke' ? evoke.exileColor : undefined;
}

function exileCandidates(state: GameState, player: PlayerId, oid: ObjectId, color: Color): ObjectId[] {
  return playerOf(state, player).hand.filter(
    (candidate) => candidate !== oid && getObject(state, candidate).card.colors.includes(color),
  );
}

function spellExileCount(card: CastableCard, castingCost: CastingCostChoice): number {
  if (castingCost === 'alternative' && card.alternativeCost?.kind === 'exileFromHand') {
    return card.alternativeCost.count ?? 1;
  }
  return 1;
}

function exileHandManaValueEqualsX(card: CastableCard, castingCost: CastingCostChoice): boolean {
  return (
    castingCost === 'alternative' &&
    card.alternativeCost?.kind === 'exileFromHand' &&
    card.alternativeCost.manaValueEqualsX === true
  );
}

function exileCandidatesForManaValue(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  color: Color,
  manaValueTarget: number | undefined,
): ObjectId[] {
  return exileCandidates(state, player, oid, color).filter(
    (candidate) =>
      manaValueTarget === undefined || cardManaValue(getObject(state, candidate).card) === manaValueTarget,
  );
}

function spellExileControlledLand(card: CastableCard, castingCost: CastingCostChoice): boolean {
  return castingCost === 'escape' && card.escape?.exileControlledLand === true;
}

function controlledLandExileCandidates(state: GameState, player: PlayerId): ObjectId[] {
  return state.battlefield.filter(
    (oid) =>
      controllerOf(state, oid) === player && satisfiesTargetFilter(state, oid, { cardTypes: ['land'] }),
  );
}

function spellExilePayments(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
  castingCost: CastingCostChoice,
  cap: number,
  x: number | undefined,
): Enumerated<readonly ObjectId[]> {
  if (spellExileFromGraveyardRequirement(card, castingCost) === 'X') {
    return combinations(spellGraveyardExileCandidates(state, player, oid), x ?? 0, cap);
  }
  if (spellExileControlledLand(card, castingCost)) {
    return combinations(controlledLandExileCandidates(state, player), 1, cap);
  }
  const color = spellExileColor(card, castingCost);
  if (color === undefined) return { items: [[]], complete: true };
  const candidates = exileHandManaValueEqualsX(card, castingCost)
    ? exileCandidatesForManaValue(state, player, oid, color, x)
    : exileCandidates(state, player, oid, color);
  return combinations(candidates, spellExileCount(card, castingCost), cap);
}

function validateSpellExiles(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
  castingCost: CastingCostChoice,
  offered: readonly ObjectId[],
  x: number | undefined,
): string | null {
  if (spellExileFromGraveyardRequirement(card, castingCost) === 'X') {
    const wanted = x ?? 0;
    if (offered.length !== wanted) {
      return `the additional cost exiles ${String(wanted)} cards from your graveyard, and ${String(offered.length)} was offered`;
    }
    const candidates = new Set(spellGraveyardExileCandidates(state, player, oid));
    const seen = new Set<ObjectId>();
    for (const candidate of offered) {
      if (seen.has(candidate)) return `${candidate} was offered twice`;
      seen.add(candidate);
      if (!candidates.has(candidate)) return `${candidate} is not another card in your graveyard`;
    }
    return null;
  }
  if (spellExileControlledLand(card, castingCost)) {
    if (offered.length !== 1) {
      return `the escape cost exiles one land you control, and ${String(offered.length)} was offered`;
    }
    return controlledLandExileCandidates(state, player).includes(offered[0]!)
      ? null
      : `${offered[0]!} is not a land you control`;
  }
  const color = spellExileColor(card, castingCost);
  if (color === undefined) {
    return offered.length === 0
      ? null
      : `this spell exiles nothing from hand, and ${String(offered.length)} was offered`;
  }
  const requiredCount = spellExileCount(card, castingCost);
  if (offered.length !== requiredCount) {
    return `the exile cost exiles ${String(requiredCount)} ${color} card(s) from your hand, and ${String(offered.length)} was offered`;
  }
  const eligible = exileCandidates(state, player, oid, color);
  if (new Set(offered).size !== offered.length || offered.some((id) => !eligible.includes(id))) {
    return `${offered[0]!} is not another card of that color in your hand`;
  }
  if (exileHandManaValueEqualsX(card, castingCost)) {
    const offeredMv = cardManaValue(getObject(state, offered[0]!).card);
    if (offeredMv !== x) {
      return `${offered[0]!} has mana value ${String(offeredMv)}, which does not match X = ${String(x)}`;
    }
  }
  return null;
}

function buildBeginCastAction(
  player: PlayerId,
  oid: ObjectId,
  targets: readonly (Target | null)[],
  x: number | undefined,
  mode: number | undefined,
  castingCost: CastingCostChoice | undefined,
  sacrifices: readonly ObjectId[] | undefined,
  discards: readonly ObjectId[] | undefined,
  face?: CastFaceChoice,
  kicked?: number,
  lifePaid?: readonly Color[],
  buyback?: true,
): Action {
  return {
    type: 'beginCastSpell',
    player,
    oid,
    targets,
    ...castFaceFields(face),
    ...(x !== undefined ? { x } : {}),
    ...(mode !== undefined ? { mode } : {}),
    ...(castingCost !== undefined ? { castingCost } : {}),
    ...(sacrifices !== undefined ? { sacrifices } : {}),
    ...(discards !== undefined ? { discards } : {}),
    ...(kicked !== undefined ? { kicked } : {}),
    ...(buyback !== undefined ? { buyback } : {}),
    ...(lifePaid !== undefined ? { lifePaid } : {}),
  };
}

/** Every permanent set that can pay this spell's additional sacrifice. */
function spellSacrificePayments(
  state: GameState,
  player: PlayerId,
  card: CastableCard,
  castingCost: CastingCostChoice,
  cap: number,
  buyback?: true,
  kicked?: number,
  fromGraveyard?: boolean,
  entwined?: boolean,
): Enumerated<readonly ObjectId[]> {
  const payment = spellSacrificeRequirement(
    card,
    castingCost,
    buyback,
    kicked,
    fromGraveyard,
    entwined,
    state,
    player,
  );
  if (payment === undefined) {
    if (
      castingCost !== 'alternative' &&
      card.additionalCost !== undefined &&
      'optionalSacrificeAnyNumberForManaReduction' in card.additionalCost
    ) {
      const filter = card.additionalCost.optionalSacrificeAnyNumberForManaReduction.filter;
      const candidates = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === player && satisfiesTargetFilter(state, oid, filter),
      );
      const items: (readonly ObjectId[])[] = [];
      let complete = true;
      for (let count = 0; count <= candidates.length; count += 1) {
        if (items.length >= cap) {
          complete = false;
          break;
        }
        const subset = combinations(candidates, count, cap - items.length);
        items.push(...subset.items);
        if (!subset.complete) {
          complete = false;
          break;
        }
      }
      return { items, complete };
    }
    return { items: [[]], complete: true };
  }
  const candidates = state.battlefield.filter(
    (oid) => controllerOf(state, oid) === player && matchesSacrificePayment(state, oid, payment),
  );
  return combinations(candidates, payment.count, cap);
}

/** Every hand-card set that can pay this spell's additional discard. */
function spellDiscardPayments(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
  castingCost: CastingCostChoice,
  cap: number,
  buyback?: true,
  mode?: number,
): Enumerated<readonly ObjectId[]> {
  const orPayLife = spellDiscardOrPayLifeRequirement(card, castingCost);
  if (orPayLife !== undefined) {
    const raw = playerOf(state, player).hand.filter((candidate) => candidate !== oid);
    const discards = combinations(raw, orPayLife.discard, cap);
    const canPayLife =
      canPayLifeOrSacrificeCreatureForCost(state) && playerOf(state, player).life >= orPayLife.life;
    if (!canPayLife) return discards;
    const all: (readonly ObjectId[])[] = [[], ...discards.items];
    return { items: all.slice(0, cap), complete: discards.complete && all.length <= cap };
  }
  const requirement = spellDiscardRequirement(card, castingCost, buyback, mode);
  if (requirement === undefined) return { items: [[]], complete: true };
  const raw = playerOf(state, player).hand.filter((candidate) => candidate !== oid);
  const candidates =
    requirement.filter === undefined ? raw : selectPrintedByCardFilter(state, raw, requirement.filter);
  return combinations(candidates, requirement.count, cap);
}

/** Validates the chosen objects against the same spell-payment predicate. */
function validateSpellSacrifices(
  state: GameState,
  player: PlayerId,
  card: CastableCard,
  castingCost: CastingCostChoice,
  offered: readonly ObjectId[],
  buyback?: true,
  kicked?: number,
  fromGraveyard?: boolean,
  entwined?: boolean,
): string | null {
  const payment = spellSacrificeRequirement(
    card,
    castingCost,
    buyback,
    kicked,
    fromGraveyard,
    entwined,
    state,
    player,
  );
  if (
    payment === undefined &&
    castingCost !== 'alternative' &&
    card.additionalCost !== undefined &&
    'optionalSacrificeAnyNumberForManaReduction' in card.additionalCost
  ) {
    const filter = card.additionalCost.optionalSacrificeAnyNumberForManaReduction.filter;
    const eligible = new Set(
      state.battlefield.filter(
        (oid) => controllerOf(state, oid) === player && satisfiesTargetFilter(state, oid, filter),
      ),
    );
    const seen = new Set<ObjectId>();
    for (const oid of offered) {
      if (seen.has(oid)) return `${oid} was offered twice`;
      seen.add(oid);
      if (!eligible.has(oid)) {
        return `${oid} does not match a permanent you control permitted by this additional cost`;
      }
    }
    return null;
  }
  const wanted = payment?.count ?? 0;
  if (offered.length !== wanted) {
    return payment === undefined
      ? `this spell sacrifices nothing, and ${String(offered.length)} was offered`
      : `the additional cost sacrifices ${String(wanted)} matching permanents, and ${String(offered.length)} was offered`;
  }
  if (payment === undefined) return null;
  const eligible = new Set(
    state.battlefield.filter(
      (oid) => controllerOf(state, oid) === player && matchesSacrificePayment(state, oid, payment),
    ),
  );
  const seen = new Set<ObjectId>();
  for (const oid of offered) {
    if (seen.has(oid)) return `${oid} was offered twice`;
    seen.add(oid);
    if (!eligible.has(oid)) {
      return `${oid} does not match a permanent you control permitted by this additional cost`;
    }
  }
  return null;
}

/** Validates the chosen hand cards against the same spell-payment predicate. */
function validateSpellDiscards(
  state: GameState,
  player: PlayerId,
  spellOid: ObjectId,
  card: CastableCard,
  castingCost: CastingCostChoice,
  offered: readonly ObjectId[],
  buyback?: true,
  mode?: number,
): string | null {
  const orPayLife = spellDiscardOrPayLifeRequirement(card, castingCost);
  if (orPayLife !== undefined) {
    if (offered.length === 0) {
      if (!canPayLifeOrSacrificeCreatureForCost(state)) {
        return "players can't pay life to cast spells";
      }
      if (playerOf(state, player).life < orPayLife.life) {
        return `you cannot pay ${String(orPayLife.life)} life`;
      }
      return null;
    }
    if (offered.length !== orPayLife.discard) {
      return `the additional cost discards ${String(orPayLife.discard)} card or pays ${String(orPayLife.life)} life`;
    }
    const raw = new Set(playerOf(state, player).hand.filter((oid) => oid !== spellOid));
    const seen = new Set<ObjectId>();
    for (const oid of offered) {
      if (seen.has(oid)) return `${oid} was offered twice`;
      seen.add(oid);
      if (!raw.has(oid)) return `${oid} is not another card in your hand`;
    }
    return null;
  }
  const requirement = spellDiscardRequirement(card, castingCost, buyback, mode);
  const wanted = requirement?.count ?? 0;
  if (offered.length !== wanted) {
    return wanted === 0
      ? `this spell discards nothing, and ${String(offered.length)} was offered`
      : `the additional cost discards ${String(wanted)} card, and ${String(offered.length)} was offered`;
  }
  if (wanted === 0) return null;
  const raw = playerOf(state, player).hand.filter((oid) => oid !== spellOid);
  const eligible = new Set(
    requirement?.filter === undefined ? raw : selectPrintedByCardFilter(state, raw, requirement.filter),
  );
  const seen = new Set<ObjectId>();
  for (const oid of offered) {
    if (seen.has(oid)) return `${oid} was offered twice`;
    seen.add(oid);
    if (!eligible.has(oid)) {
      return requirement?.filter === undefined
        ? `${oid} is not another card in your hand`
        : `${oid} is not a matching card in your hand`;
    }
  }
  return null;
}

/** Explicit choices only on cards that actually print an alternative. */
function castingCostChoicesFor(card: CastableCard, grantedEvoke = false): readonly CastingCostChoice[] {
  const evoke = grantedEvoke || card.keywordAbilities?.some((ability) => ability.kind === 'evoke') === true;
  const dash = card.keywordAbilities?.some((ability) => ability.kind === 'dash') === true;
  return [
    ...(card.noManaCost === true ? [] : (['mana'] as const)),
    ...(card.alternativeCost === undefined && !dash ? [] : (['alternative'] as const)),
    ...(evoke ? (['evoke'] as const) : []),
  ];
}

function alternativeCostConditionMet(
  state: GameState,
  player: PlayerId,
  condition: Extract<NonNullable<CastableCard['alternativeCost']>, { kind: 'conditionalMana' }>['condition'],
): boolean {
  switch (condition.kind) {
    case 'opponentCreaturesEnteredThisTurnAtLeast':
      return (state.turn.creaturesEnteredThisTurn?.[opponentOf(player)] ?? 0) >= condition.count;
    case 'attackingCreaturesAtLeast':
      return state.combat.attacks.length >= condition.count;
    case 'attackingCreaturesExactly':
      return state.combat.attacks.length === condition.count;
    case 'opponentDrewCardsThisTurnAtLeast':
      return (state.turn.cardsDrawnThisTurn?.[opponentOf(player)] ?? 0) >= condition.count;
    case 'opponentCastSpellsThisTurnAtLeast':
      return (state.turn.spellsCastThisTurn?.[opponentOf(player)] ?? 0) >= condition.count;
    case 'opponentSearchedLibraryThisTurn':
      return (state.turn.playersWhoSearchedLibraryThisTurn ?? []).includes(opponentOf(player));
    case 'opponentGainedLifeThisTurn':
      return (state.turn.playersWhoGainedLifeThisTurn ?? []).includes(opponentOf(player));
    case 'opponentCardsPutIntoGraveyardThisTurnAtLeast':
      return (state.turn.cardsPutIntoGraveyardThisTurn?.[opponentOf(player)] ?? 0) >= condition.count;
    case 'dealtDamageByCreaturesThisTurnAtLeast':
      return (state.turn.creaturesThatDamagedPlayerThisTurn?.[player] ?? []).length >= condition.count;
    case 'opponentLandsEnteredThisTurnAtLeast':
      return (state.turn.landsEnteredThisTurn?.[opponentOf(player)] ?? 0) >= condition.count;
    case 'opponentArtifactsEnteredThisTurnAtLeast':
      return (state.turn.artifactsEnteredThisTurn?.[opponentOf(player)] ?? 0) >= condition.count;
    case 'noncreaturePermanentDestroyedByOpponentThisTurn':
      return (state.turn.playersWithNoncreatureDestroyedByOpponentThisTurn ?? []).includes(player);
    case 'creatureSpellCounteredByOpponentThisTurn':
      return (state.turn.playersWithCreatureSpellCounteredByOpponentThisTurn ?? []).includes(player);
    case 'opponentControlsSubtypeAndYouControlSubtype': {
      const opp = opponentOf(player);
      const oppHas = state.battlefield.some(
        (oid) => controllerOf(state, oid) === opp && hasSubtype(state, oid, condition.opponentSubtype),
      );
      const youHave = state.battlefield.some(
        (oid) => controllerOf(state, oid) === player && hasSubtype(state, oid, condition.yourSubtype),
      );
      return oppHas && youHave;
    }
    case 'attackingCreatureMatches':
      return state.combat.attacks.some((attack) => {
        const chars = characteristicsOf(state, attack.oid);
        if (chars === undefined) return false;
        if (
          condition.colors !== undefined &&
          !condition.colors.every((color) => chars.colors.includes(color))
        ) {
          return false;
        }
        if (
          condition.keywords !== undefined &&
          !condition.keywords.every((kw) => chars.keywords.includes(kw))
        ) {
          return false;
        }
        return true;
      });
    case 'opponentCreatureOfColorEnteredThisTurn':
      return (
        state.turn.creatureColorsEnteredThisTurn?.[opponentOf(player)].includes(condition.color) === true
      );
    case 'opponentCastSpellOfColorThisTurn':
      return state.turn.spellColorsCastThisTurn?.[opponentOf(player)].includes(condition.color) === true;
    case 'youDiscardedCardThisTurn':
      return state.turn.discardedThisTurn?.some((entry) => entry.player === player) === true;
    case 'always':
      return true;
    case 'controlsCommander':
      return (
        state.commander !== undefined &&
        state.battlefield.some(
          (oid) => state.commander!.cards.includes(oid) && controllerOf(state, oid) === player,
        )
      );
    case 'firstSpellCastThisGame':
      return !(state.playersWhoCastSpellThisGame ?? []).includes(player);
    case 'yourTurn':
      return state.turn.active === player;
    case 'controlsBasicLandType':
      return state.battlefield.some(
        (oid) => controllerOf(state, oid) === player && hasSubtype(state, oid, condition.subtype),
      );
    case 'youCastSpellOfColorThisTurn':
      return state.turn.spellColorsCastThisTurn?.[player].includes(condition.color) === true;
    case 'opponentCastMatchingSpellThisTurn': {
      const opp = opponentOf(player);
      return (state.turn.castSpellsThisTurn ?? []).some(
        (entry) =>
          entry.player === opp &&
          (condition.color === undefined || entry.colors.includes(condition.color)) &&
          condition.cardTypes.some((type) => entry.cardTypes.includes(type)),
      );
    }
    default:
      return assertNever(condition, 'alternativeCostConditionMet');
  }
}

function spellHasConvoke(state: GameState, player: PlayerId, card: CastableCard): boolean {
  if (card.convoke === true) return true;
  if (!printedCardTypes(card).includes('artifact')) return false;
  return state.battlefield.some((oid) => {
    if (controllerOf(state, oid) !== player) return false;
    const perm = copiableCardOf(getObject(state, oid));
    return perm.kind === 'creature' && perm.grantConvoke?.spellTypes === 'artifact';
  });
}

function payableCastingCosts(
  state: GameState,
  player: PlayerId,
  card: CastableCard,
  x: number | undefined,
  targetCount: number,
  oid: ObjectId,
): readonly CastingCostChoice[] {
  return castingCostChoicesFor(card, hasGrantedElementalEvokeFour(state, player, oid, card)).filter(
    (castingCost) => {
      if (castingCost === 'alternative') {
        const alt = card.alternativeCost;
        if (alt === undefined) {
          if (card.keywordAbilities?.some((ability) => ability.kind === 'dash') !== true) return false;
        } else if (alt.kind === 'conditionalMana') {
          if (!alternativeCostConditionMet(state, player, alt.condition)) return false;
        } else if (alt.kind === 'payLife') {
          if (alt.condition !== undefined && !alternativeCostConditionMet(state, player, alt.condition)) {
            return false;
          }
          if (!canPayLifeOrSacrificeCreatureForCost(state)) return false;
          if (playerOf(state, player).life < alt.payLife) return false;
        } else if (alt.kind === 'exileFromHand') {
          if (alt.notYourTurn === true && state.turn.active === player) return false;
          if (alt.payLife !== undefined) {
            if (!canPayLifeOrSacrificeCreatureForCost(state)) return false;
            if (playerOf(state, player).life < alt.payLife) return false;
          }
          const candidates =
            alt.manaValueEqualsX === true
              ? exileCandidatesForManaValue(state, player, oid, alt.color, x)
              : exileCandidates(state, player, oid, alt.color);
          if (candidates.length < (alt.count ?? 1)) return false;
        } else if (alt.kind === 'returnPermanentToHand') {
          const available = state.battlefield.filter(
            (candidate) =>
              controllerOf(state, candidate) === player &&
              satisfiesTargetFilter(state, candidate, alt.filter),
          ).length;
          if (available < alt.count) return false;
        } else if (alt.kind === 'manaAndTapMatching') {
          if (alt.condition !== undefined && !alternativeCostConditionMet(state, player, alt.condition)) {
            return false;
          }
          const available = state.battlefield.filter(
            (candidate) =>
              controllerOf(state, candidate) === player &&
              !getObject(state, candidate).tapped &&
              satisfiesTargetFilter(state, candidate, alt.tapMatching.filter),
          ).length;
          if (available < alt.tapMatching.count) return false;
        } else {
          if (alt.condition !== undefined && !alternativeCostConditionMet(state, player, alt.condition)) {
            return false;
          }
          if (alt.payLife !== undefined) {
            if (!canPayLifeOrSacrificeCreatureForCost(state)) return false;
            if (playerOf(state, player).life < alt.payLife) return false;
          }
        }
      }
      const targetSubtype = card.selfCostReduction?.ifTargetsControlledSubtype;
      const targetTappedKind = card.selfCostReduction?.ifTargetsTapped;
      const hypotheticalTargets =
        targetSubtype !== undefined &&
        state.battlefield.some(
          (candidate) =>
            controllerOf(state, candidate) === player && hasSubtype(state, candidate, targetSubtype),
        )
          ? state.battlefield
              .filter(
                (candidate) =>
                  controllerOf(state, candidate) === player && hasSubtype(state, candidate, targetSubtype),
              )
              .slice(0, 1)
              .map((candidate) => ({ kind: 'permanent' as const, oid: candidate }))
          : targetTappedKind !== undefined
            ? state.battlefield
                .filter(
                  (candidate) =>
                    getObject(state, candidate).tapped &&
                    (targetTappedKind === 'permanent' || hasCardType(state, candidate, 'creature')),
                )
                .slice(0, 1)
                .map((candidate) => ({ kind: 'permanent' as const, oid: candidate }))
            : undefined;
      const revealOrPay = spellRevealOrPayRequirement(card, castingCost);
      const hasOptionalReveal =
        revealOrPay !== undefined && revealCandidates(state, player, oid, revealOrPay.filter).length > 0;
      const maxOptionalSacReduction =
        castingCost !== 'alternative' &&
        card.additionalCost !== undefined &&
        'optionalSacrificeAnyNumberForManaReduction' in card.additionalCost
          ? state.battlefield.filter(
              (candidate) =>
                controllerOf(state, candidate) === player &&
                satisfiesTargetFilter(
                  state,
                  candidate,
                  card.additionalCost !== undefined &&
                    'optionalSacrificeAnyNumberForManaReduction' in card.additionalCost
                    ? card.additionalCost.optionalSacrificeAnyNumberForManaReduction.filter
                    : {},
                ),
            ).length * card.additionalCost.optionalSacrificeAnyNumberForManaReduction.reductionPerSacrificed
          : 0;
      const maxOptionalExileReduction =
        castingCost !== 'alternative' &&
        card.additionalCost !== undefined &&
        'optionalExileFromGraveyardForManaReduction' in card.additionalCost
          ? spellExileFromGraveyardCandidates(
              state,
              player,
              oid,
              card.additionalCost.optionalExileFromGraveyardForManaReduction.filter,
            ).length * card.additionalCost.optionalExileFromGraveyardForManaReduction.reductionPerExiled
          : 0;
      return (
        spellHasConvoke(state, player, card) ||
        card.delve === true ||
        cardHasImprovise(state, player, card) ||
        lifeChoicesFor(state, player, card, castingCost).some((lifePaid) =>
          canPay(
            state,
            player,
            selectedCastingManaCost(
              state,
              player,
              card,
              x,
              castingCost,
              targetCount,
              oid,
              0,
              lifePaid ?? [],
              0,
              hypotheticalTargets,
              hasOptionalReveal,
              false,
              false,
              maxOptionalSacReduction + maxOptionalExileReduction,
            ),
            [],
            card,
          ),
        )
      );
    },
  );
}

function phyrexianLifeChoicesFor(
  state: GameState,
  player: PlayerId,
  manaCost: ManaCost,
  baseLifeCost = 0,
): readonly (readonly Color[] | undefined)[] {
  const printed = manaCost.phyrexian;
  if (printed === undefined) return [undefined];
  let choices: Color[][] = [[]];
  for (const color of COLORS) {
    const count = printed[color] ?? 0;
    choices = choices.flatMap((chosen) =>
      Array.from({ length: count + 1 }, (_, times) => [
        ...chosen,
        ...Array.from({ length: times }, () => color),
      ]),
    );
  }
  const life = playerOf(state, player).life;
  return choices
    .filter((paid) => baseLifeCost + 2 * paid.length <= life)
    .map((paid) => (paid.length === 0 ? undefined : paid));
}

function lifeChoicesFor(
  state: GameState,
  player: PlayerId,
  card: CastableCard,
  castingCost: CastingCostChoice,
): readonly (readonly Color[] | undefined)[] {
  if (castingCost !== 'mana') return [undefined];
  return phyrexianLifeChoicesFor(state, player, card.manaCost);
}

function castActionsForMode(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
  x: number | undefined,
  mode: number | undefined,
  effects: readonly Effect[],
  cap: number,
  castingCostOverride?: readonly CastingCostChoice[],
  face?: CastFaceChoice,
  kickedProfile?: 'plain' | 'kicked',
): Enumerated<Action> {
  const source = face === undefined ? oid : card;
  const choices = isAuraCard(card)
    ? targetChoicesFor(state, card, player, oid)
    : targetChoicesForEffects(state, effects, player, source, undefined, x);
  if (!everySlotHasAChoice(choices)) return { items: [], complete: true };
  const targetOptions = cartesian(choices, cap);
  const items: Action[] = [];
  let complete = targetOptions.complete;
  const exilePermission = mayCastExiledCardWithoutMana(state, player, oid);
  const freeXAllowed = !card.manaCost.hasX || x === undefined || x === 0;
  const freeWithoutMana =
    freeXAllowed &&
    ((getObject(state, oid).zone === 'hand' && freeCastFromHandPermissionApplies(state, player)) ||
      mayPayZeroForSpell(state, player, card, oid));
  const pluralTargets = hasPluralTargets(effects);
  const minimum = pluralTargets ? minimumPluralChoice(state, effects, player, source) : null;
  const payableByTargetCount = new Map<number, readonly CastingCostChoice[]>();
  for (let targetIndex = 0; targetIndex < targetOptions.items.length; targetIndex += 1) {
    const targets = targetOptions.items[targetIndex]!;
    if (!honoursDistinctSlots(effects, targets)) continue;
    if (pluralTargets && minimum === null) continue;
    const targetCount = countTargetInstances(targets, minimum?.multiTargets);
    let basePayable = payableByTargetCount.get(targetCount);
    if (basePayable === undefined && castingCostOverride === undefined && !exilePermission) {
      basePayable = payableCastingCosts(state, player, card, x, targetCount, oid);
      payableByTargetCount.set(targetCount, basePayable);
    }
    const rawCastingCosts =
      castingCostOverride ??
      (exilePermission
        ? freeXAllowed
          ? (['withoutMana'] as const)
          : []
        : [...(basePayable ?? []), ...(freeWithoutMana ? (['withoutMana'] as const) : [])]);
    if (rawCastingCosts.length === 0) continue;
    const castingCosts = rawCastingCosts.filter(
      (choice) =>
        choice !== 'withoutMana' ||
        canPay(
          state,
          player,
          selectedCastingManaCost(
            state,
            player,
            card,
            x,
            'withoutMana',
            targetCount,
            oid,
            0,
            [],
            0,
            targets,
            false,
            false,
            isEntwinedChoice(card, mode),
            0,
            mode,
          ),
          [],
          card,
        ),
    );
    const remainingTargets = Math.max(1, targetOptions.items.length - targetIndex);
    for (const castingCost of castingCosts) {
      const buybackOptions: readonly (true | undefined)[] =
        card.buyback === undefined || castingCost === 'withoutMana' || castingCost === 'overload'
          ? [undefined]
          : [undefined, true];
      for (const buyback of buybackOptions) {
        if (buyback === true) {
          if (
            card.buyback?.payLife !== undefined &&
            (!canPayLifeOrSacrificeCreatureForCost(state) ||
              playerOf(state, player).life < card.buyback.payLife)
          ) {
            continue;
          }
          if (
            !spellHasConvoke(state, player, card) &&
            card.delve !== true &&
            !cardHasImprovise(state, player, card) &&
            !canPay(
              state,
              player,
              selectedCastingManaCost(
                state,
                player,
                card,
                x,
                castingCost,
                targetCount,
                oid,
                0,
                [],
                0,
                targets,
                false,
                true,
              ),
              [],
              card,
            )
          ) {
            continue;
          }
        }
        const isFromGraveyard = getObject(state, oid).zone === 'graveyard';
        const sacrificePayments = spellSacrificePayments(
          state,
          player,
          card,
          castingCost,
          cap - items.length,
          buyback,
          undefined,
          isFromGraveyard,
          isEntwinedChoice(card, mode),
        );
        if (!sacrificePayments.complete) complete = false;
        const discardPayments = spellDiscardPayments(
          state,
          player,
          oid,
          card,
          castingCost,
          cap - items.length,
          buyback,
          mode,
        );
        if (!discardPayments.complete) complete = false;
        const tapPayments = spellTapPayments(state, player, card, castingCost, cap - items.length, mode);
        if (!tapPayments.complete) complete = false;
        const exileCap =
          spellExileFromGraveyardRequirement(card, castingCost) === 'X' && remainingTargets > 1
            ? Math.max(1, Math.floor((cap - items.length) / remainingTargets))
            : cap - items.length;
        const exilePayments = spellExilePayments(state, player, oid, card, castingCost, exileCap, x);
        if (!exilePayments.complete) complete = false;
        const revealPayments = spellRevealPayments(state, player, oid, card, castingCost, cap - items.length);
        if (!revealPayments.complete) complete = false;
        const graveyardExilePaymentsForSpell = spellExileFromGraveyardPayments(
          state,
          player,
          oid,
          card,
          castingCost,
          cap - items.length,
        );
        if (!graveyardExilePaymentsForSpell.complete) complete = false;
        const namesSacrifice =
          spellSacrificeRequirement(
            card,
            castingCost,
            buyback,
            undefined,
            isFromGraveyard,
            isEntwinedChoice(card, mode),
            state,
            player,
          ) !== undefined ||
          (castingCost !== 'alternative' &&
            card.additionalCost !== undefined &&
            'optionalSacrificeAnyNumberForManaReduction' in card.additionalCost);
        const namesTap = spellTapRequirement(card, castingCost, mode) !== undefined;
        for (const sacrifices of sacrificePayments.items) {
          for (const discards of discardPayments.items) {
            for (const tappedPermanents of tapPayments.items) {
              for (const exiles of exilePayments.items) {
                for (const reveals of revealPayments.items) {
                  for (const exiledFromGraveyard of graveyardExilePaymentsForSpell.items) {
                    for (const kicked of kickedChoices(
                      state,
                      player,
                      card,
                      castingCost,
                      x,
                      targetCount,
                      oid,
                      kickedProfile,
                    )) {
                      const kickerSacrifices =
                        (kicked ?? 0) > 0 && card.kicker?.sacrificeMatching !== undefined
                          ? spellSacrificePayments(
                              state,
                              player,
                              card,
                              castingCost,
                              cap - items.length,
                              buyback,
                              kicked,
                            )
                          : { items: [sacrifices], complete: true };
                      if (!kickerSacrifices.complete) complete = false;
                      const effectiveNamesSacrifice =
                        namesSacrifice || ((kicked ?? 0) > 0 && card.kicker?.sacrificeMatching !== undefined);
                      for (const effectiveSacrifices of kickerSacrifices.items) {
                        for (const replicate of replicateChoices(
                          state,
                          player,
                          card,
                          castingCost,
                          x,
                          targetCount,
                          oid,
                          kicked ?? 0,
                        )) {
                          for (const lifePaid of lifeChoicesFor(state, player, card, castingCost)) {
                            const revealOrPay = spellRevealOrPayRequirement(card, castingCost);
                            const optionalSacReduction =
                              (castingCost !== 'alternative' &&
                              card.additionalCost !== undefined &&
                              'optionalSacrificeAnyNumberForManaReduction' in card.additionalCost
                                ? effectiveSacrifices.length *
                                  card.additionalCost.optionalSacrificeAnyNumberForManaReduction
                                    .reductionPerSacrificed
                                : 0) +
                              (castingCost !== 'alternative' &&
                              card.additionalCost !== undefined &&
                              'optionalExileFromGraveyardForManaReduction' in card.additionalCost
                                ? exiledFromGraveyard.length *
                                  card.additionalCost.optionalExileFromGraveyardForManaReduction
                                    .reductionPerExiled
                                : 0);
                            const needsExactManaCheck =
                              (card.manaCost.phyrexian !== undefined && castingCost === 'mana') ||
                              card.selfCostReduction?.ifTargetsTapped !== undefined ||
                              card.selfCostReduction?.ifTargetsControlledSubtype !== undefined ||
                              targetingTaxAmount(state, player, targets, 'spell') > 0 ||
                              isEntwinedChoice(card, mode) ||
                              ((card.kind === 'instant' || card.kind === 'sorcery') &&
                                (card.escalate !== undefined || card.spree !== undefined)) ||
                              (revealOrPay !== undefined && reveals.length === 0) ||
                              (castingCost !== 'alternative' &&
                                card.additionalCost !== undefined &&
                                ('optionalSacrificeAnyNumberForManaReduction' in card.additionalCost ||
                                  'optionalExileFromGraveyardForManaReduction' in card.additionalCost)) ||
                              (castingCost === 'alternative' &&
                                card.alternativeCost?.kind === 'manaAndTapMatching');
                            if (needsExactManaCheck) {
                              if (
                                !canPay(
                                  state,
                                  player,
                                  selectedCastingManaCost(
                                    state,
                                    player,
                                    card,
                                    x,
                                    castingCost,
                                    targetCount,
                                    oid,
                                    kicked ?? 0,
                                    lifePaid ?? [],
                                    replicate ?? 0,
                                    targets,
                                    reveals.length > 0,
                                    buyback === true,
                                    isEntwinedChoice(card, mode),
                                    optionalSacReduction,
                                    mode,
                                  ),
                                  tappedPermanents,
                                  card,
                                  oid,
                                  (kicked ?? 0) > 0,
                                )
                              ) {
                                continue;
                              }
                            }
                            const namedCastingCost =
                              castingCost === 'withoutMana' ||
                              castingCost === 'flashback' ||
                              castingCost === 'grantedFlashback' ||
                              castingCost === 'retrace' ||
                              castingCost === 'jumpStart' ||
                              castingCost === 'escape' ||
                              castingCost === 'evoke' ||
                              castingCost === 'foretell' ||
                              castingCost === 'madness' ||
                              castingCost === 'disturb' ||
                              castingCost === 'miracle' ||
                              card.alternativeCost !== undefined ||
                              card.keywordAbilities?.some((ability) => ability.kind === 'dash') === true ||
                              ((card.kind === 'instant' || card.kind === 'sorcery') &&
                                card.overload !== undefined)
                                ? castingCost
                                : undefined;
                            const namedSacrifices = effectiveNamesSacrifice ? effectiveSacrifices : undefined;
                            const namedDiscards =
                              spellDiscardRequirement(card, castingCost, buyback, mode) === undefined &&
                              !(
                                spellDiscardOrPayLifeRequirement(card, castingCost) !== undefined &&
                                discards.length > 0
                              )
                                ? undefined
                                : discards;
                            const namedTaps = namesTap ? tappedPermanents : undefined;
                            if (minimum !== null) {
                              if (
                                validateCast(
                                  state,
                                  player,
                                  oid,
                                  targets,
                                  x,
                                  mode,
                                  minimum.multiTargets,
                                  minimum.damageAllocations,
                                  namedCastingCost,
                                  effectiveSacrifices,
                                  discards,
                                  face,
                                  undefined,
                                  kicked,
                                  lifePaid,
                                  undefined,
                                  undefined,
                                  undefined,
                                  undefined,
                                  replicate,
                                  buyback,
                                  tappedPermanents,
                                ) !== null
                              ) {
                                continue;
                              }
                              items.push(
                                buildBeginCastAction(
                                  player,
                                  oid,
                                  targets,
                                  x,
                                  mode,
                                  namedCastingCost,
                                  namedSacrifices,
                                  namedDiscards,
                                  face,
                                  kicked,
                                  lifePaid,
                                  buyback,
                                ),
                              );
                            } else {
                              const cast = buildCastAction(
                                player,
                                oid,
                                targets,
                                x,
                                mode,
                                undefined,
                                undefined,
                                namedCastingCost,
                                namedSacrifices,
                                namedDiscards,
                                face,
                                kicked,
                                lifePaid,
                                spellExileColor(card, castingCost) === undefined &&
                                  spellExileFromGraveyardRequirement(card, castingCost) === undefined &&
                                  !spellExileControlledLand(card, castingCost)
                                  ? undefined
                                  : exiles,
                                spellRevealRequirement(card, castingCost) !== undefined ||
                                  ((spellRevealOrPayRequirement(card, castingCost) !== undefined ||
                                    spellOptionalRevealRequirement(card, castingCost) !== undefined) &&
                                    reveals.length > 0)
                                  ? reveals
                                  : undefined,
                                spellFixedExileFromGraveyardRequirement(card, castingCost) === undefined &&
                                  !(
                                    castingCost !== 'alternative' &&
                                    card.additionalCost !== undefined &&
                                    'optionalExileFromGraveyardForManaReduction' in card.additionalCost
                                  )
                                  ? undefined
                                  : exiledFromGraveyard,
                                replicate,
                                buyback,
                                namedTaps,
                              );
                              const useConvoke =
                                spellHasConvoke(state, player, card) && castingCost !== 'withoutMana';
                              const hasImprovise = cardHasImprovise(state, player, card);
                              const costForAssist =
                                card.delve === true || useConvoke || hasImprovise
                                  ? selectedCastingManaCost(
                                      state,
                                      player,
                                      card,
                                      x,
                                      castingCost,
                                      targetCount,
                                      oid,
                                      kicked ?? 0,
                                      lifePaid,
                                      replicate ?? 0,
                                      targets,
                                      reveals.length > 0,
                                      buyback === true,
                                      isEntwinedChoice(card, mode),
                                      0,
                                      mode,
                                    )
                                  : undefined;
                              const useDelve =
                                card.delve === true &&
                                (castingCost !== 'withoutMana' ||
                                  (costForAssist !== undefined && costForAssist.generic > 0));
                              const useImprovise =
                                hasImprovise &&
                                (castingCost !== 'withoutMana' ||
                                  (costForAssist !== undefined && costForAssist.generic > 0));
                              if (useConvoke && useDelve) {
                                const cost = costForAssist!;
                                const fodder = delveFodderCount(state, player, oid);
                                const convoked = convokePayments(
                                  state,
                                  player,
                                  cost,
                                  cap - items.length,
                                  card,
                                  fodder,
                                );
                                complete &&= convoked.complete;
                                for (const convokePayment of convoked.items) {
                                  const afterConvoke =
                                    convokePayment.length === 0
                                      ? cost
                                      : costAfterConvoke(state, player, cost, convokePayment);
                                  if (afterConvoke === null) continue;
                                  const tapped = convokePayment.map(({ oid: creatureOid }) => creatureOid);
                                  const delved = delvePayments(
                                    state,
                                    player,
                                    oid,
                                    afterConvoke,
                                    cap - items.length,
                                    card,
                                    tapped,
                                  );
                                  complete &&= delved.complete;
                                  const withConvoke =
                                    convokePayment.length === 0 ? cast : { ...cast, convoke: convokePayment };
                                  for (const delvePayment of delved.items) {
                                    items.push(
                                      delvePayment.length === 0
                                        ? withConvoke
                                        : { ...withConvoke, delve: delvePayment },
                                    );
                                  }
                                  if (items.length >= cap) break;
                                }
                              } else if (useDelve) {
                                const payments = delvePayments(
                                  state,
                                  player,
                                  oid,
                                  costForAssist!,
                                  cap - items.length,
                                  card,
                                );
                                complete &&= payments.complete;
                                for (const payment of payments.items) {
                                  items.push(payment.length === 0 ? cast : { ...cast, delve: payment });
                                }
                              } else if (useConvoke) {
                                const payments = convokePayments(
                                  state,
                                  player,
                                  costForAssist!,
                                  cap - items.length,
                                  card,
                                );
                                complete &&= payments.complete;
                                for (const payment of payments.items) {
                                  items.push(payment.length === 0 ? cast : { ...cast, convoke: payment });
                                }
                              } else if (useImprovise) {
                                const payments = improvisePayments(
                                  state,
                                  player,
                                  costForAssist!,
                                  cap - items.length,
                                  card,
                                );
                                complete &&= payments.complete;
                                for (const payment of payments.items) {
                                  items.push(payment.length === 0 ? cast : { ...cast, improvise: payment });
                                }
                              } else {
                                items.push(cast);
                              }
                            }
                            if (items.length >= cap) return { items, complete: false };
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
  return { items, complete };
}

const MAX_KICKS_OFFERED = 5;

function kickedChoices(
  state: GameState,
  player: PlayerId,
  card: CastableCard,
  castingCost: CastingCostChoice,
  x: number | undefined,
  targetCount: number,
  oid: ObjectId,
  profile?: 'plain' | 'kicked',
): readonly (number | undefined)[] {
  const kicker = card.kicker;
  if (kicker === undefined || card.convoke === true || castingCost === 'overload') return [undefined];
  const choices: (number | undefined)[] = profile === 'kicked' ? [] : [undefined];
  if (profile === 'plain') return choices;
  const most = kicker.multi === true || kicker.xCantBeZero === true ? MAX_KICKS_OFFERED : 1;
  for (let times = 1; times <= most; times += 1) {
    const cost = selectedCastingManaCost(state, player, card, x, castingCost, targetCount, oid, times);
    if (!canPay(state, player, cost, [], card, oid, true)) break;
    choices.push(times);
  }
  return choices;
}

function replicateChoices(
  state: GameState,
  player: PlayerId,
  card: CastableCard,
  castingCost: CastingCostChoice,
  x: number | undefined,
  targetCount: number,
  oid: ObjectId,
  kicked: number,
): readonly (number | undefined)[] {
  if (
    castingCost === 'withoutMana' ||
    castingCost === 'overload' ||
    replicateUnitCost(state, player, card, x) === undefined
  ) {
    return [undefined];
  }
  const choices: (number | undefined)[] = [undefined];
  for (let times = 1; times <= MAX_KICKS_OFFERED; times += 1) {
    const cost = selectedCastingManaCost(
      state,
      player,
      card,
      x,
      castingCost,
      targetCount,
      oid,
      kicked,
      [],
      times,
    );
    if (!canPay(state, player, cost, [], card)) break;
    choices.push(times);
  }
  return choices;
}

function flashbackOptionsForCard(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: InstantCard | SorceryCard,
  cap: number,
  choice: 'flashback' | 'grantedFlashback',
): Enumerated<Action> {
  if (castTimingError(state, player, oid, card) !== undefined) return { items: [], complete: true };
  const flashbackCost = effectiveFlashbackCost(state, oid, card, choice);
  if (flashbackCost === undefined) return { items: [], complete: true };
  if (
    choice === 'flashback' &&
    card.flashbackCost?.payLife !== undefined &&
    (!canPayLifeOrSacrificeCreatureForCost(state) ||
      playerOf(state, player).life < card.flashbackCost.payLife)
  ) {
    return { items: [], complete: true };
  }
  const delveFodder = card.delve === true ? delveFodderCount(state, player, oid) : 0;
  const improviseFodder = cardHasImprovise(state, player, card) ? improviseArtifactCount(state, player) : 0;
  const assistFodder = delveFodder + improviseFodder;
  // CR 702.34a: a spell cast from a graveyard for its flashback cost still pays
  // its own additional costs, so a card whose cost is "exile X cards from your
  // graveyard" announces X here exactly as it does from hand (`xOptionsFor`).
  const hasGraveyardExileX = spellExileFromGraveyardRequirement(card, choice) === 'X';
  const hasPayXLife = spellPayXLifeRequirement(card, choice);
  let ceiling = MAX_CHOSEN_X;
  if (flashbackCost.hasX === true) ceiling = Math.min(ceiling, availableMana(state, player) + assistFodder);
  if (hasGraveyardExileX)
    ceiling = Math.min(ceiling, spellGraveyardExileCandidates(state, player, oid).length);
  if (hasPayXLife)
    ceiling = Math.min(
      ceiling,
      canPayLifeOrSacrificeCreatureForCost(state) ? Math.max(0, playerOf(state, player).life) : 0,
    );
  const xValues: readonly (number | undefined)[] =
    flashbackCost.hasX === true || hasGraveyardExileX || hasPayXLife
      ? Array.from({ length: ceiling + 1 }, (_, index) => index)
      : [undefined];
  const items: Action[] = [];
  let complete = true;
  for (const x of xValues) {
    const cost = selectedCastingManaCost(state, player, card, x, choice, 0, oid);
    const payable = assistFodder > 0 ? { ...cost, generic: Math.max(0, cost.generic - assistFodder) } : cost;
    if (card.convoke !== true && !canPay(state, player, payable, [], card)) {
      continue;
    }
    for (const mode of modeOptionsFor(card)) {
      const actions = castActionsForMode(
        state,
        player,
        oid,
        card,
        x,
        mode,
        spellEffectsFor(card, mode ?? null, 'ordinary'),
        cap - items.length,
        [choice],
      );
      items.push(...actions.items);
      if (!actions.complete) complete = false;
      if (items.length >= cap) return { items, complete: false };
    }
  }
  return { items, complete };
}

/** CR 702.81 (Retrace) and CR 702.133 (Jump-start): graveyard spell casts paying normal mana + discard. */
function foretellCastOptionsForCard(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
  cap: number,
): Enumerated<Action> {
  if (castTimingError(state, player, oid, card) !== undefined) return { items: [], complete: true };
  const foretell = foretellAbilityOf(card);
  if (foretell === undefined) return { items: [], complete: true };
  const hasX = foretell.cost.hasX;
  const ceiling = hasX ? Math.min(MAX_CHOSEN_X, availableMana(state, player)) : 0;
  const xValues: readonly (number | undefined)[] = hasX
    ? Array.from({ length: ceiling + 1 }, (_, index) => index)
    : [undefined];
  const items: Action[] = [];
  let complete = true;
  for (const x of xValues) {
    const cost = selectedCastingManaCost(state, player, card, x, 'foretell', 0, oid);
    if (!canPay(state, player, cost, [], card)) continue;
    for (const mode of modeOptionsFor(card, state, player)) {
      const actions = castActionsForMode(
        state,
        player,
        oid,
        card,
        x,
        mode,
        spellEffectsFor(card, mode ?? null, 'ordinary'),
        cap - items.length,
        ['foretell'],
      );
      items.push(...actions.items);
      if (!actions.complete) complete = false;
      if (items.length > cap) return { items: items.slice(0, cap), complete: false };
    }
  }
  return { items, complete };
}

/** CR 702.35a: Madness — cast a card exiled via discard for its madness cost (ignoring sorcery timing). */
function madnessCastOptionsForCard(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
  cap: number,
): Enumerated<Action> {
  const madness = madnessAbilityOf(card);
  if (madness === undefined) return { items: [], complete: true };
  const hasX = madness.cost.hasX;
  const ceiling = hasX ? Math.min(MAX_CHOSEN_X, availableMana(state, player)) : 0;
  const xValues: readonly (number | undefined)[] = hasX
    ? Array.from({ length: ceiling + 1 }, (_, index) => index)
    : [undefined];
  const items: Action[] = [];
  let complete = true;
  for (const x of xValues) {
    const cost = selectedCastingManaCost(state, player, card, x, 'madness', 0, oid);
    if (!canPay(state, player, cost, [], card)) continue;
    for (const mode of modeOptionsFor(card, state, player)) {
      const actions = castActionsForMode(
        state,
        player,
        oid,
        card,
        x,
        mode,
        spellEffectsFor(card, mode ?? null, 'ordinary'),
        cap - items.length,
        ['madness'],
      );
      items.push(...actions.items);
      if (!actions.complete) complete = false;
      if (items.length > cap) return { items: items.slice(0, cap), complete: false };
    }
  }
  return { items, complete };
}

/** CR 702.146a: Disturb — cast a transforming DFC from your graveyard transformed for its disturb cost. */
function disturbCastOptionsForCard(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
  cap: number,
): Enumerated<Action> {
  if (castTimingError(state, player, oid, card) !== undefined) return { items: [], complete: true };
  const disturb = disturbAbilityOf(card);
  if (disturb === undefined) return { items: [], complete: true };
  const cost = selectedCastingManaCost(state, player, card, undefined, 'disturb', 0, oid);
  if (!canPay(state, player, cost, [], card)) return { items: [], complete: true };
  return castActionsForMode(
    state,
    player,
    oid,
    card,
    undefined,
    undefined,
    spellEffectsFor(card, null, 'ordinary'),
    cap,
    ['disturb'],
  );
}

/** CR 702.171a: Saddle N — tap any number of other untapped creatures with total power N+ as a sorcery. */
function saddleMountOptions(state: GameState, player: PlayerId, cap: number): Enumerated<Action> {
  if (!atSorcerySpeed(state, player)) return { items: [], complete: true };
  const items: Action[] = [];
  for (const oid of state.battlefield) {
    if (controllerOf(state, oid) !== player) continue;
    const saddle = saddleAbilityOf(state, oid);
    if (saddle === undefined) continue;
    const candidates = saddleMountCandidates(state, player, oid);
    const sorted = [...candidates].sort((a, b) => b.power - a.power);
    let total = 0;
    const chosen: ObjectId[] = [];
    for (const c of sorted) {
      chosen.push(c.oid);
      total += c.power;
      if (total >= saddle.power) break;
    }
    if (total >= saddle.power) {
      if (items.length < cap) {
        items.push({ type: 'saddleMount', player, oid, saddleOids: chosen });
      } else {
        return { items, complete: false };
      }
    }
  }
  return { items, complete: true };
}

function validateSaddleMount(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  saddleOids: readonly ObjectId[],
): string | null {
  if (!atSorcerySpeed(state, player)) return 'Saddle may only be activated as a sorcery';
  const mount = tryObject(state, oid);
  if (mount === undefined || mount.zone !== 'battlefield') return 'Mount is not on the battlefield';
  if (controllerOf(state, oid) !== player) return 'you do not control that Mount';
  const saddle = saddleAbilityOf(state, oid);
  if (saddle === undefined) return 'that permanent does not have saddle';
  const seen = new Set<ObjectId>();
  let total = 0;
  for (const cid of saddleOids) {
    if (cid === oid) return 'a Mount cannot saddle itself';
    if (seen.has(cid)) return 'duplicate creature in saddle payment';
    seen.add(cid);
    const c = tryObject(state, cid);
    if (c === undefined || c.zone !== 'battlefield' || c.tapped) {
      return 'saddling creature must be an untapped creature you control';
    }
    if (controllerOf(state, cid) !== player || !isCreatureObject(state, cid)) {
      return 'saddling creature must be an untapped creature you control';
    }
    total += Math.max(0, powerOf(state, cid));
  }
  return total >= saddle.power
    ? null
    : `total power ${String(total)} is less than saddle ${String(saddle.power)}`;
}

function graveyardKeywordCastOptionsForCard(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
  cap: number,
  choice: 'retrace' | 'jumpStart',
): Enumerated<Action> {
  if (castTimingError(state, player, oid, card) !== undefined) return { items: [], complete: true };
  const delveFodder = card.delve === true ? delveFodderCount(state, player, oid) : 0;
  const hasGraveyardExileX = spellExileFromGraveyardRequirement(card, choice) === 'X';
  const hasPayXLife = spellPayXLifeRequirement(card, choice);
  let ceiling = MAX_CHOSEN_X;
  if (card.manaCost.hasX) ceiling = Math.min(ceiling, availableMana(state, player) + delveFodder);
  if (hasGraveyardExileX)
    ceiling = Math.min(ceiling, spellGraveyardExileCandidates(state, player, oid).length);
  if (hasPayXLife)
    ceiling = Math.min(
      ceiling,
      canPayLifeOrSacrificeCreatureForCost(state) ? Math.max(0, playerOf(state, player).life) : 0,
    );
  const xValues: readonly (number | undefined)[] =
    card.manaCost.hasX || hasGraveyardExileX || hasPayXLife
      ? Array.from({ length: ceiling + 1 }, (_, index) => index)
      : [undefined];
  const items: Action[] = [];
  let complete = true;
  for (const x of xValues) {
    const cost = selectedCastingManaCost(state, player, card, x, choice, 0, oid);
    const payable = delveFodder > 0 ? { ...cost, generic: Math.max(0, cost.generic - delveFodder) } : cost;
    if (card.convoke !== true && !canPay(state, player, payable, [], card)) continue;
    for (const mode of modeOptionsFor(card)) {
      const actions = castActionsForMode(
        state,
        player,
        oid,
        card,
        x,
        mode,
        spellEffectsFor(card, mode ?? null, 'ordinary'),
        cap - items.length,
        [choice],
      );
      items.push(...actions.items);
      if (!actions.complete) complete = false;
      if (items.length >= cap) return { items, complete: false };
    }
  }
  return { items, complete };
}

/** CR 702.138: Escape casts any castable card from its owner's graveyard for its escape cost. */
function escapeOptionsForCard(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
  cap: number,
): Enumerated<Action> {
  if (card.escape === undefined) return { items: [], complete: true };
  if (castTimingError(state, player, oid, card) !== undefined) return { items: [], complete: true };
  const cost = selectedCastingManaCost(state, player, card, undefined, 'escape', 0, oid);
  if (card.convoke !== true && !canPay(state, player, cost, [], card)) return { items: [], complete: true };
  const items: Action[] = [];
  let complete = true;
  for (const mode of modeOptionsFor(card)) {
    const actions = castActionsForMode(
      state,
      player,
      oid,
      card,
      undefined,
      mode,
      isSpellCard(card) ? spellEffectsFor(card, mode ?? null, 'ordinary') : [],
      cap - items.length,
      ['escape'],
    );
    items.push(...actions.items);
    if (!actions.complete) complete = false;
    if (items.length >= cap) return { items, complete: false };
  }
  return { items, complete };
}

/**
 * CR 702.94a: the complete declarations that cast a revealed miracle card for
 * its miracle cost as the linked trigger resolves. Timing is ignored, as for
 * any cast during a resolution; `X` in the miracle cost is announced like any
 * other X.
 */
export function miracleOptionsForCard(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
  cap: number,
): Enumerated<Action> {
  if (card.kind !== 'instant' && card.kind !== 'sorcery') return { items: [], complete: true };
  if (card.miracle === undefined) return { items: [], complete: true };
  if (resolutionCastTimingError(state, player, oid, card) !== undefined) return { items: [], complete: true };
  const delveFodder = card.delve === true ? delveFodderCount(state, player, oid) : 0;
  const improviseFodder = cardHasImprovise(state, player, card) ? improviseArtifactCount(state, player) : 0;
  const assistFodder = delveFodder + improviseFodder;
  const ceiling = Math.min(MAX_CHOSEN_X, availableMana(state, player) + assistFodder);
  const xValues: readonly (number | undefined)[] = card.miracle.hasX
    ? Array.from({ length: ceiling + 1 }, (_, index) => index)
    : [undefined];
  const items: Action[] = [];
  let complete = true;
  for (const x of xValues) {
    const cost = selectedCastingManaCost(state, player, card, x, 'miracle', 0, oid);
    const payable = assistFodder > 0 ? { ...cost, generic: Math.max(0, cost.generic - assistFodder) } : cost;
    if (card.convoke !== true && !canPay(state, player, payable, [], card)) {
      continue;
    }
    for (const mode of modeOptionsFor(card)) {
      const actions = castActionsForMode(
        state,
        player,
        oid,
        card,
        x,
        mode,
        spellEffectsFor(card, mode ?? null, 'ordinary'),
        cap - items.length,
        ['miracle'],
      );
      items.push(...actions.items);
      if (!actions.complete) complete = false;
      if (items.length >= cap) return { items, complete: false };
    }
  }
  return { items, complete };
}

function resolutionCastTimingError(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
): string | undefined {
  const pending = state.pendingFreeCast;
  if ((pending?.paid !== true && pending?.miracle !== true) || pending.oid !== oid)
    return castTimingError(state, player, oid, card);
  return castPermissionError(state, player) ?? cardCastingRestrictionError(state, player, oid, card);
}

export function paidCastOptionsForCard(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
  cap: number,
): Enumerated<Action> {
  return castOptionsForCard(state, player, oid, card, cap);
}

function castOptionsForCard(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
  cap: number,
  face?: CastFaceChoice,
): Enumerated<Action> {
  const timingError = resolutionCastTimingError(state, player, oid, card);
  const bestowAura = bestowAuraOf(card);
  if (timingError !== undefined && bestowAura === null) return { items: [], complete: true };
  const hasGraveyardExileX = spellExileFromGraveyardRequirement(card, 'mana') === 'X';
  const hasPayXLife = spellPayXLifeRequirement(card, 'mana');
  const payableXOptions =
    mayCastExiledCardWithoutMana(state, player, oid) && !hasGraveyardExileX && !hasPayXLife
      ? { values: [card.manaCost.hasX ? 0 : undefined], complete: true }
      : xOptionsFor(state, player, card, cap, oid);
  const xOptions =
    card.manaCost.hasX &&
    payableXOptions.values.length === 0 &&
    getObject(state, oid).zone === 'hand' &&
    freeCastFromHandPermissionApplies(state, player)
      ? { values: [0] as const, complete: true }
      : payableXOptions;
  const items: Action[] = [];
  let complete = xOptions.complete;
  if (bestowAura !== null && face === undefined && !mayCastExiledCardWithoutMana(state, player, oid)) {
    for (const target of targetChoicesFor(state, bestowAura, player)[0] ?? []) {
      const action = buildCastAction(
        player,
        oid,
        [target],
        undefined,
        undefined,
        undefined,
        undefined,
        'bestow',
        undefined,
        undefined,
      );
      if (
        validateCast(state, player, oid, [target], undefined, undefined, undefined, undefined, 'bestow') ===
        null
      )
        items.push(action);
      if (items.length >= cap) return { items, complete: false };
    }
  }
  const hasMutate =
    face === undefined &&
    card.kind === 'creature' &&
    card.keywordAbilities?.some((ability) => ability.kind === 'mutate') === true;
  if (hasMutate && timingError === undefined && !mayCastExiledCardWithoutMana(state, player, oid)) {
    for (const cand of state.battlefield) {
      const candObj = lookupObject(state.objects, cand);
      if (
        candObj === undefined ||
        candObj.owner !== player ||
        !isCreatureObject(state, cand) ||
        hasSubtype(state, cand, 'Human')
      ) {
        continue;
      }
      const target: Target = { kind: 'permanent', oid: cand };
      const action = buildCastAction(
        player,
        oid,
        [target],
        undefined,
        undefined,
        undefined,
        undefined,
        'mutate',
        undefined,
        undefined,
      );
      if (
        validateCast(state, player, oid, [target], undefined, undefined, undefined, undefined, 'mutate') ===
        null
      ) {
        items.push(action);
      }
      if (items.length >= cap) return { items, complete: false };
    }
  }
  if (timingError !== undefined) return { items, complete };
  for (let xIndex = 0; xIndex < xOptions.values.length; xIndex += 1) {
    const x = xOptions.values[xIndex];
    const remainingXCount = Math.max(1, xOptions.values.length - xIndex);
    const xCap =
      hasGraveyardExileX && remainingXCount > 1
        ? Math.max(1, Math.floor((cap - items.length) / remainingXCount))
        : cap - items.length;
    const profiles: readonly (undefined | 'plain' | 'kicked')[] =
      (card.kind === 'instant' || card.kind === 'sorcery') &&
      (card.kickedInstead !== undefined ||
        card.modalBonus?.condition.kind === 'kicked' ||
        card.conditionalModes?.condition === 'kicked' ||
        card.kickedEffects?.some((e) => effectChoosesTarget(e)) === true)
        ? ['plain', 'kicked']
        : [undefined];
    for (const profile of profiles) {
      for (const mode of modeOptionsFor(card, state, player, profile === 'kicked' ? 1 : undefined)) {
        const effects = spellEffectsFor(card, mode ?? null, 'ordinary', profile === 'kicked' ? 1 : undefined);
        const actions = castActionsForMode(
          state,
          player,
          oid,
          card,
          x,
          mode,
          effects,
          Math.min(xCap, cap - items.length),
          undefined,
          face,
          profile,
        );
        items.push(...actions.items);
        if (!actions.complete) complete = false;
        if (items.length >= cap) return { items, complete: false };
      }
    }
  }
  if ((card.kind === 'instant' || card.kind === 'sorcery') && card.overload !== undefined) {
    const variable = card.overload.cost.hasX;
    const ceiling = Math.min(MAX_CHOSEN_X, availableMana(state, player));
    const overloadX: readonly (number | undefined)[] = variable
      ? Array.from({ length: ceiling + 1 }, (_, index) => index)
      : [undefined];
    const effects = spellEffectsFor(card, null, 'overload');
    const targets = effects.map(() => null);
    for (const x of overloadX) {
      const action = buildCastAction(
        player,
        oid,
        targets,
        x,
        undefined,
        undefined,
        undefined,
        'overload',
        undefined,
        undefined,
        face,
      );
      if (
        validateCast(
          state,
          player,
          oid,
          targets,
          x,
          undefined,
          undefined,
          undefined,
          'overload',
          [],
          [],
          face,
        ) === null
      ) {
        items.push(action);
      }
      if (items.length >= cap) return { items, complete: false };
    }
  }
  return { items, complete };
}

/**
 * Complete declarations for one effect-instructed cast without its mana cost.
 * Timing and mana availability are deliberately absent; targets, modes and
 * mandatory additional sacrifices use the ordinary cast enumerators.
 */
export function freeCastOptionsForCard(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
  cap: number,
  face?: CastFaceChoice,
): Enumerated<Action> {
  if (cap <= 0) return { items: [], complete: false };
  if (isSpellCard(card) && card.splitSpell !== undefined) {
    const object = getObject(state, oid);
    const halves = splitCastChoices(
      object.zone,
      object.owner === player,
      card.splitSpell.aftermath === true,
      card.splitSpell.fuse === true,
      true,
    );
    const options = halves.map((index) =>
      freeCastOptionsForCard(state, player, oid, castFaceOf(card, index)!, cap, index),
    );
    const items = options.flatMap((option) => option.items);
    return {
      items: items.slice(0, cap),
      complete: items.length <= cap && options.every((option) => option.complete),
    };
  }
  if (isSplitRoom(card)) {
    const options = ([0, 1] as const).map((index) =>
      freeCastOptionsForCard(state, player, oid, castFaceOf(card, index)!, cap, index),
    );
    const items = options.flatMap((option) => option.items);
    return {
      items: items.slice(0, cap),
      complete: items.length <= cap && options.every((option) => option.complete),
    };
  }
  if (castPermissionError(state, player) !== undefined) return { items: [], complete: true };
  const cascade = state.pendingFreeCast?.oid === oid ? state.pendingFreeCast.cascade : undefined;
  const adventure = cascade !== undefined && face === undefined ? adventureFaceOf(card) : null;
  const alternate: Enumerated<Action> =
    adventure === null
      ? { items: [], complete: true }
      : freeCastOptionsForCard(state, player, oid, adventure, cap, true);
  if (
    (cascade !== undefined && manaValue(card.manaCost) >= cascade.manaValue) ||
    cardCastingRestrictionError(state, player, oid, card) !== undefined
  )
    return alternate;
  const x = card.manaCost.hasX ? 0 : undefined;
  const items = [...alternate.items];
  let complete = alternate.complete;
  if (items.length >= cap) return { items, complete: false };
  for (const mode of modeOptionsFor(card)) {
    const effects = spellEffectsFor(card, mode ?? null, 'ordinary');
    const actions = castActionsForMode(
      state,
      player,
      oid,
      card,
      x,
      mode,
      effects,
      cap - items.length,
      ['withoutMana'],
      face,
    );
    items.push(...actions.items);
    if (!actions.complete) complete = false;
    if (items.length >= cap) return { items, complete: false };
  }
  return { items, complete };
}

/** Resolves one currently valid candidate from an interrupted free-cast instruction. */
export function pendingFreeCastCandidate(
  state: GameState,
  pending: PendingFreeCast,
  oid: ObjectId,
): { readonly card: CastableCard; readonly copy: PendingCardCopyCast | null } | null {
  const object = tryObject(state, oid);
  const copy = pending.copyCandidates?.find((candidate) => candidate.oid === oid);
  if (copy !== undefined) {
    const incarnation = object?.incarnation ?? 0;
    return object?.zone === pending.from && incarnation === copy.incarnation
      ? { card: copy.card, copy }
      : null;
  }
  const original = pending.originalCandidates?.find((candidate) => candidate.oid === oid);
  if (original !== undefined) {
    const incarnation = object?.incarnation ?? 0;
    return object?.zone === pending.from && incarnation === original.incarnation
      ? { card: original.card, copy: null }
      : null;
  }
  if (pending.oid !== oid || object?.zone !== pending.from) return null;
  const card = pending.card ?? object.card;
  return isCastable(card) ? { card, copy: null } : null;
}

function splitCastChoices(
  zone: ZoneId,
  owned: boolean,
  aftermath: boolean,
  fuse: boolean,
  granted = false,
): readonly (0 | 1 | 'both')[] {
  const ordinary = granted || (owned && zone === 'hand');
  const fromHand = owned && zone === 'hand' && !granted;
  if (!aftermath) {
    if (!ordinary) return [];
    return fuse && fromHand ? [0, 1, 'both'] : [0, 1];
  }
  if (zone === 'graveyard') return granted ? [0, 1] : owned ? [1] : [];
  return ordinary ? [0] : [];
}

function libraryTopCreatureCastable(state: GameState, player: PlayerId): ObjectId | null {
  if (staticPlayerRuleApplies(state, player, 'cantCastSpellsFromGraveyardsOrLibraries')) return null;
  const canCastCreature =
    staticPlayerRuleApplies(state, player, 'castCreatureSpellsFromTopOfLibrary') ||
    (staticPlayerRuleApplies(state, player, 'covenCastCreatureSpellsFromTopOfLibrary') &&
      playerHasCoven(state, player));
  const canCastMerfolk = staticPlayerRuleApplies(state, player, 'castMerfolkSpellsFromTopOfLibrary');
  const canCastSpell = staticPlayerRuleApplies(state, player, 'castInstantOrSorcerySpellsFromTopOfLibrary');
  const canCastArtifactOrColorless = staticPlayerRuleApplies(
    state,
    player,
    'castArtifactAndColorlessSpellsFromTopOfLibrary',
  );
  const chosenTypeInstances = staticPlayerRuleInstances(
    state,
    player,
    'castChosenTypeCreatureSpellsFromTopOfLibrary',
  );
  if (
    !canCastCreature &&
    !canCastMerfolk &&
    !canCastSpell &&
    !canCastArtifactOrColorless &&
    chosenTypeInstances.length === 0
  ) {
    return null;
  }
  const top = playerOf(state, player).library[0];
  if (top === undefined) return null;
  const topObj = lookupObject(state.objects, top);
  if (topObj === undefined) return null;
  const kind = topObj.card.kind;
  if (
    canCastMerfolk &&
    isCastable(topObj.card) &&
    (topObj.card.subtypes.includes('Merfolk') ||
      topObj.card.keywordAbilities?.some((k) => k.kind === 'changeling') === true)
  ) {
    return top;
  }
  if (
    canCastArtifactOrColorless &&
    kind !== 'land' &&
    (kind === 'artifact' ||
      (kind === 'creature' && topObj.card.artifact === true) ||
      ('devoid' in topObj.card && topObj.card.devoid === true) ||
      topObj.card.colors.length === 0)
  ) {
    return top;
  }
  if (kind === 'creature' && canCastCreature) {
    return top;
  }
  if (kind === 'creature' && chosenTypeInstances.length > 0) {
    const isChangeling = topObj.card.keywordAbilities?.some((k) => k.kind === 'changeling') === true;
    for (const instance of chosenTypeInstances) {
      const chosenType = lookupObject(state.objects, instance.sourceOid)?.chosenCreatureType;
      if (chosenType !== undefined && (isChangeling || topObj.card.subtypes.includes(chosenType))) {
        return top;
      }
    }
  }
  if ((kind === 'instant' || kind === 'sorcery') && canCastSpell) {
    return top;
  }
  return null;
}

function castOptions(state: GameState, player: PlayerId, cap: number): Enumerated<Action> {
  if (cap < 0) return { items: [], complete: false };
  const limit = cap + 1;
  const items: Action[] = [];
  let complete = true;
  const graveyardBlocked = staticPlayerRuleApplies(state, player, 'cantCastSpellsFromGraveyardsOrLibraries');
  const exiled = state.exile.filter(
    (oid) =>
      getObject(state, oid).adventureCaster === player ||
      mayCastExiledCardWithoutMana(state, player, oid) ||
      mayCastExiledCard(state, player, oid),
  );
  const foretoldExiled = state.exile.filter((oid) => canCastForetold(state, player, getObject(state, oid)));
  for (const oid of foretoldExiled) {
    const { card } = getObject(state, oid);
    if (!isCastable(card)) continue;
    const options = foretellCastOptionsForCard(state, player, oid, card, limit - items.length);
    items.push(...options.items);
    if (!options.complete) complete = false;
    if (items.length > cap) return { items: items.slice(0, cap), complete: false };
  }
  const madnessExiled = state.exile.filter((oid) => canCastMadness(player, getObject(state, oid)));
  for (const oid of madnessExiled) {
    const { card } = getObject(state, oid);
    if (!isCastable(card)) continue;
    const options = madnessCastOptionsForCard(state, player, oid, card, limit - items.length);
    items.push(...options.items);
    if (!options.complete) complete = false;
    if (items.length > cap) return { items: items.slice(0, cap), complete: false };
  }
  const { hand, graveyard } = playerOf(state, player);
  for (const oid of graveyardBlocked ? [] : graveyard) {
    const { card, owner } = getObject(state, oid);
    if (owner !== player || !isCastable(card)) continue;
    if (canCastDisturb(player, getObject(state, oid))) {
      const options = disturbCastOptionsForCard(state, player, oid, card, limit - items.length);
      items.push(...options.items);
      if (!options.complete) complete = false;
      if (items.length > cap) return { items: items.slice(0, cap), complete: false };
    }
    if (card.kind === 'instant' || card.kind === 'sorcery') {
      for (const choice of ['flashback', 'grantedFlashback'] as const) {
        if (effectiveFlashbackCost(state, oid, card, choice) === undefined) continue;
        const options = flashbackOptionsForCard(state, player, oid, card, limit - items.length, choice);
        items.push(...options.items);
        if (!options.complete) complete = false;
        if (items.length > cap) return { items: items.slice(0, cap), complete: false };
      }
      if (card.retrace === true) {
        const options = graveyardKeywordCastOptionsForCard(
          state,
          player,
          oid,
          card,
          limit - items.length,
          'retrace',
        );
        items.push(...options.items);
        if (!options.complete) complete = false;
        if (items.length > cap) return { items: items.slice(0, cap), complete: false };
      }
      if (card.jumpStart === true) {
        const options = graveyardKeywordCastOptionsForCard(
          state,
          player,
          oid,
          card,
          limit - items.length,
          'jumpStart',
        );
        items.push(...options.items);
        if (!options.complete) complete = false;
        if (items.length > cap) return { items: items.slice(0, cap), complete: false };
      }
    }
    if (
      cardHasRetrace(state, player, card) &&
      !((card.kind === 'instant' || card.kind === 'sorcery') && card.retrace === true)
    ) {
      const options = graveyardKeywordCastOptionsForCard(
        state,
        player,
        oid,
        card,
        limit - items.length,
        'retrace',
      );
      items.push(...options.items);
      if (!options.complete) complete = false;
      if (items.length > cap) return { items: items.slice(0, cap), complete: false };
    }
    if (card.escape !== undefined) {
      const options = escapeOptionsForCard(state, player, oid, card, limit - items.length);
      items.push(...options.items);
      if (!options.complete) complete = false;
      if (items.length > cap) return { items: items.slice(0, cap), complete: false };
    }
  }
  const aftermath = graveyard.filter((oid) => {
    const { card } = getObject(state, oid);
    return isSpellCard(card) && card.splitSpell?.aftermath === true;
  });
  const allGraveyardCards = [...graveyard, ...state.players[opponentOf(player)].graveyard];
  const graveyardCastable = allGraveyardCards.filter((oid) => {
    const { card, owner } = getObject(state, oid);
    return (
      isCastable(card) &&
      !aftermath.includes(oid) &&
      (hasTemporaryGraveyardCastPermission(state, player, oid) ||
        (owner === player && mayCastFromGraveyard(state, player, oid, card)))
    );
  });
  const commander = state.commander?.cards[player];
  const command =
    commander !== undefined && getObject(state, commander).zone === 'command' ? [commander] : [];
  const libraryTop = libraryTopCreatureCastable(state, player);
  for (const oid of [
    ...hand,
    ...exiled,
    ...aftermath,
    ...graveyardCastable,
    ...command,
    ...(libraryTop === null ? [] : [libraryTop]),
  ]) {
    const { card, zone, owner } = getObject(state, oid);
    const hasAltFace = adventureFaceOf(card) !== null || modalBackFaceOf(card) !== null;
    if (!isCastable(card) && !hasAltFace) continue;
    if (isSpellCard(card) && card.splitSpell !== undefined) {
      for (const index of splitCastChoices(
        zone,
        owner === player,
        card.splitSpell.aftermath === true,
        card.splitSpell.fuse === true,
        mayCastExiledCardWithoutMana(state, player, oid) || mayCastExiledCard(state, player, oid),
      )) {
        const options = castOptionsForCard(
          state,
          player,
          oid,
          castFaceOf(card, index)!,
          limit - items.length,
          index,
        );
        items.push(...options.items);
        if (!options.complete) complete = false;
        if (items.length > cap) return { items: items.slice(0, cap), complete: false };
      }
      continue;
    }
    if (isSplitRoom(card)) {
      for (const index of [0, 1] as const) {
        const options = castOptionsForCard(
          state,
          player,
          oid,
          castFaceOf(card, index)!,
          limit - items.length,
          index,
        );
        items.push(...options.items);
        if (!options.complete) complete = false;
        if (items.length > cap) return { items: items.slice(0, cap), complete: false };
      }
      continue;
    }
    if (isCastable(card)) {
      const options = castOptionsForCard(state, player, oid, card, limit - items.length);
      items.push(...options.items);
      if (!options.complete) complete = false;
      if (items.length > cap) return { items: items.slice(0, cap), complete: false };
    }
    const alternate =
      (zone === 'hand' ||
        mayCastExiledCardWithoutMana(state, player, oid) ||
        mayCastExiledCard(state, player, oid)) &&
      !('adventure' in card && card.adventure?.adventureVariant === 'prepare')
        ? adventureFaceOf(card)
        : null;
    if (alternate !== null) {
      const adventures = castOptionsForCard(state, player, oid, alternate, limit - items.length, true);
      items.push(...adventures.items);
      if (!adventures.complete) complete = false;
      if (items.length > cap) return { items: items.slice(0, cap), complete: false };
    }
    const modalBack = modalBackFaceOf(card);
    if (modalBack !== null) {
      const backs = castOptionsForCard(state, player, oid, modalBack, limit - items.length, 'modalBack');
      items.push(...backs.items);
      if (!backs.complete) complete = false;
      if (items.length > cap) return { items: items.slice(0, cap), complete: false };
    }
  }
  return { items, complete };
}

/**
 * Why this player cannot activate this printed ability right now, or `null`
 * when they can.
 *
 * One function, read by both the enumeration and `validateAction`, and that is
 * not the "trust the list" shortcut this file's header warns against: the
 * guard re-derives every condition from the state it is handed, so an agent
 * that constructs an activation the enumeration never offered is checked
 * against the same rules rather than against the list.
 *
 * The tap conditions are where the rules live. `cost.tapSelf` needs an untapped
 * source, and CR 302.6 needs one that is not summoning-sick *if it is currently
 * a creature* — `isCreatureObject` is layer-aware, so an animated artifact is
 * correctly sick and a creature that lost its type correctly is not. Control is
 * read through `controllerOf` rather than `GameObject.controller`, so a
 * control-change effect moves the ability with the permanent.
 *
 * `cost.sacrificeSelf` and `cost.exileSelf` add no condition of their own, and
 * that is a finding rather than an omission. CR 701.17a lets a player sacrifice
 * any permanent they control, with no further restriction, and CR 701.11a can
 * move the same controlled battlefield source to exile. In either case, "the
 * source-leaving payment is available" is exactly "the source is a permanent
 * this player controls" — which the first two lines below already require of
 * every activation. A separate check here would be a branch nothing can enter.
 * What the two lines gain is weight: they are now the reason either ability can
 * be paid for exactly once, since the source has left the battlefield when the
 * cost is paid and neither `controlledBy` nor this guard will see it again.
 *
 * CR 302.6 is deliberately *not* extended to it. Summoning sickness restricts
 * `{T}` and `{Q}` and nothing else, so a creature that arrived this turn may
 * sacrifice or exile itself for its own ability; hoisting that check out of the
 * tap branch would refuse a legal activation.
 *
 * `cost.sacrificeOther` is the one part of a cost that can be unpayable for a
 * reason the board states rather than the source does, so it is the one that
 * adds a condition here: a player holding one Key cannot open a Chest that
 * costs two. It is checked by counting the permanents that qualify rather than
 * by looking at what the agent offered, because this guard runs before there is
 * an offer — `validateSacrifices` checks the offer itself.
 *
 * A printed `activateOnlyAsSorcery` declaration shares the same predicate as
 * equip and loyalty abilities. It lives on the full engine ability only, so
 * adding scavenge does not teach the set generator a new timing lever.
 */
function canonicalCardName(name: string): string {
  return name.trim().normalize('NFKC').toLowerCase();
}

/** Whether a live retained-name rule prohibits this particular activated ability (optionally including mana abilities). */
function chosenNameActivationIsProhibited(
  state: GameState,
  oid: ObjectId,
  ability: ActivatedAbility,
): boolean {
  const subjectName = canonicalCardName(nameOf(state, oid));
  const manaAbility = isManaAbility(ability);
  return state.battlefield.some((sourceOid) => {
    const chosen = lookupObject(state.objects, sourceOid)?.chosenCardName;
    if (chosen === undefined || canonicalCardName(chosen) !== subjectName) return false;
    return abilitiesOf(state, sourceOid).some(
      (candidate) =>
        candidate.kind === 'staticActivationRule' &&
        (candidate.rule === 'chosenNameAbilitiesCantActivate' ||
          (!manaAbility && candidate.rule === 'chosenNameNonManaAbilitiesCantActivate')),
    );
  });
}

function activationProhibitionReason(
  state: GameState,
  oid: ObjectId,
  ability?: ActivatedAbility,
): string | null {
  if (isDetained(state, oid)) {
    return "this permanent is detained and its activated abilities can't be activated";
  }
  if (
    state.turn.lockedActivatedAbilitiesThisTurn?.includes(oid) === true ||
    state.lockedActivatedAbilitiesUntilNextTurn?.some((entry) => entry.oid === oid) === true
  ) {
    return "this permanent's activated abilities can't be activated";
  }
  if (activatedAbilitiesProhibited(state, oid)) {
    return "this permanent's activated abilities can't be activated";
  }
  if (ability !== undefined && !isManaAbility(ability) && nonManaActivatedAbilitiesProhibited(state, oid)) {
    return "this permanent's activated abilities can't be activated unless they're mana abilities";
  }
  if (
    hasCardType(state, oid, 'artifact') &&
    state.battlefield.some((sourceOid) =>
      abilitiesOf(state, sourceOid).some(
        (candidate) =>
          candidate.kind === 'staticActivationRule' && candidate.rule === 'artifactAbilitiesCantActivate',
      ),
    )
  ) {
    return "activated abilities of artifacts can't be activated";
  }
  return ability !== undefined && chosenNameActivationIsProhibited(state, oid, ability)
    ? "a source with the chosen name can't activate non-mana abilities"
    : null;
}

/** Stack objects that can pay the closed Nivmagus activation cost right now. */
function controlledInstantOrSorcerySpells(state: GameState, player: PlayerId): readonly ObjectId[] {
  return state.stack
    .filter((entry) => {
      if (entry.controller !== player) return false;
      const card = spellCard(state, entry);
      return card?.kind === 'instant' || card?.kind === 'sorcery';
    })
    .map((entry) => entry.oid);
}

function tapActivationBlocker(state: GameState, object: GameObject): string | null {
  if (object.tapped) return 'source is already tapped';
  if (
    isCreatureObject(state, object.oid) &&
    object.summoningSick &&
    !hasKeyword(state, object.oid, 'haste') &&
    !canActivateCreatureAbilitiesAsThoughHaste(state, controllerOf(state, object.oid))
  ) {
    return 'that creature has not been under your control since your turn began';
  }
  return null;
}

function activationBlocker(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  ability: ActivatedAbility,
  abilityIndex?: number,
): string | null {
  const object = tryObject(state, oid);
  if (ability.activationZone !== undefined) {
    if (object === undefined || object.zone !== ability.activationZone || object.owner !== player) {
      return `source is not in your ${ability.activationZone}`;
    }
    if (
      ability.activationZone === 'graveyard' &&
      staticPlayerRuleApplies(state, player, 'cantCastOrActivateFromGraveyards')
    ) {
      return "players can't activate abilities of cards in graveyards";
    }
    if (chosenNameActivationIsProhibited(state, oid, ability)) {
      return "a source with the chosen name can't activate non-mana abilities";
    }
    if (ability.forecast !== undefined) {
      if (state.turn.active !== player || state.turn.step !== 'upkeep') {
        return 'forecast may be activated only during your upkeep';
      }
      if (
        abilityIndex !== undefined &&
        object.activationLimitedTurns?.[activationLimitKey(object, abilityIndex)] === state.turn.number
      ) {
        return 'forecast may be activated only once each turn';
      }
    }
  } else {
    if (object === undefined || object.zone !== 'battlefield') return 'source is not on the battlefield';
    if (ability.onlyOpponentsMayActivate === true) {
      if (controllerOf(state, oid) === player) return 'only opponents may activate this ability';
    } else if (controllerOf(state, oid) !== player && ability.anyPlayerMayActivate !== true) {
      return 'you do not control that source';
    }
    const prohibited = activationProhibitionReason(state, oid, ability);
    if (prohibited !== null) return prohibited;
  }
  if (ability.activateOnlyWhileAttacking === true && !isAttacking(state, oid)) {
    return 'this ability can be activated only while its source is attacking';
  }
  if (ability.activateOnlyDuringYourTurn === true && state.turn.active !== player) {
    return 'this ability can be activated only during your turn';
  }
  if (ability.activateOnlyIfCondition !== undefined) {
    const context = { state, battlefield: state.battlefield, map: derivedCharacteristics(state) };
    if (!conditionHolds(context, ability.activateOnlyIfCondition, oid, player)) {
      return 'activation condition is not met';
    }
  }
  if (ability.activateOnlyAsSorcery === true && !atSorcerySpeed(state, player)) {
    return 'this ability can be activated only as a sorcery';
  }
  if (
    ability.activateOnlyIf !== undefined &&
    !conditionHolds(
      { state, battlefield: state.battlefield, map: derivedCharacteristics(state) },
      ability.activateOnlyIf,
      oid,
      player,
    )
  ) {
    return 'activation condition is not met';
  }
  if (
    ability.instantOrSorceryCastThisTurn === true &&
    !state.turn.playersWhoCastInstantOrSorceryThisTurn?.includes(player)
  ) {
    return 'you have not cast an instant or sorcery spell this turn';
  }
  if (
    ability.activateOnlyIfControlNoCreatures === true &&
    state.battlefield.some(
      (permOid) => controllerOf(state, permOid) === player && isCreatureObject(state, permOid),
    )
  ) {
    return 'you control a creature';
  }
  if (
    ability.activateOnlyIfHandSizeAtMost !== undefined &&
    playerOf(state, player).hand.length > ability.activateOnlyIfHandSizeAtMost
  ) {
    return `you have more than ${String(ability.activateOnlyIfHandSizeAtMost)} cards in hand`;
  }
  if (ability.activateOnlyIf !== undefined) {
    const context = { state, battlefield: state.battlefield, map: derivedCharacteristics(state) };
    if (!conditionHolds(context, ability.activateOnlyIf, oid, player)) {
      return 'activation condition is not met';
    }
  }
  if (
    ability.activateOnlyIfPowerAtLeast !== undefined &&
    powerOf(state, oid) < ability.activateOnlyIfPowerAtLeast
  ) {
    return `this creature's power is less than ${String(ability.activateOnlyIfPowerAtLeast)}`;
  }
  if (
    ability.activateOnlyIf !== undefined &&
    !conditionHolds(
      { state, battlefield: state.battlefield, map: derivedCharacteristics(state) },
      ability.activateOnlyIf,
      oid,
      player,
    )
  ) {
    return 'activation condition is not met';
  }
  if (
    ability.activateOnlyOnceEachTurn === true &&
    abilityIndex !== undefined &&
    object.activationLimitedTurns?.[activationLimitKey(object, abilityIndex)] === state.turn.number
  ) {
    return 'this ability has already been activated this turn';
  }
  if (ability.boast === true) {
    const attacked = (state.turn.attackedThisTurn ?? []).some(
      (entry) => entry.oid === oid && entry.incarnation === (object.incarnation ?? 0),
    );
    if (!attacked) return 'boast can be activated only if this creature attacked this turn';
    if (abilityIndex !== undefined) {
      const key = `${oid}:${String(object.incarnation ?? 0)}:${String(abilityIndex)}`;
      const used = state.turn.abilityActivationsThisTurn?.[key] ?? 0;
      const maxBoasts = staticPlayerRuleApplies(state, player, 'creaturesYouControlCanBoastTwice') ? 2 : 1;
      if (used >= maxBoasts) {
        return 'this ability has already been activated this turn';
      }
    }
  }
  if (ability.activateMaxTimesPerTurn !== undefined && abilityIndex !== undefined) {
    const key = `${oid}:${String(object.incarnation ?? 0)}:${String(abilityIndex)}`;
    const used = state.turn.abilityActivationsThisTurn?.[key] ?? 0;
    if (used >= ability.activateMaxTimesPerTurn) {
      return `this ability can be activated no more than ${String(ability.activateMaxTimesPerTurn)} times each turn`;
    }
  }
  if (
    ability.activateOnlyDuringYourUpkeep === true &&
    (state.turn.active !== player || state.turn.step !== 'upkeep')
  ) {
    return 'this ability can be activated only during your upkeep';
  }
  if (ability.activateOnlyDuringEndOfCombat === true && state.turn.step !== 'endCombat') {
    return 'this ability can be activated only during the end of combat step';
  }
  if (
    ability.activateOnlyIf !== undefined &&
    !conditionHolds(
      { state, battlefield: state.battlefield, map: derivedCharacteristics(state) },
      ability.activateOnlyIf,
      oid,
      player,
    )
  ) {
    return 'activation condition is not met';
  }
  if (
    state.turn.active !== player &&
    staticPlayerRuleApplies(state, player, 'cantCastOrActivateArtifactCreatureEnchantmentOnOpponentsTurn') &&
    (hasCardType(state, oid, 'artifact') ||
      hasCardType(state, oid, 'creature') ||
      hasCardType(state, oid, 'enchantment'))
  ) {
    return "you can't activate abilities of artifacts, creatures, or enchantments during an opponent's turn";
  }
  if (isAttachingAbility(ability)) {
    if (isCreatureObject(state, oid) && ability.attach.reconfigure !== true) {
      return 'an Equipment that is a creature cannot equip a creature';
    }
    if (!atSorcerySpeed(state, player)) return 'equip is activated only as a sorcery';
  }
  if (isLoyaltyAbility(ability)) {
    if (!hasCardType(state, oid, 'planeswalker')) return 'a loyalty ability requires a planeswalker source';
    const instantSpeedLoyalty =
      object.enteredTurn === state.turn.number &&
      abilitiesOf(state, oid).some(
        (ab) => ab.kind === 'staticPlayerRule' && ab.rule === 'activateSelfLoyaltyAsInstantTurnEntered',
      );
    if (!instantSpeedLoyalty && !atSorcerySpeed(state, player)) {
      return 'a loyalty ability is activated only as a sorcery';
    }
    const maxLoyaltyActivations =
      (staticPlayerRuleApplies(state, player, 'activatePlaneswalkerLoyaltyAbilitiesTwiceEachTurn') ? 2 : 1) +
      (state.turn.extraLoyaltyActivationsThisTurn?.[player] ?? 0);
    const usedThisTurn =
      object.loyaltyActivatedTurn === state.turn.number ? (object.loyaltyActivationsThisTurn ?? 1) : 0;
    if (usedThisTurn >= maxLoyaltyActivations) {
      return 'this permanent has already activated a loyalty ability this turn';
    }
    const loyalty = counterCount(object.counters, 'loyalty');
    if (
      !isVariableLoyaltyCost(ability.loyaltyCost) &&
      ability.loyaltyCost < 0 &&
      loyalty + ability.loyaltyCost < 0
    ) {
      return `the loyalty cost removes ${String(-ability.loyaltyCost)} counters and this permanent has ${String(loyalty)}`;
    }
  }
  if (
    !isManaAbility(ability) &&
    !isLoyaltyAbility(ability) &&
    state.battlefield.some((aOid) => {
      const aObj = lookupObject(state.objects, aOid);
      if (aObj?.attachedToPlayer !== player) return false;
      const aCard = aObj.copiableCard ?? aObj.faceCard ?? aObj.card;
      return isAuraCard(aCard) && aCard.aura.enchantedPlayerCantActivateNonManaNonLoyalty === true;
    })
  ) {
    return "you can't activate abilities that aren't mana abilities or loyalty abilities";
  }
  const altCost = ability.attach?.equipCostAlternative;
  if (altCost !== undefined) {
    if (altCost.kind === 'discardCard') {
      if (playerOf(state, player).hand.length < 1) {
        return 'equip requires discarding a card and your hand is empty';
      }
    } else if (altCost.kind === 'removeCounter') {
      if (counterCount(object.counters, altCost.counter) < 1) {
        return `equip requires removing a ${altCost.counter} counter from this Equipment`;
      }
    } else if (altCost.kind === 'payManaOrDiscardCard') {
      if (
        !canPay(state, player, altCost.mana, ability.cost.tapSelf ? [oid] : []) &&
        playerOf(state, player).hand.length < 1
      ) {
        return 'equip requires paying mana or discarding a card';
      }
    } else if (altCost.kind === 'payLife') {
      if (playerOf(state, player).life < altCost.life) {
        return `equip requires paying ${String(altCost.life)} life`;
      }
    } else if (altCost.kind === 'sacrificeCreature') {
      if (!state.battlefield.some((b) => controllerOf(state, b) === player && isCreatureObject(state, b))) {
        return 'equip requires sacrificing a creature';
      }
    } else if (altCost.kind === 'sacrificeAnotherNonland') {
      if (
        !state.battlefield.some(
          (b) => b !== oid && controllerOf(state, b) === player && !hasCardType(state, b, 'land'),
        )
      ) {
        return 'equip requires sacrificing another nonland permanent';
      }
    } else if (altCost.kind === 'payEnergy') {
      if ((playerOf(state, player).energy ?? 0) < altCost.energy) {
        return `equip requires paying ${String(altCost.energy)} energy`;
      }
    } else if (altCost.kind === 'payManaOrEnergy') {
      if (
        !canPay(state, player, altCost.mana, ability.cost.tapSelf ? [oid] : []) &&
        (playerOf(state, player).energy ?? 0) < altCost.energy
      ) {
        return 'reconfigure requires paying mana or energy';
      }
    } else if (altCost.kind === 'payManaOrMana') {
      if (
        !canPay(state, player, altCost.mana, ability.cost.tapSelf ? [oid] : []) &&
        !canPay(state, player, altCost.alternateMana, ability.cost.tapSelf ? [oid] : [])
      ) {
        return 'equip requires paying one of the listed mana costs';
      }
    }
  }
  const removedCounter = ability.cost.removeCounter;
  if (removedCounter !== undefined) {
    const available = counterCount(object.counters, removedCounter.counter);
    if (available < removedCounter.count) {
      return `the cost removes ${String(removedCounter.count)} ${removedCounter.counter} counter and this permanent has ${String(available)}`;
    }
  }
  if (
    ability.cost.removeAnyNumberCounters !== undefined &&
    counterCount(object.counters, ability.cost.removeAnyNumberCounters) < 1
  ) {
    return `this permanent has no ${ability.cost.removeAnyNumberCounters} counters to remove`;
  }
  if (ability.cost.returnLandSubtypeToHand !== undefined) {
    const subtype = ability.cost.returnLandSubtypeToHand;
    const hasLand = state.battlefield.some(
      (candidate) => controllerOf(state, candidate) === player && hasSubtype(state, candidate, subtype),
    );
    if (!hasLand) return `you do not control a ${subtype} to return to hand`;
  }
  if (ability.cost.putCardFromHandOnTopOfLibrary === true && playerOf(state, player).hand.length === 0) {
    return 'you have no cards in hand to put on top of your library';
  }
  const removeCtrl = ability.cost.removeCounterFromControlledCreature;
  if (removeCtrl !== undefined) {
    if (removeCtrl.fromAmong === true) {
      const total = state.battlefield.reduce((sum, cOid) => {
        if (removeCtrl.excludeSource === true && cOid === oid) return sum;
        if (controllerOf(state, cOid) !== player || !isCreatureObject(state, cOid)) return sum;
        return sum + counterCount(getObject(state, cOid).counters, removeCtrl.counter);
      }, 0);
      if (total < removeCtrl.count) {
        return `controlled creatures have fewer than ${String(removeCtrl.count)} ${removeCtrl.counter} counters`;
      }
    } else {
      const hasBearer = state.battlefield.some((cOid) => {
        if (removeCtrl.excludeSource === true && cOid === oid) return false;
        const c = getObject(state, cOid);
        return (
          controllerOf(state, cOid) === player &&
          isCreatureObject(state, cOid) &&
          counterCount(c.counters, removeCtrl.counter) >= removeCtrl.count
        );
      });
      if (!hasBearer)
        return `no controlled creature has ${String(removeCtrl.count)} ${removeCtrl.counter} counters`;
    }
  }
  const removeOneOrMore = ability.cost.removeOneOrMoreCounters;
  if (removeOneOrMore !== undefined) {
    const total =
      removeOneOrMore.from === 'self'
        ? counterCount(object.counters, removeOneOrMore.counter)
        : state.battlefield.reduce((sum, cOid) => {
            if (controllerOf(state, cOid) !== player || !isCreatureObject(state, cOid)) return sum;
            return sum + counterCount(getObject(state, cOid).counters, removeOneOrMore.counter);
          }, 0);
    if (total < 1) return `no ${removeOneOrMore.counter} counters available to remove`;
  }
  const bounceCost = ability.cost.returnControlledPermanentsToHand;
  if (bounceCost !== undefined) {
    const available = state.battlefield.filter(
      (candidate) =>
        controllerOf(state, candidate) === player &&
        hasCardType(state, candidate, bounceCost.cardType) &&
        (bounceCost.tappedOnly !== true || getObject(state, candidate).tapped),
    ).length;
    if (available < bounceCost.count) {
      return `requires ${String(bounceCost.count)} ${bounceCost.cardType}(s) you control to return to hand`;
    }
  }
  if (ability.cost.payLifeEqualCommanderColors === true) {
    const cmdOid = state.commander?.cards[player];
    const lifeNeeded = cmdOid !== undefined ? getObject(state, cmdOid).card.colors.length : 0;
    if (lifeNeeded > 0) {
      if (!canPayLifeOrSacrificeCreatureForCost(state)) {
        return "players can't pay life to activate abilities";
      }
      if (playerOf(state, player).life < lifeNeeded) {
        return `you cannot pay ${String(lifeNeeded)} life`;
      }
    }
  }
  if (ability.cost.sacrificeSelfAndMatching !== undefined) {
    const filter = ability.cost.sacrificeSelfAndMatching.filter;
    const hasMatch = state.battlefield.some(
      (candidate) =>
        candidate !== oid &&
        controllerOf(state, candidate) === player &&
        satisfiesTargetFilter(state, candidate, filter),
    );
    if (!hasMatch) return 'no matching permanent to sacrifice alongside this permanent';
  }
  if (ability.cost.tapSelf) {
    // CR 702.10c: haste does not clear summoning sickness, it waives what
    // sickness forbids — so the keyword is asked here rather than at the point
    // the flag is set, exactly as `eligibleAttackers` asks it for CR 702.10b.
    // The two restrictions sickness imposes are attacking and this cost, and
    // haste is the one keyword that lifts both.
    const blocker = tapActivationBlocker(state, object);
    if (blocker !== null) return blocker;
  }
  if (ability.cost.untapSelf === true) {
    // CR 107.4f & CR 302.6: {Q} requires the permanent to be tapped and, if it
    // is a creature, free of summoning sickness unless it has haste.
    if (!object.tapped) return 'this permanent is untapped';
    if (
      isCreatureObject(state, object.oid) &&
      object.summoningSick &&
      !hasKeyword(state, object.oid, 'haste')
    ) {
      return 'a creature with summoning sickness cannot pay {Q}';
    }
  }
  if (ability.cost.snowMana !== undefined) {
    // CR 107.4h: each {S} pip must be paid with mana from a snow source.
    const excluded = ability.cost.tapSelf ? new Set<ObjectId>([oid]) : new Set<ObjectId>();
    let availableSnow = 0;
    for (const candidate of state.battlefield) {
      if (excluded.has(candidate) || controllerOf(state, candidate) !== player) continue;
      const candObj = getObject(state, candidate);
      if (candObj.tapped) continue;
      if (!characteristicsOf(state, candidate).supertypes.includes('snow')) continue;
      if (
        isCreatureObject(state, candidate) &&
        candObj.summoningSick &&
        !hasKeyword(state, candidate, 'haste')
      ) {
        continue;
      }
      const isManaSource =
        hasCardType(state, candidate, 'land') ||
        abilitiesOf(state, candidate).some((a) => a.kind === 'activated' && isManaAbility(a));
      if (isManaSource) availableSnow += 1;
    }
    if (availableSnow < ability.cost.snowMana) {
      return `requires ${String(ability.cost.snowMana)} mana from snow sources`;
    }
  }
  if (ability.cost.payLife !== undefined) {
    if (!canPayLifeOrSacrificeCreatureForCost(state)) {
      return "players can't pay life to activate abilities";
    }
    if (playerOf(state, player).life < ability.cost.payLife) {
      return `you cannot pay ${String(ability.cost.payLife)} life`;
    }
  }
  if (
    ability.stationMinCharge !== undefined &&
    counterCount(getObject(state, oid).counters, 'charge') < ability.stationMinCharge
  ) {
    return `this Spacecraft needs at least ${String(ability.stationMinCharge)} charge counters`;
  }
  if (ability.cost.millSelf !== undefined && playerOf(state, player).library.length < ability.cost.millSelf) {
    return `you cannot mill ${String(ability.cost.millSelf)} ${ability.cost.millSelf === 1 ? 'card' : 'cards'} with only ${String(playerOf(state, player).library.length)} in library`;
  }
  if (
    ability.cost.payEnergy !== undefined &&
    (playerOf(state, player).energy ?? 0) < ability.cost.payEnergy
  ) {
    return `you have ${String(playerOf(state, player).energy ?? 0)} energy and need ${String(ability.cost.payEnergy)}`;
  }
  if (
    ability.cost.exileControlledInstantOrSorcerySpell === true &&
    controlledInstantOrSorcerySpells(state, player).length === 0
  ) {
    return 'the cost needs an instant or sorcery spell you control on the stack';
  }
  const sacrifice = sacrificeCostOf(ability);
  if (sacrifice !== undefined) {
    if (sacrifice.kind === 'landSubtypePair') {
      if (sacrificePayments(state, player, oid, ability, 1).items.length === 0) {
        return `the cost needs one ${sacrifice.subtypes[0]} and one ${sacrifice.subtypes[1]} permanent you control`;
      }
    } else {
      const available = sacrificeCandidates(state, player, oid, ability).length;
      if (available < sacrifice.count) {
        return sacrifice.kind === 'other'
          ? `you control ${available} ${sacrifice.subtype} permanents and the cost sacrifices ${sacrifice.count}`
          : `you control ${available} matching permanents and the cost sacrifices ${sacrifice.count}`;
      }
    }
  }
  const tapMatching = ability.cost.tapMatching;
  if (tapMatching !== undefined) {
    const available = tapMatchingCandidates(state, player, oid, ability).length;
    if (available < tapMatching.count) {
      return `you control ${available} untapped matching permanents and the cost taps ${tapMatching.count}`;
    }
  }
  // CR 601.2h: a cost is paid in full or the activation is rewound, and CR
  // 701.8a's "as many as possible" is about an *effect* rather than a cost. So
  // a hand short of the number cannot pay at all — this is the one place the
  // two discards differ in arithmetic, and reading the effect's clamp here
  // would let a player activate for free with an empty hand.
  const discard = ability.cost.discard;
  const discardMatching = ability.cost.discardMatching;
  const discardMvX = ability.cost.discardCardWithManaValueX === true;
  if (discard !== undefined || discardMatching !== undefined || discardMvX) {
    const eligible = discardCandidates(state, player, ability);
    const wanted = discard ?? discardMatching?.count ?? (discardMvX ? 1 : 0);
    const hasPayment =
      discardMatching === undefined || discardPayments(state, player, ability, 1).items.length > 0;
    if (eligible.length < wanted || !hasPayment) {
      if (discardMatching !== undefined) {
        return 'the cost discards two nonland cards with the same name and you hold no eligible pair';
      }
      return ability.cost.discardFilter === undefined
        ? `the cost discards ${String(wanted)} and you hold ${String(eligible.length)}`
        : `the cost discards ${String(wanted)} matching cards and you hold ${String(eligible.length)} eligible cards`;
    }
  }
  if (ability.cost.exileCreatureFromGraveyardAndPayManaCost === true) {
    if (graveyardExileCandidates(state, player, oid, ability).length === 0) {
      return 'no creature card in your graveyard whose mana cost you can pay';
    }
    return null;
  }
  const exileFromGraveyard = ability.cost.exileFromGraveyard;
  if (exileFromGraveyard !== undefined) {
    const eligible = graveyardExileCandidates(state, player, oid, ability);
    // An X-sized exile is satisfiable at X = 0, so it never blocks the activation by itself.
    const wanted = exileFromGraveyard.count === 'chosenX' ? 0 : exileFromGraveyard.count;
    if (eligible.length < wanted) {
      return exileFromGraveyard.filter === undefined
        ? `the cost exiles ${String(wanted)} cards from your graveyard and it holds ${String(eligible.length)}`
        : `the cost exiles ${String(wanted)} matching cards from your graveyard and it holds ${String(eligible.length)} eligible cards`;
    }
  }
  // An `{X}` in the cost is priced at zero here, and that is the whole question
  // this function asks: X = 0 is always announceable (CR 107.3f puts no floor on
  // it), so a player who cannot pay the cost with X = 0 cannot activate at any X
  // at all, and one who can is offered the range by `activationXOptions`.
  // `resolveX` is written out rather than left implicit because `canPay` reads
  // `generic` and the colored pips and would silently treat `{X}{G}{G}` as
  // `{G}{G}` either way — the call says which reading is intended.
  const altEquip = ability.attach?.alternateEquip;
  if (
    ability.costReduction?.ifTargetsColorlessCreature !== true &&
    ability.costReduction?.ifTargetsTwoCreaturesYouControl !== true &&
    !canPay(
      state,
      player,
      effectiveActivationManaCost(state, player, oid, ability, 0),
      ability.cost.tapSelf ? [oid] : [],
    ) &&
    (altEquip === undefined || !canPay(state, player, altEquip.cost, ability.cost.tapSelf ? [oid] : []))
  ) {
    return 'cannot pay the mana cost';
  }
  return null;
}

/**
 * The permanents a chosen sacrifice cost could eat right now.
 *
 * CR 701.17a: a player may sacrifice a permanent they control, and nothing
 * else. The subtype is read through `hasSubtype`, which is layer-aware, so a
 * Key that a CR 613 layer-4 effect turned into a Wall stops paying for Chests
 * while it is one. `source` is excluded because the field is named for what it
 * is: `sacrificeSelf` is the source's own payment and this is everything else,
 * and letting a Chest count itself as a Key would let a one-Key cost be paid
 * with no Key at all.
 */
type SacrificeCost =
  | {
      readonly kind: 'other';
      readonly count: number;
      readonly subtype: string;
    }
  | {
      readonly kind: 'matching';
      readonly count: number;
      readonly filter: NonNullable<ActivatedAbility['cost']['sacrificeMatching']>['filter'];
      readonly excludeSource?: true;
    }
  | {
      readonly kind: 'landSubtypePair';
      readonly count: 2;
      readonly subtypes: readonly [string, string];
    };

/** The one chosen-permanent sacrifice predicate a validated ability carries. */
function sacrificeCostOf(ability: ActivatedAbility): SacrificeCost | undefined {
  if (ability.cost.sacrificeLandSubtypePair !== undefined) {
    return { kind: 'landSubtypePair', count: 2, subtypes: ability.cost.sacrificeLandSubtypePair };
  }
  if (ability.cost.sacrificeMatching !== undefined) {
    const { excludeSource, ...matching } = ability.cost.sacrificeMatching;
    return { kind: 'matching', ...matching, ...(excludeSource === true ? { excludeSource: true } : {}) };
  }
  if (ability.cost.sacrificeOther !== undefined) {
    return { kind: 'other', ...ability.cost.sacrificeOther };
  }
  return undefined;
}

function sacrificeCandidates(
  state: GameState,
  player: PlayerId,
  source: ObjectId,
  ability: ActivatedAbility,
): readonly ObjectId[] {
  const sacrifice = sacrificeCostOf(ability);
  if (sacrifice === undefined) return [];
  return sacrifice.kind === 'other'
    ? state.battlefield.filter(
        (oid) =>
          oid !== source && controllerOf(state, oid) === player && hasSubtype(state, oid, sacrifice.subtype),
      )
    : sacrifice.kind === 'matching'
      ? matchingPermanentCandidates(state, player, sacrifice).filter(
          (oid) => sacrifice.excludeSource !== true || oid !== source,
        )
      : state.battlefield.filter(
          (oid) =>
            controllerOf(state, oid) === player &&
            sacrifice.subtypes.some((subtype) => hasSubtype(state, oid, subtype)),
        );
}

type MatchingPermanentCost = NonNullable<ActivatedAbility['cost']['sacrificeMatching']>;

/** Current-characteristic controlled candidates shared by sacrifice and tap cohorts. */
function matchingPermanentCandidates(
  state: GameState,
  player: PlayerId,
  cost: MatchingPermanentCost,
): readonly ObjectId[] {
  return state.battlefield.filter(
    (oid) =>
      controllerOf(state, oid) === player &&
      (cost.nontoken !== true || lookupObject(state.objects, oid)?.token === false) &&
      (cost.named === undefined || nameOf(state, oid) === cost.named) &&
      satisfiesTargetFilter(state, oid, cost.filter),
  );
}

function tapXMatchingCandidates(
  state: GameState,
  player: PlayerId,
  source: ObjectId,
  ability: ActivatedAbility,
): readonly ObjectId[] {
  const cost = ability.cost.tapXMatching;
  if (cost === undefined) return [];
  return state.battlefield.filter(
    (oid) =>
      controllerOf(state, oid) === player &&
      (!ability.cost.tapSelf || oid !== source) &&
      !getObject(state, oid).tapped &&
      satisfiesTargetFilter(state, oid, cost.filter),
  );
}

function sacrificeXMatchingCandidates(
  state: GameState,
  player: PlayerId,
  source: ObjectId,
  ability: ActivatedAbility,
): readonly ObjectId[] {
  const cost = ability.cost.sacrificeXMatching;
  if (cost === undefined) return [];
  return state.battlefield.filter(
    (oid) =>
      controllerOf(state, oid) === player &&
      (cost.excludeSource !== true || oid !== source) &&
      satisfiesTargetFilter(state, oid, cost.filter),
  );
}

function tapMatchingCandidates(
  state: GameState,
  player: PlayerId,
  source: ObjectId,
  ability: ActivatedAbility,
): readonly ObjectId[] {
  const cost = ability.cost.tapMatching;
  if (cost === undefined) return [];
  return matchingPermanentCandidates(state, player, cost).filter(
    (oid) =>
      ((!ability.cost.tapSelf && cost.excludeSource !== true) || oid !== source) &&
      !getObject(state, oid).tapped,
  );
}

/** The set rules common to every chosen-permanent activation payment. */
function validateDistinctChosenPermanents(
  offered: readonly ObjectId[],
  eligible: ReadonlySet<ObjectId>,
  invalid: (oid: ObjectId) => string,
): string | null {
  const seen = new Set<ObjectId>();
  for (const oid of offered) {
    if (seen.has(oid)) return `${oid} was offered twice`;
    seen.add(oid);
    if (!eligible.has(oid)) return invalid(oid);
  }
  return null;
}

/**
 * Whether the permanents an agent offered are the ones the cost asks for.
 *
 * Three rules, and each one is a way an offer can be wrong that the count alone
 * would miss: too few (or too many) named, the same permanent named twice to
 * make up the count, and a permanent that qualifies for everything except being
 * yours. The last is the one a hand-built action reaches most easily, because
 * an opponent's Key looks exactly like your own from everywhere but here.
 */
function validateSacrifices(
  state: GameState,
  player: PlayerId,
  source: ObjectId,
  ability: ActivatedAbility,
  offered: readonly ObjectId[],
  x?: number,
): string | null {
  if (ability.cost.sacrificeXMatching !== undefined) {
    const wanted = x ?? 0;
    if (offered.length !== wanted) {
      return `the cost sacrifices ${String(wanted)} matching permanents, and ${String(offered.length)} was offered`;
    }
    const eligible = new Set(sacrificeXMatchingCandidates(state, player, source, ability));
    return validateDistinctChosenPermanents(
      offered,
      eligible,
      (oid) => `${oid} does not match a permanent you control permitted by this sacrifice cost`,
    );
  }
  const sacrifice = sacrificeCostOf(ability);
  const wanted = sacrifice?.count ?? 0;
  if (offered.length !== wanted) {
    if (sacrifice === undefined) return `this ability sacrifices nothing, and ${offered.length} was offered`;
    return sacrifice.kind === 'other'
      ? `the cost sacrifices ${wanted} ${sacrifice.subtype} permanents, and ${offered.length} was offered`
      : sacrifice.kind === 'matching'
        ? `the cost sacrifices ${wanted} matching permanents, and ${offered.length} was offered`
        : `the cost sacrifices one ${sacrifice.subtypes[0]} and one ${sacrifice.subtypes[1]}, and ${offered.length} was offered`;
  }
  if (sacrifice === undefined) return null;
  if (sacrifice.kind === 'landSubtypePair') {
    const distinct = validateDistinctChosenPermanents(
      offered,
      new Set(sacrificeCandidates(state, player, source, ability)),
      (oid) => `${oid} is not a ${sacrifice.subtypes[0]} or ${sacrifice.subtypes[1]} permanent you control`,
    );
    if (distinct !== null) return distinct;
    const [first, second] = offered;
    if (first === undefined || second === undefined) return 'the land-subtype pair is incomplete';
    const direct =
      hasSubtype(state, first, sacrifice.subtypes[0]) && hasSubtype(state, second, sacrifice.subtypes[1]);
    const reversed =
      hasSubtype(state, first, sacrifice.subtypes[1]) && hasSubtype(state, second, sacrifice.subtypes[0]);
    return direct || reversed
      ? null
      : `the cost needs one ${sacrifice.subtypes[0]} and one ${sacrifice.subtypes[1]}`;
  }
  const eligible = new Set(sacrificeCandidates(state, player, source, ability));
  return validateDistinctChosenPermanents(offered, eligible, (oid) =>
    sacrifice.kind === 'other'
      ? `${oid} is not a ${sacrifice.subtype} permanent you control`
      : `${oid} does not match a permanent you control permitted by this sacrifice cost`,
  );
}

function validateTapMatching(
  state: GameState,
  player: PlayerId,
  source: ObjectId,
  ability: ActivatedAbility,
  offered: readonly ObjectId[] | undefined,
  x?: number,
): string | null {
  if (ability.cost.tapXMatching !== undefined) {
    const wanted = x ?? 0;
    const list = offered ?? [];
    if (list.length !== wanted) {
      return `the cost taps ${String(wanted)} matching permanents, and ${String(list.length)} were offered`;
    }
    const eligible = new Set(tapXMatchingCandidates(state, player, source, ability));
    return validateDistinctChosenPermanents(
      list,
      eligible,
      (oid) => `${oid} is not an untapped matching permanent you control permitted by this tap cost`,
    );
  }
  const cost = ability.cost.tapMatching;
  if (cost === undefined) {
    return offered === undefined ? null : 'this ability has no matching tap cost, and a tap list was offered';
  }
  if (offered === undefined) return `the cost taps ${cost.count} matching permanents, and none were offered`;
  if (offered.length !== cost.count) {
    return `the cost taps ${cost.count} matching permanents, and ${offered.length} were offered`;
  }
  const eligible = new Set(tapMatchingCandidates(state, player, source, ability));
  return validateDistinctChosenPermanents(
    offered,
    eligible,
    (oid) => `${oid} is not an untapped matching permanent you control permitted by this tap cost`,
  );
}

/**
 * Whether the cards an agent offered pay this ability's `cost.discard`.
 *
 * `validateSacrifices` for a hidden zone, with the same three refusals — wrong
 * count, one card named twice, a card that is not the payer's to spend — and
 * one difference in how the last is judged. A sacrifice is checked against a
 * derived candidate list because a permanent can stop qualifying while staying
 * on the battlefield (a layer-4 effect changes its subtype); a hand card
 * qualifies by being in the hand and nothing else, so the check reads the zone
 * directly. `activationBlocker` has already refused a hand too small to pay,
 * so a wrong count here is an agent that built its own action.
 *
 * The offered list is not ordered against the hand the way a partial selection
 * is. This is a cost, paid whole at CR 601.2h and never asked one card at a
 * time, so there is no prefix for two orders of the same three cards to
 * disagree about — `oneAbilityOptions` enumerates each payment once, in
 * `combinations` order, and that is the only order a recording can hold.
 */
function validateDiscards(
  state: GameState,
  player: PlayerId,
  ability: ActivatedAbility,
  offered: readonly ObjectId[],
  x?: number,
): string | null {
  const matching = ability.cost.discardMatching;
  const wanted =
    ability.cost.discardRandom === true
      ? 0
      : ability.cost.discardX === true
        ? (x ?? 0)
        : (ability.cost.discard ??
          matching?.count ??
          (ability.cost.discardCardWithManaValueX === true ? 1 : 0));
  if (offered.length !== wanted) {
    if (
      (ability.cost.discard === undefined || ability.cost.discardRandom === true) &&
      matching === undefined &&
      ability.cost.discardCardWithManaValueX !== true &&
      ability.cost.discardX !== true
    ) {
      return `this ability discards nothing, and ${offered.length} was offered`;
    }
    return `the cost discards ${wanted} cards, and ${offered.length} was offered`;
  }
  const hand = new Set(playerOf(state, player).hand);
  const eligible = new Set(discardCandidates(state, player, ability));
  const seen = new Set<ObjectId>();
  for (const oid of offered) {
    if (seen.has(oid)) return `${oid} was offered twice`;
    seen.add(oid);
    if (!hand.has(oid)) return `${oid} is not in your hand`;
    if (!eligible.has(oid)) return `${oid} does not match the discard filter`;
  }
  if (matching !== undefined) {
    const names = offered.map((oid) => getObject(state, oid).card.name);
    if (new Set(names).size !== 1) return 'the discarded cards do not have the same name';
  }
  return null;
}

function validateExileFromGraveyard(
  state: GameState,
  player: PlayerId,
  sourceOid: ObjectId,
  ability: ActivatedAbility,
  offered: readonly ObjectId[] | undefined,
  x: number | undefined,
): string | null {
  if (ability.cost.exileCreatureFromGraveyardAndPayManaCost === true) {
    if (offered === undefined || offered.length !== 1) {
      return 'the cost exiles one creature card from your graveyard and pays its mana cost';
    }
    const eligible = new Set(graveyardExileCandidates(state, player, sourceOid, ability));
    return eligible.has(offered[0]!)
      ? null
      : `${offered[0]!} is not a creature card in your graveyard whose mana cost you can pay`;
  }
  const exile = ability.cost.exileFromGraveyard;
  if (exile === undefined) {
    return offered === undefined
      ? null
      : `this ability exiles nothing from your graveyard, and ${String(offered.length)} was offered`;
  }
  // CR 107.3f: an X-sized exile is the same X announced for the ability's mana.
  const wanted = exile.count === 'chosenX' ? (x ?? 0) : exile.count;
  if (offered === undefined) {
    return `the cost exiles ${String(wanted)} cards from your graveyard, and none was offered`;
  }
  if (offered.length !== wanted) {
    return `the cost exiles ${String(wanted)} cards from your graveyard, and ${String(offered.length)} was offered`;
  }
  const graveyard = new Set(playerOf(state, player).graveyard);
  const eligible = new Set(graveyardExileCandidates(state, player, sourceOid, ability));
  const seen = new Set<ObjectId>();
  for (const oid of offered) {
    if (seen.has(oid)) return `${oid} was offered twice`;
    seen.add(oid);
    if (!graveyard.has(oid)) return `${oid} is not in your graveyard`;
    if (!eligible.has(oid)) return `${oid} does not match the exile-from-graveyard filter`;
  }
  return null;
}

/**
 * Every activation this player could pay for right now, with every legal target
 * tuple.
 *
 * `castOptions` with three substitutions: the source list is the permanents
 * this player controls rather than their hand, the cost check is the ability's
 * rather than the card's, and the target spaces come from the ability's effect
 * list. Everything else — `cartesian`, `honoursDistinctSlots`, the `complete`
 * flag — is the same code a cast already runs through, which is what makes a
 * new action type reach the play surface as a button with no UI change.
 *
 * Activations multiply the option list at *every* priority window rather than
 * only on this player's own turn, which is the enumeration-growth risk the
 * design named. The cap is honored and reported the same way a cast's is, so
 * truncation shows up as `Decision.complete` going false rather than as options
 * quietly disappearing.
 */
function activationOptions(state: GameState, player: PlayerId, cap: number): Enumerated<Action> {
  const options: Action[] = [];
  let complete = true;
  const anyPlayerSources = state.battlefield.filter(
    (oid) =>
      controllerOf(state, oid) !== player &&
      abilitiesOf(state, oid).some((a) => a.kind === 'activated' && a.anyPlayerMayActivate === true),
  );
  const sources = [
    ...controlledBy(state, player),
    ...new Set([
      ...anyPlayerSources,
      ...state.battlefield.filter(
        (oid) =>
          controllerOf(state, oid) !== player &&
          abilitiesOf(state, oid).some((a) => a.kind === 'activated' && a.onlyOpponentsMayActivate === true),
      ),
    ]),
    ...playerOf(state, player).graveyard,
    ...playerOf(state, player).hand,
  ];
  for (const oid of sources) {
    const abilities = abilitiesOf(state, oid);
    for (const [abilityIndex, ability] of abilities.entries()) {
      if (ability.kind !== 'activated') continue;
      // CR 605.3a: a mana ability does not use the stack, so it is never an
      // `activateAbility`. `manaAbilityOptions` offers it instead, once per
      // color it can make. Without this line the same printed ability would be
      // offered twice under two action types, and the `activateAbility` copy
      // would push it onto the stack.
      if (isManaAbility(ability)) continue;
      if (activationBlocker(state, player, oid, ability, abilityIndex) !== null) continue;
      const enumerated = oneAbilityOptions(state, player, oid, abilityIndex, ability, cap);
      if (!enumerated.complete) complete = false;
      options.push(...enumerated.items);
    }
  }
  return { items: options, complete };
}

/**
 * The X values worth offering for one activation, or the single `undefined`
 * slot an ability with no `{X}` carries — `xOptionsFor`'s shape and its
 * argument, for an ability rather than a spell, so `oneAbilityOptions` loops
 * over one list either way instead of branching its body on `hasX`.
 *
 * The search is `maxPayableX`'s and deliberately not a call to it. Two things
 * differ, and both would be wrong the other way round. It resolves X with
 * `resolveX` alone rather than through `effectiveManaCost`, because a CR 601.2f
 * cost reduction is written about *spells* and an activated ability is not one
 * (CR 602.2a) — `cost.ts`'s own docblock says this seam is spell costs only, and
 * routing an activation through it would offer an X the reducer then refuses to
 * charge for. And it passes the tap-self exclusion every other activation cost
 * check in this file passes, because a source paying its own `{T}` cannot also
 * tap for the mana; `availableMana` is still a fair ceiling for the countdown,
 * since excluding a source can only lower what is payable.
 *
 * `MAX_CHOSEN_X` narrows before `cap` does and never marks the result
 * incomplete, for the reason `xOptionsFor` gives at length: an X above it is a
 * value `validateActivation` refuses, not one this function ran out of room for.
 */
function activationXOptions(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  ability: ActivatedAbility,
  cap: number,
): Enumerated<number | undefined> {
  if (ability.cost.discardCardWithManaValueX === true) {
    const mvs = [
      ...new Set(
        playerOf(state, player).hand.map((cardOid) => cardManaValue(getObject(state, cardOid).card)),
      ),
    ].sort((a, b) => a - b);
    return { items: mvs.slice(0, cap), complete: mvs.length <= cap };
  }
  const variableLoyalty = ability.loyaltyCost !== undefined && isVariableLoyaltyCost(ability.loyaltyCost);
  const removeOneOrMore = ability.cost.removeOneOrMoreCounters;
  const removeXCounters = ability.cost.removeXCountersFromControlledCreatures;
  const tapX = ability.cost.tapXMatching;
  const sacrificeX = ability.cost.sacrificeXMatching;
  const discardX = ability.cost.discardX === true;
  if (
    !ability.cost.mana.hasX &&
    !variableLoyalty &&
    removeOneOrMore === undefined &&
    removeXCounters === undefined &&
    tapX === undefined &&
    sacrificeX === undefined &&
    !discardX
  ) {
    return { items: [undefined], complete: true };
  }
  const excluded = ability.cost.tapSelf ? [oid] : [];
  const min = removeOneOrMore !== undefined ? 1 : 0;
  let max = MAX_CHOSEN_X;
  if (tapX !== undefined) {
    max = Math.min(max, tapXMatchingCandidates(state, player, oid, ability).length);
  }
  if (sacrificeX !== undefined) {
    max = Math.min(max, sacrificeXMatchingCandidates(state, player, oid, ability).length);
  }
  if (discardX) {
    max = Math.min(max, playerOf(state, player).hand.length);
  }
  if (removeXCounters !== undefined) {
    const totalCounters = state.battlefield.reduce((sum, candidate) => {
      if (controllerOf(state, candidate) !== player || !hasCardType(state, candidate, 'creature')) {
        return sum;
      }
      return sum + counterCount(getObject(state, candidate).counters, removeXCounters);
    }, 0);
    max = Math.min(max, totalCounters);
  }
  if (ability.cost.mana.hasX) {
    const ceiling = availableMana(state, player);
    const lifeChoices = phyrexianLifeChoicesFor(state, player, ability.cost.mana, ability.cost.payLife ?? 0);
    let maxPayable: number | null = null;
    for (let x = ceiling; x >= min; x -= 1) {
      const resolved = effectiveActivationManaCost(state, player, oid, ability, x);
      const payable = lifeChoices.some((lifePaid) => {
        const settled = settlePhyrexian(resolved, lifePaid ?? []);
        return settled !== null && canPay(state, player, settled, excluded);
      });
      if (payable) {
        maxPayable = x;
        break;
      }
    }
    if (maxPayable === null) return { items: [], complete: true };
    max = Math.min(max, maxPayable);
  }
  // An X-sized graveyard exile cannot announce more X than there are cards to exile.
  if (ability.cost.exileFromGraveyard?.count === 'chosenX') {
    max = Math.min(max, graveyardExileCandidates(state, player, oid, ability).length);
  }
  if (variableLoyalty) {
    max = Math.min(max, counterCount(getObject(state, oid).counters, 'loyalty'));
  }
  if (removeOneOrMore !== undefined) {
    const availableCounters =
      removeOneOrMore.from === 'self'
        ? counterCount(getObject(state, oid).counters, removeOneOrMore.counter)
        : state.battlefield.reduce((sum, cOid) => {
            if (controllerOf(state, cOid) !== player || !isCreatureObject(state, cOid)) return sum;
            return sum + counterCount(getObject(state, cOid).counters, removeOneOrMore.counter);
          }, 0);
    max = Math.min(max, availableCounters);
  }
  if (max < min) return { items: [], complete: true };
  const count = max - min + 1;
  const boundedCount = Math.min(count, cap);
  return {
    items: Array.from({ length: boundedCount }, (_, index) => min + index),
    complete: boundedCount === count,
  };
}

/**
 * Every activation of one current ability: every target tuple against every
 * legal payment plan.
 *
 * The cap bounds what this returns, not what any one dimension returns on its
 * own. A cast's cap bounds one card's whole option list, and an activation now
 * has several dimensions that multiply — C(20,2) payments against three targets
 * is 570 actions out of two enumerations that each stopped well inside 512 — so
 * capping them separately and multiplying would hand the agent a list longer
 * than the number the decision reports as its bound, with `complete` still true.
 * That is the failure the cap exists to make impossible: options are either all
 * there, or the decision says they are not.
 */
function oneAbilityOptions(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  abilityIndex: number,
  ability: ActivatedAbility,
  cap: number,
): Enumerated<Action> {
  const targetDependentCost =
    ability.costReduction?.ifTargetsColorlessCreature === true ||
    ability.costReduction?.ifTargetsTwoCreaturesYouControl === true;
  const sharedPayments = targetDependentCost ? null : activationPayments(state, player, oid, ability, cap);
  const options: Action[] = [];
  let complete = sharedPayments?.complete ?? true;
  const modes = ability.modes === undefined ? [undefined] : ability.modes.map((_mode, index) => index);
  for (const mode of modes) {
    const effects = effectsForActivatedAbility(ability, mode ?? null);
    const plural = hasPluralTargets(effects);
    const minimum = plural ? minimumPluralChoice(state, effects, player, oid) : null;
    if (plural && minimum === null) continue;
    const targetsDependOnX =
      ability.cost.removeOneOrMoreCounters !== undefined ||
      ability.cost.removeXCountersFromControlledCreatures !== undefined ||
      ability.cost.tapXMatching !== undefined ||
      ability.cost.sacrificeXMatching !== undefined ||
      ability.cost.mana.hasX;
    if (targetsDependOnX && ability.cost.exileControlledInstantOrSorcerySpell !== true) {
      const payments = sharedPayments ?? activationPayments(state, player, oid, ability, cap);
      if (!payments.complete) complete = false;
      for (const payment of payments.items) {
        const combos = cartesian(
          targetChoicesForActivation(state, ability, player, oid, mode ?? null, payment.x ?? null),
          cap,
        );
        if (!combos.complete) complete = false;
        for (const targets of combos.items) {
          if (!honoursDistinctSlots(effects, targets)) continue;
          if (options.length >= cap) return { items: options, complete: false };
          options.push(
            buildActivationAction(player, oid, abilityIndex, targets, payment.sacrifices, {
              taps:
                ability.cost.tapMatching === undefined && ability.cost.tapXMatching === undefined
                  ? undefined
                  : payment.taps,
              discards:
                (ability.cost.discard === undefined || ability.cost.discardRandom === true) &&
                ability.cost.discardMatching === undefined &&
                ability.cost.discardX !== true
                  ? undefined
                  : payment.discards,
              exiledFromGraveyard:
                ability.cost.exileFromGraveyard === undefined ? undefined : payment.exiledFromGraveyard,
              x: payment.x,
              lifePaid: payment.lifePaid,
              mode,
            }),
          );
        }
      }
      continue;
    }
    const combos =
      ability.cost.exileControlledInstantOrSorcerySpell === true
        ? {
            items: controlledInstantOrSorcerySpells(state, player).map((spell): readonly Target[] => [
              { kind: 'spell', oid: spell },
            ]),
            complete: true,
          }
        : cartesian(targetChoicesForActivation(state, ability, player, oid, mode ?? null), cap);
    if (!combos.complete) complete = false;
    for (const targets of combos.items) {
      // Each slot was enumerated independently, so reject repeated targets for
      // effect positions that declare themselves distinct.
      if (!honoursDistinctSlots(effects, targets)) continue;
      if (ability.attach?.alternateEquip !== undefined) {
        const targetCost = effectiveActivationManaCost(state, player, oid, ability, 0, targets);
        if (!canPay(state, player, targetCost, ability.cost.tapSelf ? [oid] : [])) continue;
        if (options.length >= cap) return { items: options, complete: false };
        options.push(
          buildActivationAction(player, oid, abilityIndex, targets, [], {
            taps: undefined,
            discards: undefined,
            exiledFromGraveyard: undefined,
            x: undefined,
            lifePaid: undefined,
            mode,
          }),
        );
        continue;
      }
      const payments = sharedPayments ?? activationPayments(state, player, oid, ability, cap, targets);
      if (!payments.complete) complete = false;
      for (const payment of payments.items) {
        if (options.length >= cap) return { items: options, complete: false };
        options.push(
          buildActivationAction(player, oid, abilityIndex, targets, payment.sacrifices, {
            taps: ability.cost.tapMatching === undefined ? undefined : payment.taps,
            discards:
              (ability.cost.discard === undefined || ability.cost.discardRandom === true) &&
              ability.cost.discardMatching === undefined &&
              ability.cost.discardX !== true
                ? undefined
                : payment.discards,
            exiledFromGraveyard:
              ability.cost.exileFromGraveyard === undefined &&
              ability.cost.exileCreatureFromGraveyardAndPayManaCost !== true
                ? undefined
                : payment.exiledFromGraveyard,
            x: payment.x,
            lifePaid: payment.lifePaid,
            mode,
          }),
        );
      }
    }
  }
  return { items: options, complete };
}

interface ActivationPayment {
  readonly sacrifices: readonly ObjectId[];
  readonly taps: readonly ObjectId[];
  readonly discards: readonly ObjectId[];
  readonly exiledFromGraveyard: readonly ObjectId[];
  readonly x: number | undefined;
  readonly lifePaid: readonly Color[] | undefined;
}

/** The payable product of every chosen activation-cost dimension. */
function activationPayments(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  ability: ActivatedAbility,
  cap: number,
  targets?: readonly (Target | null)[],
): Enumerated<ActivationPayment> {
  const sacrifices = sacrificePayments(state, player, oid, ability, cap);
  const taps = matchingTapPayments(state, player, oid, ability, cap);
  const discards = discardPayments(state, player, ability, cap);
  const xValues = activationXOptions(state, player, oid, ability, cap);
  const lifeChoices = phyrexianLifeChoicesFor(state, player, ability.cost.mana, ability.cost.payLife ?? 0);
  let exiledComplete = true;
  const exiledByX = new Map<number | undefined, readonly (readonly ObjectId[])[]>();
  let tapXComplete = true;
  const tapsByX = new Map<number | undefined, readonly (readonly ObjectId[])[]>();
  let sacXComplete = true;
  const sacsByX = new Map<number | undefined, readonly (readonly ObjectId[])[]>();
  let discardXComplete = true;
  const discardsByX = new Map<number | undefined, readonly (readonly ObjectId[])[]>();
  const tapXCands =
    ability.cost.tapXMatching !== undefined ? tapXMatchingCandidates(state, player, oid, ability) : [];
  const sacXCands =
    ability.cost.sacrificeXMatching !== undefined
      ? sacrificeXMatchingCandidates(state, player, oid, ability)
      : [];
  const handForDiscardX = ability.cost.discardX === true ? playerOf(state, player).hand : [];
  for (const x of xValues.items) {
    const found = graveyardExilePayments(state, player, oid, ability, cap, x);
    exiledComplete &&= found.complete;
    exiledByX.set(x, found.items);
    if (ability.cost.tapXMatching !== undefined) {
      const foundTaps = combinations(tapXCands, x ?? 0, cap);
      tapXComplete &&= foundTaps.complete;
      tapsByX.set(x, foundTaps.items);
    }
    if (ability.cost.sacrificeXMatching !== undefined) {
      const foundSacs = combinations(sacXCands, x ?? 0, cap);
      sacXComplete &&= foundSacs.complete;
      sacsByX.set(x, foundSacs.items);
    }
    if (ability.cost.discardX === true) {
      const foundDiscards = combinations(handForDiscardX, x ?? 0, cap);
      discardXComplete &&= foundDiscards.complete;
      discardsByX.set(x, foundDiscards.items);
    }
  }
  const items: ActivationPayment[] = [];
  for (const x of xValues.items) {
    const sacList = ability.cost.sacrificeXMatching !== undefined ? (sacsByX.get(x) ?? []) : sacrifices.items;
    const tapList = ability.cost.tapXMatching !== undefined ? (tapsByX.get(x) ?? []) : taps.items;
    const discardList = ability.cost.discardX === true ? (discardsByX.get(x) ?? []) : discards.items;
    for (const sacrifice of sacList) {
      for (const tap of tapList) {
        for (const discard of discardList) {
          if (
            ability.cost.discardCardWithManaValueX === true &&
            (discard.length !== 1 || cardManaValue(getObject(state, discard[0]!).card) !== x)
          ) {
            continue;
          }
          for (const exiledFromGraveyard of exiledByX.get(x) ?? []) {
            const excluded = [...(ability.cost.tapSelf ? [oid] : []), ...tap];
            const reductionTargets =
              ability.costReduction?.ifTargetsTwoCreaturesYouControl === true &&
              shouldStagePluralTargets(effectsForActivatedAbility(ability, null), undefined, undefined)
                ? controlledBy(state, player)
                    .filter((c) => isCreatureObject(state, c) && canBeTargetedBy(state, c, oid, player))
                    .slice(0, 2)
                    .map((c): Target => ({ kind: 'permanent', oid: c }))
                : targets;
            const resolved = effectiveActivationManaCost(
              state,
              player,
              oid,
              ability,
              x ?? 0,
              reductionTargets,
            );
            for (const lifePaid of lifeChoices) {
              const settled = settlePhyrexian(resolved, lifePaid ?? []);
              if (settled === null || !canPay(state, player, settled, excluded)) continue;
              if (items.length >= cap) return { items, complete: false };
              items.push({
                sacrifices: sacrifice,
                taps: tap,
                discards: discard,
                exiledFromGraveyard,
                x,
                lifePaid,
              });
            }
          }
        }
      }
    }
  }
  return {
    items,
    complete:
      sacrifices.complete &&
      taps.complete &&
      discards.complete &&
      exiledComplete &&
      tapXComplete &&
      sacXComplete &&
      discardXComplete &&
      xValues.complete,
  };
}

/**
 * Builds one `activateAbility` action.
 *
 * `buildCastAction` one card type out, and it exists for the same reason that
 * one does: `taps`, `discards`, and `x` are independently optional and
 * `exactOptionalPropertyTypes` forbids writing `undefined` into any slot, so
 * each is folded in through a conditional spread that omits the key.
 *
 * All three slots arrive as "present or `undefined`" and the caller decides which.
 * A discard is `undefined` when the printed cost names none rather than when the
 * chosen list is empty, because an ability with no discard cost has never
 * carried the key at all and every recording made before that cost existed
 * holds the keyless spelling. `x` needs no such rule: `activationXOptions`
 * yields `undefined` exactly when the cost prints no `{X}`.
 */
function buildActivationAction(
  player: PlayerId,
  oid: ObjectId,
  abilityIndex: number,
  targets: readonly (Target | null)[],
  sacrifices: readonly ObjectId[],
  optional: {
    readonly taps: readonly ObjectId[] | undefined;
    readonly discards: readonly ObjectId[] | undefined;
    readonly exiledFromGraveyard: readonly ObjectId[] | undefined;
    readonly x: number | undefined;
    readonly lifePaid: readonly Color[] | undefined;
    readonly mode: number | undefined;
  },
): Action {
  return {
    type: 'activateAbility',
    player,
    oid,
    abilityIndex,
    targets,
    sacrifices,
    ...(optional.taps !== undefined ? { taps: optional.taps } : {}),
    ...(optional.discards !== undefined ? { discards: optional.discards } : {}),
    ...(optional.exiledFromGraveyard !== undefined
      ? { exiledFromGraveyard: optional.exiledFromGraveyard }
      : {}),
    ...(optional.x !== undefined ? { x: optional.x } : {}),
    ...(optional.lifePaid !== undefined ? { lifePaid: optional.lifePaid } : {}),
    ...(optional.mode !== undefined ? { mode: optional.mode } : {}),
  };
}

/**
 * Every set of permanents that could pay this ability's `sacrificeOther` cost.
 *
 * An ability that names no sacrifice yields one payment, the empty one, rather
 * than none: `activationOptions` multiplies this against the target tuples, and
 * an empty list there would delete every option for every ability written
 * before Chests existed.
 *
 * The `cap` reaching `combinations` is the one that bounds the *work*. The
 * product cap in `oneAbilityOptions` bounds only what is returned, and it runs
 * after this call has already recursed to completion and built an array per
 * C(n,k) set, so dropping this argument would leave every option list identical
 * and build 91,390 arrays to keep 512 of them on a board of forty Keys and one
 * chest that eats four, at every priority window. It changes an
 * answer in exactly one place — a cost that could be paid many ways for an
 * ability with no legal target, where the product yields nothing and this
 * `complete` is the only one left to report — and that board is
 * `chest-and-keys.test.ts`'s "reports the cap that bit on a dimension that
 * produced no options at all".
 */
function sacrificePayments(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  ability: ActivatedAbility,
  cap: number,
): Enumerated<readonly ObjectId[]> {
  const sacrifice = sacrificeCostOf(ability);
  if (sacrifice === undefined) return { items: [[]], complete: true };
  if (sacrifice.kind === 'landSubtypePair') {
    const left = state.battlefield.filter(
      (candidate) =>
        controllerOf(state, candidate) === player && hasSubtype(state, candidate, sacrifice.subtypes[0]),
    );
    const right = state.battlefield.filter(
      (candidate) =>
        controllerOf(state, candidate) === player && hasSubtype(state, candidate, sacrifice.subtypes[1]),
    );
    const items: ObjectId[][] = [];
    const seen = new Set<string>();
    let complete = true;
    for (const first of left) {
      for (const second of right) {
        if (first === second) continue;
        const pair = [first, second].sort();
        const key = pair.join('\0');
        if (seen.has(key)) continue;
        seen.add(key);
        if (items.length >= cap) {
          complete = false;
          continue;
        }
        items.push(pair);
      }
    }
    return { items, complete };
  }
  const candidates = sacrificeCandidates(state, player, oid, ability);
  return combinations(candidates, sacrifice.count, cap);
}

function matchingTapPayments(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  ability: ActivatedAbility,
  cap: number,
): Enumerated<readonly ObjectId[]> {
  const cost = ability.cost.tapMatching;
  if (cost === undefined) return { items: [[]], complete: true };
  return combinations(tapMatchingCandidates(state, player, oid, ability), cost.count, cap);
}

/**
 * Every set of cards that could pay this ability's `cost.discard`.
 *
 * `sacrificePayments` over the hand, and it is the *third* multiplied
 * dimension, so the cap argument matters here for the reason that one spells
 * out at length: `combinations` recurses to completion and builds an array per
 * C(n,k) set before the product cap in `oneAbilityOptions` throws most of them
 * away. A seven-card hand paying two is 21 sets, which is nothing; the bound is
 * carried anyway because the cost is a printed number and a hand is not.
 *
 * The hand is read whole rather than filtered. Every card in a hand is a legal
 * discard — CR 701.8a names no restriction, and the DSL's cost carries a count
 * and no filter — so there is no candidate predicate to agree with, which is
 * why `validateDiscards` checks the zone directly instead of calling back here.
 */
function discardPayments(
  state: GameState,
  player: PlayerId,
  ability: ActivatedAbility,
  cap: number,
): Enumerated<readonly ObjectId[]> {
  const matching = ability.cost.discardMatching;
  const discard =
    ability.cost.discardRandom === true
      ? undefined
      : (ability.cost.discard ??
        matching?.count ??
        (ability.cost.discardCardWithManaValueX === true ? 1 : undefined));
  if (discard === undefined) return { items: [[]], complete: true };
  const candidates = discardCandidates(state, player, ability);
  if (matching === undefined) return combinations(candidates, discard, cap);

  // Group before applying the cap. Filtering the first `cap` combinations
  // afterwards can discard every returned cross-name pair even when a legal
  // pair occurs later in hand order, making legality depend on hand order.
  const byName = new Map<string, ObjectId[]>();
  for (const oid of candidates) {
    const name = getObject(state, oid).card.name;
    const group = byName.get(name);
    if (group === undefined) byName.set(name, [oid]);
    else group.push(oid);
  }
  const items: Array<readonly ObjectId[]> = [];
  for (const group of byName.values()) {
    if (group.length < discard) continue;
    if (items.length >= cap) return { items, complete: false };
    const payments = combinations(group, discard, cap - items.length);
    items.push(...payments.items);
    if (!payments.complete) return { items, complete: false };
  }
  return { items, complete: true };
}

/** Cards in the activator's hand that the printed discard cost permits. */
function discardCandidates(
  state: GameState,
  player: PlayerId,
  ability: ActivatedAbility,
): readonly ObjectId[] {
  const hand = playerOf(state, player).hand;
  if (ability.cost.discardMatching !== undefined) {
    return selectPrintedByCardFilter(state, hand, { excludeCardTypes: ['land'] });
  }
  const filter = ability.cost.discardFilter;
  return filter === undefined ? hand : selectPrintedByCardFilter(state, hand, filter);
}

function graveyardExilePayments(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  ability: ActivatedAbility,
  cap: number,
  x: number | undefined,
): Enumerated<readonly ObjectId[]> {
  if (ability.cost.exileCreatureFromGraveyardAndPayManaCost === true) {
    const candidates = graveyardExileCandidates(state, player, oid, ability);
    return combinations(candidates, 1, cap);
  }
  const exile = ability.cost.exileFromGraveyard;
  if (exile === undefined) return { items: [[]], complete: true };
  const candidates = graveyardExileCandidates(state, player, oid, ability);
  if (exile.count !== 'chosenX') return combinations(candidates, exile.count, cap);
  return identityCombinations(state, candidates, x ?? 0, cap);
}

/**
 * The choices of `size` cards that differ, where two cards of one printed identity are
 * interchangeable (a graveyard card carries no state that tells two copies apart). A choice is a
 * count per identity and the earliest-listed cards of that identity stand for it, which keeps an
 * X-sized exile from enumerating every subset of a long graveyard.
 */
function identityCombinations(
  state: GameState,
  candidates: readonly ObjectId[],
  size: number,
  cap: number,
): Enumerated<readonly ObjectId[]> {
  const groups = new Map<string, ObjectId[]>();
  for (const oid of candidates) {
    const identity = tryObject(state, oid)?.card.id ?? oid;
    groups.set(identity, [...(groups.get(identity) ?? []), oid]);
  }
  const lists = [...groups.values()];
  const items: (readonly ObjectId[])[] = [];
  let complete = true;
  const walk = (group: number, left: number, chosen: readonly ObjectId[]): void => {
    if (!complete) return;
    if (left === 0) {
      if (items.length >= cap) complete = false;
      else items.push(chosen);
      return;
    }
    const list = lists[group];
    if (list === undefined) return;
    for (let take = Math.min(left, list.length); take >= 0; take--) {
      walk(group + 1, left - take, [...chosen, ...list.slice(0, take)]);
    }
  };
  walk(0, size, []);
  return { items, complete };
}

function graveyardExileCandidates(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  ability: ActivatedAbility,
): readonly ObjectId[] {
  if (ability.cost.exileCreatureFromGraveyardAndPayManaCost === true) {
    return playerOf(state, player).graveyard.filter((candidate) => {
      const obj = lookupObject(state.objects, candidate);
      return (
        obj !== undefined &&
        obj.card.kind === 'creature' &&
        canPay(state, player, { ...obj.card.manaCost, hasX: false }, [])
      );
    });
  }
  const exclude = ability.cost.exileFromGraveyard?.excludeSource === true;
  const graveyard = exclude
    ? playerOf(state, player).graveyard.filter((candidate) => candidate !== oid)
    : playerOf(state, player).graveyard;
  const filter = ability.cost.exileFromGraveyard?.filter;
  return filter === undefined ? graveyard : selectPrintedByCardFilter(state, graveyard, filter);
}

/**
 * Why a permanent cannot make mana right now, or `null` when it can.
 *
 * Two sources of mana, one guard. A land's choice is printed as
 * `producesMana` and costs exactly the tap, so its only blocker is being
 * tapped already. Everything else prints an activated mana ability, whose
 * blockers are the ordinary ones every activation answers to — summoning
 * sickness on a `{T}` cost (CR 302.6, waived by haste per CR 702.10c), a mana
 * cost the player cannot pay, a source that left the battlefield. Those
 * questions already have exactly one answer in this file, so this asks
 * `activationBlocker` rather than restating it; a Llanowar Elf that arrived
 * this turn is refused by the same line that refuses a tap ability on it.
 */
function indexedManaAbilities(
  state: GameState,
  oid: ObjectId,
): readonly { readonly ability: ActivatedAbility; readonly index: number }[] {
  return abilitiesOf(state, oid).flatMap((ability, index) =>
    ability.kind === 'activated' && isManaAbility(ability) ? [{ ability, index }] : [],
  );
}

function manaAbilityColors(
  state: GameState,
  player: PlayerId,
  ability: ActivatedAbility,
  sourceOid?: ObjectId,
): readonly ManaColor[] {
  // A fixed bundle has no color choice. Its first pip identifies the single
  // activation in the existing action payload; the reducer adds every pip.
  return ability.effects.flatMap((effect) => {
    if (effect.kind === 'addManaUrzaTron') return ['C'] as const;
    if (effect.kind === 'addManaChosenColorEqualChosenTypeCount') return COLORS;
    if (effect.kind === 'addManaOfChosenColorPerCounter') return COLORS;
    if (effect.kind === 'addManaDifferentColors') return COLORS.slice(0, 1);
    if (effect.kind === 'pareto41bManaAction') {
      return effect.mode === 'faeburrowAddMana' ? COLORS.slice(0, 1) : COLORS;
    }
    if (
      effect.kind === 'addManaBasePlusRemovedCounters' ||
      effect.kind === 'addManaEqualSacrificedArtifactMv'
    ) {
      return [effect.color] as const;
    }
    if (effect.kind === 'addManaConditional') {
      if (effect.landCouldProduce === true) {
        return resolveManaProduces(
          state,
          player,
          { kind: 'landCouldProduce', controller: 'you', includeColorless: true },
          new Set(),
          sourceOid,
        );
      }
      return [...new Set([...effect.baseProduces, ...effect.bonusProduces])];
    }
    if (effect.kind === 'addManaWithSpendRule') {
      if (effect.landCouldProduceBasic === true) {
        return resolveManaProduces(
          state,
          player,
          { kind: 'landCouldProduce', controller: 'you', includeColorless: false },
          new Set(),
          sourceOid,
        );
      }
      if (effect.commanderColorIdentity === true) {
        return resolveManaProduces(state, player, { kind: 'commanderColorIdentity' }, new Set(), sourceOid);
      }
      if (effect.distribution === 'fixed') return effect.produces.slice(0, 1);
      return [...new Set([...effect.produces, ...(effect.orProduce ?? []), ...(effect.swapProduces ?? [])])];
    }
    if (effect.kind !== 'addMana') return [];
    const colors = resolveManaProduces(state, player, effect.produces, new Set(), sourceOid);
    return effect.distribution === 'fixed' ? colors.slice(0, 1) : colors;
  });
}

function fixedManaAbilityAmount(ability: ActivatedAbility): number | undefined {
  const effect = ability.effects[0];
  return effect?.kind === 'addMana' &&
    effect.distribution !== 'anyCombinationOfColors' &&
    typeof effect.amount === 'number'
    ? effect.amount
    : undefined;
}

/** The canonical Lantern grant, whose choices subsume a basic land's intrinsic one. */
function isUnrestrictedAnyColorTapAbility(ability: ActivatedAbility): boolean {
  const effect = ability.effects[0];
  const cost = ability.cost;
  return (
    ability.effects.length === 1 &&
    effect?.kind === 'addMana' &&
    effect.amount === 1 &&
    effect.distribution === undefined &&
    effect.spendRestriction === undefined &&
    effect.spentRider === undefined &&
    ability.activateOnlyIf === undefined &&
    isStaticManaProduces(effect.produces) &&
    effect.produces.join('') === 'WUBRG' &&
    cost.tapSelf &&
    !cost.sacrificeSelf &&
    !cost.mana.hasX &&
    manaValue(cost.mana) === 0 &&
    cost.printedManaPips === undefined &&
    cost.payLife === undefined &&
    cost.exileSelf === undefined &&
    cost.discardSelf === undefined &&
    cost.sacrificeOther === undefined &&
    cost.sacrificeMatching === undefined &&
    cost.sacrificeLandSubtypePair === undefined &&
    cost.tapMatching === undefined &&
    cost.discard === undefined &&
    cost.discardFilter === undefined &&
    cost.discardMatching === undefined &&
    cost.exileFromGraveyard === undefined &&
    cost.removeCounter === undefined &&
    ability.attach === undefined &&
    ability.loyaltyCost === undefined &&
    ability.regenerateSelf === undefined &&
    ability.activateOnlyWhileAttacking === undefined &&
    ability.activateOnlyAsSorcery === undefined &&
    ability.activationZone === undefined &&
    ability.modes === undefined &&
    ability.counterTargetSpellUnless === undefined
  );
}

function manaSourceBlocker(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  abilityIndex?: number,
): string | null {
  const object = tryObject(state, oid);
  if (object === undefined || object.zone !== 'battlefield') return 'source is not on the battlefield';
  // Layer-aware, to agree with `controlledBy`, which is what enumerates these
  // actions. Reading the raw `controller` field here let the previous
  // controller of a control-changed permanent keep tapping it.
  if (controllerOf(state, oid) !== player) return 'you do not control that source';
  const indexed = indexedManaAbilities(state, oid);
  if (abilityIndex !== undefined) {
    const selected = indexed.find((entry) => entry.index === abilityIndex);
    return selected === undefined
      ? 'that slot is not a mana ability'
      : activationBlocker(state, player, oid, selected.ability, selected.index);
  }
  const intrinsic = landProducesOnBattlefield(state, oid);
  if (intrinsic.length === 0 && indexed.length === 1) {
    return activationBlocker(state, player, oid, indexed[0]!.ability, indexed[0]!.index);
  }
  // A printed mana ability went through the ordinary activation gate above.
  // Lands reach mana actions through this intrinsic route instead.
  const prohibited = activationProhibitionReason(state, oid);
  if (prohibited !== null) return prohibited;
  if (intrinsic.length === 0) return 'that source has no unambiguous mana ability';
  return tapActivationBlocker(state, object);
}

function isPlainSingleColorTapAbilityCoveredBy(
  ability: ActivatedAbility,
  intrinsic: readonly ManaColor[],
): boolean {
  if (intrinsic.length === 0 || ability.effects.length !== 1) return false;
  const [effect] = ability.effects;
  const { cost } = ability;
  if (
    effect?.kind !== 'addMana' ||
    effect.amount !== 1 ||
    effect.distribution !== undefined ||
    !isStaticManaProduces(effect.produces) ||
    effect.produces.length !== 1
  ) {
    return false;
  }
  const color = effect.produces[0];
  if (color === undefined || !intrinsic.includes(color)) return false;
  return (
    cost.tapSelf &&
    !cost.sacrificeSelf &&
    !cost.mana.hasX &&
    manaValue(cost.mana) === 0 &&
    cost.printedManaPips === undefined &&
    cost.payLife === undefined &&
    cost.exileSelf === undefined &&
    cost.discardSelf === undefined &&
    cost.sacrificeOther === undefined &&
    cost.sacrificeMatching === undefined &&
    cost.sacrificeLandSubtypePair === undefined &&
    cost.tapMatching === undefined &&
    cost.discard === undefined &&
    cost.discardFilter === undefined &&
    cost.discardMatching === undefined &&
    cost.exileFromGraveyard === undefined &&
    cost.removeCounter === undefined &&
    ability.attach === undefined &&
    ability.loyaltyCost === undefined &&
    ability.regenerateSelf === undefined &&
    ability.activateOnlyWhileAttacking === undefined &&
    ability.activateOnlyAsSorcery === undefined &&
    ability.activationZone === undefined &&
    ability.modes === undefined &&
    ability.counterTargetSpellUnless === undefined
  );
}

function manaAbilityOptions(state: GameState, player: PlayerId): readonly Action[] {
  const options: Action[] = [];
  for (const oid of controlledBy(state, player)) {
    const intrinsic = landProducesOnBattlefield(state, oid);
    const indexed = indexedManaAbilities(state, oid);
    const anyColor = indexed.find(
      ({ ability, index }) =>
        isUnrestrictedAnyColorTapAbility(ability) && manaSourceBlocker(state, player, oid, index) === null,
    );
    const intrinsicAllowed = intrinsic.length > 0 && manaSourceBlocker(state, player, oid) === null;
    if (intrinsicAllowed) {
      for (const color of intrinsic) {
        if (
          anyColor === undefined ||
          !manaAbilityColors(state, player, anyColor.ability, oid).includes(color)
        ) {
          options.push({ type: 'activateManaAbility', player, oid, color });
        }
      }
    }
    for (const { ability, index } of indexed) {
      if (isUnrestrictedAnyColorTapAbility(ability) && index !== anyColor?.index) continue;
      if (intrinsicAllowed && isPlainSingleColorTapAbilityCoveredBy(ability, intrinsic)) continue;
      if (manaSourceBlocker(state, player, oid, index) !== null) continue;
      const abilityIndex = intrinsic.length === 0 && indexed.length === 1 ? undefined : index;
      const amount = fixedManaAbilityAmount(ability);
      const payments =
        ability.cost.tapMatching !== undefined
          ? tapMatchingCandidates(state, player, oid, ability).map((payer) => ({ taps: [payer] }))
          : ability.cost.sacrificeMatching !== undefined
            ? sacrificeCandidates(state, player, oid, ability).map((payer) => ({ sacrifices: [payer] }))
            : [{}];
      for (const color of manaAbilityColors(state, player, ability, oid))
        for (const payment of payments) {
          options.push({
            type: 'activateManaAbility',
            player,
            oid,
            color,
            ...(abilityIndex === undefined ? {} : { abilityIndex }),
            ...(amount === undefined || amount === 1 ? {} : { amount }),
            ...payment,
          });
        }
    }
  }
  return options;
}

function landOptions(state: GameState, player: PlayerId): readonly Action[] {
  if (state.turn.active !== player) return [];
  if (!isMainPhase(state.turn.step)) return [];
  if (state.stack.length > 0) return [];
  if (state.turn.landsPlayed >= landPlaysAllowed(state, player)) return [];
  const top = playerOf(state, player).library[0];
  const playable = [
    ...playerOf(state, player).hand,
    ...(playerOf(state, player).landStation ?? []),
    ...(top !== undefined && mayPlayLandFromLibraryTop(state, player, top) ? [top] : []),
    ...playerOf(state, player).graveyard.filter((oid) => mayPlayLandFromGraveyard(state, player, oid)),
    ...state.exile.filter((oid) => mayPlayExiledLand(state, player, oid)),
  ];
  return playable.flatMap((oid): Action[] => {
    const { card } = getObject(state, oid);
    const options: Action[] = [];
    if (printedCardTypes(card).includes('land')) options.push({ type: 'playLand', player, oid });
    if ('modalLand' in card && card.modalLand !== undefined) {
      options.push({ type: 'playLand', player, oid, modalLand: true });
    }
    return options;
  });
}

function foretellOptions(state: GameState, player: PlayerId): readonly Action[] {
  return playerOf(state, player).hand.flatMap((oid): Action[] => {
    const { card } = getObject(state, oid);
    return foretellAbilityOf(card) !== undefined &&
      isCastable(card) &&
      foretellCostError(state, player, oid) === null
      ? [{ type: 'foretellCard', player, oid }]
      : [];
  });
}

function validateForetell(
  state: GameState,
  action: Extract<Action, { type: 'foretellCard' }>,
): string | null {
  const object = tryObject(state, action.oid);
  if (object === undefined || !isCastable(object.card)) return 'card is not in your hand';
  return foretellCostError(state, action.player, action.oid);
}

function suspendOptions(state: GameState, player: PlayerId): readonly Action[] {
  return playerOf(state, player).hand.flatMap((oid): Action[] => {
    const { card } = getObject(state, oid);
    return suspendAbilityOf(card) !== undefined &&
      isCastable(card) &&
      castTimingError(state, player, oid, card) === undefined &&
      suspendCostError(state, player, oid) === null
      ? [{ type: 'suspendCard', player, oid }]
      : [];
  });
}

function validateSuspend(state: GameState, action: Extract<Action, { type: 'suspendCard' }>): string | null {
  const object = tryObject(state, action.oid);
  if (object === undefined || !isCastable(object.card)) return 'card is not in your hand';
  return (
    suspendCostError(state, action.player, action.oid) ??
    castTimingError(state, action.player, action.oid, object.card) ??
    null
  );
}

function isProhibitedFromCrewing(state: GameState, oid: ObjectId): boolean {
  return state.battlefield.some((candidate) => {
    const auraObj = lookupObject(state.objects, candidate);
    return (
      auraObj?.zone === 'battlefield' &&
      auraObj.attachedTo === oid &&
      auraObj.card.kind === 'enchantment' &&
      auraObj.card.aura?.cantCrewVehicles === true
    );
  });
}

function crewVehicleCandidates(
  state: GameState,
  player: PlayerId,
  vehicleOid: ObjectId,
): readonly ObjectId[] {
  return state.battlefield.filter((oid) => {
    if (oid === vehicleOid) return false;
    const obj = lookupObject(state.objects, oid);
    return (
      obj !== undefined &&
      obj.zone === 'battlefield' &&
      !obj.tapped &&
      controllerOf(state, oid) === player &&
      isCreatureObject(state, oid) &&
      !isProhibitedFromCrewing(state, oid)
    );
  });
}

function crewAbilityOf(
  state: GameState,
  vehicleOid: ObjectId,
): { readonly power: number; readonly alternativeLoyaltyRemoval: boolean } | null {
  const crew = keywordAbilitiesOf(state, vehicleOid).find((ability) => ability.kind === 'crew');
  return crew?.kind === 'crew'
    ? { power: crew.power, alternativeLoyaltyRemoval: crew.alternativeLoyaltyRemoval === true }
    : null;
}

function validateCrewVehicle(
  state: GameState,
  player: PlayerId,
  vehicleOid: ObjectId,
  crewOids: readonly ObjectId[],
  loyaltySourceOid?: ObjectId,
): string | null {
  if (state.turn.priority !== player) return 'you do not have priority';
  const obj = lookupObject(state.objects, vehicleOid);
  if (obj === undefined || obj.zone !== 'battlefield') return 'that Vehicle is not on the battlefield';
  if (controllerOf(state, vehicleOid) !== player) return 'you do not control that Vehicle';
  const crewInfo = crewAbilityOf(state, vehicleOid);
  if (crewInfo === null) return 'that permanent does not have crew';
  if (loyaltySourceOid !== undefined) {
    if (!crewInfo.alternativeLoyaltyRemoval) return 'this Vehicle cannot be crewed by removing loyalty';
    if (crewOids.length > 0) return 'cannot combine creature crew and loyalty removal';
    const pw = lookupObject(state.objects, loyaltySourceOid);
    if (pw === undefined || pw.zone !== 'battlefield') return 'planeswalker is not on the battlefield';
    if (controllerOf(state, loyaltySourceOid) !== player) return 'you do not control that planeswalker';
    if (!hasCardType(state, loyaltySourceOid, 'planeswalker')) {
      return 'only a planeswalker can pay the loyalty crew cost';
    }
    if ((pw.counters?.loyalty ?? 0) < 1) return 'that planeswalker has no loyalty counters';
    return null;
  }
  const required = crewInfo.power;
  if (new Set(crewOids).size !== crewOids.length) return 'crew creatures must be distinct';
  let total = 0;
  for (const crewOid of crewOids) {
    if (crewOid === vehicleOid) return 'a Vehicle cannot crew itself (CR 702.122a)';
    const crewObj = lookupObject(state.objects, crewOid);
    if (crewObj === undefined || crewObj.zone !== 'battlefield')
      return 'crew creature is not on the battlefield';
    if (crewObj.tapped) return 'crew creature is already tapped';
    if (controllerOf(state, crewOid) !== player) return 'you do not control that crew creature';
    if (!isCreatureObject(state, crewOid)) return 'only creatures can crew a Vehicle';
    if (isProhibitedFromCrewing(state, crewOid)) return 'that creature cannot crew Vehicles';
    total += powerOf(state, crewOid);
  }
  return total >= required ? null : `total crew power ${String(total)} is less than Crew ${String(required)}`;
}

function crewVehicleOptions(state: GameState, player: PlayerId, cap: number): Enumerated<Action> {
  const items: Action[] = [];
  let complete = true;
  for (const oid of state.battlefield) {
    if (controllerOf(state, oid) !== player) continue;
    const crewInfo = crewAbilityOf(state, oid);
    if (crewInfo === null) continue;
    if (crewInfo.alternativeLoyaltyRemoval) {
      for (const pwOid of state.battlefield) {
        if (controllerOf(state, pwOid) !== player) continue;
        if (!hasCardType(state, pwOid, 'planeswalker')) continue;
        const pw = lookupObject(state.objects, pwOid);
        if ((pw?.counters?.loyalty ?? 0) < 1) continue;
        if (items.length < cap) {
          items.push({ type: 'crewVehicle', player, oid, crewOids: [], loyaltySourceOid: pwOid });
        } else {
          complete = false;
        }
      }
    }
    const required = crewInfo.power;
    const candidates = crewVehicleCandidates(state, player, oid);
    if (required === 0) {
      if (items.length < cap) items.push({ type: 'crewVehicle', player, oid, crewOids: [] });
      else complete = false;
      continue;
    }
    const maxTotal = candidates.reduce((sum, c) => sum + Math.max(0, powerOf(state, c)), 0);
    if (maxTotal < required) continue;
    // Enumerate minimal subsets up to cap, keeping action lists compact on wide boards.
    const sorted = [...candidates].sort(
      (a, b) => powerOf(state, b) - powerOf(state, a) || a.localeCompare(b),
    );
    const walk = (start: number, chosen: ObjectId[], sum: number): void => {
      if (sum >= required) {
        // Check minimality (no chosen member can be removed while staying >= required).
        const minimal = chosen.every((member) => sum - Math.max(0, powerOf(state, member)) < required);
        if (minimal) {
          if (items.length < cap) items.push({ type: 'crewVehicle', player, oid, crewOids: [...chosen] });
          else complete = false;
        }
        return;
      }
      if (items.length >= cap) {
        complete = false;
        return;
      }
      for (let i = start; i < sorted.length; i += 1) {
        const next = sorted[i]!;
        const p = Math.max(0, powerOf(state, next));
        if (p <= 0 && sum < required) continue;
        chosen.push(next);
        walk(i + 1, chosen, sum + p);
        chosen.pop();
        if (items.length >= cap) {
          complete = false;
          return;
        }
      }
    };
    walk(0, [], 0);
  }
  return { items, complete };
}

function morphOptions(state: GameState, player: PlayerId): readonly Action[] {
  const sorcery = atSorcerySpeed(state, player);
  const handOptions: Action[] = !sorcery
    ? []
    : playerOf(state, player).hand.flatMap((oid): Action[] => {
        const { card } = getObject(state, oid);
        return morphAbilityOf(card) !== undefined && castMorphError(state, player, oid) === null
          ? [{ type: 'castMorph', player, oid }]
          : [];
      });
  const battlefieldOptions: Action[] = state.battlefield.flatMap((oid): Action[] => {
    const object = getObject(state, oid);
    return object.faceDown === true &&
      controllerOf(state, oid) === player &&
      turnFaceUpError(state, player, oid) === null
      ? [{ type: 'turnFaceUp', player, oid }]
      : [];
  });
  return [...handOptions, ...battlefieldOptions];
}

function ninjutsuOptions(state: GameState, player: PlayerId): readonly Action[] {
  const allAttackers = unblockedAttackersOf(state, player);
  if (allAttackers.length === 0) return [];
  const options: Action[] = [];
  for (const oid of playerOf(state, player).hand) {
    const { card } = getObject(state, oid);
    const ability = ninjutsuAbilityOf(card);
    if (ability === undefined) continue;
    const attackers =
      ability.subtype === undefined ? allAttackers : unblockedAttackersOf(state, player, ability.subtype);
    for (const returnAttacker of attackers) {
      if (activateNinjutsuError(state, player, oid, returnAttacker) === null) {
        options.push({ type: 'activateNinjutsu', player, oid, returnAttacker });
      }
    }
  }
  return options;
}

function priorityDecision(state: GameState, player: PlayerId, cap: number): Decision {
  // CR 702.61a-b: While a spell with split second is on the stack, players can't
  // cast spells or activate abilities that aren't mana abilities (special actions
  // such as turning a face-down creature face up remain legal).
  if (stackHasSplitSecond(state)) {
    return {
      kind: 'priority',
      player,
      options: [
        { type: 'passPriority', player },
        ...morphOptions(state, player).filter((action) => action.type === 'turnFaceUp'),
        ...manaAbilityOptions(state, player),
      ],
      complete: true,
    };
  }
  const casts = castOptions(state, player, cap);
  const activations = activationOptions(state, player, cap);
  const crews = crewVehicleOptions(state, player, cap);
  const saddles = saddleMountOptions(state, player, cap);
  const options: Action[] = [
    { type: 'passPriority', player },
    ...landOptions(state, player),
    ...casts.items,
    ...activations.items,
    ...crews.items,
    ...saddles.items,
    ...suspendOptions(state, player),
    ...foretellOptions(state, player),
    ...morphOptions(state, player),
    ...roomDoorOptions(state, player),
    ...ninjutsuOptions(state, player),
    ...momirOptions(state, player, atSorcerySpeed(state, player)),
    ...jhoiraOptions(state, player, atSorcerySpeed(state, player)),
    ...manaAbilityOptions(state, player),
  ];
  return {
    kind: 'priority',
    player,
    options,
    complete: casts.complete && activations.complete && crews.complete,
  };
}

/**
 * CR 508.1's declaration, and the cap decides how much of it one question asks
 * for.
 *
 * `mtg-tb7v` stage 2, and stage 1's shape read onto a product instead of a
 * permutation. The space is `(defenders + 1)^attackers`: ten creatures against
 * one opponent is 1,024 subsets against a cap of 512, and four creatures against
 * an opponent and three planeswalkers is 625. Everything past the cap had no
 * index, so a legal swing could not be declared through `submit` — and the
 * single-defender branch papered over exactly one of the missing ones by
 * appending "attack with everything", which is the shape of the defect rather
 * than a fix for it.
 *
 * **Hybrid, and the unit is the question rather than the position.** While the
 * whole remaining space fits under the cap it is listed and one answer finishes
 * the declaration, index for index what it was before — which is what keeps
 * every recording of a board that fits today replaying unchanged. When it does
 * not fit, the question shrinks to a single creature: attack with it, at each
 * legal defender, or hold it back, and the next question is asked against what
 * that settled.
 *
 * Creatures are asked about in `eligibleAttackers` order, one at a time, so
 * exactly one path of answers reaches each declaration. "Name the next attacker"
 * would reach the same swing by every ordering of the same answers, and then a
 * recorded integer would name a route rather than a move.
 *
 * `complete` is unconditionally true: a step list is one option per defender
 * plus one, so no cap can bite on it, and the declarations it does not list are
 * reached through the ones it does rather than left off the end.
 */
function attackerDecision(state: GameState, player: PlayerId, cap: number): Decision {
  const attacker = state.turn.active;
  const defender = opponentOf(attacker);
  const defenders = combatDefenders(state, attacker);
  const eligible = eligibleAttackers(state, defenders);
  const playerDefender: CombatDefender = defender;
  const settled = state.combat.attacksSettled ?? 0;
  // The attacks already answered for, and only while the sequence is running.
  // A position that is not mid-declaration enumerates exactly what it always
  // did, whatever else is in `combat.attacks` — the marker is what says a
  // prefix has been answered, and reading the pairs instead would repeat an
  // attack the question was never asked about.
  const fixed: readonly AttackDeclaration[] =
    state.combat.attacksSettled === undefined
      ? []
      : state.combat.attacks.map((attack): AttackDeclaration => ({
          oid: attack.oid,
          defender: attack.defender,
        }));
  const rest = eligible.slice(settled);
  // CR 508.1d: a creature under `attacksEachCombatIfAble` must attack, and
  // `eligible` already means "able" — everything on it is untapped, unsick or
  // hasty, `defender`-free and not `cantAttack`, so "if able" is automatic for
  // anything reaching this filter. The requirement therefore reduces to
  // removing the "leave it home" outcome for these creatures, never to adding
  // one: there is no cross-creature contention over *which* defender to
  // attack (unlike menace's contention over *which blocker*). The independent
  // cohort restriction still needs `attacksCompletable` before a prefix is
  // offered, because a lone Mogg must retain a route to a companion.
  //
  // A turn-scoped `attacksYouThisTurnIfAble` rides the same filter and adds the
  // one thing the static does not: it narrows *which* defender, so it is read
  // per creature through `attackRequirement` rather than as a flat list.
  const required = new Map(rest.map((oid) => [oid, attackRequirement(state, oid, defenders)] as const));
  const globallyRequired = requiredAttackers(state, eligible, defenders);
  const mustAttack = rest.filter((oid) => globallyRequired.has(oid));
  const options: Action[] = [];
  let listable = true;
  if (defenders.length === 1) {
    listable = rest.length === 0 || 2 ** rest.length <= cap;
    if (listable) {
      for (const chosen of subsets(rest, cap).items) {
        if (mustAttack.some((oid) => !chosen.includes(oid))) continue;
        if (attackCohortRestriction(state, [...fixed.map((attack) => attack.oid), ...chosen]) !== null)
          continue;
        const attackers = [
          ...fixed,
          ...chosen.map((oid): AttackDeclaration => ({ oid, defender: playerDefender })),
        ];
        if (!canPayAttackTaxes(state, attacker, attackers)) continue;
        options.push({
          type: 'declareAttackers',
          player,
          attackers,
        });
      }
    }
  } else {
    const choices = rest.map((oid) => [null, ...(required.get(oid)?.allowed ?? defenders)]);
    listable = choices.length === 0 || choices.reduce((count, slot) => count * slot.length, 1) <= cap;
    if (listable) {
      for (const assignment of cartesian(choices, cap).items) {
        const attackers: AttackDeclaration[] = [...fixed];
        let satisfiesMustAttack = true;
        for (const [index, assigned] of assignment.entries()) {
          const oid = rest[index];
          if (oid === undefined) continue;
          if (assigned !== null) attackers.push({ oid, defender: assigned });
          else if (mustAttack.includes(oid)) satisfiesMustAttack = false;
        }
        if (!satisfiesMustAttack) continue;
        if (
          attackCohortRestriction(
            state,
            attackers.map((attack) => attack.oid),
          ) !== null
        )
          continue;
        if (!canPayAttackTaxes(state, attacker, attackers)) continue;
        options.push({ type: 'declareAttackers', player, attackers });
      }
    }
  }
  const rawOptions = listable
    ? options
    : nextAttackerOptions(state, eligible, fixed, defenders, settled, player, globallyRequired);
  const mustAttackWithAtLeastOne =
    staticPlayerRuleApplies(state, player, 'mustAttackWithAtLeastOneCreature') &&
    rawOptions.some((opt) => opt.type === 'declareAttackers' && opt.attackers.length > 0);
  const warsTollActive = opponentAllCreaturesAttackIfOneAttacks(state, player);
  const maxAttackers = warsTollActive
    ? rawOptions.reduce(
        (max, opt) => (opt.type === 'declareAttackers' ? Math.max(max, opt.attackers.length) : max),
        0,
      )
    : 0;
  const filteredOptions = rawOptions.filter((opt) => {
    if (opt.type !== 'declareAttackers') return true;
    if (mustAttackWithAtLeastOne && opt.attackers.length === 0) return false;
    if (warsTollActive && opt.attackers.length > 0 && opt.attackers.length < maxAttackers) return false;
    return true;
  });
  return {
    kind: 'declareAttackers',
    player,
    defender,
    defenders,
    eligible,
    options: filteredOptions,
    complete: true,
  };
}

/**
 * The question about one creature: attack with it at each legal defender, or
 * hold it back.
 *
 * The held-back answer settles the creature without adding a pair, which is the
 * whole reason `attacksSettled` is a count on the state rather than something a
 * reader could recover from `attacks`.
 *
 * The held-back answer is omitted outright for a creature carrying
 * `attacksEachCombatIfAble` (CR 508.1d) — `attackerDecision`'s docblock
 * explains why "if able" needs no completability check here: `eligible`
 * already filters to creatures that are able, so every remaining option
 * (attack at each legal defender) satisfies the requirement and only the
 * hold-back option violates it.
 */
function nextAttackerOptions(
  state: GameState,
  eligible: readonly ObjectId[],
  fixed: readonly AttackDeclaration[],
  defenders: readonly CombatDefender[],
  settled: number,
  player: PlayerId,
  required: ReadonlySet<ObjectId>,
): readonly Action[] {
  const asking = eligible[settled];
  // Unreachable: the caller is here because the remaining space did not fit
  // under the cap, and an empty remainder enumerates to one.
  if (asking === undefined) throw new Error('attackerDecision: no creature is left to ask about');
  const options: Action[] = [];
  const requirement = attackRequirement(state, asking, defenders);
  const later = eligible.slice(settled + 1);
  if (
    !required.has(asking) &&
    canPayAttackTaxes(state, player, fixed) &&
    attacksCompletable(
      state,
      fixed.map((attack) => attack.oid),
      later,
      required,
    )
  ) {
    options.push({ type: 'declareAttackers', player, attackers: fixed, settled: settled + 1 });
  }
  for (const target of requirement.allowed) {
    const attackers = [...fixed, { oid: asking, defender: target }];
    if (!canPayAttackTaxes(state, player, attackers)) continue;
    if (
      !attacksCompletable(
        state,
        attackers.map((attack) => attack.oid),
        later,
        required,
      )
    )
      continue;
    options.push({
      type: 'declareAttackers',
      player,
      attackers,
      settled: settled + 1,
    });
  }
  return options;
}

function boundedSubsetCount(n: number, maxSize: number): number {
  if (maxSize >= n) return 2 ** n;
  let total = 1;
  let choose = 1;
  for (let k = 1; k <= maxSize; k += 1) {
    choose = (choose * (n - k + 1)) / k;
    total += choose;
  }
  return total;
}

function blockerDecision(state: GameState, player: PlayerId, cap: number): Decision {
  const eligible = eligibleBlockers(state);
  const attackers = state.combat.attacks.map((attack) => attack.oid);
  // Built once and used twice: `candidates` is what a surface offers a creature,
  // and the same lists with a `null` in front are the slots the declaration
  // space is the product of. One walk of `canBlock`, so the roster and the
  // enumeration cannot disagree about who may block what.
  const perBlocker = eligible.map((blocker) =>
    attackers.filter((attacker) => canBlock(state, blocker, attacker)),
  );
  const capacities = eligible.map((blocker) => blockerCapacity(state, blocker));
  const candidates: BlockCandidates[] = [];
  for (const [index, blocker] of eligible.entries()) {
    const blockable = perBlocker[index] ?? [];
    const maxBlocks = capacities[index] ?? 1;
    if (blockable.length > 0) {
      candidates.push({
        blocker,
        capacity: maxBlocks > 1 ? 'any' : 'one',
        ...(Number.isFinite(maxBlocks) && maxBlocks > 1 ? { maxBlocks } : {}),
        attackers: blockable,
      });
    }
  }
  const settled = state.combat.blocksSettled ?? 0;
  const attackerChoicesSettled = state.combat.blockerAttacksSettled ?? 0;
  const fixed = declaredBlocks(state);
  const choiceCounts = perBlocker.map((blockable, index) => {
    const maxBlocks = capacities[index] ?? 1;
    return maxBlocks === 1 ? 1 + blockable.length : boundedSubsetCount(blockable.length, maxBlocks);
  });
  const choicesAt = (index: number): readonly (readonly ObjectId[])[] => {
    const blockable = perBlocker[index] ?? [];
    const maxBlocks = capacities[index] ?? 1;
    if (maxBlocks === 1) return [[], ...blockable.map((attacker) => [attacker])];
    return maxBlocks >= blockable.length
      ? subsets(blockable, cap).items
      : subsetsUpToSize(blockable, maxBlocks, cap).items;
  };
  // CR 509.1c: `target` is the joint maximum across attackers that must be
  // blocked and blockers that must participate. Competing families share the
  // same blocker capacity, and menace contributes only when its whole legal
  // group is possible, so the ceiling is computed once over the eligible pool.
  const requirements = blockRequirements(state);
  const target = maximizeBlockRequirements(state, requirements, eligible).coverage;
  const currentBlockable = perBlocker[settled] ?? [];
  const currentCapacity = capacities[settled] ?? 1;
  const sequenceMulti =
    currentCapacity > 1 &&
    (attackerChoicesSettled > 0 || (currentBlockable.length > 0 && (choiceCounts[settled] ?? 0) > cap));
  if (sequenceMulti) {
    return {
      kind: 'declareBlockers',
      player,
      attackers,
      eligible,
      candidates,
      options: nextUnlimitedBlockerOptions(
        state,
        eligible,
        currentBlockable,
        fixed,
        settled,
        attackerChoicesSettled,
        player,
        requirements,
        target,
        currentCapacity,
      ),
      complete: true,
    };
  }
  const remainingCounts = choiceCounts.slice(settled);
  const options: Action[] = [];
  if (remainingCounts.length === 0 || remainingCounts.reduce((count, size) => count * size, 1) <= cap) {
    const choices = remainingCounts.map((_, index) => choicesAt(settled + index));
    for (const assignments of cartesian(choices, cap).items) {
      const blocks: BlockDeclaration[] = [...fixed];
      for (const [index, attackersForBlocker] of assignments.entries()) {
        const blocker = eligible[settled + index];
        if (blocker === undefined) continue;
        for (const attacker of attackersForBlocker) blocks.push({ blocker, attacker });
      }
      if (validateBlocks(state, opponentOf(state.turn.active), blocks) !== null) continue;
      if (blockRequirementCoverage(state, blocks, requirements) < target) continue;
      options.push({ type: 'declareBlockers', player, blocks });
    }
    if (options.length === 0) options.push({ type: 'declareBlockers', player, blocks: fixed });
  } else {
    options.push(
      ...nextBlockerOptions(
        state,
        eligible,
        choicesAt(settled),
        fixed,
        settled,
        player,
        requirements,
        target,
      ),
    );
  }
  return {
    kind: 'declareBlockers',
    player,
    attackers,
    eligible,
    candidates,
    options,
    complete: true,
  };
}

/**
 * One yes/no attacker choice inside an unlimited-capacity blocker's subset.
 *
 * A ten-attacker subset has 1,024 members and therefore cannot be an option
 * rail under the shipped cap. Asking the same mathematical subset one member
 * at a time keeps every member reachable with two options per step. The action
 * repeats the chosen pairs; `attackerChoicesSettled` records the declined
 * members that no pair can otherwise represent.
 */
function nextUnlimitedBlockerOptions(
  state: GameState,
  eligible: readonly ObjectId[],
  blockable: readonly ObjectId[],
  fixed: readonly BlockDeclaration[],
  settled: number,
  attackerChoicesSettled: number,
  player: PlayerId,
  requirements: ReturnType<typeof blockRequirements>,
  target: number,
  maxBlocks: number,
): readonly Action[] {
  const blocker = eligible[settled];
  const attacker = blockable[attackerChoicesSettled];
  if (blocker === undefined || attacker === undefined) {
    throw new Error('blockerDecision: no unlimited blocker choice is left to ask about');
  }
  const nextAttacker = attackerChoicesSettled + 1;
  const alreadyAssigned = fixed.filter((block) => block.blocker === blocker).length;
  const options: Action[] = [];
  for (const include of [false, true]) {
    if (include && alreadyAssigned >= maxBlocks) continue;
    const blocks = include ? [...fixed, { blocker, attacker }] : fixed;
    const afterCount = alreadyAssigned + (include ? 1 : 0);
    const blockerFinished = nextAttacker === blockable.length || afterCount >= maxBlocks;
    const nextSettled = blockerFinished ? settled + 1 : settled;
    const available = blockerFinished
      ? eligible.slice(nextSettled)
      : [blocker, ...eligible.slice(settled + 1)];
    if (!blockRequirementsReachable(state, blocks, requirements, target, available)) continue;
    options.push({
      type: 'declareBlockers',
      player,
      blocks,
      settled: nextSettled,
      ...(blockerFinished ? {} : { attackerChoicesSettled: nextAttacker }),
    });
  }
  return options;
}

/**
 * The pairs the declaration in progress has already settled, flattened.
 *
 * Empty unless the sequence is actually running. `blocksSettled` is what says a
 * prefix has been answered; the pairs alone cannot say it, and a position that
 * is not mid-declaration must enumerate and validate exactly what it always did.
 */
function declaredBlocks(state: GameState): readonly BlockDeclaration[] {
  if (state.combat.blocksSettled === undefined) return [];
  const pairs: BlockDeclaration[] = [];
  for (const block of state.combat.blocks) {
    for (const blocker of block.blockers) pairs.push({ blocker, attacker: block.attacker });
  }
  return pairs;
}

/**
 * The question about one creature: block each attacker it may legally block, or
 * stay home.
 *
 * A prefix is offered only when some complete legal declaration extends it.
 * Menace can make a partial block a dead end, and the
 * cohort restriction can require a distinct companion, so an option that cannot
 * be completed is a trap the whole contract forbids — `checkBackend` plays a
 * game by taking `options[0]` and files a finding when an offered move is
 * refused. Refusing at the offer needs no new player-facing state or refusal
 * path, and the final filter uses canonical whole-declaration validation.
 *
 * `blockRequirementsReachable` owns both halves of that completion: declaration
 * legality for partial menace/cohort groups and CR 509.1c's precomputed joint
 * maximum. Keeping one solver seam prevents those answers from drifting.
 */
function nextBlockerOptions(
  state: GameState,
  eligible: readonly ObjectId[],
  selections: readonly (readonly ObjectId[])[],
  fixed: readonly BlockDeclaration[],
  settled: number,
  player: PlayerId,
  requirements: ReturnType<typeof blockRequirements>,
  target: number,
): readonly Action[] {
  const asking = eligible[settled];
  // Unreachable: the caller is here because the remaining product did not fit
  // under the cap, and an empty remainder enumerates to one.
  if (asking === undefined) throw new Error('blockerDecision: no creature is left to ask about');
  const later = eligible.slice(settled + 1);
  const options: Action[] = [];
  for (const selection of selections) {
    const blocks = [...fixed, ...selection.map((attacker) => ({ blocker: asking, attacker }))];
    if (!blockRequirementsReachable(state, blocks, requirements, target, later)) continue;
    options.push({ type: 'declareBlockers', player, blocks, settled: settled + 1 });
  }
  return options;
}

/**
 * CR 509.2's damage assignment order, one entry per multiply-blocked attacker.
 *
 * The orderings that *differ*, not the permutations: two blockers the position
 * has nothing to say about separately are one slot, so a gang block by three
 * copies of one creature is one decision rather than six spellings of it
 * (`damage-order.ts` carries the argument, `mtg-2aca` the measurement). A player
 * who wants an ordering the list no longer separates still has it — the swapped
 * spelling stays legal, `validateOrdering` never looked at this list — and it
 * lands on the same board, which is what "the same decision" means.
 *
 * # The cap sets how much of the order one question settles, not which orders exist
 *
 * `mtg-tb7v` stage 1. An ordering is a permutation, and six blockers on one
 * attacker is 720 of them against a cap of 512, so 208 legal orders used to have
 * no index — unreachable through `submit` by any surface, and a `checkBackend`
 * finding against our own kernel (`@mtg/engine`'s `decision.ts`). A bigger cap
 * buys nothing: it is a memory bound over a factorial, so it buys board size
 * logarithmically and there is no number at which the truncation stops being
 * reachable.
 *
 * A permutation is a sequence of small decisions, so this asks it as one. **The
 * unit is the question rather than the position**: as long as every remaining
 * ordering fits under the cap they are all listed and one answer finishes the
 * order, exactly as before; when they do not, the question shrinks to a single
 * position of a single attacker's order and the next question is asked against
 * what that settled. One position at a time is the fallback the cap forces, not
 * the shape — a board of three blockers is still one question with six answers
 * on it, and every recorded index into that list still means what it meant.
 *
 * Two properties follow, and `order-sequence-reachability.test.ts` asserts both.
 * `complete` is now unconditionally true here, because the step list is one
 * option per slot the position can tell apart and is therefore linear in the
 * block rather than factorial in it — no cap can bite on it. And every legal
 * ordering is reachable: the whole-order branch lists all of them, and the step
 * branch offers every distinguishable next blocker, so an ordering is walked to
 * one position at a time and arrives.
 *
 * **A whole ordering stays a legal answer at a stepwise question**, which is what
 * every constructing caller depends on — both `@mtg/sim` bots build the order
 * out of `decision.blocks` and never read this list, and so does the play
 * surface's order panel. `validateOrdering` takes any answer that settles at
 * least one more position, from one position up to the whole thing, so a caller
 * that never looks at the enumeration cannot tell the two branches apart.
 */
function orderDecision(state: GameState, player: PlayerId, cap: number): Decision {
  const blocks = attackersNeedingOrder(state);
  const settled = state.combat.ordered ?? {};
  const classes = blocks.map((block) => damageOrderClasses(state, block.blockers));
  const fixed = blocks.map((block) => block.blockers.slice(0, settled[block.attacker] ?? 0));
  const rest = blocks.map((block) => block.blockers.slice(settled[block.attacker] ?? 0));
  const perAttacker = rest.map((remaining, index) =>
    distinctPermutations(remaining, (blocker) => classes[index]?.get(blocker) ?? blocker, cap),
  );
  const product = cartesian(
    perAttacker.map((entry) => entry.items),
    cap,
  );
  const listable = product.complete && perAttacker.every((entry) => entry.complete);
  const options = listable
    ? product.items.map((orders): Action => ({
        type: 'orderBlockers',
        player,
        orders: orders.map((blockers, index) => ({
          attacker: blocks[index]?.attacker ?? '',
          blockers: [...(fixed[index] ?? []), ...blockers],
        })),
      }))
    : nextPositionOptions(blocks, fixed, rest, perAttacker, classes, player);
  return { kind: 'orderBlockers', player, blocks, options, complete: true };
}

/** CR 509.3's blocker-to-attacker damage order, symmetric with CR 509.2. */
function attackerOrderDecision(state: GameState, player: PlayerId, cap: number): Decision {
  const blocks = blockersNeedingAttackerOrder(state);
  const settled = state.combat.attackersOrdered ?? {};
  const classes = blocks.map((block) => damageOrderClasses(state, block.attackers));
  const fixed = blocks.map((block) => block.attackers.slice(0, settled[block.blocker] ?? 0));
  const rest = blocks.map((block) => block.attackers.slice(settled[block.blocker] ?? 0));
  const perBlocker = rest.map((remaining, index) =>
    distinctPermutations(remaining, (attacker) => classes[index]?.get(attacker) ?? attacker, cap),
  );
  const product = cartesian(
    perBlocker.map((entry) => entry.items),
    cap,
  );
  const listable = product.complete && perBlocker.every((entry) => entry.complete);
  const options = listable
    ? product.items.map((orders): Action => ({
        type: 'orderAttackers',
        player,
        orders: orders.map((attackers, index) => ({
          blocker: blocks[index]?.blocker ?? '',
          attackers: [...(fixed[index] ?? []), ...attackers],
        })),
      }))
    : nextAttackerPositionOptions(blocks, fixed, rest, perBlocker, classes, player);
  return { kind: 'orderAttackers', player, blocks, options, complete: true };
}

function nextAttackerPositionOptions(
  blocks: readonly AttackerOrder[],
  fixed: readonly (readonly ObjectId[])[],
  rest: readonly (readonly ObjectId[])[],
  perBlocker: readonly Enumerated<readonly ObjectId[]>[],
  classes: readonly ReadonlyMap<ObjectId, string>[],
  player: PlayerId,
): readonly Action[] {
  const asking = perBlocker.findIndex((entry) => !entry.complete || entry.items.length > 1);
  const block = blocks[asking];
  const remaining = rest[asking];
  if (block === undefined || remaining === undefined) {
    throw new Error('attackerOrderDecision: no blocker has an ordering left to ask about');
  }
  const keyOf = (attacker: ObjectId): string => classes[asking]?.get(attacker) ?? attacker;
  const offered = new Set<string>();
  const options: Action[] = [];
  for (const attacker of remaining) {
    const key = keyOf(attacker);
    if (offered.has(key)) continue;
    offered.add(key);
    options.push({
      type: 'orderAttackers',
      player,
      orders: [{ blocker: block.blocker, attackers: [...(fixed[asking] ?? []), attacker] }],
    });
  }
  return options;
}

/**
 * One option per creature that could be next in the order, for the first
 * attacker whose remaining order is still worth asking about.
 *
 * First rather than all at once, and one attacker rather than every attacker in
 * parallel, because that leaves exactly one path of answers to each ordering. A
 * question that offered a next blocker for every attacker at the same time would
 * reach the same orderings by every interleaving of the same answers, which
 * costs a recorded game its meaning: the integers would name a route rather than
 * a move.
 *
 * "Worth asking about" is more than one *distinguishable* ordering left, not
 * more than one blocker left. Twins that nothing in the position separates are
 * one slot here for the same reason they are one slot in the whole-order list,
 * so a remainder of three copies of one creature is not three forced questions.
 */
function nextPositionOptions(
  blocks: readonly Block[],
  fixed: readonly (readonly ObjectId[])[],
  rest: readonly (readonly ObjectId[])[],
  perAttacker: readonly Enumerated<readonly ObjectId[]>[],
  classes: readonly ReadonlyMap<ObjectId, string>[],
  player: PlayerId,
): readonly Action[] {
  const asking = perAttacker.findIndex((entry) => !entry.complete || entry.items.length > 1);
  const block = blocks[asking];
  const remaining = rest[asking];
  // Unreachable: the caller is here because the product of the per-attacker
  // orderings did not fit under the cap, and a product of ones is one.
  if (block === undefined || remaining === undefined) {
    throw new Error('orderDecision: no attacker has an ordering left to ask about');
  }
  const keyOf = (blocker: ObjectId): string => classes[asking]?.get(blocker) ?? blocker;
  const offered = new Set<string>();
  const options: Action[] = [];
  for (const blocker of remaining) {
    const key = keyOf(blocker);
    if (offered.has(key)) continue;
    offered.add(key);
    options.push({
      type: 'orderBlockers',
      player,
      orders: [{ attacker: block.attacker, blockers: [...(fixed[asking] ?? []), blocker] }],
    });
  }
  return options;
}

/**
 * Whether the options settle part of the decision rather than all of it.
 *
 * Read off the options instead of declared beside them, so it cannot drift from
 * what the list actually contains. `session.ts` is the caller: a constructed
 * move that finishes an order the kernel is asking one position at a time is
 * legal, complete, and on no list, and that is the one case where those three
 * facts together are not the kernel disagreeing with itself.
 *
 * The two combat declarations say it outright, because they can: `settled` is on
 * the action, so a step is a step by what it carries rather than by comparison
 * with the board. The damage assignment order has nowhere to put such a field —
 * an ordering is a list of positions and a prefix of it is the same shape — so
 * it is measured against the block instead.
 *
 * The two set selections are measured the same way, against `count`, and they
 * need no field for the same reason the order does not: every card a discard or
 * a bottoming names stays named, so a partial answer is shorter than a whole one
 * and says so. That is the difference from a declaration, where a creature held
 * back leaves nothing behind and the count cannot be read off the pairs.
 */
export function asksInSteps(decision: Decision): boolean {
  if (decision.kind === 'discard') {
    return decision.options.some(
      (option) => option.type === 'discard' && option.oids.length < decision.count,
    );
  }
  if (decision.kind === 'handDiscard') {
    return decision.options.some(
      (option) =>
        option.type === 'chooseDiscards' &&
        option.oids.length < decision.count &&
        !(
          decision.unlessSingleOids !== undefined &&
          option.oids.length === 1 &&
          decision.unlessSingleOids.includes(option.oids[0]!)
        ),
    );
  }
  if (decision.kind === 'mulligan') {
    return decision.options.some(
      (option) => option.type === 'keepHand' && option.bottom.length < decision.count,
    );
  }
  if (decision.kind === 'declareAttackers' || decision.kind === 'declareBlockers') {
    return decision.options.some(
      (option) =>
        (option.type === 'declareAttackers' || option.type === 'declareBlockers') &&
        option.settled !== undefined,
    );
  }
  if (decision.kind === 'orderBlockers') {
    return decision.options.some((option) => {
      if (option.type !== 'orderBlockers') return true;
      return decision.blocks.some((block) => {
        const entry = option.orders.find((order) => order.attacker === block.attacker);
        return entry === undefined || entry.blockers.length < block.blockers.length;
      });
    });
  }
  if (decision.kind !== 'orderAttackers') return false;
  return decision.options.some((option) => {
    if (option.type !== 'orderAttackers') return true;
    return decision.blocks.some((block) => {
      const entry = option.orders.find((order) => order.blocker === block.blocker);
      return entry === undefined || entry.attackers.length < block.attackers.length;
    });
  });
}

/**
 * One aiming of a trigger's remaining slots, or `null` when none exists.
 *
 * Depth-first with the first solution taken, because the question is whether a
 * prefix can be finished at all and not which finish is best. The only
 * cross-slot constraint is `distinct` (each slot's candidates were built without
 * looking at the others), so a slot is unfillable only when every candidate it
 * has is already spoken for, and the search backtracks over exactly that.
 *
 * The bound is the number of effects on one triggered ability, which is a small
 * number by construction, so this is cheap where it is called: once per candidate
 * offered at a sequenced question.
 */
function completesTrigger(
  effects: readonly Effect[],
  choices: readonly (readonly (Target | null)[])[],
  prefix: readonly (Target | null)[],
): readonly (Target | null)[] | null {
  if (prefix.length >= effects.length) {
    return honoursDistinctSlots(effects, prefix) ? prefix : null;
  }
  for (const candidate of choices[prefix.length] ?? []) {
    const grown = [...prefix, candidate];
    if (!honoursDistinctSlots(effects, grown)) continue;
    const finished = completesTrigger(effects, choices, grown);
    if (finished !== null) return finished;
  }
  return null;
}

/**
 * Every way to aim one triggered ability (CR 603.3d), asked whole or asked one
 * slot at a time.
 *
 * `castOptions`' body with the card's effect list swapped for the trigger's and
 * the cost check dropped, because a trigger is not paid for. The
 * `honoursDistinctSlots` filter stays for the reason it is there: each slot's
 * choices were built without looking at the others.
 *
 * There is no empty-slot early-out here, and there must not be. A trigger with
 * an unfillable slot has already been removed from the stack by
 * `removeTriggersWithoutTargets` (CR 603.3d again), so reaching this function
 * with one would mean the removal pass had missed it — and returning an empty
 * option list would then hand a player a question with no legal answer instead
 * of failing.
 *
 * **The product truncated, and it did so on an ordinary board.** Measured on this
 * checkout with the cap at 512: a two-slot trigger over a battlefield of 24
 * creatures is 576 aimings, of which 512 were listed and 64 had no id — legal
 * ways to aim a printed trigger that no surface could submit, and a
 * `checkEnumeration` finding against our own kernel. Twenty-three creatures is
 * not a contrived board for a set that prints seventy-nine token-making effects.
 * A bigger cap buys nothing: the product is exponential in the slot count, so it
 * buys board size logarithmically and there is no number at which the truncation
 * stops being reachable.
 *
 * So this asks the same question as a sequence, exactly as `orderDecision` does
 * for a damage assignment order. **The unit is the question rather than the
 * position**: while the remaining product fits, every aiming is listed and one
 * answer finishes the trigger, as before; when it does not, the question shrinks
 * to the next unfilled slot and the next question is asked against what that
 * settled. One slot at a time is the fallback the cap forces, not the shape.
 *
 * A prefix is offered only when some complete legal aiming extends it, which is
 * what `completesTrigger` is for. Offering a choice that cannot be finished
 * would be a question whose answer leads to a position with no legal answer, and
 * that is the trap the contract forbids rather than a smaller version of it.
 *
 * `complete` is therefore unconditionally true. The step branch lists one option
 * per candidate for a single slot, which is linear in the board rather than
 * exponential in the slot count, so no cap bites on it — the same property
 * `orderDecision` relies on.
 *
 * **A whole aiming stays a legal answer at a sequenced question**, so a caller
 * that never reads the enumeration cannot tell the two branches apart:
 * `validateTriggerTargets` takes any answer that settles at least one more slot,
 * from one slot up to all of them.
 */
function triggerTargetsDecision(state: GameState, pending: TriggerOnStack, cap: number): Decision {
  const player = stackEntryTargetingController(state, pending.entry);
  const effects = pending.effects;
  const settled = pending.entry.targets;
  const choices = triggerTargetChoices(state, pending);
  if (hasPluralTargets(effects)) {
    const ordinary = cartesian(choices, cap);
    const options = ordinary.items.flatMap((targets): Action[] =>
      honoursDistinctSlots(effects, targets)
        ? [{ type: 'chooseTriggerTargets', player, oid: pending.entry.oid, targets }]
        : [],
    );
    return {
      kind: 'triggerTargets',
      player,
      oid: pending.entry.oid,
      source: pending.source,
      abilityIndex: pending.index,
      options,
      complete: ordinary.complete,
    };
  }
  const combos = cartesian(choices.slice(settled.length), cap);
  const options: Action[] = [];
  if (combos.complete) {
    for (const tail of combos.items) {
      const targets = [...settled, ...tail];
      if (!honoursDistinctSlots(effects, targets)) continue;
      options.push({ type: 'chooseTriggerTargets', player, oid: pending.entry.oid, targets });
    }
  } else {
    for (const candidate of choices[settled.length] ?? []) {
      const targets = [...settled, candidate];
      if (completesTrigger(effects, choices, targets) === null) continue;
      options.push({ type: 'chooseTriggerTargets', player, oid: pending.entry.oid, targets });
    }
  }
  return {
    kind: 'triggerTargets',
    player,
    oid: pending.entry.oid,
    source: pending.source,
    abilityIndex: pending.index,
    options,
    complete: true,
  };
}

/**
 * CR 603.3c: one option per printed mode that can be chosen (mtg-lab #145).
 * The chooser is the player who would aim the trigger, so a mode and its
 * targets are asked of the same seat.
 */
function triggerModeDecision(state: GameState, pending: TriggerOnStack): Decision {
  const player = stackEntryTargetingController(state, pending.entry);
  const modes = legalTriggerModes(state, pending);
  return {
    kind: 'triggerMode',
    player,
    oid: pending.entry.oid,
    source: pending.source,
    abilityIndex: pending.index,
    modes,
    options: modes.map((mode): Action => ({
      type: 'chooseTriggerMode',
      player,
      oid: pending.entry.oid,
      mode,
    })),
    complete: true,
  };
}

/**
 * Answer a triggered ability's yes/no resolution choice.
 *
 * Ordinary CR 603.3b optional triggers offer both answers in this order. A paid
 * optional trigger whose controller cannot currently pay offers decline alone:
 * the permission remains optional, while an impossible payment is not a legal
 * action. Faerie Impostor's answer instead chooses whether to pay its return
 * cost; accepting is omitted when no other controlled creature can pay it.
 * `complete` is unconditionally true because no enumeration cap can bite on
 * either list.
 */
function optionalTriggerDecision(state: GameState, pending: TriggerOnStack): Decision {
  const player =
    pending.ability?.kind === 'triggered' &&
    pending.ability.opponentMaySacrificeCreatureThenTapAndCounterSelf === true
      ? opponentOf(pending.entry.controller)
      : pending.entry.controller;
  const oid = pending.entry.oid;
  const payment =
    pending.ability?.kind === 'triggered' ? pending.ability.optionalControllerPayment : undefined;
  return {
    kind: 'optionalTrigger',
    player,
    oid,
    source: pending.source,
    abilityIndex: pending.index,
    targets: pending.entry.targets,
    options:
      payment === undefined ||
      ((payment.payLife === undefined || state.players[player].life >= payment.payLife) &&
        canPay(state, player, payment.cost.hasX ? { ...payment.cost, hasX: false } : payment.cost))
        ? [
            { type: 'answerOptionalTrigger', player, oid, accept: true },
            { type: 'answerOptionalTrigger', player, oid, accept: false },
          ]
        : [{ type: 'answerOptionalTrigger', player, oid, accept: false }],
    complete: true,
  };
}

/** CR 702.94a: the first pending miracle card is asked about, both answers always legal. */
function miracleRevealDecision(state: GameState): Decision {
  const pending = state.pendingMiracles?.[0];
  if (pending === undefined) throw new Error('pendingDecision: no miracle card awaits a reveal');
  const { player, oid } = pending;
  return {
    kind: 'miracleReveal',
    player,
    oid,
    options: [
      { type: 'answerMiracleReveal', player, oid, reveal: true },
      { type: 'answerMiracleReveal', player, oid, reveal: false },
    ],
    complete: true,
  };
}

/** `n!`, which is how many orders `MAX_SCRY_COUNT` cards can be put in. */
function factorial(n: number): number {
  let product = 1;
  for (let step = 2; step <= n; step += 1) product *= step;
  return product;
}

/**
 * Every ordered partition of the scried cards into a top and a bottom.
 *
 * The bound this enumeration answers to is the **schema's**, not the runtime
 * cap's: `MAX_SCRY_COUNT` exists so that a scry's decision space is finite by
 * construction, and its own docblock does the arithmetic — scry four is
 * `(4 + 1) * 4! = 120` ordered partitions. So the permutation walk is bounded
 * by what the schema admits rather than by `DEFAULT_ENUMERATION_CAP`, and the
 * throw below is an assertion that a scry arrived larger than the schema allows
 * rather than a report that the kernel ran out of room.
 *
 * Reading the runtime cap here is what `mtg-4nkq` found: it made a whole class
 * of scry crash instead of narrow the moment anyone lowered the cap under 120,
 * which is exactly when the cap-lowering sweep is being used as an instrument.
 * The two numbers are unrelated — one is a schema ceiling on how many cards a
 * card may scry, the other is a global option budget — and coupling them meant
 * the scry space could not be exercised at any cap below the shipped one.
 */
/**
 * Ordered top-of-library selections for surveil when `cards.length > MAX_SCRY_COUNT`
 * (e.g. surveil 5). Graveyard placement is unordered so the remaining cards stay in
 * their original `cards` order, yielding `sum_{k=0..5} P(5, k) = 326` options (below
 * `DEFAULT_ENUMERATION_CAP = 512`).
 */
function surveilOptions(player: PlayerId, cards: readonly ObjectId[]): Action[] {
  const options: Action[] = [];
  const used = new Array<boolean>(cards.length).fill(false);
  const top: ObjectId[] = [];
  const walk = (): void => {
    const graveyard: ObjectId[] = [];
    for (let i = 0; i < cards.length; i += 1) {
      if (!used[i]) {
        const card = cards[i];
        if (card !== undefined) graveyard.push(card);
      }
    }
    options.push({ type: 'surveil', player, top: [...top], graveyard });
    for (let i = 0; i < cards.length; i += 1) {
      if (used[i]) continue;
      const card = cards[i];
      if (card === undefined) continue;
      used[i] = true;
      top.push(card);
      walk();
      top.pop();
      used[i] = false;
    }
  };
  walk();
  return options;
}

function scryDecision(state: GameState): Decision {
  const pending = state.pendingScry;
  if (pending === undefined) throw new Error('scryDecision: no scry is pending');
  if (pending.mode === 'surveil' && pending.cards.length > MAX_SCRY_COUNT) {
    if (pending.cards.length > MAX_SURVEIL_COUNT) {
      throw new Error(
        `scryDecision: a surveil of ${String(pending.cards.length)} exceeds the schema's ${String(MAX_SURVEIL_COUNT)}`,
      );
    }
    return {
      kind: 'surveil',
      player: pending.player,
      cards: pending.cards,
      options: surveilOptions(pending.player, pending.cards),
      complete: true,
    };
  }
  const ordered = permutations(pending.cards, factorial(MAX_SCRY_COUNT));
  if (!ordered.complete) {
    throw new Error(
      `scryDecision: a scry of ${String(pending.cards.length)} exceeds the schema's ${String(MAX_SCRY_COUNT)}`,
    );
  }
  const options: Action[] = [];
  for (const permutation of ordered.items) {
    for (let topCount = permutation.length; topCount >= 0; topCount -= 1) {
      const top = permutation.slice(0, topCount);
      const rest = permutation.slice(topCount);
      options.push(
        pending.mode === 'surveil'
          ? { type: 'surveil', player: pending.player, top, graveyard: rest }
          : { type: 'scry', player: pending.player, top, bottom: rest },
      );
    }
  }
  return {
    kind: pending.mode ?? 'scry',
    player: pending.player,
    cards: pending.cards,
    options,
    complete: true,
  };
}

function topLibraryDecision(state: GameState): Decision {
  const pending = state.pendingTopLibrary;
  if (pending === undefined) throw new Error('topLibraryDecision: no top-library choice is pending');
  if (pending.kind === 'order' || pending.kind === 'orderThenMayShuffle') {
    const ordered = permutations(pending.cards, 120);
    if (!ordered.complete) throw new Error('topLibraryDecision: order exceeds its schema bound');
    return {
      kind: 'topLibraryOrder',
      player: pending.chooser,
      cards: pending.cards,
      options: ordered.items.map((cards) => ({
        type: 'orderTopLibrary' as const,
        player: pending.chooser,
        cards,
      })),
      complete: true,
    };
  }
  if (pending.kind === 'shuffle') {
    return {
      kind: 'topLibraryShuffle',
      player: pending.chooser,
      options: [
        { type: 'chooseTopLibraryShuffle', player: pending.chooser, shuffle: false },
        { type: 'chooseTopLibraryShuffle', player: pending.chooser, shuffle: true },
      ],
      complete: true,
    };
  }
  if (pending.kind === 'select') {
    const options: Action[] = [];
    const eligible = pending.eligible ?? [];
    const selections =
      pending.selectionTake === 2
        ? combinations(eligible, Math.min(2, eligible.length), 21)
        : {
            items: (pending.selectionMandatory === true && eligible.length > 0
              ? eligible
              : [...eligible, null]
            ).map((oid) => (oid === null ? [] : [oid])),
            complete: true,
          };
    if (!selections.complete) throw new Error('topLibraryDecision: selection exceeds its schema bound');
    for (const taken of selections.items) {
      const chosen = taken[0] ?? null;
      const rest = pending.cards.filter((oid) => !taken.includes(oid));
      const orders =
        (pending.selectionRest === 'graveyard' && pending.selectionOwnerOrder !== true) ||
        pending.selectionRest === 'randomBottom'
          ? { items: [rest], complete: true }
          : permutations(rest, 720);
      if (!orders.complete) throw new Error('topLibraryDecision: selection order exceeds its schema bound');
      for (const order of orders.items) {
        options.push({
          type: 'selectFromTopLibrary',
          player: pending.chooser,
          chosen,
          ...(taken.length > 1 ? { alsoChosen: taken.slice(1) } : {}),
          rest: order,
        });
      }
    }
    return {
      kind: 'topLibrarySelect',
      player: pending.chooser,
      cards: pending.cards,
      eligible: pending.eligible ?? [],
      options,
      complete: true,
    };
  }
  if (pending.kind === 'partition') {
    const [anchor, ...rest] = pending.cards;
    const options: Action[] = [];
    for (let mask = 0; mask < 2 ** rest.length; mask += 1) {
      const first = anchor === undefined ? [] : [anchor];
      const second: ObjectId[] = [];
      rest.forEach((oid, index) => ((mask & (1 << index)) === 0 ? first : second).push(oid));
      options.push({ type: 'separateTopLibraryPiles', player: pending.chooser, first, second });
    }
    return {
      kind: 'topLibraryPartition',
      player: pending.chooser,
      cards: pending.cards,
      options,
      complete: true,
    };
  }
  if (pending.piles === undefined) throw new Error('topLibraryDecision: pile choice has no piles');
  return {
    kind: 'topLibraryPile',
    player: pending.chooser,
    piles: pending.piles,
    options: [0, 1].map((pile) => ({
      type: 'chooseTopLibraryPile' as const,
      player: pending.chooser,
      pile: pile as 0 | 1,
    })),
    complete: true,
  };
}

function sameMembers(actual: readonly ObjectId[], expected: readonly ObjectId[]): boolean {
  return (
    actual.length === expected.length &&
    new Set(actual).size === actual.length &&
    actual.every((oid) => expected.includes(oid))
  );
}

function searchDecision(state: GameState): Decision {
  const pending = state.pendingSearch;
  if (pending === undefined) throw new Error('searchDecision: no search is pending');
  if (pending.optional === true && pending.accepted !== true) {
    const asked: Action[] = [
      { type: 'searchLibrary', player: pending.player, found: null, answer: 'accept' },
      { type: 'searchLibrary', player: pending.player, found: null, answer: 'decline' },
    ];
    return { kind: 'searchLibrary', player: pending.player, cards: [], options: asked, complete: true };
  }
  const options: Action[] = pending.cards.map((oid) => ({
    type: 'searchLibrary' as const,
    player: pending.player,
    found: oid,
  }));
  if (pending.mayFail) options.push({ type: 'searchLibrary', player: pending.player, found: null });
  return { kind: 'searchLibrary', player: pending.player, cards: pending.cards, options, complete: true };
}

function searchDestinationDecision(state: GameState): Decision {
  const pending = state.pendingSearch;
  if (pending === undefined) {
    throw new Error('searchDestinationDecision: no search destination is pending');
  }
  const options: Action[] = pending.taken.map((one) => ({
    type: 'chooseSearchDestination',
    player: pending.player,
    one,
  }));
  return {
    kind: 'searchDestination',
    player: pending.player,
    cards: pending.taken,
    options,
    complete: true,
  };
}

/**
 * `searchDecision` over the banked graveyard list.
 *
 * The candidates are read off `pending.cards` rather than re-derived from the
 * graveyards, for `answerHandDiscard`'s stated reason: the chooser is answering
 * the question they were asked, and a card that left a graveyard between the
 * pause and the answer is still a card they were offered. Re-deriving would
 * also make this function and `validateAction` two independent readings of one
 * rule.
 */
function graveyardChoiceDecision(state: GameState): Decision {
  const pending = state.pendingGraveyardChoice;
  if (pending === undefined) throw new Error('graveyardChoiceDecision: no graveyard choice is pending');
  const options: Action[] = pending.cards.map((oid) => ({
    type: 'chooseFromGraveyard' as const,
    player: pending.player,
    chosen: oid,
  }));
  options.push({ type: 'chooseFromGraveyard', player: pending.player, chosen: null });
  return { kind: 'graveyardChoice', player: pending.player, cards: pending.cards, options, complete: true };
}

/** Whether a frozen battlefield candidate still has the values the effect requires. */
export function isCurrentBattlefieldChoiceCandidate(
  state: GameState,
  pending: PendingBattlefieldChoice,
  candidate: PendingPermanentUntapChoice,
): boolean {
  const object = lookupObject(state.objects, candidate.oid);
  if (pending.moveAura !== undefined) {
    const aura = lookupObject(state.objects, pending.moveAura.auraOid);
    const hostOid = aura?.attachedTo;
    const host = hostOid === undefined ? undefined : lookupObject(state.objects, hostOid);
    return (
      object?.zone === 'battlefield' &&
      (object.incarnation ?? 0) === candidate.incarnation &&
      aura?.zone === 'battlefield' &&
      (aura.incarnation ?? 0) === pending.moveAura.auraIncarnation &&
      host?.zone === 'battlefield' &&
      candidate.oid !== host.oid &&
      controllerOf(state, candidate.oid) === controllerOf(state, host.oid) &&
      isAuraCard(aura.card) &&
      isLegalAuraHost(state, aura.card, candidate.oid) &&
      !isProtectedFrom(state, candidate.oid, aura.oid)
    );
  }
  return (
    object?.zone === 'battlefield' &&
    (object.incarnation ?? 0) === candidate.incarnation &&
    controllerOf(state, candidate.oid) === pending.player &&
    satisfiesTargetFilter(state, candidate.oid, pending.filter)
  );
}

function battlefieldChoiceDecision(state: GameState): Decision {
  const pending = state.pendingBattlefieldChoice;
  if (pending === undefined) throw new Error('battlefieldChoiceDecision: no battlefield choice is pending');
  const permanents = pending.permanents
    .filter((candidate) => isCurrentBattlefieldChoiceCandidate(state, pending, candidate))
    .map((candidate) => candidate.oid);
  return {
    kind: 'battlefieldChoice',
    player: pending.player,
    permanents,
    options: permanents.map((chosen): Action => ({
      type: 'chooseFromBattlefield',
      player: pending.player,
      chosen,
    })),
    complete: true,
  };
}

function soulbondPairDecision(state: GameState): Decision {
  const pending = state.pendingSoulbondPair;
  if (pending === undefined) throw new Error('soulbondPairDecision: no soulbond pairing is pending');
  const partners = currentSoulbondPartners(state, pending);
  return {
    kind: 'soulbondPair',
    player: pending.player,
    source: pending.sourceOid,
    partners,
    // Pairing is offered ahead of declining, so a policy that takes the first
    // option pairs, which is what every soulbond card is printed to want.
    options: [
      ...partners.map((partner): Action => ({
        type: 'chooseSoulbondPair',
        player: pending.player,
        partner,
      })),
      { type: 'chooseSoulbondPair', player: pending.player, partner: null },
    ],
    complete: true,
  };
}

/** Whether one frozen Populate candidate is still the same controlled creature token. */
export function isCurrentPopulateCandidate(
  state: GameState,
  pending: PendingPopulate,
  candidate: PendingPopulateCandidate,
): boolean {
  const object = lookupObject(state.objects, candidate.oid);
  return (
    object?.zone === 'battlefield' &&
    object.token &&
    (object.incarnation ?? 0) === candidate.incarnation &&
    controllerOf(state, candidate.oid) === pending.player &&
    isCreatureObject(state, candidate.oid)
  );
}

function populateDecision(state: GameState): Decision {
  const pending = state.pendingPopulate;
  if (pending === undefined) throw new Error('populateDecision: no Populate choice is pending');
  const tokens = pending.tokens
    .filter((candidate) => isCurrentPopulateCandidate(state, pending, candidate))
    .map((candidate) => candidate.oid);
  return {
    kind: 'populate',
    player: pending.player,
    tokens,
    options: tokens.map((token): Extract<Action, { type: 'choosePopulateToken' }> => ({
      type: 'choosePopulateToken',
      player: pending.player,
      token,
    })),
    complete: true,
  };
}

function entryCopyDecision(state: GameState): Decision {
  const pending = state.pendingEntryCopy;
  if (pending === undefined) throw new Error('entryCopyDecision: no entry-copy choice is pending');
  const copies = pending.creatures.map((copyOf): Action => ({
    type: 'chooseEntryCopy',
    player: pending.player,
    oid: pending.oid,
    copyOf,
  }));
  return {
    kind: 'entryCopy',
    player: pending.player,
    oid: pending.oid,
    creatures: pending.creatures,
    options: [...copies, { type: 'chooseEntryCopy', player: pending.player, oid: pending.oid, copyOf: null }],
    complete: true,
  };
}

function entryCounterDecision(state: GameState): Decision {
  const pending = state.pendingEntryCounterChoice;
  if (pending === undefined) throw new Error('entryCounterDecision: no entry counter choice is pending');
  return {
    kind: 'entryCounter',
    player: pending.player,
    oid: pending.oid,
    permanents: pending.permanents,
    options: pending.permanents.map((permanent): Action => ({
      type: 'chooseEntryCounterPermanent',
      player: pending.player,
      oid: pending.oid,
      permanent,
    })),
    complete: true,
  };
}

function entryCharacteristicsDecision(state: GameState): Decision {
  const pending = state.pendingEntryCharacteristicsChoice;
  if (pending === undefined) {
    throw new Error('entryCharacteristicsDecision: no entry characteristic choice is pending');
  }
  return {
    kind: 'entryCharacteristics',
    player: pending.player,
    oid: pending.oid,
    modes: pending.modes,
    options: pending.modes.map((_, mode): Action => ({
      type: 'chooseEntryCharacteristics',
      player: pending.player,
      oid: pending.oid,
      mode,
    })),
    complete: true,
  };
}

function entryOptionalCounterDecision(state: GameState): Decision {
  const pending = state.pendingEntryOptionalCounterChoice;
  if (pending === undefined) {
    throw new Error('entryOptionalCounterDecision: no optional entry counter choice is pending');
  }
  return {
    kind: 'entryOptionalCounter',
    player: pending.player,
    oid: pending.entry.oid,
    counter: pending.counter,
    count: pending.count,
    options: [true, false].map((accept): Action => ({
      type: 'chooseEntryOptionalCounter',
      player: pending.player,
      oid: pending.entry.oid,
      accept,
    })),
    complete: true,
  };
}

function entryRevealSubtypeDecision(state: GameState): Decision {
  const pending = state.pendingEntryRevealSubtypeChoice;
  if (pending === undefined) {
    throw new Error('entryRevealSubtypeDecision: no entry reveal choice is pending');
  }
  const decline: Extract<Action, { type: 'answerEntryRevealSubtype' }> = {
    type: 'answerEntryRevealSubtype',
    player: pending.player,
    oid: pending.entry.oid,
    reveal: false,
  };
  const reveal: Extract<Action, { type: 'answerEntryRevealSubtype' }> = { ...decline, reveal: true };
  return {
    kind: 'entryRevealSubtype',
    player: pending.player,
    oid: pending.entry.oid,
    subtype: pending.subtype,
    options: [reveal, decline],
    complete: true,
  };
}

function entryPayLifeDecision(state: GameState): Decision {
  const pending = state.pendingEntryPayLifeChoice;
  if (pending === undefined) {
    throw new Error('entryPayLifeDecision: no entry life-payment choice is pending');
  }
  const decline: Extract<Action, { type: 'chooseEntryPayLife' }> = {
    type: 'chooseEntryPayLife',
    player: pending.player,
    oid: pending.entry.oid,
    life: pending.life,
    pay: false,
  };
  const pay: Extract<Action, { type: 'chooseEntryPayLife' }> = { ...decline, pay: true };
  const forcedTapped = pending.forcedTapped === true || isEntryForcedTapped(state, pending.entry);
  return {
    kind: 'entryPayLife',
    player: pending.player,
    oid: pending.entry.oid,
    life: pending.life,
    ...(forcedTapped ? { forcedTapped: true as const } : {}),
    options: playerOf(state, pending.player).life < pending.life ? [decline] : [pay, decline],
    complete: true,
  };
}

function entryLandSacrificeDecision(state: GameState): Decision {
  const pending = state.pendingEntryLandSacrificeChoice;
  if (pending === undefined) throw new Error('entryLandSacrificeDecision: no entry sacrifice is pending');
  const cohort = state.pendingBattlefieldEntryBatch?.cohort ?? [pending.entry.oid];
  const lands = state.battlefield
    .filter(
      (oid) =>
        !cohort.includes(oid) &&
        controllerOf(state, oid) === pending.player &&
        hasCardType(state, oid, 'land') &&
        !getObject(state, oid).tapped,
    )
    .sort();
  const options: Action[] = lands.flatMap((left, index) =>
    lands.slice(index + 1).map((right): Action => ({
      type: 'chooseEntryLandSacrifice',
      player: pending.player,
      oid: pending.entry.oid,
      sacrifices: [left, right],
    })),
  );
  options.push({
    type: 'chooseEntryLandSacrifice',
    player: pending.player,
    oid: pending.entry.oid,
    sacrifices: null,
  });
  return {
    kind: 'entryLandSacrifice',
    player: pending.player,
    oid: pending.entry.oid,
    options,
    complete: true,
  };
}

function entryPlayerDecision(state: GameState): Decision {
  const pending = state.pendingEntryPlayerChoice;
  if (pending === undefined) throw new Error('entryPlayerDecision: no entry player choice is pending');
  const candidates =
    pending.opponentOnly === true
      ? state.players.filter((candidate) => candidate.id !== pending.player)
      : state.players;
  return {
    kind: 'entryPlayer',
    player: pending.player,
    oid: pending.oid,
    options: candidates.map((candidate): Action => ({
      type: 'chooseEntryPlayer',
      player: pending.player,
      oid: pending.oid,
      chosen: candidate.id,
    })),
    complete: true,
  };
}

function entryCreatureTypeDecision(state: GameState): Decision {
  const pending = state.pendingEntryCreatureTypeChoice;
  if (pending === undefined) {
    throw new Error('entryCreatureTypeDecision: no entry creature type choice is pending');
  }
  return {
    kind: 'entryCreatureType',
    player: pending.player,
    oid: pending.oid,
    options: CREATURE_TYPES.map((creatureType): Action => ({
      type: 'chooseEntryCreatureType',
      player: pending.player,
      oid: pending.oid,
      creatureType,
    })),
    complete: true,
  };
}

function entryBasicLandTypeDecision(state: GameState): Decision {
  const pending = state.pendingEntryBasicLandTypeChoice;
  if (pending === undefined) {
    throw new Error('entryBasicLandTypeDecision: no entry basic land type choice is pending');
  }
  return {
    kind: 'entryBasicLandType',
    player: pending.player,
    oid: pending.oid,
    options: BASIC_LAND_TYPES.map((basicLandType): Action => ({
      type: 'chooseEntryBasicLandType',
      player: pending.player,
      oid: pending.oid,
      basicLandType,
    })),
    complete: true,
  };
}

function entryColorsDecision(state: GameState): Decision {
  const pending = state.pendingEntryColorsChoice;
  if (pending === undefined) throw new Error('entryColorsDecision: no entry color choice is pending');
  const pairs =
    pending.pairs ??
    COLORS.flatMap((left, index) => COLORS.slice(index + 1).map((right) => [left, right] as const));
  const options: Action[] = pairs.map((colors) => ({
    type: 'chooseEntryColors' as const,
    player: pending.player,
    oid: pending.oid,
    colors,
  }));
  return { kind: 'entryColors', player: pending.player, oid: pending.oid, options, complete: true };
}

function entryAuraDecision(state: GameState): Decision {
  const pending = state.pendingEntryAuraChoice;
  if (pending === undefined) throw new Error('entryAuraDecision: no Aura entry choice is pending');
  return {
    kind: 'entryAura',
    player: pending.player,
    oid: pending.entry.oid,
    permanents: pending.permanents,
    options: pending.permanents.map((host): Action => ({
      type: 'chooseEntryAuraHost',
      player: pending.player,
      oid: pending.entry.oid,
      host,
    })),
    complete: true,
  };
}

function entryTimestampOrderDecision(state: GameState): Decision {
  const group = state.pendingBattlefieldEntryBatch?.timestampGroups?.find(
    (candidate) => candidate.remaining.length > 1,
  );
  if (group === undefined) {
    throw new Error('entryTimestampOrderDecision: no timestamp group is awaiting an answer');
  }
  return {
    kind: 'entryTimestampOrder',
    player: group.player,
    ordered: group.chosen,
    remaining: group.remaining,
    options: group.remaining.map((oid): Action => ({
      type: 'chooseEntryTimestampNext',
      player: group.player,
      oid,
    })),
    complete: true,
  };
}

/**
 * CR 701.17a's question over the banked candidate list.
 *
 * `legendRuleDecision`'s shape: one option per candidate, no "take none" arm,
 * because both rules are mandatory whenever a candidate exists — the empty
 * case never reaches a decision at all, resolved without a pause by
 * `applyResolutionEffects`. The candidates are read off `pending.permanents`
 * rather than re-derived from the battlefield, `graveyardChoiceDecision`'s
 * stated reason: the chooser answers the question they were asked, and a
 * permanent that left the battlefield between the pause and the answer is
 * still one they were offered.
 */
function permanentSacrificeDecision(state: GameState): Decision {
  const pending = state.pendingPermanentSacrifice;
  if (pending === undefined) throw new Error('permanentSacrificeDecision: no sacrifice is pending');
  const player = pending.player;
  return {
    kind: 'permanentSacrifice',
    player,
    permanents: pending.permanents,
    remaining: pending.remainingCount,
    options: pending.permanents.map((oid): Action => ({ type: 'sacrificePermanent', player, oid })),
    complete: true,
  };
}

export function isCurrentPermanentUntapCandidate(
  state: GameState,
  pending: PendingPermanentUntap,
  candidate: PendingPermanentUntapChoice,
): boolean {
  const object = lookupObject(state.objects, candidate.oid);
  return (
    object?.zone === 'battlefield' &&
    (object.incarnation ?? 0) === candidate.incarnation &&
    canUntapObject(state, candidate.oid) &&
    satisfiesTargetFilter(state, candidate.oid, pending.filter)
  );
}

function permanentUntapDecision(state: GameState): Decision {
  const pending = state.pendingPermanentUntap;
  if (pending === undefined) throw new Error('permanentUntapDecision: no permanent untap is pending');
  const player = pending.controller;
  const permanents = pending.permanents
    .filter((candidate) => isCurrentPermanentUntapCandidate(state, pending, candidate))
    .map((candidate) => candidate.oid);
  return {
    kind: 'permanentUntap',
    player,
    permanents,
    remaining: pending.remainingCount,
    options: [
      ...permanents.map((oid): Action => ({ type: 'choosePermanentToUntap', player, oid })),
      { type: 'choosePermanentToUntap', player, oid: null },
    ],
    complete: true,
  };
}

function cardNameDecision(state: GameState): Decision {
  const resolving = state.pendingCardNameChoice;
  const entering = state.pendingEntryCardNameChoice;
  if (resolving === undefined && entering === undefined) {
    throw new Error('cardNameDecision: no card-name choice is pending');
  }
  return {
    kind: 'cardName',
    player: resolving?.player ?? entering!.player,
    chosen: resolving?.chosen ?? [],
    input: { kind: 'text', label: 'Card name', minLength: 1, maxLength: MAX_CARD_NAME_LENGTH },
    options: [],
    complete: true,
  };
}

function namesKnownLand(state: GameState, name: string): boolean {
  const canonical = name.trim().normalize('NFKC').toLowerCase();
  if (new Set(['plains', 'island', 'swamp', 'mountain', 'forest']).has(canonical)) return true;
  return tableObjects(state.objects).some(
    (object) =>
      printedCardTypes(object.card).includes('land') &&
      object.card.name.trim().normalize('NFKC').toLowerCase() === canonical,
  );
}

function namesKnownCreature(state: GameState, name: string): boolean {
  const canonical = name.trim().normalize('NFKC').toLowerCase();
  return tableObjects(state.objects).some(
    (object) =>
      printedCardTypes(object.card).includes('creature') &&
      object.card.name.trim().normalize('NFKC').toLowerCase() === canonical,
  );
}

function namedZoneExileDecision(state: GameState): Decision {
  const pending = state.pendingNamedZoneExile;
  if (pending === undefined) throw new Error('namedZoneExileDecision: no named-zone exile is pending');
  return {
    kind: 'namedZoneExile',
    player: pending.player,
    targetPlayer: pending.targetPlayer,
    name: pending.name,
    cards: pending.candidates,
    chosen: pending.chosen,
    options: [
      ...pending.candidates.map((oid): Action => ({
        type: 'chooseNamedZoneExile',
        player: pending.player,
        oid,
      })),
      { type: 'chooseNamedZoneExile', player: pending.player, oid: null },
    ],
    complete: true,
  };
}

function damagePreventionDecision(state: GameState): Decision {
  const pending = state.pendingDamagePrevention;
  if (pending === undefined) {
    throw new Error('damagePreventionDecision: no prevention allocation is pending');
  }
  const source = pending.plan.sources[0];
  if (source === undefined) {
    throw new Error('damagePreventionDecision: no simultaneous source is awaiting allocation');
  }
  const { minimum, maximum } = damagePreventionRange(pending);
  const options: Action[] = [];
  for (let amount = minimum; amount <= maximum; amount += 1) {
    options.push({
      type: 'allocateDamagePrevention',
      player: pending.player,
      sourceOid: source.sourceOid,
      ...(source.recipient === undefined ? {} : { recipient: source.recipient }),
      amount,
    });
  }
  return {
    kind: 'damagePrevention',
    player: pending.player,
    effectId: pending.plan.effectId,
    source,
    remaining: pending.remainingAmount,
    options,
    complete: true,
  };
}

/**
 * Take it or leave it (CR 601.2c), `optionalTriggerDecision`'s shape for a
 * spell: the two options are always both, in this order, for the same reason
 * — a "you may" spell whose only legal answer was "yes" would be an ordinary
 * spell wearing the word.
 */
/**
 * Pay it or take it (CR 118.8), `mayDecision`'s shape for a toll. Two options,
 * always both: `spellAwaitingUnless` has already established that the payer can
 * afford the price, and a question whose only answer is "no" is not one this
 * kernel asks.
 */
function unlessDecision(pending: TolledStackObject): Decision {
  const player = pending.payer;
  const oid = pending.entry.oid;
  return {
    kind: 'unless',
    player,
    oid,
    cost: pending.cost,
    ...(pending.kind === 'returnOwnedCreatureUnlessOpponentPaysLife' ||
    (pending.kind === 'ward' && pending.lifeCost > 0)
      ? { lifeCost: pending.lifeCost }
      : {}),
    ...((pending.kind === 'ward' && pending.discardCards > 0) ||
    (pending.kind === 'counterTriggeringSpellOrAbility' && (pending.discardCards ?? 0) > 0)
      ? { discardCards: pending.discardCards! }
      : {}),
    targets: pending.entry.targets,
    options: [
      { type: 'answerUnless', player, oid, pay: true },
      { type: 'answerUnless', player, oid, pay: false },
    ],
    complete: true,
  };
}

function mayDecision(pending: SpellOnStack): Decision {
  const player = pending.chooser;
  const oid = pending.entry.oid;
  return {
    kind: 'may',
    player,
    oid,
    targets: pending.entry.targets,
    options: [
      { type: 'answerMay', player, oid, accept: true },
      { type: 'answerMay', player, oid, accept: false },
    ],
    complete: true,
  };
}

/**
 * The cards a selection may still name: the ones after the last one it named.
 *
 * The restriction is what collapses the k! orderings of one set to one path of
 * answers. Choosing three of twelve one card at a time offers six routes to the
 * same three cards if any card may come next, and then two identical games
 * record different integers; taking them in hand order leaves exactly one.
 */
function selectionPool(hand: readonly ObjectId[], chosen: readonly ObjectId[]): readonly ObjectId[] {
  const last = chosen[chosen.length - 1];
  if (last === undefined) return hand;
  const at = hand.indexOf(last);
  // Unreachable: a selection in progress names cards out of the hand it is
  // chosen from, and nothing moves them until the selection finishes.
  if (at < 0) throw new Error(`selectionPool: ${last} was chosen but is not in the hand`);
  return hand.slice(at + 1);
}

/**
 * Every answer to "choose `count` of these", either as whole selections or one
 * card at a time.
 *
 * `mtg-cs8t` steps 1 and 2. A discard and the London mulligan's bottoming are
 * one `combinations` call each, which is binomial in the hand: twelve cards
 * discarding five is C(12,5) = 792 against a cap of 512, so 280 legal discards
 * used to have no index and no surface could submit them. A bigger cap buys
 * nothing — it is a memory bound over a binomial — so the question shrinks
 * instead of the answer being truncated.
 *
 * **The unit is the question rather than the position**, the hybrid `mtg-tb7v`
 * installed at the three combat sites: while the whole remaining space fits
 * under the cap every selection is listed, in the order `combinations` has
 * always produced, so every committed recording still means what it meant. Only
 * past the cap does the list become "which card goes next", asked against the
 * cards after the last one chosen and against nothing else.
 *
 * A step is offered only when the selection can still be finished from it: a
 * card so late in the hand that too few follow it cannot start a legal
 * selection, and an option that cannot be completed is a trap the session
 * contract forbids (`@mtg/engine`'s `checkBackend` plays a game by taking
 * `options[0]`). The pool is in hand order, so once too few cards follow one,
 * too few follow every card after it.
 */
function selectionAnswers(
  hand: readonly ObjectId[],
  count: number,
  chosen: readonly ObjectId[],
  cap: number,
): readonly (readonly ObjectId[])[] {
  const pool = selectionPool(hand, chosen);
  const owed = count - chosen.length;
  const enumerated = combinations(pool, owed, cap);
  if (enumerated.complete) return enumerated.items.map((rest) => [...chosen, ...rest]);
  const steps: (readonly ObjectId[])[] = [];
  for (const [index, oid] of pool.entries()) {
    if (pool.length - index < owed) break;
    steps.push([...chosen, oid]);
  }
  return steps;
}

/**
 * CR 103.4: every way to answer the opening hand.
 *
 * `discardDecision`'s shape with one option added. The keeps are every choice of
 * which cards go to the bottom — the same `selectionAnswers` a discard asks,
 * because "give up N of these" is the same question — and the mulligan is one
 * more option after them, offered only while another one could still change what
 * this seat keeps (`canMulligan`). Keeps come first so that the answer a player
 * gives most often is the one at the top of the list; the mulligan is last for
 * the same reason, and it stays last at every step of a bottoming asked one card
 * at a time, because abandoning a hand is an answer to the same question and not
 * a different one.
 *
 * A seat that has mulliganed as far as the rules allow is left with keeps alone,
 * which is a decision with one option when nothing has been drawn to choose
 * between. That is still a question and not a skip: it is the moment the hand is
 * accepted, and the log records it as one.
 *
 * `complete` is unconditionally true. A step list is one option per card that
 * can still start a legal bottoming, which is linear in the hand rather than
 * binomial in it, so no cap can bite on it.
 */
function mulliganDecision(state: GameState, player: PlayerId, cap: number): Decision {
  const seat = playerOf(state, player);
  const count = cardsToBottom(state, player);
  const options: Action[] = selectionAnswers(seat.hand, count, state.pendingSelection ?? [], cap).map(
    (bottom): Action => ({ type: 'keepHand', player, bottom }),
  );
  if (canMulligan(state, player)) options.push({ type: 'mulligan', player });
  return {
    kind: 'mulligan',
    player,
    mulligans: seat.mulligans,
    count,
    hand: seat.hand,
    options,
    complete: true,
  };
}

function openingHandActionDecision(state: GameState, player: PlayerId): Decision {
  const cards = eligibleOpeningHandActionCards(state, player);
  return {
    kind: 'openingHandAction',
    player,
    cards,
    options: [
      ...cards.map((oid): Action => ({ type: 'chooseOpeningHandAction', player, oid })),
      { type: 'chooseOpeningHandAction', player, oid: null },
    ],
    complete: true,
  };
}

/**
 * CR 704.5j: keep one of these, and the rest go to their owners' graveyards.
 *
 * The options are the candidates in entry order, which is the order the board is
 * drawn in and the order every other enumeration in this file uses. It is a
 * presentation order and nothing more now that the pick is a real answer — the
 * rule used to *be* that order, and a bot or a player that takes option 0 is
 * choosing what the kernel used to choose for them rather than being handed it.
 */
export interface TriggerOrderEntry {
  readonly source: ObjectId;
  readonly condition: string;
  readonly index: number;
}

function triggerOrderDecision(state: GameState): Decision {
  const pending = state.pendingTriggerOrder;
  if (pending === undefined) throw new Error('pendingDecision: no trigger order is pending');
  const entry = (trigger: {
    readonly sourceOid: ObjectId;
    readonly condition: string;
    readonly index: number;
  }): TriggerOrderEntry => ({
    source: trigger.sourceOid,
    condition: trigger.condition,
    index: trigger.index,
  });
  return {
    kind: 'triggerOrder',
    player: pending.player,
    ordered: pending.ordered.map(entry),
    remaining: pending.remaining.map(entry),
    options: pending.remaining.map((_, position): Action => ({
      type: 'chooseTriggerNext',
      player: pending.player,
      position,
    })),
    complete: true,
  };
}

function legendRuleDecision(collision: LegendCollision): Decision {
  const player = collision.controller;
  return {
    kind: 'legendRule',
    player,
    name: collision.name,
    candidates: collision.candidates,
    options: collision.candidates.map((oid): Action => ({ type: 'keepLegend', player, oid })),
    complete: true,
  };
}

/**
 * CR 514.1: which cards go, when a hand is over the maximum size.
 *
 * `selectionAnswers` carries the shape and the argument; the two selection sites
 * differ only in which action a chosen set is spelled as. `complete` is
 * unconditionally true here for the same reason it is at the mulligan.
 */
function discardDecision(state: GameState, player: PlayerId, cap: number): Decision {
  const hand = playerOf(state, player).hand;
  const count = cleanupDiscardCount(state, player);
  const options = selectionAnswers(hand, count, state.pendingSelection ?? [], cap).map((oids): Action => ({
    type: 'discard',
    player,
    oids,
  }));
  return { kind: 'discard', player, count, hand, options, complete: true };
}

/**
 * CR 701.8: which cards a resolution takes out of a hand.
 *
 * The third caller of `selectionAnswers`, and the first where the hand being
 * selected from is not necessarily the selecting seat's. That changes nothing
 * about the enumeration — "choose `count` of these" has one shape — and it is
 * the reason the selection helper takes a hand rather than reading one off a
 * player.
 *
 * The hand comes off the pending record rather than off the player, because
 * the chooser under a `chooseDiscard` is answering about the cards CR 701.16a
 * showed them and a hand that has changed since would offer a card nobody saw.
 * `complete` is unconditionally true for the reason it is at the other two
 * sites: past the cap the list becomes one option per card, which is linear.
 *
 * It comes off `choosable` rather than `cards`, which is the record's two lists
 * read the way its docblock says to read them: this is the decision surface, so
 * it carries the cards that may be named, and Duress's revealed creature is not
 * one of them. What the chooser was *shown* is the other list, un-concealed by
 * `visibility.ts` and reported in the `handRevealed` event — a surface that
 * wants to draw the whole hand with the refused cards grayed out reads it
 * there, and gets a `hand` here that no caller can build an illegal answer out
 * of.
 */
function handDiscardDecision(state: GameState, cap: number): Decision {
  const pending = state.pendingHandDiscard;
  if (pending === undefined) throw new Error('handDiscardDecision: no discard is pending');
  const chosen = state.pendingSelection ?? [];
  const unlessSingleOids = pending.unlessSingleOids;
  const rawMulti = selectionAnswers(pending.choosable, pending.count, chosen, cap);
  const multi =
    unlessSingleOids !== undefined && chosen.length === 0
      ? rawMulti.filter((oids) => !(oids.length === 1 && unlessSingleOids.includes(oids[0]!)))
      : rawMulti;
  const singles =
    unlessSingleOids !== undefined && chosen.length === 0
      ? unlessSingleOids.map((oid): readonly ObjectId[] => [oid])
      : [];
  const options = [...singles, ...multi].map((oids): Action => ({
    type: 'chooseDiscards',
    player: pending.player,
    oids,
  }));
  return {
    kind: 'handDiscard',
    player: pending.player,
    owner: pending.owner,
    count: pending.count,
    hand: pending.choosable,
    ...(unlessSingleOids === undefined ? {} : { unlessSingleOids }),
    revealed: pending.revealed,
    options,
    complete: true,
  };
}

function revealedHandChoiceDecision(state: GameState): Decision {
  const pending = state.pendingRevealedHandChoice;
  if (pending === undefined) {
    throw new Error('revealedHandChoiceDecision: no revealed-hand choice is pending');
  }
  const privatePlacement =
    pending.outcome.kind === 'putOntoBattlefield' ||
    pending.outcome.kind === 'putUpToSevenPermanentsOntoBattlefield';
  const mayDecline = privatePlacement || pending.outcome.kind === 'mayCastWithoutPayingManaCost';
  const options: readonly Action[] = [
    ...(mayDecline
      ? [{ type: 'chooseFromRevealedHand', player: pending.player, chosen: null } as const]
      : []),
    ...pending.choosable.map((chosen): Action => ({
      type: 'chooseFromRevealedHand',
      player: pending.player,
      chosen,
    })),
  ];
  return {
    kind: 'revealedHandChoice',
    player: pending.player,
    owner: pending.owner,
    ...(privatePlacement ? { privatePlacement: true } : {}),
    cards: pending.choosable,
    options,
    complete: true,
  };
}

function targetEqual(left: Target | null, right: Target | null): boolean {
  if (left === null || right === null) return left === right;
  return sameTarget(left, right);
}

function uniqueTargets(targets: readonly Target[]): readonly Target[] {
  return targets.filter(
    (target, index) => targets.findIndex((candidate) => sameTarget(candidate, target)) === index,
  );
}

function spellTargetContext(state: GameState): {
  readonly entry: GameState['stack'][number];
  readonly card: Card;
  readonly effects: readonly Effect[];
  readonly controller: PlayerId;
  readonly source: ObjectId | Card;
} | null {
  const pending = state.pendingSpellTargets;
  if (pending === undefined) return null;
  const entry = state.stack.find((candidate) => candidate.oid === pending.spell);
  if (entry === undefined || entry.ability !== null) return null;
  const card = spellCard(state, entry);
  if (card === null) return null;
  // Overload replacements are untargeted by construction, so a copied or
  // redirected overloaded spell can never open this target-changing decision.
  if (entry.castingCost === 'overload') return null;
  return {
    entry,
    card,
    effects: spellEffectsFor(card, entry.mode, 'ordinary', entry.kicked),
    controller: pending.operation === 'copySpell' ? pending.controller : entry.controller,
    source: entry.copiedSpell?.card ?? entry.oid,
  };
}

function spellMultiTargetOptions(
  state: GameState,
  context: NonNullable<ReturnType<typeof spellTargetContext>>,
  cap: number,
): Enumerated<Readonly<Record<number, readonly Target[]>> | undefined> {
  const original = context.entry.multiTargets;
  if (original === undefined) return { items: [undefined], complete: true };
  let maps: Readonly<Record<number, readonly Target[]>>[] = [{}];
  let complete = true;
  for (const [rawIndex, prior] of Object.entries(original)) {
    const index = Number(rawIndex);
    const effect = context.effects[index];
    if (effect === undefined) return { items: [], complete: true };
    const isPair =
      isTargetedFight(effect) ||
      isTargetedBite(effect) ||
      (effect.kind === 'moveCounter' && effect.destination === 'otherTargetSameController');
    const rawChoices = isPair
      ? cartesian(
          [
            uniqueTargets([
              ...(prior[0] === undefined ? [] : [prior[0]]),
              ...multipleTargetCandidates(state, effect, context.controller, context.source, 0),
            ]),
            uniqueTargets([
              ...(prior[1] === undefined ? [] : [prior[1]]),
              ...multipleTargetCandidates(state, effect, context.controller, context.source, 1),
            ]),
          ],
          cap,
        )
      : combinations(
          uniqueTargets([
            ...prior,
            ...multipleTargetCandidates(state, effect, context.controller, context.source),
          ]),
          prior.length,
          cap,
        );
    const choices =
      (isTargetedFight(effect) || isTargetedBite(effect)) && effect.target.distinct === true
        ? {
            ...rawChoices,
            items: rawChoices.items.filter(
              (pair) => pair[0] !== undefined && pair[1] !== undefined && !sameTarget(pair[0], pair[1]),
            ),
          }
        : effect.kind === 'moveCounter' && effect.destination === 'otherTargetSameController'
          ? {
              ...rawChoices,
              items: rawChoices.items.filter(
                (pair) =>
                  pair[0]?.kind === 'permanent' &&
                  pair[1]?.kind === 'permanent' &&
                  pair[0].oid !== pair[1].oid &&
                  controllerOf(state, pair[0].oid) === controllerOf(state, pair[1].oid),
              ),
            }
          : rawChoices;
    if (!choices.complete) complete = false;
    const grown: Readonly<Record<number, readonly Target[]>>[] = [];
    for (const prefix of maps) {
      for (const chosen of choices.items) {
        if (grown.length >= cap) {
          complete = false;
          break;
        }
        grown.push({ ...prefix, [index]: chosen });
      }
      if (grown.length >= cap) break;
    }
    maps = grown;
  }
  return { items: maps, complete };
}

function spellTargetsDecision(state: GameState, cap: number): Decision {
  const pending = state.pendingSpellTargets;
  const context = spellTargetContext(state);
  if (pending === undefined || context === null) {
    throw new Error('spellTargetsDecision: no target spell is pending');
  }
  const legal = isAuraCard(context.card)
    ? targetChoicesFor(state, context.card, context.controller, context.entry.oid)
    : targetChoicesForEffects(
        state,
        context.effects,
        context.controller,
        context.source,
        undefined,
        context.entry.x,
      );
  const choices = legal.map((slot, index) => {
    const prior = context.entry.targets[index] ?? null;
    const withPrior = [prior, ...slot];
    return withPrior.filter(
      (target, at) => withPrior.findIndex((candidate) => targetEqual(candidate, target)) === at,
    );
  });
  const targetOptions = cartesian(choices, cap);
  const multiOptions = spellMultiTargetOptions(state, context, cap);
  const options: Action[] = [];
  let complete = targetOptions.complete && multiOptions.complete;
  for (const targets of targetOptions.items) {
    if (!honoursDistinctSlots(context.effects, targets)) continue;
    for (const multiTargets of multiOptions.items) {
      if (options.length >= cap) {
        complete = false;
        break;
      }
      options.push({
        type: 'chooseSpellTargets',
        player: pending.player,
        oid: pending.spell,
        targets,
        ...(multiTargets === undefined ? {} : { multiTargets }),
        ...(context.entry.damageAllocations === undefined
          ? {}
          : { damageAllocations: context.entry.damageAllocations }),
      });
    }
  }
  return {
    kind: 'spellTargets',
    player: pending.player,
    oid: pending.spell,
    targets: context.entry.targets,
    ...(context.entry.multiTargets === undefined ? {} : { multiTargets: context.entry.multiTargets }),
    ...(context.entry.damageAllocations === undefined
      ? {}
      : { damageAllocations: context.entry.damageAllocations }),
    options,
    complete,
  };
}

function freeCastDecision(state: GameState, cap: number): Decision {
  const pending = state.pendingFreeCast;
  if (pending === undefined) throw new Error('freeCastDecision: no free cast is pending');
  const castCap = pending.optional === true ? Math.max(0, cap - 1) : cap;
  const candidateOids = pending.copyCandidates?.map((candidate) => candidate.oid) ??
    pending.originalCandidates?.map((candidate) => candidate.oid) ?? [pending.oid];
  const casts = candidateOids.reduce<Enumerated<Action>>(
    (all, oid) => {
      const candidate = pendingFreeCastCandidate(state, pending, oid);
      if (candidate === null) return all;
      const next = (
        pending.miracle === true
          ? miracleOptionsForCard
          : pending.paid === true
            ? paidCastOptionsForCard
            : freeCastOptionsForCard
      )(state, pending.player, oid, candidate.card, castCap - all.items.length);
      return { items: [...all.items, ...next.items], complete: all.complete && next.complete };
    },
    { items: [], complete: true },
  );
  const options: readonly Action[] =
    pending.optional === true
      ? [{ type: 'declineFreeCast', player: pending.player, oid: pending.oid }, ...casts.items]
      : casts.items;
  return {
    kind: 'freeCast',
    player: pending.player,
    oid: pending.oid,
    optional: pending.optional === true,
    options,
    complete: casts.complete,
  };
}

/**
 * The decision the kernel is currently blocked on, or `null` when the game is
 * over.
 *
 * The `awaiting` switch is exhaustive over `AwaitKind` rather than falling
 * through to the priority branch, and that is the guard the two trigger stops
 * needed: a kind the switch does not answer would silently produce the priority
 * decision from a state where nobody holds priority, which is a wrong question
 * rather than a crash. `assertNever` turns the omission into a compile error.
 */
export function pendingDecision(state: GameState, cap: number = DEFAULT_ENUMERATION_CAP): Decision | null {
  if (lastAsked !== null && lastAsked.state === state && lastAsked.cap === cap) return lastAsked.decision;
  const decision = enumerateDecision(state, cap);
  lastAsked = { state, cap, decision };
  return decision;
}

/**
 * The last answer, because a driver asks for the decision and `reduce` then
 * asks again for the same position, twice (`validateAction` and the
 * mandatory-loop watch). States are immutable, so the same object always has
 * the same decision.
 */
let lastAsked: {
  readonly state: GameState;
  readonly cap: number;
  readonly decision: Decision | null;
} | null = null;

function enumerateDecision(state: GameState, cap: number): Decision | null {
  if (state.result !== null) return null;
  const returning =
    state.commander?.redirect?.oid ??
    (state.turn.awaiting === 'commanderReturn' ? state.commander?.returns[0] : undefined);
  if (returning !== undefined) {
    const player = getObject(state, returning).owner;
    return {
      kind: 'commanderReturn',
      player,
      options: [true, false].map((returnToCommand) => ({
        type: 'chooseCommanderReturn',
        player,
        returnToCommand,
      })),
      complete: true,
    };
  }
  if (state.pendingManaCombination !== undefined) {
    const pending = state.pendingManaCombination;
    return {
      kind: 'priority',
      player: pending.player,
      options: pending.colors.map((color): Action => ({
        type: 'activateManaAbility',
        player: pending.player,
        oid: pending.sourceOid,
        color,
      })),
      complete: true,
    };
  }
  const { awaiting, awaitingPlayer, priority } = state.turn;
  if (awaiting !== null && awaitingPlayer !== null) {
    switch (awaiting) {
      case 'mulligan':
        return mulliganDecision(state, awaitingPlayer, cap);
      case 'optionalSacrifice': {
        const pending = state.pendingOptionalSacrifice;
        if (pending === undefined) throw new Error('no optional sacrifice is pending');
        const permanents = pending.permanents
          .map(({ oid }) => oid)
          .filter((oid) => optionalSacrificeCandidate(state, pending, oid));
        return {
          kind: 'optionalSacrifice',
          player: pending.player,
          permanents,
          options: [
            { type: 'chooseOptionalSacrifice', player: pending.player, oid: null },
            ...permanents.map((oid): Action => ({
              type: 'chooseOptionalSacrifice',
              player: pending.player,
              oid,
            })),
          ],
          complete: true,
        };
      }
      case 'openingHandAction':
        return openingHandActionDecision(state, awaitingPlayer);
      case 'attackers':
        return attackerDecision(state, awaitingPlayer, cap);
      case 'blockers':
        return blockerDecision(state, awaitingPlayer, cap);
      case 'blockerOrder':
        return orderDecision(state, awaitingPlayer, cap);
      case 'attackerOrder':
        return attackerOrderDecision(state, awaitingPlayer, cap);
      case 'discard':
        return discardDecision(state, awaitingPlayer, cap);
      case 'handDiscard':
        return handDiscardDecision(state, cap);
      case 'revealedHandChoice':
        return revealedHandChoiceDecision(state);
      case 'triggerMode': {
        const pending = triggerAwaitingMode(state);
        if (pending === null) throw new Error('pendingDecision: no trigger on the stack owes a mode');
        return triggerModeDecision(state, pending);
      }
      case 'triggerTargets': {
        const pending = triggerAwaitingTargets(state);
        // Unreachable through `reduce`, which sets this only when the entry is
        // there and clears it the moment the entry answers. It throws rather
        // than falling through to priority, because the fall-through would ask
        // the wrong player a question the position does not pose.
        if (pending === null) throw new Error('pendingDecision: no trigger on the stack owes targets');
        return triggerTargetsDecision(state, pending, cap);
      }
      case 'pluralTargets':
        return pluralTargetsDecision(state);
      case 'damageAllocation':
        return damageAllocationDecision(state);
      case 'miracleReveal':
        return miracleRevealDecision(state);
      case 'optionalTrigger': {
        const pending = optionalTriggerOnTop(state);
        if (pending === null) throw new Error('pendingDecision: no optional trigger is resolving');
        return optionalTriggerDecision(state, pending);
      }
      case 'may': {
        if (state.pendingMayLoot !== undefined) {
          const pending = state.pendingMayLoot;
          const options: Action[] = [
            { type: 'answerMay', player: pending.player, oid: pending.sourceOid, accept: true },
            { type: 'answerMay', player: pending.player, oid: pending.sourceOid, accept: false },
          ];
          return {
            kind: 'may',
            player: pending.player,
            oid: pending.sourceOid,
            targets: [],
            options,
            complete: true,
          };
        }
        const pending = spellAwaitingMay(state);
        // Unreachable through `reduce`, which raises this only from
        // `stack.ts`'s `awaitMay` and clears it the moment the spell answers.
        if (pending === null) throw new Error('pendingDecision: no spell is awaiting a "you may" answer');
        return mayDecision(pending);
      }
      case 'unless': {
        const pending = stackAwaitingUnless(state);
        // Unreachable through `reduce`, which raises this only from
        // `stack.ts`'s `awaitUnless` and clears it the moment the toll answers.
        if (pending === null)
          throw new Error('pendingDecision: no stack object is awaiting an "unless" answer');
        return unlessDecision(pending);
      }
      case 'legendRule': {
        const collision = pendingLegendCollision(state);
        // Unreachable through `reduce`, which raises this only from a board in
        // violation and clears it with the answer that ends the violation.
        if (collision === null) throw new Error('pendingDecision: no legend rule collision is pending');
        return legendRuleDecision(collision);
      }
      case 'triggerOrder':
        return triggerOrderDecision(state);
      case 'scry':
        return scryDecision(state);
      case 'protectionColor': {
        const pending = state.pendingProtectionColorChoice;
        if (pending === undefined) throw new Error('pendingDecision: no protection color is pending');
        return {
          kind: 'protectionColor',
          player: pending.player,
          oid: pending.oid,
          colors: pending.colors,
          options: pending.colors.map((color) => ({
            type: 'chooseProtectionColor' as const,
            player: pending.player,
            color,
          })),
          complete: true,
        };
      }
      case 'basicLandType': {
        const pending = state.pendingBasicLandTypeChoice;
        if (pending === undefined) throw new Error('pendingDecision: no basic land type is pending');
        return {
          kind: 'basicLandType',
          player: pending.player,
          oid: pending.oid,
          landTypes: pending.landTypes,
          options: pending.landTypes.map((landType) => ({
            type: 'chooseBasicLandType' as const,
            player: pending.player,
            landType,
          })),
          complete: true,
        };
      }
      case 'grantKeyword': {
        const pending = state.pendingGrantKeywordChoice;
        if (pending === undefined) throw new Error('pendingDecision: no grant keyword is pending');
        return {
          kind: 'grantKeyword',
          player: pending.player,
          oid: pending.oid,
          keywords: pending.keywords,
          options: pending.keywords.map((keyword) => ({
            type: 'chooseGrantKeyword' as const,
            player: pending.player,
            keyword,
          })),
          complete: true,
        };
      }
      case 'dredge': {
        const pending = state.pendingDredge;
        if (pending === undefined) throw new Error('pendingDecision: no dredge choice is pending');
        return {
          kind: 'dredge',
          player: pending.player,
          candidates: pending.candidates,
          options: [
            { type: 'chooseDredge' as const, player: pending.player, oid: null },
            ...pending.candidates.map((candidate) => ({
              type: 'chooseDredge' as const,
              player: pending.player,
              oid: candidate.oid,
            })),
          ],
          complete: true,
        };
      }
      case 'damageSource': {
        const pending = state.pendingDamageSourceChoice;
        if (pending === undefined) throw new Error('pendingDecision: no damage source is pending');
        return {
          kind: 'damageSource',
          player: pending.player,
          sources: pending.sources,
          options: pending.sources.map((oid) => ({
            type: 'chooseDamageSource' as const,
            player: pending.player,
            oid,
          })),
          complete: true,
        };
      }
      case 'tapOrUntap': {
        const pending = state.pendingTapOrUntap;
        if (pending === undefined) throw new Error('pendingDecision: no tap-or-untap choice is pending');
        return {
          kind: 'tapOrUntap',
          player: pending.controller,
          oid: pending.oid,
          options: (['tap', 'untap', 'decline'] as const).map((choice) => ({
            type: 'chooseTapOrUntap',
            player: pending.controller,
            choice,
          })),
          complete: true,
        };
      }
      case 'linkedExileCreature': {
        const pending = state.pendingLinkedExileCreature;
        if (pending === undefined) {
          throw new Error('pendingDecision: no linked exile creature choice is pending');
        }
        return {
          kind: 'linkedExileCreature',
          player: pending.controller,
          candidates: pending.candidates,
          options: pending.candidates.map((oid) => ({
            type: 'chooseLinkedExileCreature' as const,
            player: pending.controller,
            oid,
          })),
          complete: true,
        };
      }
      case 'resolutionChoice': {
        const pending = state.pendingResolutionChoice;
        if (pending === undefined) throw new Error('pendingDecision: no resolution choice is pending');
        return {
          kind: 'resolutionChoice',
          player: pending.player,
          prompt: pending.prompt,
          options: pending.options.map((option) => ({
            type: 'answerResolutionChoice',
            player: pending.player,
            option,
          })),
          complete: true,
        };
      }
      case 'adjustCounterKind': {
        const pending = state.pendingCounterKindAdjustment;
        const counter = pending?.remainingKinds[0];
        if (pending === undefined || counter === undefined) {
          throw new Error('pendingDecision: no counter-kind adjustment is pending');
        }
        return {
          kind: 'adjustCounterKind',
          player: pending.controller,
          oid: pending.oid,
          counter,
          options: (['add', 'remove'] as const).map((direction) => ({
            type: 'adjustCounterKind',
            player: pending.controller,
            oid: pending.oid,
            counter,
            direction,
          })),
          complete: true,
        };
      }
      case 'payEnergy': {
        const pending = state.pendingPayEnergy;
        if (pending === undefined) throw new Error('pendingDecision: no energy choice is pending');
        const options: Action[] =
          pending.mode === 'optional' || pending.mode === 'targetManaValueGainControl'
            ? pending.cost === 0
              ? [{ type: 'payEnergy', player: pending.controller, amount: 0 }]
              : [
                  { type: 'payEnergy', player: pending.controller, amount: 0 },
                  { type: 'payEnergy', player: pending.controller, amount: pending.cost },
                ]
            : pending.mode === 'unlessSacrificeSelf'
              ? pending.autoDecline
                ? [{ type: 'payEnergy', player: pending.controller, amount: 0 }]
                : [
                    { type: 'payEnergy', player: pending.controller, amount: 0 },
                    { type: 'payEnergy', player: pending.controller, amount: pending.cost },
                  ]
              : Array.from({ length: pending.max - pending.min + 1 }, (_, i) => ({
                  type: 'payEnergy' as const,
                  player: pending.controller,
                  amount: pending.min + i,
                }));
        return {
          kind: 'payEnergy',
          player: pending.controller,
          options,
          complete: true,
        };
      }
      case 'payXReveal': {
        const pending = state.pendingPayXReveal;
        if (pending === undefined) throw new Error('pendingDecision: no pay-X reveal choice is pending');
        const options: Action[] = Array.from({ length: pending.maxX + 1 }, (_, x) => ({
          type: 'payXReveal' as const,
          player: pending.controller,
          x,
        }));
        return {
          kind: 'payXReveal',
          player: pending.controller,
          maxX: pending.maxX,
          options,
          complete: true,
        };
      }
      case 'manaColor': {
        const pending = state.pendingManaColorChoice;
        if (pending === undefined) throw new Error('pendingDecision: no mana color is pending');
        return {
          kind: 'manaColor',
          player: pending.player,
          colors: pending.colors,
          options: pending.colors.map((color) => ({
            type: 'chooseManaColor' as const,
            player: pending.player,
            color,
          })),
          complete: true,
        };
      }
      case 'topLibraryOrder':
      case 'topLibraryShuffle':
      case 'topLibrarySelect':
      case 'topLibraryPartition':
      case 'topLibraryPile':
        return topLibraryDecision(state);
      case 'searchLibrary':
        return searchDecision(state);
      case 'searchDestination':
        return searchDestinationDecision(state);
      case 'graveyardChoice':
        return graveyardChoiceDecision(state);
      case 'battlefieldChoice':
        return battlefieldChoiceDecision(state);
      case 'soulbondPair':
        return soulbondPairDecision(state);
      case 'populate':
        return populateDecision(state);
      case 'permanentSacrifice':
        return permanentSacrificeDecision(state);
      case 'permanentPiles': {
        const pending = state.pendingPermanentPiles;
        if (pending === undefined) throw new Error('permanentPiles: no pile choice is pending');
        const player = pending.phase === 'separate' ? pending.separator : pending.target;
        const next =
          pending.phase === 'separate'
            ? (pending.permanents[pending.pileA.length + pending.pileB.length] ?? null)
            : null;
        return {
          kind: 'permanentPiles',
          player,
          phase: pending.phase,
          next,
          piles: [pending.pileA, pending.pileB],
          options:
            next === null
              ? [0, 1].map((pile) => ({ type: 'chooseSacrificePile', player, pile: pile as 0 | 1 }))
              : [0, 1].map((pile) => ({
                  type: 'assignPermanentToPile',
                  player,
                  oid: next,
                  pile: pile as 0 | 1,
                })),
          complete: true,
        };
      }
      case 'permanentToKeep': {
        const pending = state.pendingPermanentToKeep;
        const group = pending?.groups[0];
        if (pending === undefined || group === undefined) throw new Error('no permanent keep group');
        const permanents = group.permanents
          .filter(({ oid, incarnation }) => {
            const object = lookupObject(state.objects, oid);
            return (
              object?.zone === 'battlefield' &&
              (object.incarnation ?? 0) === incarnation &&
              controllerOf(state, oid) === pending.player &&
              hasCardType(state, oid, group.cardType)
            );
          })
          .map(({ oid }) => oid);
        return {
          kind: 'permanentToKeep',
          player: pending.player,
          cardType: group.cardType,
          permanents,
          options: permanents.map((oid) => ({ type: 'choosePermanentToKeep', player: pending.player, oid })),
          complete: true,
        };
      }
      case 'permanentUntap':
        return permanentUntapDecision(state);
      case 'proliferate': {
        const pending = state.pendingProliferate!;
        const player = pending.controller;
        return {
          kind: 'proliferate',
          player,
          options: [
            ...pending.candidates
              .filter((choice) => !pending.selected.some((selected) => sameTarget(selected, choice)))
              .map((choice) => ({ type: 'chooseProliferate' as const, player, choice })),
            { type: 'chooseProliferate', player, choice: null },
          ],
          complete: true,
        };
      }
      case 'entryCopy':
        return entryCopyDecision(state);
      case 'entryCounter':
        return entryCounterDecision(state);
      case 'entryAura':
        return entryAuraDecision(state);
      case 'entryTimestampOrder':
        return entryTimestampOrderDecision(state);
      case 'entryCharacteristics':
        return entryCharacteristicsDecision(state);
      case 'entryOptionalCounter':
        return entryOptionalCounterDecision(state);
      case 'entryPayLife':
        return entryPayLifeDecision(state);
      case 'entryRevealSubtype':
        return entryRevealSubtypeDecision(state);
      case 'entryLandSacrifice':
        return entryLandSacrificeDecision(state);
      case 'entryPlayer':
        return entryPlayerDecision(state);
      case 'entryCreatureType':
        return entryCreatureTypeDecision(state);
      case 'entryBasicLandType':
        return entryBasicLandTypeDecision(state);
      case 'entryColors':
        return entryColorsDecision(state);
      case 'spellTargets':
        return spellTargetsDecision(state, cap);
      case 'freeCast':
        return freeCastDecision(state, cap);
      case 'damagePrevention':
        return damagePreventionDecision(state);
      case 'cardName':
        return cardNameDecision(state);
      case 'namedZoneExile':
        return namedZoneExileDecision(state);
      case 'commanderReturn':
        return null;
      case 'exertChoice': {
        const oid = state.combat.pendingExerts?.[0];
        if (oid === undefined) return null;
        return {
          kind: 'exertChoice',
          player: awaitingPlayer,
          oid,
          options: [
            { type: 'chooseExert', player: awaitingPlayer, exert: true },
            { type: 'chooseExert', player: awaitingPlayer, exert: false },
          ],
          complete: true,
        };
      }
      default:
        return assertNever(awaiting, 'pendingDecision');
    }
  }
  if (priority !== null) return priorityDecision(state, priority, cap);
  return null;
}

export function ownedDecision(state: GameState, cap: number = DEFAULT_ENUMERATION_CAP): Decision | null {
  const decision = pendingDecision(state, cap);
  if (decision === null) return null;
  return {
    ...decision,
    options: [...decision.options, { type: 'concede', player: decision.player }],
  } as Decision;
}

/** Flat list of legal actions; empty when the kernel is not waiting on anyone. */
export function legalActions(state: GameState, cap: number = DEFAULT_ENUMERATION_CAP): readonly Action[] {
  return ownedDecision(state, cap)?.options ?? [];
}

function validateCast(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  targets: readonly (Target | null)[],
  x?: number,
  mode?: number,
  multiTargets?: Readonly<Record<number, readonly Target[]>>,
  damageAllocations?: DamageAllocations,
  castingCost?: CastingCostChoice,
  sacrifices: readonly ObjectId[] = [],
  discards: readonly ObjectId[] = [],
  face?: CastFaceChoice,
  convoke?: Extract<Action, { type: 'castSpell' }>['convoke'],
  kicked?: number,
  lifePaid: readonly Color[] = [],
  delve?: Extract<Action, { type: 'castSpell' }>['delve'],
  exiles: readonly ObjectId[] = [],
  reveals: readonly ObjectId[] = [],
  exiledFromGraveyard: readonly ObjectId[] = [],
  replicate?: number,
  buyback?: true,
  tappedPermanents: readonly ObjectId[] = [],
  improvise?: Extract<Action, { type: 'castSpell' }>['improvise'],
  returnPermanents: readonly ObjectId[] = [],
  spliceOids: readonly ObjectId[] = [],
  kickerBranch?: 'first' | 'second' | 'both',
): string | null {
  const object = tryObject(state, oid);
  const freeCast = castingCost === 'withoutMana';
  const pending = state.pendingFreeCast;
  const miracleCast = castingCost === 'miracle' && pending?.miracle === true;
  if (pending?.miracle === true && pending.oid === oid && !miracleCast) {
    return 'this card may be cast only for its miracle cost now';
  }
  const candidate =
    (freeCast || pending?.paid === true || miracleCast) && pending?.player === player
      ? pendingFreeCastCandidate(state, pending, oid)
      : null;
  const effectFreeCast = candidate === null ? undefined : pending;
  const fromPermissionExile =
    object !== undefined && freeCast && mayCastExiledCardWithoutMana(state, player, oid);
  const fromPlayExile =
    object !== undefined && !freeCast && object.zone === 'exile' && mayCastExiledCard(state, player, oid);
  const fromAdventureExile =
    (object?.zone === 'exile' && object.adventureCaster === player && !freeCast) || fromPlayExile;
  if (
    face === true &&
    !fromPermissionExile &&
    !fromPlayExile &&
    effectFreeCast?.paid !== true &&
    effectFreeCast?.cascade === undefined &&
    (object?.zone !== 'hand' || effectFreeCast !== undefined)
  ) {
    return 'an Adventure spell must be cast from your hand';
  }
  const physical = candidate?.card ?? object?.card;
  if (face === 'modalBack' && (physical === undefined || modalBackFaceOf(physical) === null)) {
    return 'that card has no modal back face';
  }
  const split = physical !== undefined && isSpellCard(physical) ? physical.splitSpell : undefined;
  const splitRoom = physical !== undefined && isSplitRoom(physical) ? physical.splitRoom : undefined;
  if (
    split !== undefined ||
    splitRoom !== undefined ||
    (face !== undefined && face !== true && face !== 'modalBack')
  ) {
    if (splitRoom !== undefined) {
      if (object === undefined || (face !== 0 && face !== 1)) {
        return 'a Room split card needs a valid door half';
      }
    } else {
      if (split === undefined || object === undefined || (face !== 0 && face !== 1 && face !== 'both')) {
        return 'a split spell needs a valid half';
      }
      if (
        !splitCastChoices(
          object.zone,
          object.owner === player,
          split.aftermath === true,
          split.fuse === true,
          effectFreeCast !== undefined || fromPermissionExile || fromPlayExile,
        ).includes(face)
      ) {
        return 'that split spell half cannot be cast from this zone';
      }
    }
  }
  const fromLibraryTop =
    !freeCast && object?.zone === 'library' && libraryTopCreatureCastable(state, player) === oid;
  const fromAftermath = split?.aftermath === true && face === 1 && object?.zone === 'graveyard';
  const fromFlashback =
    (castingCost === 'flashback' || castingCost === 'grantedFlashback') &&
    object?.zone === 'graveyard' &&
    object.owner === player &&
    physical !== undefined &&
    isCastable(physical) &&
    effectiveFlashbackCost(state, oid, physical, castingCost) !== undefined;
  const fromRetrace =
    castingCost === 'retrace' &&
    object?.zone === 'graveyard' &&
    object.owner === player &&
    physical !== undefined &&
    isCastable(physical) &&
    cardHasRetrace(state, player, physical);
  const fromJumpStart =
    castingCost === 'jumpStart' &&
    object?.zone === 'graveyard' &&
    object.owner === player &&
    physical !== undefined &&
    (physical.kind === 'instant' || physical.kind === 'sorcery') &&
    physical.jumpStart === true;
  const fromForetell =
    !freeCast && castingCost === 'foretell' && object !== undefined && canCastForetold(state, player, object);
  const fromMadness =
    !freeCast && castingCost === 'madness' && object !== undefined && canCastMadness(player, object);
  const fromDisturb =
    !freeCast && castingCost === 'disturb' && object !== undefined && canCastDisturb(player, object);
  const fromEscape =
    castingCost === 'escape' &&
    object?.zone === 'graveyard' &&
    object.owner === player &&
    physical !== undefined &&
    isCastable(physical) &&
    physical.escape !== undefined;
  const fromGraveyardPermission =
    !freeCast &&
    castingCost !== 'flashback' &&
    castingCost !== 'grantedFlashback' &&
    castingCost !== 'retrace' &&
    castingCost !== 'jumpStart' &&
    castingCost !== 'escape' &&
    object?.zone === 'graveyard' &&
    physical !== undefined &&
    isCastable(physical) &&
    (hasTemporaryGraveyardCastPermission(state, player, oid) ||
      (object.owner === player && mayCastFromGraveyard(state, player, oid, physical)));
  if (
    object !== undefined &&
    (object.zone === 'graveyard' || object.zone === 'library') &&
    staticPlayerRuleApplies(state, player, 'cantCastSpellsFromGraveyardsOrLibraries')
  ) {
    return "players can't cast spells from graveyards or libraries";
  }
  if (effectFreeCast !== undefined) {
    if (object === undefined || object.zone !== effectFreeCast.from) {
      return `card is not in ${effectFreeCast.from}`;
    }
  } else {
    if (
      object === undefined ||
      (!fromAdventureExile &&
        !fromPermissionExile &&
        !fromAftermath &&
        !fromFlashback &&
        !fromRetrace &&
        !fromJumpStart &&
        !fromEscape &&
        !fromForetell &&
        !fromMadness &&
        !fromDisturb &&
        !fromGraveyardPermission &&
        !fromLibraryTop &&
        (object.zone !== 'hand' || object.owner !== player) &&
        !(object.zone === 'command' && state.commander?.cards[player] === oid && !freeCast))
    ) {
      return 'card is not in your hand';
    }
    if (
      (fromAftermath || fromFlashback || fromGraveyardPermission) &&
      staticPlayerRuleApplies(state, player, 'cantCastOrActivateFromGraveyards')
    ) {
      return "players can't cast spells from graveyards";
    }
    if (
      freeCast &&
      !fromPermissionExile &&
      !freeCastFromHandPermissionApplies(state, player) &&
      !(physical !== undefined && isCastable(physical) && mayPayZeroForSpell(state, player, physical, oid))
    ) {
      return 'this card is not awaiting a cast without paying its mana cost and no live permission allows it';
    }
  }
  const card = face === undefined ? physical! : castFaceOf(physical!, face);
  if (card === null) return 'this card has no Adventure spell';
  if (!isCastable(card)) return 'lands are played, not cast';
  const castingCard = castingCost === 'bestow' ? (bestowAuraOf(card) ?? card) : card;
  if (effectFreeCast?.cascade !== undefined && manaValue(card.manaCost) >= effectFreeCast.cascade.manaValue) {
    return 'Cascade cannot cast a spell without lesser mana value';
  }
  if (effectFreeCast === undefined && !fromMadness) {
    const timingError = castTimingError(state, player, oid, castingCard);
    if (timingError !== undefined) return timingError;
  } else if (effectFreeCast === undefined && fromMadness) {
    const permissionError = castPermissionError(state, player);
    if (permissionError !== undefined) return permissionError;
    const restrictionError = cardCastingRestrictionError(state, player, oid, castingCard);
    if (restrictionError !== undefined) return restrictionError;
  } else {
    const permissionError = castPermissionError(state, player);
    if (permissionError !== undefined) return permissionError;
    const restrictionError = cardCastingRestrictionError(state, player, oid, castingCard);
    if (restrictionError !== undefined) return restrictionError;
  }
  const overloadChosen = castingCost === 'overload';
  const hasGraveyardExileX = spellExileFromGraveyardRequirement(card, castingCost ?? 'mana') === 'X';
  const hasPayXLife = spellPayXLifeRequirement(card, castingCost ?? 'mana');
  const selectedHasX =
    (overloadChosen && (card.kind === 'instant' || card.kind === 'sorcery')
      ? card.overload?.cost.hasX === true
      : (castingCost === 'flashback' || castingCost === 'grantedFlashback') &&
          (card.kind === 'instant' || card.kind === 'sorcery')
        ? effectiveFlashbackCost(state, oid, card, castingCost)?.hasX === true
        : castingCost === 'escape'
          ? card.escape?.mana.hasX === true
          : castingCost === 'foretell'
            ? foretellAbilityOf(card)?.cost.hasX === true
            : castingCost === 'madness'
              ? madnessAbilityOf(card)?.cost.hasX === true
              : castingCost === 'disturb'
                ? disturbAbilityOf(card)?.cost.hasX === true
                : castingCost === 'miracle' && (card.kind === 'instant' || card.kind === 'sorcery')
                  ? card.miracle?.hasX === true
                  : card.manaCost.hasX) ||
    hasGraveyardExileX ||
    hasPayXLife;
  const chorusExtraManaAllowed =
    card.kind === 'creature' &&
    !selectedHasX &&
    staticPlayerRuleApplies(state, player, 'creatureSpellsMayPayExtraManaForCounters');
  if (selectedHasX && x === undefined) return 'this cost needs an announced X';
  if (!selectedHasX && !chorusExtraManaAllowed && x !== undefined) return 'this cost has no X to announce';
  if (freeCast && card.manaCost.hasX && x !== undefined && x !== 0) {
    return 'X must be 0 when casting without paying mana';
  }
  // CR 107.3f announces X as a whole number, and `MAX_CHOSEN_X` is this
  // kernel's hostile-input ceiling on it. All four conditions are checked
  // here rather than downstream because `resolveX` is deliberately total —
  // it clamps a negative value into 0 and folds a fractional one straight
  // into `generic` — so an unchecked announcement does not fail, it silently
  // becomes a different spell. `xOptionsFor` offers the same range.
  if (x !== undefined && (!Number.isInteger(x) || x < 0 || x > MAX_CHOSEN_X)) {
    return `X must be an integer between 0 and ${MAX_CHOSEN_X}`;
  }
  if (card.modes === undefined) {
    if (mode !== undefined) return 'this spell has no modes to choose';
  } else {
    if (mode === undefined) return 'this spell is modal and needs a chosen mode';
    const picked = selectedSpellModes(card, mode);
    if (picked === undefined) return 'mode is out of range';
    if ((card.kind === 'instant' || card.kind === 'sorcery') && card.modalBonus !== undefined) {
      const unlocked = modalBonusConditionHolds(state, player, card.modalBonus.condition, kicked);
      if (!unlocked && picked.length > 1) {
        return 'extra modal choices require the bonus condition';
      }
      if (
        unlocked &&
        !card.modalBonus.optional &&
        card.modalBonus.unlockedMax !== 'anyNumber' &&
        picked.length !== card.modalBonus.unlockedMax
      ) {
        return 'this spell requires choosing both modes when its condition is met';
      }
    }
    if ((card.kind === 'instant' || card.kind === 'sorcery') && card.conditionalModes !== undefined) {
      const met = conditionalModesConditionMet(state, player, card, kicked);
      const cond = card.conditionalModes;
      if (!met && picked.length !== 1) {
        return 'conditional modal upgrade condition is not met';
      }
      if (met) {
        const ok =
          cond.optional === true
            ? picked.length === 1 || (picked.length >= cond.min && picked.length <= cond.max)
            : picked.length >= cond.min && picked.length <= cond.max;
        if (!ok) return 'chosen mode count does not match conditional modal rule';
      }
    }
  }
  if (
    castingCost !== undefined &&
    castingCost !== 'mana' &&
    castingCost !== 'alternative' &&
    castingCost !== 'overload' &&
    castingCost !== 'bestow' &&
    castingCost !== 'flashback' &&
    castingCost !== 'grantedFlashback' &&
    castingCost !== 'retrace' &&
    castingCost !== 'jumpStart' &&
    castingCost !== 'escape' &&
    castingCost !== 'miracle' &&
    castingCost !== 'evoke' &&
    castingCost !== 'foretell' &&
    castingCost !== 'madness' &&
    castingCost !== 'disturb' &&
    castingCost !== 'mutate' &&
    castingCost !== 'withoutMana'
  ) {
    return 'this spell has an unknown casting-cost choice';
  }
  if (!freeCast) {
    if (
      castingCost === undefined &&
      (card.alternativeCost !== undefined ||
        card.keywordAbilities?.some((ability) => ability.kind === 'dash') === true ||
        ((card.kind === 'instant' || card.kind === 'sorcery') && card.overload !== undefined))
    ) {
      return 'this spell needs a casting-cost choice';
    }
  }
  const selected = castingCost ?? 'mana';
  const bestowAura = selected === 'bestow' && face === undefined ? bestowAuraOf(card) : null;
  if (selected === 'bestow' && bestowAura === null) return 'this spell has no Bestow casting cost';
  if (lifePaid.length > 0) {
    if (selected !== 'mana') return 'Phyrexian life payment applies only to the printed mana cost';
    if (settlePhyrexian(card.manaCost, lifePaid) === null)
      return 'that Phyrexian payment names a pip this cost does not print';
    if (playerOf(state, player).life < 2 * lifePaid.length) return 'you cannot pay that much life';
  }
  if (kicked !== undefined) {
    if (card.kicker === undefined) return 'this spell has no kicker to pay';
    if (!Number.isInteger(kicked) || kicked < 1) return 'a kicker is paid a positive whole number of times';
    if (
      kicked > 1 &&
      card.kicker.multi !== true &&
      card.kicker.xCantBeZero !== true &&
      !(kicked === 2 && card.kicker.secondCost !== undefined)
    ) {
      return 'this kicker can be paid only once';
    }
    if (convoke !== undefined) return 'this cast cannot combine kicker with a Convoke payment';
  }
  if (convoke !== undefined && (!spellHasConvoke(state, player, card) || freeCast || convoke.length === 0)) {
    return 'this cast does not have a Convoke payment';
  }
  if (delve !== undefined && (card.delve !== true || delve.length === 0)) {
    return 'this cast does not have a Delve payment';
  }
  if (improvise !== undefined && (!cardHasImprovise(state, player, card) || improvise.length === 0)) {
    return 'this cast does not have an Improvise payment';
  }
  if (improvise !== undefined && convoke !== undefined) {
    const convokedSet = new Set(convoke.map(({ oid: creatureOid }) => creatureOid));
    if (improvise.some((artifactOid) => convokedSet.has(artifactOid))) {
      return 'one permanent cannot pay both Convoke and Improvise';
    }
  }
  if (replicate !== undefined) {
    if (freeCast || selected === 'overload') return 'this cast cannot pay a replicate cost';
    if (!Number.isInteger(replicate) || replicate < 1) {
      return 'a replicate cost is paid a positive whole number of times';
    }
    if (replicateUnitCost(state, player, card, x) === undefined) {
      return 'this spell has no replicate cost to pay';
    }
  }
  if (buyback === true) {
    if (freeCast || selected === 'overload') return 'this cast cannot pay a buyback cost';
    if (card.buyback === undefined) return 'this spell has no buyback cost to pay';
    if (card.buyback.payLife !== undefined) {
      if (!canPayLifeOrSacrificeCreatureForCost(state)) {
        return "players can't pay life to cast spells";
      }
      if (playerOf(state, player).life < card.buyback.payLife) {
        return `you cannot pay ${String(card.buyback.payLife)} life`;
      }
    }
  }
  const canPayCast = (targetCount = 0, chosenTargets?: readonly (Target | null)[]): boolean => {
    const optionalSacReduction =
      (selected !== 'alternative' &&
      card.additionalCost !== undefined &&
      'optionalSacrificeAnyNumberForManaReduction' in card.additionalCost
        ? sacrifices.length *
          card.additionalCost.optionalSacrificeAnyNumberForManaReduction.reductionPerSacrificed
        : 0) +
      (selected !== 'alternative' &&
      card.additionalCost !== undefined &&
      'optionalExileFromGraveyardForManaReduction' in card.additionalCost
        ? (exiledFromGraveyard ?? []).length *
          card.additionalCost.optionalExileFromGraveyardForManaReduction.reductionPerExiled
        : 0);
    let cost = selectedCastingManaCost(
      state,
      player,
      card,
      x,
      selected,
      targetCount,
      oid,
      kicked ?? 0,
      lifePaid,
      replicate ?? 0,
      chosenTargets,
      (reveals?.length ?? 0) > 0,
      buyback === true,
      isEntwinedChoice(card, mode),
      optionalSacReduction,
      mode,
      kickerBranch,
    );
    if (spliceOids.length > 0) {
      for (const sOid of spliceOids) {
        const sObj = tryObject(state, sOid);
        const sCard = sObj?.card;
        if (
          sCard !== undefined &&
          (sCard.kind === 'instant' || sCard.kind === 'sorcery') &&
          sCard.splice !== undefined
        ) {
          cost = {
            ...cost,
            generic: cost.generic + sCard.splice.cost.generic,
            W: cost.W + sCard.splice.cost.W,
            U: cost.U + sCard.splice.cost.U,
            B: cost.B + sCard.splice.cost.B,
            R: cost.R + sCard.splice.cost.R,
            G: cost.G + sCard.splice.cost.G,
          };
        }
      }
    }
    const afterConvoke = convoke === undefined ? cost : costAfterConvoke(state, player, cost, convoke);
    const afterDelve =
      delve === undefined || afterConvoke === null
        ? afterConvoke
        : costAfterDelve(state, player, oid, afterConvoke, delve);
    const remaining =
      improvise === undefined || afterDelve === null
        ? afterDelve
        : costAfterImprovise(state, player, afterDelve, improvise);
    const tappedSources = [
      ...(convoke?.map(({ oid: creatureOid }) => creatureOid) ?? []),
      ...(improvise ?? []),
      ...(tappedPermanents ?? []),
    ];
    return (
      remaining !== null &&
      canPay(
        state,
        player,
        remaining,
        tappedSources.length === 0 ? undefined : tappedSources,
        castingCard,
        oid,
        (kicked ?? 0) > 0,
      )
    );
  };
  if (!freeCast && selected === 'mana' && card.noManaCost === true) {
    return 'this spell has no mana cost and cannot be cast by paying its mana cost';
  }
  if (
    selected === 'alternative' &&
    card.alternativeCost === undefined &&
    card.keywordAbilities?.some((ability) => ability.kind === 'dash') !== true
  ) {
    return 'this spell has no alternative casting cost to choose';
  }
  if (
    selected === 'overload' &&
    ((card.kind !== 'instant' && card.kind !== 'sorcery') || card.overload === undefined)
  ) {
    return 'this spell has no overload casting cost to choose';
  }
  if (
    selected === 'miracle' &&
    (!miracleCast || (card.kind !== 'instant' && card.kind !== 'sorcery') || card.miracle === undefined)
  ) {
    return 'miracle casts a revealed card with miracle as its linked trigger resolves';
  }
  if (
    selected === 'evoke' &&
    card.keywordAbilities?.some((ability) => ability.kind === 'evoke') !== true &&
    !hasGrantedElementalEvokeFour(state, player, oid, card)
  ) {
    return 'this spell has no evoke cost';
  }
  if ((selected === 'flashback' || selected === 'grantedFlashback') && !fromFlashback) {
    return "flashback casts a card with flashback from its owner's graveyard";
  }
  if (selected === 'retrace' && !fromRetrace) {
    return "retrace casts a card with retrace from its owner's graveyard";
  }
  if (selected === 'jumpStart' && !fromJumpStart) {
    return "jump-start casts a card with jump-start from its owner's graveyard";
  }
  if (selected === 'escape' && !fromEscape) {
    return "escape casts a card with escape from its owner's graveyard";
  }
  if (selected === 'foretell' && !fromForetell) {
    return 'foretell casts a foretold card from exile on a later turn';
  }
  if (
    selected === 'flashback' &&
    (card.kind === 'instant' || card.kind === 'sorcery') &&
    card.flashbackCost?.payLife !== undefined
  ) {
    if (!canPayLifeOrSacrificeCreatureForCost(state)) {
      return "players can't pay life to cast spells";
    }
    if (playerOf(state, player).life < card.flashbackCost.payLife) {
      return `you cannot pay ${String(card.flashbackCost.payLife)} life`;
    }
  }
  if (hasPayXLife && x !== undefined && x > 0) {
    if (!canPayLifeOrSacrificeCreatureForCost(state)) {
      return "players can't pay life to cast spells";
    }
    if (playerOf(state, player).life < x) {
      return `you cannot pay ${String(x)} life`;
    }
  }
  if (selected === 'alternative' && card.alternativeCost !== undefined) {
    if (card.alternativeCost.kind === 'conditionalMana') {
      if (!alternativeCostConditionMet(state, player, card.alternativeCost.condition)) {
        return 'the alternative casting cost condition is not met';
      }
    } else if (card.alternativeCost.kind === 'payLife') {
      if (
        card.alternativeCost.condition !== undefined &&
        !alternativeCostConditionMet(state, player, card.alternativeCost.condition)
      ) {
        return 'the alternative casting cost condition is not met';
      }
      if (!canPayLifeOrSacrificeCreatureForCost(state)) {
        return "players can't pay life to cast spells";
      }
      if (playerOf(state, player).life < card.alternativeCost.payLife) {
        return `you cannot pay ${String(card.alternativeCost.payLife)} life`;
      }
    } else if (card.alternativeCost.kind === 'exileFromHand') {
      if (card.alternativeCost.notYourTurn === true && state.turn.active === player) {
        return "this alternative cost can only be paid when it's not your turn";
      }
      if (card.alternativeCost.payLife !== undefined) {
        if (!canPayLifeOrSacrificeCreatureForCost(state)) {
          return "players can't pay life to cast spells";
        }
        if (playerOf(state, player).life < card.alternativeCost.payLife) {
          return `you cannot pay ${String(card.alternativeCost.payLife)} life`;
        }
      }
      const candidates =
        card.alternativeCost.manaValueEqualsX === true
          ? exileCandidatesForManaValue(state, player, oid, card.alternativeCost.color, x)
          : exileCandidates(state, player, oid, card.alternativeCost.color);
      if (candidates.length < (card.alternativeCost.count ?? 1)) {
        return card.alternativeCost.manaValueEqualsX === true
          ? `you have no ${card.alternativeCost.color} card with mana value ${String(x)} in hand to exile`
          : `not enough ${card.alternativeCost.color} cards in hand to exile`;
      }
    } else if (card.alternativeCost.kind === 'returnPermanentToHand') {
      const altFilter = card.alternativeCost.filter;
      const needed = card.alternativeCost.count;
      if (returnPermanents.length > 0) {
        if (returnPermanents.length !== needed || new Set(returnPermanents).size !== needed) {
          return `must return ${String(needed)} distinct matching permanent(s) you control`;
        }
        for (const rOid of returnPermanents) {
          if (
            !state.battlefield.includes(rOid) ||
            controllerOf(state, rOid) !== player ||
            !satisfiesTargetFilter(state, rOid, altFilter)
          ) {
            return `${rOid} is not a matching permanent you control`;
          }
        }
      } else {
        const available = state.battlefield.filter(
          (candidate) =>
            controllerOf(state, candidate) === player && satisfiesTargetFilter(state, candidate, altFilter),
        ).length;
        if (available < needed) {
          return 'not enough matching permanents to return to hand for alternative cost';
        }
      }
    } else if (card.alternativeCost.kind === 'manaAndTapMatching') {
      if (
        card.alternativeCost.condition !== undefined &&
        !alternativeCostConditionMet(state, player, card.alternativeCost.condition)
      ) {
        return 'the alternative casting cost condition is not met';
      }
      const available = state.battlefield.filter(
        (candidate) =>
          controllerOf(state, candidate) === player &&
          !getObject(state, candidate).tapped &&
          satisfiesTargetFilter(
            state,
            candidate,
            card.alternativeCost!.kind === 'manaAndTapMatching'
              ? card.alternativeCost!.tapMatching.filter
              : {},
          ),
      ).length;
      if (available < card.alternativeCost.tapMatching.count) {
        return 'not enough untapped matching permanents for alternative cost';
      }
    } else {
      if (
        card.alternativeCost.condition !== undefined &&
        !alternativeCostConditionMet(state, player, card.alternativeCost.condition)
      ) {
        return 'the alternative casting cost condition is not met';
      }
      if (card.alternativeCost.payLife !== undefined) {
        if (!canPayLifeOrSacrificeCreatureForCost(state)) {
          return "players can't pay life to cast spells";
        }
        if (playerOf(state, player).life < card.alternativeCost.payLife) {
          return `you cannot pay ${String(card.alternativeCost.payLife)} life`;
        }
      }
    }
  }
  if (spliceOids.length > 0) {
    if (new Set(spliceOids).size !== spliceOids.length) {
      return 'cannot splice the same card twice onto one spell';
    }
    for (const sOid of spliceOids) {
      if (sOid === oid) return 'cannot splice a spell onto itself';
      const sObj = tryObject(state, sOid);
      if (sObj?.zone !== 'hand' || sObj.owner !== player) {
        return 'spliced cards must be in your hand';
      }
      if (
        (sObj.card.kind !== 'instant' && sObj.card.kind !== 'sorcery') ||
        sObj.card.splice === undefined ||
        !card.subtypes.includes(sObj.card.splice.subtype)
      ) {
        return 'spliced card does not match this spell subtype';
      }
    }
  }
  const additionalPayment = validateSpellSacrifices(
    state,
    player,
    card,
    selected,
    sacrifices,
    buyback,
    kicked,
    object.zone === 'graveyard',
    isEntwinedChoice(card, mode),
  );
  if (additionalPayment !== null) return additionalPayment;
  const discardPayment = validateSpellDiscards(state, player, oid, card, selected, discards, buyback, mode);
  if (discardPayment !== null) return discardPayment;
  const tapPayment = validateSpellTaps(state, player, card, selected, tappedPermanents, mode);
  if (tapPayment !== null) return tapPayment;
  const exilePayment = validateSpellExiles(state, player, oid, card, selected, exiles, x);
  if (exilePayment !== null) return exilePayment;
  const revealPayment = validateSpellReveals(state, player, oid, card, selected, reveals);
  if (revealPayment !== null) return revealPayment;
  const graveyardExilePayment = validateSpellExileFromGraveyard(
    state,
    player,
    oid,
    card,
    selected,
    exiledFromGraveyard,
    delve,
  );
  if (graveyardExilePayment !== null) return graveyardExilePayment;
  const aura = bestowAura ?? (isAuraCard(card) ? card : null);
  if (aura !== null) {
    if (multiTargets !== undefined || damageAllocations !== undefined) {
      return 'an Aura has no plural target choices or damage allocations';
    }
    if (targets.length !== 1) return 'an Aura chooses exactly one target';
    const target = targets[0];
    if (aura.aura.enchant === 'player' || aura.aura.enchant === 'opponent') {
      if (target === undefined || target === null || target.kind !== 'player') {
        return 'an enchant-player Aura targets a player';
      }
      if (aura.aura.enchant === 'opponent' && target.player === player) {
        return 'an enchant-opponent Aura targets an opponent';
      }
      if (!canPlayerBeTargetedBy(state, target.player, player, bestowAura ?? oid)) {
        return 'an enchant-player Aura targets a legal player';
      }
      return canPayCast() ? null : 'cannot pay the mana cost';
    }
    if (target === undefined || target === null || target.kind !== 'permanent') {
      return 'an Aura targets a permanent allowed by its enchant restriction';
    }
    if (
      !isLegalAuraHost(state, aura, target.oid, player) ||
      (aura.aura.cantCastTargetingUntapped === true &&
        lookupObject(state.objects, target.oid)?.tapped !== true) ||
      !canBeTargetedBy(state, target.oid, bestowAura ?? oid, player)
    ) {
      return 'an Aura targets a permanent allowed by its enchant restriction';
    }
    return canPayCast() ? null : 'cannot pay the mana cost';
  }
  if (selected === 'mutate') {
    const mutateAbility =
      face === undefined && card.kind === 'creature'
        ? card.keywordAbilities?.find((ability) => ability.kind === 'mutate')
        : undefined;
    if (mutateAbility === undefined) return 'this spell has no Mutate casting cost';
    if (multiTargets !== undefined || damageAllocations !== undefined) {
      return 'a mutating creature spell has no plural target choices or damage allocations';
    }
    if (targets.length !== 1)
      return 'a mutating creature spell targets exactly one non-Human creature you own';
    const target = targets[0];
    if (target === undefined || target === null || target.kind !== 'permanent') {
      return 'a mutating creature spell targets a non-Human creature you own';
    }
    const targetObj = lookupObject(state.objects, target.oid);
    if (
      targetObj === undefined ||
      targetObj.zone !== 'battlefield' ||
      targetObj.owner !== player ||
      !isCreatureObject(state, target.oid) ||
      hasSubtype(state, target.oid, 'Human') ||
      !canBeTargetedBy(state, target.oid, oid, player)
    ) {
      return 'a mutating creature spell targets a non-Human creature you own';
    }
    return canPayCast() ? null : 'cannot pay the mana cost';
  }
  if (selected === 'overload') {
    if (multiTargets !== undefined || damageAllocations !== undefined) {
      return 'an overloaded spell has no plural target choices or damage allocations';
    }
    const effects = spellEffectsFor(card, null, 'overload');
    if (targets.length !== effects.length || targets.some((target) => target !== null)) {
      return 'an overloaded spell requires one untargeted slot per replacement effect';
    }
    return canPayCast() ? null : 'cannot pay the mana cost';
  }
  const effects = spellEffectsFor(card, mode ?? null, 'ordinary', kicked);
  const source = face === undefined ? oid : card;
  if (targets.length !== effects.length) return 'one target slot per effect is required';
  const pluralError = validatePluralTargets(
    state,
    effects,
    targets,
    multiTargets,
    damageAllocations,
    player,
    source,
    oid,
  );
  if (pluralError !== null) return pluralError;
  for (const [index, effect] of effects.entries()) {
    // A plural target slot (`count` or `anyNumber`)
    // is chosen through `multiTargets`, not `targets` — `matchesTargetKind`
    // treats a `null` `targetCreature` target as absent rather than as "zero
    // of up to two", so routing it through the ordinary single-target check
    // below would reject the empty and one-target choices the wording is
    // written to allow. CR 601.2c governs submission here: every named
    // member must be legal right now and no two may name the same object,
    // the all-or-nothing sibling of CR 608.2b's resolution-time partial
    // survival (`stack.ts`'s `planResolution`).
    if (isPluralTargetEffect(effect)) continue;
    if (!isTargetStillLegal(state, effect, targets, index, player, source, undefined, x)) {
      return `illegal target for effect ${index}`;
    }
  }
  const targetCount = countTargetInstances(targets, multiTargets);
  if (!canPayCast(targetCount, targets)) {
    return 'cannot pay the mana cost';
  }
  return null;
}

function validateBeginCast(
  state: GameState,
  action: Extract<Action, { type: 'beginCastSpell' }>,
): string | null {
  const object = tryObject(state, action.oid);
  const pending =
    action.castingCost === 'withoutMana' || state.pendingFreeCast?.paid === true
      ? state.pendingFreeCast
      : undefined;
  const physical =
    pending === undefined ? object?.card : pendingFreeCastCandidate(state, pending, action.oid)?.card;
  if (physical === undefined) return 'card is not a castable card in the expected zone';
  const face = actionCastFace(action);
  const card = face === undefined ? physical : castFaceOf(physical, face);
  if (card === null || !isCastable(card)) return 'card is not a castable card in the expected zone';
  if (action.castingCost === 'overload') return 'an overloaded spell has no plural target choice to stage';
  if (card.modes === undefined && action.mode !== undefined) return 'this spell has no modes to choose';
  if (
    card.modes !== undefined &&
    (action.mode === undefined || selectedSpellModes(card, action.mode) === undefined)
  ) {
    return 'this spell needs a valid mode';
  }
  const effects = spellEffectsFor(card, action.mode ?? null, 'ordinary', action.kicked);
  if (!hasPluralTargets(effects)) return 'this spell has no plural target choice to stage';
  const minimum = minimumPluralChoice(state, effects, action.player, face === undefined ? action.oid : card);
  if (minimum === null) return 'this spell cannot satisfy its minimum plural target count';
  return validateCast(
    state,
    action.player,
    action.oid,
    action.targets,
    action.x,
    action.mode,
    minimum.multiTargets,
    minimum.damageAllocations,
    action.castingCost,
    action.sacrifices ?? [],
    action.discards ?? [],
    face,
    undefined,
    action.kicked,
    action.lifePaid ?? [],
    undefined,
    undefined,
    undefined,
    undefined,
    action.replicate,
    action.buyback,
  );
}

/**
 * Full legality of a submitted activation, re-derived from the state.
 *
 * The target checks are `validateCast`'s, aimed at the ability's effect list
 * instead of the card's: one slot per effect, each still legal now.
 * `isTargetStillLegal` never learns which ability it belongs to, because the
 * recorded target is all it needs.
 *
 * There is no second `honoursDistinctSlots` pass here, and there was one until
 * a fixture reached it. `isTargetStillLegal` takes the whole tuple precisely so
 * that a `distinct` slot is judged against the slots before it (`effects.ts`
 * says so in its own docblock), so a repeated target fails at its own index
 * before any tuple-level check could see it. `validateCast` has never had one
 * either. The enumeration is the caller that still needs
 * `honoursDistinctSlots`, because `targetChoicesForEffects` fills each slot
 * without looking at the others and `cartesian` then pairs every choice with
 * every other.
 *
 * The `x` checks are `validateCast`'s four, word for word and for the same
 * reason: `resolveX` is total, so an unchecked announcement does not fail, it
 * silently charges a different cost. What differs is only the payment line —
 * the cost is resolved with `resolveX` alone rather than `effectiveManaCost`,
 * because a CR 601.2f reduction reduces spells and an activated ability is not
 * one, and the tap-self exclusion rides along the way `activationBlocker`
 * passes it.
 */
function validateActivation(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  abilityIndex: number,
  targets: readonly (Target | null)[],
  multiTargets: Readonly<Record<number, readonly Target[]>> | undefined,
  damageAllocations: DamageAllocations | undefined,
  sacrifices: readonly ObjectId[],
  taps: readonly ObjectId[] | undefined,
  discards: readonly ObjectId[],
  exiledFromGraveyard: readonly ObjectId[] | undefined,
  x?: number,
  mode?: number,
  lifePaid: readonly Color[] = [],
): string | null {
  const ability = currentActivatedAbilityAt(state, oid, abilityIndex);
  if (ability === undefined) return 'that permanent has no activated ability there';
  // The mirror of the skip in `activationOptions`. CR 605.3a puts a mana
  // ability outside the stack entirely, so `activateAbility` is the wrong
  // action type for it however the agent constructed the submission — and an
  // agent that builds its own actions is exactly what `validateAction` exists
  // to catch.
  if (isManaAbility(ability)) return 'a mana ability is activated as a mana ability';
  if (ability.modes === undefined && mode !== undefined) return 'this ability has no modes to choose';
  if (ability.modes !== undefined && mode === undefined) {
    return 'this ability is modal and needs a chosen mode';
  }
  if (mode !== undefined && ability.modes?.[mode] === undefined) return 'mode is out of range';
  const effects = effectsForActivatedAbility(ability, mode ?? null);
  const blocker = activationBlocker(state, player, oid, ability, abilityIndex);
  if (blocker !== null) return blocker;
  const variableLoyalty = ability.loyaltyCost !== undefined && isVariableLoyaltyCost(ability.loyaltyCost);
  const removeOneOrMore = ability.cost.removeOneOrMoreCounters;
  const removeXCounters = ability.cost.removeXCountersFromControlledCreatures;
  const announcesX =
    ability.cost.mana.hasX ||
    ability.cost.discardCardWithManaValueX === true ||
    ability.cost.discardX === true ||
    variableLoyalty ||
    removeOneOrMore !== undefined ||
    removeXCounters !== undefined ||
    ability.cost.tapXMatching !== undefined ||
    ability.cost.sacrificeXMatching !== undefined;
  if (announcesX && x === undefined) return 'this cost needs an announced X';
  if (!announcesX && x !== undefined) return 'this cost has no X to announce';
  if (x !== undefined && (!Number.isInteger(x) || x < 0 || x > MAX_CHOSEN_X)) {
    return `X must be an integer between 0 and ${MAX_CHOSEN_X}`;
  }
  if (removeOneOrMore !== undefined && x !== undefined) {
    if (x < 1) return 'must remove at least one counter';
    const availableCounters =
      removeOneOrMore.from === 'self'
        ? counterCount(getObject(state, oid).counters, removeOneOrMore.counter)
        : state.battlefield.reduce((sum, cOid) => {
            if (controllerOf(state, cOid) !== player || !isCreatureObject(state, cOid)) return sum;
            return sum + counterCount(getObject(state, cOid).counters, removeOneOrMore.counter);
          }, 0);
    if (x > availableCounters) {
      return `cannot remove ${String(x)} ${removeOneOrMore.counter} counters when only ${String(availableCounters)} are available`;
    }
  }
  if (variableLoyalty && x !== undefined) {
    const loyalty = counterCount(getObject(state, oid).counters, 'loyalty');
    if (x > loyalty) {
      return `the loyalty cost removes ${String(x)} counters and this permanent has ${String(loyalty)}`;
    }
  }
  if (removeXCounters !== undefined && x !== undefined) {
    const totalCounters = state.battlefield.reduce((sum, candidate) => {
      if (controllerOf(state, candidate) !== player || !hasCardType(state, candidate, 'creature')) {
        return sum;
      }
      return sum + counterCount(getObject(state, candidate).counters, removeXCounters);
    }, 0);
    if (x > totalCounters) {
      return `cannot remove ${String(x)} ${removeXCounters} counters; only ${String(totalCounters)} available`;
    }
  }
  const payment = validateSacrifices(state, player, oid, ability, sacrifices, x);
  if (payment !== null) return payment;
  const tapped = validateTapMatching(state, player, oid, ability, taps, x);
  if (tapped !== null) return tapped;
  const startsPluralChoice = shouldStagePluralTargets(effects, multiTargets, damageAllocations);
  const effectiveActivationTargets =
    !startsPluralChoice && multiTargets?.[0] !== undefined ? multiTargets[0] : targets;
  const activationReductionTargets =
    startsPluralChoice && ability.costReduction?.ifTargetsTwoCreaturesYouControl === true
      ? controlledBy(state, player)
          .filter((c) => isCreatureObject(state, c) && canBeTargetedBy(state, c, oid, player))
          .slice(0, 2)
          .map((c): Target => ({ kind: 'permanent', oid: c }))
      : effectiveActivationTargets;
  const resolvedMana = effectiveActivationManaCost(
    state,
    player,
    oid,
    ability,
    x ?? 0,
    activationReductionTargets,
  );
  const settledMana = settlePhyrexian(resolvedMana, lifePaid);
  if (settledMana === null) return 'that Phyrexian payment names a pip this cost does not print';
  if (lifePaid.length > 0 && !canPayLifeOrSacrificeCreatureForCost(state)) {
    return "players can't pay life to activate abilities";
  }
  if (
    lifePaid.length > 0 &&
    playerOf(state, player).life < (ability.cost.payLife ?? 0) + 2 * lifePaid.length
  ) {
    return 'you cannot pay that much life';
  }
  if (!canPay(state, player, settledMana, [...(ability.cost.tapSelf ? [oid] : []), ...(taps ?? [])])) {
    return 'cannot pay the mana cost';
  }
  const discarded = validateDiscards(state, player, ability, discards, x);
  if (discarded !== null) return discarded;
  const graveyardExiled = validateExileFromGraveyard(state, player, oid, ability, exiledFromGraveyard, x);
  if (graveyardExiled !== null) return graveyardExiled;
  if (ability.cost.exileControlledInstantOrSorcerySpell === true) {
    const selected = targets[0];
    if (
      targets.length !== 1 ||
      selected?.kind !== 'spell' ||
      !controlledInstantOrSorcerySpells(state, player).includes(selected.oid)
    ) {
      return 'the cost exiles exactly one instant or sorcery spell you control';
    }
    return null;
  }
  if (isAttachingAbility(ability)) return validateEquipTarget(state, player, oid, targets);
  if (targets.length !== effects.length) return 'one target slot per effect is required';
  const minimum = startsPluralChoice ? minimumPluralChoice(state, effects, player, oid) : undefined;
  if (startsPluralChoice && minimum === null) {
    return 'this ability cannot satisfy its minimum plural target count';
  }
  const pluralError = validatePluralTargets(
    state,
    effects,
    targets,
    minimum?.multiTargets ?? multiTargets,
    minimum?.damageAllocations ?? damageAllocations,
    player,
    oid,
    undefined,
    x,
  );
  if (pluralError !== null) return pluralError;
  for (const [index, effect] of effects.entries()) {
    if (isPluralTargetEffect(effect)) continue;
    if (!isTargetStillLegal(state, effect, targets, index, player, oid, undefined, x)) {
      return `illegal target for effect ${index}`;
    }
  }
  return null;
}

/**
 * The one target an equip ability chooses (CR 702.6b): a creature you control.
 *
 * Written here rather than routed through `isTargetStillLegal`, which is keyed
 * by effect kind and an equip ability has no effect. `isLegalHost` is the same
 * predicate the enumeration built its list from and the same one the ability
 * rechecks when it resolves, so the three cannot come apart.
 */
function validateEquipTarget(
  state: GameState,
  player: PlayerId,
  sourceOid: ObjectId,
  targets: readonly (Target | null)[],
): string | null {
  const sourceObj = lookupObject(state.objects, sourceOid);
  const attachAb = sourceObj?.card.abilities.find(isAttachingAbility);
  // CR 702.151a: Reconfigure unattach mode targets nothing when already attached.
  if (attachAb?.attach.reconfigure === true && targets.length === 0 && sourceObj?.attachedTo !== undefined) {
    return null;
  }
  if (targets.length !== 1) return 'equip chooses exactly one target';
  const target = targets[0];
  if (target === undefined || target === null || target.kind !== 'permanent') {
    return 'equip targets a creature you control';
  }
  return isLegalHost(state, player, target.oid, sourceOid) ? null : 'equip targets a creature you control';
}

/**
 * Full legality of a submitted target choice for a trigger, re-derived from the
 * state.
 *
 * `validateCast`'s target checks over the trigger's effect list, plus the one
 * question a cast never has to ask: is this the ability the kernel is waiting
 * on? An agent holding a stale decision could answer for an ability that has
 * already resolved, or for one further up the stack that has not been asked yet,
 * and both would leave an entry on the stack with nobody owing it anything.
 *
 * **Any answer that settles at least one more slot is taken**, from one slot up
 * to the whole aiming, because `triggerTargetsDecision` asks the question one
 * slot at a time when the whole product will not fit under the enumeration cap.
 * That is not a second protocol: the whole-aiming answer is still legal at a
 * sequenced question, so a surface that never reads the decision's option list
 * cannot tell the two branches apart, and `askForTriggerTargets` re-raises the
 * question until the last slot is filled.
 *
 * A short answer must repeat the slots already settled and must be extendable to
 * a complete legal aiming. Rewriting a settled slot would let a stale decision
 * undo a choice the trigger has already made, and an unextendable prefix would
 * walk into a position with no legal answer, which is the trap this shape exists
 * to close rather than a smaller version of it.
 */
function validateTriggerTargets(
  state: GameState,
  oid: ObjectId,
  targets: readonly (Target | null)[],
  multiTargets?: Readonly<Record<number, readonly Target[]>>,
  damageAllocations?: DamageAllocations,
): string | null {
  const pending = triggerAwaitingTargets(state);
  if (pending === null) return 'no trigger is choosing targets';
  if (pending.entry.oid !== oid) return `${pending.entry.oid} is the trigger being aimed, not ${oid}`;
  const effects = pending.effects;
  const settled = pending.entry.targets;
  if (
    pending.ability !== null &&
    (isGuildFeudAbility(pending.ability) ||
      isReturnOwnedCreatureUnlessOpponentPaysLifeAbility(pending.ability))
  ) {
    if (multiTargets !== undefined || damageAllocations !== undefined) {
      return 'this trigger has one ordinary opponent target';
    }
    if (settled.length > 0) return 'the targeted opponent is already chosen';
    if (targets.length !== 1) return 'this trigger requires exactly one opponent target';
    const target = targets[0];
    const offered = triggerTargetChoices(state, pending)[0] ?? [];
    return target !== undefined &&
      target !== null &&
      offered.some((choice) => choice !== null && sameTarget(choice, target))
      ? null
      : 'this trigger must target a legal opponent';
  }
  const hasPlural = hasPluralTargets(effects);
  if (hasPlural) {
    if (settled.length > 0) return 'a plural trigger target choice cannot rewrite settled slots';
    if (targets.length !== effects.length) return 'one target slot per effect is required';
    const source =
      lookupObject(state.objects, pending.source)?.zone === 'battlefield'
        ? pending.source
        : (pending.entry.sourceCharacteristics ?? pending.source);
    if (multiTargets === undefined && damageAllocations === undefined) {
      for (const [index, effect] of effects.entries()) {
        if (isPluralTargetEffect(effect)) continue;
        if (!isTargetStillLegal(state, effect, targets, index, pending.entry.controller, source)) {
          return `illegal target for effect ${String(index)}`;
        }
      }
      return null;
    }
    const pluralError = validatePluralTargets(
      state,
      effects,
      targets,
      multiTargets,
      damageAllocations,
      pending.entry.controller,
      source,
      undefined,
      pending.entry.x,
    );
    if (pluralError !== null) return pluralError;
    for (const [index, effect] of effects.entries()) {
      if (isPluralTargetEffect(effect)) continue;
      if (!isTargetStillLegal(state, effect, targets, index, pending.entry.controller, source)) {
        return `illegal target for effect ${String(index)}`;
      }
    }
    return null;
  }
  if (multiTargets !== undefined || damageAllocations !== undefined) {
    return 'this trigger has no plural target slots';
  }
  if (targets.length <= settled.length) return 'at least one more target slot must be chosen';
  if (targets.length > effects.length) return 'one target slot per effect is required';
  for (const [index, already] of settled.entries()) {
    const repeated = targets[index] ?? null;
    const matches = already === null ? repeated === null : repeated !== null && sameTarget(already, repeated);
    if (!matches) return `target slot ${index} is already chosen and cannot be changed`;
  }
  if (!honoursDistinctSlots(effects, targets)) return 'each target slot must choose a different object';
  if (
    targets.length < effects.length &&
    completesTrigger(effects, triggerTargetChoices(state, pending), targets) === null
  ) {
    return 'no legal way to aim the remaining target slots extends this choice';
  }
  for (const [index, effect] of effects.entries()) {
    if (index >= targets.length) break;
    // The chooser is the entry's controller and not the player answering: CR
    // 603.3d hands the choice to the ability's controller, and a
    // controller-restricted mode has to be read against that player at every
    // moment it is checked.
    if (
      !isTargetStillLegal(
        state,
        effect,
        targets,
        index,
        stackEntryTargetingController(state, pending.entry),
        lookupObject(state.objects, pending.source)?.zone === 'battlefield'
          ? pending.source
          : (pending.entry.sourceCharacteristics ?? pending.source),
      )
    ) {
      return `illegal target for effect ${index}`;
    }
  }
  return null;
}

/**
 * Full legality of a triggered ability's yes/no resolution answer.
 *
 * Declining is always legal. Accepting a paid CR 603.3b trigger additionally
 * requires its controller to be able to pay at the moment of resolution;
 * accepting Faerie Impostor's return cost requires another controlled
 * creature at that same moment.
 */
function validateOptionalTrigger(state: GameState, oid: ObjectId, accept: boolean): string | null {
  const pending = optionalTriggerOnTop(state);
  if (pending === null) return 'no optional trigger is resolving';
  if (pending.entry.oid !== oid) return `${pending.entry.oid} is the trigger resolving, not ${oid}`;
  const payment =
    pending.ability?.kind === 'triggered' ? pending.ability.optionalControllerPayment : undefined;
  if (
    accept &&
    payment !== undefined &&
    ((payment.payLife !== undefined && state.players[pending.entry.controller].life < payment.payLife) ||
      !canPay(state, pending.entry.controller, payment.cost))
  ) {
    return 'cannot pay the optional trigger cost';
  }
  if (
    accept &&
    pending.ability !== null &&
    isReturnAnotherCreatureOrSacrificeSelfAbility(pending.ability) &&
    returnAnotherCreatureCandidates(state, pending.source, pending.entry.controller).length === 0
  ) {
    return 'no other controlled creature can pay the return cost';
  }
  return null;
}

/**
 * Full legality of an answer to a spell's "you may" (CR 601.2c), mirroring
 * `validateOptionalTrigger` exactly. Both answers are always legal; the only
 * thing to check is that the spell being answered for is the one resolving.
 * Who is entitled to answer is already enforced by `validateAction`'s generic
 * `decision.player !== action.player` check before this runs, so there is no
 * chooser check to repeat here.
 */
function validateMay(state: GameState, oid: ObjectId): string | null {
  if (state.pendingMayLoot !== undefined) {
    return state.pendingMayLoot.sourceOid === oid
      ? null
      : `${state.pendingMayLoot.sourceOid} is the spell resolving, not ${oid}`;
  }
  const pending = spellAwaitingMay(state);
  if (pending === null) return 'no spell is awaiting a "you may" answer';
  if (pending.entry.oid !== oid) return `${pending.entry.oid} is the spell resolving, not ${oid}`;
  return null;
}

/**
 * Full legality of an answer to CR 118.8, re-derived from the board.
 *
 * `validateMay` plus a payer check, and the payer is why the check is not
 * `validateMay` with a wider name. Who owes a "you may" is printed on the
 * card; who owes a toll is whoever the spell is currently aimed at, so an
 * agent holding a decision from before a control-change effect could otherwise
 * answer for a seat that is no longer being charged — and unlike a "you may",
 * answering costs that seat mana. `spellAwaitingUnless` also refuses to raise
 * the question at all for a player who cannot pay, so a `null` here is already
 * an affordability check.
 */
function validateUnless(state: GameState, player: PlayerId, oid: ObjectId): string | null {
  const pending = stackAwaitingUnless(state);
  if (pending === null) return 'no stack object is awaiting an "unless" answer';
  if (pending.entry.oid !== oid) {
    const object = pending.kind === 'spell' ? 'spell' : 'ability';
    return `${pending.entry.oid} is the ${object} resolving, not ${oid}`;
  }
  if (pending.payer !== player) return `${pending.payer} is the player being charged, not ${player}`;
  return null;
}

/**
 * Full legality of an answer to CR 704.5j, re-derived from the board.
 *
 * The collision is recomputed rather than read off the decision, for the reason
 * this file's header gives: an agent holding a stale decision could otherwise
 * name a permanent that has since left the collision — a control-change effect
 * ending mid-question is enough — and bury a permanent that is not in violation
 * at all.
 */
function validateKeepLegend(state: GameState, player: PlayerId, oid: ObjectId): string | null {
  const collision = pendingLegendCollision(state);
  if (collision === null) return 'no legend rule collision is pending';
  if (collision.controller !== player) return `the ${collision.name} permanents are not yours to choose`;
  if (!collision.candidates.includes(oid)) {
    return `${oid} is not one of the ${collision.name} permanents you control`;
  }
  return null;
}

/**
 * Full legality of an answer to CR 701.17a against the frozen candidate group.
 *
 * `validateKeepLegend`'s shape and its stated reason: a control-change or a
 * second removal effect landing between the pause and the answer could
 * otherwise let an action name a permanent outside the affected player's
 * filtered group, repeat a choice, or answer for a seat the pause never asked.
 */
function validatePermanentSacrifice(state: GameState, player: PlayerId, oid: ObjectId): string | null {
  const pending = state.pendingPermanentSacrifice;
  if (pending === undefined) return 'no permanent sacrifice is pending';
  if (pending.player !== player) return `${pending.player} is being asked to sacrifice, not ${player}`;
  if (!pending.permanents.includes(oid)) return `${oid} is not one of the permanents ${player} may sacrifice`;
  return null;
}

function validatePermanentUntap(state: GameState, player: PlayerId, oid: ObjectId | null): string | null {
  const pending = state.pendingPermanentUntap;
  if (pending === undefined) return 'no permanent untap is pending';
  if (pending.controller !== player)
    return `${pending.controller} is choosing permanents to untap, not ${player}`;
  if (oid === null) return null;
  const candidate = pending.permanents.find((permanent) => permanent.oid === oid);
  if (candidate === undefined) return `${oid} is not one of the permanents ${player} may untap`;
  if (!isCurrentPermanentUntapCandidate(state, pending, candidate))
    return `${oid} is no longer a tappable permanent matching the untap filter`;
  return null;
}

/**
 * An answer to CR 508.1: the whole declaration, or a prefix of the creatures
 * that could attack.
 *
 * The whole declaration is still the shape every constructing caller sends, and
 * it is what an absent `settled` means. What widened is the floor (`mtg-tb7v`
 * stage 2): the kernel asks a wide board one creature at a time, so an answer
 * for the first few creatures has to be an answer, and the decision stands until
 * every creature has been asked. Three rules keep a prefix from being a way to
 * say nothing or to say something twice — it settles at least one creature more
 * than the last answer did, it names no creature it has not been asked about,
 * and it repeats every attack already declared exactly.
 */
export function validateAttackerDeclaration(
  state: GameState,
  player: PlayerId,
  action: Extract<Action, { type: 'declareAttackers' }>,
): string | null {
  const attacker = state.turn.active;
  if (
    action.attackers.length > 0 &&
    staticPlayerRuleApplies(state, attacker, 'cantAttackWithCreaturesIfCastSpellThisTurn')
  ) {
    return "you can't attack with creatures after casting a spell this turn";
  }
  const defenders = combatDefenders(state, attacker);
  const order = eligibleAttackers(state, defenders);
  const eligible = new Set(order);
  const already = state.combat.attacksSettled ?? 0;
  const settled = action.settled ?? order.length;
  if (!Number.isInteger(settled) || settled < 0 || settled > order.length) {
    return 'a declaration answers for between none and all of the creatures that can attack';
  }
  const wholeEmptyDeclaration =
    order.length === 0 &&
    state.combat.attacksSettled === undefined &&
    action.settled === undefined &&
    action.attackers.length === 0;
  if (settled <= already && !wholeEmptyDeclaration) {
    return 'a declaration must answer for at least one more creature';
  }
  const asked = new Set(order.slice(0, settled));
  const seen = new Set<ObjectId>();
  for (const declaration of action.attackers) {
    if (!eligible.has(declaration.oid)) return `${declaration.oid} cannot attack`;
    if (!asked.has(declaration.oid)) return `${declaration.oid} has not been asked about yet`;
    if (seen.has(declaration.oid)) return `${declaration.oid} declared twice`;
    seen.add(declaration.oid);
    if (!isLegalCombatDefender(state, attacker, declaration.defender)) {
      return 'attackers must attack the opponent, an opposing planeswalker, or a Battle they protect';
    }
    if (isAttackDefenderProhibitedByAura(state, declaration.oid, declaration.defender)) {
      return `${declaration.oid} cannot attack that defender because of an attached Aura`;
    }
    if (isAttackDefenderProhibitedByStatic(state, declaration.oid, declaration.defender)) {
      return `${declaration.oid} cannot attack that defender because of its attack restriction`;
    }
  }
  // CR 508.1d: a creature under `attacksEachCombatIfAble` that has already been
  // asked (its position is inside the settled prefix) has made its final choice
  // for this declaration — the two-phase model never revisits a settled
  // creature — so "if able" must be checked the moment it is asked about, not
  // deferred to `whole`. `eligible`/`order` already restrict this to creatures
  // that are able (untapped, unsick or hasty, `defender`-free, not
  // `cantAttack`), so the only way to fail is to have left it off the list.
  const globallyRequired = requiredAttackers(state, order, defenders);
  for (const oid of order.slice(0, settled)) {
    const requirement = attackRequirement(state, oid, defenders);
    if (!globallyRequired.has(oid)) continue;
    const declared = action.attackers.find((declaration) => declaration.oid === oid);
    if (declared === undefined) {
      return requirement.lured
        ? `${oid} attacks that player this turn if able and must attack`
        : requirement.turnScoped
          ? `${oid} attacks this turn if able and must attack`
          : `${oid} attacks each combat if able and must attack`;
    }
    // The second half of the requirement, and only a lure has one: the
    // declaration has to point the creature at a defender the requirement
    // admits. `attackRequirement` has already collapsed an unobeyable lure to
    // every defender (CR 508.1a), so this can only reject a declaration that
    // had a satisfying defender available and chose another.
    if (!requirement.allowed.some((allowed) => canonicalJson(allowed) === canonicalJson(declared.defender))) {
      return `${oid} must attack the player whose ability compelled it`;
    }
  }
  for (const attack of state.combat.attacks) {
    const kept = action.attackers.find((declaration) => declaration.oid === attack.oid);
    if (kept === undefined) return `${attack.oid} is already attacking and cannot be taken back`;
    if (canonicalJson(kept.defender) !== canonicalJson(attack.defender)) {
      return `${attack.oid} is already attacking something else`;
    }
  }
  const declared = action.attackers.map((attack) => attack.oid);
  if (!canPayAttackTaxes(state, player, action.attackers)) {
    return 'the attacking player cannot pay the additional attack cost';
  }
  const whole = settled === order.length;
  if (whole) {
    const cohort = attackCohortRestriction(state, declared);
    if (cohort !== null) return cohort;
  } else if (!attacksCompletable(state, declared, order.slice(settled), globallyRequired)) {
    return 'no legal attack finishes that declaration';
  }
  return null;
}

/**
 * An answer to CR 509.1: the whole declaration, or a prefix of the creatures
 * that could block.
 *
 * `validateAttackerDeclaration`'s three prefix rules apply here too. Blocking
 * adds menace matching to the cohort completability both declarations need:
 * menace and cohort restrictions can fail only at the declaration level, so a
 * prefix is held to the per-pair rules and to a solver that says the block can
 * still be finished, and the last answer is held to the declaration rules.
 * `blockRequirementsReachable` carries the argument and refuses an
 * uncompletable prefix at the offer as well, so the two agree by construction.
 *
 * CR 509.1c rides beside menace on the same shape: the joint target over both
 * attacker-relative and blocker-relative requirements is checked against a
 * whole declaration or the best completion of a prefix. This is the actual
 * submission-time gate, so a caller that bypassed `blockerDecision`'s offered
 * options entirely (an adapter, a fuzzer) is held to the requirement too.
 */
export function validateBlockDeclaration(
  state: GameState,
  _player: PlayerId,
  action: Extract<Action, { type: 'declareBlockers' }>,
): string | null {
  const order = eligibleBlockers(state);
  const already = state.combat.blocksSettled ?? 0;
  const priorAttackerChoices = state.combat.blockerAttacksSettled ?? 0;
  const settled = action.settled ?? order.length;
  if (!Number.isInteger(settled) || settled < 0 || settled > order.length) {
    return 'a declaration answers for between none and all of the creatures that can block';
  }
  if (settled < already) return 'a declaration cannot take back an answered blocker';
  const attackerChoices = action.attackerChoicesSettled;
  if (attackerChoices !== undefined) {
    if (settled !== already) return 'attacker choices belong to the current blocker';
    const blocker = order[settled];
    if (blocker === undefined || blockerCapacity(state, blocker) <= 1) {
      return 'only a multi-blocker creature can answer attackers one at a time';
    }
    const blockable = state.combat.attacks
      .map((attack) => attack.oid)
      .filter((attacker) => canBlock(state, blocker, attacker));
    if (
      !Number.isInteger(attackerChoices) ||
      attackerChoices <= priorAttackerChoices ||
      attackerChoices >= blockable.length
    ) {
      return 'a blocker declaration must answer for at least one more attacker and leave one still to ask';
    }
  } else if (settled === already && action.settled !== undefined) {
    return 'a declaration must answer for at least one more creature or attacker';
  }
  const asked = new Set(order.slice(0, settled));
  const current = attackerChoices === undefined ? undefined : order[settled];
  if (current !== undefined) asked.add(current);
  for (const block of action.blocks) {
    if (!asked.has(block.blocker)) return `${block.blocker} has not been asked about yet`;
    if (block.blocker === current && attackerChoices !== undefined) {
      const blockable = state.combat.attacks
        .map((attack) => attack.oid)
        .filter((attacker) => canBlock(state, current, attacker));
      const index = blockable.indexOf(block.attacker);
      if (index < 0 || index >= attackerChoices) {
        return `${block.attacker} has not been asked about for ${current} yet`;
      }
    }
  }
  const standingBlocks = declaredBlocks(state);
  for (const standing of standingBlocks) {
    const kept = action.blocks.find(
      (block) => block.blocker === standing.blocker && block.attacker === standing.attacker,
    );
    if (kept === undefined) {
      return action.blocks.some((block) => block.blocker === standing.blocker)
        ? `${standing.blocker} is already blocking something else`
        : `${standing.blocker} is already blocking and cannot be taken back`;
    }
  }
  if (priorAttackerChoices > 0) {
    const priorBlocker = order[already];
    if (priorBlocker === undefined) return 'the blocker declaration progress is outside the eligible list';
    const priorBlockable = state.combat.attacks
      .map((attack) => attack.oid)
      .filter((attacker) => canBlock(state, priorBlocker, attacker));
    for (const attacker of priorBlockable.slice(0, priorAttackerChoices)) {
      const stood = standingBlocks.some(
        (block) => block.blocker === priorBlocker && block.attacker === attacker,
      );
      const now = action.blocks.some(
        (block) => block.blocker === priorBlocker && block.attacker === attacker,
      );
      if (!stood && now) return `${priorBlocker} already declined to block ${attacker}`;
    }
  }
  const whole = settled === order.length;
  const reason = validateBlocks(state, opponentOf(state.turn.active), action.blocks, whole);
  if (reason !== null) return reason;
  const available = current === undefined ? order.slice(settled) : [current, ...order.slice(settled + 1)];
  const requirements = blockRequirements(state);
  const target = maximizeBlockRequirements(state, requirements, order).coverage;
  if (whole) {
    if (blockRequirementCoverage(state, action.blocks, requirements) < target) {
      return requirements.some((requirement) => requirement.kind !== 'attacker')
        ? 'the block declaration does not satisfy as many requirements as jointly possible'
        : 'not as many creatures able to block a must-be-blocked attacker are blocking it as jointly possible';
    }
  } else if (!blockRequirementsReachable(state, action.blocks, requirements, target, available)) {
    return 'no legal block finishes the joint block requirements';
  }
  return null;
}

/**
 * An answer to the damage assignment order: any run of positions from one to all
 * of them.
 *
 * The whole order used to be the only shape, and it is still the shape every
 * constructing caller sends. What widened is the *floor* (`mtg-tb7v`): the
 * kernel asks a big order one position at a time, so a prefix of one attacker's
 * order has to be an answer, and the decision then stands until every position
 * is settled. Three rules keep that from being a way to say nothing —
 * an answer settles at least one new position, it never takes a settled one
 * back, and it never contradicts one.
 *
 * "Contradicts" is asked of the slot rather than the creature. Two blockers the
 * position cannot tell apart are one slot (`damage-order.ts`), so a caller who
 * spells a settled position with the twin has settled it the same way and is
 * taken; `settledAction` then rewrites the spelling to the one the board is
 * holding, so what is applied is what was already there.
 */
function validateOrdering(
  state: GameState,
  orders: readonly { attacker: ObjectId; blockers: readonly ObjectId[] }[],
): string | null {
  const needed = attackersNeedingOrder(state);
  const settled = state.combat.ordered ?? {};
  const seen = new Set<ObjectId>();
  let progress = false;
  for (const order of orders) {
    if (seen.has(order.attacker)) return `${order.attacker} is ordered twice`;
    seen.add(order.attacker);
    const block = needed.find((entry) => entry.attacker === order.attacker);
    if (block === undefined) return `${order.attacker} is not an attacker that needs an ordering`;
    if (order.blockers.length > block.blockers.length) {
      return `ordering for ${block.attacker} names more creatures than are blocking it`;
    }
    const members = new Set(block.blockers);
    const named = new Set<ObjectId>();
    for (const blocker of order.blockers) {
      if (!members.has(blocker)) return `${blocker} is not blocking ${block.attacker}`;
      if (named.has(blocker)) return `${blocker} is ordered twice against ${block.attacker}`;
      named.add(blocker);
    }
    const already = settled[block.attacker] ?? 0;
    if (order.blockers.length < already) {
      return `ordering for ${block.attacker} takes back a position that is already settled`;
    }
    if (already > 0) {
      const classes = damageOrderClasses(state, block.blockers);
      const keyOf = (oid: ObjectId): string => classes.get(oid) ?? oid;
      for (const [index, spelled] of order.blockers.slice(0, already).entries()) {
        const standing = block.blockers[index];
        if (standing === undefined || keyOf(spelled) !== keyOf(standing)) {
          return `ordering for ${block.attacker} contradicts a position that is already settled`;
        }
      }
    }
    if (order.blockers.length > already) progress = true;
  }
  if (!progress) return 'an ordering must settle at least one position';
  return null;
}

function validateAttackerOrdering(
  state: GameState,
  orders: readonly { blocker: ObjectId; attackers: readonly ObjectId[] }[],
): string | null {
  const needed = blockersNeedingAttackerOrder(state);
  const settled = state.combat.attackersOrdered ?? {};
  const seen = new Set<ObjectId>();
  let progress = false;
  for (const order of orders) {
    if (seen.has(order.blocker)) return `${order.blocker} is ordered twice`;
    seen.add(order.blocker);
    const block = needed.find((entry) => entry.blocker === order.blocker);
    if (block === undefined) return `${order.blocker} is not a blocker that needs an ordering`;
    if (order.attackers.length > block.attackers.length) {
      return `ordering for ${block.blocker} names more creatures than it blocks`;
    }
    const members = new Set(block.attackers);
    const named = new Set<ObjectId>();
    for (const attacker of order.attackers) {
      if (!members.has(attacker)) return `${order.blocker} is not blocking ${attacker}`;
      if (named.has(attacker)) return `${attacker} is ordered twice for ${order.blocker}`;
      named.add(attacker);
    }
    const already = settled[block.blocker] ?? 0;
    if (order.attackers.length < already) {
      return `ordering for ${block.blocker} takes back a position that is already settled`;
    }
    for (const [index, spelled] of order.attackers.slice(0, already).entries()) {
      if (spelled !== block.attackers[index]) {
        return `ordering for ${block.blocker} contradicts a position that is already settled`;
      }
    }
    if (order.attackers.length > already) progress = true;
  }
  return progress ? null : 'an ordering must settle at least one position';
}

/**
 * An answer to a set selection: the whole choice, or a prefix of it in hand
 * order.
 *
 * The whole choice is the shape every constructing caller sends — both
 * `@mtg/sim` bots and `@mtg/kernel`'s own `simple-agent` build a discard and a
 * bottoming out of the hand and never read the enumeration — and it is held to
 * exactly the rules it always was: as many cards as the position asks for, each
 * of them in the hand, none of them twice. What widened is the *floor*
 * (`mtg-cs8t`): the kernel asks a wide selection one card at a time, so a prefix
 * has to be an answer, and the selection then stands until every card is named.
 *
 * Three rules keep a prefix from being a way to say nothing or a way to say the
 * same thing twice. It names at least one card the last answer did not. It never
 * takes a named card back. And it names its cards in hand order, which is what
 * leaves exactly one path of answers to each selection — without it the k!
 * orderings of one set are k! recordings of one move.
 *
 * A prefix is also refused when too few cards follow the last one it named, for
 * the same reason `legal.ts` never offers such a step: a selection that cannot
 * be finished is a dead end, and the contract's own conformance check plays a
 * game by taking `options[0]`.
 */
function validateSelection(
  state: GameState,
  hand: readonly ObjectId[],
  count: number,
  oids: readonly ObjectId[],
  wrongSize: string,
  /**
   * Whose hand the refusal names. `'your'` at the two sites where the seat
   * selecting owns the cards, and something else at the one where it does not:
   * a `chooseDiscard` asks the controller about an opponent's hand, and
   * "is not in your hand" would be a false statement about a true refusal.
   */
  whose = 'your',
): string | null {
  const inHand = new Set(hand);
  const seen = new Set<ObjectId>();
  for (const oid of oids) {
    if (!inHand.has(oid)) return `${oid} is not in ${whose} hand`;
    if (seen.has(oid)) return `${oid} listed twice`;
    seen.add(oid);
  }
  if (oids.length > count) return wrongSize;
  const chosen = state.pendingSelection ?? [];
  for (const oid of chosen) {
    if (!seen.has(oid)) return `${oid} is already chosen and cannot be taken back`;
  }
  // A whole answer is always an answer, including the empty one a seat on its
  // first opening hand gives: `count` is zero there, and "name one more card"
  // would refuse the only legal keep in the game.
  if (oids.length === count) return null;
  if (oids.length <= chosen.length) return 'a selection must name at least one more card';
  let previous = -1;
  for (const oid of oids) {
    const at = hand.indexOf(oid);
    if (at <= previous) return 'a partial selection names its cards in hand order';
    previous = at;
  }
  if (hand.length - previous - 1 < count - oids.length) {
    return 'too few cards follow the last one named to finish that selection';
  }
  return null;
}

function validateManaAbility(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  color: ManaColor,
  abilityIndex?: number,
  amount?: number,
  taps?: readonly ObjectId[],
  sacrifices?: readonly ObjectId[],
): string | null {
  const pending = state.pendingManaCombination;
  if (pending !== undefined) {
    if (pending.player !== player || pending.sourceOid !== oid) {
      return 'a different mana source is completing its color combination';
    }
    if (color === 'C') return 'a color combination cannot include colorless mana';
    if (!pending.colors.includes(color)) return `source cannot produce ${color}`;
    if (
      abilityIndex !== undefined ||
      amount !== undefined ||
      taps !== undefined ||
      sacrifices !== undefined
    ) {
      return 'a later color choice cannot change the already-activated mana ability';
    }
    return null;
  }
  const blocked = manaSourceBlocker(state, player, oid, abilityIndex);
  if (blocked !== null) return blocked;
  const intrinsic = landProducesOnBattlefield(state, oid);
  const indexed = indexedManaAbilities(state, oid);
  const colors =
    abilityIndex === undefined
      ? intrinsic.length > 0
        ? intrinsic
        : indexed.length === 1
          ? manaAbilityColors(state, player, indexed[0]!.ability, oid)
          : []
      : manaAbilityColors(state, player, indexed.find((entry) => entry.index === abilityIndex)!.ability, oid);
  const selected =
    abilityIndex === undefined
      ? intrinsic.length === 0 && indexed.length === 1
        ? indexed[0]
        : undefined
      : indexed.find((entry) => entry.index === abilityIndex);
  if (selected === undefined) {
    if (taps !== undefined) return 'intrinsic mana has no matching tap payment';
    if (sacrifices !== undefined) return 'intrinsic mana has no sacrifice payment';
  } else {
    const tapBlocked = validateTapMatching(state, player, oid, selected.ability, taps);
    if (tapBlocked !== null) return tapBlocked;
    if (selected.ability.cost.sacrificeMatching === undefined && sacrifices !== undefined)
      return 'this mana ability has no matching sacrifice payment';
    const sacrificeBlocked = validateSacrifices(state, player, oid, selected.ability, sacrifices ?? []);
    if (sacrificeBlocked !== null) return sacrificeBlocked;
  }
  const combinationAmount =
    selected === undefined ? null : anyColorCombinationAmount(state, player, selected.ability);
  if (combinationAmount !== null) {
    if (amount !== undefined) return 'the live mana combination amount is not submitted by the player';
    if (color === 'C') return 'a color combination cannot include colorless mana';
    if (!colors.includes(color)) return `source cannot produce ${color}`;
    return null;
  }
  if (!colors.includes(color)) {
    return `source cannot produce ${color}`;
  }
  if (amount !== undefined) {
    const expected = selected === undefined ? 1 : fixedManaAbilityAmount(selected.ability);
    if (expected !== amount) return `source does not produce ${String(amount)} mana`;
  }
  return null;
}

function validateSpellTargetChoice(
  state: GameState,
  action: Extract<Action, { type: 'chooseSpellTargets' }>,
): string | null {
  const pending = state.pendingSpellTargets;
  const context = spellTargetContext(state);
  if (pending === undefined || context === null) return 'no spell is choosing new targets';
  if (action.oid !== pending.spell) return 'that spell is not choosing new targets';
  if (action.targets.length !== context.entry.targets.length) {
    return 'a target change cannot alter the number of target slots';
  }
  if (isAuraCard(context.card)) {
    const prior = context.entry.targets[0] ?? null;
    const target = action.targets[0] ?? null;
    if (context.card.aura.enchant === 'player' || context.card.aura.enchant === 'opponent') {
      if (
        !targetEqual(prior, target) &&
        (target === null ||
          target.kind !== 'player' ||
          (context.card.aura.enchant === 'opponent' && target.player === context.controller) ||
          !canPlayerBeTargetedBy(state, target.player, context.controller, context.entry.oid))
      ) {
        return 'replacement target 0 is not legal for that Aura spell';
      }
    } else if (
      !targetEqual(prior, target) &&
      (target === null ||
        target.kind !== 'permanent' ||
        !isLegalAuraHost(state, context.card, target.oid, context.controller) ||
        !canBeTargetedBy(state, target.oid, context.entry.oid, context.controller))
    ) {
      return 'replacement target 0 is not legal for that Aura spell';
    }
    if (
      action.multiTargets !== undefined ||
      context.entry.multiTargets !== undefined ||
      action.damageAllocations !== undefined ||
      context.entry.damageAllocations !== undefined
    ) {
      return 'an Aura spell has no plural target slots';
    }
    return null;
  }
  if (!honoursDistinctSlots(context.effects, action.targets)) {
    return "the replacement targets do not satisfy the spell's distinct targets";
  }
  for (const [index, target] of action.targets.entries()) {
    const prior = context.entry.targets[index] ?? null;
    if (targetEqual(prior, target)) continue;
    const effect = context.effects[index];
    if (effect === undefined) return 'a target change names a slot the spell does not have';
    if (!isTargetStillLegal(state, effect, action.targets, index, context.controller, context.source)) {
      return `replacement target ${String(index)} is not legal for that spell`;
    }
  }

  const priorMulti = context.entry.multiTargets;
  const nextMulti = action.multiTargets;
  if (
    canonicalJson(context.entry.damageAllocations ?? null) !== canonicalJson(action.damageAllocations ?? null)
  ) {
    return 'a target change cannot alter divided damage allocations';
  }
  if ((priorMulti === undefined) !== (nextMulti === undefined)) {
    return 'a target change cannot add or remove plural target slots';
  }
  if (priorMulti === undefined || nextMulti === undefined) return null;
  const priorKeys = Object.keys(priorMulti).sort();
  const nextKeys = Object.keys(nextMulti).sort();
  if (canonicalJson(priorKeys) !== canonicalJson(nextKeys)) {
    return 'a target change cannot add or remove plural target slots';
  }
  for (const rawIndex of priorKeys) {
    const index = Number(rawIndex);
    const prior = priorMulti[index] ?? [];
    const next = nextMulti[index] ?? [];
    if (prior.length !== next.length) return 'a target change cannot alter target count';
    if (uniqueTargets(next).length !== next.length)
      return 'a spell cannot target the same object twice in one list';
    const effect = context.effects[index];
    if (effect === undefined) return 'a target change names a slot the spell does not have';
    for (const [position, target] of next.entries()) {
      const previous = prior[position];
      if (previous !== undefined && sameTarget(previous, target)) continue;
      const candidates = multipleTargetCandidates(
        state,
        effect,
        context.controller,
        context.source,
        position,
        next,
      );
      if (!candidates.some((candidate) => sameTarget(candidate, target))) {
        return `replacement target ${String(index)} is not legal for that spell`;
      }
    }
  }
  return null;
}

/**
 * Full legality check for a submitted action. Returns a reason string when the
 * action is illegal, `null` when it is legal.
 */
export function validateAction(state: GameState, action: Action): string | null {
  if (state.result !== null) return 'the game is already over';
  if (action.type === 'concede') return null;

  const decision = pendingDecision(state);
  if (decision === null) return 'the kernel is not waiting for a decision';
  if (decision.player !== action.player) return `it is player ${decision.player}'s decision`;
  if (decision.kind === 'commanderReturn' || action.type === 'chooseCommanderReturn') {
    return decision.kind === 'commanderReturn' &&
      action.type === 'chooseCommanderReturn' &&
      typeof action.returnToCommand === 'boolean'
      ? null
      : 'you owe a different decision first';
  }
  if (decision.kind === 'exertChoice' || action.type === 'chooseExert') {
    return decision.kind === 'exertChoice' &&
      action.type === 'chooseExert' &&
      typeof action.exert === 'boolean'
      ? null
      : 'you owe a different decision first';
  }
  if (state.pendingManaCombination !== undefined && action.type !== 'activateManaAbility') {
    return 'the resolving mana ability still needs a color choice';
  }

  switch (action.type) {
    case 'passPriority':
      return decision.kind === 'priority' && state.pendingManaCombination === undefined
        ? null
        : 'you owe a different decision first';
    case 'playLand': {
      if (decision.kind !== 'priority') return 'you owe a different decision first';
      const object = tryObject(state, action.oid);
      const fromPlayableExile = object !== undefined && mayPlayExiledLand(state, action.player, action.oid);
      const fromLibraryTop =
        object !== undefined &&
        object.zone === 'library' &&
        mayPlayLandFromLibraryTop(state, action.player, action.oid);
      const fromGraveyard =
        object !== undefined &&
        object.zone === 'graveyard' &&
        mayPlayLandFromGraveyard(state, action.player, action.oid);
      const fromLandStation =
        object !== undefined &&
        object.zone === 'landStation' &&
        object.owner === action.player &&
        (playerOf(state, action.player).landStation?.includes(action.oid) ?? false);
      if (
        object === undefined ||
        !(
          fromPlayableExile ||
          fromLibraryTop ||
          fromGraveyard ||
          fromLandStation ||
          (object.zone === 'hand' && object.owner === action.player)
        )
      ) {
        return 'card is not in your hand';
      }
      if (action.modalLand === true && modalLandFaceOf(object.card) === null)
        return 'that card has no modal land face';
      if (action.modalLand !== true && !printedCardTypes(object.card).includes('land'))
        return 'that card is not a land';
      if (state.turn.active !== action.player) return 'lands are played on your own turn';
      if (!isMainPhase(state.turn.step)) return 'lands are played in a main phase';
      if (state.stack.length > 0) return 'lands are played with an empty stack';
      if (state.turn.landsPlayed >= landPlaysAllowed(state, action.player))
        return 'you have already played a land this turn';
      return null;
    }
    case 'castSpell':
    case 'beginCastSpell':
      if (decision.kind !== 'priority' && decision.kind !== 'freeCast') {
        return 'you owe a different decision first';
      }
      if (decision.kind === 'priority' && stackHasSplitSecond(state)) {
        return "players can't cast spells while a spell with split second is on the stack";
      }
      if (
        [action.adventure === true, action.modalBack === true, action.splitFace !== undefined].filter(Boolean)
          .length > 1
      )
        return 'choose only one spell face';
      if (decision.kind === 'freeCast' && state.pendingFreeCast?.paid === true) {
        if (action.castingCost === 'withoutMana') return 'this permission requires paying the spell costs';
      } else if (decision.kind === 'freeCast' && state.pendingFreeCast?.miracle === true) {
        if (action.castingCost !== 'miracle') return 'the revealed miracle card is cast for its miracle cost';
      } else if (decision.kind === 'freeCast' && action.castingCost !== 'withoutMana') {
        return 'the revealed card must use the cast-without-mana choice';
      }
      if (
        decision.kind === 'freeCast' &&
        (state.pendingFreeCast === undefined ||
          pendingFreeCastCandidate(state, state.pendingFreeCast, action.oid) === null)
      ) {
        return 'the revealed card is the only spell this decision may cast';
      }
      if (action.type === 'beginCastSpell') return validateBeginCast(state, action);
      return validateCast(
        state,
        action.player,
        action.oid,
        action.targets,
        action.x,
        action.mode,
        action.multiTargets,
        action.damageAllocations,
        action.castingCost,
        action.sacrifices ?? [],
        action.discards ?? [],
        actionCastFace(action),
        action.convoke,
        action.kicked,
        action.lifePaid ?? [],
        action.delve,
        action.exiles ?? [],
        action.reveals ?? [],
        action.exiledFromGraveyard ?? [],
        action.replicate,
        action.buyback,
        action.tappedPermanents ?? [],
        action.improvise,
        action.returnPermanents ?? [],
        action.spliceOids ?? [],
        action.kickerBranch,
      );
    case 'choosePluralTarget':
      if (decision.kind !== 'pluralTargets') return 'no plural target choice is pending';
      return decision.options.some((option) => canonicalJson(option) === canonicalJson(action))
        ? null
        : 'that is not a legal next plural target choice';
    case 'allocateDividedDamage':
      if (decision.kind !== 'damageAllocation') return 'no divided damage allocation is pending';
      return decision.options.some((option) => canonicalJson(option) === canonicalJson(action))
        ? null
        : 'that is not a legal next damage allocation';
    case 'suspendCard':
      return decision.kind === 'priority'
        ? validateSuspend(state, action)
        : 'you owe a different decision first';
    case 'foretellCard':
      return decision.kind === 'priority'
        ? validateForetell(state, action)
        : 'you owe a different decision first';
    case 'castMorph':
      if (decision.kind !== 'priority') return 'you owe a different decision first';
      if (stackHasSplitSecond(state)) {
        return "players can't cast spells while a spell with split second is on the stack";
      }
      if (!atSorcerySpeed(state, action.player)) return 'morph spells are cast only at sorcery speed';
      return castMorphError(state, action.player, action.oid);
    case 'turnFaceUp':
      if (decision.kind !== 'priority') return 'you owe a different decision first';
      return turnFaceUpError(state, action.player, action.oid);
    case 'unlockDoor':
      if (decision.kind !== 'priority') return 'you owe a different decision first';
      return unlockDoorError(state, action.player, action.oid, action.door);
    case 'activateNinjutsu':
      if (decision.kind !== 'priority') return 'you owe a different decision first';
      if (stackHasSplitSecond(state)) {
        return "players can't activate non-mana abilities while a spell with split second is on the stack";
      }
      return activateNinjutsuError(state, action.player, action.oid, action.returnAttacker);
    case 'answerEntryRevealSubtype':
      if (decision.kind !== 'entryRevealSubtype') {
        return 'no permanent is choosing whether to reveal a card from hand';
      }
      return action.oid === decision.oid ? null : 'that permanent is not awaiting a reveal choice';
    case 'activateMomir':
      return validateMomir(
        state,
        action,
        decision.kind === 'priority' && atSorcerySpeed(state, action.player),
      );
    case 'activateJhoira':
      return validateJhoira(
        state,
        action,
        decision.kind === 'priority' && atSorcerySpeed(state, action.player),
      );
    case 'activateManaAbility':
      if (decision.kind !== 'priority') return 'you owe a different decision first';
      return validateManaAbility(
        state,
        action.player,
        action.oid,
        action.color,
        action.abilityIndex,
        action.amount,
        action.taps,
        action.sacrifices,
      );
    case 'chooseManaColor':
      if (decision.kind !== 'manaColor') return 'no stack-using mana effect is choosing a color';
      return decision.colors.includes(action.color) ? null : 'that color is not offered by this effect';
    case 'chooseProtectionColor':
      if (decision.kind !== 'protectionColor') return 'no protection grant is choosing a color';
      return decision.colors.includes(action.color) ? null : 'that color is not offered by this effect';
    case 'chooseBasicLandType':
      if (decision.kind !== 'basicLandType') return 'no basic-land-type override is choosing a land type';
      return decision.landTypes.includes(action.landType)
        ? null
        : 'that basic land type is not offered by this effect';
    case 'chooseGrantKeyword':
      if (decision.kind !== 'grantKeyword') return 'no keyword grant is choosing a keyword';
      return decision.keywords.includes(action.keyword) ? null : 'that keyword is not offered by this effect';
    case 'chooseDredge':
      if (decision.kind !== 'dredge') return 'no draw is offering a dredge replacement';
      return action.oid === null || decision.candidates.some((candidate) => candidate.oid === action.oid)
        ? null
        : 'that card is not an eligible dredge choice';
    case 'chooseDamageSource':
      if (decision.kind !== 'damageSource') return 'no damage redirect is choosing a source';
      return decision.sources.includes(action.oid) ? null : 'that source is not offered by this effect';
    case 'chooseTapOrUntap':
      return decision.kind === 'tapOrUntap' &&
        decision.options.some(
          (option) => option.type === 'chooseTapOrUntap' && option.choice === action.choice,
        )
        ? null
        : 'that tap-or-untap choice is not offered';
    case 'chooseLinkedExileCreature':
      return decision.kind === 'linkedExileCreature' &&
        decision.options.some(
          (option) => option.type === 'chooseLinkedExileCreature' && option.oid === action.oid,
        )
        ? null
        : 'that exiled creature card is not offered';
    case 'answerResolutionChoice':
      return decision.kind === 'resolutionChoice' &&
        decision.player === action.player &&
        decision.options.some(
          (option) => option.type === 'answerResolutionChoice' && option.option === action.option,
        )
        ? null
        : 'that resolution choice is not offered';
    case 'adjustCounterKind':
      return decision.kind === 'adjustCounterKind' &&
        decision.options.some(
          (option) =>
            option.type === 'adjustCounterKind' &&
            option.oid === action.oid &&
            option.counter === action.counter &&
            option.direction === action.direction,
        )
        ? null
        : 'that counter-kind adjustment is not offered';
    case 'payEnergy':
      return decision.kind === 'payEnergy' &&
        decision.options.some((option) => option.type === 'payEnergy' && option.amount === action.amount)
        ? null
        : 'that energy payment choice is not offered';
    case 'payXReveal':
      return decision.kind === 'payXReveal' &&
        decision.options.some((option) => option.type === 'payXReveal' && option.x === action.x)
        ? null
        : 'that pay-X reveal choice is not offered';
    case 'crewVehicle':
      if (decision.kind !== 'priority') return 'you owe a different decision first';
      if (stackHasSplitSecond(state)) {
        return "players can't activate non-mana abilities while a spell with split second is on the stack";
      }
      return validateCrewVehicle(state, action.player, action.oid, action.crewOids, action.loyaltySourceOid);
    case 'saddleMount':
      if (decision.kind !== 'priority') return 'you owe a different decision first';
      if (stackHasSplitSecond(state)) {
        return "players can't activate non-mana abilities while a spell with split second is on the stack";
      }
      return validateSaddleMount(state, action.player, action.oid, action.saddleOids);
    case 'activateAbility':
      if (decision.kind !== 'priority') return 'you owe a different decision first';
      if (stackHasSplitSecond(state)) {
        return "players can't activate non-mana abilities while a spell with split second is on the stack";
      }
      return validateActivation(
        state,
        action.player,
        action.oid,
        action.abilityIndex,
        action.targets,
        action.multiTargets,
        action.damageAllocations,
        action.sacrifices,
        action.taps,
        action.discards ?? [],
        action.exiledFromGraveyard,
        action.x,
        action.mode,
        action.lifePaid ?? [],
      );
    case 'chooseTriggerMode':
      if (decision.kind !== 'triggerMode') return 'no trigger is choosing a mode';
      if (decision.oid !== action.oid)
        return `${decision.oid} is the trigger choosing a mode, not ${action.oid}`;
      return decision.modes.includes(action.mode) ? null : `${String(action.mode)} is not a legal mode`;
    case 'chooseTriggerTargets':
      if (decision.kind !== 'triggerTargets') return 'no trigger is choosing targets';
      return validateTriggerTargets(
        state,
        action.oid,
        action.targets,
        action.multiTargets,
        action.damageAllocations,
      );
    case 'answerOptionalTrigger':
      if (decision.kind !== 'optionalTrigger') return 'no optional trigger is resolving';
      return validateOptionalTrigger(state, action.oid, action.accept);
    case 'answerMiracleReveal':
      if (decision.kind !== 'miracleReveal') return 'no miracle card is awaiting a reveal';
      return decision.oid === action.oid && decision.player === action.player
        ? null
        : `${decision.oid} is the card awaiting a reveal answer`;
    case 'answerMay':
      if (decision.kind !== 'may') return 'no spell is awaiting a "you may" answer';
      return validateMay(state, action.oid);
    case 'answerUnless':
      if (decision.kind !== 'unless') return 'no spell is awaiting an "unless" answer';
      return validateUnless(state, action.player, action.oid);
    case 'declineFreeCast':
      return decision.kind === 'freeCast' && state.pendingFreeCast?.optional === true
        ? decision.oid === action.oid
          ? null
          : 'a different free cast is pending'
        : 'no optional free cast is pending';
    case 'chooseTriggerNext':
      if (decision.kind !== 'triggerOrder') return 'no trigger order is being chosen';
      return Number.isSafeInteger(action.position) &&
        action.position >= 0 &&
        action.position < decision.remaining.length
        ? null
        : `${String(action.position)} is not a trigger awaiting an order`;
    case 'keepLegend':
      if (decision.kind !== 'legendRule') return 'the legend rule is not being applied';
      return validateKeepLegend(state, action.player, action.oid);
    case 'sacrificePermanent':
      if (decision.kind !== 'permanentSacrifice') return 'no sacrifice is resolving';
      return validatePermanentSacrifice(state, action.player, action.oid);
    case 'assignPermanentToPile':
      if (decision.kind !== 'permanentPiles' || decision.next === null)
        return 'no pile separation is resolving';
      if (decision.player !== action.player) return `${decision.player} is separating, not ${action.player}`;
      return decision.next === action.oid ? null : `${decision.next} is the next permanent to place`;
    case 'chooseSacrificePile':
      if (decision.kind !== 'permanentPiles' || decision.next !== null) return 'no pile choice is resolving';
      return decision.player === action.player
        ? null
        : `${decision.player} is choosing, not ${action.player}`;
    case 'choosePermanentToKeep':
      if (decision.kind !== 'permanentToKeep') return 'no permanent keep choice is resolving';
      return decision.permanents.includes(action.oid) ? null : 'not an eligible permanent of this type';
    case 'choosePermanentToUntap':
      if (decision.kind !== 'permanentUntap') return 'no permanent untap is resolving';
      return validatePermanentUntap(state, action.player, action.oid);
    case 'chooseProliferate': {
      if (decision.kind !== 'proliferate') return 'no proliferate choice is resolving';
      const choice = action.choice;
      if (choice === null) return null;
      return decision.options.some(
        (option) =>
          option.type === 'chooseProliferate' && option.choice !== null && sameTarget(option.choice, choice),
      )
        ? null
        : 'not an available proliferate choice';
    }
    case 'chooseCardName':
      if (decision.kind !== 'cardName') return 'no card-name choice is resolving';
      if (action.name.trim().length === 0) return 'a card name cannot be empty';
      if (state.pendingEntryCardNameChoice !== undefined) {
        const entryObj = lookupObject(state.objects, state.pendingEntryCardNameChoice.oid);
        const rep = entryObj === undefined ? undefined : printedEntryReplacement(entryObj.card);
        if (rep?.kind === 'chooseCardName') {
          const nonland =
            ('nonlandOnly' in rep && rep.nonlandOnly === true) || ('nonland' in rep && rep.nonland === true);
          const noncreature = 'noncreature' in rep && rep.noncreature === true;
          if (nonland && namesKnownLand(state, action.name)) {
            return 'the chosen name must be a nonland card name';
          }
          if (noncreature && namesKnownCreature(state, action.name)) {
            return 'the chosen name must be a noncreature card name';
          }
        }
      }
      if (state.pendingCardNameChoice?.targetPlayer !== undefined && namesKnownLand(state, action.name)) {
        return 'the chosen name must be a nonland card name';
      }
      return action.name.length <= MAX_CARD_NAME_LENGTH
        ? null
        : `a card name cannot exceed ${String(MAX_CARD_NAME_LENGTH)} characters`;
    case 'chooseNamedZoneExile':
      if (decision.kind !== 'namedZoneExile') return 'no named-zone exile choice is resolving';
      if (action.oid === null) return null;
      return decision.cards.includes(action.oid) ? null : `${action.oid} is not an available named card`;
    case 'chooseSpellTargets':
      if (decision.kind !== 'spellTargets') return 'no spell is choosing new targets';
      return validateSpellTargetChoice(state, action);
    case 'chooseEntryCopy':
      if (decision.kind !== 'entryCopy') return 'no permanent is choosing copied entry values';
      if (action.oid !== decision.oid) return 'that permanent is not awaiting copied entry values';
      if (action.copyOf === null) return null;
      return decision.creatures.includes(action.copyOf)
        ? null
        : `${action.copyOf} is not a legal creature to copy`;
    case 'chooseEntryCounterPermanent':
      if (decision.kind !== 'entryCounter') return 'no permanent is choosing an as-entry counter bearer';
      if (action.oid !== decision.oid) return 'that permanent is not awaiting an entry counter choice';
      return decision.permanents.includes(action.permanent)
        ? null
        : `${action.permanent} is not a legal entry counter bearer`;
    case 'chooseEntryAuraHost':
      if (decision.kind !== 'entryAura') return 'no Aura is choosing an as-entry host';
      if (action.oid !== decision.oid) return 'that Aura is not awaiting an entry host';
      return decision.permanents.includes(action.host) ? null : `${action.host} is not a legal Aura host`;
    case 'chooseEntryTimestampNext':
      if (decision.kind !== 'entryTimestampOrder') return 'no entry timestamp order is being chosen';
      return decision.remaining.includes(action.oid)
        ? null
        : `${action.oid} is not available in the current entry timestamp order`;
    case 'chooseEntryCharacteristics':
      if (decision.kind !== 'entryCharacteristics') {
        return 'no creature is choosing as-entry characteristics';
      }
      if (action.oid !== decision.oid) return 'that creature is not awaiting entry characteristics';
      return Number.isSafeInteger(action.mode) && action.mode >= 0 && action.mode < decision.modes.length
        ? null
        : `${String(action.mode)} is not a legal entry characteristic mode`;
    case 'chooseEntryOptionalCounter':
      if (decision.kind !== 'entryOptionalCounter') {
        return 'no permanent is choosing an optional entry counter';
      }
      return action.oid === decision.oid
        ? null
        : 'that permanent is not awaiting an optional entry counter choice';
    case 'chooseEntryPayLife':
      if (decision.kind !== 'entryPayLife') {
        return 'no permanent is choosing an entry life payment';
      }
      if (action.oid !== decision.oid) return 'that permanent is not awaiting an entry life payment';
      if (action.life !== decision.life) return 'that is not the offered entry life payment';
      return decision.options.some(
        (option) => option.type === 'chooseEntryPayLife' && option.pay === action.pay,
      )
        ? null
        : `you cannot pay ${String(decision.life)} life`;
    case 'chooseEntryLandSacrifice': {
      if (decision.kind !== 'entryLandSacrifice' || action.oid !== decision.oid)
        return 'that permanent is not awaiting an entry land sacrifice';
      const pair = action.sacrifices === null ? null : [...action.sacrifices].sort();
      return decision.options.some(
        (option) =>
          option.type === 'chooseEntryLandSacrifice' &&
          canonicalJson(option.sacrifices) === canonicalJson(pair),
      )
        ? null
        : 'choose exactly two distinct controlled untapped lands or decline';
    }
    case 'chooseEntryPlayer': {
      if (decision.kind !== 'entryPlayer') return 'no permanent is choosing an as-entry player';
      if (action.oid !== decision.oid) return 'that permanent is not awaiting an entry player';
      if (state.pendingEntryPlayerChoice?.opponentOnly === true && action.chosen === decision.player) {
        return 'you must choose an opponent';
      }
      return state.players.some((player) => player.id === action.chosen)
        ? null
        : `${String(action.chosen)} is not a player in this game`;
    }
    case 'chooseEntryCreatureType':
      if (decision.kind !== 'entryCreatureType') return 'no permanent is choosing an as-entry creature type';
      if (action.oid !== decision.oid) return 'that permanent is not awaiting an entry creature type';
      return CREATURE_TYPES.includes(action.creatureType)
        ? null
        : `${action.creatureType} is not a creature type`;
    case 'chooseEntryBasicLandType':
      if (decision.kind !== 'entryBasicLandType')
        return 'no permanent is choosing an as-entry basic land type';
      if (action.oid !== decision.oid) return 'that permanent is not awaiting an entry basic land type';
      return BASIC_LAND_TYPES.includes(action.basicLandType)
        ? null
        : `${action.basicLandType} is not a basic land type`;
    case 'chooseEntryColors':
      if (decision.kind !== 'entryColors') return 'no permanent is choosing as-entry colors';
      if (action.oid !== decision.oid) return 'that permanent is not awaiting entry colors';
      return decision.options.some(
        (option) =>
          option.type === 'chooseEntryColors' &&
          option.colors[0] === action.colors[0] &&
          option.colors[1] === action.colors[1],
      )
        ? null
        : 'entry colors must be two distinct colors in WUBRG order';
    case 'allocateDamagePrevention': {
      if (decision.kind !== 'damagePrevention') return 'no damage prevention allocation is pending';
      if (action.sourceOid !== decision.source.sourceOid) {
        return `${action.sourceOid} is not the source currently being allocated`;
      }
      const slotRecipient = decision.source.recipient;
      const named = action.recipient;
      if (
        (slotRecipient === undefined) !== (named === undefined) ||
        (slotRecipient !== undefined &&
          named !== undefined &&
          (slotRecipient.kind !== named.kind ||
            (slotRecipient.kind === 'player' && named.kind === 'player'
              ? slotRecipient.player !== named.player
              : slotRecipient.kind === 'permanent' &&
                named.kind === 'permanent' &&
                slotRecipient.oid !== named.oid)))
      ) {
        return 'that recipient is not the one currently being allocated';
      }
      if (!Number.isSafeInteger(action.amount)) return 'the prevention allocation must be a safe integer';
      const pending = state.pendingDamagePrevention;
      if (pending === undefined) return 'no damage prevention allocation is pending';
      const { minimum, maximum } = damagePreventionRange(pending);
      return action.amount < minimum || action.amount > maximum
        ? `the prevention allocation must be between ${String(minimum)} and ${String(maximum)}`
        : null;
    }
    case 'scry':
    case 'surveil': {
      if (decision.kind !== action.type) return `no ${action.type} is resolving`;
      const rest = action.type === 'scry' ? action.bottom : action.graveyard;
      if (action.top.length + rest.length !== decision.cards.length) {
        return `the ${action.type} choice must place every looked-at card exactly once`;
      }
      const wanted = new Set(decision.cards);
      const seen = new Set<ObjectId>();
      for (const oid of [...action.top, ...rest]) {
        if (!wanted.has(oid)) return `${oid} is not in the ${action.type} window`;
        if (seen.has(oid)) return `${oid} listed twice`;
        seen.add(oid);
      }
      return seen.size === wanted.size ? null : `the ${action.type} choice must place every looked-at card`;
    }
    case 'orderTopLibrary':
      if (decision.kind !== 'topLibraryOrder') return 'no top-library order is resolving';
      return sameMembers(action.cards, decision.cards)
        ? null
        : 'the order must contain every looked-at card exactly once';
    case 'chooseTopLibraryShuffle':
      return decision.kind === 'topLibraryShuffle' ? null : 'no top-library shuffle choice is resolving';
    case 'selectFromTopLibrary': {
      if (decision.kind !== 'topLibrarySelect') return 'no top-library selection is resolving';
      const taken = action.chosen === null ? [] : [action.chosen, ...(action.alsoChosen ?? [])];
      if (state.pendingTopLibrary?.selectionTake === 2) {
        if (taken.length !== Math.min(2, decision.cards.length))
          return 'this selection must take two cards, or every card in a shorter window';
        if (new Set(taken).size !== taken.length || taken.some((oid) => !decision.eligible.includes(oid)))
          return 'the selected cards must be distinct eligible cards';
        if (taken.length > 1 && decision.cards.indexOf(taken[0]!) >= decision.cards.indexOf(taken[1]!))
          return 'the selected cards must be named in library order';
      }
      if (
        action.alsoChosen !== undefined &&
        (state.pendingTopLibrary?.selectionTake !== 2 ||
          action.alsoChosen.length !== 1 ||
          action.chosen === null)
      )
        return 'only a two-card selection names one additional card';
      if (
        action.chosen === null &&
        state.pendingTopLibrary?.selectionMandatory === true &&
        decision.eligible.length > 0
      )
        return 'this unrestricted selection must take a card';
      if (action.chosen !== null && !decision.eligible.includes(action.chosen))
        return 'that card is not an eligible selection';
      const expected = decision.cards.filter((oid) => !taken.includes(oid));
      if (
        ((state.pendingTopLibrary?.selectionRest === 'graveyard' &&
          state.pendingTopLibrary.selectionOwnerOrder !== true) ||
          state.pendingTopLibrary?.selectionRest === 'randomBottom') &&
        JSON.stringify(action.rest) !== JSON.stringify(expected)
      ) {
        return state.pendingTopLibrary.selectionRest === 'graveyard'
          ? 'the graveyard remainder must preserve the revealed order'
          : 'a random bottom remainder has no player ordering choice';
      }
      return sameMembers(action.rest, expected)
        ? null
        : 'the remainder must contain every unchosen card exactly once';
    }
    case 'separateTopLibraryPiles':
      if (decision.kind !== 'topLibraryPartition') return 'no top-library partition is resolving';
      return sameMembers([...action.first, ...action.second], decision.cards)
        ? null
        : 'the piles must contain every revealed card exactly once';
    case 'chooseTopLibraryPile':
      return decision.kind === 'topLibraryPile' ? null : 'no top-library pile choice is resolving';
    case 'searchLibrary': {
      if (decision.kind !== 'searchLibrary') return 'no search is resolving';
      const asking = state.pendingSearch?.optional === true && state.pendingSearch.accepted !== true;
      if (action.answer !== undefined) {
        return asking && action.found === null
          ? null
          : 'only an unanswered optional search takes an accept or decline answer, and it names no card';
      }
      if (asking) return 'an optional search must first be accepted or declined';
      if (action.found === null) {
        return state.pendingSearch?.mayFail === true ? null : 'this unrestricted search must find a card';
      }
      return decision.cards.includes(action.found)
        ? null
        : `${action.found} is not a card this search may find`;
    }
    case 'chooseSearchDestination':
      if (decision.kind !== 'searchDestination') return 'no search destination is being chosen';
      return decision.cards.includes(action.one) ? null : `${action.one} is not a card found by this search`;
    case 'chooseFromGraveyard': {
      if (decision.kind !== 'graveyardChoice') return 'no graveyard choice is resolving';
      if (action.chosen === null) return null;
      return decision.cards.includes(action.chosen)
        ? null
        : `${action.chosen} is not a card this effect may take from a graveyard`;
    }
    case 'chooseFromRevealedHand': {
      if (decision.kind !== 'revealedHandChoice') return 'no hand choice is resolving';
      if (action.chosen === null) {
        return decision.privatePlacement ||
          state.pendingRevealedHandChoice?.outcome.kind === 'mayCastWithoutPayingManaCost'
          ? null
          : 'this revealed-hand choice cannot be declined';
      }
      return decision.cards.includes(action.chosen)
        ? null
        : `${action.chosen} is not an eligible card from the hand`;
    }
    case 'chooseOptionalSacrifice': {
      if (decision.kind !== 'optionalSacrifice') return 'no optional sacrifice is resolving';
      return action.oid === null || decision.permanents.includes(action.oid)
        ? null
        : 'that creature cannot be sacrificed';
    }
    case 'chooseSoulbondPair': {
      if (decision.kind !== 'soulbondPair') return 'no soulbond pairing is resolving';
      return action.partner === null || decision.partners.includes(action.partner)
        ? null
        : `${action.partner} is not a creature this soulbond ability may pair`;
    }
    case 'chooseFromBattlefield': {
      if (decision.kind !== 'battlefieldChoice') return 'no battlefield choice is resolving';
      return decision.permanents.includes(action.chosen)
        ? null
        : `${action.chosen} is not a permanent this effect may return`;
    }
    case 'choosePopulateToken': {
      if (decision.kind !== 'populate') return 'no Populate choice is resolving';
      return decision.tokens.includes(action.token)
        ? null
        : `${action.token} is not a creature token this effect may copy`;
    }
    case 'declareAttackers':
      if (decision.kind !== 'declareAttackers') return 'attackers are not being declared';
      return validateAttackerDeclaration(state, action.player, action);
    case 'declareBlockers':
      if (decision.kind !== 'declareBlockers') return 'blockers are not being declared';
      return validateBlockDeclaration(state, action.player, action);
    case 'orderBlockers':
      if (decision.kind !== 'orderBlockers') return 'blocker order is not being chosen';
      return validateOrdering(state, action.orders);
    case 'orderAttackers':
      if (decision.kind !== 'orderAttackers') return 'attacker order is not being chosen';
      return validateAttackerOrdering(state, action.orders);
    case 'mulligan':
      if (decision.kind !== 'mulligan') return 'the opening hands are already settled';
      return canMulligan(state, action.player)
        ? null
        : `you have already mulliganed ${String(state.config.openingHandSize)} times`;
    case 'keepHand':
      if (decision.kind !== 'mulligan') return 'the opening hands are already settled';
      return validateSelection(
        state,
        decision.hand,
        decision.count,
        action.bottom,
        `you must put exactly ${String(decision.count)} on the bottom`,
      );
    case 'chooseOpeningHandAction': {
      if (decision.kind !== 'openingHandAction') return 'you owe a different decision first';
      if (action.oid === null) return null;
      const object = tryObject(state, action.oid);
      if (object === undefined || object.zone !== 'hand' || object.owner !== action.player) {
        return 'card is not in your opening hand';
      }
      return openingHandActionOf(object.card) === undefined
        ? 'card has no eligible opening-hand action'
        : null;
    }
    case 'discard':
      if (decision.kind !== 'discard') return 'you are not discarding';
      return validateSelection(
        state,
        decision.hand,
        decision.count,
        action.oids,
        `you must discard exactly ${String(decision.count)}`,
      );
    case 'chooseDiscards':
      if (decision.kind !== 'handDiscard') return 'no discard is resolving';
      if (
        decision.unlessSingleOids !== undefined &&
        (state.pendingSelection ?? []).length === 0 &&
        action.oids.length === 1 &&
        decision.unlessSingleOids.includes(action.oids[0]!)
      ) {
        return null;
      }
      return validateSelection(
        state,
        decision.hand,
        decision.count,
        action.oids,
        `you must name exactly ${String(decision.count)} to discard`,
        decision.owner === decision.player ? 'your' : "that player's",
      );
  }
}
