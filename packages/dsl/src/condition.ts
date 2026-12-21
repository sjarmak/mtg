/**
 * A predicate over game state: the question a conditional continuous effect
 * asks before it applies.
 *
 * Magic prints three shapes of "sometimes" that DSL v1 has had no data for:
 * intervening-if (CR 603.4, "When/Whenever/At, if [condition], [effect]"),
 * "as long as" conditional continuous effects (CR 611.2c: an effect that is
 * inactive until its condition holds and stops the moment a check finds it
 * false again), and threshold/delirium-style checks, which are "as long as"
 * conditions whose predicate counts something on the board. All three are the
 * same missing shape — a value that answers a yes/no question about
 * `GameState` — and none of it existed anywhere in the effect, trigger or
 * static data model before this file.
 *
 * ## Why this is data and not a closure
 *
 * The same reason `Amount` is (`amount.ts`): a card lives in `GameState`
 * through `structuredClone`, through `stateFingerprint`'s JSON
 * canonicalization, and eventually across a worker boundary. A function in any
 * of those breaks all three. So a `Condition` is a record naming *what to
 * check*, and the kernel evaluates it against the live state at the moment the
 * question is asked — exactly the split `ObjectFilter` and `Amount` already
 * draw between "what the card says" and "what answers it".
 *
 * ## Why `controlsSubtype` was the first member
 *
 * `controlsSubtype` is the threshold shape: "you control N or more permanents
 * of a named subtype" is a tribal lord's condition and a delirium-style count
 * read off one axis instead of four card-type buckets, so it is the one
 * threshold predicate a card in this corpus needs first. The near-miss this
 * closes is named in `ability-shape.ts`: a self-scoped static was refused a
 * subtype narrowing specifically "because that would be a conditional static
 * and DSL v1 has none" — that sentence is no longer true of the data model,
 * though `checkStaticSubtype` still refuses the narrowing for the reason
 * stated there, which is about `self` being one permanent and not about
 * conditions being unavailable.
 *
 * ## Why `anyCreatureHasCounter` is the second (`mtg-jp23`)
 *
 * A reviewed common in the flagship set wants "gets +1/+1 as long as
 * any creature has a gloom counter on it" — a board-wide presence check, not
 * `controlsSubtype`'s threshold: it asks whether a kind of counter exists
 * anywhere on the battlefield, not how many permanents carry one. Three
 * narrower shapes were scoped out rather than shipped speculatively:
 *
 *  - **A creature *you control*.** The printed card asks about the whole
 *    board, and a `controller`-scoped variant would misdescribe it; nothing
 *    in this corpus needs the narrower reading yet, and adding an unused
 *    field is exactly the speculative branch `ComputedAmountSchema` and the
 *    module's own restraint below both argue against.
 *  - **Any *permanent*, not just a creature.** A gloom counter is defined
 *    (`counters.ts`) as a `-1/-1` part; a noncreature carrying one is not a
 *    state this vocabulary's counter-granting effects can produce, so
 *    widening past "creature" would accept a condition no printed effect can
 *    ever make true. `withCounter` on `TargetRestriction` (`targets.ts`) has
 *    the identical shape decision for the same reason.
 *  - **A count above one ("two or more creatures have…").** The printed card
 *    says "any creature", which is presence, not a floor; `atLeast`-shaped
 *    counting belongs to `controlsSubtype`'s family and reusing it here would
 *    print a condition the card does not say.
 *
 * ## Why `opponentGraveyardAtLeast` is the third (`mtg-nhyv.28`)
 *
 * The graveyard count the paragraph above named as an obvious next member, and
 * a card in the M11/M13 reference corpus is what finally asks for it: Jace's
 * Phantasm gets +4/+4 "as long as an opponent has ten or more cards in their
 * graveyard". It is `controlsSubtype`'s threshold shape read off a zone
 * instead of the battlefield, and it keeps `atLeast` for that family's reason —
 * every printed graveyard check is a floor.
 *
 * It names the opponent rather than carrying a `whose` field, because the
 * printed card does. A caster-side reading ("as long as there are seven or
 * more cards in your graveyard", which is threshold) is the same arithmetic
 * over the other seat and is a one-field widening the day a card prints it;
 * shipping the field now would ship a value no card in this corpus can
 * produce, which is the restraint the two members above already state.
 *
 * "An opponent" is exactly one player here, because this kernel seats two.
 * A multiplayer reading would have to decide between "any opponent" and "each
 * opponent" and the printed card would stop distinguishing them, so the
 * question is the table's rather than the vocabulary's.
 *
 * ## Why `opponentUndamagedThisTurn` is the fourth (`mtg-nhyv.60`)
 *
 * Bloodcrazed Goblin asks whether a per-turn event has happened, rather than
 * whether the current board or a zone has a shape. The condition is negative
 * because `enabledWhile` names when its `cantAttack` restriction applies: no
 * opponent has yet been dealt damage. The positive event remains the kernel's
 * stored fact, so other cards can read the history without inheriting this
 * card's restriction grammar.
 *
 * A card-in-hand count and CR 603.4's trigger clause remain obvious future
 * members. Each is a vocabulary decision that
 * belongs to the card that needs it, so inventing them now would ship members
 * no card exercises — the restraint `ComputedAmountSchema` states for the same
 * reason.
 *
 * ## Who "you" is
 *
 * Nothing here names a player. `controlsSubtype` is asked from the
 * perspective of whoever controls the ability's source, and the kernel reads
 * that live off the source's current characteristics rather than baking a
 * `PlayerId` into the record — which is what lets the same printed condition
 * answer correctly after a control-change effect, unlike `ObjectFilter`'s
 * `controller` field on a registered static (`packages/kernel/src/abilities.ts`
 * documents that field as baked in at registration time; this type does not
 * repeat that limitation).
 */
import { z } from 'zod';
import { CountFilterSchema, FilteredCountSchema } from './amount';
import { CounterKindSchema } from './counters';
import { SharedFilterSchema } from './targets';
import { ColorSchema, CardKindSchema, BasicLandTypeSchema } from './vocabulary';

/**
 * "You control [atLeast] or more permanents with the subtype [subtype]."
 *
 * The threshold shape: a tribal lord's "as long as you control three or more
 * Merfolk" and a delirium-style count both reduce to counting permanents of a
 * named subtype against a floor. `atLeast` rather than an exact count, because
 * every printed instance of this shape in Magic is a floor ("or more"), not an
 * exact match, and an exact-match condition that stops holding above the
 * number would misdescribe every card of this shape.
 */
export const ControlsSubtypeConditionSchema = z.strictObject({
  kind: z.literal('controlsSubtype'),
  subtype: z.string(),
  atLeast: z.int().min(1),
  excludeSelf: z.literal(true).optional(),
});

export type ControlsSubtypeCondition = z.infer<typeof ControlsSubtypeConditionSchema>;

/**
 * "Any creature on the battlefield has a counter of kind [counter] on it."
 *
 * Presence, not a threshold: unlike `controlsSubtype` there is no `atLeast`,
 * because the printed shape this closes ("as long as any creature has a gloom
 * counter") asks whether the counter exists anywhere on the board, not how
 * many creatures carry one. The module docblock's `mtg-jp23` section argues
 * the three narrower readings this scopes out — controller-scoped, any
 * permanent rather than any creature, and a floor above one.
 *
 * `counter` reuses `CounterKindSchema` rather than a second counter
 * vocabulary: `TargetRestriction`'s `withCounter` (`targets.ts`) already
 * settled that a counter predicate names a `CounterKind`, and a second name
 * for the same eleven-entry enum would be a second place for the two to drift.
 */
export const AnyCreatureHasCounterConditionSchema = z.strictObject({
  kind: z.literal('anyCreatureHasCounter'),
  counter: CounterKindSchema,
});

export type AnyCreatureHasCounterCondition = z.infer<typeof AnyCreatureHasCounterConditionSchema>;

