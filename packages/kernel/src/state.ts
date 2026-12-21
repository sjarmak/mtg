/**
 * Immutable game state.
 *
 * Every field is `readonly` all the way down and every update returns a new
 * object that structurally shares the untouched branches. That is what makes
 * `fork` O(1): a fork is just another reference to the same frozen graph, so
 * rollouts, MCTS and what-if analysis cost nothing but the pointer (the shape
 * Argentum's `gym` module proves out; see `docs/research/prior-art-engines.md`
 * §4).
 */
import type {
  BasicLandType,
  CardOpeningHandAction,
  EmblemSpec,
  EntryCharacteristicMode,
  GrantableKeyword,
  GraveyardArrivalGrant,
  GraveyardChoiceControl,
  GraveyardChoiceDestination,
  InstantCard,
  Keyword,
  KeywordAbility,
  LandCard,
  ManaColor,
  ManaCost,
  SearchDestinationPlan,
  SearchFilterQuota,
  SorceryCard,
  TargetFilter,
  TriggeredAbility,
  TriggeringCreatureCondition,
  TriggeringPlayerCondition,
  TriggeringStackObjectCondition,
} from '@mtg/dsl';
import {
  isSplitRoom,
  sortColors,
  splitRoomFaceOf,
  ZERO_MANA_COST,
  type Ability,
  type Card,
  type CardFilter,
  type CardKind,
  type CastableCard,
  type Color,
  type CounterKind,
  type CreatureCard,
  type DelayedCreatureDeathEffect,
  type Pareto26cTokenProfile,
  type Pareto28aTokenSpec,
  type Effect,
} from '@mtg/dsl';
import { MANA_COLORS } from '@mtg/dsl';
import type { Action } from './actions';
import type { ContinuousEffect, Counters } from './continuous';
import type { DamageInstance, DamagePreventionAllocation, DamagePreventionPlan } from './damage-types';
import type { ObjectId, PlayerId } from './ids';
import type { ForcedRun } from './mandatory-loop';
import type { ObjectTable } from './object-table';
import { PLAYER_IDS } from './ids';
import type { PendingTrigger } from './triggers';
import type { DamageRecipient, ReplacementEffect } from './replacement-effects';
import type { DetentionRule } from './detention';
import type { DamageRetaliationRule } from './damage-retaliation';
import type { AttackDebuffRule } from './attack-debuff';
import type { QuickFormatEmblem } from './quick-emblems';
import type { RngState } from './rng';

export type ZoneId =
  'library' | 'hand' | 'battlefield' | 'graveyard' | 'exile' | 'stack' | 'command' | 'landStation';

/** Counter kinds accepted by an intrinsic as-entry counter replacement. */
export type EntryCounterKind = Extract<
  CounterKind,
  | 'plusOnePlusOne'
  | 'minusOneMinusOne'
  | 'charge'
  | 'wish'
  | 'lore'
  | 'gem'
  | 'brick'
  | 'doom'
  | 'flood'
  | 'time'
  | 'arrowhead'
  | 'fade'
  | 'ice'
>;

/** Mana colors plus colorless; the pool is a counter per kind. */
export type { ManaColor } from '@mtg/dsl';
export { MANA_COLORS };

export interface RestrictedManaEntry {
  readonly color: ManaColor;
  readonly amount: number;
  readonly restriction: 'creatureSpells' | 'creatureSpellsOfChosenType';
  readonly chosenType?: string;
  readonly cannotBeCountered?: true;
}

export interface ManaPool {
  readonly W: number;
  readonly U: number;
  readonly B: number;
  readonly R: number;
  readonly G: number;
  readonly C: number;
  readonly restrictedC?: number;
  readonly hasteC?: number;
  /** CR 106.6: mana that may be spent only to cast a creature spell of the named subtype. */
  readonly restrictedCreatureTypes?: readonly { readonly color: ManaColor; readonly subtype: string }[];
  /** Mana restricted to casting spells or activating abilities of permanents with the named subtype (Smokebraider). */
  readonly restrictedSubtype?: readonly {
    readonly subtype: string;
    readonly color: ManaColor;
    readonly amount: number;
  }[];
  readonly restrictedMana?: readonly RestrictedManaEntry[];
  /** CR 106.6: mana restricted to casting instant or sorcery spells (Vodalian Arcanist, Jaya Ballard). */
  readonly restrictedInstantOrSorcery?: Partial<Record<ManaColor, number>>;
  /** CR 106.6: mana restricted to casting kicked spells (Elfhame Druid). */
  readonly restrictedKicked?: Partial<Record<ManaColor, number>>;
  /** CR 106.6 / Jegantha, the Wellspring: colored mana that can't be spent to pay generic mana costs. */
  readonly noGenericMana?: Partial<Record<Color, number>>;
  /** CR 106.6: mana carrying a delayed spell-copy trigger when spent to cast a matching spell. */
  readonly copySpellMana?: readonly {
    readonly color: ManaColor;
    readonly spellColor: Color;
    readonly cardTypes: readonly ('instant' | 'sorcery')[];
    readonly sourceOid: ObjectId;
  }[];
  /** CR 106.6: mana carrying a Path of Ancestry trigger when spent on a creature sharing a type with your commander. */
  readonly commanderTypeScryMana?: readonly {
    readonly color: ManaColor;
    readonly count: number;
    readonly sourceOid: ObjectId;
  }[];
}

/** Remaining private choices while one mana ability distributes a live amount across colors. */
export interface PendingManaCombination {
  readonly player: PlayerId;
  readonly sourceOid: ObjectId;
  readonly abilityIndex: number;
  readonly colors: readonly ManaColor[];
  readonly remaining: number;
  readonly restrictedSubtype?: string;
}

export const EMPTY_MANA_POOL: ManaPool = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };

/** One persistent emblem controlled by the player who created it. */
export interface Emblem {
  readonly id: string;
  readonly controller: PlayerId;
  readonly spec: EmblemSpec;
}

/**
 * One particular exile incarnation of a card linked to a source.
 *
 * The object id alone is insufficient: this kernel keeps a physical card's id
 * stable across zone changes, while CR 400.7 makes the object that returns to
 * exile a new object. `linkId` is the capability minted for the move this
 * search made; the card carries it only until its next zone change.
 */
export interface LinkedExileReference {
  readonly oid: ObjectId;
  readonly linkId: number;
}

export interface TokenLinkedExileReference {
  readonly id: number;
  readonly sourceOid: ObjectId;
  readonly sourceCard: Card;
  readonly sourceAbilityIndex: number;
  readonly controller: PlayerId;
  readonly card: { readonly oid: ObjectId; readonly incarnation: number } | null;
  readonly tokens: readonly { readonly oid: ObjectId; readonly incarnation: number }[];
  readonly triggered: boolean;
}

/**
 * One zone change scheduled by a resolved effect for a future step.
 *
 * The physical oid is paired with its exile incarnation because CR 400.7
 * makes a card that leaves exile and later returns a different object. The
 * source values and controller are captured when the effect resolves; neither
 * source survival nor a later control change can rewrite the delayed trigger.
 */
interface DelayedZoneChangeBase {
  readonly id: number;
  readonly sourceOid: ObjectId;
  readonly sourceCard: Card;
  readonly sourceAbilityIndex: number;
  readonly controller: PlayerId;
  readonly targetOid: ObjectId;
  readonly targetIncarnation: number;
  readonly dueTurn: number;
}

export type DelayedZoneChange = DelayedZoneChangeBase &
  (
    | {
        readonly from: 'exile';
        readonly destination: 'battlefield';
        readonly tapped: boolean;
        readonly under: 'owner' | 'controller';
      }
    | {
        readonly from: 'graveyard';
        readonly destination: 'battlefield';
        readonly tapped: false;
        readonly under: 'controller';
      }
    | {
        readonly from: 'graveyard';
        readonly destination: 'battlefield';
        readonly tapped: false;
        readonly under: 'controller';
        readonly counter: CounterKind;
        readonly count: number;
        readonly alsoBecomes: GraveyardArrivalGrant;
      }
    | {
        readonly from: 'graveyard';
        readonly destination: 'battlefield';
        readonly tapped: false;
        readonly under: 'controller';
        readonly when: 'nextControllerUpkeep';
        readonly extraTargets?: readonly { readonly oid: ObjectId; readonly incarnation: number }[];
      }
    | {
        readonly from: 'graveyard';
        readonly destination: 'battlefield';
        readonly tapped: false;
        readonly under: 'controller';
        readonly transformed: true;
      }
    | {
        readonly from: 'battlefield';
        readonly destination: 'exile';
        readonly tapped: false;
        readonly under: 'owner';
        readonly when?: 'nextEndStep';
      }
    | {
        readonly from: 'exile';
        readonly destination: 'battlefield';
        readonly tapped: false;
        readonly under: 'owner';
        readonly when: 'nextControllerUpkeep';
        readonly grantHaste?: true;
      }
  );

/** One source-incarnation-bound counter placement due at the next end step. */
export interface DelayedCounterPlacement {
  readonly id: number;
  readonly sourceOid: ObjectId;
  readonly sourceCard: Card;
  readonly sourceAbilityIndex: number;
  readonly controller: PlayerId;
  readonly targetOid: ObjectId;
  readonly targetIncarnation: number;
  readonly dueTurn: number;
  readonly counter: CounterKind;
  readonly count: number;
}

export interface DelayedCreatureDeath {
  readonly id: number;
  readonly sourceOid: ObjectId;
  readonly sourceCard: Card;
  readonly sourceAbilityIndex: number;
  readonly controller: PlayerId;
  readonly watchedOid: ObjectId;
  readonly watchedIncarnation: number;
  readonly delayedEffect: DelayedCreatureDeathEffect;
  readonly createTokenOnDeath?: { readonly token: Pareto26cTokenProfile; readonly count: number };
  readonly turn: number;
}

export interface DelayedCreatureDeathTrigger extends DelayedCreatureDeath {
  readonly diedController: PlayerId;
}

export interface DelayedTokenDeparture {
  readonly id: number;
  readonly sourceOid: ObjectId;
  readonly sourceCard: Card;
  readonly sourceAbilityIndex: number;
  readonly controller: PlayerId;
  readonly tokens: readonly { readonly oid: ObjectId; readonly incarnation: number }[];
  readonly when: 'nextEndStep' | 'endOfCombat';
  readonly action: 'sacrifice' | 'exile' | 'destroy' | 'returnToHand';
  readonly dueTurn: number;
}

/** One controller-bound copy trigger waiting for the next qualifying cast this turn. */
export interface DelayedSpellCopy {
  readonly id: number;
  readonly sourceOid: ObjectId;
  readonly sourceCard: Card;
  readonly sourceAbilityIndex: number;
  readonly controller: PlayerId;
}

/** The one-shot record plus the exact spell incarnation that caused it to fire. */
export interface DelayedSpellCopyTrigger extends DelayedSpellCopy {
  readonly spellOid: ObjectId;
}

/**
 * CR 702.88a: a spell cast from hand with rebound was exiled on resolution and
 * schedules one optional cast from exile without paying its mana cost at its
 * controller's next upkeep.
 */
export interface DelayedRebound {
  readonly id: number;
  readonly oid: ObjectId;
  /** CR 400.7: the exact exile incarnation created when rebound exiled the spell. */
  readonly incarnation: number;
  readonly controller: PlayerId;
  readonly sourceCard: InstantCard | SorceryCard;
}

/**
 * CR 702.99a: an exiled spell card encoded on a specific battlefield creature
 * incarnation. Whenever that creature deals combat damage to a player, its
 * controller may cast a copy of the encoded card without paying its mana cost.
 */
export interface EncodedCipherLink {
  readonly id: number;
  readonly exiledOid: ObjectId;
  readonly exiledIncarnation: number;
  readonly hostOid: ObjectId;
  readonly hostIncarnation: number;
  readonly sourceCard: InstantCard | SorceryCard;
}

/**
 * A card (or token) in play. `card` is the DSL record and never changes;
 * everything mutable about the object lives beside it, and everything *derived*
 * (power, toughness, keywords) is computed by the layer system in `layers.ts`
 * rather than stored, so continuous effects can never desynchronize.
 */
export interface GameObject {
  readonly oid: ObjectId;
  /** The physical card face, unchanged across every zone and incarnation. */
  readonly card: Card;
  /** Active alternate face while this object is a spell or permanent. */
  readonly faceCard?: CastableCard | LandCard;
  /** CR 614.1c / Realmwright: chosen basic land type stored on this permanent. */
  readonly chosenBasicLandType?: BasicLandType;
  /** Noncopiable CR 702.103 type change, ending on detachment or a zone change. */
  readonly bestowed?: true;
  /** CR 702.37 / CR 708 / CR 406.3: true while this spell/permanent (morph) or exiled card (Bomat Courier) is face down. */
  readonly faceDown?: true;
  /** CR 702.168 / CR 708.2a: true when this face-down spell/permanent was cast with disguise and has ward {2}. */
  readonly faceDownWard?: true;
  /** CR 709.5: unlocked state of left (0) and right (1) doors of a Room permanent on the battlefield. */
  readonly unlockedDoors?: readonly [boolean, boolean];
  /** CR 701.60: true while this creature is suspected (has menace and can't block). */
  readonly suspected?: true;
  /** CR 701.38: player who goaded this creature until that player's next turn. */
  readonly goadedUntilNextTurnBy?: PlayerId;
  /** CR 614.1a: if this permanent would leave the battlefield, exile it instead (Kheru Lich Lord). */
  readonly exileInsteadOfLeavingBattlefield?: true;
  readonly timeCounters?: number;
  readonly suspendHasteFor?: PlayerId;
  readonly evoked?: true;
  /** CR 702.109a: true while on the stack/battlefield if this spell's dash cost was paid. */
  readonly dashed?: true;
  /** CR 702.30a: true when this permanent entered under its controller's control since their last upkeep. */
  readonly echoPending?: true;
  readonly gainedBloodthirst?: number;
  /** Player who resolved this card's Adventure; cleared when it leaves exile. */
  readonly adventureCaster?: PlayerId;
  readonly flashbackCast?: true;
  /** CR 702.27a: true while on the stack if this spell's buyback cost was paid. */
  readonly buybackPaid?: true;
  /** CR 702.138a: true while on the stack/battlefield if this card was cast using its escape ability. */
  readonly escaped?: true;
  /** CR 614.1a: true while on the stack if leaving to graveyard should exile instead (e.g. Jace, Telepath Unbound). */
  readonly exileIfWouldGoToGraveyard?: true;
  /** CR 702.34a / CR 601.3: temporary flashback or graveyard-cast permission granted until end of turn. */
  readonly flashbackGrant?: {
    readonly turn: number;
    readonly cost: ManaCost;
    readonly exileOnlyFromGraveyard?: true;
  };
  /** CR 702.88a: true while on the stack if this spell was cast from its controller's hand. */
  readonly castFromHand?: true;
  /** CR 702.88a / Taigam, Ojutai Master: true while on the stack if a trigger granted rebound to this spell. */
  readonly reboundGranted?: true;
  /** CR 601.2 / Dragons of Tarkir reveal cycle: subtypes revealed from hand or controlled as this spell was cast. */
  readonly revealedOrControlledSubtypesAsCast?: readonly string[];
  /** CR 608.2h: true while on the stack if this spell was cast from a graveyard. */
  readonly castFromGraveyard?: true;
  /** CR 702.143a: foretold face-down card in exile (castable on a later turn for its foretell cost). */
  readonly foretold?: { readonly owner: PlayerId; readonly turn: number };
  /** CR 702.35a: card discarded into exile via Madness (castable by this player for its madness cost). */
  readonly madnessExiledBy?: PlayerId;
  /** CR 702.171b: true while this Mount permanent is saddled until end of turn. */
  readonly saddledThisTurn?: true;
  /** CR 702.171: creatures that saddled this Mount this turn. */
  readonly saddledByOids?: readonly ObjectId[];
  /** CR 701 / Strixhaven Prepare: true while this creature is prepared on the battlefield. */
  readonly prepared?: true;
  /** CR 702.176 / Impending: true while cast for its impending cost (not a creature while time counters remain). */
  readonly castWithImpending?: true;
  /** CR 702.33: which dual-kicker branch was paid when this spell/permanent was cast. */
  readonly kickerBranch?: 'first' | 'second' | 'both';
  /** CR 702.143a: true while on the stack/battlefield if this spell was cast for its foretell cost. */
  readonly wasForetold?: true;
  /** CR 406: true while on the stack/battlefield if this spell was cast from exile. */
  readonly castFromExile?: true;
  /** CR 702.82a: number of permanents devoured as this creature entered the battlefield. */
  readonly devouredCount?: number;
  /** CR 702.82a: creature subtypes of each permanent devoured on entry (e.g. Voracious Dragon). */
  readonly devouredSubtypes?: readonly (readonly string[])[];
  /** CR 404: tracks cards discarded or put into a graveyard from a library this turn (Ghost of Ramirez DePietro). */
  readonly putIntoGraveyardFromZoneTurn?: {
    readonly turn: number;
    readonly from: 'hand' | 'library';
  };
  /** CR 702.110: last creature exploited by this permanent (e.g. Profaner of the Dead). */
  readonly lastExploited?: {
    readonly wasToken: boolean;
    readonly power: number;
    readonly toughness: number;
    readonly subtypes: readonly string[];
  };
  /** CR 601.2h: true while on the stack if no mana was spent to cast this spell (Nix). */
  readonly noManaSpentToCast?: true;
  /** CR 700.13: total mana spent to cast this spell (Expend tracking). */
  readonly spellManaSpent?: number;
  /** Colorless mana ({C}) spent to cast this spell (e.g. Desecrate Reality Adamant). */
  readonly colorlessManaSpent?: number;
  /** CR 603.6a: true if this permanent entered the battlefield tapped. */
  readonly enteredTapped?: true;
  /** CR 603.10: last-known counters on a permanent immediately before leaving the battlefield. */
  readonly lastKnownCounters?: Readonly<Partial<Record<CounterKind, number>>>;
  /** CR 701.31: this permanent became monstrous; a new object after any zone change clears it. */
  readonly monstrous?: true;
  /** CR 716.2a: current Class level on the battlefield (defaults to 1 when entering). */
  readonly classLevel?: number;
  readonly hastedBySpentMana?: true;
  /** CR 601.2h: mana colors actually spent to cast this spell (and carried onto the permanent it becomes). */
  readonly manaColorsSpent?: readonly Color[];
  readonly exileCastPermission?: { readonly player: PlayerId; readonly turn: number | null };
  readonly exilePlayPermission?: {
    readonly player: PlayerId;
    readonly turn: number | null;
    readonly castOnly?: true;
    readonly indefiniteUntilSourceLeaves?: { readonly oid: ObjectId; readonly incarnation: number };
    /** CR 609.4: castable for as long as the card remains exiled (Gonti, Lord of Luxury). */
    readonly indefinite?: true;
    readonly anyManaType?: true;
    readonly anyColorMana?: true;
    readonly whileExiled?: true;
    /** Playable until end of the specified turn number (Cori Mountain Monastery). */
    readonly throughTurn?: number;
  };
  /** CR 725.2b: underlying cards merged into this permanent via Mutate, contributing all their abilities. */
  readonly mutatedCards?: readonly Card[];
  /** CR 725.3: component object IDs merged into this permanent that move together on zone change. */
  readonly mutatedComponentOids?: readonly ObjectId[];
  /** Original printed card preserved when a mutating creature merged over this permanent. */
  readonly mutatedBaseCard?: Card;
  /** CR 601.2 / Havengul Lich: temporary permission to cast this card from a graveyard this turn. */
  readonly graveyardCastPermission?: {
    readonly player: PlayerId;
    readonly turn: number;
    readonly grantActivatedAbilitiesTo?: ObjectId;
  };
  /** True while this exiled card was exiled face down (e.g., Pyxis of Pandemonium). */
  readonly faceDownInExile?: true;
  /** Whip of Erebos: exile at next end step, and if it would leave the battlefield exile it instead. */
  readonly exileOnLeaveOrEndStep?: { readonly turn: number; readonly owner: PlayerId };
  /**
   * Copiable values established as this permanent entered (CR 707.2).
   *
   * This is a card snapshot rather than a source id: later changes to, or the
   * departure of, the chosen permanent do not change the copy. It exists only
   * on the battlefield incarnation and `moveObject` clears it on every zone
   * change, so blinking the physical Clone exposes its own printed face again.
   */
  readonly copiableCard?: Card;
  /** Player fixed by this battlefield incarnation's as-enters choice. */
  readonly chosenPlayer?: PlayerId;
  /** Archangel of Strife: war or peace choice made by each player as this creature entered. */
  readonly warOrPeaceByPlayer?: Readonly<Record<PlayerId, 'war' | 'peace'>>;
  /** Card name fixed by this battlefield incarnation's as-enters choice. */
  readonly chosenCardName?: string;
  readonly chosenCreatureType?: string;
  readonly chosenCardType?: Card['kind'];
  readonly convokedByOids?: readonly ObjectId[];
  readonly delvedInstantSorceryCount?: number;
  readonly sacrificeAtNextCleanup?: true;
  /** Permanent fixed by this battlefield incarnation's as-enters choice (e.g. Dauntless Bodyguard). */
  readonly chosenPermanentOid?: ObjectId;
  readonly chosenPermanentIncarnation?: number;
  readonly lastKnownChosenPermanentOid?: ObjectId;
  readonly lastKnownChosenPermanentIncarnation?: number;
  /** Noncopiable parity fixed by this battlefield incarnation's as-enters choice (Ashling's Prerogative). */
  readonly chosenParity?: 'odd' | 'even';
  /** Noncopiable Siege mode fixed as this permanent entered (Fate Reforged Siege cycle). */
  readonly chosenSiegeMode?: 'Khans' | 'Dragons';
  /** Counter kind that causes this permanent to sacrifice itself when targeted (Makeshift Mannequin). */
  readonly fragileWhenTargetedCounter?: CounterKind;
  /** Counter kind that grants an additional basic land type while present on this land (Aquitect's Will). */
  readonly grantLandTypeWhileCounter?: {
    readonly counter: CounterKind;
    readonly landType: BasicLandType;
  };
  /** Noncopiable colors fixed by this battlefield incarnation's as-entry choice. */
  readonly chosenColors?: readonly Color[];
  /** Copiable values retained for abilities and triggers after departure. */
  readonly lastKnownCopiableCard?: Card;
  readonly kicked?: number;
  readonly lastKnownKicked?: number;
  /** CR 107.3i: announced X carried from the resolving permanent spell onto its ETB triggers. */
  readonly enteredChosenX?: number;
  readonly owner: PlayerId;
  readonly controller: PlayerId;
  /** Player currently designated to protect this Battle. Battlefield-only. */
  readonly protector?: PlayerId;
  /** This Siege is waiting for its intrinsic defeat trigger to leave the stack. */
  readonly siegeDefeatPending?: true;
  readonly zone: ZoneId;
  /**
   * How many zone changes this physical card has made.
   *
   * The kernel keeps `oid` stable so logs can follow a card, while CR 400.7
   * makes it a new object after every move. This counter distinguishes those
   * rules objects without perturbing the allocator used by stack objects and
   * continuous effects. Absence is the initial incarnation (`0`) so stored
   * positions from before this field remain byte-identical until a card moves.
   */
  readonly incarnation?: number;
  /**
   * CR 613.7 timestamp of this battlefield incarnation.
   *
   * Present exactly while the object is on the battlefield. A zone change
   * clears it, and every later entry mints a new value from `GameState.nextId`,
   * so derived static effects keep their true order even when the battlefield
   * array shrinks or a copied ability supplies the effect.
   */
  readonly battlefieldTimestamp?: number;
  /** Exile incarnations this battlefield incarnation linked to itself. */
  readonly linkedExile?: readonly LinkedExileReference[];
  /** Exact exile incarnations to return immediately on this source's departure. */
  readonly returnFromExileOnDeparture?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
    readonly destination?: 'battlefield' | 'hand';
  }[];
  /** Source-linked exile retained across one battlefield departure for LKI. */
  readonly lastKnownLinkedExile?: readonly LinkedExileReference[];
  /** Creature put onto the battlefield by this permanent (Diabolic Servitude). */
  readonly linkedReanimated?: { readonly oid: ObjectId; readonly incarnation: number };
  /** Source-linked reanimated creature retained across one battlefield departure for LKI. */
  readonly lastKnownLinkedReanimated?: { readonly oid: ObjectId; readonly incarnation: number };
  /** Capability proving this exact exile incarnation is still source-linked. */
  readonly linkedExileId?: number;
  /** Player who may play this card for as long as it remains in exile (e.g. Praetor's Grasp). */
  readonly playableFromExileBy?: PlayerId;
  /** Creatures this permanent blocked during the current combat (last-known for Cathedral Membrane). */
  readonly lastKnownBlockedCreatures?: readonly ObjectId[];
  /** CR 101.2: spell can't be countered while on the stack (Savage Summoning). */
  readonly cantBeCountered?: true;
  /** Additional +1/+1 counters granted by a cast-time modifier (Savage Summoning). */
  readonly entersWithExtraPlusOnePlusOne?: number;
  /** Last-known +1/+1 counter count captured when leaving the battlefield (Vastwood Hydra). */
  readonly lastKnownPlusOnePlusOneCounters?: number;
  /** Last-known charge counter count captured when leaving the battlefield (Ratchet Bomb). */
  readonly lastKnownChargeCounters?: number;
  readonly token: boolean;
  readonly tapped: boolean;
  readonly summoningSick: boolean;
  readonly damage: number;
  /** Turn number on which this battlefield incarnation entered the battlefield (CR 603.4). */
  readonly enteredTurn?: number;
  /** CR 700.2d: mode indices already chosen on this battlefield incarnation for each modal trigger ability index. */
  readonly chosenTriggerModes?: Readonly<Record<number, readonly number[]>>;
  /** True once any damage from a deathtouch source has been marked this turn. */
  readonly deathtouched: boolean;
  readonly cantRegenerateThisTurn?: true;
  /** Counters on the permanent; they change P/T in layer 7d (CR 613.4d). */
  readonly counters: Counters;
  /**
   * The permanent this one is attached to (CR 301.5), absent when it is
   * attached to nothing.
   *
   * Optional rather than a required `ObjectId | null`, which is `Counters`'
   * reasoning one field out: every object written before attachment existed
   * canonicalizes byte-identically after it, so no `stateFingerprint`, no
   * replay and no stored position moved because the kernel learned a new word.
   * Absence is also the honest spelling — an unattached Equipment is not
   * attached to a null permanent — and `exactOptionalPropertyTypes` makes the
   * kernel say so by omitting the key rather than assigning `undefined`, which
   * `detached` (`attach.ts`) is the one owner of.
   *
   * It is battlefield status like `tapped` and `counters`, so CR 400.7 resets
   * it on every zone change; `moveObject` does that for the same reason it
   * clears damage.
   */
  readonly attachedTo?: ObjectId;
  /** CR 303.4: player enchanted by a player-targeting Aura (e.g. Curse). Cleared on zone change. */
  readonly attachedToPlayer?: PlayerId;
  /**
   * The creature this one is paired with and the player who controlled both
   * when they were paired (CR 702.95b), absent while it is unpaired.
   *
   * Written on both creatures of a pair, so each names the other. Optional for
   * `attachedTo`'s reason one field up: an object that was never paired
   * canonicalizes byte-identically, so no `stateFingerprint`, replay or stored
   * position moved when the kernel learned soulbond. The controller is part of
   * the record because CR 702.95e unpairs the creatures when *another player*
   * gains control of either one, and a derived control change leaves no trace
   * on the object to compare against. Battlefield status like `tapped`, so CR
   * 400.7 clears it on every zone change; `pairing.ts` is its one owner.
   */
  readonly pair?: { readonly with: ObjectId; readonly controller: PlayerId };
  /**
   * Set while this permanent owes one skipped untap step (CR 302.6's other
   * half): the "it doesn't untap during its controller's next untap step" a
   * spell like Frost Breath or Sleep prints beside its tap.
   *
   * `true` or absent rather than a boolean, and optional rather than a required
   * `boolean`, for `attachedTo`'s reason at the field above: `false` and absent
   * would be two spellings of one state, and every object written before the
   * kernel learned this word canonicalizes byte-identically after it, so no
   * `stateFingerprint`, no replay and no stored position moved.
   *
   * It is consumed by the untap step whether or not it prevented anything, so a
   * permanent that was bounced back and recast, or untapped by something else
   * first, does not carry the debt into a later turn.
   *
   * Battlefield status like `tapped` and `counters`, so CR 400.7 resets it on
   * every zone change; `moveObject` deletes it where it deletes
   * `loyaltyActivatedTurn`.
   */
  readonly skipsNextUntap?: true;
  readonly skipsUntapOf?: PlayerId;
  readonly renowned?: true;
  /** CR 702.104b: whether an opponent paid tribute as this permanent entered the battlefield. */
  readonly tributePaid?: boolean;
  readonly controlledSourceUntapHolds?: readonly ControlledSourceUntapHold[];
  /** Turn number this permanent last paid a loyalty cost; reset only by a zone change. */
  readonly loyaltyActivatedTurn?: number;
  /** Number of loyalty abilities activated on this permanent during `loyaltyActivatedTurn`. */
  readonly loyaltyActivationsThisTurn?: number;
  /** Ability indexes with a printed once-each-turn limit and their last-used turn. */
  readonly activationLimitedTurns?: Readonly<Record<number, number>>;
  /** Layer-derived characteristics retained across one battlefield departure for LKI. */
  readonly lastKnownSourceCharacteristics?: SourceCharacteristics;
  /** Layer-derived non-keyword abilities retained across one battlefield departure for LKI. */
  readonly lastKnownAbilities?: readonly Ability[];
  /** Layer-derived controller retained across one battlefield departure for LKI. */
  readonly lastKnownController?: PlayerId;
  readonly lastKnownRecurrence?: readonly DeathRecurrence[];
  /** CR 702.55a: true when this card just entered a graveyard from the battlefield or after resolving with haunt. */
  readonly lastKnownHaunt?: true;
  readonly lastKnownSoulshift?: readonly number[];
  readonly lastKnownAfterlife?: readonly number[];
  /** CR 702.55b: battlefield incarnation this exiled card is currently haunting. */
  readonly haunting?: { readonly oid: ObjectId; readonly incarnation: number };
  /** Marked only on Momir-created tokens when Stonehewer Giant Avatar is active. */
  readonly momirToken?: true;
}

