/**
 * Card records: a discriminated union on card type, designed for exhaustive
 * `switch` narrowing with a `never` default.
 *
 * Two schema-shape decisions are load-bearing and deliberate:
 *
 * 1. `power`/`toughness` are declared optional on the shared base and
 *    *required* on the creature variant. Legal cards therefore narrow to
 *    `number` on creatures, while illegal input (stats on an instant) still
 *    parses and surfaces as `CREATURE_STATS_ON_NONCREATURE` instead of being
 *    silently stripped.
 * 2. `keywords`/`effects` exist on every variant so per-card-type legality is
 *    a coded structural violation, not an opaque parse error.
 *
 * `oracleText` is an optional *cache* of `renderOracleText(card)`. The
 * structured data is always the source of truth; when the field is present the
 * validators require it to match the renderer exactly.
 */
import { z } from 'zod';
import {
  ChosenXSchema,
  ControllerLifeTotalAmountSchema,
  CountGraveyardCardsSchema,
  FilteredCountSchema,
} from './amount';
import { AbilitySchema, ActivatedAbilitySchema, TriggeredAbilitySchema } from './abilities';
import { CardFilterSchema } from './card-filter';
import { ConditionSchema, CountComparisonSchema } from './condition';
import {
  AddColorsAndCreatureTypeModificationSchema,
  AttacksEachCombatIfAbleModificationSchema,
  BecomesBasicLandTypeModificationSchema,
  AuraStaticModificationSchema,
  BlockOnlyCreaturesWithKeywordModificationSchema,
  DefinePtModificationSchema,
  GrantAnyKeywordModificationSchema,
  GrantKeywordAbilitiesModificationSchema,
  CantAttackModificationSchema,
  CantAttackOrBlockAloneModificationSchema,
  CantBeBlockedModificationSchema,
  CantBlockModificationSchema,
  DamagePreventionModificationSchema,
  SacrificeMatchingSchema,
  StatBonusPerModificationSchema,
  TapMatchingSchema,
} from './ability-shape';
import {
  BasicLandTypeSchema,
  CARD_ID_PATTERN,
  CardKindSchema,
  ColorSchema,
  COLORS,
  FLAVOR_TEXT_MAX_LENGTH,
  GrantableKeywordSchema,
  KeywordSchema,
  ManaColorSchema,
  PRINTED_SUBTYPE_PATTERN,
  RaritySchema,
  SET_CODE_PATTERN,
  SUBTYPE_PATTERN,
  sortColors,
  SupertypeSchema,
} from './vocabulary';
import { hybridPips, manaValue, ManaCostSchema, type ManaCost } from './mana';
import { CardEffectSchema } from './effects';
import { CounterKindSchema } from './counters';
import {
  ConditionalModesSchema,
  EscalateSchema,
  ModalBonusSchema,
  ModeRangeSchema,
  ModesSchema,
  SpreeSchema,
} from './modal';
import { MayChooserSchema } from './may';
import { UnlessClauseSchema } from './unless';
import { CostReductionSchema } from './cost-reduction';
import {
  characteristicPowerToughnessAxes,
  CharacteristicPowerToughnessSchema,
} from './characteristic-values';
import { canonicalJson } from './canonical-json';
import { KeywordAbilitySchema } from './keyword-ability';
import { TargetFilterSchema } from './targets';
import { OverloadProfileSchema } from './overload';
import { CantAttackAuraControllerOrPlaneswalkersSchema } from './combat-restrictions';
export { KeywordAbilitySchema, ProtectionQualitySchema } from './keyword-ability';
export type { KeywordAbility, ProtectionQuality } from './keyword-ability';

export const SetRefSchema = z.strictObject({
  code: z.string().regex(SET_CODE_PATTERN, 'set code must be 3-5 uppercase alphanumerics'),
  collectorNumber: z.int(),
});

export type SetRef = z.infer<typeof SetRefSchema>;

/** Hand-authored engine capacity; generator-facing schemas set their own lower budget. */
export const MAX_CARD_ABILITIES = 4;

/**
 * A source-relative restriction on choosing this permanent as a target.
 *
 * This is not a keyword ability. Gaea's Revenge prints a static rule whose
 * answer depends on the current color of the spell or ability source, from
 * either controller. Keeping it as its own characteristic prevents the rule
 * from acquiring hexproof's opponent-only exception or Protection's damage,
 * blocking, and attachment consequences.
 */
export const TargetingRestrictionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('sourceLacksColor'), color: ColorSchema }),
  z.strictObject({
    kind: z.literal('sourceMatchesColorsAndOpponentController'),
    colors: z.array(ColorSchema).min(1).max(5),
  }),
  z.strictObject({ kind: z.literal('opponentsAbilities') }),
]);

export type TargetingRestriction = z.infer<typeof TargetingRestrictionSchema>;

/**
 * A rule that changes deck legality rather than any game state.
 *
 * It is card-level data instead of an `Ability`: no stack, turn, zone or
 * battlefield event can execute "A deck can have any number ...". The deck
 * builder is the reader and the Oracle renderer is the human-facing proof that
 * the clause was not dropped. Optionality keeps every existing card's parsed
 * shape and fingerprint byte-stable.
 *
 * `canBeYourCommander` is CR 903.3d's "can be your commander" line, which
 * names a legendary planeswalker as a legal commander; validation keeps it on
 * that kind of card and the kernel's Commander setup is its reader.
 */
export const DeckConstructionRuleSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('anyNumberOfThisCard') }),
  z.strictObject({ kind: z.literal('canBeYourCommander') }),
  z.strictObject({ kind: z.literal('upToCopies'), count: z.int().min(1).max(20) }),
]);
export type DeckConstructionRule = z.infer<typeof DeckConstructionRuleSchema>;

/**
 * A card action available during the pregame procedure because this card is in
 * its owner's opening hand.
 *
 * Card-level data rather than an `Ability`: it is used before the first turn,
 * while the card is in hand, and never goes on the stack. The one member is the
 * shared Leyline rule. Keeping it as a discriminated union makes later opening-
 * hand actions (reveal, exile, or conditional actions such as Gemstone
 * Caverns) additive without turning this member into a bag of nullable fields.
 * The independently declared set-generator card schemas expose no matching
 * field, so this remains hand-authored engine vocabulary.
 */
export const OpeningHandActionSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('beginOnBattlefield'),
    printedSourceReference: z.literal('thisCard').optional(),
  }),
  z.strictObject({
    kind: z.literal('revealForOpeningEffect'),
    effect: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('counterFirstOpponentSpellUnlessPays'), generic: z.int().min(1) }),
      z.strictObject({ kind: z.literal('firstUpkeepEachOpponentMills'), count: z.int().min(1) }),
      z.strictObject({
        kind: z.literal('firstUpkeepEachOpponentLosesLifeGainTotal'),
        amount: z.int().min(1),
      }),
      z.strictObject({
        kind: z.literal('firstUpkeepCreateToken'),
        name: z.string().min(1),
        power: z.int().min(0),
        toughness: z.int().min(1),
        colors: z.array(ColorSchema),
        subtypes: z.array(z.string().min(1)).min(1),
        keywords: z.array(KeywordSchema),
      }),
      z.strictObject({
        kind: z.literal('yourFirstMainPhaseAddMana'),
        produces: z.array(ManaColorSchema).min(1),
      }),
    ]),
  }),
  z.strictObject({
    kind: z.literal('nonStartingPlayerBeginOnBattlefieldWithCounter'),
    counter: CounterKindSchema,
  }),
]);
export type CardOpeningHandAction = z.infer<typeof OpeningHandActionSchema>;

const permanentOpeningHandShape = {
  openingHandAction: OpeningHandActionSchema.optional(),
};

/** Turn-state or combat conditions unlocking a conditional alternative cost (e.g. Traps, Commander free spells). */
export const AlternativeCostConditionSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('opponentCreaturesEnteredThisTurnAtLeast'),
    count: z.int().min(1).max(10),
  }),
  z.strictObject({
    kind: z.literal('attackingCreaturesAtLeast'),
    count: z.int().min(1).max(10),
  }),
  z.strictObject({
    kind: z.literal('attackingCreaturesExactly'),
    count: z.int().min(1).max(10),
  }),
  z.strictObject({
    kind: z.literal('opponentDrewCardsThisTurnAtLeast'),
    count: z.int().min(1).max(10),
  }),
  z.strictObject({
    kind: z.literal('opponentCastSpellsThisTurnAtLeast'),
    count: z.int().min(1).max(10),
  }),
  z.strictObject({ kind: z.literal('opponentSearchedLibraryThisTurn') }),
  z.strictObject({ kind: z.literal('opponentGainedLifeThisTurn') }),
  z.strictObject({
    kind: z.literal('opponentCardsPutIntoGraveyardThisTurnAtLeast'),
    count: z.int().min(1).max(10),
  }),
  z.strictObject({
    kind: z.literal('dealtDamageByCreaturesThisTurnAtLeast'),
    count: z.int().min(1).max(10),
  }),
  z.strictObject({
    kind: z.literal('opponentLandsEnteredThisTurnAtLeast'),
    count: z.int().min(1).max(10),
  }),
  z.strictObject({
    kind: z.literal('opponentArtifactsEnteredThisTurnAtLeast'),
    count: z.int().min(1).max(10),
  }),
  z.strictObject({ kind: z.literal('noncreaturePermanentDestroyedByOpponentThisTurn') }),
  z.strictObject({ kind: z.literal('creatureSpellCounteredByOpponentThisTurn') }),
  z.strictObject({
    kind: z.literal('opponentControlsSubtypeAndYouControlSubtype'),
    opponentSubtype: BasicLandTypeSchema,
    yourSubtype: BasicLandTypeSchema,
  }),
  z.strictObject({
    kind: z.literal('attackingCreatureMatches'),
    colors: z.array(ColorSchema).min(1).max(5).optional(),
    keywords: z.array(KeywordSchema).min(1).max(3).optional(),
  }),
  z.strictObject({
    kind: z.literal('opponentCreatureOfColorEnteredThisTurn'),
    color: ColorSchema,
  }),
  z.strictObject({
    kind: z.literal('opponentCastSpellOfColorThisTurn'),
    color: ColorSchema,
  }),
  z.strictObject({
    kind: z.literal('youDiscardedCardThisTurn'),
  }),
  z.strictObject({ kind: z.literal('always') }),
  z.strictObject({ kind: z.literal('controlsCommander') }),
  z.strictObject({ kind: z.literal('firstSpellCastThisGame') }),
  z.strictObject({ kind: z.literal('yourTurn') }),
  z.strictObject({
    kind: z.literal('controlsBasicLandType'),
    subtype: BasicLandTypeSchema,
  }),
  z.strictObject({
    kind: z.literal('youCastSpellOfColorThisTurn'),
    color: ColorSchema,
  }),
  z.strictObject({
    kind: z.literal('opponentCastMatchingSpellThisTurn'),
    color: ColorSchema.optional(),
    cardTypes: z
      .array(z.enum(['instant', 'sorcery', 'creature', 'artifact', 'enchantment', 'planeswalker']))
      .min(1)
      .max(4),
  }),
]);
export type AlternativeCostCondition = z.infer<typeof AlternativeCostConditionSchema>;

/**
 * Hand-authored CR 118.9 alternative casting costs supported by the native kernel.
 *
 * CR 118.9 replaces the spell's printed mana cost rather than reducing it. The
 * independently declared model card schemas have no corresponding field.
 */
export const SacrificeAlternativeCostSchema = z.strictObject({
  /**
   * Optional only so the pre-Batch-4 shape `{ payLife, sacrificeMatching }`
   * still validates: the immutable M11/M13 checkpoint anchor
   * (`m11-m13-audited-checkpoints-v3.json`) stores Demon of Death's Gate that
   * way and its raw bytes cannot be rewritten. Every arm is read by
   * `kind === 'conditionalMana'` rather than `kind === 'sacrifice'`, so the
   * absent kind means the sacrifice cost.
   */
  kind: z.literal('sacrifice').optional(),
  condition: AlternativeCostConditionSchema.optional(),
  payLife: z.int().min(1).optional(),
  sacrificeMatching: SacrificeMatchingSchema.extend({ count: z.int().min(1).max(4) }),
});

export const ConditionalManaAlternativeCostSchema = z.strictObject({
  kind: z.literal('conditionalMana'),
  condition: AlternativeCostConditionSchema,
  mana: ManaCostSchema,
  withoutPayingManaCost: z.literal(true).optional(),
  printedItInsteadOfThisSpell: z.literal(true).optional(),
});

export const PayLifeAlternativeCostSchema = z.strictObject({
  kind: z.literal('payLife'),
  payLife: z.int().min(1).max(20),
  condition: AlternativeCostConditionSchema.optional(),
});

export const ExileFromHandAlternativeCostSchema = z.strictObject({
  kind: z.literal('exileFromHand'),
  color: ColorSchema,
  /** CR 118.9: number of matching cards exiled from hand (default 1; 2 for Commandeer/Sunscour/Allosaurus Rider). */
  count: z.int().min(1).max(4).optional(),
  /** CR 107.3c: X equals the exiled card's mana value (Shoal cycle). */
  manaValueEqualsX: z.literal(true).optional(),
  /** CR 118.9: additional life payment paired with exiling a card from hand (e.g. Force of Will). */
  payLife: z.int().min(1).max(20).optional(),
  /** CR 118.9: alternative cost restricted to opponents' turns (e.g. Force of Negation cycle). */
  notYourTurn: z.literal(true).optional(),
});

export const ReturnPermanentToHandAlternativeCostSchema = z.strictObject({
  kind: z.literal('returnPermanentToHand'),
  filter: TargetFilterSchema,
  count: z.int().min(1).max(4),
  mana: ManaCostSchema.optional(),
});

export const ManaAndTapMatchingAlternativeCostSchema = z.strictObject({
  kind: z.literal('manaAndTapMatching'),
  condition: AlternativeCostConditionSchema.optional(),
  mana: ManaCostSchema.refine((cost) => !cost.hasX, { message: 'alternative mana cost cannot contain X' }),
  tapMatching: TapMatchingSchema,
});

export const SpellAlternativeCostSchema = z.union([
  SacrificeAlternativeCostSchema,
  ConditionalManaAlternativeCostSchema,
  PayLifeAlternativeCostSchema,
  ExileFromHandAlternativeCostSchema,
  ReturnPermanentToHandAlternativeCostSchema,
  ManaAndTapMatchingAlternativeCostSchema,
]);

export type SpellAlternativeCost = z.infer<typeof SpellAlternativeCostSchema>;

/** A spell-level prohibition evaluated against the casting player's own turns. */
export const CastingRestrictionSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('prohibitedPlayerTurns'),
    turns: z
      .array(z.int().min(1).max(20))
      .min(1)
      .max(6)
      .refine((turns) => turns.every((turn, index) => index === 0 || turn > (turns[index - 1] ?? 0)), {
        message: 'prohibited player turns must be strictly increasing',
      }),
  }),
  z.strictObject({
    kind: z.literal('onlyIfControlsLegendaryCreatureOrPlaneswalker'),
    printedReminder: z.literal(true).optional(),
  }),
  z.strictObject({ kind: z.literal('onlyIf'), condition: ConditionSchema }),
]);

export type CastingRestriction = z.infer<typeof CastingRestrictionSchema>;

export const KickerSchema = z.strictObject({
  cost: ManaCostSchema.refine((cost) => !cost.hasX, { message: 'a kicker cost cannot contain X' }),
  /** CR 702.33a: optional second kicker cost for `Kicker {A} and/or {B}` cards (e.g. Archangel of Wrath, Battlemages, Volvers). */
  secondCost: ManaCostSchema.refine((cost) => !cost.hasX, {
    message: 'a kicker cost cannot contain X',
  }).optional(),
  nonManaCost: z.strictObject({ tapMatching: TapMatchingSchema }).optional(),
  /** CR 702.33a: optional non-mana sacrifice kicker cost (e.g. Kicker—Sacrifice a creature). */
  sacrificeMatching: SacrificeMatchingSchema.optional(),
  multi: z.literal(true).optional(),
  /** CR 702.33a / Thieving Skydiver: `Kicker {X}. X can't be 0.` (encoded as `cost: {1}` repeated `kicked = X >= 1` times). */
  xCantBeZero: z.literal(true).optional(),
  printedReminder: z.literal(true).optional(),
});

export type Kicker = z.infer<typeof KickerSchema>;

export const SelfCostReductionSchema = z
  .strictObject({
    amount: z.int().min(1).max(20),
    /** When present, reduces one colored mana symbol per increment instead of generic mana. */
    colored: ColorSchema.optional(),
    abilityWord: z.string().min(1).optional(),
    condition: ConditionSchema.optional(),
    forEach: FilteredCountSchema.optional(),
    /** CR 601.2f: cost reduction for each card cycled or discarded by controller this turn (e.g. Hollow One). */
    forEachDiscardedThisTurn: z.literal(true).optional(),
    /** CR 601.2f / 205.2a: cost reduction for each distinct card type among cards in your graveyard (Emrakul, the Promised End). */
    forEachCardTypeInYourGraveyard: z.literal(true).optional(),
    /** CR 601.2f: cost reduction for each attacking creature you control (Embercleave). */
    forEachAttackingCreature: z.literal(true).optional(),
    /** CR 601.2f: cost reduction for each attacking creature (Stone Idol Trap). */
    forEachAttackingCreatureAny: z.literal(true).optional(),
    /** CR 601.2f: cost reduction for each creature you attacked with this turn (Search Party Captain). */
    forEachCreatureYouAttackedWithThisTurn: z.literal(true).optional(),
    /** CR 702.41: Affinity for <plural> (paired with `forEach` for generic cost reduction). */
    affinityLabel: z
      .string()
      .regex(/^[A-Za-z][A-Za-z ]{1,30}$/u)
      .optional(),
    /** CR 601.2f: cost reduction for each 1 life you gained this turn (Licia, Sanguine Tribune). */
    forEachLifeGainedThisTurn: z.literal(true).optional(),
    /** CR 601.2f / Domain: cost reduction for each basic land type among lands you control (Leyline Binding). */
    forEachBasicLandType: z.literal(true).optional(),
    /** CR 601.2f: cost reduction conditioned on targeting a controlled permanent of this subtype. */
    ifTargetsControlledSubtype: z.string().min(1).max(40).optional(),
    /** CR 601.2f: cost reduction conditioned on targeting a tapped creature or permanent. */
    ifTargetsTapped: z.enum(['creature', 'permanent']).optional(),
    /** Reduces cost if the spell targets a spell or ability targeting a controlled creature with at least this power. */
    targetsSpellOrAbilityTargetingControlledCreatureMinPower: z.int().min(1).optional(),
    /** CR 700.5: reduces generic cost by your devotion to this color (e.g. Marshmist Titan). */
    devotion: ColorSchema.optional(),
    /** CR 601.2f: reduces generic cost by the greatest power among creatures you control (e.g. The Great Henge). */
    greatestControlledCreaturePower: z.literal(true).optional(),
    /** CR 702.124: Undaunted — This spell costs {1} less to cast for each opponent. */
    undaunted: z.literal(true).optional(),
    printedReminder: z.literal(true).optional(),
  })
  .refine(
    (reduction) =>
      [
        reduction.condition !== undefined,
        reduction.forEach !== undefined,
        reduction.forEachDiscardedThisTurn !== undefined,
        reduction.forEachCardTypeInYourGraveyard !== undefined,
        reduction.forEachAttackingCreature !== undefined,
        reduction.forEachAttackingCreatureAny !== undefined,
        reduction.forEachCreatureYouAttackedWithThisTurn !== undefined,
        reduction.forEachLifeGainedThisTurn !== undefined,
        reduction.forEachBasicLandType !== undefined,
        reduction.ifTargetsControlledSubtype !== undefined,
        reduction.ifTargetsTapped !== undefined,
        reduction.targetsSpellOrAbilityTargetingControlledCreatureMinPower !== undefined,
        reduction.devotion !== undefined,
        reduction.greatestControlledCreaturePower !== undefined,
        reduction.undaunted !== undefined,
      ].filter(Boolean).length === 1,
    {
      message:
        'a self cost reduction names exactly one of condition, forEach, forEachDiscardedThisTurn, forEachAttackingCreature, ifTargetsControlledSubtype, devotion, greatestControlledCreaturePower, undaunted, or target predicate',
    },
  );