/**
 * "An opponent has [atLeast] or more cards in their graveyard."
 *
 * `controlsSubtype`'s threshold over a zone rather than the battlefield, and
 * the first condition in this file that reads anything but `state.battlefield`.
 * Cards, not cards of a kind: the printed clause counts the whole graveyard, so
 * there is no filter beside the floor — a delirium-style "four or more card
 * types among cards in your graveyard" is a different predicate and would say
 * so.
 *
 * The module docblock argues why the seat is named rather than parameterized
 * and why "an opponent" is one player here.
 */
export const OpponentGraveyardAtLeastConditionSchema = z.strictObject({
  kind: z.literal('opponentGraveyardAtLeast'),
  atLeast: z.int().min(1),
});

export type OpponentGraveyardAtLeastCondition = z.infer<typeof OpponentGraveyardAtLeastConditionSchema>;

/**
 * "No opponent has been dealt damage this turn."
 *
 * The negative predicate is deliberate: `enabledWhile` names when a static
 * modification applies, and Bloodcrazed Goblin's `cantAttack` restriction is
 * active before opposing damage, not after it. Naming the positive event here
 * would require a second inversion flag on every condition reader merely to
 * recover the predicate the printed restriction actually asks.
 */
export const OpponentUndamagedThisTurnConditionSchema = z.strictObject({
  kind: z.literal('opponentUndamagedThisTurn'),
});

export type OpponentUndamagedThisTurnCondition = z.infer<typeof OpponentUndamagedThisTurnConditionSchema>;

/**
 * "You have [atLeast] or more life."
 *
 * The source's current controller supplies "you", just as it does for
 * `controlsSubtype`; life is read live because CR 611.2c turns a conditional
 * continuous effect on and off without waiting for another event. There is no
 * arbitrary maximum: Magic life totals are unbounded, while the positive
 * integer schema refuses zero, fractions, and negative thresholds.
 */
export const ControllerLifeAtLeastConditionSchema = z.strictObject({
  kind: z.literal('controllerLifeAtLeast'),
  atLeast: z.int().min(1),
});

export type ControllerLifeAtLeastCondition = z.infer<typeof ControllerLifeAtLeastConditionSchema>;

/** "Your life total is less than [fewerThan]." */
export const ControllerLifeBelowConditionSchema = z.strictObject({
  kind: z.literal('controllerLifeBelow'),
  fewerThan: z.int().min(1),
});

export type ControllerLifeBelowCondition = z.infer<typeof ControllerLifeBelowConditionSchema>;

/** "You have [atMost] or less life." (e.g. Fateful hour at 5 or less life). */
export const ControllerLifeAtMostConditionSchema = z.strictObject({
  kind: z.literal('controllerLifeAtMost'),
  atMost: z.int().min(0),
});

export type ControllerLifeAtMostCondition = z.infer<typeof ControllerLifeAtMostConditionSchema>;

/** "An opponent has [atMost] or less life." */
export const OpponentLifeAtMostConditionSchema = z.strictObject({
  kind: z.literal('opponentLifeAtMost'),
  atMost: z.int().min(0),
});

export type OpponentLifeAtMostCondition = z.infer<typeof OpponentLifeAtMostConditionSchema>;

/** "You have [atLeast] or more cards in your library." */
export const ControllerLibraryAtLeastConditionSchema = z.strictObject({
  kind: z.literal('controllerLibraryAtLeast'),
  atLeast: z.int().min(1),
});

export type ControllerLibraryAtLeastCondition = z.infer<typeof ControllerLibraryAtLeastConditionSchema>;

/** "The top card of your library is [color]." */
export const ControllerTopLibraryHasColorConditionSchema = z.strictObject({
  kind: z.literal('controllerTopLibraryHasColor'),
  color: ColorSchema,
});

export type ControllerTopLibraryHasColorCondition = z.infer<
  typeof ControllerTopLibraryHasColorConditionSchema
>;

/**
 * "Fewer than [fewerThan] permanents matching [filter] are on the battlefield."
 *
 * This is the wide static-condition answer to Harbor Serpent rather than a
 * `cantAttackUnless` modification built for one sentence. The narrow arm would
 * add a second combat-modification grammar and a second attack-legality path;
 * this member pays the six existing exhaustive readers once and can gate any
 * static modification through the `enabledWhile` seam they already share.
 *
 * The selected M11/M13 corpus has three collector positions blocked only by a
 * board-conditional attack restriction. Harbor Serpent's M11#56 and M13#53
 * share this whole-battlefield threshold. War Falcon's M13#38 instead needs a
 * disjunction over two controlled subtypes, so this member deliberately does
 * not claim it. `CountFilterSchema` is reused because it already defines the
 * characteristic predicate for whole-battlefield counts; the condition owns
 * the domain and the strict less-than comparison.
 *
 * Negative for the same reason `opponentUndamagedThisTurn` is: `enabledWhile`
 * names when Harbor Serpent's `cantAttack` restriction applies. The stored
 * predicate is therefore count < 5, while the Oracle renderer can state the
 * equivalent permission as "unless there are five or more".
 */
export const BattlefieldCountBelowConditionSchema = z.strictObject({
  kind: z.literal('battlefieldCountBelow'),
  filter: CountFilterSchema.extend(
    SharedFilterSchema.pick({
      colors: true,
      orSelf: true,
      allCardTypes: true,
      excludeCardTypes: true,
      supertypes: true,
      excludeSupertypes: true,
      excludeColors: true,
      keywords: true,
      excludeKeywords: true,
    }).shape,
  ),
  fewerThan: z.int().min(1),
});

export type BattlefieldCountBelowCondition = z.infer<typeof BattlefieldCountBelowConditionSchema>;

/**
 * "You control none of the listed subtypes."
 *
 * The list is an OR over current permanents, not a sum: one permanent that is
 * both a Knight and a Soldier still makes the predicate false exactly once.
 * This negative spelling is the state in which an `enabledWhile` restriction
 * applies; Oracle may render the equivalent positive permission as "unless".
 */
export const ControlsNoneOfSubtypesConditionSchema = z.strictObject({
  kind: z.literal('controlsNoneOfSubtypes'),
  subtypes: z.array(z.string()).min(1),
  another: z.literal(true).optional(),
});

export type ControlsNoneOfSubtypesCondition = z.infer<typeof ControlsNoneOfSubtypesConditionSchema>;

/**
 * CR 702.95: the source is not paired with a creature that has soulbond, which
 * is when Flowering Lumberknot's restriction applies. Stated as the negation
 * because `enabledWhile` names when a restriction is active, and Oracle prints
 * the positive permission after "unless".
 */
export const SelfNotPairedWithSoulbondConditionSchema = z.strictObject({
  kind: z.literal('selfNotPairedWithSoulbond'),
});

export type SelfNotPairedWithSoulbondCondition = z.infer<typeof SelfNotPairedWithSoulbondConditionSchema>;

export const ControlsCreatureWithCountersConditionSchema = z.strictObject({
  kind: z.literal('controlsCreatureWithCounters'),
  counter: CounterKindSchema,
  atLeast: z.int().min(1),
});

export type ControlsCreatureWithCountersCondition = z.infer<
  typeof ControlsCreatureWithCountersConditionSchema
>;

/** The source has fewer than the named number of one counter kind. */
/** CR 701.31: this permanent has become monstrous and has not left the battlefield since. */
export const SelfIsMonstrousConditionSchema = z.strictObject({ kind: z.literal('selfIsMonstrous') });

/** CR 702.112b: this permanent has become renowned and has not left the battlefield since. */
export const SelfIsRenownedConditionSchema = z.strictObject({ kind: z.literal('selfIsRenowned') });

/** CR 702.6: at least one Equipment is currently attached to this permanent. */
export const SelfIsEquippedConditionSchema = z.strictObject({
  kind: z.literal('selfIsEquipped'),
  subject: z.literal('cardName').optional(),
});

export type SelfIsEquippedCondition = z.infer<typeof SelfIsEquippedConditionSchema>;

/** CR 702.6: no Equipment is currently attached to this permanent (e.g. Training Drone). */
export const SelfNotEquippedConditionSchema = z.strictObject({
  kind: z.literal('selfNotEquipped'),
});