export interface DeathRecurrence {
  readonly keyword: 'persist' | 'undying';
  readonly hadCounter: boolean;
}

export interface ControlledSourceUntapHold {
  readonly sourceOid: ObjectId;
  readonly sourceIncarnation: number;
  readonly controller: PlayerId;
}

export interface SourceCharacteristics {
  readonly name?: string;
  readonly cardTypes?: readonly Card['kind'][];
  readonly colors: readonly Color[];
  readonly subtypes: readonly string[];
  /** Layer-6 keywords relevant when this source later deals damage. */
  readonly keywords?: readonly Keyword[];
  readonly infect?: true;
  readonly wither?: true;
  /** Counters carried when the source left the battlefield, for last-known-information readers. */
  readonly counters?: Counters;
  /** Layer-derived toughness retained on departure for `sourceToughness` LKI readers (CR 608.2h). */
  readonly toughness?: number;
}

export type Target =
  | { readonly kind: 'player'; readonly player: PlayerId }
  | { readonly kind: 'permanent'; readonly oid: ObjectId }
  | { readonly kind: 'card'; readonly oid: ObjectId }
  | { readonly kind: 'spell'; readonly oid: ObjectId };

/** Positive per-target damage shares, keyed by effect-list index. */
export type DamageAllocations = Readonly<Record<number, readonly number[]>>;

/** Which mutually exclusive CR 601.2f casting price the player announced. */
export type CastingCostChoice =
  | 'mana'
  | 'alternative'
  | 'overload'
  | 'withoutMana'
  | 'bestow'
  | 'flashback'
  | 'grantedFlashback'
  | 'retrace'
  | 'jumpStart'
  | 'escape'
  | 'evoke'
  | 'miracle'
  | 'foretell'
  | 'madness'
  | 'disturb'
  | 'mutate';

/** A cast or trigger whose plural members and damage shares are being collected. */
export interface PendingPluralTargets {
  readonly origin: 'cast' | 'activation' | 'trigger';
  readonly player: PlayerId;
  /** Card object for a cast; ability object for a trigger. */
  readonly oid: ObjectId;
  readonly targets: readonly (Target | null)[];
  readonly multiTargets: Readonly<Record<number, readonly Target[]>>;
  readonly damageAllocations: DamageAllocations;
  /** Plural slots whose member selection is finished. */
  readonly finishedTargetSlots: readonly number[];
  readonly adventure?: true;
  readonly modalBack?: true;
  readonly splitFace?: 0 | 1 | 'both';
  readonly x?: number;
  readonly mode?: number;
  readonly castingCost?: CastingCostChoice;
  readonly sacrifices?: readonly ObjectId[];
  readonly abilityIndex?: number;
  readonly taps?: readonly ObjectId[];
  /** Cards paid by a staged cast or activation's discard cost. */
  readonly discards?: readonly ObjectId[];
  readonly kicked?: number;
  readonly replicate?: number;
  readonly buyback?: true;
  readonly lifePaid?: readonly Color[];
  readonly exiledFromGraveyard?: readonly ObjectId[];
}

/**
 * A triggered ability on the stack (CR 113.7a): an object that is not a card.
 * `sourceOid` names the permanent whose printed text it came from, which may
 * already have left the battlefield — CR 608.2 resolves it anyway.
 */
export interface AbilityOnStack {
  readonly sourceOid: ObjectId;
  /** Index into the source card values retained by its `StackEntry`. */
  readonly index: number;
}

/**
 * Event data a triggered ability must retain without turning it into a target.
 *
 * Exalted refers back to the lone attacker that caused it to trigger,
 * `selfDealsCombatDamageToCreature` refers back to the creature that took the
 * damage, `selfBlocksCreature` refers back to the attacker in one block pairing,
 * and `selfBlocksOrIsBlockedByGreaterPower` refers back to the larger creature
 * on the other side of the block. CR 115 targets none of them, so this data must
 * never share the `StackEntry.targets` tuple whose members are chosen,
 * displayed, and rechecked as targets.
 *
 * `kind` is the condition that retained the referent, taken from the DSL's
 * `TRIGGERING_CREATURE_CONDITIONS` rather than spelled out again. This file
 * carried its own copy of that list for one commit and the replay log schema
 * carried a third; the schema's went stale the day the kernel gained
 * `selfBlocksOrIsBlockedByGreaterPower`, and the first game that put one on the
 * stack would not load. One list, in the package all three readers depend on.
 */
export type TriggerContextKind =
  | TriggeringCreatureCondition
  | TriggeringPlayerCondition
  | TriggeringStackObjectCondition
  | 'selfIsDealtDamage';

/** Trigger conditions expanded by the rules rather than written as DSL triggers. */
export type IntrinsicTriggerCondition =
  | 'siegeDefeated'
  | 'selfBecomesBlocked'
  | 'cascade'
  | 'reflexiveSacrifice'
  | 'livingWeapon'
  | 'persist'
  | 'undying'
  | 'suspendTick'
  | 'suspendCast'
  | 'evoke'
  | 'echo'
  | 'vanishingTick'
  | 'vanishingSacrifice'
  | 'miracle'
  | 'rebound'
  | 'cipher'
  | 'haunt'
  | 'selfExerted'
  | 'replicate'
  | 'stonehewer'
  | 'bushido'
  | 'flanking'
  | 'soulshift'
  | 'mentor'
  | 'training'
  | 'forMirrodin'
  | 'jobSelect'
  | 'afterlife'
  | 'mobilize'
  | 'cumulativeUpkeep'
  | 'exploit'
  | 'partnerWith';

export interface PendingTriggerOrder {
  readonly player: PlayerId;
  readonly before: readonly PendingTrigger[];
  readonly ordered: readonly PendingTrigger[];
  readonly remaining: readonly PendingTrigger[];
  readonly after: readonly PendingTrigger[];
}

export type TriggerContext =
  | {
      readonly kind: TriggeringCreatureCondition;
      readonly triggeringCreature: ObjectId;
      /** CR 400.7 identity of the battlefield object that caused the trigger. */
      readonly triggeringCreatureIncarnation: number;
      /** Event-retained LKI for effects that read that creature's power. */
      readonly triggeringCreaturePower?: number;
      /** Event-retained LKI for effects that read that creature's toughness. */
      readonly triggeringCreatureToughness?: number;
      /** Final post-replacement damage retained by a creature-damage event. */
      readonly triggeringDamageAmount?: number;
    }
  | {
      readonly kind: TriggeringStackObjectCondition;
      readonly triggeringStackObject: ObjectId;
    }
  | {
      readonly kind: Exclude<
        TriggeringPlayerCondition,
        'selfDealsCombatDamageToPlayer' | 'opponentLosesLife'
      >;
      readonly triggeringPlayer: PlayerId;
      /** Tablet's cast-time intersection, retained before the spell can leave the stack. */
      readonly triggeringSpellChosenColorCount?: number;
      readonly triggeringStackOid?: ObjectId;
      /** Soul Tithe's last attached host when its upkeep trigger fired. */
      readonly enchantedPermanent?: ObjectId;
      readonly enchantedPermanentIncarnation?: number;
    }
  | {
      readonly kind: 'selfDealsCombatDamageToPlayer';
      readonly triggeringPlayer: PlayerId;
      /** Final post-replacement amount, retained only when an effect reads it. */
      readonly triggeringDamageAmount?: number;
    }
  | {
      readonly kind: 'youGainLife';
      /** The life actually gained, retained on the damage triggers' amount field. */
      readonly triggeringDamageAmount: number;
    }
  | {
      readonly kind: 'opponentLosesLife';
      readonly triggeringPlayer: PlayerId;
      readonly triggeringLifeLossAmount: number;
    }
  | {
      readonly kind: 'structured';
      readonly triggeringDamageAmount?: number;
      readonly triggeringPlayer?: PlayerId;
      readonly triggeringCreature?: ObjectId;
      readonly triggeringCreatureIncarnation?: number;
      readonly triggeringCreatureWasToken?: true;
    }
  | {
      readonly kind: 'selfIsDealtDamage';
      readonly triggeringDamageAmount: number;
      readonly chosenPlayer: PlayerId;
      /** Present only on a created retaliation trigger. */
      readonly triggeringCreature?: ObjectId;
      readonly triggeringCreatureIncarnation?: number;
      readonly triggeringCreaturePower?: number;
      readonly triggeringCreatureToughness?: number;
    };

/**
 * One object on the stack. `targets` is parallel to `card.effects`: index `i`
 * holds the target chosen for effect `i`, or `null` when that effect needs
 * none. Targets are locked in at cast time and rechecked on resolution.
 *
 * One nullable field rather than a union, because a union would widen
 * `popStackEntry`, the counterSpell target list, `isTargetStillLegal`'s stack
 * scan and `removeFromZone`'s stack case for one bit of information. `ability`
 * is `null` for a spell; non-null makes the entry an ability, and its `oid` is
 * an `ab<n>` with no `GameObject` behind it.
 */
export interface StackEntry {
  readonly oid: ObjectId;
  readonly controller: PlayerId;
  readonly targets: readonly (Target | null)[];
  /** Battlefield incarnation chosen for each ordinary permanent target. */
  readonly targetIncarnations?: readonly (number | null)[];
  /**
   * Chosen members for a plural target slot, including both bounded `count`
   * and `anyNumber`, keyed by the same effect-list index `targets` is parallel
   * to. `targets[i]` stays `null` for a plural slot —
   * "no single target" is true of it either way — so every generic reader of
   * `targets` (`popStackEntry`, the counterSpell scan, narration, projection,
   * the cast UI) keeps seeing the ordinary "no target" shape it already
   * handles instead of a fourth `Target` kind it would have to be taught
   * about. Only the places that resolve a plural slot's *effect* read
   * this map: `stack.ts`'s `planResolution` (CR 608.2b's per-member recheck)
   * and `effects.ts`'s `tapPermanent` apply. A slot with no entry here, or an
   * entry that is `[]` ("chose none of the up to two"), is not a special
   * case either function has to guess at — both already treat "nothing to
   * do" as the empty case.
   */
  readonly multiTargets?: Readonly<Record<number, readonly Target[]>>;
  /** Battlefield incarnation chosen for each plural permanent target member. */
  readonly multiTargetIncarnations?: Readonly<Record<number, readonly (number | null)[]>>;
  /** Per-member shares for plural damage divided as its controller chooses. */
  readonly damageAllocations?: DamageAllocations;
  readonly ability: AbilityOnStack | null;
  readonly momirX?: number;
  readonly jhoiraKind?: 'instant' | 'sorcery';
  readonly stonehewer?: {
    readonly creatureOid: ObjectId;
    readonly creatureIncarnation: number;
    readonly manaValue: number;
  };
  /** Copiable source card values captured when this ability joined the stack. */
  readonly sourceCard?: Card;
  readonly emblemTrigger?: TriggeredAbility;
  /**
   * The modal selection (CR 700.2): an index into `modes`, or a bit set for a
   * ranged modal spell; `null` when no choice was announced. Fixed once the stack
   * object is pushed (`pushSpell` or `pushAbility`),
   * the same way `targets` is — `@mtg/dsl`'s `spellEffectsFor` is the one
   * place that reads it back with the selected casting profile.
   */
  readonly mode: number | null;
  /** Retained event referents for a trigger; null for spells and activations. */
  readonly triggerContext: TriggerContext | null;
  /**
   * The value announced for this object's `{X}`; `null` when it printed none.
   *
   * Both kinds of announcement land here and the field deliberately does not
   * record which: a spell announces X as it is cast (CR 601.2b) and an
   * activated ability as it is activated (CR 602.2b routes an activation
   * through the same CR 601.2 steps), and by the time either is on the stack
   * the number has been chosen and paid. `mtg-nhyv.17` is when the second kind
   * started arriving — before it, an activation always banked `null` here and
   * `applyResolution` passed a hardcoded one on to the effects, which is the
   * line that had to change for Silklash Spider to deal the damage it prints.
   * A triggered ability still banks `null`, because it has no cost and nobody
   * announces anything as it goes on the stack.
   */
  readonly x: number | null;
  /** Alternate spell-effect/cost profile fixed as the spell was cast. */
  readonly castingCost?: CastingCostChoice;
  /** CR 608.2b source qualities captured while a permanent source still existed. */
  readonly sourceCharacteristics: SourceCharacteristics | null;
  /** Layer-derived LKI of the sole permanent sacrificed to cast or activate this object. */
  readonly paidSacrificePower?: number;
  readonly kicked?: number;
  /** CR 702.56: number of times a replicate cost was paid for this spell. */
  readonly replicate?: number;
  /** CR 702.27a: whether this spell's buyback additional cost was paid. */
  readonly buyback?: true;
  /** Layer-derived toughness LKI of that same paid permanent. */
  readonly paidSacrificeToughness?: number;
  /** Exact graveyard incarnation of the sole permanent sacrificed to cast this spell, if it reached a graveyard. */
  readonly paidSacrificeGraveyardCard?: { readonly oid: ObjectId; readonly incarnation: number };
  /** Layer-derived subtypes of that same paid permanent, for a "was a Human" rider (CR 608.2h). */
  readonly paidSacrificeSubtypes?: readonly string[];
  /** Printed subtypes of the card discarded as a cost, for a "was a Zombie card" rider (CR 608.2h). */
  readonly paidDiscardSubtypes?: readonly string[];
  /** Permanent chosen on entry by the ability's source (captured as LKI on activation). */
  readonly sourceChosenPermanentOid?: ObjectId;
  readonly sourceChosenPermanentIncarnation?: number;
  /** CR 608.2h: host permanent an Aura or Equipment was attached to before paying an activation cost. */
  readonly sourceAttachedTo?: ObjectId;
  /** Count of untapped permanents tapped to pay an additional cost (e.g. Burn at the Stake). */
  readonly paidTapCount?: number;
  /** Sum of powers of creatures tapped to pay an activation cost (e.g. Spacecraft Station). */
  readonly paidTappedPower?: number;
  /** 1-based ordinal of this spell cast during the current turn (e.g. Second Guess). */
  readonly castOrderThisTurn?: number;
  /** Mana restriction rider making this spell uncounterable (e.g. Cavern of Souls). */
  readonly cannotBeCountered?: true;
  /** Mana value fixed before the sole discarded activation cost leaves hand. */
  readonly paidDiscardManaValue?: number;
  /** Mana value fixed when the sole card revealed as an additional spell cost is shown. */
  readonly paidRevealManaValue?: number;
  /** Printed power of the sole creature card exiled from graveyard as an additional spell cost. */
  readonly paidExilePower?: number;
  /** Copiable card of the sole creature card exiled from graveyard as an activation cost. */
  readonly paidExileCard?: Card;
  /**
   * The battlefield incarnation of an ability's source when it triggered or
   * was activated. A live source-body relation survives only while this equals
   * the current object's incarnation.
   */
  readonly sourceBattlefieldIncarnation?: number;
  /** Exact source incarnation in its zone when this stack object was created. */
  readonly sourceIncarnationAtStackCreation?: number;
  /** Armed only for abilities that read source power: null while the source has not departed. */
  readonly sourcePowerAtDeparture?: number | null;
  /** Source-linked exile captured as a trigger fired, before its source moved on. */
  readonly sourceLinkedExile?: readonly LinkedExileReference[];
  /** A one-shot delayed zone change resolving through ordinary stack rules. */
  readonly delayedZoneChange?: DelayedZoneChange;
  readonly tokenLinkedExile?: TokenLinkedExileReference;
  /** CR 310.11b's intrinsic Siege defeat trigger, not printed card text. */
  readonly siegeDefeat?: true;
  /** CR 714.2b: a Saga chapter triggered ability on the stack (keeps Saga alive under CR 704.5s). */
  readonly sagaChapter?: true;
  /** Mana value of the spell that caused this Cascade trigger, fixed at cast. */
  readonly cascadeManaValue?: number;
  /** CR 702.94a's reflexive trigger: the revealed card, by the incarnation that was drawn. */
  readonly miracle?: PendingMiracle;
  readonly bloodthirstGrant?: { readonly spell: ObjectId; readonly count: number };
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
  readonly wasForetold?: true;
  readonly castFromExile?: true;
  readonly vanishingTrigger?: { readonly kind: 'tick' | 'sacrifice'; readonly incarnation: number };
  /** CR 702.55a: graveyard incarnation of the card that triggered Haunt. */
  readonly haunt?: { readonly incarnation: number };
  readonly renownCount?: number;
  readonly evolveEntered?: {
    readonly oid?: ObjectId;
    readonly incarnation?: number;
    readonly power: number;
    readonly toughness: number;
  };
  /** CR 702.58a: entering creature targeted by Graft N's optional counter move. */
  readonly graftEntered?: {
    readonly oid: ObjectId;
    readonly incarnation: number;
  };
  /** CR 702.86a: Annihilator N attack trigger resolving for the defending player. */
  readonly annihilator?: { readonly count: number; readonly defendingPlayer: PlayerId };
  /** CR 702.130a: Afflict N blocked trigger resolving for the defending player. */
  readonly afflict?: { readonly count: number; readonly defendingPlayer: PlayerId };
  /** CR 702.21a: Ward [cost] trigger countering an opponent's targeting spell or ability unless paid. */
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
  /** CR 702.56a: Replicate cast trigger copying the spell `copies` times. */
  readonly replicateTrigger?: { readonly spellOid: ObjectId; readonly copies: number };
  /** A one-shot delayed counter placement resolving through ordinary stack rules. */
  readonly delayedCounterPlacement?: DelayedCounterPlacement;
  readonly delayedTokenDeparture?: DelayedTokenDeparture;
  /** A one-shot delayed spell-copy trigger resolving through ordinary stack rules. */
  readonly delayedSpellCopy?: DelayedSpellCopyTrigger;
  /** CR 702.88a: a one-shot delayed rebound trigger resolving at next upkeep. */
  readonly delayedRebound?: DelayedRebound;
  /** CR 702.99b: a combat-damage cipher trigger allowing a free copy cast of an encoded card. */
  readonly encodedCipher?: EncodedCipherLink;
  /** CR 603.7: a one-shot delayed dies-this-turn trigger resolving on the stack. */
  readonly delayedCreatureDeath?: DelayedCreatureDeathTrigger;
  /** CR 603.7a/c: delayed trigger instance from a life-gain-causes-life-loss turn listener (Vizkopa Guildmage). */
  readonly delayedLifeGainLoss?: { readonly amount: number };
  readonly delayedDeathLifeGain?: { readonly amount: number };
  /** CR 603.2c / Glyph Keeper / Counterbalance: stack object targeted or cast that caused this trigger. */
  readonly triggeringStackOid?: ObjectId;
  /** CR 702.47a: extra effects added by splicing cards onto this spell as it was cast. */
  readonly splicedEffects?: readonly Effect[];
  /** CR 702.37 / CR 708: true while this spell on the stack was cast face down. */
  readonly faceDown?: true;
  /** CR 614.1a: if this permanent would leave the battlefield, exile it instead (Kheru Lich Lord). */
  readonly exileInsteadOfLeavingBattlefield?: true;
  readonly reflexiveDestroy?: true;
  /** Path of Ancestry delayed scry trigger resolving on the stack. */
  readonly commanderTypeScryCount?: number;
  /** Vivien, Monsters' Advocate (-2): MV ceiling+1 (`mv` of the cast creature) for lesser-MV creature search. */
  readonly vivienSearchLesserMv?: number;
  /** A copied spell has no card object in a zone, so it retains its copiable card here. */
  readonly copiedSpell?: {
    readonly card: InstantCard | SorceryCard;
    readonly copiedFrom: ObjectId;
    readonly sourceOid: ObjectId;
  };
}

/**
 * What a resolution has done so far, banked so a pause cannot lose it.
 *
 * Every amount that counts a span of one resolution reads the event log from a
 * `ResolutionMark`, and a resolution that stops to ask a question resumes in a
 * later `reduce` whose log starts empty (`beginTrace`). So the pre-pause half
 * of every such count has to cross the pause on the state, and it crosses as
 * one record rather than as a field per amount: the four fields here are read
 * by the two exile tallies, `damageDealtThisResolution`, and
 * `lifeLostThisResolution`; they are threaded through the same twenty call
 * sites in `scry.ts`, and another amount of this shape adds a field here
 * instead of a parameter to all twenty.
 *
 * Counts, not marks. A mark is an index into `trace.events` and the events that
 * answer "the number of cards exiled this way" are in the previous reduction,
 * where no index in this one can reach them.
 */