/** CR 601.3b: conditional permission to cast this spell as though it had flash. */
export const ConditionalFlashSchema = z.strictObject({
  condition: ConditionSchema,
  abilityWord: z.string().min(1).optional(),
  printedFlashReminder: z.literal(true).optional(),
});

export type ConditionalFlash = z.infer<typeof ConditionalFlashSchema>;

/** CR 601.3b: permission to cast this spell as though it had flash by paying an additional mana cost. */
export const FlashWithAdditionalCostSchema = z.strictObject({
  mana: ManaCostSchema.refine((cost) => !cost.hasX, { message: 'flash additional cost cannot contain X' }),
  printedFlashReminder: z.literal(true).optional(),
});

export type FlashWithAdditionalCost = z.infer<typeof FlashWithAdditionalCostSchema>;

export const SpellExileFromGraveyardCostSchema = z.strictObject({
  count: z.int().min(1).max(6),
  filter: CardFilterSchema.optional(),
});

export type SpellExileFromGraveyardCost = z.infer<typeof SpellExileFromGraveyardCostSchema>;

/**
 * CR 118.8: an additional non-mana cost paid as a spell is cast.
 */
export const SpellAdditionalCostSchema = z.union([
  z.strictObject({
    sacrificeMatching: SacrificeMatchingSchema.extend({ count: z.int().min(1).max(4) }),
  }),
  z.strictObject({
    sacrificeXMatching: TargetFilterSchema,
  }),
  z.strictObject({
    returnMatchingToHand: SacrificeMatchingSchema.extend({ count: z.int().min(1).max(4) }),
  }),
  z.strictObject({
    tapMatching: z.strictObject({
      count: z.int().min(1).max(6),
      filter: TargetFilterSchema,
    }),
  }),
  z.strictObject({ discard: z.int().min(1).max(4) }),
  z.strictObject({ discardMatching: CardFilterSchema }),
  z.strictObject({ revealMatching: CardFilterSchema }),
  z.strictObject({
    revealMatchingOrPay: z.strictObject({
      filter: CardFilterSchema,
      mana: ManaCostSchema,
    }),
  }),
  z.strictObject({
    revealMatchingOrPayMana: z.strictObject({
      filter: CardFilterSchema,
      mana: ManaCostSchema,
    }),
  }),
  z.strictObject({
    returnPermanentToHand: z.strictObject({
      filter: CardFilterSchema,
    }),
  }),
  z.strictObject({ exileCardsFromGraveyard: z.literal('X') }),
  z.strictObject({ payXLife: z.literal(true) }),
  z.strictObject({ exileFromGraveyard: SpellExileFromGraveyardCostSchema }),
  z.strictObject({
    tapAnyNumberOfMatching: z.strictObject({ filter: TargetFilterSchema }),
  }),
  z.strictObject({
    discardOrPayLife: z.strictObject({
      discard: z.int().min(1).max(4),
      life: z.int().min(1).max(20),
    }),
  }),
  z.strictObject({
    optionalSacrificeAnyNumberForManaReduction: z.strictObject({
      filter: TargetFilterSchema,
      reductionPerSacrificed: z.int().min(1).max(4),
    }),
  }),
  z.strictObject({
    optionalExileFromGraveyardForManaReduction: z.strictObject({
      filter: TargetFilterSchema,
      reductionPerExiled: z.int().min(1).max(4),
    }),
  }),
  z.strictObject({ optionalRevealFromHand: CardFilterSchema }),
  /** CR 118.8 / Bone Shards: sacrifice a creature or discard a card as an additional cost. */
  z.strictObject({ sacrificeCreatureOrDiscard: z.literal(true) }),
]);

export type SpellAdditionalCost = z.infer<typeof SpellAdditionalCostSchema>;

/** CR 601.3: permission to cast this card from your graveyard, optionally conditioned. */
export const CastFromGraveyardSchema = z.strictObject({
  condition: ConditionSchema.optional(),
  /** CR 601.3: also castable from exile (Squee, the Immortal). */
  alsoFromExile: z.literal(true).optional(),
  /** CR 118.9: alternative mana + creature-sacrifice cost when cast from graveyard (e.g. Scourge of Nel Toth). */
  altManaCost: ManaCostSchema.refine((cost) => !cost.hasX, {
    message: 'a graveyard alternative mana cost cannot contain X',
  }).optional(),
  sacrificeCreatures: z.int().min(1).max(4).optional(),
});

export type CastFromGraveyard = z.infer<typeof CastFromGraveyardSchema>;

/** CR 702.27: optional additional cost paid on cast to return the resolving spell to hand. */
export const BuybackCostSchema = z
  .strictObject({
    mana: ManaCostSchema.refine((cost) => !cost.hasX, {
      message: 'a buyback cost cannot contain X',
    }).optional(),
    payLife: z.int().min(1).max(20).optional(),
    sacrificeMatching: SacrificeMatchingSchema.extend({ count: z.int().min(1).max(4) }).optional(),
    discard: z.int().min(1).max(4).optional(),
    printedReminder: z.literal(true).optional(),
  })
  .refine(
    (cost) =>
      cost.mana !== undefined ||
      cost.payLife !== undefined ||
      cost.sacrificeMatching !== undefined ||
      cost.discard !== undefined,
    { message: 'a buyback cost must specify at least one payment component' },
  );

export type BuybackCost = z.infer<typeof BuybackCostSchema>;

/** CR 702.138: alternative graveyard casting cost paying mana and exiling other graveyard cards. */
export const EscapeCostSchema = z.strictObject({
  mana: ManaCostSchema.refine((cost) => !cost.hasX, { message: 'an escape cost cannot contain X' }),
  exileCount: z.int().min(1).max(20),
  exileControlledLand: z.literal(true).optional(),
  /** CR 702.138 / Nethergoyf: exile any number of other graveyard cards with four or more card types among them. */
  exileFourCardTypes: z.literal(true).optional(),
  printedReminder: z.literal(true).optional(),
});

export type EscapeCost = z.infer<typeof EscapeCostSchema>;

/** CR 702.34: non-mana payment components paired with `flashback` mana cost. */
export const FlashbackExtraCostSchema = z
  .strictObject({
    payLife: z.int().min(1).max(20).optional(),
    sacrificeMatching: SacrificeMatchingSchema.extend({ count: z.int().min(1).max(4) }).optional(),
    tapMatching: z
      .strictObject({
        count: z.int().min(1).max(6),
        filter: TargetFilterSchema,
      })
      .optional(),
    discard: z.int().min(1).max(6).optional(),
    /** CR 702.34a + CR 903.3: Visions cycle — costs {X} less where X is greatest MV of an owned commander. */
    commanderDiscount: z.literal(true).optional(),
    /** CR 702.34a: Conflagrate — Discard X cards. */
    discardChosenX: z.literal(true).optional(),
    /** CR 702.34a: Firecat Blitz — Sacrifice X <Subtype>s. */
    sacrificeSubtypeChosenX: z
      .string()
      .regex(/^[A-Z][a-z]+$/u)
      .optional(),
    /** CR 702.34a: Flash of Insight / Summons of Saruman — Exile X [color] cards from your graveyard. */
    exileGraveyardChosenX: z
      .strictObject({
        color: ColorSchema.optional(),
        printedSelfExcludeReminder: z.literal(true).optional(),
      })
      .optional(),
    /** CR 702.34a: Light Up the Night — Remove X loyalty counters from among planeswalkers you control (X != 0). */
    removeLoyaltyCountersChosenX: z.literal(true).optional(),
  })
  .refine(
    (cost) =>
      cost.payLife !== undefined ||
      cost.sacrificeMatching !== undefined ||
      cost.tapMatching !== undefined ||
      cost.discard !== undefined ||
      cost.commanderDiscount === true ||
      cost.discardChosenX === true ||
      cost.sacrificeSubtypeChosenX !== undefined ||
      cost.exileGraveyardChosenX !== undefined ||
      cost.removeLoyaltyCountersChosenX === true,
    { message: 'flashbackCost must specify a non-mana payment component' },
  );

export type FlashbackExtraCost = z.infer<typeof FlashbackExtraCostSchema>;

const castableCostShape = {
  selfCostReduction: SelfCostReductionSchema.optional(),
  conditionalFlash: ConditionalFlashSchema.optional(),
  flashWithAdditionalCost: FlashWithAdditionalCostSchema.optional(),
  kicker: KickerSchema.optional(),
  buyback: BuybackCostSchema.optional(),
  escape: EscapeCostSchema.optional(),
  additionalCost: SpellAdditionalCostSchema.optional(),
  castFromGraveyard: CastFromGraveyardSchema.optional(),
  alternativeCost: SpellAlternativeCostSchema.optional(),
  /** Hand-authored engine vocabulary; independently declared model cards cannot emit it. */
  castingRestriction: CastingRestrictionSchema.optional(),
  convoke: z.literal(true).optional(),
  /** CR 702.66: each graveyard card exiled while casting pays for {1} of generic mana. */
  delve: z.literal(true).optional(),
  /**
   * CR 702.114a: Devoid, a characteristic-defining ability that makes the card
   * colorless in every zone (CR 604.3). `colors` is then empty while the colored
   * `manaCost` is kept, so casting it still needs that mana and its color
   * identity (CR 903.4) still reads the cost's symbols.
   */
  devoid: z.literal(true).optional(),
  /** CR 702.126: each untapped artifact tapped while casting pays for {1} of generic mana. */
  improvise: z.literal(true).optional(),
  /** CR 702.166: optional additional cost to sacrifice an artifact, enchantment, or token as you cast this spell. */
  bargain: z.literal(true).optional(),
  /** "Spend only black mana on X": the X part of the cost can be paid only with this color. */
  xSpendColor: ColorSchema.optional(),
  /**
   * Source-faithful face presentation for the uncommon cards that print the
   * payment gloss above their rules text. The symbol and colors are derived
   * from the structured cost; no authored prose can disagree with the cost.
   * Independently declared model card schemas expose no matching field.
   */
  /** CR 118.6: absent/unpayable mana cost (Suspend 0-cost cards, Asmoranomardicadaistinaculdacar). Stored with canonical zero manaCost. */
  noManaCost: z.literal(true).optional(),
  /** CR 204: printed color indicator establishing colors on a {0}-cost or no-mana-cost spell/permanent. */
  colorIndicator: z.literal(true).optional(),
  printedHybridManaReminder: z.literal(true).optional(),
  printedHybridManaReminderRow: z.literal(true).optional(),
};

export const PRINTED_KEYWORD_REMINDERS = {
  cascade: [
    'Cascade',
    'When you cast this spell, exile cards from the top of your library until you exile a nonland card that costs less. You may cast it without paying its mana cost. Put the exiled cards on the bottom in a random order.',
  ],
  doubleCascade: [
    'Cascade, cascade',
    'When you cast this spell, exile cards from the top of your library until you exile a nonland card that costs less. You may cast it without paying its mana cost. Put the exiled cards on the bottom in a random order. Then do it again.',
  ],
  umbraArmor: [
    'Umbra armor',
    'If enchanted creature would be destroyed, instead remove all damage from it and destroy this Aura.',
  ],
  persist: [
    'Persist',
    "When this creature dies, if it had no -1/-1 counters on it, return it to the battlefield under its owner's control with a -1/-1 counter on it.",
  ],
  undying: [
    'Undying',
    "When this creature dies, if it had no +1/+1 counters on it, return it to the battlefield under its owner's control with a +1/+1 counter on it.",
  ],
  livingWeapon: [
    'Living weapon',
    'When this Equipment enters, create a 0/0 black Phyrexian Germ creature token, then attach this to it.',
  ],
  forMirrodin: [
    'For Mirrodin!',
    'When this Equipment enters, create a 2/2 red Rebel creature token, then attach this to it.',
  ],
  jobSelect: [
    'Job select',
    'When this Equipment enters, create a 1/1 colorless Hero creature token, then attach this to it.',
  ],
  flying: ['Flying', "This creature can't be blocked except by creatures with flying or reach."],
  flyingFirstStrike: [
    'Flying, first strike',
    "This creature can't be blocked except by creatures with flying or reach, and it deals combat damage before creatures without first strike.",
  ],
  flyingVigilance: [
    'Flying, vigilance',
    "This creature can't be blocked except by creatures with flying or reach, and attacking doesn't cause this creature to tap.",
  ],
  vigilanceAfterFlying: ['Flying, vigilance', "Attacking doesn't cause this creature to tap."],
  trample: [
    'Trample',
    "This creature can deal excess combat damage to the player or planeswalker it's attacking.",
  ],
  tramplePlayerHeIsAttacking: [
    'Trample',
    "This creature can deal excess combat damage to the player he's attacking.",
  ],
  deathtouch: ['Deathtouch', 'Any amount of damage this deals to a creature is enough to destroy it.'],
  defender: ['Defender', "This creature can't attack."],
  fear: ['Fear', "This creature can't be blocked except by artifact creatures and/or black creatures."],
  defenderFlying: ['Defender, flying', "This creature can't attack, and it can block creatures with flying."],
  changeling: ['Changeling', 'This card is every creature type.'],
  delve: ['Delve', 'Each card you exile from your graveyard while casting this spell pays for {1}.'],
  improvise: [
    'Improvise',
    "Your artifacts can help cast this spell. Each artifact you tap after you're done activating mana abilities pays for {1}.",
  ],
  convoke: [
    'Convoke',
    "Your creatures can help cast this spell. Each creature you tap while casting this spell pays for {1} or one mana of that creature's color.",
  ],
  battleCry: [
    'Battle cry',
    'Whenever this creature attacks, each other attacking creature gets +1/+0 until end of turn.',
  ],
  soulbond: [
    'Soulbond',
    'You may pair this creature with another unpaired creature when either enters. They remain paired for as long as you control both of them.',
  ],
  exalted: [
    'Exalted',
    'Whenever a creature you control attacks alone, that creature gets +1/+1 until end of turn.',
  ],
  doubleStrike: ['Double strike', 'This creature deals both first-strike and regular combat damage.'],
  firstStrike: ['First strike', 'This creature deals combat damage before creatures without first strike.'],
  flash: ['Flash', 'You may cast this spell any time you could cast an instant.'],
  haste: ['Haste', 'This creature can attack and {T} as soon as it comes under your control.'],
  hasteAsSoonAsHeComesUnderYourControl: [
    'Haste',
    'This creature can attack and {T} as soon as he comes under your control.',
  ],
  hexproof: ['Hexproof', "This creature can't be the target of spells or abilities your opponents control."],
  intimidate: [
    'Intimidate',
    "This creature can't be blocked except by artifact creatures and/or creatures that share a color with it.",
  ],
  affinityArtifacts: [
    'Affinity for artifacts',
    'This spell costs {1} less to cast for each artifact you control.',
  ],
  lifelink: ['Lifelink', 'Damage dealt by this creature also causes you to gain that much life.'],
  menace: ['Menace', "This creature can't be blocked except by two or more creatures."],
  reach: ['Reach', 'This creature can block creatures with flying.'],
  swampwalk: ['Swampwalk', "This creature can't be blocked as long as defending player controls a Swamp."],
  islandwalk: [
    'Islandwalk',
    "This creature can't be blocked as long as defending player controls an Island.",
  ],
  shroud: ['Shroud', "This creature can't be the target of spells or abilities."],
  vigilance: ['Vigilance', "Attacking doesn't cause this creature to tap."],
  indestructibleArtifact: ['Indestructible', 'Effects that say "destroy" don\'t destroy this artifact.'],
  indestructibleEquipment: ['Indestructible', 'Effects that say "destroy" don\'t destroy this Equipment.'],
  indestructibleCreature: [
    'Indestructible',
    'Damage and effects that say "destroy" don\'t destroy this creature. If its toughness is 0 or less, it still dies.',
  ],
  indestructibleCreatureGraveyard: [
    'Indestructible',
    "Damage and effects that say \"destroy\" don't destroy this creature. If its toughness is 0 or less, it's still put into its owner's graveyard.",
  ],
  infect: [
    'Infect',
    'This creature deals damage to creatures in the form of -1/-1 counters and to players in the form of poison counters.',
  ],
  protectionFromBlue: [
    'Protection from blue',
    "This creature can't be blocked, targeted, dealt damage, or enchanted by anything blue.",
  ],
  rebound: [
    'Rebound',
    'If you cast this spell from your hand, exile it as it resolves. At the beginning of your next upkeep, you may cast this card from exile without paying its mana cost.',
  ],
  intimidateShared: [
    'intimidate',
    "A creature with intimidate can't be blocked except by artifact creatures and/or creatures that share a color with it.",
  ],
  cipher: [
    'Cipher',
    'Then you may exile this spell card encoded on a creature you control. Whenever that creature deals combat damage to a player, its controller may cast a copy of the encoded card without paying its mana cost.',
  ],
} as const;