/** CR 704.5c / 122.1: the defending player currently has one or more poison counters. */
export const DefendingPlayerIsPoisonedConditionSchema = z.strictObject({
  kind: z.literal('defendingPlayerIsPoisoned'),
});

/** "You control a creature with a +1/+1 counter on it": controller-scoped, unlike `anyCreatureHasCounter`. */
export const ControlsCreatureWithCounterConditionSchema = z.strictObject({
  kind: z.literal('controlsCreatureWithCounter'),
  counter: CounterKindSchema,
});

export const SelfCounterCountBelowConditionSchema = z.strictObject({
  kind: z.literal('selfCounterCountBelow'),
  counter: CounterKindSchema,
  fewerThan: z.int().min(1),
});

export type SelfCounterCountBelowCondition = z.infer<typeof SelfCounterCountBelowConditionSchema>;

/** The source has at least the named number of one counter kind. */
export const SelfCounterCountAtLeastConditionSchema = z.strictObject({
  kind: z.literal('selfCounterCountAtLeast'),
  counter: CounterKindSchema,
  atLeast: z.int().min(1),
});

export const EnchantedCreaturePowerAtLeastConditionSchema = z.strictObject({
  kind: z.literal('enchantedCreaturePowerAtLeast'),
  atLeast: z.int().min(1),
});

export const EnchantedCreatureUntappedConditionSchema = z.strictObject({
  kind: z.literal('enchantedCreatureUntapped'),
});

/**
 * "If this artifact is untapped": the source permanent itself, read live (CR 603.4 checks it both
 * as the trigger would fire and as it resolves). `sourceNoun` is the printed self-reference.
 */
export const SelfUntappedConditionSchema = z.strictObject({
  kind: z.literal('selfUntapped'),
  sourceNoun: z.enum(['artifact', 'creature', 'enchantment', 'land']),
});

/**
 * CR 506.4 / 508.1: true while the source creature was not declared as an
 * attacker during the current turn (checked both at trigger time and at
 * resolution time per CR 603.4).
 */
export const SelfDidntAttackThisTurnConditionSchema = z.strictObject({
  kind: z.literal('selfDidntAttackThisTurn'),
});

export type EnchantedCreaturePowerAtLeastCondition = z.infer<
  typeof EnchantedCreaturePowerAtLeastConditionSchema
>;

export type SelfCounterCountAtLeastCondition = z.infer<typeof SelfCounterCountAtLeastConditionSchema>;

export const SourceKickedConditionSchema = z.strictObject({
  kind: z.literal('sourceKicked'),
  atLeast: z.int().min(1).max(20).optional(),
});

export const SourceNotKickedConditionSchema = z.strictObject({
  kind: z.literal('sourceNotKicked'),
});

export const ControllerDidntLoseLifeThisTurnConditionSchema = z.strictObject({
  kind: z.literal('controllerDidntLoseLifeThisTurn'),
});

export const ControllerDrewCardsThisTurnAtLeastConditionSchema = z.strictObject({
  kind: z.literal('controllerDrewCardsThisTurnAtLeast'),
  atLeast: z.int().min(1),
});

export const OpponentLostLifeThisTurnAtLeastConditionSchema = z.strictObject({
  kind: z.literal('opponentLostLifeThisTurnAtLeast'),
  atLeast: z.int().min(1),
});

export type SourceKickedCondition = z.infer<typeof SourceKickedConditionSchema>;

/** CR 702.104b: an opponent was chosen for this creature's tribute ability and declined to pay it. */
export const TributeNotPaidConditionSchema = z.strictObject({
  kind: z.literal('tributeNotPaid'),
});

export type TributeNotPaidCondition = z.infer<typeof TributeNotPaidConditionSchema>;

/** CR 601.2h: a specific color of mana was spent to cast this spell or the permanent it became. */
export const ManaColorSpentConditionSchema = z.strictObject({
  kind: z.literal('manaColorSpent'),
  color: ColorSchema,
  /** Printed referent: `'thisSpell'` (default) for spells, `'it'` for permanent ETB triggers. */
  subject: z.enum(['thisSpell', 'it']).optional(),
});

export type ManaColorSpentCondition = z.infer<typeof ManaColorSpentConditionSchema>;

export const ControlsAnotherNontokenSubtypeConditionSchema = z.strictObject({
  kind: z.literal('controlsAnotherNontokenSubtype'),
  subtype: z.string(),
});

export type ControlsAnotherNontokenSubtypeCondition = z.infer<
  typeof ControlsAnotherNontokenSubtypeConditionSchema
>;

export const ControllerAttackedThisTurnConditionSchema = z.strictObject({
  kind: z.literal('controllerAttackedThisTurn'),
});

export type ControllerAttackedThisTurnCondition = z.infer<typeof ControllerAttackedThisTurnConditionSchema>;

export const CreatureDiedThisTurnConditionSchema = z.strictObject({
  kind: z.literal('creatureDiedThisTurn'),
});

export type CreatureDiedThisTurnCondition = z.infer<typeof CreatureDiedThisTurnConditionSchema>;

export const ControllerPermanentLeftThisTurnConditionSchema = z.strictObject({
  kind: z.literal('controllerPermanentLeftThisTurn'),
});

export type ControllerPermanentLeftThisTurnCondition = z.infer<
  typeof ControllerPermanentLeftThisTurnConditionSchema
>;

export const LandEnteredThisTurnConditionSchema = z.strictObject({
  kind: z.literal('landEnteredThisTurn'),
});

/** CR 603.4: another creature entered the battlefield under your control last turn (Ephara). */
export const ControlledCreatureEnteredLastTurnConditionSchema = z.strictObject({
  kind: z.literal('controlledCreatureEnteredLastTurn'),
});

export const DuringYourTurnConditionSchema = z.strictObject({ kind: z.literal('duringYourTurn') });

export const SelfAttackingConditionSchema = z.strictObject({ kind: z.literal('selfAttacking') });

export const LostLifeLastTurnConditionSchema = z.strictObject({
  kind: z.literal('lostLifeLastTurn'),
  whose: z.enum(['you', 'opponent']),
});

export const ControllerCastSpellThisTurnConditionSchema = z.strictObject({
  kind: z.literal('controllerCastSpellThisTurn'),
});

export const OpponentOwnsCardInExileConditionSchema = z.strictObject({
  kind: z.literal('opponentOwnsCardInExile'),
});

export const ControllerLifeBelowStartingConditionSchema = z.strictObject({
  kind: z.literal('controllerLifeBelowStarting'),
});

export const ControlsAllGreatestPowerCreaturesConditionSchema = z.strictObject({
  kind: z.literal('controlsAllGreatestPowerCreatures'),
});

export const DidntActivateLoyaltyAbilityThisTurnConditionSchema = z.strictObject({
  kind: z.literal('didntActivateLoyaltyAbilityThisTurn'),
});

export const DefendingPlayerControlsNoneOfSubtypesConditionSchema = z.strictObject({
  kind: z.literal('defendingPlayerControlsNoneOfSubtypes'),
  subtypes: z.array(z.string().min(1)).min(1).max(3),
});

export const NotYourTurnConditionSchema = z.strictObject({ kind: z.literal('notYourTurn') });

export const MoreLifeThanOpponentConditionSchema = z.strictObject({
  kind: z.literal('moreLifeThanOpponent'),
});

export const ControllerLifeEqualsConditionSchema = z.strictObject({
  kind: z.literal('controllerLifeEquals'),
  amount: z.int(),
});

export const SecondCreatureSpellThisTurnConditionSchema = z.strictObject({
  kind: z.literal('secondCreatureSpellThisTurn'),
});

export const ControlsMoreCreaturesThanSpellControllerConditionSchema = z.strictObject({
  kind: z.literal('controlsMoreCreaturesThanSpellController'),
});

export const TopLibraryCardTypeConditionSchema = z.strictObject({
  kind: z.literal('topLibraryCardType'),
  cardType: CardKindSchema,
});