export interface ResolutionTally {
  /** Cards — never tokens — this resolution has put into exile. */
  readonly exiled: number;
  /** Permanents moved from the battlefield to exile, including tokens. */
  readonly exiledPermanents: number;
  /** Cards moved from a graveyard to a library during this resolution. */
  readonly graveyardCardsShuffled?: number;
  /** Damage this resolution has dealt, after prevention and CR 614 replacement. */
  readonly damage: number;
  /** Number of counters removed while paying the activation cost of this ability (storage lands). */
  readonly removedCounterCount?: number;
  /** Life lost directly this resolution, excluding damage. */
  readonly lifeLost: number;
  /** Permanents actually sacrificed earlier in this resolution. */
  readonly sacrificedPermanents?: number;
  /** Layer-derived LKI when one earlier resolving instruction sacrificed a permanent. */
  readonly sacrificedPermanentPower?: number;
  /** Layer-derived toughness of that permanent, read at the same moment. */
  readonly sacrificedPermanentToughness?: number;
  readonly exiledCardsCast?: number;
  /** True once a creature card was discarded during the current resolution. */
  readonly discardedCreatureCard?: true;
}

/** A resolution that has done nothing yet, and what every unpaused caller passes. */
export const NOTHING_TALLIED: ResolutionTally = {
  exiled: 0,
  exiledPermanents: 0,
  graveyardCardsShuffled: 0,
  damage: 0,
  lifeLost: 0,
  sacrificedPermanents: 0,
};

/** One still-unapplied slot in a resolution interrupted by scry. */
export interface PendingResolutionEffect {
  readonly effect: Effect;
  /** Apply only after this resolution actually sacrificed a permanent. */
  readonly requiresSacrificeThisResolution?: true;
  readonly target: Target | null;
  readonly targetIncarnation?: number;
  /** Surviving members for a plural slot; see `StackEntry.multiTargets`. */
  readonly multiTarget?: readonly Target[];
  /** Shares paired by index with `multiTarget`. */
  readonly damageAllocation?: readonly number[];
  /** Layer-derived LKI for an amount that reads an earlier creature target. */
  readonly referentToughness?: number;
  readonly referentPower?: number;
  readonly referentManaValue?: number;
  readonly referentController?: PlayerId;
  /** Earlier legal player target retained for a live hand-size reading. */
  readonly referentPlayer?: PlayerId;
  /** Earlier creature target retained when a later cohort says “other.” */
  readonly referentOid?: ObjectId;
  /** Live-or-LKI power retained from the creature that caused this trigger. */
  readonly triggeringCreature?: ObjectId;
  readonly triggeringCreatureIncarnation?: number;
  readonly triggeringCreatureWasToken?: true;
  readonly triggeringPlayer?: PlayerId;
  readonly triggeringCreaturePower?: number;
  /** Live-or-LKI toughness retained from the creature that caused this trigger. */
  readonly triggeringCreatureToughness?: number;
  /** Final post-replacement damage retained from the triggering event. */
  readonly triggeringDamageAmount?: number;
  readonly triggeringSpellChosenColorCount?: number;
  readonly triggeringStackOid?: ObjectId;
  /** Source-linked exile captured by the enclosing trigger. */
  readonly sourceLinkedExile?: readonly LinkedExileReference[];
  /** The source incarnation that must still be current when this effect applies. */
  readonly sourceBattlefieldIncarnation?: number;
  /** Source provenance retained even when the ability no longer has a live source relation. */
  readonly sourceIncarnationAtStackCreation?: number;
  readonly sourcePowerAtDeparture?: number;
  /** Layer-derived LKI retained from a spell or ability's paid sacrifice. */
  readonly paidSacrificePower?: number;
  /** Layer-derived toughness LKI retained from a spell or ability's paid sacrifice. */
  readonly paidSacrificeToughness?: number;
  /** Exact graveyard incarnation of the sole permanent sacrificed to cast this spell. */
  readonly paidSacrificeGraveyardCard?: { readonly oid: ObjectId; readonly incarnation: number };
  /** Layer-derived subtypes of the permanent sacrificed to activate this ability. */
  readonly paidSacrificeSubtypes?: readonly string[];
  /** Printed subtypes of the card discarded as a cost to activate this ability. */
  readonly paidDiscardSubtypes?: readonly string[];
  /** Permanent chosen on entry by the ability's source (LKI). */
  readonly sourceChosenPermanentOid?: ObjectId;
  readonly sourceChosenPermanentIncarnation?: number;
  readonly triggeringLifeLossAmount?: number;
  readonly paidTapCount?: number;
  readonly paidTappedPower?: number;
  /** Exact graveyard incarnation of the enchanted permanent that died to trigger this ability. */
  readonly enchantedGraveyardCard?: { readonly oid: ObjectId; readonly incarnation: number };
  /** Mana value retained from a card discarded to pay an activation. */
  readonly paidDiscardManaValue?: number;
  /** Mana value retained from a card revealed from hand as an additional spell cost. */
  readonly paidRevealManaValue?: number;
  /** Printed power retained from a creature card exiled as an additional spell cost. */
  readonly paidExilePower?: number;
  /** Copiable card retained from a creature card exiled as an activation cost. */
  readonly paidExileCard?: Card;
  /** Source values retained only for an effect that creates a delayed record. */
  readonly delayedSourceCard?: Card;
  /** Printed ability index, or zero for an effect on a spell card. */
  readonly sourceAbilityIndex?: number;
  /** Damage-relevant source LKI retained across resolution pauses. */
  readonly sourceCharacteristics?: SourceCharacteristics;
}

/**
 * The resolution continuation a scry decision temporarily owns.
 *
 * `cards` is exactly the visible top window, never the whole library. The
 * spell has already left the stack list but its card object remains in the
 * stack zone until `objectToGraveyard` is finalized after the remaining
 * effects. Abilities and copied spells carry `null` there.
 */
export interface PendingScry {
  readonly player: PlayerId;
  /** Absent preserves the original scry record; Surveil moves the second partition to graveyard. */
  readonly mode?: 'surveil';
  readonly explore?: true;
  /** The printed scry number, even when the library holds fewer cards. */
  readonly count: number;
  readonly cards: readonly ObjectId[];
  readonly sourceOid: ObjectId;
  /** Copiable source retained only when the resolving spell is a copy. */
  readonly sourceCard?: InstantCard | SorceryCard;
  readonly controller: PlayerId;
  readonly remaining: readonly PendingResolutionEffect[];
  readonly x: number | null;
  readonly objectToGraveyard: ObjectId | null;
  /** What this resolution had already done when the scry stopped it. */
  readonly tally: ResolutionTally;
  /** Triggers raised before this in-resolution choice, held until resolution ends. */
  readonly deferredTriggers: readonly PendingTrigger[];
}

/** A bounded top-library question and its banked resolution continuation. */
export interface PendingTopLibrary {
  readonly player: PlayerId;
  readonly chooser: PlayerId;
  readonly kind: 'order' | 'orderThenMayShuffle' | 'shuffle' | 'select' | 'partition' | 'pile';
  readonly cards: readonly ObjectId[];
  readonly eligible?: readonly ObjectId[];
  /** Where an unchosen selection window goes; absent means the legacy bottom path. */
  readonly selectionRest?: 'bottom' | 'graveyard' | 'randomBottom';
  /** The whole selection window was revealed rather than privately looked at. */
  readonly selectionPublic?: true;
  readonly selectionOwnerOrder?: true;
  readonly selectionFallback?: 'drawCard' | 'gainFourLife' | 'proliferate';
  readonly selectionMandatory?: true;
  readonly selectionTake?: 2;
  /** Destination for the chosen card(s) when leaving them on top of the library or putting them onto the battlefield instead of hand. */
  readonly selectionDestination?: 'top' | 'battlefield';
  readonly piles?: readonly [readonly ObjectId[], readonly ObjectId[]];
  readonly pileChooser?: PlayerId;
  /** Destination for the pile the controller did not choose; absent is graveyard. */
  readonly pileRest?: 'bottom';
  /** Which edge receives an explicitly ordered group. */
  readonly orderDestination?: 'bottom';
  readonly sourceOid: ObjectId;
  readonly sourceCard?: InstantCard | SorceryCard;
  readonly controller: PlayerId;
  readonly remaining: readonly PendingResolutionEffect[];
  readonly x: number | null;
  readonly objectToGraveyard: ObjectId | null;
  readonly tally: ResolutionTally;
  readonly deferredTriggers: readonly PendingTrigger[];
  /** Guild Feud's ordered opponent/you selections, including an entry-choice pause. */
  readonly guildFeud?: {
    readonly phase: 'opponentSelection' | 'opponentEntry' | 'controllerSelection' | 'controllerEntry';
    readonly opponent: PlayerId;
    readonly chosen?: ObjectId;
    readonly firstCreature?: { readonly oid: ObjectId; readonly incarnation: number };
  };
}

/** A resolving Redirect or Reverberate waiting for its final target tuple. */
export interface PendingSpellTargets {
  /** The player who controls the resolving target-changing effect. */
  readonly player: PlayerId;
  /** The original spell whose targets are read, changed, or copied. */
  readonly spell: ObjectId;
  readonly operation: 'changeSpellTargets' | 'copySpell';
  readonly copiesAfter?: number;
  readonly sourceOid: ObjectId;
  /** Copiable source retained only when the resolving spell is itself a copy. */
  readonly sourceCard?: InstantCard | SorceryCard;
  readonly controller: PlayerId;
  readonly remaining: readonly PendingResolutionEffect[];
  readonly x: number | null;
  readonly objectToGraveyard: ObjectId | null;
  readonly tally: ResolutionTally;
  readonly deferredTriggers: readonly PendingTrigger[];
}

/** A resolving effect waiting for the revealed card's complete cast declaration. */
export interface PendingFreeCast {
  readonly player: PlayerId;
  readonly oid: ObjectId;
  /** Zone the resolving permission expects this exact incarnation to occupy. */
  readonly from: 'hand' | 'exile' | 'library' | 'graveyard' | 'command';
  /** Active card face the permission casts; absent means the physical front. */
  readonly card?: CastableCard;
  /** Exiled originals whose transient card copies may be cast in either order. */
  readonly copyCandidates?: readonly PendingCardCopyCast[];
  /** Jhoira of the Ghitu Avatar offer: choose up to one of the offered spell copies to cast free. */
  readonly jhoira?: {
    readonly kind: 'instant' | 'sorcery';
    readonly offers: readonly PendingCardCopyCast[];
  };
  /** Exiled original spells from one bounded top-library batch, cast in any order. */
  readonly originalCandidates?: readonly PendingOriginalFreeCast[];
  /** When set, stops after casting at most one candidate (Expertise cycle, Aetherworks Marvel). */
  readonly castAtMostOne?: true;
  /** Library cards looked at alongside this free cast that go to bottom in random order afterward. */
  readonly bottomRemainingLibrary?: readonly ObjectId[];
  /** Every exact exiled incarnation the same batch must clean up if still present. */
  readonly cleanupExileBatch?: readonly PendingExiledBatchCard[];
  readonly cascade?: { readonly manaValue: number; readonly batch: readonly PendingExiledBatchCard[] };
  /** Whether declining is a legal answer to this permission. */
  readonly optional?: true;
  /** CR 701.55 (Discover): if declined, move the exiled hit card to its owner's hand. */
  readonly toHandOnDecline?: true;
  /** When set to 1, casting one candidate from `originalCandidates` ends the free-cast offer. */
  readonly maxCasts?: 1;
  /** CR 702.94a: the only price offered is the card's miracle cost, ignoring timing. */
  readonly miracle?: true;
  /** Descendants' Path: the revealed card goes to the library's bottom unless this cast took it. */
  readonly bottomIfUncast?: true;
  readonly exileIfUncast?: true;
  readonly paid?: true;
  readonly suspend?: true;
  /** CR 702.88a: optional free cast from exile created by rebound's upkeep trigger. */
  readonly rebound?: true;
  readonly sourceOid: ObjectId;
  readonly sourceCard?: InstantCard | SorceryCard;
  readonly controller: PlayerId;
  readonly remaining: readonly PendingResolutionEffect[];
  readonly x: number | null;
  readonly objectToGraveyard: ObjectId | null;
  readonly tally: ResolutionTally;
  readonly deferredTriggers: readonly PendingTrigger[];
}

/**
 * CR 702.94a: a card drawn as its owner's first draw of the turn that may be revealed.
 *
 * Kept off the stack until it is revealed, because the question is asked before
 * any ability exists: a player who declines reveals nothing and no opponent
 * sees which card was drawn.
 */
export interface PendingMiracle {
  readonly player: PlayerId;
  readonly oid: ObjectId;
  /** CR 400.7: the hand incarnation that was drawn; a card that left and returned is another card. */
  readonly incarnation: number;
  /** The turn number it was drawn on; the chance does not outlast it. */
  readonly turn: number;
}

/** One exiled original and the copiable values fixed when its copy was made. */
export interface PendingCardCopyCast {
  readonly oid: ObjectId;
  readonly incarnation: number;
  readonly card: InstantCard | SorceryCard;
}

/** One castable original and its exact exile incarnation. */
export interface PendingOriginalFreeCast {
  readonly oid: ObjectId;
  readonly incarnation: number;
  readonly card: CastableCard;
}

/** One member of a resolving effect's fixed exile batch. */
export interface PendingExiledBatchCard {
  readonly oid: ObjectId;
  readonly incarnation: number;
}

/**
 * The resolution continuation a library search temporarily owns.
 *
 * Every field after `cards` is `PendingScry`'s, carried for the identical
 * reason and documented there: the effects that have not run yet, the chosen X,
 * the object headed for a graveyard, the `ResolutionTally` that a later
 * `exiledThisResolution` or `damageDealtThisResolution` amount would otherwise
 * read as zero, and the triggers held until the resolution ends. The two records are separate types rather
 * than one shared continuation with a question attached, because a shared
 * record would let a `reduce` arm answer the wrong question against a state
 * that typechecks — the same discriminant argument `@mtg/engine`'s
 * `RecordedBackend` / `ObservedBackend` split makes.
 *
 * `cards` is exactly the cards the filter matched, in library order, and never
 * the whole library. That is not an optimization: it is what the searching seat
 * is shown (`visibility.ts` un-conceals precisely this list), so a record
 * holding the whole library would be a projection rule away from handing a seat
 * its own deck order.
 *
 * `destination` is where the found cards go. It is on the record rather than
 * re-read off the effect, because the effect is no longer in `remaining` by the
 * time the answer arrives — the runner banks what is left *after* the step it
 * stopped on. `count`, `reveal` and `taken` cross the pause for the same reason
 * and are the same fact about the step that stopped.
 *
 * **A multi-card search is several pauses and one record, not one pause with a
 * wide answer.** `Action.searchLibrary` names one card, and it stayed that way:
 * a search for two answered as an unordered pair would need the whole
 * `combinations` enumeration `chooseDiscards` pays for — binomial in the
 * library rather than in a hand — and would renumber every recorded
 * single-card search's option index. So the record holds `taken`, the cards
 * chosen so far in library order, and the runner re-pauses until `count` is met
 * or the seat declines. `cards` is narrowed on each re-pause to the matches
 * *after* the last one taken, which is `selectionPool`'s rule at a different
 * zone: choosing two of twelve in either order is one selection and must not be
 * two routes to it.
 *
 * Nothing moves until the last answer. CR 701.19 is one action — look, take,
 * shuffle — so a search for two that stops halfway is still a search that took
 * what it took, and a card already in a hand while its sibling is still being
 * chosen would be visible to a seat mid-action and would shrink the library the
 * remaining question is asked against.
 */
export interface PendingSearch {
  /** The seat choosing which matching cards the search finds. */
  readonly player: PlayerId;
  /** Whose library is being searched and shuffled; normally the chooser's. */
  readonly libraryOwner: PlayerId;
  readonly cards: readonly ObjectId[];
  readonly destination: SearchDestinationPlan;
  /**
   * The restriction a homogeneous search stated, so a surface can print it.
   *
   * `mtg-la2p`. Absent on a heterogeneous search, whose current restriction is
   * `activeFilterQuota.filter` and whose later ones are in
   * `remainingFilterQuotas`; the effect schema admits exactly one of the two, so
   * between this field and that one the restriction is always on the record.
   * It is carried rather than re-derived from the source card because a source
   * that reaches two searches leaves a reader nothing to disambiguate them with,
   * and because a triggered search's source is a permanent whose effects a
   * card-level walk does not reach.
   */
  readonly filter?: CardFilter;
  /** How many cards this search still wants, resolved when it paused. */
  readonly count: number;
  /** CR 701.16a: whether the cards taken are shown to both seats. */
  readonly reveal: boolean;
  /** Whether CR 701.19b permits this search to fail to find a matching card. */
  readonly mayFail: boolean;
  /** Cards taken so far, in library order; empty on the first pause. */
  readonly taken: readonly ObjectId[];
  /** Current heterogeneous quota; absent for the original homogeneous search. */
  readonly activeFilterQuota?: SearchFilterQuota;
  /** Quotas after the current one, preserved in printed order. */
  readonly remainingFilterQuotas?: readonly SearchFilterQuota[];
  /** Cards already assigned to the current quota. */
  readonly activeFilterQuotaTaken?: number;
  readonly sourceOid: ObjectId;
  readonly sourceCard?: InstantCard | SorceryCard;
  readonly controller: PlayerId;
  readonly remaining: readonly PendingResolutionEffect[];
  readonly x: number | null;
  readonly objectToGraveyard: ObjectId | null;
  readonly tally: ResolutionTally;
  readonly deferredTriggers: readonly PendingTrigger[];
  /** This search may attach its result only to this still-current source incarnation. */
  readonly sourceBattlefieldIncarnation?: number;
  /** Jace's later libraries, searched by this same controller in player order. */
  readonly jaceArchitectOwnersRemaining?: readonly PlayerId[];
  /** Exact castable originals already exiled by earlier searches in that sequence. */
  readonly jaceArchitectExiled?: readonly PendingOriginalFreeCast[];
  readonly searchersRemaining?: readonly PlayerId[];
  readonly optional?: true;
  readonly accepted?: true;
  readonly castFoundWithoutManaUntilEndOfTurn?: true;
  readonly nameGate?: 'search' | 'put';
}

/**
 * The resolution continuation a CR 701.8 discard temporarily owns.
 *
 * **One record for two effect kinds, which is the opposite of the choice
 * `PendingScry` and `PendingSearch` made, and the reason is the same rule read
 * the other way.** Those two are separate types because they carry different
 * fields — a scry has a count and an order, a search has a filter, a
 * destination and one card or none — so a shared record would let a `reduce`
 * arm answer the wrong question against a state that typechecks. `discardCards`
 * and `chooseDiscard` carry *identical* fields: a hand, a count, and who is
 * being asked. Splitting them would make two types with one shape, which no
 * discriminant protects and every reader has to learn are the same thing.
 *
 * What differs between them is data on this record rather than the record's
 * identity:
 *
 *  - `player` is the seat being asked. `discardCards` asks the hand's owner
 *    (CR 701.8a: the discarding player chooses); `chooseDiscard` asks the
 *    effect's controller.
 *  - `owner` is whose hand the cards leave, and therefore whose graveyard they
 *    land in. The two are equal for `discardCards` and never equal for
 *    `chooseDiscard`, whose target kinds name an opponent.
 *  - `revealed` records that CR 701.16a already showed the hand to both
 *    players, which is what makes it legal to offer a seat a decision naming
 *    cards in the other seat's hidden zone.
 *
 * `cards` is the hand as it stood when the resolution stopped, banked rather
 * than re-read when the answer arrives. That is the load-bearing half of the
 * reveal: a chooser is picking from what they were shown, and a hand that
 * changed in between would leave the two lists disagreeing.
 *
 * `count` is already bounded by the hand — CR 701.8a discards as many as
 * possible when the printed number is larger — so nothing downstream has to ask
 * again whether the number is payable.
 *
 * Every field after `revealed` is `PendingScry`'s, carried for the identical
 * reason and documented there.
 */
/**
 * The resolution continuation a graveyard choice temporarily owns.
 *
 * `PendingSearch`'s fields with the library swapped for a graveyard, and the
 * one difference that matters is not a field at all: **nothing here is
 * concealed**. A library is hidden, so `PendingSearch.cards` is exactly what
 * the searching seat is shown and the record is stripped from the other seat's
 * projection; a graveyard is a public zone (CR 400.2), so the same list names
 * cards both players could already read off the table and no projection rule
 * has anything to remove. That is why this record is absent from
 * `visibility.ts` while the other three are in it, and why a reviewer looking
 * for the missing arm should find this sentence instead of adding one.
 *
 * `player` is the seat being asked and is always this resolution's
 * `controller`, which is one field more than the data strictly needs. It is
 * here because `PendingHandDiscard` proves the two come apart — a
 * `chooseDiscard` asks the controller about somebody else's hand — so a
 * decision that read `controller` to find out who owes an answer would be
 * right by coincidence rather than by construction.
 *
 * `cards` is the matching cards in both graveyards, in seat order, banked at
 * the pause rather than re-derived when the answer arrives: `legal.ts`
 * enumerated the options from this list, so a card that left the graveyard in
 * between is still a card the chooser was offered.
 *
 * `destination` is on the record for `PendingSearch`'s stated reason — the
 * effect is no longer in `remaining` by the time the answer arrives. `control`
 * and `alsoBecomes` are here for that reason and no other: both are read at the
 * moment the chosen card arrives, and by then the effect that printed them is
 * gone. Both are optional and absent means the printed default — the card
 * arrives under its owner's control and gains nothing — so every record written
 * before Rise from the Grave existed still says what it said.
 *
 * Every field after `alsoBecomes` is `PendingScry`'s, carried for the identical
 * reason and documented there.
 */
export interface PendingGraveyardChoice {
  readonly player: PlayerId;
  readonly cards: readonly ObjectId[];
  /**
   * The restriction the effect stated, so a surface can print it (`mtg-la2p`).
   *
   * `chooseFromGraveyard` always states one, so this is not optional the way
   * `PendingSearch.filter` is.
   */
  readonly filter: CardFilter;
  readonly destination: GraveyardChoiceDestination;
  readonly control?: GraveyardChoiceControl;
  readonly alsoBecomes?: GraveyardArrivalGrant;
  readonly repeat?: true;
  readonly sourceOid: ObjectId;
  readonly sourceCard?: InstantCard | SorceryCard;
  readonly controller: PlayerId;
  readonly remaining: readonly PendingResolutionEffect[];
  readonly x: number | null;
  readonly objectToGraveyard: ObjectId | null;
  readonly tally: ResolutionTally;
  readonly deferredTriggers: readonly PendingTrigger[];
}

/**
 * A mandatory, non-targeted choice among the resolving controller's filtered
 * permanents. The candidate list is public and frozen when resolution reaches
 * the effect; the answer still rechecks zone, controller, incarnation, and
 * filter so a constructed action cannot move an ineligible object.
 */
export interface PendingBattlefieldChoice {
  readonly player: PlayerId;
  readonly permanents: readonly PendingPermanentUntapChoice[];
  readonly filter: TargetFilter;
  readonly destination: 'hand';
  readonly moveAura?: { readonly auraOid: ObjectId; readonly auraIncarnation: number };
  readonly surveilIfAnotherDesertReturned?: true;
  readonly sourceIncarnationAtStackCreation?: number;
  readonly sourceOid: ObjectId;
  readonly sourceCard?: InstantCard | SorceryCard;
  readonly controller: PlayerId;
  readonly remaining: readonly PendingResolutionEffect[];
  readonly x: number | null;
  readonly objectToGraveyard: ObjectId | null;
  readonly tally: ResolutionTally;
  readonly deferredTriggers: readonly PendingTrigger[];
}

/**
 * CR 702.95a's "you may pair": the resolving soulbond ability stopped on its
 * controller's answer. `partners` is the frozen candidate list (public
 * battlefield objects the controller controls); the answer names one of them
 * or declines, and `answerSoulbondPair` rechecks every condition of CR
 * 702.95c against the board as it is when the answer arrives.
 */
export interface PendingSoulbondPair {
  readonly player: PlayerId;
  readonly partners: readonly PendingPermanentUntapChoice[];
  /** The soulbond creature, and the incarnation whose ability is resolving. */
  readonly sourceOid: ObjectId;
  readonly sourceIncarnation: number;
  readonly sourceCard?: InstantCard | SorceryCard;
  readonly controller: PlayerId;
  readonly remaining: readonly PendingResolutionEffect[];
  readonly x: number | null;
  readonly objectToGraveyard: ObjectId | null;
  readonly tally: ResolutionTally;
  readonly deferredTriggers: readonly PendingTrigger[];
}

export interface PendingPermanentToKeep {
  readonly player: PlayerId;
  readonly groups: readonly {
    readonly cardType: 'artifact' | 'battle' | 'creature' | 'enchantment' | 'land' | 'planeswalker';
    readonly permanents: readonly PendingPermanentUntapChoice[];
  }[];
  readonly affected: readonly PendingPermanentUntapChoice[];
  readonly kept: readonly ObjectId[];
  readonly sourceOid: ObjectId;
  readonly sourceCard?: InstantCard | SorceryCard;
  readonly controller: PlayerId;
  readonly remaining: readonly PendingResolutionEffect[];
  readonly x: number | null;
  readonly objectToGraveyard: ObjectId | null;
  readonly tally: ResolutionTally;
  readonly deferredTriggers: readonly PendingTrigger[];
}