const baseShape = {
  id: z.string().regex(CARD_ID_PATTERN, 'card id must be a lowercase slug'),
  name: z.string().min(1).max(80),
  rarity: RaritySchema,
  set: SetRefSchema,
  colors: z.array(ColorSchema).default([]),
  supertypes: z.array(SupertypeSchema).default([]),
  subtypes: z.array(z.string()).default([]),
  keywords: z.array(KeywordSchema).default([]),
  keywordAbilities: z.array(KeywordAbilitySchema).max(6).optional(),
  printedProtectionColorReminder: z.literal(true).optional(),
  printedKeywordReminders: z
    .array(z.enum(Object.keys(PRINTED_KEYWORD_REMINDERS) as (keyof typeof PRINTED_KEYWORD_REMINDERS)[]))
    .max(3)
    .optional(),
  /**
   * Source-faithful grouping and order for printed keyword lines.
   *
   * The rules meaning remains in `keywords` and `keywordAbilities`; this
   * optional view may only rearrange those exact entries. Generated cards omit
   * it and retain the canonical renderer order. Exact reference translations
   * use it when Oracle groups two vocabularies on one line or chooses a
   * card-specific order such as "Reach, trample".
   */
  keywordLineGroups: z
    .array(
      z
        .array(z.union([KeywordSchema, KeywordAbilitySchema]))
        .min(1)
        .max(6),
    )
    .min(1)
    .max(6)
    .optional(),
  /**
   * Static targeting rules carried as copiable characteristics. The generator
   * schemas have no corresponding field; exact reference cards author them by
   * hand. An array admits independently printed restrictions without making a
   * later second rule a schema migration.
   */
  targetingRestrictions: z.array(TargetingRestrictionSchema).max(COLORS.length).optional(),
  effects: z.array(CardEffectSchema).default([]),
  /**
   * CR 700.2's "Choose one —" family: a modal spell's effects, one list per
   * mode, printed in place of the fixed `effects` list above. `checkEffects`
   * refuses a card that carries both, and refuses `modes` on anything that
   * is not a spell for the same reason it refuses `effects` there. See
   * `modal.ts` for the bound and why this lives beside `effects` rather than
   * inside the `Effect` union.
   */
  modes: ModesSchema.optional(),
  /** Absent for the ordinary choose-one mode list. */
  modeRange: ModeRangeSchema.optional(),
  /**
   * CR 601.2c's "you may" clause: whether the spell's own `effects` (or, on a
   * modal spell, the chosen mode's) resolve at all is a yes/no asked of the
   * named player as the spell resolves, before any of them apply. `checkEffects`
   * refuses this on anything that is not a spell, and refuses it alongside
   * `modes` on the same card, for the reasons `may.ts` gives at length.
   */
  may: MayChooserSchema.optional(),
  /**
   * CR 118.8's alternative cost printed as a clause: the player the spell is
   * aimed at is offered a price to stop it, and pays or does not as the spell
   * resolves. `checkEffects` refuses it on anything that is not a spell,
   * alongside `modes` or `may`, on a spell printing more than one effect, and
   * on a payer word the card's own target kind cannot be read off. `unless.ts`
   * gives each of those bounds and why the payer is a word rather than a
   * player.
   */
  unless: UnlessClauseSchema.optional(),
  /**
   * CR 113 abilities printed on the card. Legal only on permanents that stay on
   * the battlefield; `checkAbilities` enforces that per card kind, the way
   * `checkEffects` enforces the spell-only rule for `effects`.
   * `MAX_CARD_ABILITIES` is the hand-authored engine envelope; model-facing
   * schemas remain narrower where their set-design budget calls for it.
   */
  abilities: z.array(AbilitySchema).max(MAX_CARD_ABILITIES).default([]),
  /**
   * CR 601.2f: while this permanent is on the battlefield, spells of the
   * named class cost less for its controller to cast. `null` is an ordinary
   * card, the same convention `ObjectFilter` (`@mtg/kernel`) uses: present
   * and nullable rather than optional, so a card record stays free of
   * `undefined` and canonicalizes and clones cleanly. Legal only on the
   * permanents `checkCostReduction` allows — the same restriction
   * `checkPlacement` states for `abilities`, for the same reason.
   */
  costReduction: CostReductionSchema.nullable().default(null),
  deckConstruction: DeckConstructionRuleSchema.optional(),
  /**
   * CR 101.2 / 701.5: an attempt to counter this object while it is a spell
   * does nothing.
   *
   * Card-level data rather than an effect, because it changes what another
   * spell or ability may do to this one on the stack; it is never something
   * this card performs as it resolves. Optionality preserves every existing
   * card fingerprint. The independently declared model card schemas expose no
   * corresponding field, so this remains hand-authored without a generator
   * guard that could drift.
   */
  cannotBeCountered: z.literal(true).optional(),
  cannotBeCounteredIf: z
    .strictObject({
      condition: ConditionSchema,
      abilityWord: z.string().min(1).optional(),
    })
    .optional(),
  oracleText: z.string().optional(),
  /**
   * The card's flavor text: prose, set in italics at the foot of the text box,
   * printed on the cards that have room left for it.
   *
   * **Optional, and its absence is an ordinary card rather than a finding.**
   * Every set committed to this repository predates the field and none of them
   * carries it; `checkFlavorText` has nothing to say about a card without one,
   * and `@mtg/ui`'s `textBoxBlocks` simply omits the block.
   *
   * It is not part of `renderOracleText` and never will be, for the reason
   * `reminder.ts` gives at length about reminder text: the oracle string is what
   * the New World Order gate counts, what Forge transpiles and what `oracleText`
   * is validated against, and flavor text is none of those. It is also outside
   * the card's fingerprint, because two cards whose rules are identical are the
   * same card design however differently they are flavored.
   */
  flavorText: z.string().min(1).max(FLAVOR_TEXT_MAX_LENGTH).optional(),
  power: z.int().optional(),
  toughness: z.int().optional(),
  characteristicPowerToughness: CharacteristicPowerToughnessSchema.optional(),
};

/**
 * The one CR 614.1c entry replacement any permanent may print on itself.
 *
 * It is not land-shaped and never was. Counted over the 38,623-card store,
 * "enters (the battlefield) tapped" is a self-replacement on 592 lands, 61
 * noncreature artifacts and 54 creatures, and the artifacts are the reason it
 * matters here: a turn of tempo is what pays for a two-mana rock (Coldsteel
 * Heart, the Diamonds, Guardian Idol), so a set that cannot print the clause
 * cannot price the rock. The field lived on `LandCardSchema` alone until
 * `mtg-hgmz`; the kernel's replacement machinery never asked which card kind
 * produced the modification, so the schema was the whole of the limit.
 *
 * Enchantments do not carry it, and the reason is a count rather than a
 * symmetry: zero of the 38,623 print it on themselves. The four
 * enchantment-typed cards whose text contains the phrase are two modal
 * Aura // Land fronts whose *land* back enters tapped, and two (Ashling's
 * Prerogative, Echoing Assault) whose text is about some other permanent
 * entering tapped — a static replacement over other objects, which is
 * `replacement-effects.ts`'s job and not this field's. Planeswalkers print it
 * zero times as well.
 */
const EntersTappedSchema = z.strictObject({ kind: z.literal('entersTapped') });
/**
 * Grimgrin's one printed clause: "enters tapped and doesn't untap during your untap
 * step". A kind of its own rather than a flag on `entersTapped`, so every reader of
 * the plain kind (land policies, the Forge export) has to answer for the second half
 * instead of silently dropping it. Hand-authored, creature faces only.
 */
const EntersTappedDoesNotUntapSchema = z.strictObject({ kind: z.literal('entersTappedDoesNotUntap') });
const PayLifeOrEntersTappedSchema = z.strictObject({
  kind: z.literal('payLifeOrEntersTapped'),
  life: z.int().min(1).max(20),
});
const OpponentsLifeLostThisTurnSchema = z.strictObject({
  kind: z.literal('opponentsLifeLostThisTurn'),
});
const TimesKickedSchema = z.strictObject({
  kind: z.literal('timesKicked'),
  each: z.int().min(1).max(20),
});
/**
 * Unbreathing Horde's count: one for each other creature of a subtype the
 * controller controls plus one for each card of that subtype in their graveyard
 * (CR 614.1c). Read as the permanent arrives, so a Horde entering from the graveyard
 * counts itself as a graveyard card (2011-09-22 ruling). Hand-authored only.
 */
const SubtypeControlledAndInGraveyardCountSchema = z.strictObject({
  kind: z.literal('otherSubtypeControlledAndInGraveyard'),
  subtype: z.string(),
});
const CreaturesDiedThisTurnCountSchema = z.strictObject({
  kind: z.literal('creaturesDiedThisTurn'),
  printedEqualTo: z.literal(true).optional(),
});
/** Number of distinct colors of mana spent to cast this permanent spell (CR 702.44a, Sunburst). */
const ColorsOfManaSpentToCastCountSchema = z.strictObject({
  kind: z.literal('colorsOfManaSpentToCast'),
  printedSunburst: z.enum(['none', 'creature', 'permanent']).optional(),
});
/** Number of cards with a specific subtype in your graveyard (CR 614.1c, Diregraf Colossus). */
const GraveyardSubtypeCountSchema = z.strictObject({
  kind: z.literal('graveyardSubtypeCount'),
  subtype: z.string().regex(SUBTYPE_PATTERN),
});
/** Life total gained by this permanent's controller during the current turn (CR 614.1c). */
const LifeGainedThisTurnCountSchema = z.strictObject({
  kind: z.literal('lifeGainedThisTurn'),
});
/** Amount of mana spent to cast this permanent spell (CR 614.1c, Marath). */
const ManaSpentToCastCountSchema = z.strictObject({
  kind: z.literal('manaSpentToCast'),
});
/** One counter per other red creature you control plus one per other green creature you control (Ulasht). */
const OtherRedAndGreenCreaturesYouControlCountSchema = z.strictObject({
  kind: z.literal('otherRedAndGreenCreaturesYouControl'),
});
/** Greatest number of creatures any player controls (Investigator's Journal). */
const GreatestControlledCreaturesCountSchema = z.strictObject({
  kind: z.literal('greatestControlledCreatures'),
});
/** CR 702.66 / Murktide Regent: number of instant and sorcery cards exiled with delve while casting this spell. */
const DelvedInstantOrSorceryCountSchema = z.strictObject({
  kind: z.literal('delvedInstantOrSorceryCount'),
});
/** CR 614.1c / Myriad Construct: one counter per nonbasic land opponents control. */
const NonbasicLandsOpponentsControlCountSchema = z.strictObject({
  kind: z.literal('nonbasicLandsOpponentsControl'),
});
/** CR 702.54 / Bloodthirst X (Petrified Wood-Kin): total damage dealt to opponents this turn. */
const DamageDealtToOpponentsThisTurnCountSchema = z.strictObject({
  kind: z.literal('damageDealtToOpponentsThisTurn'),
});
const EntersWithCountersSchema = z.strictObject({
  kind: z.literal('entersWithCounters'),
  counter: z.enum([
    'plusOnePlusOne',
    'minusOneMinusOne',
    'charge',
    'wish',
    'lore',
    'gem',
    'brick',
    'doom',
    'flood',
    'time',
    'arrowhead',
    'depletion',
    'mining',
    'ice',
    'soul',
    'oil',
    'shield',
    'scream',
    'fade',
    'hour',
    'suspect',
    'stun',
  ]),
  count: z.union([
    z.int().min(1).max(20),
    ChosenXSchema,
    ControllerLifeTotalAmountSchema,
    OpponentsLifeLostThisTurnSchema,
    TimesKickedSchema,
    SubtypeControlledAndInGraveyardCountSchema,
    CountGraveyardCardsSchema,
    CreaturesDiedThisTurnCountSchema,
    ColorsOfManaSpentToCastCountSchema,
    GraveyardSubtypeCountSchema,
    LifeGainedThisTurnCountSchema,
    ManaSpentToCastCountSchema,
    OtherRedAndGreenCreaturesYouControlCountSchema,
    GreatestControlledCreaturesCountSchema,
    DelvedInstantOrSorceryCountSchema,
    NonbasicLandsOpponentsControlCountSchema,
    DamageDealtToOpponentsThisTurnCountSchema,
  ]),
  onlyIfKicked: z.literal(true).optional(),
  onlyIfPermanentLeftThisTurn: z.literal(true).optional(),
  onlyIfOpponentDealtDamageThisTurn: z.literal(true).optional(),
  onlyIfControllerAttackedThisTurn: z.literal(true).optional(),
  onlyIfCreatureDiedThisTurn: z.literal(true).optional(),
  alsoEntersTapped: z.literal(true).optional(),
  printedStunReminder: z.literal(true).optional(),
  printedAbilityWord: z.enum(['Revolt', 'Raid', 'Morbid']).optional(),
  printedFading: z.enum(['none', 'creature', 'artifact', 'enchantment']).optional(),
});
const EntersAsCopyOfCreatureSchema = z.strictObject({
  kind: z.literal('entersAsCopyOfCreature'),
  controller: z.enum(['you', 'opponent']).optional(),
  /** CR 707.2: copy any nonland permanent on the battlefield rather than only creatures (Clever Impersonator). */
  anyNonlandPermanent: z.literal(true).optional(),
  filter: TargetFilterSchema.optional(),
  /** CR 707.5: when true, may copy any artifact or creature on the battlefield. */
  artifactOrCreature: z.literal(true).optional(),
  /** CR 707.2: when true, may copy any artifact on the battlefield. */
  artifactOnly: z.literal(true).optional(),
  /** CR 707.2: when true, may copy any enchantment on the battlefield (Copy Enchantment). */
  enchantmentOnly: z.literal(true).optional(),
  /** CR 707.9d / Vizier of Many Faces: if embalmed, copy token has no mana cost, is white, and is a Zombie in addition. */
  embalmCopyException: z.literal(true).optional(),
  except: z
    .strictObject({
      addSubtypes: z.array(z.string().min(1).max(40)).min(1).max(3).optional(),
      printedSpaceJoinedSubtypes: z.literal(true).optional(),
      addArtifactType: z.literal(true).optional(),
      addTriggeredAbilities: z.array(TriggeredAbilitySchema).min(1).max(3).optional(),
      addActivatedAbilities: z.array(ActivatedAbilitySchema).min(1).max(3).optional(),
      overridePowerToughness: z
        .strictObject({
          power: z.int().nonnegative(),
          toughness: z.int().nonnegative(),
        })
        .optional(),
    })
    .refine(
      (except) =>
        except.addSubtypes !== undefined ||
        except.addArtifactType === true ||
        except.addTriggeredAbilities !== undefined ||
        except.addActivatedAbilities !== undefined ||
        except.overridePowerToughness !== undefined,
      'a copy exception must change the copy',
    )
    .optional(),
});
const PutCounterOnControlledPermanentSchema = z.strictObject({
  kind: z.literal('putCounterOnControlledPermanent'),
  permanentType: z.enum(['artifact', 'creature', 'enchantment', 'land', 'planeswalker']),
  counter: CounterKindSchema,
  count: z.int().min(1).max(20),
});

/**
 * One complete copiable form selected before a creature enters.
 *
 * These are additions to the printed creature rather than replacements for an
 * open-ended bag of characteristics: every mode sets base P/T, while the only
 * optional deltas are printed creature subtypes and keywords. That is enough
 * for the measured Primal Clay family without admitting arbitrary card data or
 * a free-text mode whose kernel meaning could drift from its printed face.
 */
function uniqueEntries(values: readonly unknown[]): boolean {
  return new Set(values.map(canonicalJson)).size === values.length;
}

export const EntryCharacteristicModeSchema = z.strictObject({
  power: z.int().min(-20).max(20),
  toughness: z.int().min(-20).max(20),
  addSubtypes: z
    .array(z.string().min(1).max(40))
    .min(1)
    .max(6)
    .refine(uniqueEntries, 'entry characteristic subtypes must be unique')
    .optional(),
  addKeywords: z
    .array(KeywordSchema)
    .min(1)
    .max(6)
    .refine(uniqueEntries, 'entry characteristic keywords must be unique')
    .optional(),
  addKeywordAbilities: z
    .array(KeywordAbilitySchema)
    .min(1)
    .max(6)
    .refine(uniqueEntries, 'entry characteristic keyword abilities must be unique')
    .optional(),
});

function entryCharacteristicModeIdentity(mode: z.infer<typeof EntryCharacteristicModeSchema>): string {
  return canonicalJson({
    power: mode.power,
    toughness: mode.toughness,
    addSubtypes: [...(mode.addSubtypes ?? [])].sort(),
    addKeywords: [...(mode.addKeywords ?? [])].sort(),
    addKeywordAbilities: [...(mode.addKeywordAbilities ?? [])].sort((left, right) =>
      canonicalJson(left).localeCompare(canonicalJson(right)),
    ),
  });
}

const EntersAsCharacteristicChoiceSchema = z.strictObject({
  kind: z.literal('entersAsCharacteristicChoice'),
  modes: z
    .array(EntryCharacteristicModeSchema)
    .min(2)
    .max(6)
    .refine(
      (modes) => new Set(modes.map(entryCharacteristicModeIdentity)).size === modes.length,
      'entry characteristic modes must be distinct',
    ),
});

export const SharedPermanentEntryReplacementSchema = z.discriminatedUnion('kind', [
  EntersTappedSchema,
  EntersWithCountersSchema,
  EntersAsCopyOfCreatureSchema,
  PutCounterOnControlledPermanentSchema,
]);

export const PermanentEntryReplacementSchema = z.discriminatedUnion('kind', [
  EntersTappedSchema,
  EntersTappedDoesNotUntapSchema,
  EntersWithCountersSchema,
  EntersAsCopyOfCreatureSchema,
  PutCounterOnControlledPermanentSchema,
  EntersAsCharacteristicChoiceSchema,
  z.strictObject({ kind: z.literal('choosePlayer'), opponentOnly: z.literal(true).optional() }),
  z.strictObject({ kind: z.literal('chooseCreatureType') }),
  z.strictObject({ kind: z.literal('chooseBasicLandType') }),
  z.strictObject({ kind: z.literal('chooseCardType') }),
  z.strictObject({
    kind: z.literal('entersWithCountersEqualToGreatestOtherCreaturePower'),
    counter: CounterKindSchema,
  }),
  z.strictObject({ kind: z.literal('exileAnyNumberFromGraveyard'), filter: CardFilterSchema }),
  z.strictObject({
    kind: z.literal('chooseCardName'),
    noncreature: z.literal(true).optional(),
    nonland: z.literal(true).optional(),
    nonlandOnly: z.literal(true).optional(),
  }),
  z.strictObject({ kind: z.literal('chooseColor') }),
  z.strictObject({ kind: z.literal('revealOpponentHandChooseNonlandName') }),
  z.strictObject({ kind: z.literal('chooseAnotherCreatureYouControl') }),
  z.strictObject({ kind: z.literal('removeAllCountersFromAllPermanentsAndEnterWithPlusOnePlusOne') }),
  z.strictObject({ kind: z.literal('becomesDayIfNeither') }),
  z.strictObject({ kind: z.literal('eachPlayerChoosesWarOrPeace') }),
  z.strictObject({
    kind: z.literal('riot'),
    printedReminder: z.literal(true).optional(),
  }),
  z.strictObject({ kind: z.literal('moltenSentryFlip') }),
]);