/** CR 119.3: the controller gained at least `atLeast` total life during the current turn. */
export const ControllerLifeGainedThisTurnAtLeastConditionSchema = z.strictObject({
  kind: z.literal('controllerLifeGainedThisTurnAtLeast'),
  atLeast: z.int().min(1),
});

/** CR 103.3 / 119.1: the controller's live life total is greater than or equal to their starting life total. */
export const ControllerLifeAtLeastStartingLifeConditionSchema = z.strictObject({
  kind: z.literal('controllerLifeAtLeastStartingLife'),
});

/** CR 603.4 / 702.3: the source permanent currently has the named keyword ability. */
export const SelfHasKeywordAbilityConditionSchema = z.strictObject({
  kind: z.literal('selfHasKeywordAbility'),
  keywordAbility: z.literal('defender'),
});

/** The controller controls at least one creature permanent with the exact printed card name. */
export const ControlsCreatureNamedConditionSchema = z.strictObject({
  kind: z.literal('controlsCreatureNamed'),
  name: z.string().min(1),
});

/** Negative form for `enabledWhile` restrictions phrased "unless you control a creature named ...". */
export const ControlsNoCreatureNamedConditionSchema = z.strictObject({
  kind: z.literal('controlsNoCreatureNamed'),
  name: z.string().min(1),
});

/** CR 301.5 / 603.4: the Equipment this Aura enchants is currently attached to a creature. */
export const EnchantedEquipmentAttachedToCreatureConditionSchema = z.strictObject({
  kind: z.literal('enchantedEquipmentAttachedToCreature'),
});

/**
 * The predicate union, so readers can switch on `kind` and stay exhaustive as
 * it grows.
 */
export const CountComparisonSchema = z.strictObject({
  kind: z.literal('countComparison'),
  count: FilteredCountSchema,
  comparison: z.enum(['GE', 'GT', 'EQ', 'NE', 'LT', 'LE']),
  // Forge reads PresentCompare thresholds as signed 32-bit integers.
  threshold: z.int32().min(0),
});

export const DevotionLessThanConditionSchema = z
  .strictObject({
    kind: z.literal('devotionLessThan'),
    colors: z.array(ColorSchema).min(1).max(2),
    lessThan: z.int().min(1),
    printedReminder: z.literal(true).optional(),
  })
  .refine((condition) => new Set(condition.colors).size === condition.colors.length, {
    path: ['colors'],
    message: 'a devotion condition names each color at most once',
  });

export type DevotionLessThanCondition = z.infer<typeof DevotionLessThanConditionSchema>;

/** "You control [cardType]s named A and B." (e.g. Empires cycle, Kaldra). */
export const ControlsNamedPermanentsConditionSchema = z.strictObject({
  kind: z.literal('controlsNamedPermanents'),
  cardType: CardKindSchema.optional(),
  names: z.array(z.string().min(1)).min(1).max(4),
  atLeast: z.int().min(2).max(20).optional(),
});

export type ControlsNamedPermanentsCondition = z.infer<typeof ControlsNamedPermanentsConditionSchema>;

/** "A graveyard has [atLeast] or more cards in it." (distinct from summing all graveyards). */
export const AnyGraveyardAtLeastConditionSchema = z.strictObject({
  kind: z.literal('anyGraveyardAtLeast'),
  atLeast: z.int().min(1),
});

export type AnyGraveyardAtLeastCondition = z.infer<typeof AnyGraveyardAtLeastConditionSchema>;

/** "You have less life than an opponent." */
export const LessLifeThanOpponentConditionSchema = z.strictObject({
  kind: z.literal('lessLifeThanOpponent'),
});

/** "You control fewer creatures than an opponent." */
export const FewerCreaturesThanOpponentConditionSchema = z.strictObject({
  kind: z.literal('fewerCreaturesThanOpponent'),
});

/** CR 303.4: at least one Aura is currently attached to this permanent. */
export const SelfIsEnchantedConditionSchema = z.strictObject({
  kind: z.literal('selfIsEnchanted'),
});

/** "You control the creature with the greatest power or tied for the greatest power." */
export const ControlsCreatureWithGreatestPowerConditionSchema = z.strictObject({
  kind: z.literal('controlsCreatureWithGreatestPower'),
});
/** CR 603.4: the permanent retained by the triggering event is currently a creature. */
export const TriggeringPermanentIsCreatureConditionSchema = z.strictObject({
  kind: z.literal('triggeringPermanentIsCreature'),
});

/** CR 608.2h: the first targeted creature carries at least one counter of the named kind. */
export const TargetHasCounterConditionSchema = z.strictObject({
  kind: z.literal('targetHasCounter'),
  counter: CounterKindSchema,
});
/** CR 603.4: this permanent was cast as a spell from its controller's hand. */
export const CastFromHandConditionSchema = z.strictObject({
  kind: z.literal('castFromHand'),
});

/** "You control another [nontoken] <Subtype>." */
export const ControlsAnotherSubtypeConditionSchema = z.strictObject({
  kind: z.literal('controlsAnotherSubtype'),
  subtype: z.string().min(1),
  nontoken: z.literal(true).optional(),
});

/** "You control another <SubtypeA> or a/an <SubtypeB>." */
export const ControlsAnotherSubtypeOrSubtypeConditionSchema = z.strictObject({
  kind: z.literal('controlsAnotherSubtypeOrSubtype'),
  anotherSubtype: z.string().min(1),
  orSubtype: z.string().min(1),
});

/** "You have [atLeast] or more cards in your graveyard." */
export const ControllerGraveyardAtLeastConditionSchema = z.strictObject({
  kind: z.literal('controllerGraveyardAtLeast'),
  atLeast: z.int().min(1),
});

/** "You control a <Subtype> planeswalker." */
export const ControlsPlaneswalkerSubtypeConditionSchema = z.strictObject({
  kind: z.literal('controlsPlaneswalkerSubtype'),
  subtype: z.string().min(1).max(40),
});
/** "You control a [subtype] or there is a [subtype] card in your graveyard" (e.g. HOU Deserts). */
export const ControlsOrGraveyardHasSubtypeConditionSchema = z.strictObject({
  kind: z.literal('controlsOrGraveyardHasSubtype'),
  subtype: z.string().min(1),
});

export type ControlsOrGraveyardHasSubtypeCondition = z.infer<
  typeof ControlsOrGraveyardHasSubtypeConditionSchema
>;

/** "You gained life this turn" (CR 119 / Crested Sunmare). */
export const ControllerGainedLifeThisTurnConditionSchema = z.strictObject({
  kind: z.literal('controllerGainedLifeThisTurn'),
});

/** Negative predicate for `enabledWhile`: no creature died under your control this turn (Bontu). */
export const NoCreatureDiedUnderYourControlThisTurnConditionSchema = z.strictObject({
  kind: z.literal('noCreatureDiedUnderYourControlThisTurn'),
});

/** "You've cast a noncreature spell this turn" (e.g. Seeker of Insight). */
export const CastNoncreatureSpellThisTurnConditionSchema = z.strictObject({
  kind: z.literal('castNoncreatureSpellThisTurn'),
});

/** CR 508.1: during controller's turn, before attackers are declared. */
export const YourTurnBeforeAttackersConditionSchema = z.strictObject({
  kind: z.literal('yourTurnBeforeAttackers'),
});

/** "During turns other than yours" — the complement of `duringYourTurn`. */
export const DuringOtherPlayersTurnsConditionSchema = z.strictObject({
  kind: z.literal('duringOtherPlayersTurns'),
});

/** CR 608.2h: whether the resolving spell was cast from a graveyard (e.g. via flashback). */
export const CastFromGraveyardConditionSchema = z.strictObject({
  kind: z.literal('castFromGraveyard'),
});

/** CR 103.4: "you have at least [delta] life more than your starting life total". */
export const ControllerLifeAtLeastStartingPlusConditionSchema = z.strictObject({
  kind: z.literal('controllerLifeAtLeastStartingPlus'),
  delta: z.int().min(1),
});