/** A frozen creature-token candidate retains the battlefield incarnation that was offered. */
export interface PendingPopulateCandidate {
  readonly oid: ObjectId;
  readonly incarnation: number;
}

/** CR 701.30's mandatory, non-targeting token choice and its resolution continuation. */
export interface PendingPopulate {
  readonly player: PlayerId;
  readonly tokens: readonly PendingPopulateCandidate[];
  readonly sourceOid: ObjectId;
  readonly sourceCard?: InstantCard | SorceryCard;
  readonly controller: PlayerId;
  readonly remaining: readonly PendingResolutionEffect[];
  readonly x: number | null;
  readonly objectToGraveyard: ObjectId | null;
  readonly tally: ResolutionTally;
  readonly deferredTriggers: readonly PendingTrigger[];
}

/**
 * CR 701.17's question: which filtered permanents a resolving
 * `sacrificePermanent` takes, asked of each affected player rather than the
 * caster.
 *
 * `PendingGraveyardChoice`'s shape with the graveyard swapped for the
 * battlefield, and the same reasoning carries: the battlefield is a public
 * zone (CR 403.2's zone list, same footing as CR 400.2's graveyard), so
 * nothing here is concealed and this record has no arm in `visibility.ts`
 * either. `player` is who answers: the target of an edict or the current seat
 * in an APNAP sweep. `sacrificeSelf` never needed this field because its
 * answerer is fixed at print time, while both of these forms are not.
 *
 * `permanents` is the answering player's filtered candidates at the moment of the pause,
 * banked rather than re-derived when the answer arrives, for
 * `PendingGraveyardChoice.cards`'s stated reason: `legal.ts` enumerated the
 * options from this list, so a permanent that left the battlefield in between
 * is still one the chooser was offered — `validatePermanentSacrifice`
 * re-checks the chosen id against current state regardless, the same
 * belt-and-suspenders `validateKeepLegend` applies to a legend-rule choice.
 *
 * No `owner`/chooser split: unlike `chooseDiscard`, which lets the caster's
 * side name what leaves an opponent's hand, no effect in this vocabulary lets
 * one player choose which of another player's permanents is sacrificed — CR
 * 701.17a fixes that choice with the permanent's controller, so `player` is
 * both who is asked and whose board `permanents` was read from.
 *
 * No "decline" option: unlike a graveyard choice, which CR 701.19a lets a
 * search-adjacent effect leave unanswered, a sacrifice is mandatory once a
 * legal candidate exists, so `permanentSacrificeDecision` never offers a null
 * choice the way `graveyardChoiceDecision` does — the pause only happens at
 * all because `applyResolutionEffects` auto-resolves the zero- and
 * fully-forced cases without asking, mirroring `discardCards`'s "forced when
 * choosable.length <= count" branch. For a player sweep, every seat's list is
 * frozen before the first question and `chosen` banks all answers until every
 * seat has finished, as CR 101.4 requires.
 *
 * Every field after `permanents` is `PendingGraveyardChoice`'s, carried for
 * the identical reason and documented there.
 */
export interface PendingPermanentSacrificeGroup {
  readonly player: PlayerId;
  readonly permanents: readonly ObjectId[];
  readonly count: number;
}

export interface PendingOptionalSacrifice {
  readonly player: PlayerId;
  readonly controller: PlayerId;
  readonly sourceOid: ObjectId;
  readonly permanents: readonly { readonly oid: ObjectId; readonly incarnation: number }[];
  readonly sourceSnapshot: Card;
  readonly provenance: PendingResolutionEffect;
  readonly remaining: readonly PendingResolutionEffect[];
  readonly x: number | null;
  readonly objectToGraveyard: ObjectId | null;
  readonly tally: ResolutionTally;
  readonly deferredTriggers: readonly PendingTrigger[];
  readonly sourceCard?: InstantCard | SorceryCard;
}

export interface PendingPermanentPiles {
  readonly phase: 'separate' | 'choose';
  readonly separator: PlayerId;
  readonly target: PlayerId;
  readonly permanents: readonly ObjectId[];
  readonly pileA: readonly ObjectId[];
  readonly pileB: readonly ObjectId[];
  readonly sourceOid: ObjectId;
  readonly sourceCard?: InstantCard | SorceryCard;
  readonly controller: PlayerId;
  readonly remaining: readonly PendingResolutionEffect[];
  readonly x: number | null;
  readonly objectToGraveyard: ObjectId | null;
  readonly tally: ResolutionTally;
  readonly deferredTriggers: readonly PendingTrigger[];
}

export interface PendingPermanentSacrificeChoice {
  readonly oid: ObjectId;
  readonly player: PlayerId;
}

export interface PendingPermanentSacrifice {
  readonly player: PlayerId;
  readonly permanents: readonly ObjectId[];
  /** How many more of this player's candidates must be named. */
  readonly remainingCount: number;
  /** Candidate groups still to choose after `player`, frozen in APNAP order. */
  readonly remainingGroups: readonly PendingPermanentSacrificeGroup[];
  /** Choices banked across seats; no permanent moves until all seats finish. */
  readonly chosen: readonly PendingPermanentSacrificeChoice[];
  readonly sourceOid: ObjectId;
  readonly sourceCard?: InstantCard | SorceryCard;
  readonly controller: PlayerId;
  readonly remaining: readonly PendingResolutionEffect[];
  readonly x: number | null;
  readonly objectToGraveyard: ObjectId | null;
  readonly tally: ResolutionTally;
  readonly deferredTriggers: readonly PendingTrigger[];
}

/** A resolving group untap stopped while its controller selects a public set. */
export interface PendingPermanentUntapChoice {
  readonly oid: ObjectId;
  /** Battlefield incarnation offered by the resolving spell. */
  readonly incarnation: number;
}

export interface PendingPermanentUntap {
  /** Canonical suffix of frozen candidates still available to choose. */
  readonly permanents: readonly PendingPermanentUntapChoice[];
  readonly chosen: readonly PendingPermanentUntapChoice[];
  readonly remainingCount: number;
  /** Rechecked at every answer and again when the chosen group is applied. */
  readonly filter: TargetFilter;
  readonly sourceOid: ObjectId;
  readonly sourceCard?: InstantCard | SorceryCard;
  readonly controller: PlayerId;
  readonly remaining: readonly PendingResolutionEffect[];
  readonly x: number | null;
  readonly objectToGraveyard: ObjectId | null;
  readonly tally: ResolutionTally;
  readonly deferredTriggers: readonly PendingTrigger[];
}

export type ProliferationChoice = Extract<Target, { readonly kind: 'permanent' | 'player' }>;

export interface PendingProliferate {
  readonly candidates: readonly ProliferationChoice[];
  readonly selected: readonly ProliferationChoice[];
  readonly sourceOid: ObjectId;
  readonly sourceCard?: InstantCard | SorceryCard;
  readonly controller: PlayerId;
  readonly remaining: readonly PendingResolutionEffect[];
  readonly x: number | null;
  readonly objectToGraveyard: ObjectId | null;
  readonly tally: ResolutionTally;
  readonly deferredTriggers: readonly PendingTrigger[];
}

/** One APNAP answer already banked by a resolving card-name instruction. */
export interface ChosenCardName {
  readonly player: PlayerId;
  readonly name: string;
}

/** A resolution stopped while each player chooses a card name. */
export interface PendingCardNameChoice {
  readonly player: PlayerId;
  readonly remainingPlayers: readonly PlayerId[];
  readonly chosen: readonly ChosenCardName[];
  /** Present only for the closed nonland-name opponent-zone exile operation. */
  readonly targetPlayer?: PlayerId;
  readonly searchedCard?: ObjectId;
  readonly sourceOid: ObjectId;
  readonly sourceCard?: InstantCard | SorceryCard;
  readonly controller: PlayerId;
  readonly remaining: readonly PendingResolutionEffect[];
  readonly x: number | null;
  readonly objectToGraveyard: ObjectId | null;
  readonly tally: ResolutionTally;
  readonly deferredTriggers: readonly PendingTrigger[];
}

/** A named three-zone search stopped while its caster chooses a canonical subset. */
export interface PendingNamedZoneExile {
  readonly player: PlayerId;
  readonly targetPlayer: PlayerId;
  readonly name: string;
  readonly candidates: readonly ObjectId[];
  readonly chosen: readonly ObjectId[];
  readonly sourceOid: ObjectId;
  readonly sourceCard?: InstantCard | SorceryCard;
  readonly controller: PlayerId;
  readonly remaining: readonly PendingResolutionEffect[];
  readonly x: number | null;
  readonly objectToGraveyard: ObjectId | null;
  readonly tally: ResolutionTally;
  readonly deferredTriggers: readonly PendingTrigger[];
}

/**
 * CR 701.8's question, and the one pending record that carries two card lists.
 *
 * `cards` is what the chooser was *shown* and `choosable` is what they may
 * *name*, and they are the same list on every card that does not print a
 * filter. `PendingSearch` needs only one because a search shows the searcher
 * exactly the cards it may take; CR 701.16a reveals a whole hand, and Duress
 * then constrains the choice to part of it, so the two questions come apart on
 * the first card that prints the narrow half.
 *
 * Which list a reader wants follows from which surface they are: `cards` is the
 * *leak* surface, so `visibility.ts` un-conceals it for the chooser and nothing
 * else, and `choosable` is the *decision* surface, so `legal.ts` enumerates the
 * options from it and `Decision.hand` is it. Collapsing them one way hides
 * cards the reveal already showed, and the other way offers cards the printed
 * sentence refuses — and the second is the bug the two-list shape exists to
 * make unrepresentable: `validateAction`, `asksInSteps` and both simulator bots
 * build a `chooseDiscards` out of `Decision.hand`, so a `hand` holding refused
 * cards is four callers minting illegal actions rather than one.
 *
 * `count` is clamped against `choosable` and not against `cards`, because CR
 * 701.8a's "as many as possible" counts the cards that can actually be
 * discarded. A hand of six with two legal cards and a printed count of two
 * discards both without asking, exactly as a hand of two does.
 */
export interface PendingHandDiscard {
  readonly player: PlayerId;
  readonly owner: PlayerId;
  readonly count: number;
  readonly cards: readonly ObjectId[];
  /** The subset of `cards` the printed filter allows; equal to `cards` when there is none. */
  readonly choosable: readonly ObjectId[];
  /** Cards in `choosable` that alone satisfy an "unless you/they discard a <type> card" clause. */
  readonly unlessSingleOids?: readonly ObjectId[];
  readonly revealed: boolean;
  readonly sourceOid: ObjectId;
  readonly sourceCard?: InstantCard | SorceryCard;
  readonly controller: PlayerId;
  readonly remaining: readonly PendingResolutionEffect[];
  readonly x: number | null;
  readonly objectToGraveyard: ObjectId | null;
  readonly tally: ResolutionTally;
  readonly deferredTriggers: readonly PendingTrigger[];
}

/** The common tail banked by a decision that pauses an effect mid-resolution. */
export interface PendingResolutionContinuation {
  readonly sourceOid: ObjectId;
  readonly sourceCard?: InstantCard | SorceryCard;
  readonly controller: PlayerId;
  readonly remaining: readonly PendingResolutionEffect[];
  readonly x: number | null;
  readonly objectToGraveyard: ObjectId | null;
  readonly tally: ResolutionTally;
  readonly deferredTriggers: readonly PendingTrigger[];
}

/** Unified mid-resolution choice envelope for Wave 18H interactive CR rules. */
export interface PendingResolutionChoice extends PendingResolutionContinuation {
  readonly player: PlayerId;
  readonly prompt: string;
  readonly options: readonly string[];
  /** Hidden-zone object ids (e.g. top-library cards) revealed to `player` during this choice. */
  readonly revealedOids?: readonly ObjectId[];
  readonly payload:
    | { readonly kind: 'sacrificeOtherOrExileSelf'; readonly sourceIncarnation: number }
    | {
        readonly kind: 'opponentDamageOrSacrifice';
        readonly amount: number;
        readonly sourceIncarnation: number;
      }
    | {
        readonly kind: 'payManaPerOtherCreature';
        readonly genericCost: number;
        readonly sourceIncarnation: number;
      }
    | {
        readonly kind: 'exilePermanentOrHand';
        readonly count: number;
        readonly players: readonly PlayerId[];
        readonly currentIndex: number;
        readonly remainingForPlayer: number;
      }
    | {
        readonly kind: 'attachAurasToSelf';
        readonly sourceIncarnation: number;
      }
    | { readonly kind: 'putHandCardOnBottom' }
    | {
        readonly kind: 'wave22Choice';
        readonly subkind:
          | 'gideonKeyword'
          | 'willOfCouncil'
          | 'reanimateCounter'
          | 'artisanExileHand'
          | 'archonSacOrDiscard'
          | 'maliciousCopyTarget'
          | 'beastKeywordCounter'
          | 'vivienSearch'
          | 'zarethPut'
          | 'uroLand'
          | 'kroxaDiscard'
          | 'gristSacOrTarget'
          | 'sunderingTitanLand'
          | 'tangleWireTap'
          | 'duplicantExile'
          | 'urzaSearch';
        readonly sourceIncarnation?: number;
        readonly targetOid?: ObjectId;
        readonly targetIncarnation?: number;
        readonly targetPlayer?: PlayerId;
        readonly amount?: number;
        readonly stage?: number;
        readonly selectedOids?: readonly ObjectId[];
        readonly votes?: readonly ObjectId[];
        readonly basicLandTypes?: readonly BasicLandType[];
      }
    | {
        readonly kind: 'putHandCardOntoBattlefield';
        readonly sacrificeNextEndStep?: true;
        readonly returnSelfToHandIfDo?: true;
        readonly sourceIncarnation?: number;
      }
    | {
        readonly kind: 'payLifeOrSacrifice';
        readonly x: number;
        readonly creatures: readonly ObjectId[];
        readonly index: number;
        readonly unpaid: readonly ObjectId[];
      }
    | { readonly kind: 'optionalTopPermanent'; readonly cardOid: ObjectId }
    | { readonly kind: 'orderedTypeChoice' }
    | { readonly kind: 'exploitSacrifice'; readonly sourceIncarnation: number }
    | {
        readonly kind: 'partnerWithSearch';
        readonly partnerWith: string;
        readonly targetPlayer: PlayerId;
      }
    | {
        readonly kind: 'devourEntry';
        readonly entry: PendingBattlefieldEntry;
        readonly count: number | 'X';
        readonly quality?: 'artifact' | 'Food' | 'land';
        readonly sacrificedCount: number;
        readonly sacrificedSubtypes: readonly (readonly string[])[];
      }
    | {
        readonly kind: 'cumulativeUpkeepNonMana';
        readonly sourceIncarnation: number;
        readonly ageCount: number;
        readonly ability: Extract<KeywordAbility, { readonly kind: 'cumulativeUpkeep' }>;
      }
    | {
        readonly kind: 'chooseCreatureTypeReturnGraveyard';
        readonly maxCount: number | 'all';
      }
    | {
        readonly kind: 'putFilteredHandCardOntoBattlefield';
        readonly delayedSacrifice?: true;
      }
    | {
        readonly kind: 'putHandCardsOnLibrary';
        readonly position: 'top' | 'bottom';
        readonly remainingPut: number;
        readonly drawAfterCount?: number;
      }
    | {
        readonly kind: 'tellingTimePick';
        readonly phase: 'hand' | 'top';
        readonly cards: readonly ObjectId[];
      }
    | {
        readonly kind: 'chooseFromRevealedZone';
        readonly action: 'returnToHand' | 'putOnBattlefield' | 'exile' | 'keepOneDestroyRest' | 'putOnBottom';
        readonly candidates: readonly ObjectId[];
        readonly allWindow?: readonly ObjectId[];
        readonly restDestination?: 'bottom';
      }
    | {
        readonly kind: 'lookTopPickSelect';
        readonly phase: 'chooseCreatureOrLand' | 'primary' | 'secondary' | 'fallbackHand';
        readonly top: readonly ObjectId[];
        readonly candidates: readonly ObjectId[];
        readonly picked: readonly ObjectId[];
        readonly secondaryPicked: readonly ObjectId[];
        readonly remainingPick: number;
        readonly optional: boolean;
        readonly destination: 'hand' | 'battlefield' | 'battlefieldTapped' | 'top';
        readonly rest: 'bottom' | 'randomBottom' | 'graveyard' | 'hand' | 'shuffle' | 'top';
        readonly revealAll?: true;
        readonly revealChosen?: true;
        readonly secondCandidates?: readonly ObjectId[];
        readonly secondDestination?: 'hand' | 'battlefield' | 'battlefieldTapped' | 'top';
        readonly bonusIfPutMvAtMost?: { readonly maxMv: number; readonly plusOneCounters: number };
        readonly fallbackCounterOnSelf?: true;
        readonly fallbackPutAnyToHand?: true;
        readonly winIfCountAtLeastLibrary?: true;
        readonly lookCountForWinCheck?: number;
      }
    | {
        readonly kind: 'lookTargetPlayerTop';
        readonly targetPlayer: PlayerId;
        readonly action:
          | 'mayGraveyard'
          | 'mayBottom'
          | 'oneGraveyardRestTop'
          | 'exileAnyRestTop'
          | 'exileOneRestTop'
          | 'reorderMayShuffle'
          | 'mayShuffle'
          | 'bottomAnyRestTop';
        readonly phase: 'pick' | 'orderTop' | 'mayShuffle';
        readonly remaining: readonly ObjectId[];
        readonly orderedTop: readonly ObjectId[];
        readonly orderedBottom: readonly ObjectId[];
      }
    | { readonly kind: 'discardOrSacrificePerDrawn'; readonly remaining: number }
    | { readonly kind: 'discardDrawnCards'; readonly remaining: number }
    | { readonly kind: 'mayPayLifeToDraw'; readonly life: number; readonly draw: number }
    | {
        readonly kind: 'wave21ImprintHandExile';
        readonly sourceIncarnation: number;
      }
    | {
        readonly kind: 'wave21ScrollRackSelect';
        readonly chosen: readonly ObjectId[];
      }
    | {
        readonly kind: 'wave21ScrollRackOrder';
        readonly remaining: readonly ObjectId[];
      }
    | {
        readonly kind: 'wave21SunderingTitanPick';
        readonly remainingTypes: readonly BasicLandType[];
        readonly picked: readonly ObjectId[];
      }
    | {
        readonly kind: 'sacZombieForLab';
        readonly remaining: number;
        readonly sacrificed: number;
        readonly subtype: string;
      }
    | {
        readonly kind: 'ghoulsNightOutPick';
        readonly seat: PlayerId;
        readonly chosen: readonly ObjectId[];
      }
    | {
        readonly kind: 'shadowKinExileCopy';
        readonly sourceIncarnation?: number;
      }
    | {
        readonly kind: 'wave4Choice';
        readonly subkind: 'heraldsHornReveal';
        readonly cardOid: ObjectId;
      }
    | {
        readonly kind: 'wave4Choice';
        readonly subkind: 'discard';
      }
    | {
        readonly kind: 'wave4Choice';
        readonly subkind: 'spellboundDiscard';
        readonly sourceOid: ObjectId;
      }
    | {
        readonly kind: 'wave4Choice';
        readonly subkind: 'mayDraw';
        readonly player: PlayerId;
      }
    | {
        readonly kind: 'wave5Choice';
        readonly subkind: 'defendingPlayerExile';
        readonly player: PlayerId;
        readonly remaining: number;
      }
    | {
        readonly kind: 'wave5Choice';
        readonly subkind: 'desecrateRealityReturn';
        readonly controller: PlayerId;
      }
    | {
        readonly kind: 'wave5Choice';
        readonly subkind: 'oblivionSowerExileLand';
        readonly controller: PlayerId;
        readonly targetPlayer: PlayerId;
      }
    | {
        readonly kind: 'wave5Choice';
        readonly subkind: 'omarthisMayCounter';
        readonly sourceOid: ObjectId;
        readonly controller: PlayerId;
      }
    | {
        readonly kind: 'wave5Choice';
        readonly subkind: 'kheruHandExile';
        readonly sourceOid: ObjectId;
        readonly player: PlayerId;
      }
    | {
        readonly kind: 'wave5Choice';
        readonly subkind: 'newBloodReplaceSubtype';
        readonly sourceOid: ObjectId;
        readonly targetOid: ObjectId;
        readonly toSubtype: string;
      };
}

/** A stack-using mana effect waiting for its controller to choose one printed color. */
export interface PendingManaColorChoice extends PendingResolutionContinuation {
  readonly player: PlayerId;
  readonly colors: readonly ManaColor[];
  readonly effect: Extract<Effect, { readonly kind: 'addMana' }>;
}

export interface PendingTapOrUntap extends PendingResolutionContinuation {
  readonly oid: ObjectId;
}

/** One resolving "for each kind of counter on target permanent, add or remove one" choice. */
export interface PendingCounterKindAdjustment extends PendingResolutionContinuation {
  readonly oid: ObjectId;
  readonly targetIncarnation: number;
  readonly remainingKinds: readonly CounterKind[];
}

export type PendingPayEnergy = PendingResolutionContinuation &
  (
    | {
        readonly mode: 'optional';
        readonly cost: number;
        readonly sourceIncarnation: number;
        readonly targetOid?: ObjectId;
        readonly targetIncarnation?: number;
        readonly onPay:
          | { readonly kind: 'drawAndLoseLife'; readonly draw: number; readonly life: number }
          | {
              readonly kind: 'putCountersOnSelf';
              readonly counter: CounterKind;
              readonly count: number;
              readonly printedPronoun?: 'it' | 'thisCreature';
            }
          | {
              readonly kind: 'createToken';
              readonly token: {
                readonly name: string;
                readonly power: number;
                readonly toughness: number;
                readonly colors: readonly Color[];
                readonly subtypes: readonly string[];
                readonly keywords?: readonly Keyword[];
                readonly artifact?: true;
              };
            }
          | {
              readonly kind: 'pumpSelf';
              readonly power: number;
              readonly toughness: number;
              readonly keyword?: Keyword;
              readonly printedPronoun?: 'it' | 'thisCreature';
            }
          | { readonly kind: 'grantKeywordTarget'; readonly keyword: GrantableKeyword }
          | { readonly kind: 'cantBlockTarget' }
          | {
              readonly kind: 'putCounterOnSelfAndTapTarget';
              readonly counter: CounterKind;
              readonly count: number;
            }
          | { readonly kind: 'untapCreaturesAndExtraCombat' };
      }
    | {
        readonly mode: 'unlessSacrificeSelf';
        readonly cost: number;
        readonly autoDecline: boolean;
        readonly sourceIncarnation: number;
      }
    | {
        readonly mode: 'anyAmountTargetStat';
        readonly min: number;
        readonly max: number;
        readonly step: number;
        readonly targetOid: ObjectId;
        readonly targetIncarnation: number;
        readonly powerPerEnergy: number;
        readonly toughnessPerEnergy: number;
      }
    | {
        readonly mode: 'anyAmountTargetDamage';
        readonly min: number;
        readonly max: number;
        readonly step: number;
        readonly targetOid: ObjectId;
        readonly targetIncarnation: number;
      }
    | {
        readonly mode: 'targetManaValueGainControl';
        readonly cost: number;
        readonly targetOid: ObjectId;
        readonly targetIncarnation: number;
      }
  );

export interface PendingPayXReveal extends PendingResolutionContinuation {
  readonly maxX: number;
  readonly subtypes: readonly string[];
}

/** One resolving "put a creature card with mana value X exiled with source onto the battlefield" choice. */
export interface PendingLinkedExileCreature extends PendingResolutionContinuation {
  readonly candidates: readonly ObjectId[];
  readonly addSubtype: string;
}

/**
 * A resolving "protection from the color of your choice" waiting for its controller to name
 * the color (CR 608.2d). The target `oid` was fixed on the stack and is still the object that
 * receives the grant once a color is answered; nothing can happen to it in between.
 */
export interface PendingProtectionColorChoice extends PendingResolutionContinuation {
  readonly player: PlayerId;
  /** The chosen permanent; the resolving source when the grant reaches only the player. */
  readonly oid: ObjectId;
  readonly colors: readonly Color[];
  /**
   * Who receives the grant once the color is named: the chosen permanent, the controller alone
   * (CR 702.16j), or the controller and each permanent they control as the effect resolves.
   */
  readonly recipients: 'permanent' | 'controller' | 'controllerAndPermanents';
  readonly protectScope?: Extract<
    Effect,
    { readonly kind: 'grantProtectionFromChosenColorUntilEndOfTurn' }
  >['protectScope'];
  readonly protectScopeFilter?: Extract<
    Effect,
    { readonly kind: 'grantProtectionFromChosenColorUntilEndOfTurn' }
  >['protectScopeFilter'];
}

/** CR 305.7 / 608.2d: a resolving "becomes the basic land type of your choice until end of turn" choice. */
export interface PendingBasicLandTypeChoice extends PendingResolutionContinuation {
  readonly player: PlayerId;
  readonly oid: ObjectId;
  readonly landTypes: readonly BasicLandType[];
}

/** A resolving "gains your choice of ..." keyword grant waiting for its controller to pick one keyword. */
export interface PendingGrantKeywordChoice extends PendingResolutionContinuation {
  readonly player: PlayerId;
  readonly oid: ObjectId;
  readonly keywords: readonly GrantableKeyword[];
}