const CreatureFaceSchema = z.strictObject({
  ...baseShape,
  ...permanentOpeningHandShape,
  ...castableCostShape,
  kind: z.literal('creature'),
  manaCost: ManaCostSchema,
  printedEntryReference: z.enum(['thisCreature', 'cardNameBeforeComma']).optional(),
  /** Artifact creatures fill the colorless slot of a generated set. */
  artifact: z.boolean().default(false),
  /** An additional printed type, independent of how the spell resolves. */
  enchantment: z.literal(true).optional(),
  power: z.int(),
  toughness: z.int(),
  /** Printed N/0 creature card (e.g. Force of Savagery) whose base toughness is legitimately 0; SBA CR 704.5f applies on entry. */
  printedZeroToughness: z.literal(true).optional(),
  /**
   * Rakdos's closed turn-life-loss casting bundle: the same opposing loss
   * unlocks this card and reduces creature spells its controller casts.
   * Kept atomic and absent from every independently declared model schema.
   */
  opponentsLifeLostThisTurnCasting: z.literal(true).optional(),
  /**
   * Palisade Giant's closed CR 614 contract. Its one validated static marker
   * supplies layer-6 ability presence/loss while this field keeps the player,
   * other-permanent scope, exclusion, and self destination atomic and outside
   * every generator-visible ability tuple.
   */
  redirectControllerAndOtherPermanentsDamageToSelf: z.literal(true).optional(),
  /** CR 702.56: static grant giving instant and sorcery spells you cast replicate equal to their mana cost. */
  grantReplicate: z
    .strictObject({
      spellTypes: z.literal('instantOrSorcery'),
      printedReminder: z.literal(true).optional(),
    })
    .optional(),
  /** CR 502.3: untap this creature during each other player's untap step (Endbringer). */
  untapsDuringEachOtherPlayersUntapStep: z.literal(true).optional(),
  /** CR 702.85 / Zhulodok, Void Gorger: colorless spells cast from hand with MV >= N gain cascade(s). */
  grantSpellCascade: z
    .strictObject({
      colorless: z.literal(true),
      fromHand: z.literal(true),
      minManaValue: z.int().min(1).max(20),
      count: z.int().min(1).max(4),
      printedReminder: z.literal(true).optional(),
    })
    .optional(),
  /** CR 614.6: graveyard replacement (e.g. Blightsteel Colossus). */
  replaceGraveyardFromAnywhereWithRevealAndShuffle: z.literal(true).optional(),
  /** CR 702.51: static grant giving artifact spells you cast convoke. */
  grantConvoke: z
    .strictObject({
      spellTypes: z.literal('artifact'),
      printedReminder: z.literal(true).optional(),
    })
    .optional(),
  mayCastFromExile: z.literal(true).optional(),
  /** CR 106.6: spend only mana produced by creatures to cast this spell. */
  spendOnlyCreatureMana: z.literal(true).optional(),
  /** CR 305.7: nonbasic lands are <BasicLandType> (e.g. Magus of the Moon, Harbinger of the Seas). */
  nonbasicLandsAreBasicLandType: BasicLandTypeSchema.optional(),
  /** CR 702.139: Companion deckbuilding condition & {3} sorcery hand-put special action. */
  companion: z
    .strictObject({
      rule: z.enum([
        'atLeastTwentyExtraCards',
        'oddManaValuesAndLandsOnly',
        'noDuplicateManaSymbols',
        'eachPermanentHasActivatedAbility',
        'singletonNonlands',
        'permanentsManaValueTwoOrLess',
      ]),
      printedReminder: z.literal(true).optional(),
    })
    .optional(),
  /** CR 702.94a: creature miracle alternative cost when drawn as first card of turn (Metamorphosis Fanatic). */
  miracle: ManaCostSchema.refine((cost) => !cost.hasX, {
    message: 'a miracle cost cannot contain X',
  }).optional(),
  printedMiracleReminder: z.literal(true).optional(),
  /** CR 702.170: Plot — pay plot cost as sorcery to exile from hand and cast free on a later turn (Slickshot Show-Off). */
  plot: z
    .strictObject({
      cost: ManaCostSchema.refine((cost) => !cost.hasX, { message: 'a plot cost cannot contain X' }),
      printedReminder: z.literal(true).optional(),
    })
    .optional(),
  /** CR 702 / Edge of Eternities Warp — alternative cast cost exiling at next end step, castable from exile later (Quantum Riddler). */
  warp: z
    .strictObject({
      cost: ManaCostSchema.refine((cost) => !cost.hasX, { message: 'a warp cost cannot contain X' }),
      printedReminder: z.literal(true).optional(),
    })
    .optional(),
  /** CR 702.176: Impending N—<cost> — enters with N time counters and isn't a creature while it has time counters (Overlord of the Balemurk). */
  impending: z
    .strictObject({
      counters: z.int().min(1).max(20),
      cost: ManaCostSchema.refine((cost) => !cost.hasX, { message: 'an impending cost cannot contain X' }),
      printedReminder: z.literal(true).optional(),
    })
    .optional(),
  /** CR 702.119: Emerge [from <type>] <cost> — sacrifice permanent of that type, reduce emerge cost by its mana value (Crabomination). */
  emerge: z
    .strictObject({
      from: z.enum(['creature', 'artifact']),
      cost: ManaCostSchema.refine((cost) => !cost.hasX, { message: 'an emerge cost cannot contain X' }),
      printedReminder: z.literal(true).optional(),
    })
    .optional(),
  /** CR 701.37: printed meld reminder partner name (e.g. Phyrexian Dragon Engine). */
  printedMeldPartner: z.string().min(1).max(80).optional(),
  /** CR 702 / Avatar Firebending N: whenever this creature attacks, add N red mana lasting until end of combat. */
  firebending: z
    .strictObject({
      amount: z.int().min(1).max(20),
      printedReminder: z.literal(true).optional(),
    })
    .optional(),
  /** CR 701 / Strixhaven Prepare: this creature enters the battlefield prepared. */
  entersPrepared: z.literal(true).optional(),
  /** CR 118.6 / Hogaak: you can't spend mana to cast this spell. */
  cantSpendManaToCast: z.literal(true).optional(),
  entryReplacement: PermanentEntryReplacementSchema.optional(),
  /** CR 613.1f / CR 702.151: abilities granted to equipped creature by a Reconfigure Equipment creature. */
  equippedGrantedAbilities: z
    .array(z.union([ActivatedAbilitySchema, TriggeredAbilitySchema]))
    .min(1)
    .max(3)
    .optional(),
});

/** A generic casting-cost increase derived from the finalized target choice. */
export const TargetCostIncreaseSchema = z.union([
  z.strictObject({
    genericPerTargetBeyondFirst: z.int().min(1).max(20),
  }),
  /** Strive (Desperate Stand, Colossal Heroics): a printed mana cost per target beyond the first. */
  z
    .strictObject({
      manaPerTargetBeyondFirst: ManaCostSchema.refine(
        (cost) => !cost.hasX && cost.generic + (cost.C ?? 0) + cost.W + cost.U + cost.B + cost.R + cost.G > 0,
        'a strive cost is a nonempty mana cost without X',
      ),
      /** The order Oracle prints the colored pips in, as {R}{W}; `formatManaCost` alone prints WUBRG. */
      printedColorOrder: z.array(z.enum(['W', 'U', 'B', 'R', 'G'])).optional(),
      printedAbilityWord: z.literal('Strive'),
    })
    .refine((increase) => {
      const order = increase.printedColorOrder;
      if (order === undefined) return true;
      const cost = increase.manaPerTargetBeyondFirst;
      const present = (['W', 'U', 'B', 'R', 'G'] as const).filter((color) => cost[color] > 0);
      return (
        new Set(order).size === order.length &&
        order.length === present.length &&
        present.every((color) => order.includes(color))
      );
    }, 'printedColorOrder names each colored pip of the strive cost once'),
]);

/** CR 702.42a: Entwine — optional additional cost on a modal spell to choose all modes. */
export const EntwineSchema = z.strictObject({
  cost: ManaCostSchema.optional(),
  sacrificeLands: z.int().min(1).max(5).optional(),
  printedReminder: z.literal(true).optional(),
  printedAllReminder: z.literal(true).optional(),
});
export type Entwine = z.infer<typeof EntwineSchema>;

/** Hand-authored source presentation: effect indexes that begin a new printed paragraph. */
const PrintedEffectParagraphBreaksSchema = z
  .array(z.int().min(1))
  .max(2)
  .refine((breaks) => breaks.every((value, index) => index === 0 || value > breaks[index - 1]!), {
    message: 'printed effect paragraph breaks must be strictly increasing',
  });

const PrintedEffectAndJoinsSchema = z
  .array(z.int().min(1))
  .refine((joins) => joins.every((value, index) => index === 0 || value > joins[index - 1]!), {
    message: 'printed effect and joins must be strictly increasing',
  });

/** CR 702.47: Splice onto [Subtype] — reveal from hand while casting a matching spell and pay cost to add effects. */
export const SpliceSchema = z.strictObject({
  subtype: z.string().min(1).max(40),
  cost: ManaCostSchema.refine((cost) => !cost.hasX, { message: 'splice cost cannot contain X' }),
  printedReminder: z.literal(true).optional(),
});
export type Splice = z.infer<typeof SpliceSchema>;

const InstantFaceSchema = z.strictObject({
  ...baseShape,
  ...castableCostShape,
  kind: z.literal('instant'),
  kindred: z.literal(true).optional(),
  manaCost: ManaCostSchema,
  kickedEffects: z.array(CardEffectSchema).min(1).max(3).optional(),
  kickedInstead: z.array(CardEffectSchema).min(1).max(3).optional(),
  targetCostIncrease: TargetCostIncreaseSchema.optional(),
  /** Hand-authored alternate price plus structured replacement effects. */
  overload: OverloadProfileSchema.optional(),
  flashback: ManaCostSchema.optional(),
  flashbackCost: FlashbackExtraCostSchema.optional(),
  printedFlashbackReminder: z.enum(['standard', 'additionalCosts']).optional(),
  /** CR 702.81: cast from graveyard by discarding a land card in addition to other costs. */
  retrace: z.literal(true).optional(),
  printedRetraceReminder: z.literal(true).optional(),
  /** CR 702.133: cast from graveyard by discarding a card in addition to other costs, then exile. */
  jumpStart: z.literal(true).optional(),
  printedJumpStartReminder: z.literal(true).optional(),
  /** CR 702.56: optional repeatable additional cost; copies the spell once per payment on cast. */
  replicate: ManaCostSchema.optional(),
  printedReplicateReminder: z.enum(['targets', 'noTargets']).optional(),
  /** CR 702.94a: the cost this spell may be cast for as it is revealed on a first draw. */
  miracle: ManaCostSchema.optional(),
  /** CR 702.88a: exile as it resolves if cast from hand, then may cast free at next upkeep. */
  rebound: z.literal(true).optional(),
  /** CR 702.42a: Entwine optional additional cost on a modal spell. */
  entwine: EntwineSchema.optional(),
  /** CR 702.120a: Escalate additional cost paid for each mode beyond the first. */
  escalate: EscalateSchema.optional(),
  /** CR 702.172a: Spree additional per-mode costs. */
  spree: SpreeSchema.optional(),
  /** CR 700.2: conditional extra-mode unlock ("Choose one. If <condition>, [you may] choose <both|two|any number> instead."). */
  modalBonus: ModalBonusSchema.optional(),
  /** CR 700.2: conditional modal upgrade ("Choose one. If <condition>, ..."). */
  conditionalModes: ConditionalModesSchema.optional(),
  /** CR 702.99a: exile encoded on a creature you control; combat damage to a player casts a copy. */
  cipher: z.literal(true).optional(),
  /** CR 702.47a: Splice onto [Subtype]. */
  splice: SpliceSchema.optional(),
  printedOverloadReminder: z.literal(true).optional(),
  /** Presentation only; independently declared model cards cannot emit it. */
  printedEffectParagraphBreaks: PrintedEffectParagraphBreaksSchema.optional(),
  printedEffectAndJoins: PrintedEffectAndJoinsSchema.optional(),
});

const SorceryFaceSchema = z.strictObject({
  ...baseShape,
  ...castableCostShape,
  kind: z.literal('sorcery'),
  kindred: z.literal(true).optional(),
  manaCost: ManaCostSchema,
  kickedEffects: z.array(CardEffectSchema).min(1).max(3).optional(),
  kickedInstead: z.array(CardEffectSchema).min(1).max(3).optional(),
  targetCostIncrease: TargetCostIncreaseSchema.optional(),
  /** Hand-authored alternate price plus structured replacement effects. */
  overload: OverloadProfileSchema.optional(),
  flashback: ManaCostSchema.optional(),
  flashbackCost: FlashbackExtraCostSchema.optional(),
  printedFlashbackReminder: z.enum(['standard', 'additionalCosts']).optional(),
  /** CR 702.81: cast from graveyard by discarding a land card in addition to other costs. */
  retrace: z.literal(true).optional(),
  printedRetraceReminder: z.literal(true).optional(),
  /** CR 702.133: cast from graveyard by discarding a card in addition to other costs, then exile. */
  jumpStart: z.literal(true).optional(),
  printedJumpStartReminder: z.literal(true).optional(),
  /** CR 702.56: optional repeatable additional cost; copies the spell once per payment on cast. */
  replicate: ManaCostSchema.optional(),
  printedReplicateReminder: z.enum(['targets', 'noTargets']).optional(),
  /** CR 702.94a: the cost this spell may be cast for as it is revealed on a first draw. */
  miracle: ManaCostSchema.optional(),
  /** CR 702.88a: exile as it resolves if cast from hand, then may cast free at next upkeep. */
  rebound: z.literal(true).optional(),
  /** CR 702.42a: Entwine optional additional cost on a modal spell. */
  entwine: EntwineSchema.optional(),
  /** CR 702.120a: Escalate additional cost paid for each mode beyond the first. */
  escalate: EscalateSchema.optional(),
  /** CR 702.172a: Spree additional per-mode costs. */
  spree: SpreeSchema.optional(),
  /** CR 700.2: conditional extra-mode unlock ("Choose one. If <condition>, [you may] choose <both|two|any number> instead."). */
  modalBonus: ModalBonusSchema.optional(),
  /** CR 700.2: conditional modal upgrade ("Choose one. If <condition>, ..."). */
  conditionalModes: ConditionalModesSchema.optional(),
  /** CR 702.99a: exile encoded on a creature you control; combat damage to a player casts a copy. */
  cipher: z.literal(true).optional(),
  /** CR 702.47a: Splice onto [Subtype]. */
  splice: SpliceSchema.optional(),
  printedOverloadReminder: z.literal(true).optional(),
  /** Presentation only; independently declared model cards cannot emit it. */
  printedEffectParagraphBreaks: PrintedEffectParagraphBreaksSchema.optional(),
  printedEffectAndJoins: PrintedEffectAndJoinsSchema.optional(),
});

const physicalCardFields = { id: true, set: true, rarity: true } as const;
const instantSpellFace = InstantFaceSchema.omit(physicalCardFields);
const sorcerySpellFace = SorceryFaceSchema.omit(physicalCardFields);
const adventurePresentation = {
  printedAdventureReminder: z.literal(true).optional(),
  adventureVariant: z.enum(['omen', 'prepare']).optional(),
  printedOmenReminder: z.enum(['shuffle', 'alsoShuffle']).optional(),
};
const AdventureFaceSchema = z.discriminatedUnion('kind', [
  instantSpellFace.extend(adventurePresentation),
  sorcerySpellFace.extend(adventurePresentation),
]);
const adventureShape = { adventure: AdventureFaceSchema.optional() };
const PrepareSpellFaceSchema = z.discriminatedUnion('kind', [instantSpellFace, sorcerySpellFace]);
const prepareSpellShape = { prepareSpell: PrepareSpellFaceSchema.optional() };
const SplitFaceSchema = z.discriminatedUnion('kind', [instantSpellFace, sorcerySpellFace]);
const splitSpellShape = {
  splitSpell: z
    .strictObject({
      faces: z.tuple([SplitFaceSchema, SplitFaceSchema]),
      aftermath: z.literal(true).optional(),
      /** CR 702.102: when cast from hand, the caster may choose to cast both halves together. */
      fuse: z.literal(true).optional(),
    })
    .optional(),
};

/**
 * Noncreature artifact permanent. It may carry all three printed ability kinds.
 * What it still cannot carry is a spell's effect list: a permanent's effects
 * are printed inside its abilities, which is what `checkEffects` says when it
 * refuses one.
 * Artifact *creatures* are `kind: 'creature'` with `artifact: true`.
 */
const ArtifactFaceSchema = z.strictObject({
  ...baseShape,
  ...permanentOpeningHandShape,
  ...castableCostShape,
  kind: z.literal('artifact'),
  abilities: z.array(AbilitySchema).max(5).default([]),
  manaCost: ManaCostSchema,
  entryReplacement: z
    .discriminatedUnion('kind', [
      ...SharedPermanentEntryReplacementSchema.options,
      z.strictObject({ kind: z.literal('chooseColor') }),
      z.strictObject({ kind: z.literal('entersTappedChooseColor') }),
      z.strictObject({ kind: z.literal('chooseTwoColors') }),
      z.strictObject({
        kind: z.literal('chooseCardName'),
        nonland: z.literal(true).optional(),
        nonlandOnly: z.literal(true).optional(),
        lookAtOpponentHand: z.literal(true).optional(),
      }),
      z.strictObject({ kind: z.literal('chooseCreatureType') }),
      z.strictObject({ kind: z.literal('choosePlayer'), opponentOnly: z.literal(true).optional() }),
      z.strictObject({ kind: z.literal('becomesDayIfNeither') }),
      z.strictObject({ kind: z.literal('eachPlayerChoosesWarOrPeace') }),
      z.strictObject({ kind: z.literal('imprintExileGraveyardCreature') }),
      /** CR 614.1c / Mox Diamond: discard a land card as it enters or put it into owner's graveyard instead. */
      z.strictObject({ kind: z.literal('discardLandOrPutIntoGraveyard') }),
    ])
    .optional(),
  /** CR 701.37: printed meld reminder partner name (e.g. The Mightstone and Weakstone). */
  printedMeldPartner: z.string().min(1).max(80).optional(),
  printedEntryReference: z.literal('thisArtifact').optional(),
  /** CR 301.7b: Vehicle artifacts carry printed power/toughness used while they are creatures. */
  power: z.int().min(0).max(99).optional(),
  toughness: z.int().min(0).max(99).optional(),
  /** CR 613.1f: arbitrary activated or triggered abilities granted to equipped creature by Equipment. */
  equippedGrantedAbilities: z
    .array(z.union([ActivatedAbilitySchema, TriggeredAbilitySchema]))
    .min(1)
    .max(3)
    .optional(),
});

const artifactBackFacePhysicalFields = {
  id: true,
  set: true,
  rarity: true,
  flavorText: true,
  manaCost: true,
  openingHandAction: true,
} as const;