/** CR 700.6: controller has cast a historic spell this turn. */
const CastHistoricSpellThisTurnConditionSchema = z.strictObject({
  kind: z.literal('castHistoricSpellThisTurn'),
});

/** CR 509.1: source creature is currently blocked by at least N creatures. */
const SelfBlockedByAtLeastConditionSchema = z.strictObject({
  kind: z.literal('selfBlockedByAtLeast'),
  count: z.int().min(1).max(10),
});

/** True when the source permanent currently has the named subtype (Sorcerer's Wand). */
const SourceHasSubtypeConditionSchema = z.strictObject({
  kind: z.literal('sourceHasSubtype'),
  subtype: z.string().min(1),
});

/** Spell mastery: there are two or more instant and/or sorcery cards in your graveyard. */
export const SpellMasteryConditionSchema = z.strictObject({
  kind: z.literal('spellMastery'),
});

/** "An opponent controls more lands than you." */
export const OpponentControlsMoreLandsConditionSchema = z.strictObject({
  kind: z.literal('opponentControlsMoreLands'),
});

/** "You control another [cardType] named [name]." */
export const ControlsAnotherNamedPermanentConditionSchema = z.strictObject({
  kind: z.literal('controlsAnotherNamedPermanent'),
  cardType: CardKindSchema.optional(),
  name: z.string().min(1),
});

export const SelfNotAttackingOrBlockingConditionSchema = z.strictObject({
  kind: z.literal('selfNotAttackingOrBlocking'),
});

/** CR 603.4: this permanent entered the battlefield this turn. */
export const SelfEnteredThisTurnConditionSchema = z.strictObject({
  kind: z.literal('selfEnteredThisTurn'),
});

/** This permanent has dealt at least `atLeast` total damage this turn. */
export const SelfDealtDamageAtLeastThisTurnConditionSchema = z.strictObject({
  kind: z.literal('selfDealtDamageAtLeastThisTurn'),
  atLeast: z.int().min(1),
});

/** A single player cast at least `atLeast` spells last turn. */
export const LastTurnSpellsAtLeastByOnePlayerConditionSchema = z.strictObject({
  kind: z.literal('lastTurnSpellsAtLeastByOnePlayer'),
  atLeast: z.int().min(1),
});

/** CR 508.1: this creature and at least `atLeastOthers` other creatures attacked this combat. */
export const SourceAndOthersAttackedThisCombatConditionSchema = z.strictObject({
  kind: z.literal('sourceAndOthersAttackedThisCombat'),
  atLeastOthers: z.int().min(1),
});

/** Each player has no cards in hand (Howltooth Hollow). */
export const EachPlayerHasNoCardsInHandConditionSchema = z.strictObject({
  kind: z.literal('eachPlayerHasNoCardsInHand'),
});

/** Creatures you control have total power `threshold` or greater (Mosswort Bridge). */
export const ControlledCreaturesTotalPowerAtLeastConditionSchema = z.strictObject({
  kind: z.literal('controlledCreaturesTotalPowerAtLeast'),
  threshold: z.int().min(1),
});

/** Any player's library has `threshold` or fewer cards in it (Shelldock Isle). */
export const AnyLibraryAtMostConditionSchema = z.strictObject({
  kind: z.literal('anyLibraryAtMost'),
  threshold: z.int().min(0),
});

/** An opponent was dealt `threshold` or more damage this turn (Spinerock Knoll). */
export const OpponentDealtDamageThisTurnAtLeastConditionSchema = z.strictObject({
  kind: z.literal('opponentDealtDamageThisTurnAtLeast'),
  threshold: z.int().min(1),
});

/** You attacked with `threshold` or more creatures this turn (Windbrisk Heights). */
export const AttackedWithCreaturesThisTurnAtLeastConditionSchema = z.strictObject({
  kind: z.literal('attackedWithCreaturesThisTurnAtLeast'),
  threshold: z.int().min(1),
});

/** At least `threshold` cards are currently exiled linked to this source (Colfenor's Urn). */
export const SourceExiledCardsAtLeastConditionSchema = z.strictObject({
  kind: z.literal('sourceExiledCardsAtLeast'),
  threshold: z.int().min(1),
});

/** The controller won the clash that triggered this ability (Entangling Trap, Rebellion of the Flamekin). */
export const WonLastClashConditionSchema = z.strictObject({
  kind: z.literal('wonLastClash'),
});

/** Source creature's current power is at least `atLeast`. */
export const SourcePowerAtLeastConditionSchema = z.strictObject({
  kind: z.literal('sourcePowerAtLeast'),
  atLeast: z.int(),
});

/** CR 303.4: the permanent this Aura is currently attached to is tapped. */
export const EnchantedPermanentTappedConditionSchema = z.strictObject({
  kind: z.literal('enchantedPermanentTapped'),
});

/** The triggering opponent had another land enter the battlefield under their control this turn. */
export const OpponentHadAnotherLandEnterThisTurnConditionSchema = z.strictObject({
  kind: z.literal('opponentHadAnotherLandEnterThisTurn'),
});

/** Defending player (in 2-player: opponent) controls an artifact. */
export const DefendingPlayerControlsArtifactConditionSchema = z.strictObject({
  kind: z.literal('defendingPlayerControlsArtifact'),
});

/** True while an opponent has at least one poison counter. */
export const OpponentPoisonedConditionSchema = z.strictObject({
  kind: z.literal('opponentPoisoned'),
});

/** True while no opponent has a poison counter (for "can't attack unless defending player is poisoned"). */
export const OpponentNotPoisonedConditionSchema = z.strictObject({
  kind: z.literal('opponentNotPoisoned'),
});

/** True while this permanent's power is at least `atLeast`. */
export const SelfPowerAtLeastConditionSchema = z.strictObject({
  kind: z.literal('selfPowerAtLeast'),
  atLeast: z.int().min(1),
});

/** CR 724.1: "you're the monarch" */
export const IsMonarchConditionSchema = z.strictObject({
  kind: z.literal('isMonarch'),
});

/** CR 724.1: "an opponent is the monarch" */
export const OpponentIsMonarchConditionSchema = z.strictObject({
  kind: z.literal('opponentIsMonarch'),
});

/** True while you control a permanent with any of the named basic land subtypes (Verge lands). */
export const ControlsAnyLandSubtypeConditionSchema = z.strictObject({
  kind: z.literal('controlsAnyLandSubtype'),
  landTypes: z.array(BasicLandTypeSchema).min(2).max(2),
});

/** True while you control a creature with power at least `power` (Bonders' Enclave / Ferocious). */
export const ControlsCreaturePowerAtLeastConditionSchema = z.strictObject({
  kind: z.literal('controlsCreaturePowerAtLeast'),
  power: z.int().min(1).max(20),
});

/** True while you have exactly `count` cards in hand (Library of Alexandria / Hellbent). */
export const HandSizeEqualsConditionSchema = z.strictObject({
  kind: z.literal('handSizeEquals'),
  count: z.int().min(0).max(20),
});
/** True while you control a legendary creature (Rivendell). */
export const ControlsLegendaryCreatureConditionSchema = z.strictObject({
  kind: z.literal('controlsLegendaryCreature'),
});

/** True while the ability's source permanent is tapped (Fallen Empires storage lands). */
export const SelfTappedConditionSchema = z.strictObject({
  kind: z.literal('selfTapped'),
});

/** True while you control at least `count` lands with different names (Field of the Dead). */
export const ControlsDifferentNamedLandsAtLeastConditionSchema = z.strictObject({
  kind: z.literal('controlsDifferentNamedLandsAtLeast'),
  count: z.int().min(2).max(20),
});

/** CR 702.131 / CR 725: true once the controller has the city's blessing for the rest of the game. */
export const HasCitysBlessingConditionSchema = z.strictObject({
  kind: z.literal('hasCitysBlessing'),
  negated: z.literal(true).optional(),
});

/** True while this permanent is currently a creature (e.g. Flywheel Racer). */
export const SelfIsCreatureConditionSchema = z.strictObject({
  kind: z.literal('selfIsCreature'),
});