export interface PendingDredgeCandidate {
  readonly oid: ObjectId;
  readonly count: number;
}

export interface PendingDrawCall {
  readonly player: PlayerId;
  readonly count: number;
}

export type DredgeContinuation =
  { readonly kind: 'drawStep' } | ({ readonly kind: 'resolution' } & PendingResolutionContinuation);

/** CR 702.52: a draw replacement offering either a normal draw or dredging a graveyard card. */
export interface PendingDredge {
  readonly player: PlayerId;
  readonly candidates: readonly PendingDredgeCandidate[];
  readonly alreadyApplied: readonly string[];
  readonly remainingDrawsForPlayer: number;
  readonly queuedDrawCalls: readonly PendingDrawCall[];
  readonly continuation: DredgeContinuation;
}

/**
 * A resolving "a source of your choice" redirect waiting for its controller to name the source
 * (CR 608.2d). The recipient the damage goes to was fixed as the spell was cast and is carried
 * with the continuation; only the source is still open.
 */
export interface PendingDamageSourceChoice extends PendingResolutionContinuation {
  readonly player: PlayerId;
  readonly sources: readonly ObjectId[];
  readonly amount: number;
  readonly to: DamageRecipient;
  readonly toIncarnation?: number;
}

/**
 * A filtered one-card decision over a hand during resolution. Private placement
 * always uses the choosing player's own hand and emits no reveal.
 *
 * `cards` is the complete hand and `choosable` is the subset the printed
 * filter admits, mirroring `PendingHandDiscard` without inheriting discard
 * semantics. `outcome` is banked with the continuation so the answer can retain
 * the exact object for a free cast or only its printed name for a cross-zone
 * purge. The record is stripped from every seat except `player`; the public
 * `handRevealed` event remains the other seat's record of what was shown.
 */
export interface PendingRevealedHandChoice extends PendingResolutionContinuation {
  readonly player: PlayerId;
  readonly owner: PlayerId;
  readonly cards: readonly ObjectId[];
  readonly choosable: readonly ObjectId[];
  readonly linkToSource?: true;
  readonly sourceBattlefieldIncarnation?: number;
  readonly outcome:
    | Extract<Effect, { readonly kind: 'chooseFromRevealedHand' }>['outcome']
    | {
        readonly kind: 'putOntoBattlefield';
        readonly tapped: boolean;
        readonly grantHasteUntilEndOfTurn?: true;
        readonly grantHaste?: true;
        readonly sacrificeAtNextEndStep?: true;
      }
    | {
        readonly kind: 'putUpToSevenPermanentsOntoBattlefield';
        readonly chosen: readonly ObjectId[];
      };
}

/** The rest of a resolution banked while CR 615.7 asks for a damage allocation. */
export type PendingDamageResolution = PendingResolutionContinuation;

/**
 * A simultaneous damage batch stopped before any member happens.
 *
 * Sources and plans are canonicalized before they enter state. `allocations`
 * banks completed shield choices while `plan.sources[0]` is the source the
 * current small decision asks about; no damage is applied until every plan is
 * complete, so replay never depends on the caller's array order.
 */
export interface PendingDamagePrevention {
  readonly player: PlayerId;
  readonly instances: readonly DamageInstance[];
  readonly plan: DamagePreventionPlan;
  readonly remainingPlans: readonly DamagePreventionPlan[];
  readonly remainingAmount: number;
  readonly chosen: readonly {
    readonly sourceOid: ObjectId;
    readonly recipient?: DamageRecipient;
    readonly amount: number;
  }[];
  readonly allocations: readonly DamagePreventionAllocation[];
  readonly resumePriority: PlayerId | null;
  readonly resolution?: PendingDamageResolution;
  /** Original permanent incarnations to tap after this paused batch is applied. */
  readonly postDamageTaps?: readonly { readonly oid: ObjectId; readonly incarnation: number }[];
  /** Permanent targets to mark cantBlockThisTurn if actually dealt damage when applied. */
  readonly postDamageCantBlockSource?: ObjectId;
}

export type CombatDefender =
  | PlayerId
  | { readonly kind: 'planeswalker'; readonly oid: ObjectId }
  | { readonly kind: 'battle'; readonly oid: ObjectId };

export interface Attack {
  readonly oid: ObjectId;
  readonly defender: CombatDefender;
}

/** Blockers are stored in damage-assignment order (CR 509.2). */
export interface Block {
  readonly attacker: ObjectId;
  readonly blockers: readonly ObjectId[];
}

/** Attackers one creature blocks, in that blocker's CR 509.3 damage order. */
export interface AttackerOrder {
  readonly blocker: ObjectId;
  readonly attackers: readonly ObjectId[];
}

export interface CombatState {
  readonly attacks: readonly Attack[];
  readonly blocks: readonly Block[];
  /** Player temporarily authorized to submit this combat's otherwise unchanged legal block declaration. */
  readonly blockDeclarationAuthority?: PlayerId;
  /** Present only when a blocker is assigned to two or more attackers. */
  readonly attackerOrders?: readonly AttackerOrder[];
  readonly firstStrikeParticipants?: readonly ObjectId[];
  readonly firstStrikeDamageDone: boolean;
  readonly regularDamageDone: boolean;
  /**
   * How many positions of each attacker's damage assignment order are settled,
   * while the order is being announced a position at a time (`legal.ts`'s
   * `orderDecision`).
   *
   * The order itself is not stored here — it is `blocks`, in the order the
   * blockers are listed in — so this adds a count and never a second copy of
   * the same fact. It is present only between the first answer to an ordering
   * and the last, which is what makes a mid-sequence position tell itself
   * apart: a position that owes `blockerOrder` while this names an attacker has
   * some of the order in and the rest of it outstanding.
   *
   * The keys are attackers, deliberately. `damage-order.ts`'s `pointedAt` walks
   * everything in `CombatState` except `blocks` to find the objects the position
   * singles out, so a field that named blockers would single out every blocker
   * it named and unmerge the twins `damageOrderClasses` exists to merge. An
   * attacker is already named by `attacks`, so this adds nothing to that walk.
   */
  readonly ordered?: Readonly<Record<ObjectId, number>>;
  /** Settled positions of each multi-blocker's attacker order (CR 509.3). */
  readonly attackersOrdered?: Readonly<Record<ObjectId, number>>;
  /**
   * How many of the creatures that could attack have been answered for, while
   * the attack is being declared one creature at a time (`legal.ts`'s
   * `attackerDecision`, `mtg-tb7v` stage 2).
   *
   * The declaration itself is `attacks`; this is the one thing that list cannot
   * say about itself, because a creature that was asked and held back looks
   * exactly like a creature that has not been asked. The count is read against
   * `eligibleAttackers`, which is stable across the sequence: nothing taps until
   * the declaration finishes.
   *
   * Present only between the first answer and the last. A position that owes
   * `attackers` while this is set has some of the declaration in and the rest
   * outstanding; every other position drops the field, so `stateFingerprint`
   * hashes exactly what it hashed before.
   */
  readonly attacksSettled?: number;
  /** Attackers still awaiting CR 701.39 exert choice during declareAttackers. */
  readonly pendingExerts?: readonly ObjectId[];
  /** Attackers chosen to exert during the current declareAttackers sequence. */
  readonly exertedThisDeclaration?: readonly ObjectId[];
  /**
   * How many of the creatures that could block have been answered for, while the
   * block is being declared one creature at a time (`legal.ts`'s
   * `blockerDecision`, `mtg-tb7v` stage 2).
   *
   * The same shape as `attacksSettled` and for the same reason: `blocks` holds
   * the pairs, and a creature that declined to block leaves no pair behind. Read
   * against `eligibleBlockers`, which is stable across the sequence.
   *
   * `undo.ts` and `session.ts`'s `undoTo` are the other readers. A position that
   * owes `declareBlockers` while `blocks` is non-empty is mid-sequence by
   * construction, and that is the predicate a rewind refuses to land on
   * (`docs/design/blocker-sequence-commitment.md`).
   */
  readonly blocksSettled?: number;
  /** Settled attacker choices for the current unlimited-capacity blocker. */
  readonly blockerAttacksSettled?: number;
}

export const EMPTY_COMBAT: CombatState = {
  attacks: [],
  blocks: [],
  firstStrikeDamageDone: false,
  regularDamageDone: false,
};

export const STEPS = [
  'untap',
  'upkeep',
  'draw',
  'precombatMain',
  'beginCombat',
  'declareAttackers',
  'declareBlockers',
  'firstStrikeDamage',
  'combatDamage',
  'endCombat',
  'postcombatMain',
  'end',
  'cleanup',
] as const;

export type Step = (typeof STEPS)[number];

export type Phase = 'beginning' | 'precombatMain' | 'combat' | 'postcombatMain' | 'ending';

export const PHASE_OF: Readonly<Record<Step, Phase>> = {
  untap: 'beginning',
  upkeep: 'beginning',
  draw: 'beginning',
  precombatMain: 'precombatMain',
  beginCombat: 'combat',
  declareAttackers: 'combat',
  declareBlockers: 'combat',
  firstStrikeDamage: 'combat',
  combatDamage: 'combat',
  endCombat: 'combat',
  postcombatMain: 'postcombatMain',
  end: 'ending',
  cleanup: 'ending',
};

export function isMainPhase(step: Step): boolean {
  return step === 'precombatMain' || step === 'postcombatMain';
}

/**
 * A non-priority decision the kernel is blocked on.
 *
 * `mulligan` is the only one asked before turn 1 — CR 103.4, `mulligan.ts` —
 * and it is why `TurnState` can hold an `awaiting` while `number` is still 0.
 *
 * `triggerTargets` and `optionalTrigger` belong to one triggered ability at two
 * different moments of its life: the first is CR 603.3d, asked as the ability is
 * put on the stack, and the second is CR 603.3b's "you may", asked as it
 * resolves. Both are stops *inside* the settle loop rather than at a priority
 * window, which is the one thing about them that is new — `trigger-choice.ts`
 * carries the argument and `reduce.ts`'s header states the contract they satisfy.
 *
 * `legendRule` is a stop inside the settle loop too, and it is the first one
 * raised by a *state-based action* rather than by the stack: CR 704.5j hands the
 * pick to the controller of the duplicates, so the sweep in `sba.ts` cannot
 * finish without an answer. It is the only kind whose asked player is neither
 * the active player nor whoever holds priority — the seat with two of a name is,
 * and either seat can be that.
 *
 * `may` (`mtg-bc2.152.4`) is `optionalTrigger`'s CR 603.3b pause widened from a
 * triggered ability to a spell, and from "always the controller" to whichever
 * player the card names (`@mtg/dsl`'s `MayChooser`) — CR 601.2c's "you may" is
 * asked of a named player exactly the way an optional trigger's is asked of its
 * controller, so the two kinds share the pause/resume shape and differ only in
 * who is asked and what is on the stack. `may-choice.ts` carries the argument.
 *
 * `'unless'` is the third of that family and the only one addressed to a player
 * the card does not name: CR 118.8's toll is charged to whoever the spell is
 * aimed at, so the seat is derived from the entry's targets rather than from a
 * printed word (`unless-choice.ts`).
 */
export type AwaitKind =
  | 'mulligan'
  | 'openingHandAction'
  | 'attackers'
  | 'exertChoice'
  | 'blockers'
  | 'blockerOrder'
  | 'attackerOrder'
  | 'discard'
  | 'triggerMode'
  | 'triggerTargets'
  | 'pluralTargets'
  | 'damageAllocation'
  | 'optionalTrigger'
  | 'legendRule'
  | 'triggerOrder'
  | 'commanderReturn'
  | 'may'
  | 'unless'
  | 'scry'
  | 'manaColor'
  | 'tapOrUntap'
  | 'adjustCounterKind'
  | 'payEnergy'
  | 'payXReveal'
  | 'linkedExileCreature'
  | 'protectionColor'
  | 'basicLandType'
  | 'grantKeyword'
  | 'dredge'
  | 'damageSource'
  | 'topLibraryOrder'
  | 'topLibraryShuffle'
  | 'topLibrarySelect'
  | 'topLibraryPartition'
  | 'topLibraryPile'
  /**
   * CR 701.19's search, the second member of the family `'scry'` opened.
   *
   * It is a distinct kind rather than a reuse, even though both are answered by
   * the same runner, because what is being asked differs in shape: a scry asks
   * for an ordering of a window and always has exactly one legal answer per
   * ordering, and a search asks for one card out of a filtered set or for
   * nothing at all. One kind covering both would make `pendingDecision` read
   * two pending records to find out which question it is enumerating.
   */
  | 'searchLibrary'
  /**
   * A search has finished choosing cards and now asks which found card uses
   * the `one` arm of a one-and-rest destination plan.
   *
   * This is separate from `'searchLibrary'` because the legal answers differ:
   * the first question includes CR 701.19c's fail-to-find option, while this
   * one must name exactly one of the cards already found and revealed.
   */
  | 'searchDestination'
  /**
   * CR 701.8's discard, the third member of the family `'scry'` opened and the
   * one that is *not* a distinct kind per effect.
   *
   * `discardCards` and `chooseDiscard` share it, because the question they ask
   * has one shape — choose `count` of these cards — and `PendingHandDiscard`
   * carries the two things that differ as fields. That is the same test the
   * paragraph above applies and it comes out the other way: `pendingDecision`
   * reads one record here and enumerates one question, which is exactly what a
   * second kind would have bought and the reason there is no second kind.
   *
   * Distinct from `'discard'`, which is CR 514.1's cleanup and is not a
   * resolution at all: it asks the active player at end of turn, its count is
   * derived from `config.maximumHandSize`, and answering it finishes a step
   * rather than resuming a spell.
   */
  | 'handDiscard'
  /** A controller is choosing one filtered card from a hand just revealed. */
  | 'revealedHandChoice'
  /**
   * `chooseFromGraveyard`, the fourth member of the family `'scry'` opened and
   * the first whose question is about a zone both seats can read.
   *
   * A distinct kind rather than a reuse of `'searchLibrary'`, which is the
   * nearest shape: both ask for one card out of a filtered list or for nothing.
   * They are still two questions, because the seat is shown different things
   * and told different things — a search un-conceals a window of a hidden zone
   * and shuffles afterwards, and this reads a public zone and shuffles nothing
   * — so a surface rendering "chooses which card to take out of their library"
   * over a graveyard choice would be stating a fact about the game that is not
   * true. `pendingDecision` reading one record per kind is what keeps that from
   * being a runtime convention.
   */
  | 'graveyardChoice'
  /** A mandatory controlled-permanent choice made during resolution. */
  | 'battlefieldChoice'
  /** CR 702.95a: the controller's optional pairing, answered with a partner or a decline. */
  | 'soulbondPair'
  | 'populate'
  /**
   * `sacrificePermanent`, the fifth member of the family `'scry'` opened and
   * the first whose question is about the battlefield rather than a hidden or
   * shufflable zone.
   *
   * A distinct kind rather than a reuse of `'graveyardChoice'`, its nearest
   * shape (both ask for one object out of a public-zone list): the asked
   * player differs by construction. A graveyard choice's `player` is always
   * `controller`, the caster's side; this kind's `player` is always the
   * effect's affected player rather than necessarily its controller, so a
   * surface that rendered the two alike would name the wrong seat on every
   * edict and every APNAP sweep.
   *
   * Mandatory, unlike `'graveyardChoice'`: CR 701.17a leaves a controller with
   * a legal permanent no way to decline, so `permanentSacrificeDecision` offers
   * no null option, and `applyResolutionEffects` never pauses at all when the
   * entire required choice is forced.
   */
  | 'permanentSacrifice'
  | 'optionalSacrifice'
  | 'permanentToKeep'
  | 'permanentPiles'
  /** A resolving non-targeted group untap is collecting its optional set. */
  | 'permanentUntap'
  | 'proliferate'
  /** A permanent is entering and its controller may choose copied values. */
  | 'entryCopy'
  | 'entryCounter'
  | 'entryAura'
  | 'entryTimestampOrder'
  /** A creature replacement is choosing one complete copiable entry form. */
  | 'entryCharacteristics'
  /** A permanent replacement offers one optional as-entry counter. */
  | 'entryOptionalCounter'
  /** A permanent replacement offers life payment instead of entering tapped. */
  | 'entryPayLife'
  | 'entryRevealSubtype'
  | 'entryLandSacrifice'
  /** A permanent's mandatory as-enters player choice. */
  | 'entryPlayer'
  | 'entryCreatureType'
  | 'entryBasicLandType'
  | 'entryColors'
  | 'spellTargets'
  /** A revealed nonland must be cast for zero mana if a legal declaration exists. */
  | 'freeCast'
  /** CR 702.94a: a first-drawn miracle card may be revealed. */
  | 'miracleReveal'
  /** CR 615.7: allocation of a finite shield across simultaneous sources. */
  | 'damagePrevention'
  /** CR 201.4 card-name input collected inside a resolving effect. */
  | 'cardName'
  /** A resolving named-card search is collecting its optional cross-zone subset. */
  | 'namedZoneExile'
  /** Unified interactive resolution choice (sacrifice/pay/order/attach/bottom/etc.). */
  | 'resolutionChoice';