export const TransformArtifactBackFaceSchema = ArtifactFaceSchema.omit(artifactBackFacePhysicalFields);

export const TransformArtifactOrCreatureBackFaceSchema = z.discriminatedUnion('kind', [
  TransformArtifactBackFaceSchema,
  CreatureFaceSchema.omit(artifactBackFacePhysicalFields),
]);

/**
 * Combat rules an attached Aura may impose on its enchanted creature.
 *
 * Reuses `ability-shape.ts`'s three leaf schemas rather than a second literal
 * of each: `mtg-t3ik` gave a plain static the same three restrictions, on any
 * source rather than only an attached one, and a card that can say "can't
 * attack" both ways must say it identically or the oracle renderer and the
 * validator's identity function would have to know two shapes mean one rule.
 *
 * Three, and it stays three. The combat statics added since — the two
 * requirements, `blockOnlyCreaturesWithKeyword`, and `cantBeBlockedBySubtype`
 * (`mtg-nhyv.57`) — are hand-authored only, and this union is not a private
 * one: `ModelAuraModificationSchema` is built from it, and a fixture key here is
 * `sha256(system, prompt, schema)`, so widening it re-addresses 172 recorded
 * model calls that cost money to make. A member no card in this checkout prints
 * as an Aura is not worth that, and adding one later is a schema widening that
 * pays the same price whenever it is actually wanted.
 */
export const AuraCombatModificationSchema = z.discriminatedUnion('kind', [
  CantAttackModificationSchema,
  CantBlockModificationSchema,
  CantBeBlockedModificationSchema,
]);

/**
 * Layer 2 (CR 613.1b): the Aura's controller controls the enchanted creature.
 *
 * Mind Control's whole clause, and it is an Aura modification rather than an
 * effect for the reason the rest of this union is: an Aura's clause lasts
 * exactly as long as the attachment, and a `gainControl` effect on the spell
 * would be a duration this DSL has no word for. Written as a kind with no
 * fields because there is only one answer to "who" - CR 613.1b's control-change
 * effects name a player, and an Aura's is always the player who controls the
 * Aura, which the kernel reads off the permanent rather than off the card.
 *
 * The kernel needed nothing for this: layer 2 has been implemented since the
 * layer walk landed (`ControlEffect` in `continuous.ts`, applied in
 * `characteristics.ts`, read by `controllerOf`), and every control-sensitive
 * question in the engine already goes through that one function. What was
 * missing was a card that could say it.
 */
export const AuraControlModificationSchema = z.strictObject({ kind: z.literal('gainControl') });

/** One basic-landwalk ability granted only to this Aura's enchanted creature. */
export const AuraLandwalkModificationSchema = z.strictObject({
  kind: z.literal('grantLandwalk'),
  landType: BasicLandTypeSchema,
});

/**
 * CR 302.6's exception, printed as an Aura clause: the enchanted creature does
 * not untap during its controller's untap step (Claustrophobia, Bitter Chill,
 * Sinking Feeling).
 *
 * ## Why this is not the `doesNotUntap` the DSL already had
 *
 * `tapPermanent` carries a `doesNotUntap` rider and it is a different rule
 * wearing the same words. That one is one-shot — it writes `skipsNextUntap` on
 * the object, the untap step spends it, and the permanent stands up on the turn
 * after ("its controller's *next* untap step"). This one holds for as long as
 * the Aura is attached and is spent by nothing, so a creature under it never
 * untaps at all. Two mechanisms, and the untap step reads both: the flag is
 * state on the permanent, this is a printed line on another permanent that
 * happens to be attached to it.
 *
 * ## Why it is a member of its own rather than a `CombatModification`
 *
 * `AuraCombatModificationSchema` reuses `ability-shape.ts`'s three restriction
 * leaves because an Aura's "can't attack" and a creature's own "can't attack"
 * are the identical rule read by the identical machine — CR 508/509 declaration
 * legality. Nothing about untapping goes through that machine. A tapped
 * creature is already ineligible to attack or block by the rules the kernel
 * already runs, so routing this through combat legality would state the
 * consequence and lose the cause: the creature also cannot pay a tap cost, and
 * it cannot be untapped by the turn-based action, which is CR 703's business
 * and not CR 508's.
 *
 * ## Why no layer, and therefore no `ContinuousEffect`
 *
 * CR 613 changes characteristics, and whether a permanent untaps is not one. So
 * this modification registers nothing in the layer walk and is read live from
 * the attachment relation instead (`hasAuraModification`, the same query
 * `combat.ts` already uses for the three restrictions), which is also what makes
 * it fall off for free when CR 704.5m puts the Aura in the graveyard.
 */
export const AuraAddCreatureTypeModificationSchema = z.strictObject({
  kind: z.literal('addCreatureType'),
  subtype: z.string().regex(PRINTED_SUBTYPE_PATTERN),
});

/** CR 205.4 / CR 613.1d: adds a supertype (e.g. legendary) to the enchanted permanent. */
export const AuraAddSupertypeModificationSchema = z.strictObject({
  kind: z.literal('addSupertype'),
  supertype: SupertypeSchema,
});

/**
 * CR 613.1d/e/f + 613.4b: sets base P/T, adds colors/subtypes/keyword abilities,
 * and removes all other abilities (e.g. Deep Freeze).
 */
export const AuraSetBaseCharacteristicsModificationSchema = z.strictObject({
  kind: z.literal('setBaseCharacteristics'),
  power: z.int().nonnegative(),
  toughness: z.int().nonnegative(),
  addColors: z.array(ColorSchema).default([]),
  addSubtypes: z.array(z.string().regex(PRINTED_SUBTYPE_PATTERN)).default([]),
  addKeywordAbilities: z.array(KeywordAbilitySchema).default([]),
  loseAllAbilities: z.literal(true).optional(),
});

export const AuraSubtypeBonusOrNoCombatModificationSchema = z.strictObject({
  kind: z.literal('hostSubtypeBonusOrNoCombat'),
  subtype: z.string().regex(PRINTED_SUBTYPE_PATTERN),
  power: z.int(),
  toughness: z.int(),
});

/**
 * CR 509.1b read from the attacker's side: the enchanted creature can be
 * blocked only by creatures with this subtype (Invisibility's Walls).
 *
 * The opposite of `cantBeBlockedBySubtype`, which forbids one subtype. This one
 * forbids every creature without it, so the two cannot share a kind.
 */
export const AuraCantBeBlockedExceptBySubtypeModificationSchema = z.strictObject({
  kind: z.literal('cantBeBlockedExceptBySubtype'),
  subtype: z.string().regex(PRINTED_SUBTYPE_PATTERN),
});

/**
 * CR 613.1d and 613.4b: the enchanted permanent is a creature in addition to
 * its other types, with base power and toughness set (Ensoul Artifact). Two
 * layered effects, so a later layer-7b effect by timestamp overrides the
 * numbers and a pump still adds on top.
 */
export const AuraBecomesCreatureModificationSchema = z
  .strictObject({
    kind: z.literal('becomesCreature'),
    power: z.int().nonnegative().optional(),
    toughness: z.int().nonnegative().optional(),
    /** Optional Zendikon-style land animation fields (colors, creature subtypes, keywords, defender). */
    colors: z.array(ColorSchema).min(0).max(5).optional(),
    subtypes: z.array(z.string().regex(PRINTED_SUBTYPE_PATTERN)).min(1).max(4).optional(),
    keywords: z.array(KeywordSchema).max(4).optional(),
    keywordAbilities: z
      .array(z.enum(['defender']))
      .max(1)
      .optional(),
    onlyIfVehicle: z.literal(true).optional(),
  })
  .refine(
    (m) =>
      m.onlyIfVehicle === true
        ? m.power === undefined &&
          m.toughness === undefined &&
          m.colors === undefined &&
          m.subtypes === undefined &&
          m.keywords === undefined &&
          m.keywordAbilities === undefined
        : m.power !== undefined && m.toughness !== undefined,
    'becomesCreature requires power/toughness unless onlyIfVehicle is set',
  );

export const AuraSetBasePtModificationSchema = z.strictObject({
  kind: z.literal('setBasePt'),
  power: z.int().nonnegative(),
  toughness: z.int().nonnegative(),
});

/**
 * Protection from each of the five colors that, per its printed sentence, does
 * not remove Auras (Spectra Ward). The kernel ignores this one grant when it
 * asks whether protection forces an Aura off its host; protection from the
 * same color arriving by any other route still does.
 */
export const AuraProtectionFromEachColorModificationSchema = z.strictObject({
  kind: z.literal('protectionFromEachColorKeepingAuras'),
});

/** CR 305.7 (layer 4): the enchanted land is every basic land type in addition to its other types. */
export const AuraEveryBasicLandTypeModificationSchema = z.strictObject({
  kind: z.literal('everyBasicLandType'),
});

export const AuraUntapModificationSchema = z.strictObject({ kind: z.literal('doesNotUntap') });

/** The enchanted creature's activated abilities cannot be activated. */
export const AuraActivationLockModificationSchema = z.strictObject({
  kind: z.literal('cantActivateAbilities'),
  exceptManaAbilities: z.literal(true).optional(),
});

/** CR 305.7: enchanted land becomes only the basic land type chosen as this Aura entered. */
export const AuraSetChosenBasicLandTypeModificationSchema = z.strictObject({
  kind: z.literal('setChosenBasicLandType'),
});

/** A layer-6 triggered ability granted to the enchanted creature. */
export const AuraTriggeredAbilityGrantSchema = z.strictObject({
  kind: z.literal('grantTriggeredAbility'),
  ability: TriggeredAbilitySchema,
});

/** A layer-6 activated ability granted to the enchanted permanent. */
export const AuraActivatedAbilityGrantSchema = z.strictObject({
  kind: z.literal('grantActivatedAbility'),
  ability: ActivatedAbilitySchema,
});

/** CR 509.1c: all creatures able to block the enchanted creature do so (Lure). */
export const AuraMustBeBlockedByAllModificationSchema = z.strictObject({
  kind: z.literal('mustBeBlockedByAll'),
});

/** CR 509.1b: enchanted creature can't be blocked by more than one creature (Alpha Authority). */
export const AuraCantBeBlockedByMoreThanOneModificationSchema = z.strictObject({
  kind: z.literal('cantBeBlockedByMoreThanOne'),
});

/** CR 509.1b conditional evasion: enchanted creature can't be blocked as long as you control a subtype (Way of the Thief). */
export const AuraCantBeBlockedWhileControlsSubtypeModificationSchema = z.strictObject({
  kind: z.literal('cantBeBlockedWhileControlsSubtype'),
  subtype: z.string().min(1),
});

/** CR 613.4c: enchanted creature gets +/-X per matching card in its controller's graveyard (Death's Approach). */
export const AuraStatBonusPerHostControllerGraveyardModificationSchema = z.strictObject({
  kind: z.literal('statBonusPerHostControllerGraveyard'),
  power: z.int(),
  toughness: z.int(),
  cardType: CardKindSchema,
});

export const AURA_MODIFICATION_LIMITS = { min: 1, max: 2 } as const;

/** Hand-authored Auras may carry a third restriction or use only abilities. */
const ENGINE_AURA_MODIFICATION_LIMITS = { min: 0, max: 6 } as const;

/**
 * The Aura clause, over whichever modification union is wanted.
 *
 * Written once because the two below must differ in exactly one place — which
 * modifications they admit — and a second literal of `enchant` and the length
 * bounds would be a second thing to keep in step.
 */
function auraClause<E extends z.ZodType, M extends z.ZodType>(
  enchant: E,
  modification: M,
  limits: { min: number; max: number },
) {
  return z.strictObject({
    enchant,
    modifications: z.array(modification).min(limits.min).max(limits.max),
  });
}

/**
 * The Aura vocabulary `@mtg/setgen` commissions in, and the bytes a recorded
 * fixture is addressed by.
 *
 * Deliberately not derived from `AuraModificationSchema`, and the split is the
 * one `ModelAttachSchema` and `ModelEffectSchema` already make: a fixture key is
 * `sha256(system, prompt, schema)`, so widening the union the generator answers
 * in re-addresses 172 recorded model calls that cost money to make
 * (`packages/setgen/test/answer-schema-freeze.test.ts` pins the digests). An
 * engine member added tomorrow must therefore leave these bytes alone, and it
 * can only do that if the model's list is its own statement rather than a view
 * of the engine's.
 *
 * That containment is also the one the project's load-bearing invariant asks
 * for, pointing the direction that fails safely: everything here parses as an
 * `AuraModification`, and not everything an Aura may print is here.
 */
export const ModelAuraModificationSchema = z.union([
  AuraStaticModificationSchema,
  AuraCombatModificationSchema,
  AuraLandwalkModificationSchema,
  AuraControlModificationSchema,
]);

/**
 * One exact property an Aura gives its enchanted creature. Static P/T and
 * keyword changes reuse the same CR 613 vocabulary as Equipment; combat
 * restrictions remain rules permissions and are read by combat legality; the
 * untap clause is read by the untap step and is neither.
 *
 * The static member is `AuraStaticModificationSchema` and not the engine's full
 * `StaticModificationSchema`, so `definePt` is unreachable here rather than
 * refused after parsing — `ability-shape.ts` argues why an Aura cannot carry a
 * characteristic-defining P/T at all.
 *
 * `statBonusPer` is the second engine-only member, beside the untap clause, and
 * it is here rather than inside `AuraStaticModificationSchema` for the reason
 * that schema's docblock gives about its own bytes: `ModelAuraModificationSchema`
 * is built from it and a fixture key is `sha256(system, prompt, schema)`, so a
 * member added there re-addresses every recorded Aura call. Armored Ascension
 * and Quag Sickness are what want it — "gets +1/+1 for each Plains you control"
 * is a rate charged against a board, which is exactly the class of card
 * `ability-shape.ts` keeps off every model tier, so the split falls out of the
 * rule already written rather than being made for these two cards.
 *
 * Unlike `definePt`, it is a *modification* rather than a definition (CR 613.4c,
 * layer 7c), so it says nothing about whose characteristics are being defined
 * and reaches another permanent the way `statBonus` beside it does.
 */
export const AuraLoseKeywordModificationSchema = z.strictObject({
  kind: z.literal('loseKeyword'),
  keyword: KeywordSchema,
});

export const AuraPreventAllDamageByHostModificationSchema = z.strictObject({
  kind: z.literal('preventAllDamageByHost'),
});

export const AuraGrantKeywordIfHostControllerAloneModificationSchema = z.strictObject({
  kind: z.literal('grantKeywordIfHostControllerAlone'),
  keyword: GrantableKeywordSchema,
});

export const AuraNontokenControlledCreaturesEnterAsCopyOfHostModificationSchema = z.strictObject({
  kind: z.literal('nontokenControlledCreaturesEnterAsCopyOfHost'),
});

/** CR 613.1d / 613.1f / 613.4b: enchanted creature becomes the given subtypes, base P/T, and loses all abilities (Lignify). */
export const AuraSetCreatureCharacteristicsModificationSchema = z.strictObject({
  kind: z.literal('setCreatureCharacteristics'),
  power: z.int().nonnegative(),
  toughness: z.int().nonnegative(),
  subtypes: z.array(z.string().regex(PRINTED_SUBTYPE_PATTERN)).min(1),
  loseAllAbilities: z.literal(true),
});

/** CR 702.86a: enchanted creature has annihilator N. */
export const AuraGrantAnnihilatorModificationSchema = z.strictObject({
  kind: z.literal('grantAnnihilator'),
  count: z.int().min(1).max(10),
});

/** CR 702.3: enchanted creature has defender. */
export const AuraGrantDefenderModificationSchema = z.strictObject({
  kind: z.literal('grantDefender'),
});