/** CR 508.1: true when the trigger's controller is the defending player (e.g. Kazuul, Tyrant of the Cliffs). */
export const DefendingPlayerIsYouConditionSchema = z.strictObject({
  kind: z.literal('defendingPlayerIsYou'),
});

/** True while this land entered this turn or its controller controls a basic land (Gathering Place cycle). */
export const SelfEnteredThisTurnOrControlsBasicLandConditionSchema = z.strictObject({
  kind: z.literal('selfEnteredThisTurnOrControlsBasicLand'),
});

/** CR 702.82a: true while this creature devoured at least one creature on entry (Hellkite Hatchling). */
export const SelfDevouredCreatureConditionSchema = z.strictObject({
  kind: z.literal('selfDevouredCreature'),
});

/** CR 702.143a: true when this spell was cast for its foretell cost from exile. */
export const WasForetoldConditionSchema = z.strictObject({
  kind: z.literal('wasForetold'),
});

/** CR 406 / CR 702.143: true when this spell was cast from exile. */
export const CastFromExileConditionSchema = z.strictObject({
  kind: z.literal('castFromExile'),
});

/** CR 903.3: true while you control a commander on the battlefield. */
export const ControlsCommanderConditionSchema = z.strictObject({
  kind: z.literal('controlsCommander'),
});

/** CR 602.5b / Endless Atlas: true while you control N or more lands with the same name. */
export const ControlSameNameLandsAtLeastConditionSchema = z.strictObject({
  kind: z.literal('controlSameNameLandsAtLeast'),
  count: z.int().min(2).max(10),
});

/** CR 700.11: true if a permanent card was put into your graveyard from anywhere this turn. */
export const DescendedThisTurnConditionSchema = z.strictObject({
  kind: z.literal('descendedThisTurn'),
});

/** True if an opponent discarded at least one card during the current turn (Tinybones, Trinket Thief). */
export const OpponentDiscardedThisTurnConditionSchema = z.strictObject({
  kind: z.literal('opponentDiscardedThisTurn'),
});

/** CR 702.171b: true while this Mount permanent is saddled this turn. */
export const SourceIsSaddledConditionSchema = z.strictObject({
  kind: z.literal('sourceIsSaddled'),
});

/** CR 702.33: true when this spell/permanent was kicked with a specific dual-kicker branch or kicked twice. */
export const KickedWithBranchConditionSchema = z.strictObject({
  kind: z.literal('kickedWithBranch'),
  branch: z.enum(['first', 'second', 'twice']),
  costText: z.string().min(1).max(20).optional(),
});

/** True if no creatures died during the current turn (Titan Hunter). */
export const NoCreatureDiedThisTurnConditionSchema = z.strictObject({
  kind: z.literal('noCreatureDiedThisTurn'),
});

/** True if no creatures attacked during the current turn (Charging Cinderhorn). */
export const NoCreatureAttackedThisTurnConditionSchema = z.strictObject({
  kind: z.literal('noCreatureAttackedThisTurn'),
});

/** CR 603.4: true if the source permanent was cast as a spell (Zacama, Tiamat). */
export const SourceWasCastConditionSchema = z.strictObject({
  kind: z.literal('sourceWasCast'),
  pronoun: z.enum(['it', 'him', 'her']).optional(),
});

/** True if the controller cast a spell from a graveyard or activated an ability of a card in a graveyard this turn. */
export const CastOrActivatedFromGraveyardThisTurnConditionSchema = z.strictObject({
  kind: z.literal('castOrActivatedFromGraveyardThisTurn'),
});

/** True if the triggering player has at least `atLeast` cards in hand. */
export const TriggeringPlayerHandAtLeastConditionSchema = z.strictObject({
  kind: z.literal('triggeringPlayerHandAtLeast'),
  atLeast: z.int().min(1).max(20),
});

/** True if two or more players have lost the game (Hot Pursuit). */
export const TwoOrMorePlayersLostConditionSchema = z.strictObject({
  kind: z.literal('twoOrMorePlayersLost'),
});

/** CR 701.52a: true while you do not control a Ring-bearer. */
export const DoesNotControlRingBearerConditionSchema = z.strictObject({
  kind: z.literal('doesNotControlRingBearer'),
});

/** CR 701.52a: true while the source permanent is your Ring-bearer. */
export const SelfIsRingBearerConditionSchema = z.strictObject({
  kind: z.literal('selfIsRingBearer'),
});

/** CR 701.52: true if the Ring has tempted you at least N times this game. */
export const RingTemptedAtLeastConditionSchema = z.strictObject({
  kind: z.literal('ringTemptedAtLeast'),
  count: z.int().min(1).max(10),
});

/** CR 305.1: true if you played a land this turn (River of Tears). */
export const PlayedLandThisTurnConditionSchema = z.strictObject({
  kind: z.literal('playedLandThisTurn'),
});

/** CR 702 / Corrupted: true if an opponent has at least N poison counters (The Seedcore). */
export const OpponentHasPoisonCountersAtLeastConditionSchema = z.strictObject({
  kind: z.literal('opponentHasPoisonCountersAtLeast'),
  atLeast: z.int().min(1).max(10),
});

/** True if an opponent controls at least `difference` more lands than you (Isolated Watchtower). */
export const OpponentControlsAtLeastMoreLandsThanYouConditionSchema = z.strictObject({
  kind: z.literal('opponentControlsAtLeastMoreLandsThanYou'),
  difference: z.int().min(1).max(10),
});

/** True if you control a creature with toughness at least N (Baxter Building). */
export const ControlsCreatureToughnessAtLeastConditionSchema = z.strictObject({
  kind: z.literal('controlsCreatureToughnessAtLeast'),
  toughness: z.int().min(1).max(20),
});

/** True if a creature with one of the listed subtypes entered under your control this turn (Lilypad Village). */
export const SubtypeCreatureEnteredUnderYourControlThisTurnConditionSchema = z.strictObject({
  kind: z.literal('subtypeCreatureEnteredUnderYourControlThisTurn'),
  subtypes: z.array(z.string().min(1).max(40)).min(1).max(6),
});

/** True if at least N creatures entered the battlefield under your control this turn (Diamond City). */
export const CreaturesEnteredUnderYourControlThisTurnAtLeastConditionSchema = z.strictObject({
  kind: z.literal('creaturesEnteredUnderYourControlThisTurnAtLeast'),
  count: z.int().min(1).max(10),
});

/** Delirium: true if there are at least N card types among cards in your graveyard (Shifting Woodland). */
export const CardTypesInYourGraveyardAtLeastConditionSchema = z.strictObject({
  kind: z.literal('cardTypesInYourGraveyardAtLeast'),
  count: z.int().min(1).max(8),
});

/** True if the controller created one or more tokens this turn (Idol of Oblivion). */
export const CreatedTokenThisTurnConditionSchema = z.strictObject({
  kind: z.literal('createdTokenThisTurn'),
});

/** CR 700 / Fate Reforged Siege cycle: true while this permanent's chosen Siege mode matches. */
export const ChosenSiegeModeConditionSchema = z.strictObject({
  kind: z.literal('chosenSiegeMode'),
  mode: z.enum(['Khans', 'Dragons']),
});

/** True during your turn if an opponent lost life this turn (Theater of Horrors). */
export const YourTurnAndOpponentLostLifeThisTurnConditionSchema = z.strictObject({
  kind: z.literal('yourTurnAndOpponentLostLifeThisTurn'),
});

/** CR 603.4: true if this creature dealt damage to an opponent this turn (Whirling Dervish, Dunerider Outlaw). */
export const SelfDealtDamageToOpponentThisTurnConditionSchema = z.strictObject({
  kind: z.literal('selfDealtDamageToOpponentThisTurn'),
});

/** CR 603.4: true if the triggering creature entered the battlefield this turn (Samut, Vizier of Naktamun). */
export const TriggeringCreatureEnteredThisTurnConditionSchema = z.strictObject({
  kind: z.literal('triggeringCreatureEnteredThisTurn'),
});