export interface TurnState {
  readonly number: number;
  readonly active: PlayerId;
  readonly step: Step;
  /** Whoever currently holds priority; `null` in steps that grant none. */
  readonly priority: PlayerId | null;
  /** Consecutive priority passes since the stack last changed. */
  readonly passes: number;
  readonly landsPlayed: number;
  /** Additional land plays granted to each player for the rest of this turn (CR 305.2). */
  readonly extraLandPlaysThisTurn?: readonly [number, number];
  /** Per-turn activation counts keyed by `oid:incarnation:abilityIndex`. */
  readonly abilityActivationsThisTurn?: Readonly<Record<string, number>>;
  /** Per-turn resolution counts keyed by `oid:incarnation:abilityIndex`. */
  readonly abilityResolutionsThisTurn?: Readonly<Record<string, number>>;
  /** Total damage dealt to each seat this turn (Spinerock Knoll). */
  readonly damageDealtToPlayersThisTurn?: readonly [number, number];
  /** Total creatures declared as attackers by each seat this turn (Windbrisk Heights). */
  readonly attackersDeclaredCountThisTurn?: readonly [number, number];
  /** Names of spells cast this turn (Twinning Glass). */
  readonly spellNamesCastThisTurn?: readonly string[];
  /** Forced single-blocker-to-attacker requirements for this turn (Hunt Down). */
  readonly forcedBlockerPairs?: readonly { readonly blocker: ObjectId; readonly attacker: ObjectId }[];
  /** Source oids whose damage is prevented for the rest of this turn (Burrenton Forge-Tender). */
  readonly preventedSourceOidsThisTurn?: readonly ObjectId[];
  /** Outcome of the most recent clash for controller triggers (Entangling Trap, Rebellion of the Flamekin). */
  readonly lastClashWon?: boolean;
  readonly landsEnteredThisTurnByPlayer?: readonly [number, number];
  readonly cardsDrawnThisTurn?: readonly [number, number];
  /** Players who paid {2} to ignore cantSearchLibraries effects until end of turn. */
  readonly playersIgnoringSearchLock?: readonly PlayerId[];
  /** Combat damage dealt to players by exact object incarnations this turn (Steel Hellkite). */
  readonly combatDamageDealtPlayersByObject?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
    readonly player: PlayerId;
  }[];
  /** Creatures whose damage is prevented for the rest of this turn (Soul Parry). */
  readonly preventDamageFromCreaturesThisTurn?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
  }[];
  /** Creatures whose combat damage is prevented for the rest of this turn (Boros Fury-Shield). */
  readonly preventCombatDamageFromCreaturesThisTurn?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
  }[];
  /** Players who prevent all damage dealt by creatures this turn and gain that much life (Chant of Vitu-Ghazi). */
  readonly preventAllCreatureDamageGainLifeThisTurn?: readonly PlayerId[];
  /** Creatures watched by Gaze of the Gorgon for end-of-combat destruction of combat partners. */
  readonly gazeOfTheGorgonEndOfCombat?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
  }[];
  /** Player who chooses which creatures attack this turn (Master Warcraft). */
  readonly attackDeclarationAuthority?: PlayerId;
  /** Player who chooses which creatures block this turn and how (Master Warcraft). */
  readonly blockDeclarationAuthority?: PlayerId;
  /** Players can't search libraries this turn (Shadow of Doubt). */
  readonly playersCantSearchLibrariesThisTurn?: true;
  /** Players whose creatures may assign combat damage as though unblocked this turn (Predatory Focus). */
  readonly predatoryFocusControllers?: readonly PlayerId[];
  /** Players whose other spells can't be countered this turn (Determined). */
  readonly determinedNoCounterControllers?: readonly PlayerId[];
  /** Creatures granted Paladin of Prahv's Forecast damage-lifegain watch this turn. */
  readonly paladinOfPrahvLifeGrants?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
    readonly controller: PlayerId;
  }[];
  /** Creatures to sacrifice at end of combat (Stoic Ephemera). */
  readonly stoicEphemeraEndOfCombat?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
  }[];
  /** Face-down hands exiled by Ignorant Bliss, returned at next end step followed by a draw. */
  readonly ignorantBlissReturns?: readonly {
    readonly owner: PlayerId;
    readonly oids: readonly ObjectId[];
  }[];
  /** Creatures put onto the battlefield by Aethermage's Touch to return to owner's hand at controller's end step. */
  readonly aethermagesTouchReturns?: readonly {
    readonly controller: PlayerId;
    readonly oid: ObjectId;
    readonly incarnation: number;
  }[];
  /** Sources whose damage to a specific player is prevented for the rest of this turn (Auriok Replica). */
  readonly preventDamageFromSourceToPlayerThisTurn?: readonly {
    readonly sourceOid: ObjectId;
    readonly sourceIncarnation: number;
    readonly player: PlayerId;
  }[];
  /** Life each player actually lost this turn; gains never subtract from it. */
  /** Players who had a +1/+1 counter placed on a permanent they control this turn. */
  readonly putPlusOneCounterOnOwnPermanentThisTurn?: readonly PlayerId[];
  /** Permanents whose activated abilities can't be activated this turn. */
  readonly lockedActivatedAbilitiesThisTurn?: readonly ObjectId[];
  readonly lifeLostThisTurn: readonly [number, number];
  /** CR 724.3: whether each seat's speed has already increased during this turn. */
  readonly speedIncreasedThisTurn?: readonly [boolean, boolean];
  /** Life each player lost during the previous turn (First Response, Feast on the Fallen). */
  readonly previousTurnLifeLost?: readonly [number, number];
  /** Whether each seat created a token this turn (Idol of Oblivion). */
  readonly tokensCreatedThisTurn?: readonly [boolean, boolean];
  /** Turn-scoped token doubling counts per controller (Kaya, Geist Hunter -2). */
  readonly doubleCreatedTokensUntilEndOfTurn?: readonly [number, number];
  /** Turn-scoped subtype graveyard cast permissions (Liliana, Untouched by Death -3). */
  readonly castSubtypeFromGraveyardThisTurn?: readonly {
    readonly player: PlayerId;
    readonly subtype: string;
  }[];
  /** Source incarnation keys (`oid:incarnation`) that already spent their once-per-turn subtype graveyard cast (Gisa and Geralf). */
  readonly usedGraveyardSubtypeCastSources?: readonly string[];
  /** Turn-scoped linked-exile cast permissions (Serpent's Soul-Jar). */
  readonly linkedExileCastPermissions?: readonly {
    readonly player: PlayerId;
    readonly sourceOid: ObjectId;
    readonly sourceIncarnation: number;
    readonly cardType: 'creature' | 'instant' | 'sorcery' | 'artifact' | 'enchantment';
    readonly remainingCasts: number;
  }[];
  /** Players who activated at least one loyalty ability this turn (The Chain Veil). */
  readonly loyaltyActivatedThisTurn?: readonly PlayerId[];
  /** Additional loyalty activations per planeswalker granted to each player this turn (The Chain Veil). */
  readonly extraLoyaltyActivationsThisTurn?: readonly [number, number];
  /** Turn-scoped color damage prevention shields (Avacyn, Guardian Angel). */
  readonly colorDamagePreventions?: readonly {
    readonly recipient: DamageRecipient;
    readonly color: Color;
  }[];
  /** Turn-scoped creature-to-self damage prevention shields (Stonewise Fortifier). */
  readonly creatureToSelfDamagePreventions?: readonly {
    readonly recipientOid: ObjectId;
    readonly sourceOid: ObjectId;
  }[];
  /** Turn-scoped devotion damage prevention + reflection shields (Acolyte's Reward). */
  readonly devotionDamagePreventions?: readonly {
    readonly id: number;
    readonly controller: PlayerId;
    readonly sourceOid: ObjectId;
    readonly sourceCard: Card;
    readonly creatureOid: ObjectId;
    readonly remaining: number;
    readonly reflectTarget: Target | null;
  }[];
  /** Players whose first card draw this turn already triggered Keranos-style reveal. */
  readonly keranosFirstDrawTriggeredThisTurn?: readonly PlayerId[];
  /** Life each player actually gained this turn (after replacements). */
  readonly lifeGainedThisTurn?: readonly [number, number];
  /** CR 700.13: cumulative mana spent to cast spells by each seat this turn (Expend). */
  readonly manaSpentOnSpellsThisTurn?: readonly [number, number];
  /** Source permanent OIDs whose once-each-turn {0} colorless-from-hand permission was used this turn (Darksteel Monolith). */
  readonly freeColorlessSpellUsedSourceOids?: readonly ObjectId[];
  /** Exploration Broodship: source OID:incarnation keys whose once-per-turn graveyard permanent cast was used this turn. */
  readonly broodshipGraveyardCastUsedSourceOids?: readonly string[];
  /** Evendo Brushrazer: number of nontoken permanents each seat sacrificed this turn. */
  readonly nontokenPermanentsSacrificedThisTurn?: Readonly<Record<PlayerId, number>>;
  /** Moraug, Fury of Akoum: attack counts per creature ObjectId this turn. */
  readonly creatureAttackCountsThisTurn?: Readonly<Record<ObjectId, number>>;
  /** Ruinous Intrusion: mana value of the last permanent exiled by a linked effect. */
  readonly lastExiledPermanentManaValue?: number;
  /** Whether an artifact entered the battlefield under each seat's control this turn. */
  readonly artifactEnteredThisTurn?: readonly [boolean, boolean];
  /** Whether a card left each seat's graveyard this turn. */
  readonly cardLeftGraveyardThisTurn?: readonly [boolean, boolean];
  /** Players whose next creature spell cast this turn gets flash, can't be countered, and enters with +1/+1. */
  readonly nextCreatureSpellModifiers?: readonly PlayerId[];
  /** Next spell of the chosen creature type cast this turn can be cast as though it had flash (Progenitor's Icon). */
  readonly nextChosenTypeFlashPermissions?: readonly {
    readonly player: PlayerId;
    readonly subtype: string;
  }[];
  /** Players whose next spell cast this turn can't be countered. */
  readonly nextSpellCantBeCountered?: readonly PlayerId[];
  /** Players who actually received one or more damage this turn, after replacement. */
  readonly playersDealtDamageThisTurn: readonly PlayerId[];
  readonly combatDamageCreaturesByPlayerThisTurn?: readonly {
    readonly recipient: PlayerId;
    readonly sourceOid: ObjectId;
    readonly sourceIncarnation: number;
    readonly subtypes: readonly string[];
  }[];
  /** Exact source incarnations that actually dealt nonzero damage this turn. */
  readonly damageSourcesThisTurn: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
  }[];
  /** Exact source incarnations paired with each player they actually dealt nonzero damage to this turn. */
  readonly damageSourcesToPlayersThisTurn?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
    readonly player: PlayerId;
  }[];
  /** True when this turn was started from `extraTurnSequence.queue` (CR 500.7). */
  readonly isExtraTurn?: true;
  /** Blocker-attacker pairs recorded during this turn's declare blockers steps. */
  readonly blockedPairsThisTurn?: readonly {
    readonly attackerOid: ObjectId;
    readonly attackerIncarnation: number;
    readonly blockerOid: ObjectId;
    readonly blockerIncarnation: number;
  }[];
  /** Temporary combat-damage-to-player draw triggers granted until end of turn. */
  readonly grantedCombatDrawTriggers?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
  }[];
  /** Turn-scoped delayed triggered abilities created by resolving spells/abilities this turn. */
  readonly turnDelayedTriggers?: readonly {
    readonly controller: PlayerId;
    readonly sourceOid: ObjectId;
    readonly sourceCard: Card;
    readonly sourceCharacteristics: SourceCharacteristics;
    readonly sourceBattlefieldIncarnation: number;
    readonly watch: 'youCastSpell' | 'youCastCreatureSpell' | 'creatureYouControlEnters' | 'creatureAttacks';
    readonly effects: readonly Effect[];
  }[];
  /** Delayed end-of-combat triggers tapping & freezing attackers blocked by the listed blockers. */
  readonly delayedEndOfCombatTapBlockedBy?: readonly {
    readonly blockers: readonly { readonly oid: ObjectId; readonly incarnation: number }[];
  }[];
  /** Each creature incarnation damaged this turn, paired with the exact source incarnation that damaged it. */
  readonly damagedBySourceThisTurn?: readonly {
    readonly sourceOid: ObjectId;
    readonly sourceIncarnation: number;
    readonly oid: ObjectId;
    readonly incarnation: number;
  }[];
  readonly damagedThisTurn?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
  }[];
  /** Creature incarnations actually damaged by a source-linked die-to-exile instruction this turn. */
  readonly damageLinkedDeathExileThisTurn?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
    readonly sourceOid: ObjectId;
    readonly sourceIncarnation: number;
    readonly controller: PlayerId;
    readonly timestamp: number;
  }[];
  /** Players who successfully cast at least one spell this turn; copies do not enter this set. */
  readonly playersWhoCastSpellThisTurn: readonly PlayerId[];
  /** CR 603.7a/c: turn-scoped listeners that cause each opponent to lose life whenever `player` gains life. */
  readonly lifeGainLossListeners?: readonly {
    readonly player: PlayerId;
    readonly sourceOid: ObjectId;
    readonly sourceCard: Card;
  }[];
  /** CR 614: turn-scoped damage bonus from sources of a color controlled by `controller` (The Flame of Keld). */
  readonly damageBonusByColor?: readonly {
    readonly controller: PlayerId;
    readonly color: Color;
    readonly amount: number;
  }[];
  /** Cards put into a graveyard from anywhere during the current turn (Garna, the Bloodflame). */
  readonly graveyardEntriesThisTurn?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
  }[];
  /** Players whose instant/sorcery spells cast this turn are copied (The Mirari Conjecture). */
  readonly copyInstantOrSorceryThisTurn?: readonly {
    readonly id: number;
    readonly controller: PlayerId;
    readonly sourceOid: ObjectId;
    readonly sourceCard: Card;
  }[];
  /** Teferi, Hero of Dominaria (+1): untap up to `count` lands at the beginning of the next end step. */
  readonly delayedUntapLandsAtEndStep?: readonly {
    readonly controller: PlayerId;
    readonly count: number;
  }[];
  /** CR 603.7: turn-scoped listeners gaining life whenever a creature dies this turn (Death Frenzy). */
  readonly creatureDeathLifeGainListeners?: readonly {
    readonly player: PlayerId;
    readonly amount: number;
    readonly sourceOid: ObjectId;
    readonly sourceCard: Card;
  }[];
  /** CR 615.1 / 615.7: next damage dealt to `player` this turn is prevented and dealt to that source's controller (Deflecting Palm). */
  readonly deflectNextDamageShields?: readonly {
    readonly player: PlayerId;
    readonly sourceOid: ObjectId;
    readonly sourceCard: Card;
  }[];
  /** CR 615.1 / 615.7: prevent next N damage from a chosen source to you/permanents you control and retaliate to target (Refraction Trap). */
  readonly chosenSourcePreventionShields?: readonly {
    readonly player: PlayerId;
    readonly sourceOid: ObjectId;
    readonly sourceCard: Card;
    readonly remaining: number;
    readonly boundDamageSourceOid: ObjectId | null;
    readonly retaliateTarget: Target | null;
    readonly retaliateTargetIncarnation?: number;
  }[];
  /** CR 615.1: prevent all damage dealt this turn by creatures opponents of each listed player control (Obscuring Haze). */
  readonly preventAllDamageByOpponentsCreatures?: readonly PlayerId[];
  /** CR 615.1 / 614.1: redirect next N damage from `fromOid` to `toOid` this turn (en-Kor cycle). */
  readonly enKorRedirectShields?: readonly {
    readonly fromOid: ObjectId;
    readonly toOid: ObjectId;
    readonly toIncarnation: number;
    readonly remaining: number;
  }[];
  /** CR 601.2i: spells cast this turn with player, colors, and card types (Refraction Trap, etc.). */
  readonly castSpellsThisTurn?: readonly {
    readonly player: PlayerId;
    readonly colors: readonly Color[];
    readonly cardTypes: readonly CardKind[];
  }[];
  /** Players who cast a noncreature spell this turn (Seeker of Insight). */
  readonly playersWhoCastNoncreatureSpellThisTurn?: readonly PlayerId[];
  /** Cards discarded (including cycled) this turn, for Hollow One and Shadow of the Grave. */
  readonly discardedThisTurn?: readonly {
    readonly player: PlayerId;
    readonly oid: ObjectId;
    readonly incarnation: number;
  }[];
  /** Controllers whose sources deal double damage this turn (Insult). */
  readonly doubleDamageControllersThisTurn?: readonly PlayerId[];
  readonly playersWhoCastInstantOrSorceryThisTurn?: readonly PlayerId[];
  /** CR 700.6: players who successfully cast at least one historic spell this turn. */
  readonly playersWhoCastHistoricSpellThisTurn?: readonly PlayerId[];
  /**
   * Spells each seat successfully cast this turn, absent until the first cast.
   *
   * Copies do not count, exactly as for `playersWhoCastSpellThisTurn`. Cleanup
   * leaves it alone so the next turn can read the whole turn's casts; absence
   * keeps every position in which nobody cast a spell byte-identical.
   */
  readonly spellsCastThisTurn?: readonly [number, number];
  /** Number of creature spells cast by each seat this turn (CR 603.4, e.g. Vengevine). */
  readonly creatureSpellsCastThisTurn?: readonly [number, number];
  /**
   * The werewolf reading of the previous turn's casts (CR 603.4): `none` when
   * nobody cast a spell, `twoOrMoreByOnePlayer` when one seat cast two or more.
   * Absent on the first turn and when one or more spells were cast but no seat
   * cast two, the case in which neither werewolf condition holds.
   */
  readonly previousTurnSpells?: 'none' | 'twoOrMoreByOnePlayer';
  /** Players who declared at least one creature as an attacker this turn. */
  readonly playersWhoAttackedWithCreatureThisTurn: readonly PlayerId[];
  /** Subtype lists of each distinct creature that dealt combat damage to each player this turn (CR 510; e.g., Admiral Beckett Brass). */
  readonly combatDamageDealersToPlayerThisTurn?: Readonly<
    Record<PlayerId, readonly { readonly oid: ObjectId; readonly subtypes: readonly string[] }[]>
  >;
  /** Permanents enter the battlefield tapped this turn (e.g. Due Respect). */
  readonly permanentsEnterTappedThisTurn?: true;
  /** Nonartifact creatures can't block this turn (e.g. Ruthless Invasion). */
  readonly nonartifactCreaturesCantBlockThisTurn?: true;
  /** Seat IDs of controllers/owners for each creature put into a graveyard from the battlefield this turn (e.g. Fresh Meat). */
  readonly creaturesPutIntoGraveyardThisTurn?: readonly PlayerId[];
  /** Players whose creatures bounce a defending creature on damage this turn (e.g. Arm with Aether). */
  readonly bounceOnCreatureDamageThisTurn?: readonly PlayerId[];
  /** Creature incarnations declared as attackers during the current turn (CR 506.4 / 508.1). */
  readonly attackedThisTurn?: readonly { readonly oid: ObjectId; readonly incarnation: number }[];
  /** Creature incarnations declared as blockers during the current turn (CR 509.1). */
  readonly blockedThisTurn?: readonly { readonly oid: ObjectId; readonly incarnation: number }[];
  /** Creature incarnations that return to the battlefield tapped when they die this turn (Supernatural Stamina). */
  readonly deathReturnTappedThisTurn?: readonly { readonly oid: ObjectId; readonly incarnation: number }[];
  /** Exact creature incarnations exerted this turn (CR 701.39; Combat Celebrant guard). */
  readonly exertedThisTurn?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
  }[];
  /** Additional combat phases queued after the current combat phase this turn (CR 500.8). */
  readonly additionalCombatPhases?: number;
  /** Moraug, Fury of Akoum: additional combat phases queued after postcombat main phase. */
  readonly postcombatAdditionalCombatPhases?: number;
  /** True while executing an extra combat phase that began after postcombat main. */
  readonly inPostcombatExtraCombat?: true;
  /** Number of upcoming additional combat phases that untap all controlled creatures at their beginning. */
  readonly untapCreaturesAtExtraCombatCount?: number;
  /** Exact graveyard incarnations that arrived there from the battlefield this turn. */
  readonly battlefieldToGraveyardThisTurn: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
  }[];
  readonly battlefieldDeparturesThisTurn?: readonly {
    readonly controller: PlayerId;
    readonly creature: boolean;
    readonly died: boolean;
  }[];
  readonly playersWhoHadLandEnterThisTurn?: readonly PlayerId[];
  /** Players granted flash timing for all spells for the rest of this turn (Alchemist's Refuge). */
  readonly castSpellsAsThoughFlashThisTurn?: readonly PlayerId[];
  /** Creatures that entered the battlefield under each seat's control this turn; absent until the first. */
  readonly creaturesEnteredThisTurn?: readonly [number, number];
  /** Seats that gained life this turn. */
  readonly playersWhoGainedLifeThisTurn?: readonly PlayerId[];
  /** Seats that searched their library this turn. */
  readonly playersWhoSearchedLibraryThisTurn?: readonly PlayerId[];
  /** Per-seat count of cards put into that player's graveyard from anywhere this turn. */
  readonly cardsPutIntoGraveyardThisTurn?: readonly [number, number];
  /** Per-seat distinct creature incarnations (`oid:incarnation`) that dealt damage to that player this turn. */
  readonly creaturesThatDamagedPlayerThisTurn?: readonly [readonly string[], readonly string[]];
  /** Per-seat count of lands that entered the battlefield under their control this turn. */
  readonly landsEnteredThisTurn?: readonly [number, number];
  /** Per-seat count of artifacts that entered the battlefield under their control this turn. */
  readonly artifactsEnteredThisTurn?: readonly [number, number];
  /** Permanent incarnations that entered the battlefield this turn (e.g. Oran-Rief, the Vastwood). */
  readonly permanentsEnteredThisTurn?: readonly { readonly oid: ObjectId; readonly incarnation: number }[];
  /** Seats that had a noncreature permanent under their control destroyed by an opponent's spell/ability this turn. */
  readonly playersWithNoncreatureDestroyedByOpponentThisTurn?: readonly PlayerId[];
  /** Seats that had a creature spell they cast countered by an opponent's spell/ability this turn. */
  readonly playersWithCreatureSpellCounteredByOpponentThisTurn?: readonly PlayerId[];
  /** CR 615.12: damage can't be prevented this turn. */
  readonly damageCantBePreventedThisTurn?: true;
  /** Seats whose controlled sources deal double damage this turn. */
  readonly doubleDamageFromPlayerThisTurn?: readonly PlayerId[];
  /** Controller-relative hexproof shields expiring at cleanup (e.g. Vines of Vastwood). */
  readonly opponentHexproofUntilEndOfTurn?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
    readonly protectedFromPlayer: PlayerId;
  }[];
  /** Keywords lost by specific permanent incarnations until cleanup (e.g. Shoal Serpent). */
  readonly lostKeywordsUntilEndOfTurn?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
    readonly keyword:
      | 'flying'
      | 'vigilance'
      | 'haste'
      | 'trample'
      | 'deathtouch'
      | 'lifelink'
      | 'menace'
      | 'reach'
      | 'firstStrike'
      | 'defender';
  }[];
  /** CR 614.1c: until end of turn, if a creature would enter and it wasn't cast, exile it instead. */
  readonly exileUncastEnteringCreaturesThisTurn?: true;
  /** CR 615: power ceilings of turn-long combat-damage preventions by creature power. */
  readonly preventCombatDamageMaxPowerThisTurn?: readonly number[];
  /** CR 603.7: turn-long listeners causing the controller of a creature dealt damage by `watcher` to lose life on death. */
  readonly watchCreatureDamageDiesLifeLoss?: readonly {
    readonly watcherOid: ObjectId;
    readonly watcherIncarnation: number;
    readonly lifeLoss: number;
  }[];
  /** Damage source→target pairs recorded this turn (for watchCreatureDamageDiesLifeLoss). */
  readonly damagedByThisTurn?: readonly {
    readonly targetOid: ObjectId;
    readonly targetIncarnation: number;
    readonly sourceOid: ObjectId;
    readonly sourceIncarnation: number;
  }[];
  /** Total damage dealt by each source incarnation (`oid:incarnation`) this turn. */
  readonly sourceDamageDealtThisTurn?: Readonly<Record<string, number>>;
  /** Creature incarnations declared as attackers in the current combat phase. */
  readonly attackedThisCombat?: readonly { readonly oid: ObjectId; readonly incarnation: number }[];
  /** True once the active player has drawn their first card in this turn's draw step. */
  readonly firstDrawStepCardDrawnThisTurn?: true;
  /** CR 101.2 / Skullcrack: players can't gain life this turn. */
  readonly playersCantGainLifeThisTurn?: true;
  /** CR 101.2 / Atarka's Command: specific players who can't gain life this turn. */
  readonly cantGainLifePlayersThisTurn?: readonly PlayerId[];
  /** CR 603.2 / Scythecat Cub: landfall trigger resolution counts per source incarnation this turn. */
  readonly scythecatLandfallCountsThisTurn?: Readonly<Record<string, number>>;
  /** CR 702.11c / Lazotep Plating: specific players who have hexproof until end of turn. */
  readonly hexproofPlayersThisTurn?: readonly PlayerId[];
  /** CR 615 / Hindervines: prevent combat damage this turn by creatures without this counter. */
  readonly preventCombatDamageWithoutCounterThisTurn?: CounterKind;
  /** CR 614.1c / Zameck Guildmage: additional counters on controlled creatures entering this turn. */
  readonly additionalEntryCountersThisTurn?: readonly {
    readonly controller: PlayerId;
    readonly counter: CounterKind;
    readonly count: number;
  }[];
  /** CR 508 / Aurelia: permanents whose "attacks for the first time each turn" trigger has fired this turn. */
  readonly firstAttackTriggeredThisTurn?: readonly ObjectId[];
  /** CR 603.7 / Duskmantle Guildmage: opponent graveyard life-loss listeners active this turn. */
  readonly opponentGraveyardLifeLossThisTurn?: readonly {
    readonly controller: PlayerId;
    readonly amount: number;
  }[];
  /** CR 101.2 / Aurelia's Fury: players who can't cast noncreature spells this turn. */
  readonly playersCantCastNoncreatureSpellsThisTurn?: readonly PlayerId[];
  /** CR 614.1 / Chandra, Awakened Inferno: permanents exiled if they would die this turn. */
  readonly exileIfDiesThisTurn?: readonly ObjectId[];
  /** Object IDs of creatures that entered under each seat's control this turn (Ephara). */
  readonly creaturesEnteredThisTurnOids?: readonly [readonly ObjectId[], readonly ObjectId[]];
  /** Object IDs of creatures that entered under each seat's control last turn (Ephara). */
  readonly creaturesEnteredLastTurnOids?: readonly [readonly ObjectId[], readonly ObjectId[]];
  /** Colors of creatures that entered under each seat's control this turn (Permafrost Trap). */
  readonly creatureColorsEnteredThisTurn?: readonly [readonly Color[], readonly Color[]];
  /** Colors of spells cast by each seat this turn (Ricochet Trap). */
  readonly spellColorsCastThisTurn?: readonly [readonly Color[], readonly Color[]];
  /** CR 603.2: keys (`oid:incarnation:abilityIndex`) of once-each-turn triggered abilities that already fired this turn. */
  readonly triggeredOnceThisTurn?: readonly string[];
  /** Noncreature spells cast by each seat this turn (Magebane Lizard, Nullstone Gargoyle). */
  readonly noncreatureSpellsCastThisTurn?: readonly [number, number];
  /** Seats that created one or more tokens this turn (Bennie Bracks, Zoologist). */
  readonly playersWhoCreatedTokenThisTurn?: readonly PlayerId[];
  /** CR 510.1a: creature incarnations that assign no combat damage this turn (Laccolith, Ophidian). */
  readonly assignsNoCombatDamageThisTurn?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
  }[];
  /** Birgi: seats whose unspent red mana doesn't empty as steps and phases end this turn. */
  readonly retainedRedManaUntilEotPlayers?: readonly PlayerId[];
  /** Omnath, Locus of Creation: per-permanent-incarnation resolution count this turn. */
  readonly omnathResolutions?: Readonly<Record<string, number>>;
  /** Whisperwood Elemental: controllers whose face-up nontoken creatures manifest top card on death this turn. */
  readonly faceUpNontokenDiesManifestControllers?: readonly PlayerId[];
  /** Vivien, Monsters' Advocate (-2): pending next creature cast search count per controller this turn. */
  readonly delayedNextCreatureCastSearch?: readonly PlayerId[];
  /** Forth Eorlingas!: controllers who become the monarch when a creature they control deals combat damage to a player this turn. */
  readonly combatDamageBecomeMonarchThisTurn?: readonly PlayerId[];
  /** Arena of Glory: controllers whose next creature spell cast with red mana this turn gains haste until end of turn. */
  readonly creatureHasteManaPending?: readonly PlayerId[];
  /** The Sensational She-Hulk: source permanent IDs that already reflected damage this turn. */
  readonly sheHulkReflectedThisTurn?: readonly ObjectId[];
  /** Turn-scoped free-cast exile permissions (Ugin, Crabomination, Etali). */
  readonly freeExileCastableThisTurn?: readonly {
    readonly player: PlayerId;
    readonly oid: ObjectId;
    readonly incarnation: number;
  }[];
  /** Bilbo, Thief in the Night: players who may cast an artifact, instant, or sorcery from graveyard this turn (exiling instant/sorcery). */
  readonly bilboGraveyardCastThisTurn?: readonly PlayerId[];
  readonly awaiting: AwaitKind | null;
  /** Set with `awaiting`, so the kernel knows who owes the decision. */
  readonly awaitingPlayer: PlayerId | null;
}

export interface PlayerState {
  readonly id: PlayerId;
  /** Number of turns this seat has begun, including extra turns. */
  readonly turnsBegun: number;
  readonly life: number;
  /** Absent means no poison counters. */
  readonly poison?: number;
  /** Absent means no energy counters (CR 107.14 / CR 122.1f). */
  readonly energy?: number;
  /** Index 0 is the top of the library. */
  readonly library: readonly ObjectId[];
  readonly hand: readonly ObjectId[];
  readonly graveyard: readonly ObjectId[];
  /**
   * Battle Box / Danger Room outside-the-game land station for this seat.
   * Absent in non-Battle-Box games so state fingerprints and replay frames stay
   * byte-identical when unused.
   */
  readonly landStation?: readonly ObjectId[];
  readonly pool: ManaPool;
  readonly lost: boolean;
  readonly attemptedDrawFromEmptyLibrary: boolean;
  /**
   * London mulligans this seat has taken (CR 103.4), which is also the number of
   * cards a keep puts on the bottom of the library.
   *
   * It stays on the seat after the opening hand is settled rather than being
   * thrown away with the decision, because it is what the replay log's
   * `num_mulligans` column counts — a column read off a decision nobody kept a
   * record of would go back to reporting zero forever.
   */
  readonly mulligans: number;
  /**
   * True once this seat has kept and is done being asked. Separate from
   * `mulligans` because "kept a seven" and "has not been asked yet" are both
   * zero mulligans and only one of them is still owed a question.
   */
  readonly keptHand: boolean;
  /**
   * The show's popularity for this seat, gained when a loot box roll comes up a
   * natural 1 (`loot-box.ts`). Absent means zero, and it is left absent rather
   * than written as 0 so a game that never rolls keeps the `stateFingerprint`,
   * replay logs and netplay frames it had before the field existed.
   */
  readonly popularity?: number;
  /** CR 724.1: present and true only on the player who is currently the monarch. */
  readonly isMonarch?: true;
  /** CR 701.52: number of times the Ring has tempted this player this game (absent = 0). */
  readonly ringTemptsCount?: number;
  /** CR 701.52a: battlefield ObjectId of this player's current Ring-bearer, if any. */
  readonly ringBearer?: ObjectId;
}

export interface GameConfig {
  readonly seed: string;
  readonly startingLife: number;
  readonly openingHandSize: number;
  readonly maximumHandSize: number;
  readonly maximumTurns: number;
  readonly startingPlayer: PlayerId;
  /** CR 103.8a: the player who goes first skips their first draw step. */
  readonly startingPlayerSkipsFirstDraw: boolean;
  readonly triggerOrderStops?: readonly [boolean, boolean];
  readonly quickEmblems?: readonly QuickFormatEmblem[];
}

export type GameEndReason =
  | 'lifeZero'
  | 'emptyLibrary'
  | 'poison'
  | 'spellOrAbility'
  | 'concede'
  | 'turnLimit'
  | 'commanderDamage'
  /** CR 104.4b, 732.4: only forced decisions repeated a position (`mandatory-loop.ts`). */
  | 'mandatoryLoop';

/**
 * How a game ended.
 *
 * A draw is `winner === null`, and it arises three ways: nobody lost (the turn
 * cap), a loop of mandatory actions (CR 104.4b, 732.4), or every player still
 * in the game lost at the same time (CR 104.4a). `loser` names the one player
 * who lost and is therefore `null` for every kind of draw; `players[i].lost` is the per-seat record that separates "everybody
 * lost" from "nobody lost". `reason` summarizes with the lowest-seat loser's
 * reason — a simultaneous loss can have two different causes, and that detail
 * survives in full as one `playerLost` event per loser.
 */
export interface GameResult {
  readonly winner: PlayerId | null;
  readonly loser: PlayerId | null;
  readonly reason: GameEndReason;
  readonly endedOnTurn: number;
}

/** True when the game ended with no winner: the turn cap, a mandatory loop, or CR 104.4a. */
export function isDraw(result: GameResult): boolean {
  return result.winner === null;
}