export const AuraModificationSchema = z.union([
  ModelAuraModificationSchema,
  AuraUntapModificationSchema,
  AuraActivationLockModificationSchema,
  StatBonusPerModificationSchema,
  AuraTriggeredAbilityGrantSchema,
  AuraActivatedAbilityGrantSchema,
  CantAttackAuraControllerOrPlaneswalkersSchema,
  GrantKeywordAbilitiesModificationSchema,
  GrantAnyKeywordModificationSchema,
  AttacksEachCombatIfAbleModificationSchema,
  AuraAddCreatureTypeModificationSchema,
  AuraAddSupertypeModificationSchema,
  AuraSetBaseCharacteristicsModificationSchema,
  AuraSubtypeBonusOrNoCombatModificationSchema,
  AuraCantBeBlockedExceptBySubtypeModificationSchema,
  AuraBecomesCreatureModificationSchema,
  AuraGrantAnnihilatorModificationSchema,
  AuraGrantDefenderModificationSchema,
  AuraSetBasePtModificationSchema,
  AuraProtectionFromEachColorModificationSchema,
  AuraMustBeBlockedByAllModificationSchema,
  AuraSetChosenBasicLandTypeModificationSchema,
  AddColorsAndCreatureTypeModificationSchema,
  AuraLoseKeywordModificationSchema,
  AuraPreventAllDamageByHostModificationSchema,
  AuraGrantKeywordIfHostControllerAloneModificationSchema,
  AuraNontokenControlledCreaturesEnterAsCopyOfHostModificationSchema,
  AuraEveryBasicLandTypeModificationSchema,
  BecomesBasicLandTypeModificationSchema,
  DefinePtModificationSchema,
  DamagePreventionModificationSchema,
  z.strictObject({
    kind: z.literal('enchantedPlayerCreaturesStatBonus'),
    power: z.int(),
    toughness: z.int(),
  }),
  z.strictObject({
    kind: z.literal('enchantedPlayerCreaturesAttackEachCombat'),
  }),
  AuraCantBeBlockedByMoreThanOneModificationSchema,
  AuraCantBeBlockedWhileControlsSubtypeModificationSchema,
  AuraStatBonusPerHostControllerGraveyardModificationSchema,
  BlockOnlyCreaturesWithKeywordModificationSchema,
  CantAttackOrBlockAloneModificationSchema,
  AuraSetCreatureCharacteristicsModificationSchema,
  z.strictObject({
    kind: z.literal('enchantedPlayerCreaturesLoseAbilitiesAndBasePt'),
    power: z.int().min(0).max(20),
    toughness: z.int().min(0).max(20),
    nonlegendaryOnly: z.literal(true).optional(),
    loseCreatureTypes: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('cantAttackOrBlockUnlessPay'),
    generic: z.int().min(1).max(10),
  }),
  z.strictObject({
    kind: z.literal('activatedAbilitiesCostMore'),
    generic: z.int().min(1).max(10),
  }),
  z.strictObject({
    kind: z.literal('cantBeBlockedExceptByFlyingOrReach'),
  }),
  z.strictObject({
    kind: z.literal('cantBlockCreaturesYouControl'),
  }),
  z.strictObject({
    kind: z.literal('goaded'),
  }),
  z.strictObject({
    kind: z.literal('preventAllCombatDamageToAndByHost'),
  }),
  z.strictObject({
    kind: z.literal('hostEnchantmentConditional'),
    ifEnchantment: z.enum(['doubleStrike', 'plusTwoPlusTwo']),
    otherwise: z.enum(['preventAllDamageByHost', 'minusTwoMinusTwo']),
  }),
  z.strictObject({
    kind: z.literal('protectionFromChosenColorKeepingSelf'),
  }),
  z.strictObject({
    kind: z.literal('statBonusPerHostColors'),
    power: z.int().min(1).max(5),
    toughness: z.int().min(1).max(5),
  }),
  z.strictObject({
    kind: z.literal('statBonusPerAttachedToHost'),
    power: z.int().min(1).max(5),
    toughness: z.int().min(1).max(5),
  }),
  z.strictObject({
    kind: z.literal('asLongAsHostIsCreature'),
    power: z.int().min(-10).max(10),
    toughness: z.int().min(-10).max(10),
    keyword: GrantableKeywordSchema.optional(),
  }),
  z.strictObject({
    kind: z.literal('becomesColorlessForest'),
  }),
  z.strictObject({
    kind: z.literal('becomesBasicLandTypes'),
    landTypes: z.array(BasicLandTypeSchema).min(1).max(5),
  }),
  z.strictObject({
    kind: z.literal('becomesDarksteelInsect'),
  }),
  z.strictObject({
    kind: z.literal('enchantedCreaturesYouControlBonus'),
    power: z.int().min(0).max(10),
    toughness: z.int().min(0).max(10),
    keyword: GrantableKeywordSchema.optional(),
    cantBeBlockedExceptByDefender: z.literal(true).optional(),
    returnToHandIfWouldDie: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('hellbentStatBonus'),
    power: z.int().min(-10).max(10),
    toughness: z.int().min(-10).max(10),
  }),
  z.strictObject({
    kind: z.literal('domainStatBonus'),
    power: z.int().min(-5).max(5),
    toughness: z.int().min(-5).max(5),
  }),
  z.strictObject({
    kind: z.literal('redirectControllerDamageToHost'),
  }),
  z.strictObject({ kind: z.literal('loseAllAbilities') }),
  z.strictObject({ kind: z.literal('assignCombatDamageByToughness') }),
  z.strictObject({ kind: z.literal('assignCombatDamageAsThoughUnblocked') }),
  z.strictObject({ kind: z.literal('conditionalUmbraOrPacifism') }),
  z.strictObject({
    kind: z.literal('protectionFromColors'),
    colors: z.array(ColorSchema).min(1).max(5),
    doesntRemoveSelf: z.literal(true).optional(),
  }),
  z.strictObject({ kind: z.literal('protectionFromCreatures') }),
  z.strictObject({
    kind: z.literal('conditionalHostBonusOrPenalty'),
    condition: z.enum([
      'white',
      'zombie',
      'vampire',
      'pirate',
      'human',
      'attacking',
      'youControl',
      'untapped',
    ]),
    ifTruePower: z.int().min(-10).max(10).optional(),
    ifTrueToughness: z.int().min(-10).max(10).optional(),
    ifTrueKeyword: GrantableKeywordSchema.optional(),
    ifTrueShroud: z.literal(true).optional(),
    otherwisePower: z.int().min(-10).max(10).optional(),
    otherwiseToughness: z.int().min(-10).max(10).optional(),
    otherwiseCantBlock: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('runemarkKeyword'),
    colors: z.array(ColorSchema).min(1).max(2),
    keyword: GrantableKeywordSchema,
  }),
  z.strictObject({
    kind: z.literal('runePermanentGrant'),
    keyword: GrantableKeywordSchema,
  }),
  z.strictObject({ kind: z.literal('canBlockAnyNumber') }),
  z.strictObject({ kind: z.literal('canBlockAdditional'), count: z.int().min(1).max(5) }),
  z.strictObject({ kind: z.literal('cantBeBlockedByFlying') }),
  z.strictObject({
    kind: z.literal('cantBeBlockedBySubtypes'),
    subtypes: z.array(z.string().regex(PRINTED_SUBTYPE_PATTERN)).min(1).max(3),
  }),
  z.strictObject({
    kind: z.literal('cantBeBlockedExceptByArtifactOrColor'),
    color: ColorSchema,
  }),
  z.strictObject({ kind: z.literal('cantAttackUnlessPay'), generic: z.int().min(1).max(10) }),
  z.strictObject({ kind: z.literal('preventAllDamageToHost') }),
  z.strictObject({ kind: z.literal('redirectHostDamageToHostController') }),
  z.strictObject({ kind: z.literal('allCreatureTypes') }),
  z.strictObject({ kind: z.literal('becomesEnchantmentOnly') }),
  z.strictObject({
    kind: z.literal('setCreatureTypeOnly'),
    subtype: z.string().regex(PRINTED_SUBTYPE_PATTERN),
    color: ColorSchema.optional(),
  }),
  z.strictObject({
    kind: z.literal('statBonusPerBoardCount'),
    power: z.int().min(-5).max(5),
    toughness: z.int().min(-5).max(5),
    countKind: z.enum([
      'yourHand',
      'yourGraveyard',
      'allGraveyardCreatures',
      'otherEnchantments',
      'attachedAuras',
      'attachedAurasAndEquipment',
    ]),
  }),
  z.strictObject({ kind: z.literal('grantOutlawManaAbility') }),
  z.strictObject({ kind: z.literal('setColor'), color: ColorSchema }),
  z.strictObject({ kind: z.literal('cantBeTargetOfSpells') }),
  z.strictObject({
    kind: z.literal('asLongAsHostIsCreatureLoseFlying'),
    power: z.int().min(-10).max(10),
    toughness: z.int().min(-10).max(10),
  }),
  z.strictObject({
    kind: z.literal('statBonusPerCreaturesAndAurasYouControl'),
    power: z.int().min(1).max(5),
    toughness: z.int().min(1).max(5),
  }),
  z.strictObject({
    kind: z.literal('blocksEachCombatIfAble'),
  }),
  z.strictObject({
    kind: z.literal('sacrificeWhenTargeted'),
  }),
]);

/** Which property of the enchanted creature one modification changes. */
export type AuraModificationKind = z.infer<typeof AuraModificationSchema>['kind'];

/** The subset of that a generated Aura may print. */
export type ModelAuraModificationKind = z.infer<typeof ModelAuraModificationSchema>['kind'];

/**
 * Every kind a *generated* Aura's modification may be, read off the four
 * schemas that make up the model union rather than typed out beside them.
 *
 * The device `MODEL_EFFECT_KINDS` and `MODEL_ABILITY_KINDS` use, and here for
 * the same reason: `@mtg/setgen` states which of these an Aura slot may print
 * and reads the printed card back against that statement, so a member added to
 * the model union tomorrow reaches the generator's vocabulary by construction
 * instead of by two lists agreeing. A member added to the *engine* union does
 * not reach it at all, which is the point of the split above.
 */
export const AURA_MODIFICATION_KINDS: readonly ModelAuraModificationKind[] = [
  ...AuraStaticModificationSchema.options.map((option) => option.shape.kind.value),
  ...AuraCombatModificationSchema.options.map((option) => option.shape.kind.value),
  AuraLandwalkModificationSchema.shape.kind.value,
  AuraControlModificationSchema.shape.kind.value,
];

/** The bounded Aura subset justified by the M11/M13 reference corpus. */
export const AuraSchema = auraClause(
  z.enum([
    'creature',
    'artifactOrCreature',
    'land',
    'nonlandPermanent',
    'permanent',
    'artifact',
    'equipment',
    'mountain',
    'artifactYouControl',
    'creatureOrLand',
    'creatureOrVehicle',
    'tappedCreature',
    'creatureYouControl',
    'mountainYouControl',
    'player',
    'creatureYouDontControl',
    'forest',
    'plains',
    'island',
    'swamp',
    'enchantment',
    'planeswalker',
    'opponent',
    'landYouControl',
    'basicLandYouControl',
    'nonbasicLand',
    'creatureOrEnchantment',
    'creatureOrPlaneswalker',
    'artifactOrCreatureYouControl',
    'artifactCreatureOrPlaneswalker',
    'modifiedCreature',
    'artifactCreature',
    'forestOrPlains',
  ]),
  AuraModificationSchema,
  ENGINE_AURA_MODIFICATION_LIMITS,
).extend({
  printedKeywordReminder: z.union([z.literal(true), z.literal('alternate')]).optional(),
  /**
   * Righteous Authority's closed layer-7c capability: +1/+1 per card in the
   * enchanted creature controller's live hand. Hidden-zone counts are not
   * battlefield tallies, so this stays outside the model-facing Aura union.
   */
  enchantedControllerHandSizeBonus: z.literal(true).optional(),
  /**
   * Urban Burgeoning's turn-based-action permission for its enchanted land.
   *
   * This is an Aura clause rather than a characteristic modification: untap
   * steps do not use the stack or grant priority, and Forge represents it as
   * `Mode$ UntapOtherPlayer`. Keeping it beside `modifications` also leaves
   * that shared exhaustive union—and every generator-visible schema—unchanged.
   */
  untapsDuringEachOtherPlayersUntapStep: z.literal(true).optional(),
  umbraArmor: z.literal(true).optional(),
  /** CR 614.12c / 305.7: as this Aura enters, its controller chooses a basic land type. */
  asEntersChooseBasicLandType: z.literal(true).optional(),
  /** CR 614.1a: double all damage dealt to enchanted player (Curse of Bloodletting). */
  doubleDamageToEnchantedPlayer: z.literal(true).optional(),
  /** CR 101.2: enchanted player can't cast more than one spell each turn (Curse of Exhaustion). */
  enchantedPlayerOneSpellPerTurn: z.literal(true).optional(),
  /** Hand-authored Oracle ordering for Auras whose static clause precedes their abilities. */
  printedModificationsBeforeAbilities: z.literal(true).optional(),
  /** Enchant nonblack creature etc. — excludes hosts carrying any listed color. */
  enchantExcludeColors: z.array(ColorSchema).min(1).max(5).optional(),
  /** Enchant green creature / red or green creature — requires host to carry one of these colors. */
  enchantColors: z.array(ColorSchema).min(1).max(5).optional(),
  /** Enchant creature with mana value N or less (Threads of Disloyalty). */
  enchantMaxManaValue: z.int().min(0).max(20).optional(),
  /** Enchant creature with power N or less (Runner's Bane). */
  enchantMaxPower: z.int().min(0).max(20).optional(),
  /** Enchant creature without flying (Roots, Trapped in the Tower). */
  enchantExcludeKeyword: z.literal('flying').optional(),
  /** Enchant non-Wall creature (Aggression, Consuming Ferocity). */
  enchantExcludeSubtype: z
    .string()
    .regex(/^[A-Z][a-z]+$/u)
    .optional(),
  /** CR 614.12c: as this Aura enters, choose a color (Utopia Sprawl, Pentarch Ward). */
  asEntersChooseColor: z.literal(true).optional(),
  /** CR 101.2: enchanted player can't activate non-mana non-loyalty abilities (Overwhelming Splendor). */
  enchantedPlayerCantActivateNonManaNonLoyalty: z.literal(true).optional(),
  /** CR 601.2c: can't choose an untapped permanent as target when cast (Dream Leash). */
  cantCastTargetingUntapped: z.literal(true).optional(),
  /** CR 724: enchanted creature doesn't untap unless its controller is the monarch (Fall from Favor). */
  doesNotUntapUnlessMonarch: z.literal(true).optional(),
  /** CR 702.122: enchanted creature can't crew Vehicles (Revoke Privileges). */
  cantCrewVehicles: z.literal(true).optional(),
  /** CR 601.3b: may cast as though it had flash; if cast at instant speed, sacrifice at next cleanup step. */
  flashUnlessCleanupSacrifice: z.literal(true).optional(),
  /** CR 303.4 / 702: enchanted permanent can't be enchanted by other Auras (Consecrate Land, Anti-Magic Aura). */
  cantBeEnchantedByOtherAuras: z.literal(true).optional(),
});

/** That clause narrowed to what a fill batch may answer with. */
export const ModelAuraSchema = auraClause(
  z.literal('creature'),
  ModelAuraModificationSchema,
  AURA_MODIFICATION_LIMITS,
);

/** Enchantment as-enters replacements (Mana Bloom's chosen-X charge counters, Nevermore's chosen card name, Imminent Doom, Ashling's Prerogative parity choice, Xenograft's chosen creature type, or single-color entry choice). */
const EnchantmentEntryReplacementSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('entersWithCounters'),
    counter: z.enum([
      'plusOnePlusOne',
      'minusOneMinusOne',
      'charge',
      'wish',
      'lore',
      'gem',
      'brick',
      'doom',
      'flood',
      'time',
      'scream',
      'fade',
      'hour',
    ]),
    count: z.union([z.int().min(1), ChosenXSchema]),
    printedFading: z.enum(['none', 'creature', 'artifact', 'enchantment']).optional(),
  }),
  z.strictObject({
    kind: z.literal('chooseCardName'),
    nonland: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('chooseParity'),
  }),
  z.strictObject({ kind: z.literal('chooseCreatureType') }),
  z.strictObject({ kind: z.literal('chooseAColor') }),
  z.strictObject({ kind: z.literal('becomesDayIfNeither') }),
  z.strictObject({ kind: z.literal('eachPlayerChoosesWarOrPeace') }),
  EntersAsCopyOfCreatureSchema,
]);

/** CR 714: One chapter ability on a Saga enchantment. */
export const SagaChapterSchema = z.strictObject({
  chapters: z
    .array(z.int().min(1).max(6))
    .min(1)
    .max(4)
    .refine(
      (chapters) => chapters.every((n, i) => i === 0 || n > (chapters[i - 1] ?? 0)),
      'chapter numbers must be strictly increasing',
    ),
  effects: z.array(CardEffectSchema).min(1).max(4),
});
export type SagaChapter = z.infer<typeof SagaChapterSchema>;

/** CR 716: Specialized static/replacement/cost-reduction rule on a Class level. */
export const ClassLevelRuleSchema = z.strictObject({
  kind: z.enum([
    'sorcererTapCreaturesMana',
    'fortuneTellerCastTopIfSpellCast',
    'fortuneTellerNonHandDiscount',
    'ninjaTeenGraveyardSneak',
    'fisherReplaceFishWithShark',
    'fisherReplaceSharkWithOctopus',
    'barbarianExtraDieRoll',
    'barbarianRollPumpMenace',
    'alchemistTreasureTwoMana',
    'alchemistTreasureCastDamage',
    'bardLegendaryEntersPlusOne',
    'bardLegendaryDiscount',
    'monkSecondSpellDiscount',
    'monkUpkeepExileCastIfAnother',
    'artificerFirstArtifactDiscount',
    'roguePlayExiledAnyColor',
    'fighterEquipDiscount',
    'innkeeperCounterPermanentsWard1',
    'innkeeperDoubleCounters',
    'blacksmithEquippedDoubleStrikeHaste',
    'gourmandArtifactsAreFoods',
    'artistNoncreatureDiscount',
    'artistNoncombatDamagePlusTwo',
    'clericGainLifePlusOne',
    'rangerCastCreaturesFromTop',
    'druidPlayAdditionalLand',
    'paladinOpponentSpellsCostMore',
    'wizardNoMaxHandSize',
    'lookAtTopAnyTime',
    'echoesDoubleColorlessTriggers',
  ]),
  printedText: z.string().min(1).max(320),
});
export type ClassLevelRule = z.infer<typeof ClassLevelRuleSchema>;

/** CR 716: One level tier on an Enchantment — Class. */
export const ClassLevelSchema = z.strictObject({
  level: z.int().min(1).max(3),
  cost: ManaCostSchema.optional(),
  abilities: z.array(AbilitySchema).max(4),
  onBecomeLevel: z.array(CardEffectSchema).max(3).optional(),
  onBecomeLevelPrintedText: z.string().min(1).max(320).optional(),
  classRules: z.array(ClassLevelRuleSchema).max(3).optional(),
});
export type ClassLevel = z.infer<typeof ClassLevelSchema>;

/** CR 205.3h / CR 702.124i: Specialized commander-granted rule on a Legendary Enchantment — Background. */
export const BackgroundRuleSchema = z.strictObject({
  kind: z.enum([
    'dungeonRoomTriggersAdditionalTime',
    'firstDrawSurveil2',
    'firstDragonSpellDiscount',
    'commanderSpellsGainOffspring2',
    'commanderAndOthersEnterWithPlusOne',
    'castFromExileDamage',
    'partyCreatureTriggersAdditionalTime',
    'createACharacter',
    'folkHeroSharedTypeDraw',
    'feywildCombatDamageFaerieDragon',
    'cloakwoodEndStepSquirrels',
    'dragonCultistEndStepDragon',
    'farTravelerEndStepBlink',
    'agentIronThroneArtifactCreatureDies',
    'candlekeepEntersOrLeavesDraw',
    'criminalPastGraveyardPower',
    'hauntedOneTappedBoostUndying',
    'nobleHeritageUpkeepProtection',
    'popularEntertainerGoad',
    'shamelessCharlatanCopy',
    'tavernBrawlerUpkeepImpulse',
    'masterChefCounters',
    'swordCoastSailorUnblockable',
    'guildArtisanTreasures',
    'agentShadowThievesPump',
    'veteranSoldierTokens',
    'hardyOutlanderPump',
    'streetUrchinPing',
    'clanCrafterDraw',
    'flamingFistDoubleStrike',
    'inspiringLeaderTokens',
    'cultistUpkeepSacrifice',
  ]),
  printedText: z.string().min(1).max(450),
});
export type BackgroundRule = z.infer<typeof BackgroundRuleSchema>;

/** CR 205.3h / CR 702.124i: Static grant from a Background to commander creatures you own. */
export const BackgroundGrantSchema = z.strictObject({
  power: z.int().min(-10).max(20).optional(),
  toughness: z.int().min(-10).max(20).optional(),
  basePower: z.int().min(0).max(20).optional(),
  baseToughness: z.int().min(0).max(20).optional(),
  addSubtypes: z.array(z.string().min(1)).min(1).max(6).optional(),
  keywords: z.array(KeywordSchema).min(1).max(4).optional(),
  keywordAbilities: z.array(KeywordAbilitySchema).min(1).max(4).optional(),
  abilities: z.array(AbilitySchema).max(4).optional(),
  backgroundRules: z.array(BackgroundRuleSchema).max(3).optional(),
  printedText: z.string().min(1).max(600),
});
export type BackgroundGrant = z.infer<typeof BackgroundGrantSchema>;

/**
 * Noncreature enchantment permanent. `aura` is absent for blanket
 * enchantments and present only when the spell targets and enters attached.
 */