/** CR 603.4: true if you created a token this turn (Bennie Bracks, Zoologist). */
export const YouCreatedTokenThisTurnConditionSchema = z.strictObject({
  kind: z.literal('youCreatedTokenThisTurn'),
});

/** CR 603.4: true if the triggering player has at most `atMost` cards in hand (Davriel, Rogue Shadowmage). */
export const TriggeringPlayerHandAtMostConditionSchema = z.strictObject({
  kind: z.literal('triggeringPlayerHandAtMost'),
  atMost: z.int().min(0).max(20),
});

/** CR 603.4: true if this permanent currently has at least one counter of `counter` on it. */
export const SelfHasCounterConditionSchema = z.strictObject({
  kind: z.literal('selfHasCounter'),
  counter: CounterKindSchema,
  sourceNoun: z.enum(['creature', 'artifact', 'enchantment']).optional(),
});

/** CR 724.4: true while the controller has max speed (speed === 4). */
export const HasMaxSpeedConditionSchema = z.strictObject({
  kind: z.literal('hasMaxSpeed'),
});

/** True if this spell was cast from anywhere other than its controller's hand. */
export const CastFromNonHandConditionSchema = z.strictObject({
  kind: z.literal('castFromNonHand'),
});

/** True if a permanent was put into a graveyard from the battlefield this turn (Ashen Reaper). */
export const PermanentPutIntoGraveyardFromBattlefieldThisTurnConditionSchema = z.strictObject({
  kind: z.literal('permanentPutIntoGraveyardFromBattlefieldThisTurn'),
});

/** True while you control at least `count` other enchantments (Ephara, Ever-Sheltering). */
export const ControlsOtherEnchantmentsAtLeastConditionSchema = z.strictObject({
  kind: z.literal('controlsOtherEnchantmentsAtLeast'),
  count: z.int().min(1).max(10),
});

/** True if controller hasn't been dealt combat damage since their last turn (Marchesa, Resolute Monarch). */
export const NotDealtCombatDamageSinceLastTurnConditionSchema = z.strictObject({
  kind: z.literal('notDealtCombatDamageSinceLastTurn'),
});

/** CR 700 / Delirium: true when four or more card types appear among cards in your graveyard. */
export const DeliriumConditionSchema = z.strictObject({
  kind: z.literal('delirium'),
});

/** CR 603.4: true if it is not the triggering player's turn (Glademuse, Price of Glory, Scytheclaw Raptor). */
export const NotTriggeringPlayersTurnConditionSchema = z.strictObject({
  kind: z.literal('notTriggeringPlayersTurn'),
});

/** CR 603.4: true while you control no untapped lands (Well of Life, Well of Discovery). */
export const ControlsNoUntappedLandsConditionSchema = z.strictObject({
  kind: z.literal('controlsNoUntappedLands'),
});

/** CR 603.4: true if an artifact entered the battlefield under your control this turn (Akal Pakal). */
export const ArtifactEnteredUnderYourControlThisTurnConditionSchema = z.strictObject({
  kind: z.literal('artifactEnteredUnderYourControlThisTurn'),
});

/** CR 603.4: true if a card left your graveyard this turn (Primary Research, Living History). */
export const CardLeftYourGraveyardThisTurnConditionSchema = z.strictObject({
  kind: z.literal('cardLeftYourGraveyardThisTurn'),
});

/** CR 603.4: true if no colored mana was spent to cast the triggering spell (Void Mirror, Vexing Bauble). */
export const TriggeringSpellNoColoredManaSpentConditionSchema = z.strictObject({
  kind: z.literal('triggeringSpellNoColoredManaSpent'),
});

/** CR 603.4: true if the triggering creature had counters (or a specific counter kind) on it. */
export const TriggeringCreatureHadCountersConditionSchema = z.strictObject({
  kind: z.literal('triggeringCreatureHadCounters'),
  counter: CounterKindSchema.optional(),
});
/** Master Warcraft: "Cast this spell only before attackers are declared." */
export const BeforeAttackersDeclaredConditionSchema = z.strictObject({
  kind: z.literal('beforeAttackersDeclared'),
});
/** Flash Foliage: "Cast this spell only during combat after blockers are declared." */
export const CombatAfterBlockersDeclaredConditionSchema = z.strictObject({
  kind: z.literal('combatAfterBlockersDeclared'),
});