/**
 * A permanent's printed cost reduction (CR 601.2f), registered while its
 * source is on the battlefield.
 *
 * A parallel array to `continuous` rather than a member of it: `@mtg/dsl`'s
 * `cost-reduction.ts` argues why folding this into `ContinuousEffect` would
 * either break `effectForModification`'s one-modification-one-effect
 * invariant or add a case five `assertNever` switches would have to grow a
 * branch for, and why the CR 613 layer walk is the wrong place regardless — a
 * spell's cost is decided before the spell is an object that walk can reach.
 * `@mtg/kernel`'s `cost.ts` registers and reads this array the same way
 * `abilities.ts` registers and reads `continuous`: entry-time registration
 * through `completeArrival`, expiry through `moveObject`, both funneled
 * through the same two choke points (`zones.ts`).
 */
export interface RegisteredCostModifier {
  readonly id: string;
  readonly sourceOid: ObjectId;
  /** Only this permanent's controller pays less; CR 601.2f says "you cast". */
  readonly controller: PlayerId;
  /** Fixed or turn-history-derived generic mana shaved off the cost. */
  readonly amount: number | { readonly kind: 'opponentsLifeLostThisTurn' };
  /** `null` reduces every spell type; otherwise this is the exact disjunction. */
  readonly cardTypes: readonly CardKind[] | null;
  readonly withKeyword?: Keyword;
  readonly colorless?: true;
  readonly minManaValue?: number;
  readonly historic?: true;
  readonly subtype?: string;
  readonly color?: Color;
  readonly subtypes?: readonly string[];
  readonly colors?: readonly Color[];
  readonly eachPlayer?: true;
  readonly reducesColored?: readonly Color[];
  readonly perSourceCounter?: 'plusOnePlusOne';
}

/**
 * A CR 508/509 combat rule imposed on one creature for the rest of the turn.
 *
 * The turn-scoped half of what `StaticModification`'s combat kinds do
 * permanently (`hasCombatModification`, `combat.ts`). It is a third parallel
 * array rather than a member of `continuous` or a duration on the static, and
 * both of those were tried first:
 *
 * - `ContinuousEffect` cannot host it. Every member of that union carries a
 *   `layer`, because `layers.ts` walks them in CR 613 order; a combat
 *   requirement or restriction applies at CR 508.1/509.1 when the declaration
 *   is checked and has no layer to sit in. A member with a meaningless `layer`
 *   would be a lie the layer walk has to route around.
 * - A `duration` on `StaticModification` cannot host it either. Combat statics
 *   are not registered anywhere; `hasCombatModification` re-reads the printed
 *   ability off the source object every time it is asked. There is no
 *   registration for a duration to live on, and a printed ability does not stop
 *   being printed at end of turn.
 *
 * So the rule is recorded against the creature it constrains, cleared wholesale
 * by `cleanupTurnEffects` (CR 514.2, `turn.ts`), and swept when the subject
 * leaves the battlefield (`moveObject`, `zones.ts`) — the same two choke points
 * `costModifiers` uses, for the same reason. The subject sweep is not
 * housekeeping: this kernel reuses an object's id across a zone change, so a
 * rule left behind would come back with the card.
 *
 * A union rather than one shape with a nullable field, because only one of the
 * five rules carries a defender. The creature-relative rules constrain one
 * creature without naming anyone else. "Attacks you if able"
 * names a player, and CR 109.5 fixes who "you" is when the ability resolves —
 * so the player is stored, not re-derived from the source's controller. A Siren
 * that changes hands after resolving does not redirect the creature it lured.
 */
export type TurnCombatRule =
  | {
      readonly rule: 'creaturesCantBeBlockedThisTurn';
      readonly sourceOid: ObjectId;
      readonly subject?: undefined;
    }
  | {
      readonly rule: 'cantBeBlockedThisTurn';
      /** The ability that imposed it; provenance, the way `ReplacementEffect` keeps one. */
      readonly sourceOid: ObjectId;
      /** The creature the rule constrains. */
      readonly subject: ObjectId;
    }
  | {
      /** CR 509.1b / Legion Loyalist: `subject` can't be blocked by creature tokens this turn. */
      readonly rule: 'cantBeBlockedByTokensThisTurn';
      readonly sourceOid: ObjectId;
      readonly subject: ObjectId;
    }
  | {
      /** CR 509.1b: `subject` can't be blocked by creatures with power <= `maxPower` this turn (Rhonas's Stalwart). */
      readonly rule: 'cantBeBlockedByMaxPowerThisTurn';
      readonly sourceOid: ObjectId;
      readonly subject: ObjectId;
      readonly maxPower: number;
    }
  | {
      readonly rule: 'cantBlockWithoutKeywordThisTurn';
      readonly sourceOid: ObjectId;
      readonly keyword: Keyword;
      readonly subject?: undefined;
    }
  | {
      readonly rule: 'attacksYouThisTurnIfAble';
      readonly sourceOid: ObjectId;
      readonly subject: ObjectId;
      /** The player the subject must attack; CR 109.5's "you", fixed at resolution. */
      readonly defender: PlayerId;
    }
  | {
      /** A CR 508.1d requirement that deliberately leaves the defender open. */
      readonly rule: 'attacksThisTurnIfAble';
      readonly sourceOid: ObjectId;
      readonly subject: ObjectId;
    }
  | {
      readonly rule: 'canAttackAsThoughNoDefender';
      readonly sourceOid: ObjectId;
      readonly subject: ObjectId;
    }
  | {
      /** A CR 508.1c restriction on one creature for the rest of the turn. */
      readonly rule: 'cantAttackThisTurn';
      readonly sourceOid: ObjectId;
      readonly subject: ObjectId;
    }
  | {
      /** A CR 509.1b restriction on one creature for the rest of the turn. */
      readonly rule: 'cantBlockThisTurn';
      readonly sourceOid: ObjectId;
      readonly subject: ObjectId;
    }
  | {
      /** CR 509.1c: all creatures able to block `subject` this turn do so (Roar of Challenge). */
      readonly rule: 'mustBeBlockedByAllThisTurn';
      readonly sourceOid: ObjectId;
      readonly subject: ObjectId;
    }
  | {
      /** A blocker-relative CR 509.1c requirement for one creature. */
      readonly rule: 'blocksThisTurnIfAble';
      readonly sourceOid: ObjectId;
      readonly subject: ObjectId;
    }
  | {
      readonly rule: 'blocksAttackerThisTurnIfAble';
      readonly sourceOid: ObjectId;
      readonly subject: ObjectId;
      readonly attacker: ObjectId;
    }
  | {
      /** CR 509.1b: `subject` can't block `attacker` for the rest of the turn. */
      readonly rule: 'cantBlockAttackerThisTurn';
      readonly sourceOid: ObjectId;
      readonly subject: ObjectId;
      readonly attacker: ObjectId;
    }
  | {
      /** CR 509.1a: each entry adds one to the creature's blocking capacity until cleanup. */
      readonly rule: 'canBlockAdditionalCreatureThisTurn';
      readonly sourceOid: ObjectId;
      readonly subject: ObjectId;
    }
  | {
      /** CR 509.1a: Give No Ground — creature can block any number of creatures this turn. */
      readonly rule: 'canBlockAnyNumberThisTurn';
      readonly sourceOid: ObjectId;
      readonly subject: ObjectId;
    }
  | {
      /** CR 509.1c: one-turn singular block requirement ("must be blocked this turn if able"). */
      readonly rule: 'mustBeBlockedThisTurnIfAble';
      readonly sourceOid: ObjectId;
      readonly subject: ObjectId;
    }
  | {
      /** CR 508.1d: all creatures controlled by `player` attack this turn if able. */
      readonly rule: 'creaturesAttackThisTurnIfAble';
      readonly player: PlayerId;
    };

/**
 * A player-relative rule installed by a resolving effect until cleanup.
 *
 * One discriminated list owns the duration and provenance while the casting,
 * countering, and targeting seams consume only their own members. Adding a new
 * turn rule therefore adds a union member instead of another GameState array.
 */
export type TurnPlayerRule =
  | {
      readonly rule: 'cantCastSpells';
      readonly sourceOid: ObjectId;
      /** The player who cannot begin casting. Fixed when the effect resolves. */
      readonly player: PlayerId;
    }
  | {
      readonly rule: 'spellsCantBeCounteredBySpellColors';
      readonly sourceOid: ObjectId;
      /** The controller whose spells receive the rule. */
      readonly player: PlayerId;
      readonly colors: readonly Color[];
    }
  | {
      readonly rule: 'creaturesCantBeTargetedBySpellColors';
      readonly sourceOid: ObjectId;
      /** The controller whose current creatures receive the rule. */
      readonly player: PlayerId;
      readonly colors: readonly Color[];
    }
  | {
      /**
       * CR 702.16j protection from one color on a player: sources of that color cannot target the
       * player or deal damage to them. Fixed when the grant resolves; cleared at cleanup.
       */
      readonly rule: 'playerProtectionFromColor';
      readonly sourceOid: ObjectId;
      readonly player: PlayerId;
      readonly color: Color;
    };

export type NextTurnCombatRule =
  | {
      readonly rule: 'creaturesAttackPlaneswalkerIfAble';
      readonly sourceOid: ObjectId;
      readonly planeswalker: ObjectId;
      readonly planeswalkerIncarnation: number;
      readonly player: PlayerId;
      readonly turn: number;
    }
  | {
      readonly rule: 'creatureAttacksPlaneswalkerIfAble';
      readonly sourceOid: ObjectId;
      readonly planeswalker: ObjectId;
      readonly planeswalkerIncarnation: number;
      readonly subject: ObjectId;
      readonly subjectIncarnation: number;
      readonly after: number;
    };

/**
 * The version of the `GameState` shape that a stored snapshot was written in.
 *
 * Bump it in the same commit that renames, removes, retypes or newly requires a
 * field of `GameState` or of anything it holds (an event payload kept in the
 * state, an object's characteristics, a continuous effect). Adding an optional
 * field that older snapshots simply lack needs no bump. Changing how the rules
 * play without changing the shape needs none either: a snapshot at an older
 * version is replayed from its seed and choices, and is kept only if that replay
 * lands on the same `stateFingerprint`. A forgotten bump is therefore the one
 * way a stale snapshot is read as current, so when in doubt, bump.
 */
export const STATE_SCHEMA_VERSION = 1;

export interface GameState {
  readonly objects: ObjectTable;
  readonly players: readonly [PlayerState, PlayerState];
  readonly battlefield: readonly ObjectId[];
  readonly exile: readonly ObjectId[];
  /** Last element is the top of the stack; resolution is LIFO. */
  readonly stack: readonly StackEntry[];
  /** Persistent command-zone emblems in creation order. */
  readonly emblems: readonly Emblem[];
  /** CR 613 continuous effects, in creation order; `layers.ts` orders them. */
  readonly continuous: readonly ContinuousEffect[];
  /** CR 601.2f cost reductions currently registered; `cost.ts` reads them. */
  readonly costModifiers: readonly RegisteredCostModifier[];
  /** CR 614/615 replacement and prevention effects; `replacement.ts` runs them. */
  readonly replacements: readonly ReplacementEffect[];
  /** CR 508/509 combat rules imposed for this turn only; `combat.ts` reads them. */
  readonly turnCombatRules: readonly TurnCombatRule[];
  /** Player-relative casting/countering/targeting rules lasting through this turn. */
  readonly turnPlayerRules: readonly TurnPlayerRule[];
  /** CR 701.29 rules lasting until the detaining controller's next turn. */
  readonly detentions: readonly DetentionRule[];
  /** Temporary source-linked retaliation rules, in resolution order. */
  readonly damageRetaliations: readonly DamageRetaliationRule[];
  readonly attackDebuffs: readonly AttackDebuffRule[];
  readonly turn: TurnState;
  readonly combat: CombatState;
  readonly rng: RngState;
  readonly nextId: number;
  /** Monotonic capability source for exact source-linked exile incarnations. */
  readonly nextLinkedExileId?: number;
  /** One-shot delayed zone changes, in creation order. */
  readonly delayedZoneChanges?: readonly DelayedZoneChange[];
  readonly tokenLinkedExiles?: readonly TokenLinkedExileReference[];
  /** One-shot delayed counter placements, in creation order. */
  readonly delayedCounterPlacements?: readonly DelayedCounterPlacement[];
  readonly delayedTokenDepartures?: readonly DelayedTokenDeparture[];
  /** One-shot next-spell copy triggers, all expiring at cleanup. */
  readonly delayedSpellCopies?: readonly DelayedSpellCopy[];
  /** CR 702.88a: one-shot delayed rebound triggers waiting for their controller's next upkeep. */
  readonly delayedRebounds?: readonly DelayedRebound[];
  /** CR 402.2: seats granted no maximum hand size for the rest of the game (e.g. Praetor's Counsel). */
  readonly noMaximumHandSizePlayers?: readonly PlayerId[];
  /** CR 614.6: permanent incarnations that exile instead of moving to any other zone on leaving the battlefield. */
  readonly exileIfLeavesBattlefield?: readonly { readonly oid: ObjectId; readonly incarnation: number }[];
  /** Last resolution's destroyed-permanent count for follow-up tokens (e.g. Phyrexian Rebirth). */
  readonly lastDestroyedCount?: number;
  /** CR 702.99a: exiled spell cards currently encoded onto battlefield creature incarnations. */
  readonly encodedCiphers?: readonly EncodedCipherLink[];
  /** CR 402.3 / Enter the Infinite: players with no maximum hand size until their next turn. */
  readonly noMaxHandSizeUntilNextTurn?: readonly PlayerId[];
  /** CR 603.7: one-shot delayed dies-this-turn triggers watching specific creature incarnations. */
  readonly delayedCreatureDeaths?: readonly DelayedCreatureDeath[];
  /** CR 603.7: one-shot delayed upkeep draws (slowtrips such as Pyknite, Portent). */
  readonly delayedUpkeepDraws?: readonly { readonly player: PlayerId; readonly count: number }[];
  /** CR 724.1: the seat that currently holds the monarch designation, absent until claimed. */
  readonly monarch?: PlayerId;
  /** CR 730.1: current day/night designation, absent when it is neither day nor night. */
  readonly dayNight?: 'day' | 'night';
  /** CR 702.131 / CR 725: players who hold the city's blessing for the rest of the game. */
  readonly citysBlessing?: readonly PlayerId[];
  /** CR 702.179 / CR 724: each player's current speed (0 = no speed, 1..4 = speed, 4 = max speed). */
  readonly speed?: readonly [number, number];
  /** CR 700.11: players who descended this turn (a permanent card put into their graveyard from anywhere). */
  readonly descendedThisTurn?: readonly PlayerId[];
  /** Gaea's Will: players who may play lands and cast spells from their graveyard this turn. */
  readonly playLandsAndCastSpellsFromGraveyardThisTurn?: readonly PlayerId[];
  /** Gaea's Will: players whose cards going to their graveyard from anywhere this turn are exiled instead. */
  readonly exileToGraveyardThisTurn?: readonly PlayerId[];
  /** Winding Canyons: players who may cast creature spells as though they had flash this turn. */
  readonly mayCastCreatureSpellsWithFlashThisTurn?: readonly PlayerId[];
  /** Archway of Innovation: players whose next spell cast this turn has improvise. */
  readonly nextSpellHasImproviseThisTurn?: readonly PlayerId[];
  /** Arcane Lighthouse / Detection Tower: players whose opponents' creatures lose hexproof (and shroud) this turn. */
  readonly suppressOpponentHexproofThisTurn?: readonly {
    readonly player: PlayerId;
    readonly shroudToo: boolean;
  }[];
  /** Undiscovered Paradise: battlefield land incarnations to return to owner's hand on controller's next untap step. */
  readonly returnToHandNextUntap?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
    readonly controller: PlayerId;
  }[];
  /** CR 701.52b (Ring tier 3): blocking creatures to be sacrificed by their controller at end of combat. */
  readonly ringTier3SacrificeAtEndOfCombat?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
  }[];
  /** Ba Sing Se (Earthbend): land incarnations that return to battlefield tapped when they die or are exiled. */
  readonly earthbendReturnOnLeave?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
  }[];
  /** Dalkovan Encampment: players with an active delayed attack trigger this turn creating two attacking Warriors. */
  readonly dalkovanAttackTriggerThisTurn?: readonly PlayerId[];
  /** Prahv, Spires of Order: permanent oids whose damage is prevented for the rest of this turn. */
  readonly preventAllDamageFromOidsThisTurn?: readonly ObjectId[];
  /** Minas Morgul: creatures with shadow counter that are also Wraiths. */
  readonly shadowCounterWraithOids?: readonly ObjectId[];
  /** The Black Gate: creatures that can't be blocked by creatures controlled by a specific player this turn. */
  readonly cantBeBlockedByPlayerThisTurn?: readonly {
    readonly oid: ObjectId;
    readonly player: PlayerId;
  }[];
  /** Brine Elemental: players who skip their next untap step. */
  readonly skipNextUntapStep?: readonly PlayerId[];
  /** Game-history spell names cast by each player (e.g. Approach of the Second Sun). */
  readonly spellNamesCastThisGame?: readonly (readonly string[])[];
  /** CR 615.1 / Gideon of the Trials +1: prevent all damage these source incarnations would deal until controller's next turn. */
  readonly preventAllDamageFromSourcesUntilNextTurn?: readonly {
    readonly sourceOid: ObjectId;
    readonly sourceIncarnation: number;
    readonly controller: PlayerId;
  }[];
  /** Blinding Beam: players whose creatures don't untap during their next untap step. */
  readonly creaturesSkipNextUntapStep?: readonly PlayerId[];
  /** Mistway Spy: players whose creatures' combat damage to players triggers investigate until EOT. */
  readonly combatDamageInvestigatesUntilEot?: readonly PlayerId[];
  /** Palace Jailer: exiled permanents that return to the battlefield when an opponent becomes the monarch. */
  readonly exiledUntilOpponentBecomesMonarch?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
    readonly controller: PlayerId;
  }[];
  /** CR 603.7: one-shot delayed end-step return-transformed triggers (e.g. Loyal Cathar). */
  readonly delayedEndStepReturnsTransformed?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
    readonly controller: PlayerId;
  }[];
  /** Delayed colorless mana queued for a player's next main phase (Scattering Stroke). */
  readonly delayedMainPhaseColorlessMana?: readonly {
    readonly player: PlayerId;
    readonly amount: number;
  }[];
  readonly nextTurnCombatRules?: readonly NextTurnCombatRule[];
  readonly lockedActivatedAbilitiesUntilNextTurn?: readonly {
    readonly oid: ObjectId;
    readonly expiresOnPlayer: PlayerId;
  }[];
  readonly cantCastNoncreatureUntilNextTurn?: readonly {
    readonly player: PlayerId;
    readonly expiresOnPlayer: PlayerId;
  }[];
  /** Elspeth Conquers Death (II): generic spell tax on noncreature spells until caster's next turn. */
  readonly noncreatureSpellTaxes?: readonly {
    readonly player: PlayerId;
    readonly amount: number;
    readonly expiresOnPlayer: PlayerId;
  }[];
  /** Tibalt, Cosmic Impostor emblem owners (emblems persist across zone changes). */
  readonly tibaltEmblemPlayers?: readonly PlayerId[];
  /** Archangel Avacyn: permanents scheduled to transform at the beginning of the next upkeep. */
  readonly delayedTransformsAtNextUpkeep?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
  }[];
  /** Arcane Artisan: tokens created by each source incarnation for delayed end-step exile. */
  readonly artisanCreatedTokens?: readonly {
    readonly sourceOid: ObjectId;
    readonly sourceIncarnation: number;
    readonly tokenOid: ObjectId;
    readonly tokenIncarnation: number;
  }[];
  readonly opponentsUntapAtMostTwoEmblems?: readonly PlayerId[];
  readonly animateArtifactCombatEmblems?: readonly PlayerId[];
  /** CR 615.1: prevent all damage dealt to and by a target permanent until controller's next turn (Kiora +1). */
  readonly untilNextTurnDamagePrevention?: readonly {
    readonly targetOid: ObjectId;
    readonly targetIncarnation: number;
    readonly untilTurnOf: PlayerId;
    readonly createdTurn: number;
  }[];
  /** CR 114: emblems that create a creature token at beginning of controller's end step (Kiora -5). */
  readonly endStepTokenEmblems?: readonly {
    readonly controller: PlayerId;
    readonly token: Pareto28aTokenSpec;
  }[];
  /** CR 114 / 615: emblems preventing all but 1 damage to owner or planeswalkers they control (Ajani Steadfast -7). */
  readonly preventAllButOneEmblems?: readonly PlayerId[];
  /** CR 114: emblems pumping creatures attacking the emblem's owner and granting trample until EOT (Garruk -8). */
  readonly attackedPumpTrampleEmblems?: readonly {
    readonly owner: PlayerId;
    readonly power: number;
    readonly toughness: number;
  }[];
  /** CR 603.7: delayed end-step trigger to destroy all permanents (Bearer of the Heavens). */
  readonly delayedDestroyAllPermanentsAtNextEndStep?: boolean;
  readonly sorceryFlashUntilNextTurn?: readonly PlayerId[];
  /** CR 614.10: seats scheduled to skip their next turn (e.g. Magosi, the Waterveil). */
  readonly skipNextTurn?: readonly PlayerId[];
  /** CR 718: pending "control target player during their next turn" queues. */
  readonly pendingTurnControl?: readonly { readonly target: PlayerId; readonly controller: PlayerId }[];
  /** CR 718: active turn takeover for the current turn, cleared at turn end. */
  readonly activeTurnController?: { readonly target: PlayerId; readonly controller: PlayerId };
  /** Extra turns inserted after the current turn, plus the ordinary player that resumes afterward. */
  readonly extraTurnSequence?: {
    readonly queue: readonly PlayerId[];
    readonly resume: PlayerId;
  };
  /** Delayed end-step returns of Auras attached to their returned creature incarnations (Gift of Immortality). */
  readonly delayedReturnAuraAtEndStep?: readonly {
    readonly auraOid: ObjectId;
    readonly auraIncarnation: number;
    readonly creatureOid: ObjectId;
    readonly creatureIncarnation: number;
    readonly turn: number;
  }[];
  readonly result: GameResult | null;
  /** The turn's current run of forced decisions; `mandatory-loop.ts` owns it. */
  readonly forcedRun?: ForcedRun;
  readonly config: GameConfig;
  readonly momir?: {
    readonly pool: readonly Card[];
    readonly lastActivationTurn?: number;
    readonly jhoiraPool?: readonly Card[];
    readonly jhoiraLastActivationTurn?: number;
    readonly stonehewerPool?: readonly Card[];
  };
  readonly commander?: {
    readonly cards: readonly [ObjectId, ObjectId];
    readonly casts: readonly [number, number];
    /** Indexed by damaged seat, then commander owner. */
    readonly damage: readonly [readonly [number, number], readonly [number, number]];
    readonly returns: readonly ObjectId[];
    /** CR 903.4 pre-game color identity per seat; public even when a commander is in a hidden zone. */
    readonly colorIdentities?: readonly [readonly Color[], readonly Color[]];
    readonly redirect?: {
      readonly oid: ObjectId;
      readonly action: Action;
      readonly answers: readonly boolean[];
    };
  };
  /**
   * Players who have not finished card-authored pregame actions, in the order
   * they act. Present only between the final keep and turn 1, then removed so
   * ordinary gameplay state keeps no dead phase marker.
   */
  readonly openingHandActionPlayers?: readonly PlayerId[];
  /** Pending pregame reveal effects (e.g. Chancellor cycle). */
  readonly openingHandEffects?: readonly {
    readonly controller: PlayerId;
    readonly effect: Extract<CardOpeningHandAction, { readonly kind: 'revealForOpeningEffect' }>['effect'];
  }[];
  /** Present only while a resolution is stopped on CR 701.18. */
  readonly pendingScry?: PendingScry;
  /** Present only while one resolving mana ability still owes color choices. */
  readonly pendingManaCombination?: PendingManaCombination;
  /** Present while an ordinary stack-using mana effect awaits its resolution-time color. */
  readonly pendingManaColorChoice?: PendingManaColorChoice;
  readonly pendingTapOrUntap?: PendingTapOrUntap;
  readonly pendingResolutionChoice?: PendingResolutionChoice;
  readonly pendingCounterKindAdjustment?: PendingCounterKindAdjustment;
  readonly pendingPayEnergy?: PendingPayEnergy;
  readonly pendingPayXReveal?: PendingPayXReveal;
  readonly pendingLinkedExileCreature?: PendingLinkedExileCreature;
  readonly pendingProtectionColorChoice?: PendingProtectionColorChoice;
  readonly pendingBasicLandTypeChoice?: PendingBasicLandTypeChoice;
  readonly pendingGrantKeywordChoice?: PendingGrantKeywordChoice;
  readonly pendingDredge?: PendingDredge;
  readonly pendingDamageSourceChoice?: PendingDamageSourceChoice;
  /** Present only for one of the bounded top-library decisions. */
  readonly pendingTopLibrary?: PendingTopLibrary;
  /** Present only while a resolution is stopped on CR 701.19. */
  readonly pendingSearch?: PendingSearch;
  /** Present only while a resolution is stopped on CR 701.8. */
  readonly pendingHandDiscard?: PendingHandDiscard;
  /** Present while a linked revealed-hand choice awaits its one answer. */
  readonly pendingRevealedHandChoice?: PendingRevealedHandChoice;
  /**
   * Present only while a resolution is stopped on a `chooseFromGraveyard`.
   *
   * The one pending record with no arm in `visibility.ts`, because a graveyard
   * is a public zone and there is nothing in it to conceal; the record's own
   * docblock carries the argument.
   */
  readonly pendingGraveyardChoice?: PendingGraveyardChoice;
  /** Public controlled-permanent candidates for a resolving battlefield choice. */
  readonly pendingBattlefieldChoice?: PendingBattlefieldChoice;
  /** The soulbond pairing a resolving ability is waiting on. */
  readonly pendingSoulbondPair?: PendingSoulbondPair;
  readonly pendingPermanentToKeep?: PendingPermanentToKeep;
  readonly pendingPermanentPiles?: PendingPermanentPiles;
  /** Present while CR 701.30 waits for one controlled creature token to copy. */
  readonly pendingPopulate?: PendingPopulate;
  /**
   * Present only while a resolution is stopped on CR 701.17's edict.
   *
   * Another record with no arm in `visibility.ts`, for the docblock's stated
   * reason: the battlefield is as public as the graveyard, so there is
   * nothing here to conceal from the non-asked seat either.
   */
  readonly pendingPermanentSacrifice?: PendingPermanentSacrifice;
  readonly pendingOptionalSacrifice?: PendingOptionalSacrifice;
  /** Public battlefield candidates for a resolving non-targeted group untap. */
  readonly pendingPermanentUntap?: PendingPermanentUntap;
  readonly pendingProliferate?: PendingProliferate;
  /** CR 614.10a: count of skipped upcoming combat phases per player. */
  readonly skipNextCombatPhases?: Partial<Record<PlayerId, number>>;
  /** CR 603.7: delayed end-of-combat self-sacrifices keyed by source incarnation. */
  readonly delayedEndOfCombatSacrifices?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
    readonly exileReturnTransformed?: true;
    readonly controller?: PlayerId;
  }[];
  /** CR 508.4 / 603.7: return exiled permanent tapped and attacking at controller's next declare attackers step (Meandering Towershell). */
  readonly delayedAttackReturns?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
    readonly controller: PlayerId;
    readonly afterTurn: number;
  }[];
  /** CR 603.7: exile permanent at the beginning of controller's next end step (Kheru Lich Lord). */
  readonly delayedEndOfTurnExiles?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
    readonly controller: PlayerId;
  }[];
  /** CR 603.7: turn-scoped watches drawing cards when the watched incarnation deals combat damage. */
  readonly delayedCombatDamageDrawWatches?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
    readonly controller: PlayerId;
  }[];
  /** CR 603.7: turn-scoped watches looting once per player dealt combat damage by one or more creatures you control. */
  readonly delayedCombatDamageLootWatches?: readonly {
    readonly controller: PlayerId;
  }[];
  /** CR 603.7: delayed end-of-turn return-to-hand triggers for cards in graveyards (HOU Gods) or permanents (Nahiri/Ilharg). */
  readonly delayedReturnToHandAtEndStep?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
    readonly fromBattlefield?: true;
  }[];
  /** CR 603.7: delayed end-of-turn return from exile to battlefield under owner's control (Vizier of Deferment). */
  readonly delayedReturnFromExileAtEndStep?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
  }[];
  /** CR 603.7: delayed end-of-turn sacrifice triggers (Hazoret's Favor). */
  readonly delayedSacrificeAtEndStep?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
    readonly controller: PlayerId;
  }[];
  /** CR 603.7: delayed end-of-combat destruction of all Equipment attached to watched creatures (Corrosive Ooze). */
  readonly delayedEndOfCombatDestroyAttachedEquipment?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
  }[];
  /** CR 603.7: delayed upkeep return to battlefield tapped under owner's control (Phytotitan). */
  readonly delayedReturnToBattlefieldTappedAtUpkeep?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
    readonly owner: PlayerId;
  }[];
  /** CR 603.7: delayed game-loss triggers (Glorious End, Pact cycle). */
  readonly delayedLoseGameRules?: readonly {
    readonly player: PlayerId;
    readonly timing: 'yourNextEndStep' | 'yourNextUpkeep';
    readonly createdTurn: number;
    readonly unlessPay?: ManaCost;
  }[];
  /** Exiled cards playable/castable until end of turn (Oracle's Vault, Hazoret's Undying Fury). */
  readonly exilePlayableUntilEndOfTurn?: readonly {
    readonly oid: ObjectId;
    readonly controller: PlayerId;
    readonly withoutPayingManaCost?: true;
    readonly maxManaValue?: number;
    readonly nonlandOnly?: true;
  }[];
  /** Named cards opponents can't cast until the controller's next turn (Comply). */
  readonly cantCastCardNamesUntilNextTurn?: readonly {
    readonly cardName: string;
    readonly opponent: PlayerId;
    readonly untilTurnOf: PlayerId;
    readonly createdTurn: number;
  }[];
  /** CR 718: queued turn-control grants awaiting the target player's next turn. */
  readonly pendingTurnControls?: readonly {
    readonly target: PlayerId;
    readonly controller: PlayerId;
    readonly extraTurnAfter?: true;
  }[];
  /** CR 718: active turn-control override during the controlled player's turn. */
  readonly activeTurnControl?: {
    readonly controlledPlayer: PlayerId;
    readonly controller: PlayerId;
  };
  /** Delayed end-step returns of exiled cards to the battlefield (Glimmerpoint Stag, Argent Sphinx). */
  readonly delayedEndStepReturns?: readonly {
    readonly oid: ObjectId;
    readonly linkId: number;
    readonly controller: PlayerId;
  }[];
  /** Delayed end-step returns of cards from a graveyard to the battlefield (Marchesa, Avacyn). */
  readonly delayedEndStepGraveyardReturns?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
    readonly controller: PlayerId;
  }[];
  /** Delayed end-step exiles of token copies (Mimic Vat). */
  readonly delayedEndStepExiles?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
  }[];
  /** Delayed exile at the beginning of `controller`'s next end step (Stone Idol Trap). */
  readonly delayedExileAtYourNextEndStep?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
    readonly controller: PlayerId;
  }[];
  /** Delayed sacrifice at the beginning of `controller`'s next end step unless {W}{U}{B}{R}{G} is paid (Ashling, the Limitless). */
  readonly delayedSacrificeUnlessWubrgAtEndStep?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
    readonly controller: PlayerId;
  }[];
  /** CR 702.16j / CR 119.8 / Teferi's Protection: players whose life total can't change and who have protection from everything until their next turn. */
  readonly teferisProtectionUntilNextTurn?: readonly PlayerId[];
  /** CR 702.26: permanents phased out until their controller's next untap step. */
  readonly phasedOutPermanents?: readonly {
    readonly oid: ObjectId;
    readonly controller: PlayerId;
  }[];
  /** Ugin, the Ineffable: return exiled card to hand when its linked Spirit token leaves the battlefield. */
  readonly delayedReturnExiledCardOnTokenLeave?: readonly {
    readonly tokenOid: ObjectId;
    readonly tokenIncarnation: number;
    readonly exiledOid: ObjectId;
    readonly exiledIncarnation: number;
    readonly controller: PlayerId;
  }[];
  /** Players who have cast at least one spell this game (Once Upon a Time). */
  readonly playersWhoCastSpellThisGame?: readonly PlayerId[];
  /** Delayed end-step counters on permanents (Foe-Razer Regent). */
  readonly delayedEndStepCounters?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
    readonly counter: CounterKind;
    readonly count: number;
  }[];
  /** CR 122.1: Experience counters owned by each player (Meren of Clan Nel Toth, etc.). */
  readonly experienceCounters?: readonly [number, number];
  /** Untap locks that hold while a source incarnation remains tapped on the battlefield (Rust Tick). */
  readonly tappedSourceUntapHolds?: readonly {
    readonly oid: ObjectId;
    readonly incarnation: number;
    readonly sourceOid: ObjectId;
    readonly sourceIncarnation: number;
  }[];
  /** CR 601.3b / Teferi, Time Raveler: players who may cast sorcery spells as though they had flash until their next turn. */
  readonly castSorceriesAsThoughFlashUntilNextTurn?: readonly {
    readonly player: PlayerId;
    readonly expiresOnPlayer: PlayerId;
  }[];
  /** CR 114 / Liliana, the Last Hope: emblems creating 2/2 Zombies at end step. */
  readonly endStepZombieEmblems?: readonly {
    readonly player: PlayerId;
    readonly baseCount: number;
  }[];
  /** CR 101.2 / Screaming Nemesis: players who can't gain life for the rest of the game. */
  readonly cantGainLifePlayersForGame?: readonly PlayerId[];
  /** CR 603.7 / Memory Jar: exiled hands returning at the beginning of the next end step. */
  readonly memoryJarEndStepReturns?: readonly {
    readonly player: PlayerId;
    readonly oids: readonly ObjectId[];
  }[];
  /** CR 114 / Tezzeret, Cruel Captain: emblems animating an artifact at beginning of combat. */
  readonly tezzeretCombatRobotEmblems?: readonly PlayerId[];
  /** CR 114 / Dack Fayden: emblems gaining control of permanents targeted by your spells. */
  readonly spellTargetStealEmblems?: readonly PlayerId[];
  /** CR 114 / Lolth, Spider Queen: emblems setting an opponent's combat-damage turn life-loss floor. */
  readonly combatDamageLifeFloorEmblems?: readonly {
    readonly player: PlayerId;
    readonly floor: number;
  }[];
  /** Present only while a copy-as-entry replacement awaits its choice. */
  readonly pendingEntryCopy?: PendingEntryCopy;
  /** Present only while an as-entry replacement chooses a controlled permanent. */
  readonly pendingEntryCounterChoice?: PendingEntryCounterChoice;
  /** Present while a non-spell Aura chooses one legal, non-targeted host. */
  readonly pendingEntryAuraChoice?: PendingEntryAuraChoice;
  /** Present before a creature with bounded characteristic modes enters. */
  readonly pendingEntryCharacteristicsChoice?: PendingEntryCharacteristicsChoice;
  /** Present before an optional as-entry counter replacement is answered. */
  readonly pendingEntryOptionalCounterChoice?: PendingEntryOptionalCounterChoice;
  readonly pendingTriggerOrder?: PendingTriggerOrder;
  /** Present before a pay-life-or-enter-tapped replacement is answered. */
  readonly pendingEntryPayLifeChoice?: PendingEntryPayLifeChoice;
  /** Present before a reveal-subtype-or-enter-tapped replacement is answered (Secluded Glen). */
  readonly pendingEntryRevealSubtypeChoice?: {
    readonly player: PlayerId;
    readonly entry: PendingBattlefieldEntry;
    readonly subtype: string;
  };
  /** Present while an optional draw-then-discard resolution awaits a yes/no choice (Force Away). */
  readonly pendingMayLoot?: PendingResolutionContinuation & { readonly player: PlayerId };
  readonly pendingEntryLandSacrificeChoice?: PendingEntryLandSacrificeChoice;
  /** Present while a permanent chooses a player before entering. */
  readonly pendingEntryPlayerChoice?: PendingEntryPlayerChoice;
  readonly pendingEntryCreatureTypeChoice?: PendingEntryPlayerChoice;
  readonly pendingEntryBasicLandTypeChoice?: PendingEntryPlayerChoice;
  /** Present while a permanent chooses a card name before entering. */
  readonly pendingEntryCardNameChoice?: PendingEntryCardNameChoice;
  readonly pendingEntryColorsChoice?: PendingEntryColorsChoice;
  /** Present while one simultaneous public-zone cohort banks all as-entry choices. */
  readonly pendingBattlefieldEntryBatch?: PendingBattlefieldEntryBatch;
  /** Present while a resolving stack-copy or retarget effect asks for targets. */
  readonly pendingSpellTargets?: PendingSpellTargets;
  /** Public staged targeting state for a plural spell or trigger. */
  readonly pendingPluralTargets?: PendingPluralTargets;
  /** Present while a revealed nonland awaits its complete free-cast declaration. */
  readonly pendingFreeCast?: PendingFreeCast;
  /** Miracle cards awaiting their owner's reveal answer, first question first. */
  readonly pendingMiracles?: readonly PendingMiracle[];
  /** Present only while a resolving effect is collecting APNAP card names. */
  readonly pendingCardNameChoice?: PendingCardNameChoice;
  /** Present after a nonland name is chosen while matching cross-zone cards are selected. */
  readonly pendingNamedZoneExile?: PendingNamedZoneExile;
  /** Present while simultaneous source damage awaits a CR 615.7 allocation. */
  readonly pendingDamagePrevention?: PendingDamagePrevention;
  /** Triggered abilities retained across an in-resolution scry stop. */
  readonly deferredTriggers?: readonly PendingTrigger[];
  /**
   * The cards already named toward the set-selection this position is stopped
   * on — the cleanup discard at CR 514.1, the London mulligan's bottoming at CR
   * 103.4, or a resolution stopped on CR 701.8 — while that selection is being
   * answered one card at a time (`legal.ts`'s `discardDecision`,
   * `mulliganDecision` and `handDiscardDecision`, `mtg-cs8t` steps 1 and 2).
   *
   * One field for all three because a position is stopped on at most one of
   * them: `turn.awaiting` says which, and it is `'discard'`, `'mulligan'` or
   * `'handDiscard'` and never two at once. The one that names cards in a hand
   * its chooser does not own is `'handDiscard'` under a `chooseDiscard`, and it
   * is the reason the concealment note at the end of this docblock is about the
   * seat being asked rather than about the hand's owner.
   *
   * The cards are held here rather than moved as they are named, because a
   * card moved a question early would stop being in the hand its own selection
   * is chosen from — the same reason CR 508.1f's tapping waits for the whole
   * attack (`reduce.ts`'s `onDeclareAttackers`).
   *
   * The list is in increasing hand order, which is what makes one path of
   * answers reach each selection: "the cards after the last one chosen" is the
   * step's option list, so the k! spellings of one set collapse to one route and
   * a recorded integer names a move rather than a route.
   *
   * Present only between the first answer and the last. Every other position
   * drops the field, so `stateFingerprint` (`fork.ts`) hashes exactly what it
   * hashed before, and `visibility.ts` conceals it from the seat not being
   * asked, because it names cards in a hand that seat may not identify.
   */
  readonly pendingSelection?: readonly ObjectId[];
}