const EnchantmentFaceSchema = z.strictObject({
  ...baseShape,
  ...permanentOpeningHandShape,
  ...castableCostShape,
  kind: z.literal('enchantment'),
  kindred: z.literal(true).optional(),
  manaCost: ManaCostSchema,
  artifact: z.literal(true).optional(),
  aura: AuraSchema.optional(),
  /** CR 714: chapter abilities for an Enchantment — Saga. */
  sagaChapters: z.array(SagaChapterSchema).min(1).max(4).optional(),
  printedSagaReminder: z.literal(true).optional(),
  /** CR 716: level tiers for an Enchantment — Class. */
  classLevels: z.array(ClassLevelSchema).min(2).max(3).optional(),
  printedClassReminder: z.literal(true).optional(),
  /** CR 205.3h / CR 702.124i: commander grant for a Legendary Enchantment — Background. */
  backgroundGrant: BackgroundGrantSchema.optional(),
  /** Fate Reforged Siege cycle: as this enchantment enters, choose Khans or Dragons. */
  chooseKhansOrDragons: z.literal(true).optional(),
  /** CR 305.7: nonbasic lands are <BasicLandType> (e.g. Blood Moon). */
  nonbasicLandsAreBasicLandType: BasicLandTypeSchema.optional(),
  entryReplacement: EnchantmentEntryReplacementSchema.optional(),
  /** Source-faithful presentation only; entry semantics remain in `entryReplacement`. */
  printedEntryReference: z.literal('thisEnchantment').optional(),
  /** CR 709.5: printed Room reminder line on each door half. */
  printedRoomReminder: z.literal(true).optional(),
  /** CR 601.3b / Necromancy: may cast as though flash; if cast at instant speed, sacrifice at next cleanup step. */
  flashUnlessCleanupSacrifice: z.literal(true).optional(),
});

/**
 * Bounded intrinsic CR 614 land-entry text supported exactly by the kernel.
 *
 * Its first member is `PermanentEntryReplacementSchema` itself rather than a
 * second literal of the same object, so "enters tapped" has one definition and
 * a land and a mana rock cannot drift into two encodings of one clause.
 *
 * The second member stays here, and stays land-only, on the same counted
 * ground the first one traveled on: all 80 printed cards reading "enters
 * tapped unless you control a <basic land type>" are lands, and the condition
 * `arrivalOf` evaluates for it asks `landsControlledBy` — a question about the
 * mana base that only a land has ever been printed asking about itself.
 */
export const LandEntryConditionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('opponentsAtLeast'), count: z.int().min(2).max(10) }),
  z.strictObject({ kind: z.literal('controlsPlaneswalker') }),
  z.strictObject({ kind: z.literal('anyPlayerLifeAtMost'), life: z.int().min(1).max(40) }),
  z.strictObject({ kind: z.literal('opponentsControlLandsAtLeast'), count: z.int().min(1).max(20) }),
  z.strictObject({ kind: z.literal('controlsBasicLand') }),
  z.strictObject({ kind: z.literal('controlsLegendaryCreature') }),
  z.strictObject({
    kind: z.literal('controlsBasicLandSubtypeAtLeast'),
    landType: BasicLandTypeSchema,
    count: z.int().min(1).max(10),
    excludeSource: z.literal(true).optional(),
  }),
  z.strictObject({ kind: z.literal('turnNumberAtMost'), count: z.int().min(1).max(10) }),
  z.strictObject({
    kind: z.literal('controlsColorPermanent'),
    colors: z.array(ColorSchema).min(1).max(5),
  }),
  z.strictObject({
    kind: z.literal('controlsSubtype'),
    subtype: z.string().min(1).max(40),
    secondSubtype: z.string().min(1).max(40).optional(),
  }),
]);
export type LandEntryCondition = z.infer<typeof LandEntryConditionSchema>;

export const LandEntryReplacementSchema = z.discriminatedUnion('kind', [
  EntersTappedSchema,
  EntersWithCountersSchema,
  PayLifeOrEntersTappedSchema,
  z.strictObject({ kind: z.literal('sacrificeTwoUntappedLandsOrGraveyard') }),
  z.strictObject({
    kind: z.literal('entersTappedUnless'),
    condition: CountComparisonSchema.refine(({ count, comparison, threshold }) => {
      if (count.zone !== 'battlefield' || count.whose !== 'you' || threshold < 1) return false;
      const { cardTypes, supertypes } = count.filter;
      if (cardTypes?.length !== 1 || cardTypes[0] !== 'land') return false;
      if (supertypes === undefined)
        return (
          Object.keys(count.filter).length === 1 &&
          count.excludeSource === true &&
          (comparison === 'LE' || comparison === 'GE')
        );
      return (
        Object.keys(count.filter).length === 2 &&
        supertypes.length === 1 &&
        supertypes[0] === 'basic' &&
        count.excludeSource === undefined &&
        comparison === 'GE'
      );
    }),
  }),
  z.strictObject({
    kind: z.literal('entersTappedUnlessControlsLandSubtype'),
    landTypes: z.array(BasicLandTypeSchema).min(1).max(2),
  }),
  z.strictObject({ kind: z.literal('chooseCreatureType') }),
  z.strictObject({
    kind: z.literal('entersTappedUnlessRevealFromHand'),
    subtype: z.string().min(1).max(40),
    secondSubtype: z.string().min(1).max(40).optional(),
    orControlsSubtype: z.literal(true).optional(),
    chooseColor: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('entersTappedUnlessCondition'),
    condition: LandEntryConditionSchema,
  }),
  z.strictObject({
    kind: z.literal('entersTappedChooseColor'),
    exceptColor: ColorSchema.optional(),
    printedAsItEnters: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('chooseBasicLandTypeAndPayLifeOrEntersTapped'),
    payLife: z.int().min(1).max(10),
  }),
  z.strictObject({
    kind: z.literal('entersTappedUnlessAndChooseBasicLandType'),
    maxOtherLands: z.int().min(1).max(10),
  }),
  z.strictObject({
    kind: z.literal('chooseSubtypeFromList'),
    subtypes: z.array(z.string().min(1).max(40)).min(2).max(12),
  }),
  z.strictObject({
    kind: z.literal('entersTappedAsCopyOfLand'),
    fromZone: z.enum(['battlefield', 'graveyard']),
    addSubtype: z.string().min(1).max(40).optional(),
  }),
]);

const LandFaceSchema = z.strictObject({
  ...baseShape,
  ...permanentOpeningHandShape,
  kind: z.literal('land'),
  /** Still played as a land, with artifact as an additional card type. */
  artifact: z.literal(true).optional(),
  /** Still played as a land, with enchantment as an additional card type (Valgavoth's Lair). */
  enchantment: z.literal(true).optional(),
  /** Present exactly on Basic lands; nonbasic land types live in `subtypes`. */
  basicLandType: BasicLandTypeSchema.optional(),
  producesMana: z.array(ManaColorSchema).max(6).default([]),
  entryReplacement: LandEntryReplacementSchema.optional(),
  /** Source-faithful presentation only; land entry semantics remain in `entryReplacement`. */
  printedEntryReference: z.literal('thisLand').optional(),
  /** Source-faithful presentation for a land whose entry clause precedes its keywords. */
  printedEntryBeforeKeywords: z.literal(true).optional(),
  /** Source-faithful presentation for lands whose intrinsic mana reminder precedes entry text. */
  printedManaAbilityFirst: z.literal(true).optional(),
  printedManaCommaList: z.literal(true).optional(),
  /** CR 305.7: Layer 4 static rule making every land also have the named basic land subtype. */
  eachLandIsAlsoBasicLandType: BasicLandTypeSchema.optional(),
  /** CR 205.3i: Layer 4 static rule making this land have every nonbasic land type (Planar Nexus). */
  everyNonbasicLandType: z.literal(true).optional(),
  /** CR 305.7: Layer 4 static rule applying this land's chosen basic land type (Multiversal Passage, Thran Portal). */
  chosenBasicLandTypeMode: z.enum(['replace', 'inAddition']).optional(),
  /** CR 602.2b: Mana abilities of this land cost an additional N life to activate (Thran Portal). */
  manaAbilitiesCostLife: z.int().min(1).max(5).optional(),
  /** CR 614.1c: Gates you control enter untapped (Gond Gate). */
  gatesEnterUntapped: z.literal(true).optional(),
  /** CR 714: Chapter abilities & reminder text on Enchantment Land Sagas (Urza's Saga). */
  sagaChapters: z.array(SagaChapterSchema).min(1).max(4).optional(),
  printedSagaReminder: z.literal(true).optional(),
});

const ModalLandFaceSchema = LandFaceSchema.omit({
  id: true,
  rarity: true,
  set: true,
  openingHandAction: true,
});
export const TransformLandBackFaceSchema = ModalLandFaceSchema.extend({
  printedTransformsFrom: z.literal(true).optional(),
});
const modalLandShape = { modalLand: ModalLandFaceSchema.optional() };

const LevelTierSchema = CreatureFaceSchema.pick({
  power: true,
  toughness: true,
  keywords: true,
  keywordAbilities: true,
  keywordLineGroups: true,
  printedKeywordReminders: true,
}).extend({
  minimum: z.int().positive(),
  abilities: z.array(AbilitySchema).max(1).default([]),
});
const LevelUpSchema = z.strictObject({
  mana: ManaCostSchema.refine((mana) => !mana.hasX),
  tiers: z
    .tuple([LevelTierSchema, LevelTierSchema])
    .refine(([first, second]) => first.minimum < second.minimum),
});

const transformedFacePhysicalFields = {
  id: true,
  rarity: true,
  set: true,
  manaCost: true,
  kicker: true,
  buyback: true,
  escape: true,
  alternativeCost: true,
  castingRestriction: true,
  convoke: true,
  delve: true,
  devoid: true,
  improvise: true,
  noManaCost: true,
  colorIndicator: true,
  printedHybridManaReminder: true,
  printedHybridManaReminderRow: true,
} as const;

/**
 * The creature back face of a transforming double-faced creature (CR 712).
 *
 * This is the closed creature-to-creature subset: the permanent keeps its
 * object identity, counters, damage and summoning-sickness status while
 * `@mtg/kernel` swaps which face's characteristics it has. The face has no
 * mana cost of its own (CR 712.8e reads the front's mana value) and states
 * its own colors, the way a printed color indicator does.
 */
export const TransformCreatureBackFaceSchema = CreatureFaceSchema.omit({
  ...transformedFacePhysicalFields,
  openingHandAction: true,
});

/**
 * The planeswalker back face of a transforming double-faced creature (CR 712,
 * e.g. Magic Origins flip-walkers). It enters transformed with loyalty counters
 * equal to its `startingLoyalty` (CR 306.5b).
 */
export const TransformPlaneswalkerBackFaceSchema = z.strictObject({
  kind: z.literal('planeswalker'),
  name: z.string().min(1).max(60),
  supertypes: z.array(SupertypeSchema).default([]).refine(uniqueEntries, 'supertypes must be unique'),
  subtypes: z.array(z.string().min(1).max(40)).default([]).refine(uniqueEntries, 'subtypes must be unique'),
  colors: z.array(ColorSchema).default([]).refine(uniqueEntries, 'colors must be unique'),
  startingLoyalty: z.int().min(0).max(20).optional(),
  printedLoyaltyUnbracketed: z.literal(true).optional(),
  abilities: z.array(AbilitySchema).max(5).default([]),
});

export const TransformEnchantmentBackFaceSchema = EnchantmentFaceSchema.omit({
  ...transformedFacePhysicalFields,
  openingHandAction: true,
});

export const TransformCreatureOrPlaneswalkerBackFaceSchema = z.discriminatedUnion('kind', [
  TransformCreatureBackFaceSchema,
  TransformPlaneswalkerBackFaceSchema,
  TransformEnchantmentBackFaceSchema,
]);

/**
 * Any permanent back face of a transforming double-faced permanent (CR 712).
 *
 * Shared across creatures, artifacts, enchantments (including Sagas), lands,
 * and planeswalkers so every permanent-to-permanent transforming DFC reuses
 * one closed back-face union without duplicating schemas per front card kind.
 */
export const TransformPermanentBackFaceSchema = z.discriminatedUnion('kind', [
  TransformCreatureBackFaceSchema,
  TransformArtifactBackFaceSchema,
  TransformEnchantmentBackFaceSchema,
  TransformPlaneswalkerBackFaceSchema,
  TransformLandBackFaceSchema,
]);

/** A planeswalker permanent. Loyalty is source state, never power/toughness. */
const PlaneswalkerFaceSchema = z.strictObject({
  ...baseShape,
  ...permanentOpeningHandShape,
  ...castableCostShape,
  kind: z.literal('planeswalker'),
  abilities: z.array(AbilitySchema).max(5).default([]),
  manaCost: ManaCostSchema,
  startingLoyalty: z.int(),
  /** CR 306.5b / 107.3m: planeswalker enters with X loyalty counters (e.g. Nissa, Steward of Elements). */
  startingLoyaltyX: z.literal(true).optional(),
  printedLoyaltyUnbracketed: z.literal(true).optional(),
  entersWithLoyaltyEqualToLands: z.literal(true).optional(),
  offBattlefieldCreature: z
    .strictObject({
      power: z.int(),
      toughness: z.int(),
      subtypes: z
        .array(z.string().min(1).max(40))
        .min(1)
        .max(6)
        .refine(uniqueEntries, 'off-battlefield creature subtypes must be unique'),
    })
    .optional(),
  /** CR 614.1c / Tibalt, Cosmic Impostor: as enters, get emblem allowing play of cards exiled with this permanent. */
  entryReplacement: z.strictObject({ kind: z.literal('createTibaltEmblem') }).optional(),
});

/**
 * Castable back face of a modal double-faced card (CR 712.7 / CR 712.11).
 *
 * Unlike a transforming back face, a modal back face carries its own printed
 * mana cost and colors and is chosen as the card is cast from hand (or another
 * castable zone).
 */
export const ModalCastableBackFaceSchema = z.discriminatedUnion('kind', [
  CreatureFaceSchema.omit({ ...physicalCardFields, openingHandAction: true }),
  InstantFaceSchema.omit(physicalCardFields),
  SorceryFaceSchema.omit(physicalCardFields),
  ArtifactFaceSchema.omit({ ...physicalCardFields, openingHandAction: true }),
  EnchantmentFaceSchema.omit({ ...physicalCardFields, openingHandAction: true }),
  PlaneswalkerFaceSchema.omit({ ...physicalCardFields, openingHandAction: true }),
]);
const modalBackFaceShape = { modalBackFace: ModalCastableBackFaceSchema.optional() };

export const ArtifactCardSchema = ArtifactFaceSchema.extend({
  ...adventureShape,
  ...modalLandShape,
  ...modalBackFaceShape,
  backFace: TransformPermanentBackFaceSchema.optional(),
});
const RoomDoorFaceSchema = EnchantmentFaceSchema.omit(physicalCardFields);
const splitRoomShape = {
  /** CR 709.5: Duskmourn Room split enchantment with two doors that unlock independently. */
  splitRoom: z
    .strictObject({
      faces: z.tuple([RoomDoorFaceSchema, RoomDoorFaceSchema]),
    })
    .optional(),
};

export const EnchantmentCardSchema = EnchantmentFaceSchema.extend({
  ...adventureShape,
  ...modalLandShape,
  ...modalBackFaceShape,
  ...splitRoomShape,
  backFace: TransformPermanentBackFaceSchema.optional(),
});

export const CreatureCardSchema = CreatureFaceSchema.extend({
  /**
   * CR 305.9: a Land Creature (Dryad Arbor). Played as a land with no mana
   * cost, explicit color indicator in `colors`, and intrinsic mana from basic
   * land subtypes in `subtypes`, while still obeying creature summoning
   * sickness and combat rules. Outside every generator schema.
   */
  land: z.literal(true).optional(),
  /** CR 702.103: Bestow enchantment creatures, outside generation. */
  bestow: z
    .strictObject({
      manaCost: ManaCostSchema.refine((cost) => !cost.hasX),
      modifications: z.array(AuraModificationSchema).min(1).max(10),
      alsoModifiesSelf: z.literal(true).optional(),
      /** CR 702.103 + CR 701.59 / Detective's Phoenix: collect evidence N as part of bestow cost. */
      collectEvidence: z.int().min(1).max(20).optional(),
      /** CR 702.103 / Detective's Phoenix: may cast this card from graveyard using its bestow ability. */
      castFromGraveyard: z.literal(true).optional(),
      /** Omit the standard Bestow reminder when printed bare (e.g. Springheart Nantuko). */
      printedOmitReminder: z.literal(true).optional(),
      /** Printed reminder for collect-evidence bestow cost. */
      printedCollectEvidenceReminder: z.literal(true).optional(),
    })
    .optional(),
  ...adventureShape,
  ...prepareSpellShape,
  levelUp: LevelUpSchema.optional(),
  ...modalLandShape,
  ...modalBackFaceShape,
  backFace: TransformPermanentBackFaceSchema.optional(),
});
export const InstantCardSchema = InstantFaceSchema.extend({
  ...adventureShape,
  ...modalLandShape,
  ...modalBackFaceShape,
  ...splitSpellShape,
});
export const SorceryCardSchema = SorceryFaceSchema.extend({
  ...adventureShape,
  ...modalLandShape,
  ...modalBackFaceShape,
  ...splitSpellShape,
});
export const LandCardSchema = LandFaceSchema.extend({
  ...adventureShape,
  ...modalLandShape,
  ...modalBackFaceShape,
  backFace: TransformPermanentBackFaceSchema.optional(),
});
export const PlaneswalkerCardSchema = PlaneswalkerFaceSchema.extend({
  ...modalLandShape,
  ...modalBackFaceShape,
  backFace: TransformPermanentBackFaceSchema.optional(),
});

/**
 * The rules-bearing face of a transforming double-faced card.
 *
 * Physical identity, rarity, set position, and mana cost belong to the whole
 * card and are supplied by the front when this face becomes a spell. The face
 * otherwise reuses the ordinary card schemas, so a transformed creature,
 * permanent, instant, or sorcery has exactly the abilities and validation
 * surface its single-faced counterpart has.
 */
export const TransformBackFaceSchema = z.discriminatedUnion('kind', [
  CreatureFaceSchema.omit({
    ...transformedFacePhysicalFields,
    openingHandAction: true,
  }),
  InstantFaceSchema.omit(transformedFacePhysicalFields),
  SorceryFaceSchema.omit(transformedFacePhysicalFields),
  ArtifactFaceSchema.omit({
    ...transformedFacePhysicalFields,
    openingHandAction: true,
  }),
  EnchantmentFaceSchema.omit({
    ...transformedFacePhysicalFields,
    openingHandAction: true,
  }),
  PlaneswalkerFaceSchema.omit({
    ...transformedFacePhysicalFields,
    openingHandAction: true,
  }),
]);