export const ConditionSchema = z.discriminatedUnion('kind', [
  CountComparisonSchema,
  ControlsSubtypeConditionSchema,
  AnyCreatureHasCounterConditionSchema,
  ControlsCreatureWithCounterConditionSchema,
  SelfIsMonstrousConditionSchema,
  SelfIsRenownedConditionSchema,
  SelfIsEquippedConditionSchema,
  SelfIsEnchantedConditionSchema,
  SelfNotEquippedConditionSchema,
  DefendingPlayerIsPoisonedConditionSchema,
  SpellMasteryConditionSchema,
  OpponentControlsMoreLandsConditionSchema,
  ControlsAnotherNamedPermanentConditionSchema,
  SelfEnteredThisTurnConditionSchema,
  SelfDealtDamageAtLeastThisTurnConditionSchema,
  LastTurnSpellsAtLeastByOnePlayerConditionSchema,
  SourceAndOthersAttackedThisCombatConditionSchema,
  TriggeringPermanentIsCreatureConditionSchema,
  TargetHasCounterConditionSchema,
  EachPlayerHasNoCardsInHandConditionSchema,
  ControlledCreaturesTotalPowerAtLeastConditionSchema,
  AnyLibraryAtMostConditionSchema,
  OpponentDealtDamageThisTurnAtLeastConditionSchema,
  AttackedWithCreaturesThisTurnAtLeastConditionSchema,
  SourceExiledCardsAtLeastConditionSchema,
  WonLastClashConditionSchema,
  SourcePowerAtLeastConditionSchema,
  EnchantedPermanentTappedConditionSchema,
  OpponentHadAnotherLandEnterThisTurnConditionSchema,
  DefendingPlayerControlsArtifactConditionSchema,
  OpponentGraveyardAtLeastConditionSchema,
  AnyGraveyardAtLeastConditionSchema,
  OpponentUndamagedThisTurnConditionSchema,
  ControllerLifeAtLeastConditionSchema,
  ControllerLifeBelowConditionSchema,
  ControllerLifeAtMostConditionSchema,
  OpponentLifeAtMostConditionSchema,
  LessLifeThanOpponentConditionSchema,
  FewerCreaturesThanOpponentConditionSchema,
  ControllerLibraryAtLeastConditionSchema,
  ControllerTopLibraryHasColorConditionSchema,
  BattlefieldCountBelowConditionSchema,
  ControlsNoneOfSubtypesConditionSchema,
  ControlsNamedPermanentsConditionSchema,
  ControlsAnotherNontokenSubtypeConditionSchema,
  SelfCounterCountBelowConditionSchema,
  SelfCounterCountAtLeastConditionSchema,
  SourceKickedConditionSchema,
  SourceNotKickedConditionSchema,
  ControllerDidntLoseLifeThisTurnConditionSchema,
  ControllerDrewCardsThisTurnAtLeastConditionSchema,
  OpponentLostLifeThisTurnAtLeastConditionSchema,
  TributeNotPaidConditionSchema,
  ManaColorSpentConditionSchema,
  EnchantedCreaturePowerAtLeastConditionSchema,
  EnchantedCreatureUntappedConditionSchema,
  SelfUntappedConditionSchema,
  SelfDidntAttackThisTurnConditionSchema,
  ControllerAttackedThisTurnConditionSchema,
  CreatureDiedThisTurnConditionSchema,
  ControllerPermanentLeftThisTurnConditionSchema,
  LandEnteredThisTurnConditionSchema,
  ControlledCreatureEnteredLastTurnConditionSchema,
  DuringYourTurnConditionSchema,
  DuringOtherPlayersTurnsConditionSchema,
  CastFromGraveyardConditionSchema,
  ControllerLifeAtLeastStartingPlusConditionSchema,
  SelfAttackingConditionSchema,
  NotYourTurnConditionSchema,
  MoreLifeThanOpponentConditionSchema,
  ControllerLifeEqualsConditionSchema,
  SecondCreatureSpellThisTurnConditionSchema,
  ControlsMoreCreaturesThanSpellControllerConditionSchema,
  TopLibraryCardTypeConditionSchema,
  ControllerLifeGainedThisTurnAtLeastConditionSchema,
  ControllerLifeAtLeastStartingLifeConditionSchema,
  SelfHasKeywordAbilityConditionSchema,
  ControlsCreatureNamedConditionSchema,
  ControlsNoCreatureNamedConditionSchema,
  EnchantedEquipmentAttachedToCreatureConditionSchema,
  SelfNotPairedWithSoulbondConditionSchema,
  ControlsCreatureWithCountersConditionSchema,
  ControlsCreatureWithGreatestPowerConditionSchema,
  DevotionLessThanConditionSchema,
  LostLifeLastTurnConditionSchema,
  ControllerCastSpellThisTurnConditionSchema,
  OpponentOwnsCardInExileConditionSchema,
  ControllerLifeBelowStartingConditionSchema,
  ControlsAllGreatestPowerCreaturesConditionSchema,
  DidntActivateLoyaltyAbilityThisTurnConditionSchema,
  DefendingPlayerControlsNoneOfSubtypesConditionSchema,
  CastHistoricSpellThisTurnConditionSchema,
  SelfBlockedByAtLeastConditionSchema,
  SourceHasSubtypeConditionSchema,
  CastFromHandConditionSchema,
  ControlsAnotherSubtypeConditionSchema,
  ControlsAnotherSubtypeOrSubtypeConditionSchema,
  ControllerGraveyardAtLeastConditionSchema,
  ControlsPlaneswalkerSubtypeConditionSchema,
  ControlsOrGraveyardHasSubtypeConditionSchema,
  ControllerGainedLifeThisTurnConditionSchema,
  NoCreatureDiedUnderYourControlThisTurnConditionSchema,
  CastNoncreatureSpellThisTurnConditionSchema,
  YourTurnBeforeAttackersConditionSchema,
  OpponentPoisonedConditionSchema,
  OpponentNotPoisonedConditionSchema,
  SelfPowerAtLeastConditionSchema,
  IsMonarchConditionSchema,
  OpponentIsMonarchConditionSchema,
  ControlsAnyLandSubtypeConditionSchema,
  ControlsCreaturePowerAtLeastConditionSchema,
  HandSizeEqualsConditionSchema,
  ControlsLegendaryCreatureConditionSchema,
  SelfTappedConditionSchema,
  ControlsDifferentNamedLandsAtLeastConditionSchema,
  HasCitysBlessingConditionSchema,
  SelfIsCreatureConditionSchema,
  DefendingPlayerIsYouConditionSchema,
  SelfEnteredThisTurnOrControlsBasicLandConditionSchema,
  SelfDevouredCreatureConditionSchema,
  WasForetoldConditionSchema,
  CastFromExileConditionSchema,
  ControlsCommanderConditionSchema,
  DescendedThisTurnConditionSchema,
  OpponentDiscardedThisTurnConditionSchema,
  NoCreatureDiedThisTurnConditionSchema,
  NoCreatureAttackedThisTurnConditionSchema,
  SourceWasCastConditionSchema,
  CastOrActivatedFromGraveyardThisTurnConditionSchema,
  TriggeringPlayerHandAtLeastConditionSchema,
  TwoOrMorePlayersLostConditionSchema,
  SelfNotAttackingOrBlockingConditionSchema,
  DoesNotControlRingBearerConditionSchema,
  SelfIsRingBearerConditionSchema,
  RingTemptedAtLeastConditionSchema,
  PlayedLandThisTurnConditionSchema,
  OpponentHasPoisonCountersAtLeastConditionSchema,
  OpponentControlsAtLeastMoreLandsThanYouConditionSchema,
  ControlsCreatureToughnessAtLeastConditionSchema,
  SubtypeCreatureEnteredUnderYourControlThisTurnConditionSchema,
  CreaturesEnteredUnderYourControlThisTurnAtLeastConditionSchema,
  CardTypesInYourGraveyardAtLeastConditionSchema,
  CreatedTokenThisTurnConditionSchema,
  ChosenSiegeModeConditionSchema,
  YourTurnAndOpponentLostLifeThisTurnConditionSchema,
  SelfDealtDamageToOpponentThisTurnConditionSchema,
  TriggeringCreatureEnteredThisTurnConditionSchema,
  YouCreatedTokenThisTurnConditionSchema,
  TriggeringPlayerHandAtMostConditionSchema,
  SelfHasCounterConditionSchema,
  HasMaxSpeedConditionSchema,
  CastFromNonHandConditionSchema,
  PermanentPutIntoGraveyardFromBattlefieldThisTurnConditionSchema,
  ControlsOtherEnchantmentsAtLeastConditionSchema,
  NotDealtCombatDamageSinceLastTurnConditionSchema,
  DeliriumConditionSchema,
  NotTriggeringPlayersTurnConditionSchema,
  ControlsNoUntappedLandsConditionSchema,
  ArtifactEnteredUnderYourControlThisTurnConditionSchema,
  CardLeftYourGraveyardThisTurnConditionSchema,
  TriggeringSpellNoColoredManaSpentConditionSchema,
  TriggeringCreatureHadCountersConditionSchema,
  SourceIsSaddledConditionSchema,
  KickedWithBranchConditionSchema,
  BeforeAttackersDeclaredConditionSchema,
  CombatAfterBlockersDeclaredConditionSchema,
  ControlSameNameLandsAtLeastConditionSchema,
]);

/**
 * What keeps a new member from silently skipping a reader (retired the
 * `ConditionStillHasOneMember` type-level tripwire, `mtg-5adk`/`mtg-jp23`).
 *
 * That tripwire existed because `z.discriminatedUnion` with exactly one
 * option infers `Condition['kind']` to a plain `string`, not a literal type —
 * the standard `switch`/`assertNever` idiom does not compile against a union
 * that is not really a union yet, so nothing stopped a reader from doing
 * direct field access that would silently misread a second member sharing
 * `controlsSubtype`'s field names. `anyCreatureHasCounter` does not share
 * them (`counter` instead of `subtype`/`atLeast`), so every direct-field-access
 * reader from the one-member era would have failed to typecheck the moment
 * this schema gained its second option, before any test ran — and each was
 * converted to real dispatch ahead of that instead, so the failure never
 * happened. The six call sites that read a `Condition` (`conditionHolds` in
 * `packages/kernel/src/characteristics.ts`, `combatConditionHolds` in
 * `packages/kernel/src/combat.ts`, `checkStaticCondition` in
 * `packages/dsl/src/validate/abilities.ts`, `conditionPhrase` in
 * `packages/dsl/src/oracle.ts`, `conditionParams` in
 * `packages/forge-export/src/ability-script.ts`, and `conditionSupply` in
 * `packages/deckbuild/src/deck-context.ts`) are now real
 * `switch`/`assertNever` dispatch, exactly the conversion the tripwire's
 * message described. This sentence said five until `mtg-nhyv.28` added the
 * third member: `conditionSupply` arrived after the list was written and
 * nothing made the prose keep up, which is what a count stated in prose does.
 * The compiler named the sixth reader anyway, which is the property retiring
 * the tripwire was betting on, and named all six again at `mtg-nhyv.76`'s
 * fourth and fifth members without the list above being consulted.
 *
 * With a real multi-member union, `Condition['kind']` is now a literal union
 * of every discriminator above rather than plain `string`,
 * so the standard idiom works
 * on its own terms: a `switch` over `condition.kind` that omits a case leaves
 * `condition` un-narrowed in the `default` arm, `assertNever` demands a
 * `never`, and `tsc` refuses to compile. A separate tripwire type is
 * redundant now that the compiler enforces the real property directly at
 * every call site — `npm run typecheck` is what a third member without a
 * matching `case` fails, not a hand-maintained arithmetic check on
 * `.options.length`.
 */
export type Condition = z.infer<typeof ConditionSchema>;