/** A copy-as-entry replacement banked before the zone change occurs. */
export interface PendingEntryCopy {
  readonly player: PlayerId;
  readonly oid: ObjectId;
  readonly controller: PlayerId;
  readonly tapped: boolean;
  readonly creatures: readonly ObjectId[];
}

/** A counter placement banked before the entering permanent changes zones. */
export interface PendingEntryCounterChoice {
  readonly player: PlayerId;
  readonly oid: ObjectId;
  readonly controller: PlayerId;
  readonly tapped: boolean;
  readonly permanents: readonly ObjectId[];
  /** Copiable values selected by an earlier copy-as-entry replacement. */
  readonly copiedCard: Card | null;
}

/** A mandatory CR 303.4f host choice made before the Aura changes zones. */
export interface PendingEntryAuraChoice {
  readonly player: PlayerId;
  /** The entire paused entry, so a non-batch choice resumes without losing prior choices or X. */
  readonly entry: PendingBattlefieldEntry;
  readonly permanents: readonly ObjectId[];
}

/** A complete copiable characteristic choice banked before the zone change. */
export interface PendingEntryCharacteristicsChoice {
  readonly player: PlayerId;
  readonly oid: ObjectId;
  readonly controller: PlayerId;
  readonly tapped: boolean;
  readonly modes: readonly EntryCharacteristicMode[];
  /** Copiable values selected by an earlier copy-as-entry replacement. */
  readonly copiedCard: Card | null;
}

/** An optional counter replacement chosen before the permanent changes zones. */
export interface PendingEntryOptionalCounterChoice {
  readonly player: PlayerId;
  /** The whole paused entry, including earlier copy or characteristic choices. */
  readonly entry: PendingBattlefieldEntry;
  readonly counter: EntryCounterKind;
  readonly count: number;
  /** CR 702.104a: true when an opponent is choosing whether to pay tribute. */
  readonly tribute?: true;
}

/** A land entry replacement waiting for its controller's bounded life-payment answer. */
export interface PendingEntryPayLifeChoice {
  readonly player: PlayerId;
  /** The whole paused entry, including earlier copy or characteristic choices. */
  readonly entry: PendingBattlefieldEntry;
  readonly life: number;
  /** CR 614.1c: true when another effect already forces this permanent to enter tapped. */
  readonly forcedTapped?: true;
}

export interface PendingEntryLandSacrificeChoice {
  readonly player: PlayerId;
  readonly entry: PendingBattlefieldEntry;
}

/** A mandatory player choice banked before the permanent changes zones. */
export interface PendingEntryPlayerChoice {
  readonly player: PlayerId;
  readonly oid: ObjectId;
  readonly controller: PlayerId;
  readonly tapped: boolean;
  readonly copiedCard: Card | null;
  readonly auraHost?: ObjectId | null;
  readonly opponentOnly?: true;
}

/** A mandatory card-name choice banked before the permanent changes zones. */
export interface PendingEntryCardNameChoice {
  readonly player: PlayerId;
  readonly oid: ObjectId;
  readonly controller: PlayerId;
  readonly tapped: boolean;
  readonly copiedCard: Card | null;
  readonly auraHost?: ObjectId | null;
}

/** A mandatory exactly-two-color choice banked before the permanent changes zones. */
export interface PendingEntryColorsChoice {
  readonly player: PlayerId;
  readonly oid: ObjectId;
  readonly controller: PlayerId;
  readonly tapped: boolean;
  readonly copiedCard: Card | null;
  readonly auraHost?: ObjectId | null;
  readonly pairs?: readonly (readonly [Color, Color])[];
}

/** One permanent whose as-entry choices are ready to commit with its cohort. */
export interface PendingBattlefieldEntry {
  readonly oid: ObjectId;
  readonly controller: PlayerId;
  readonly tapped: boolean;
  readonly chosenX: number;
  readonly modalLandFace?: LandCard;
  /** Present, including `null`, once a copy-as-entry choice has been answered. */
  readonly copiedCard?: Card | null;
  readonly counterPermanent?: ObjectId;
  readonly chosenPlayer?: PlayerId;
  readonly chosenCardName?: string;
  readonly chosenCreatureType?: string;
  readonly chosenCardType?: Card['kind'];
  readonly convokedByOids?: readonly ObjectId[];
  readonly delvedInstantSorceryCount?: number;
  readonly sacrificeAtNextCleanup?: true;
  /** Permanent fixed by this battlefield incarnation's as-enters choice (e.g. Dauntless Bodyguard). */
  readonly chosenPermanentOid?: ObjectId;
  readonly chosenPermanentIncarnation?: number;
  readonly lastKnownChosenPermanentOid?: ObjectId;
  readonly lastKnownChosenPermanentIncarnation?: number;
  /** Noncopiable parity fixed by this battlefield incarnation's as-enters choice (Ashling's Prerogative). */
  readonly chosenParity?: 'odd' | 'even';
  /** Noncopiable Siege mode fixed as this permanent entered (Fate Reforged Siege cycle). */
  readonly chosenSiegeMode?: 'Khans' | 'Dragons';
  readonly chosenBasicLandType?: BasicLandType;
  readonly chosenColors?: readonly Color[];
  readonly characteristicsMode?: EntryCharacteristicMode;
  /** Present, including null, once an optional entry-counter choice is answered. */
  readonly optionalCounter?: { readonly counter: EntryCounterKind; readonly count: number } | null;
  /** CR 702.104: present once an opponent has decided whether to pay tribute on entry. */
  readonly tributePaid?: boolean;
  readonly tributeCounters?: number;
  /** Present once a pay-life-or-enter-tapped replacement has been answered. */
  readonly paidEntryLife?: boolean;
  /** Present once a reveal-subtype-or-enter-tapped replacement has been answered. */
  readonly revealedEntryCard?: boolean;
  /** CR 702.82a: present once Devour entry sacrifices have been chosen. */
  readonly devouredCount?: number;
  readonly devouredSubtypes?: readonly (readonly string[])[];
  readonly paidEntryLands?: boolean;
  /** Undefined for non-Auras, null when CR 303.4g leaves an Aura in its old zone. */
  readonly auraHost?: ObjectId | null;
}

/** One controller's CR 613.7m relative timestamp order, collected earliest first. */
export interface PendingEntryTimestampGroup {
  readonly player: PlayerId;
  readonly chosen: readonly ObjectId[];
  readonly remaining: readonly ObjectId[];
}

/** Shared pre-event context and banked choices for simultaneous battlefield entry. */
export interface PendingBattlefieldEntryBatch {
  /** Battlefield membership before any member of this event enters. */
  readonly baselineBattlefield: readonly ObjectId[];
  /** Continuous records that existed before any member of this event entered. */
  readonly baselineContinuousIds: readonly string[];
  /** Replacement records that existed before any member of this event entered. */
  readonly baselineReplacementIds: readonly string[];
  /** Every physical card in this event. */
  readonly cohort: readonly ObjectId[];
  readonly prepared: readonly PendingBattlefieldEntry[];
  readonly remaining: readonly PendingBattlefieldEntry[];
  /** APNAP groups appear after all other as-entry choices have been banked. */
  readonly timestampGroups?: readonly PendingEntryTimestampGroup[];
  /** The resolving spell or ability tail that resumes after the batch commits. */
  readonly resolution?: PendingResolutionContinuation;
}

/**
 * CR 708.2a: the synthetic characteristics of a face-down creature spell or
 * permanent (2/2, colorless, no name, no subtypes, no abilities, no mana cost).
 */
export const FACE_DOWN_CREATURE_CARD: CreatureCard = {
  id: 'face-down-creature',
  name: '',
  kind: 'creature',
  artifact: false,
  manaCost: ZERO_MANA_COST,
  colors: [],
  supertypes: [],
  subtypes: [],
  power: 2,
  toughness: 2,
  keywords: [],
  abilities: [],
  effects: [],
  costReduction: null,
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 0 },
};

/** CR 702.168 / CR 708.2a: synthetic 2/2 colorless face-down creature with ward {2} (Disguise). */
export const FACE_DOWN_DISGUISED_CREATURE_CARD: CreatureCard = {
  ...FACE_DOWN_CREATURE_CARD,
  id: 'face-down-disguised-creature',
  keywordAbilities: [{ kind: 'ward', mana: { ...ZERO_MANA_COST, generic: 2 } }],
};

/** CR 702.131 / CR 725: true if `player` has the city's blessing for the rest of the game. */
export function hasCitysBlessing(state: GameState, player: PlayerId): boolean {
  return state.citysBlessing?.includes(player) === true;
}

/** The card values this battlefield incarnation currently copies. */
export function copiableCardOf(object: GameObject): Card {
  if (object.faceDown === true) {
    return object.faceDownWard === true ? FACE_DOWN_DISGUISED_CREATURE_CARD : FACE_DOWN_CREATURE_CARD;
  }
  if (object.zone === 'battlefield' && isSplitRoom(object.card) && object.copiableCard === undefined) {
    const [leftUnlocked, rightUnlocked] = object.unlockedDoors ?? [false, false];
    const leftFace = splitRoomFaceOf(object.card, 0)!;
    const rightFace = splitRoomFaceOf(object.card, 1)!;
    const { splitRoom: _splitRoom, ...shell } = object.card;
    const abilities = [
      ...(leftUnlocked ? leftFace.abilities : []),
      ...(rightUnlocked ? rightFace.abilities : []),
    ];
    const colors = sortColors([
      ...new Set([...(leftUnlocked ? leftFace.colors : []), ...(rightUnlocked ? rightFace.colors : [])]),
    ]);
    const manaCost =
      leftUnlocked && rightUnlocked
        ? object.card.manaCost
        : leftUnlocked
          ? leftFace.manaCost
          : rightUnlocked
            ? rightFace.manaCost
            : ZERO_MANA_COST;
    const name =
      leftUnlocked && rightUnlocked
        ? object.card.name
        : leftUnlocked
          ? leftFace.name
          : rightUnlocked
            ? rightFace.name
            : '';
    return { ...shell, name, colors, manaCost, abilities };
  }
  return object.copiableCard ?? object.faceCard ?? object.card;
}

/** The card an already-created ability or trigger still refers to after departure. */
export function lastKnownCopiableCardOf(object: GameObject): Card {
  return object.zone === 'battlefield'
    ? copiableCardOf(object)
    : (object.lastKnownCopiableCard ?? object.card);
}

/**
 * The seats in APNAP order: the active player, then everyone else.
 *
 * CR 101.4's order, and the one an effect that says "each player" has to walk.
 * The slice is two-player, so this is a pair, and it is derived from
 * `state.turn.active` rather than from seat order for the reason replay needs:
 * "each player draws a card" on turn three and on turn four deal different
 * cards, and a kernel that walked seat 0 first would deal the same ones.
 *
 * Here rather than beside its callers because there are two of them in
 * different files — the trigger stack (CR 603.3b) and the effect table's player
 * sweeps — and a second derivation of turn order is a second chance for the two
 * to disagree about who acts first.
 */
export function apnapOrder(state: GameState): readonly PlayerId[] {
  const active = state.turn.active;
  return [active, ...PLAYER_IDS.filter((player) => player !== active)];
}

export function isGameOver(state: GameState): boolean {
  return state.result !== null;
}