/** A Battle permanent. Its current defense lives in defense counters. */
export const BattleCardSchema = z.strictObject({
  ...baseShape,
  ...permanentOpeningHandShape,
  ...castableCostShape,
  kind: z.literal('battle'),
  manaCost: ManaCostSchema,
  defense: z.int().min(1).max(20),
  printedSiegeReminder: z.literal(true).optional(),
  backFace: TransformBackFaceSchema.optional(),
});

export const CardSchema = z.discriminatedUnion('kind', [
  CreatureCardSchema,
  InstantCardSchema,
  SorceryCardSchema,
  ArtifactCardSchema,
  LandCardSchema,
  PlaneswalkerCardSchema,
  EnchantmentCardSchema,
  BattleCardSchema,
]);

export type Card = z.infer<typeof CardSchema>;
export type CardInput = z.input<typeof CardSchema>;

export type CreatureCard = z.infer<typeof CreatureCardSchema>;
export type InstantCard = z.infer<typeof InstantCardSchema>;
export type SorceryCard = z.infer<typeof SorceryCardSchema>;
export type ArtifactCard = z.infer<typeof ArtifactCardSchema>;
export type LandCard = z.infer<typeof LandCardSchema>;
export type EnchantmentCard = z.infer<typeof EnchantmentCardSchema>;
export type Aura = z.infer<typeof AuraSchema>;
export type AuraLandwalkModification = z.infer<typeof AuraLandwalkModificationSchema>;
export type AuraModification = z.infer<typeof AuraModificationSchema>;
export type LandEntryReplacement = z.infer<typeof LandEntryReplacementSchema>;
export type PermanentEntryReplacement = z.infer<typeof PermanentEntryReplacementSchema>;
export type EntryCharacteristicMode = z.infer<typeof EntryCharacteristicModeSchema>;
export type PlaneswalkerCard = z.infer<typeof PlaneswalkerCardSchema>;
export type BattleCard = z.infer<typeof BattleCardSchema>;
export type TransformBackFace = z.infer<typeof TransformBackFaceSchema>;
export type TransformPermanentBackFace = z.infer<typeof TransformPermanentBackFaceSchema>;
export type TransformCreatureBackFace = z.infer<typeof TransformCreatureBackFaceSchema>;
export type TransformPlaneswalkerBackFace = z.infer<typeof TransformPlaneswalkerBackFaceSchema>;
export type TransformLandBackFace = z.infer<typeof TransformLandBackFaceSchema>;
export type TransformablePermanentCard =
  CreatureCard | ArtifactCard | EnchantmentCard | LandCard | PlaneswalkerCard;

/** CR 712: true iff `card` is a permanent card carrying a transforming `backFace`. */
export function hasTransformBackFace(
  card: Card,
): card is TransformablePermanentCard & { readonly backFace: TransformPermanentBackFace } {
  return (
    (card.kind === 'creature' ||
      card.kind === 'artifact' ||
      card.kind === 'enchantment' ||
      card.kind === 'land' ||
      card.kind === 'planeswalker') &&
    card.backFace !== undefined
  );
}

export type ModalCastableBackFace = z.infer<typeof ModalCastableBackFaceSchema>;

export function adventureFaceOf(card: Card): InstantCard | SorceryCard | null {
  if (!('adventure' in card) || card.adventure === undefined) return null;
  const {
    printedAdventureReminder: _reminder,
    adventureVariant: _variant,
    printedOmenReminder: _omenReminder,
    ...face
  } = card.adventure;
  return { ...face, id: card.id, rarity: card.rarity, set: card.set };
}

/** Materializes the prepared spell face of a prepare creature card with the physical card's identity. */
export function prepareSpellFaceOf(card: Card): InstantCard | SorceryCard | null {
  if (card.kind !== 'creature' || card.prepareSpell === undefined) return null;
  return { ...card.prepareSpell, id: card.id, rarity: card.rarity, set: card.set };
}

/** Materializes the chosen split spell with the physical card's identity. */
export function splitSpellFaceOf(card: Card, index: 0 | 1): InstantCard | SorceryCard | null {
  if (!isSpellCard(card) || card.splitSpell === undefined) return null;
  return { ...card.splitSpell.faces[index], id: card.id, rarity: card.rarity, set: card.set };
}

/** CR 709.5: true when `card` is a two-door Room split enchantment. */
export function isSplitRoom(card: Card): card is EnchantmentCard & {
  readonly splitRoom: NonNullable<EnchantmentCard['splitRoom']>;
} {
  return card.kind === 'enchantment' && card.splitRoom !== undefined;
}

/** CR 709.5: materializes the chosen Room door half with the physical card's identity. */
export function splitRoomFaceOf(card: Card, index: 0 | 1): EnchantmentCard | null {
  if (!isSplitRoom(card)) return null;
  return { ...card.splitRoom.faces[index], id: card.id, rarity: card.rarity, set: card.set };
}

/**
 * Materializes a fused split spell (CR 702.102) combining both halves in
 * left-then-right resolution order with combined cost and colors.
 */
export function fusedSplitSpellFaceOf(card: Card): InstantCard | SorceryCard | null {
  if (!isSpellCard(card) || card.splitSpell?.fuse !== true) return null;
  const [front, back] = card.splitSpell.faces;
  const kind = front.kind === 'sorcery' || back.kind === 'sorcery' ? 'sorcery' : 'instant';
  const colors = sortColors([...new Set([...front.colors, ...back.colors])]);
  const manaCost = splitSpellManaCost(front.manaCost, back.manaCost);
  const effects = [...front.effects, ...back.effects];
  const base = {
    id: card.id,
    name: card.name,
    rarity: card.rarity,
    set: card.set,
    supertypes: [],
    subtypes: [],
    colors,
    manaCost,
    keywords: [],
    effects,
    abilities: [],
    costReduction: null,
  };
  return kind === 'sorcery' ? { ...base, kind: 'sorcery' } : { ...base, kind: 'instant' };
}

/** CR 709.4: the physical split card's mana cost combines both halves. */
export function splitSpellManaCost(front: ManaCost, back: ManaCost): ManaCost {
  const hybrid: NonNullable<ManaCost['hybrid']> = {};
  for (const [pair, count] of [...hybridPips(front), ...hybridPips(back)]) {
    hybrid[pair] = (hybrid[pair] ?? 0) + count;
  }
  const c = (front.C ?? 0) + (back.C ?? 0);
  return {
    generic: front.generic + back.generic,
    W: front.W + back.W,
    U: front.U + back.U,
    B: front.B + back.B,
    R: front.R + back.R,
    G: front.G + back.G,
    ...(c > 0 ? { C: c } : {}),
    hasX: front.hasX || back.hasX,
    ...(Object.keys(hybrid).length === 0 ? {} : { hybrid }),
  };
}

/** Materializes the chosen land face with the physical front's identity. */
export function modalLandFaceOf(card: Card): LandCard | null {
  if (!('modalLand' in card) || card.modalLand === undefined) return null;
  return { ...card.modalLand, id: card.id, rarity: card.rarity, set: card.set };
}

/** Materializes the chosen castable back face of a modal DFC with the physical front's identity. */
export function modalBackFaceOf(card: Card): CastableCard | null {
  if (!('modalBackFace' in card) || card.modalBackFace === undefined) return null;
  return { ...card.modalBackFace, id: card.id, rarity: card.rarity, set: card.set } as CastableCard;
}

/** Materializes a DFC's active back face with the physical front's identity. */
export function transformedBackFaceOf(card: BattleCard): CastableCard | null;
export function transformedBackFaceOf(card: BattleCard | TransformablePermanentCard): Card | null;
export function transformedBackFaceOf(card: BattleCard | TransformablePermanentCard): Card | null {
  if (card.backFace === undefined) return null;
  if (card.backFace.kind === 'land') {
    const { printedTransformsFrom: _tf, ...landFields } = card.backFace;
    return LandCardSchema.parse({
      ...landFields,
      id: card.id,
      rarity: card.rarity,
      set: card.set,
    });
  }
  return CardSchema.parse({
    ...card.backFace,
    ...(card.backFace.kind === 'planeswalker' ? { startingLoyalty: card.backFace.startingLoyalty ?? 0 } : {}),
    id: card.id,
    rarity: card.rarity,
    set: card.set,
    manaCost: {},
  });
}

/**
 * The face a transformed permanent has on the battlefield.
 *
 * CR 712.8e gives a back face the mana value of its front face, so the
 * kernel's face carries the front's mana cost (or `{}` for a land front face):
 * every mana-value filter then reads the right number without learning about
 * faces. Colors stay the back face's own (`colors` is explicit, never derived
 * from the cost).
 */
export function transformedPermanentFaceOf(
  card: TransformablePermanentCard,
): CreatureCard | PlaneswalkerCard | ArtifactCard | EnchantmentCard | LandCard | null {
  if (card.backFace === undefined) return null;
  const inheritedManaCost = card.kind === 'land' ? {} : card.manaCost;
  if (card.backFace.kind === 'land') {
    const { printedTransformsFrom: _tf, ...landFields } = card.backFace;
    return LandCardSchema.parse({
      ...landFields,
      id: card.id,
      rarity: card.rarity,
      set: card.set,
    });
  }
  if (card.backFace.kind === 'planeswalker') {
    return PlaneswalkerCardSchema.parse({
      ...card.backFace,
      startingLoyalty: card.backFace.startingLoyalty ?? 0,
      id: card.id,
      rarity: card.rarity,
      set: card.set,
      manaCost: inheritedManaCost,
    });
  }
  if (card.backFace.kind === 'artifact') {
    return ArtifactCardSchema.parse({
      ...card.backFace,
      id: card.id,
      rarity: card.rarity,
      set: card.set,
      manaCost: inheritedManaCost,
    });
  }
  if (card.backFace.kind === 'enchantment') {
    return EnchantmentCardSchema.parse({
      ...card.backFace,
      id: card.id,
      rarity: card.rarity,
      set: card.set,
      manaCost: inheritedManaCost,
    });
  }
  return CreatureCardSchema.parse({
    ...card.backFace,
    id: card.id,
    rarity: card.rarity,
    set: card.set,
    manaCost: inheritedManaCost,
  });
}

/** The pregame action printed by this permanent, if any. */
export function openingHandActionOf(card: Card): CardOpeningHandAction | undefined {
  switch (card.kind) {
    case 'creature':
    case 'artifact':
    case 'enchantment':
    case 'land':
    case 'planeswalker':
    case 'battle':
      return card.openingHandAction;
    case 'instant':
    case 'sorcery':
      return undefined;
  }
}

/** Every card variant that carries a mana cost (everything except lands). */
export type CastableCard = Extract<Card, { manaCost: unknown }>;

export function isCreature(card: Card): card is CreatureCard {
  return card.kind === 'creature';
}

/** The P/T line printed on a creature card; CDA-backed values print as stars. */
export function printedPowerToughness(card: CreatureCard): string {
  const definition = card.characteristicPowerToughness;
  if (definition === undefined) {
    const definePt = card.abilities.find(
      (ability) =>
        ability.kind === 'static' && ability.scope === 'self' && ability.modification.kind === 'definePt',
    );
    if (definePt !== undefined && definePt.kind === 'static' && definePt.modification.kind === 'definePt') {
      const formatStar = (offset: number): string =>
        offset === 0 ? '*' : offset > 0 ? `${offset}+*` : `*-${Math.abs(offset)}`;
      return `${formatStar(definePt.modification.powerOffset)}/${formatStar(definePt.modification.toughnessOffset)}`;
    }
  }
  if (
    definition === undefined &&
    (card.entryReplacement?.kind === 'entersAsCharacteristicChoice' ||
      card.entryReplacement?.kind === 'moltenSentryFlip')
  )
    return '*/*';
  if (definition === undefined) return `${card.power}/${card.toughness}`;
  const { powerStar, toughnessStar } = characteristicPowerToughnessAxes(definition);
  const powerOffset = 'powerOffset' in definition ? (definition.powerOffset ?? 0) : 0;
  const toughnessOffset = 'toughnessOffset' in definition ? (definition.toughnessOffset ?? 0) : 0;
  const starPlus = 'printedStarPlus' in definition && definition.printedStarPlus === true;
  const formatStar = (offset: number): string =>
    offset === 0 ? '*' : starPlus ? `*+${offset}` : `${offset}+*`;
  const power = powerStar ? formatStar(powerOffset) : String(card.power);
  const toughness = toughnessStar ? formatStar(toughnessOffset) : String(card.toughness);
  return `${power}/${toughness}`;
}

export function isLand(card: Card): card is LandCard {
  return card.kind === 'land';
}

export function isLandCreature(card: Card): card is CreatureCard & { readonly land: true } {
  return card.kind === 'creature' && card.land === true;
}

/**
 * A Basic land (CR 205.4a), which two unrelated rules turn on: a set may print
 * one at several collector numbers without being a set with a duplicate card in
 * it, and a deck may play any number of them (CR 100.2a) where four is the limit
 * on everything else.
 *
 * `basicLandType` rather than the `basic` supertype, and the reason is the
 * uniqueness check's: that field is set on exactly the five Basic lands and on
 * nothing else, so it names the card class rather than a word on the type line.
 * The two callers were about to be two derivations of the same fact, which is
 * how a set-legality rule and a deck-legality rule come to disagree about what a
 * Swamp is.
 */
export function isBasicLand(card: Card): boolean {
  return card.kind === 'land' && card.basicLandType !== undefined;
}

/**
 * The entry replacement this card prints on itself, whatever kind it is.
 *
 * One derivation, because there were nearly two: the oracle renderer and
 * `arrivalOf` both have to know which clause a card prints, and the kernel's
 * copy read `card.kind === 'land' ? card.entryReplacement : undefined` while
 * the renderer's read the field inside its own land branch. A second card kind
 * carrying the field would have had to be added to both, and a card whose
 * printed face and whose kernel behavior disagree about entering tapped is the
 * worst shape this repository can ship. Widening the union of kinds that carry
 * the field is now an edit to `Card` alone.
 */
export function printedEntryReplacement(card: Card):
  | LandEntryReplacement
  | PermanentEntryReplacement
  | { readonly kind: 'chooseColor' }
  | { readonly kind: 'chooseTwoColors' }
  | {
      readonly kind: 'chooseCardName';
      readonly noncreature?: true | undefined;
      readonly nonland?: true | undefined;
      readonly nonlandOnly?: true | undefined;
    }
  | { readonly kind: 'chooseCardName'; readonly lookAtOpponentHand?: true | undefined }
  | { readonly kind: 'chooseAColor' }
  | { readonly kind: 'chooseCreatureType' }
  | { readonly kind: 'chooseParity' }
  | { readonly kind: 'becomesDayIfNeither' }
  | { readonly kind: 'imprintExileGraveyardCreature' }
  | { readonly kind: 'discardLandOrPutIntoGraveyard' }
  | { readonly kind: 'createTibaltEmblem' }
  | undefined {
  switch (card.kind) {
    case 'land':
    case 'artifact':
    case 'creature':
    case 'enchantment':
    case 'planeswalker':
      return card.entryReplacement;
    case 'instant':
    case 'sorcery':
    case 'battle':
      return undefined;
  }
}

export function isPlaneswalker(card: Card): card is PlaneswalkerCard {
  return card.kind === 'planeswalker';
}

export function isEnchantment(card: Card): card is EnchantmentCard {
  return card.kind === 'enchantment';
}

export function isAuraCard(card: Card): card is EnchantmentCard & { readonly aura: Aura } {
  return card.kind === 'enchantment' && card.aura !== undefined;
}

/**
 * The Aura clauses that compile to a CR 613 continuous effect, as opposed to the
 * combat permissions and the untap clause, which are read where they apply.
 *
 * Every consumer of an Aura's modifications branches on this predicate first —
 * the kernel's compiler (`attach.ts`), the oracle renderer, the deck evaluator
 * and the Forge transpiler — so a kind that belongs on this side and is left off
 * it is a card that parses, attaches and does nothing on all four.
 */
export function isStaticAuraModification(
  modification: AuraModification,
): modification is Extract<AuraModification, { kind: 'statBonus' | 'grantKeyword' | 'statBonusPer' }> {
  return (
    modification.kind === 'statBonus' ||
    modification.kind === 'grantKeyword' ||
    modification.kind === 'statBonusPer'
  );
}

/**
 * Whether the card is an artifact: the artifact variant, or a creature or land
 * with the flag set. Not a type guard, because the routes narrow
 * to different variants and the callers want the fact rather than the narrowing.
 *
 * One owner on purpose. Whether the card prints the word Artifact on its type
 * line (`typeLineParts`) and whether a renderer gives it an artifact treatment
 * (`frameTreatment` in `@mtg/ui`) are the same question, and a second copy of
 * this disjunction is how they would come to disagree.
 */
export function isArtifact(card: Card): boolean {
  return (
    card.kind === 'artifact' ||
    ((card.kind === 'creature' || card.kind === 'land' || card.kind === 'enchantment') &&
      card.artifact === true)
  );
}

/**
 * Every card type this card's type line prints (CR 205.1a), including extra
 * permanent types and the combined types of split spells.
 *
 * One owner, for the reason `isArtifact` has one — three readers had each
 * spelled the disjunction out: `printedCharacteristics` in `@mtg/kernel` built
 * `['creature', 'artifact']`, `hasCardType`'s no-layer short circuit special
 * cased the artifact kind, and CR 601.2f's cost reduction compared against
 * `card.kind` alone and so skipped every artifact creature spell (`mtg-0zhm`).
 * The third is what a fourth copy costs.
 */
export function printedCardTypes(card: Card): readonly Card['kind'][] {
  if (isSpellCard(card) && card.splitSpell !== undefined) {
    return [...new Set(card.splitSpell.faces.map((face) => face.kind))];
  }
  if (card.kind === 'creature') {
    const types: Card['kind'][] = ['creature'];
    if (card.artifact) types.push('artifact');
    if (card.enchantment === true) types.push('enchantment');
    if (card.land === true) types.push('land');
    return types;
  }
  if (card.kind === 'land') {
    const types: Card['kind'][] = ['land'];
    if (card.artifact === true) types.push('artifact');
    if (card.enchantment === true) types.push('enchantment');
    return types;
  }
  return card.kind !== 'artifact' && isArtifact(card) ? [card.kind, 'artifact'] : [card.kind];
}

export function isCastable(card: Card): card is CastableCard {
  return card.kind !== 'land' && !isLandCreature(card);
}

/** Instants and sorceries: cards that leave the stack for the graveyard. */
export function isSpellCard(card: Card): card is InstantCard | SorceryCard {
  return card.kind === 'instant' || card.kind === 'sorcery';
}

/** Cards that resolve onto the battlefield. */
export function isPermanentCard(card: Card): boolean {
  return !isSpellCard(card);
}

/** Mana value of a card; lands are 0. */
export function cardManaValue(card: Card): number {
  if (!isCastable(card)) return 0;
  return manaValue(card.manaCost);
}
