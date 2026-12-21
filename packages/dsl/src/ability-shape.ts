/**
 * The shape of a CR 113 printed ability, written once over whichever effect
 * union is wanted.
 *
 * ## Why this is a file rather than three declarations in `abilities.ts`
 *
 * A token can carry abilities (`mtg-bc2.132.7`), and a `TokenSpec` lives inside
 * the `createToken` effect. That closes a loop: an effect holds a token, a token
 * holds abilities, an ability holds effects. If `abilities.ts` owned both the
 * factory and `AbilitySchema`, then `effects.ts` would import `abilities.ts` to
 * build the token's ability list while `abilities.ts` imported `effects.ts` to
 * build its own, and the module that loaded second would read a schema that did
 * not exist yet.
 *
 * The factory has no opinion about which effects it is given, so it does not
 * need `effects.ts` at all. Putting it here is what makes the cycle go away
 * rather than be worked around with a lazy reference: `ability-shape.ts` imports
 * nothing from `effects.ts`, `effects.ts` imports the factory, and `abilities.ts`
 * applies it to the full effect union.
 *
 * `abilities.ts` is still the public face — `Ability`, its narrowing types and
 * `sortAbilities` all live there, and it re-exports what moved here — so no
 * consumer outside this package learns that the split happened.
 */
import { z } from 'zod';
import type { ZodType } from 'zod';
import { FilteredCountSchema, PermanentTallySchema } from './amount';
import { CardFilterSchema } from './card-filter';
import {
  CantBeBlockedByLowerPowerThanSourceSchema,
  CantBeBlockedByMoreThanOneSchema,
} from './combat-restrictions';
import { CounterKindSchema } from './counters';
import { HybridManaPairSchema, ManaCostSchema, ModelManaCostSchema } from './mana';
import { KeywordAbilityKindsSchema, SharedFilterSchema, TargetFilterSchema } from './targets';
import { GrantedKeywordAbilitySchema } from './keyword-ability';
import {
  BasicLandTypeSchema,
  CardKindSchema,
  ColorSchema,
  GrantableKeywordSchema,
  KeywordSchema,
  PtCountSourceSchema,
  StaticScopeSchema,
  TriggerConditionSchema,
} from './vocabulary';

/**
 * Current-characteristic narrowing for a printed static creature scope.
 *
 * The scope already fixes both the card type (creature) and controller, while
 * `subtype` is the older, model-visible creature-type narrowing. Color and
 * token status are the engine-only dimensions admitted here: they compile to
 * the same CR 613 filter used by targeted and swept effects, but stay outside
 * every model-facing `abilitiesOver` application.
 */
export const StaticScopeFilterSchema = SharedFilterSchema.pick({
  orSelf: true,
  subtypes: true,
  colors: true,
  excludeColors: true,
  colorless: true,
  allCardTypes: true,
  keywords: true,
  excludeKeywords: true,
  supertypes: true,
  excludeSupertypes: true,
  maxPowerOrToughness: true,
  cardTypes: true,
}).extend({
  /** Multi-subtype OR filter (e.g. "Other Treefolk and Forests you control"). */
  subtypes: z.array(z.string().min(1)).min(2).optional(),
  keywordAbilities: KeywordAbilityKindsSchema.optional(),
  /** Engine-only CR 701.28 / Immerwolf exclusion over current subtypes. */
  excludeSubtypes: z
    .array(z.string().regex(/^[A-Z][a-z]+(?:-[A-Z][a-z]+)*$/u))
    .min(1)
    .max(4)
    .optional(),
  /** Engine-only CR 111.1 narrowing for creature tokens. */
  token: z.literal(true).optional(),
  /** Live orientation narrowing for tapped creatures. */
  tapped: z.literal(true).optional(),
  /** Live orientation narrowing for untapped creatures. */
  untapped: z.literal(true).optional(),
  /** Live combat narrowing for attacking creatures (e.g., Gruul War Chant, War Horn). */
  attacking: z.literal(true).optional(),
  /** Live narrowing to creatures carrying at least one +1/+1 counter. */
  plusOneCounter: z.literal(true).optional(),
  /** Live narrowing to permanents carrying at least one counter of any kind. */
  anyCounter: z.literal(true).optional(),
  /** Live narrowing to face-down permanents (CR 708). */
  faceDown: z.literal(true).optional(),
  /** Live narrowing to permanents carrying at least one counter of a named kind. */
  withCounter: CounterKindSchema.optional(),
  /** Live narrowing to multicolored permanents (CR 105.2b). */
  multicolored: z.literal(true).optional(),
});

export type StaticScopeFilter = z.infer<typeof StaticScopeFilterSchema>;

/**
 * What a permanent other than the source is sacrificed as a cost: how many, and
 * which ones.
 *
 * A count alone would not do. "Sacrifice a permanent" and "sacrifice two Keys"
 * are different cards, and a Chest that could eat any permanent would eat the
 * land that paid for it. So the cost names what it eats, by the one word the
 * DSL already uses to tell two permanents apart: a subtype. `Key` is the
 * subtype the small Monsters' drop carries, and a Chest costs two of them.
 *
 * The subtype is required rather than nullable. "Sacrifice a permanent" with no
 * name would multiply the enumeration by every permanent the player controls,
 * which is the growth `activationOptions` already watches, and nothing in The
 * flagship set asks for it: widening this to a nullable is a change with a
 * card behind it, not a field left open in advance.
 *
 * Matching is by the permanent's *current* subtypes, which the kernel reads
 * through the layer system, so a Key that lost its type line to a CR 613 layer-4
 * effect stops being one for this cost too.
 */
export const SacrificeOtherSchema = z.strictObject({
  count: z.int(),
  subtype: z.string(),
});

export type SacrificeOther = z.infer<typeof SacrificeOtherSchema>;

/** Controlled permanents matching current battlefield characteristics paid as a cost. */
export const SacrificeMatchingSchema = z.strictObject({
  count: z.int(),
  filter: TargetFilterSchema,
  /** Optional disjunctive filter for "Sacrifice an artifact or Goblin". */
  alternateFilter: TargetFilterSchema.optional(),
  /** CR 111.1 exclusion for costs that specifically require a nontoken permanent. */
  nontoken: z.literal(true).optional(),
  named: z.string().min(1).optional(),
});

export type SacrificeMatching = z.infer<typeof SacrificeMatchingSchema>;

/** Activation-only source exclusion for “Sacrifice another …” payments. */
export const ActivationSacrificeMatchingSchema = SacrificeMatchingSchema.extend({
  excludeSource: z.literal(true).optional(),
});

export type ActivationSacrificeMatching = z.infer<typeof ActivationSacrificeMatchingSchema>;

/** Untapped controlled permanents matching current battlefield characteristics paid as a cost. */
export const TapMatchingSchema = z.strictObject({
  count: z.int(),
  filter: TargetFilterSchema,
  excludeSource: z.literal(true).optional(),
});

export type TapMatching = z.infer<typeof TapMatchingSchema>;

/** A fixed number of one named counter removed from the source as a cost. */
export const RemoveCounterCostSchema = z.strictObject({
  counter: CounterKindSchema,
  count: z.int(),
});

export type RemoveCounterCost = z.infer<typeof RemoveCounterCostSchema>;

/**
 * "Exile N cards from your graveyard" as an activation cost, or "exile X cards"
 * when the printed X is the one announced for the ability's own `{X}` (CR 107.3f,
 * CR 602.2b): the same number pays the mana and names how many cards leave. That
 * spelling is `'chosenX'`, the name `Amount` already gives the announced value,
 * and it is legal only beside a cost that prints `{X}`.
 */
export const ExileFromGraveyardCostSchema = z.strictObject({
  count: z.union([z.int(), z.literal('chosenX')]),
  filter: CardFilterSchema.optional(),
  excludeSource: z.literal(true).optional(),
});

export type ExileFromGraveyardCost = z.infer<typeof ExileFromGraveyardCostSchema>;

/**
 * One source-attested relational hand payment: two nonland cards whose printed
 * names match. The relation, filter, and count stay in one closed bundle so
 * adding Sphinx of the Chimes cannot independently widen every discard cost.
 */
export const DiscardMatchingCostSchema = z.strictObject({
  count: z.literal(2),
  filter: z.literal('nonland'),
  relation: z.literal('sameName'),
});

export type DiscardMatchingCost = z.infer<typeof DiscardMatchingCostSchema>;

/**
 * CR 602.1: what an activated ability costs to play. Mana, plus optionally the
 * source's own tap symbol, plus optionally sacrificing or exiling the source,
 * plus optionally sacrificing permanents the cost names, plus optionally
 * discarding cards, plus optionally removing counters from the source.
 *
 * Pay life remains a separate payment path in the reducer and a new legality
 * check beside it, so it stays its own bead rather than a field here
 * (`docs/design/dsl-v1-ability-model.md` section 6.2). Sacrifice came first
 * because the flagship set's first two mechanics both spend it: Fuse is
 * "Sacrifice this. Put a <part> counter on target creature", and a
 * Chest opens by sacrificing a Key (`mtg-bc2.132.11`). Discard came second, on
 * `mtg-avg2`, because the same lane was already building the hand vocabulary
 * the effect half of it needs.
 *
 * `sacrificeSelf` is the source and only the source; `sacrificeOther` is
 * everything else and never the source. They are two fields rather than one
 * because they are two different payments: the source leaves last, after every
 * part of the cost that needed it to still be a permanent, and CR 701.17a lets a
 * player sacrifice a permanent they control with no further restriction, which
 * is a condition the source satisfies by being the source and another permanent
 * has to be checked for.
 *
 * The two flags are required, defaulted `boolean`s rather than optional
 * literals: unlike `TargetSpec.distinct` there is no second spelling of "no tap
 * symbol" or "no sacrifice", so `canonicalJson` cannot see two shapes where the
 * card has one. `sacrificeOther` is optional for the opposite reason — absence
 * is the only spelling of "eats nothing", because a count of zero is refused by
 * `checkActivationCost`, so there is no `{ count: 0 }` for a null to be a second
 * spelling of.
 */
export const ActivationCostSchema = z.strictObject({
  /**
   * `ManaCostSchema` whole, `hasX` included — CR 107.3f's announced X is a
   * component of an activation cost exactly as it is of a spell's, and CR
   * 602.2b routes an activation through the same CR 601.2 steps that announce
   * it. Silklash Spider's `{X}{G}{G}` is the printed case.
   *
   * The field has always parsed here. What it never was until `mtg-nhyv.17` is
   * *charged*: the payment planner reads `generic` and the five colored pips,
   * `checkActivationCost` therefore refused the whole cost rather than print a
   * symbol nobody paid, and no effect could read the number back because a
   * `chosenX` amount was refused inside any ability. All three moved together,
   * because two of the three alone is a card whose face lies about what it
   * costs. The one thing that did *not* move is the model tier: every schema
   * below still omits `hasX`, so this stays a cost a designer reaches by hand
   * and the generator cannot print.
   */
  mana: ManaCostSchema,
  /**
   * Source-faithful order for the fixed colored and hybrid pips of this
   * activation. Payment still reads `mana`; this is only the order a face and
   * an export print when the source differs from the canonical WUBRG order.
   * `checkActivationCost` requires an exact noncanonical permutation, so the
   * field cannot change a payment or create a second spelling of the default.
   *
   * Hand-authored only. Both model-facing cost schemas omit it below because
   * source transcription is not a design lever for the generator.
   */
  printedManaPips: z.array(z.union([ColorSchema, HybridManaPairSchema])).optional(),
  /**
   * CR 302.6: a creature that has not been controlled since its controller's
   * turn began cannot pay this. The kernel checks it through
   * `isCreatureObject`, which is layer-aware, so an animated artifact is
   * summoning-sick and a creature that lost its type is not.
   */
  tapSelf: z.boolean().default(false),
  /**
   * CR 107.4f & CR 302.6: the untap symbol (`{Q}`). The permanent must be tapped
   * and, if it is a creature, must not have summoning sickness (unless it has haste).
   * Paying `{Q}` untaps the permanent before the ability reaches the stack.
   * Hand-authored only; model schemas omit it.
   */
  untapSelf: z.literal(true).optional(),
  /**
   * CR 107.4h: snow mana symbols (`{S}`) in an activation cost, each payable with
   * one mana produced by a snow source. Hand-authored only; model schemas omit it.
   */
  snowMana: z.int().min(1).max(6).optional(),
  /**
   * CR 119.4 as an activation payment: the activating player must have at
   * least this much life and loses it before the ability reaches the stack.
   * Paying the last life is legal; state-based actions decide the result only
   * after the completed activation.
   *
   * Optional rather than defaulted so every older cost keeps its canonical
   * spelling. Both model-facing schemas omit it below: this is exact reference
   * machinery, not a new design lever offered to the generator.
   */
  payLife: z.int().min(1).optional(),
  /**
   * CR 701.17a: the source goes to its owner's graveyard as the cost is paid,
   * which is *before* the ability is put on the stack (CR 602.2b routes an
   * activation through CR 601.2's steps, and 601.2h pays the costs last). So a
   * sacrifice ability always resolves with its own source already gone —
   * `packages/kernel/src/stack.ts` reads the printed text off the object record
   * rather than off the battlefield, which is what makes that work. A token
   * pays the same cost into the same graveyard, and stops existing there a
   * moment later as a state-based action (CR 111.7, CR 704.5d); it resolves
   * from there for the same reason, and anything watching for it to die saw it
   * arrive first.
   *
   * CR 302.6 does not reach this one: summoning sickness restricts `{T}` and
   * `{Q}`, not a sacrifice, so a creature that arrived this turn may pay it.
   */
  sacrificeSelf: z.boolean().default(false),
  /**
   * CR 701.11a as a cost: move the source from the battlefield to exile while
   * the ability is activated, before that ability reaches the stack. Brittle
   * Effigy is the measured case. This is not sacrifice under another name:
   * dies and sacrifice triggers do not fire, the destination is exile, and a
   * replacement effect can care about the zone move independently.
   *
   * No extra action choice is required and summoning sickness does not restrict
   * the payment. An optional true literal makes absence the only spelling of
   * "do not exile it", so this narrow hand-authored field adds no default key
   * to every existing activation. Validation refuses carrying both
   * source-leaving fields because one permanent cannot pay both costs.
   */
  exileSelf: z.literal(true).optional(),
  /** Engine-only cycling payment: discard the hand-zone source, never a chosen card. */
  discardSelf: z.literal(true).optional(),
  /** Nivmagus Elemental's closed, hand-authored stack-object payment. */
  exileControlledInstantOrSorcerySpell: z.literal(true).optional(),
  exileFromGraveyard: ExileFromGraveyardCostSchema.optional(),
  /**
   * CR 701.17a again, for permanents the source does not own the right to by
   * being itself. Paid at the same moment `sacrificeSelf` is — on activation,
   * before the ability is put on the stack (CR 601.2h) — so a Chest that opens
   * has already eaten its Keys while its own ability waits on the stack, and a
   * player who cannot produce them is never offered the activation.
   *
   * CR 302.6 does not reach this one either: summoning sickness restricts `{T}`
   * and `{Q}`, so a Key that arrived this turn may be spent.
   */
  sacrificeOther: SacrificeOtherSchema.optional(),
  /**
   * CR 701.17a over a current-characteristic battlefield filter. Unlike
   * `sacrificeOther`, this payment includes the source when the source matches:
   * “Sacrifice a creature” permits Bloodthrone Vampire to sacrifice itself.
   *
   * It is a separate field rather than a widening of `sacrificeOther` because
   * the latter's exclusion is load-bearing for Chests. Validation refuses a
   * cost carrying this field beside either older sacrifice spelling, leaving
   * the action's one chosen-permanent list with one unambiguous predicate.
   */
  sacrificeMatching: ActivationSacrificeMatchingSchema.optional(),
  /**
   * Two independently named land-subtype payments, kept as one atomic cost.
   * Jarad is the source-attested shape: one Swamp and one Forest, with a
   * dual-typed land permitted to satisfy either slot but never both. This is
   * hand-authored only; the model schemas below omit the whole bundle.
   */
  sacrificeLandSubtypePair: z
    .tuple([BasicLandTypeSchema, BasicLandTypeSchema])
    .refine(([left, right]) => left !== right, 'the two sacrificed land subtypes must differ')
    .optional(),
  /**
   * CR 701.21a as a chosen activation payment: tap this many untapped
   * permanents the activator controls whose current characteristics match the
   * filter. Unlike `tapSelf`, this is not a tap-symbol cost, so CR 302.6 does
   * not restrict a creature that entered this turn. The source is eligible
   * when it matches unless it is already paying `tapSelf`.
   *
   * Hand-authored only. Both model cost schemas omit it below, preserving the
   * generator's strict containment while the engine can run cards whose costs
   * select a board-sized cohort.
   */
  tapMatching: TapMatchingSchema.optional(),
  /**
   * CR 701.8 as a cost rather than an effect: this many cards out of the
   * activating player's own hand, chosen by them, put into their graveyard as
   * the ability is activated (CR 601.2h).
   *
   * The second of the costs the docblock above lists as "each a new payment
   * path in the reducer and a new legality check beside it", and it is that
   * exactly: `activationBlocker` gains a hand-size condition, the enumeration
   * gains a third dimension beside the targets and the sacrifices, and the
   * `activateAbility` action gains an optional list naming what was pitched.
   * Nothing else on this record needed any of those, which is why it is a field
   * here and was a bead of its own rather than a line in `mtg-bc2.132.11`.
   *
   * A plain count and not a `SacrificeOther`-shaped record, because a discard
   * cost has nothing to name: the cards are in one zone, they all belong to the
   * activating player, and CR 701.8a lets them choose any of them. "Discard a
   * creature card" is a filter this has no field for and a card would have to
   * ask for, the way `sacrificeOther.subtype` was asked for by a Chest.
   *
   * Optional for `sacrificeOther`'s stated reason — absence is the only
   * spelling of "costs no cards", because `checkActivationCost` refuses a count
   * of zero, so there is no `0` for an absent field to be a second spelling of.
   * It is also, unlike the two flags, a cost that bounds repetition: a hand runs
   * out, so an ability priced only in discards is not free the way the same
   * ability priced in nothing would be, and the free-activation guard in
   * `validate/abilities.ts` counts it.
   *
   * CR 302.6 does not reach it, for the reason `sacrificeOther` gives:
   * summoning sickness restricts `{T}` and `{Q}` and nothing else.
   */
  discard: z.int().optional(),
  /** CR 701.8: discard chosen randomly from hand instead of chosen by the activator. */
  discardRandom: z.literal(true).optional(),
  /**
   * Printed characteristics a discarded card must have. Absence keeps the
   * existing "Discard a card" payment; presence narrows the candidates before
   * options are enumerated and is legal only beside `discard`.
   *
   * This remains outside both model-facing cost schemas below. It exists for
   * exact hand-authored reference cards and does not widen generated designs.
   */
  discardFilter: CardFilterSchema.optional(),
  /**
   * A relational discard payment whose candidates cannot be described one at
   * a time. Kept separate from `discard` plus `discardFilter`: those fields
   * constrain individual cards, while this bundle also constrains the chosen
   * cohort, and its three literals are the complete installed-Forge contract.
   * Hand-authored only; both model schemas omit it below.
   */
  discardMatching: DiscardMatchingCostSchema.optional(),
  /** CR 602.2b / Kozilek, the Great Distortion: discard a card with mana value X as an activation cost. */
  discardCardWithManaValueX: z.literal(true).optional(),
  /** CR 602.2b / 701.8: discard X cards as an activation cost, binding X. */
  discardX: z.literal(true).optional(),
  /** Counters removed from the source before the ability reaches the stack. */
  removeCounter: RemoveCounterCostSchema.optional(),
  /** CR 118.3 / 122: remove all counters of this kind from the source as an activation cost (0 is legal). */
  removeAllCounters: CounterKindSchema.optional(),
  /** CR 602.2b: remove any number of one named counter from the source as a cost (storage lands). */
  removeAnyNumberCounters: CounterKindSchema.optional(),
  /** CR 701.13b: mill N cards from your library as an activation cost; illegal if library has fewer than N cards. */
  millSelf: z.int().min(1).optional(),
  /** CR 107.14: pay N energy counters from your player pool as an activation cost. */
  payEnergy: z.int().min(1).optional(),
  /** CR 701.8: discard all cards in your hand as an activation cost (legal when hand is empty). */
  discardHand: z.literal(true).optional(),
  /** Return the source permanent to its owner's hand as an activation cost. */
  returnSelfToOwnerHand: z.literal(true).optional(),
  /** Put a card from your hand on top of your library as an activation cost (e.g. Leashling). */
  putCardFromHandOnTopOfLibrary: z.literal(true).optional(),
  /** CR 602.2 / Back from the Brink: exile a creature card from your graveyard and pay its mana cost. */
  exileCreatureFromGraveyardAndPayManaCost: z.literal(true).optional(),
  /** Return a controlled land with this basic land subtype to its owner's hand (e.g. Scryb Ranger). */
  returnLandSubtypeToHand: BasicLandTypeSchema.optional(),
  /** Put counters of this kind on the source permanent as an activation cost (e.g. Wall of Roots). */
  putCounterOnSelf: z
    .strictObject({
      counter: z.enum(['minusZeroMinusOne', 'minusOneMinusOne', 'plusOnePlusOne', 'verse', 'blood', 'page']),
      count: z.int().min(1).max(6),
    })
    .optional(),
  /** CR 122.1: remove a fixed number of counters from any creature (or among creatures) you control (Zameck Guildmage, Korozda Gorgon, Novijen Sages). */
  removeCounterFromControlledCreature: z
    .strictObject({
      counter: CounterKindSchema,
      count: z.int().min(1).max(5),
      fromAmong: z.literal(true).optional(),
      excludeSource: z.literal(true).optional(),
    })
    .optional(),
  /** CR 122.1: remove one or more counters from self or controlled creatures, binding X to count removed. */
  removeOneOrMoreCounters: z
    .strictObject({
      counter: CounterKindSchema,
      from: z.enum(['self', 'creaturesYouControl']),
      printedAsX: z.literal(true).optional(),
    })
    .optional(),
  /** CR 602.2b / 107.3f: remove X counters of this kind from among creatures you control. */
  removeXCountersFromControlledCreatures: z.literal('plusOnePlusOne').optional(),
  /** CR 602.2b: return N permanents of this card type you control to their owner's hand. */
  returnControlledPermanentsToHand: z
    .strictObject({
      count: z.int().min(1).max(6),
      cardType: CardKindSchema,
      tappedOnly: z.literal(true).optional(),
    })
    .optional(),
  /** CR 701.39: exert this permanent as part of paying the activation cost. */
  exertSelf: z.literal(true).optional(),
  /** CR 602.2b / 701.21a: tap X untapped permanents matching `filter` you control, binding X. */
  tapXMatching: z
    .strictObject({
      filter: TargetFilterSchema,
    })
    .optional(),
  /** CR 602.2b / 701.17a: sacrifice X permanents matching `filter` you control, binding X. */
  sacrificeXMatching: z
    .strictObject({
      filter: TargetFilterSchema,
      excludeSource: z.literal(true).optional(),
    })
    .optional(),
  /** CR 602.2b: pay life equal to the number of colors in your commanders' color identity (War Room). */
  payLifeEqualCommanderColors: z.literal(true).optional(),
  /** CR 602.2b / 701.17a: sacrifice all lands you control (Tomb of Urami). */
  sacrificeAllLands: z.literal(true).optional(),
  /** CR 602.2b / 701.17a: sacrifice this permanent and a matching permanent you control (Great Hall of Starnheim, Mount Doom). */
  sacrificeSelfAndMatching: SacrificeMatchingSchema.optional(),
});

/**
 * CR 606.4: a loyalty symbol is a cost paid by adding or removing loyalty
 * counters. Generated cards retain the fixed signed-integer envelope; the
 * authored union adds Chandra Nalaar's one current variable spelling without
 * widening the model contract.
 */
export const FixedLoyaltyCostSchema = z.int();
export const LoyaltyCostSchema = z.union([
  FixedLoyaltyCostSchema,
  z.strictObject({ kind: z.literal('removeChosenX') }),
]);
export type LoyaltyCost = z.infer<typeof LoyaltyCostSchema>;

/** True for the authored loyalty symbol whose removed amount is announced as X. */
export function isVariableLoyaltyCost(cost: LoyaltyCost): cost is Exclude<LoyaltyCost, number> {
  return typeof cost !== 'number';
}

/** The signed counter change paid for a fixed or announced-X loyalty symbol. */
export function loyaltyCostChange(cost: LoyaltyCost, chosenX: number | null): number {
  if (!isVariableLoyaltyCost(cost)) return cost;
  if (chosenX === null) throw new Error('a variable loyalty cost has no announced X');
  return -chosenX;
}

export type ActivationCost = z.infer<typeof ActivationCostSchema>;
export type ActivationCostInput = z.input<typeof ActivationCostSchema>;

/**
 * The artifact subtype an equip clause requires, and the one word the DSL knows
 * by name.
 *
 * `Card.subtypes` is a list of free strings checked against `SUBTYPE_PATTERN`,
 * and `Equipment` stays one of them: making it a member of a pinned tuple would
 * hand every table keyed by subtype a member to grow by, and there is no such
 * table. What the word buys instead is one validation rule — a card that prints
 * `Equip` and does not print `Equipment` on its type line says two different
 * things about itself (CR 301.5), and `checkEquipAbility` refuses it.
 */
export const EQUIPMENT_SUBTYPE = 'Equipment';

/**
 * The activation cost the set generator may answer with: the same cost without
 * the clause that names a subtype. `abilities.ts` argues why.
 *
 * Derived by omission rather than written out, so a field added above is inside
 * the generator's space unless it is named here — the direction that fails
 * loudly, since a generated cost the schema rejects is a repair-loop violation
 * and a hand-written cost the generator cannot reach is nothing at all.
 *
 * `.omit` only reaches this schema's own top-level fields, and `mana` is a
 * nested schema rather than a field named here, so `hasX` needs a second,
 * explicit strip: `mana` is overridden with `ModelManaCostSchema` for the same
 * reason `filled.ts` never hands a spell's own cost schema to the model
 * unnarrowed — the prompt does not teach X on an activation cost either
 * (`mtg-bc2.152.6` added the field to price a spell, not an ability), so a
 * model that saw it would be guessing, and every fixture that shows an
 * ability-bearing batch would key differently for a field never offered.
 *
 * `mana` is left in the `.omit` call (only non-model payment fields are
 * dropped) and then overridden through `.extend`, rather than omitted alongside
 * them and re-added: Zod builds a shape by object spread, and JS
 * preserves a key's original position when an existing key is reassigned but
 * appends it at the end when the key did not survive the spread that came
 * before. Omitting `mana` and then extending it back moved it after
 * `sacrificeSelf`, which reordered `required` in the emitted JSON Schema and
 * so recomputed the fixture key for every ability-bearing batch, even though
 * nothing about the shape the model sees had changed.
 *
 * That `hasX` strip carries more weight after `mtg-nhyv.17` than it did when it
 * was written. The engine now charges an activation's X and lets the ability's
 * own effects read it back, so this is the line where the containment invariant
 * is strict rather than equal: Silklash Spider's `{X}{G}{G}` is expressible by
 * hand and runnable by the kernel, and unreachable from the generator, exactly
 * as `sacrificeOther` and `putCounters` already are. Widening it is a decision
 * about the prompt — taken the day a design note asks a model to price an
 * ability in X — and not a side effect of teaching the engine the cost.
 */
export const ModelActivationCostSchema = ActivationCostSchema.omit({
  printedManaPips: true,
  payLife: true,
  exileSelf: true,
  discardSelf: true,
  sacrificeOther: true,
  sacrificeMatching: true,
  sacrificeLandSubtypePair: true,
  tapMatching: true,
  discard: true,
  discardRandom: true,
  discardFilter: true,
  discardMatching: true,
  discardCardWithManaValueX: true,
  discardX: true,
  exileFromGraveyard: true,
  removeCounter: true,
  removeAllCounters: true,
  removeAnyNumberCounters: true,
  millSelf: true,
  payEnergy: true,
  discardHand: true,
  exileCreatureFromGraveyardAndPayManaCost: true,
  removeCounterFromControlledCreature: true,
  removeOneOrMoreCounters: true,
  removeXCountersFromControlledCreatures: true,
  returnControlledPermanentsToHand: true,
  tapXMatching: true,
  sacrificeXMatching: true,
  payLifeEqualCommanderColors: true,
  sacrificeAllLands: true,
  sacrificeSelfAndMatching: true,
  untapSelf: true,
  snowMana: true,
}).extend({
  mana: ModelManaCostSchema,
});

/**
 * The activation cost the flagship set's two mechanic batches may answer
 * with: `sacrificeOther` restored (`abilities.ts`'s `MechanicModelAbilitySchema`
 * argues why the batches the brief points at are shown the engine's own
 * `sacrificeOther`, unlike every other model tier), `mana` still narrowed, and
 * `discard` dropped here as it is one tier up. The mechanic batches are shown
 * `sacrificeOther` because the brief's mechanics spend it; nothing in the brief
 * spends a discard, so restoring it would widen the answer space for no card
 * and re-key every fixture behind these two batches to buy nothing.
 *
 * A second schema rather than `ModelActivationCostSchema` plus a field back,
 * because Zod has no un-omit: once a key is dropped from a schema's shape,
 * getting it back is a fresh `.extend`, and writing that at each of the two
 * call sites would let them drift apart the next time this cost grows a
 * field. One definition, referenced from both.
 */
export const MechanicModelActivationCostSchema = ActivationCostSchema.omit({
  printedManaPips: true,
  payLife: true,
  exileSelf: true,
  discardSelf: true,
  sacrificeMatching: true,
  sacrificeLandSubtypePair: true,
  tapMatching: true,
  discard: true,
  discardRandom: true,
  discardFilter: true,
  discardMatching: true,
  discardCardWithManaValueX: true,
  discardX: true,
  exileFromGraveyard: true,
  removeCounter: true,
  removeAllCounters: true,
  removeAnyNumberCounters: true,
  millSelf: true,
  payEnergy: true,
  discardHand: true,
  exileCreatureFromGraveyardAndPayManaCost: true,
  removeCounterFromControlledCreature: true,
  removeOneOrMoreCounters: true,
  removeXCountersFromControlledCreatures: true,
  returnControlledPermanentsToHand: true,
  tapXMatching: true,
  sacrificeXMatching: true,
  payLifeEqualCommanderColors: true,
  sacrificeAllLands: true,
  sacrificeSelfAndMatching: true,
  untapSelf: true,
  snowMana: true,
}).extend({
  mana: ModelManaCostSchema,
});

const StatBonusModificationSchema = z.strictObject({
  kind: z.literal('statBonus'),
  power: z.int(),
  toughness: z.int(),
});

/**
 * Layer 6, narrow: the nine evergreen `KEYWORDS` and nothing else.
 *
 * This is the member every *model-facing* tier carries — `ModelStaticModification`,
 * `ModelAttachModification` (which `ModelAttachSchema` points at) and
 * `AuraStaticModification` (which `ModelAuraModificationSchema` is built from).
 * A fixture key is `sha256(system, prompt, schema)` (`packages/llm/src/schema.ts`),
 * and 143 of the 151 recorded calls carry these nine names inside their answer
 * schema, so a tenth name here is a live paid re-record rather than an edit —
 * the same bill `vocabulary.ts` records for moving `doubleStrike` up into
 * `KEYWORDS`.
 */
const GrantKeywordModificationSchema = z.strictObject({
  kind: z.literal('grantKeyword'),
  keyword: KeywordSchema,
});

/**
 * Layer 6, in full: the nine plus `GRANTABLE_KEYWORD_ABILITY_KINDS`.
 *
 * The same `kind` and the same one field, widened only in what that field may
 * say, because "have indestructible" is the *same* CR 613.1f grant "have
 * flying" is and giving it a member of its own would hand every reader
 * downstream two arms to switch on for one rules concept. Two schemas rather
 * than one for the reason directly above: the wide name reaches no model.
 *
 * The engine's `StaticModificationSchema` and `LayeredStaticModificationSchema`
 * point here — a printed static ability and an equip clause are hand-authored,
 * and `effectForModification` (`@mtg/kernel`'s `abilities.ts`) takes a
 * `LayeredStaticModification`, so the wide name has to reach that union to
 * reach the layer walk at all. The engine's `AttachModificationSchema` uses
 * this wide grant in its layered arm, while `ModelAttachSchema` keeps the
 * narrow schema above so its recorded bytes do not move.
 */
export type GrantKeywordModification = z.infer<typeof GrantKeywordModificationSchema>;

export const GrantAnyKeywordModificationSchema = z.strictObject({
  kind: z.literal('grantKeyword'),
  keyword: GrantableKeywordSchema,
  activeDuring: z.literal('yourTurn').optional(),
});

/** CR 613.1f + CR 101.2: affected permanents lose a keyword and can't have or gain it (Archetype cycle). */
export const LoseAndCantHaveKeywordModificationSchema = z.strictObject({
  kind: z.literal('loseAndCantHaveKeyword'),
  keyword: GrantableKeywordSchema,
});

/**
 * One or more CR 613.1f grants over one scope, in printed order.
 *
 * A singleton is reserved for a payload-bearing ability such as Islandwalk or
 * Protection; validation keeps the existing singular `grantKeyword` as the
 * one spelling for one parameterless grant. Seven is the rules-box ceiling
 * proven by Akroma's Memorial; it is local to the bundle and does not widen
 * the card-level three-ability limit or any model-facing schema.
 */
const STATIC_KEYWORD_ABILITY_GRANT_LIMITS = { min: 1, max: 7 } as const;
export const GrantKeywordAbilitiesModificationSchema = z.strictObject({
  kind: z.literal('grantKeywordAbilities'),
  grants: z
    .array(GrantedKeywordAbilitySchema)
    .min(STATIC_KEYWORD_ABILITY_GRANT_LIMITS.min)
    .max(STATIC_KEYWORD_ABILITY_GRANT_LIMITS.max),
});

/** Fixed layer 6/7c modifications that one conditional static clause may share. */
export const StaticBundleModificationSchema = z.discriminatedUnion('kind', [
  StatBonusModificationSchema,
  GrantAnyKeywordModificationSchema,
  GrantKeywordAbilitiesModificationSchema,
]);

export type StaticBundleModification = z.infer<typeof StaticBundleModificationSchema>;

/**
 * CR 613.4a, layer 7a. The characteristic-defining ability: `countOf` names
 * the count (`vocabulary.ts`'s `PtCountSourceSchema` explains the one member
 * this slice reads), and `powerOffset`/`toughnessOffset` are added to it
 * after it is taken — the field that lets Tarmogoyf's toughness read "that
 * number plus 1" from the same record its power reads "that number" from.
 *
 * Legal only on a `self`-scoped static ability
 * (`validate/abilities.ts`'s `checkStaticModification` holds that rule, and
 * `checkEquipAbility` refuses it in an equip clause outright): a CDA sets the
 * *source's own* power and toughness, so "creatures you control" or an
 * equipped creature — a different permanent than the source — is not a shape
 * this modification can express.
 */
export const DefinePtModificationSchema = z.strictObject({
  kind: z.literal('definePt'),
  countOf: PtCountSourceSchema,
  powerOffset: z.int(),
  toughnessOffset: z.int(),
});

/**
 * CR 613.4c, layer 7c: `statBonus` with a rate instead of a fixed delta —
 * "gets +0/+1 for each Mountain you control" (Earth Servant).
 *
 * The `power`/`toughness` here are the *per-unit* bonus, not the total: the
 * kernel multiplies each by the tally `each` names, every time it walks the
 * layers. That is the CR 613 half of the reading `amount.ts`'s header settles,
 * and it is why this is a member of its own rather than a `PermanentTally`
 * allowed into `statBonus`'s two integer fields. `statBonus`
 * sits on `ModelStaticModificationSchema` and on `AuraStaticModificationSchema`,
 * so widening it would re-key every recorded fixture that has ever been shown
 * an ability (`packages/llm/src/schema.ts` hashes the answer schema); and a
 * single record whose fields sometimes mean a total and sometimes mean a rate
 * is exactly the reader-decides-from-context shape the amount union refuses.
 *
 * Not on any model-facing tier, for `definePt`'s stated reason and one more of
 * its own: a rate multiplied by a board the generator cannot see is a card
 * whose power is a property of the *set*, which is where the eight
 * hand-authored members already sit.
 */
export const StatBonusPerModificationSchema = z.strictObject({
  kind: z.literal('statBonusPer'),
  power: z.int(),
  toughness: z.int(),
  /** Bonehoard prints "+X/+X, where X is the number of creature cards in all graveyards." */
  printedAsX: z.literal(true).optional(),
  each: z.union([
    PermanentTallySchema,
    FilteredCountSchema,
    z.strictObject({
      kind: z.literal('sourceCounters'),
      counter: CounterKindSchema,
      sourceNoun: z.enum(['artifact', 'creature', 'enchantment', 'land']),
    }),
    z.strictObject({
      kind: z.literal('sourceAttachments'),
      attachment: z.enum(['Aura', 'Equipment', 'AuraOrEquipment']),
    }),
    z.strictObject({
      kind: z.literal('controlledLandsAndGraveyardLands'),
    }),
    z.strictObject({
      kind: z.literal('playerPoisonCounters'),
      whose: z.enum(['you', 'opponent', 'each']),
    }),
    z.strictObject({
      kind: z.literal('hostManaValue'),
    }),
    PermanentTallySchema.options[0]
      .extend({ zone: z.literal('controllerGraveyard') })
      .superRefine((tally, context) => {
        const types = tally.filter.cardTypes;
        const isCreatures = types?.length === 1 && types[0] === 'creature';
        const isInstantsSorceries =
          types?.length === 2 && types.includes('instant') && types.includes('sorcery');
        const exactFilter =
          tally.whose === 'you' &&
          (isCreatures || isInstantsSorceries) &&
          Object.keys(tally.filter).length === 1;
        if (!exactFilter) {
          context.addIssue({
            code: 'custom',
            message:
              'the controller-graveyard tally counts creature cards or instant and sorcery cards in your graveyard',
          });
        }
      }),
  ]),
});

/**
 * CR 613.4c, layer 7c: +1/+0 for each of the affected permanent's live colors.
 *
 * This is not a `PermanentTally`: it reads the object being modified after
 * layer 5, not a collection of battlefield objects from the source's point of
 * view. The fixed rate is the complete source-attested capability Forge names
 * `Count$CardNumColors`; widening it would require a different, attested Forge
 * arithmetic spelling rather than an exporter guess.
 */
export const StatBonusPerColorModificationSchema = z.strictObject({
  kind: z.literal('statBonusPerColor'),
  power: z.literal(1),
  toughness: z.literal(0),
});

/** Jarad's closed layer-7c +1/+1 per creature card in its controller's graveyard. */
/**
 * CR 613.1d, layer 4: add one subtype without replacing existing subtypes.
 *
 * The global scope is carried by the containing static ability, so this record
 * states only what the layer does. It is hand-authored-only and absent from
 * `ModelStaticModificationSchema`; generated sets therefore keep their frozen
 * answer schema while reference cards can use the native layer machinery.
 */
export const AddSubtypeModificationSchema = z.strictObject({
  kind: z.literal('addSubtype'),
  subtype: z.string().min(1),
});

export const BecomesArtifactCreatureModificationSchema = z.strictObject({
  kind: z.literal('becomesArtifactCreature'),
  power: z.int().min(0).max(20),
  toughness: z.int().min(1).max(20),
  subtype: z.string().min(1).max(40),
  keywords: z.array(KeywordSchema).min(1).max(3).optional(),
});

export const AddColorsAndCreatureTypeModificationSchema = z.strictObject({
  kind: z.literal('addColorsAndCreatureType'),
  colors: z.array(ColorSchema).min(1).max(5),
  subtype: z.string().min(1).max(40),
});

export const GrantKeywordIfHostHasSubtypeModificationSchema = z.strictObject({
  kind: z.literal('grantKeywordIfHostHasSubtype'),
  keyword: GrantableKeywordSchema,
  subtypes: z.array(z.string().min(1).max(40)).min(1).max(3),
});

export const CantBlockSubtypeModificationSchema = z.strictObject({
  kind: z.literal('cantBlockSubtype'),
  subtype: z.string().min(1).max(40),
});

export const CantBeBlockedByKeywordModificationSchema = z.strictObject({
  kind: z.literal('cantBeBlockedByKeyword'),
  keyword: KeywordSchema,
});

export const SelfDamageCantBePreventedModificationSchema = z.strictObject({
  kind: z.literal('selfDamageCantBePrevented'),
});

export const DoubleDamageToOpponentsAndPreventHalfToYouModificationSchema = z.strictObject({
  kind: z.literal('doubleDamageToOpponentsAndPreventHalfToYou'),
});

export const PreventCombatDamageToSelfAndExileTopLibraryModificationSchema = z.strictObject({
  kind: z.literal('preventCombatDamageToSelfAndExileTopLibrary'),
});

export const HasActivatedAbilitiesOfExiledCreatureCardsModificationSchema = z.strictObject({
  kind: z.literal('hasActivatedAbilitiesOfExiledCreatureCards'),
});

export const AttacksEachCombatIfAbleModificationSchema = z.strictObject({
  kind: z.literal('attacksEachCombatIfAble'),
});

/** CR 613.1d / 205.1a: removes the creature card type (and creature subtypes) in layer 4. */
export const NotACreatureModificationSchema = z.strictObject({
  kind: z.literal('notACreature'),
});

/** CR 613.1d, layer 4: add this permanent's chosen creature type without replacing existing subtypes. */
export const AddChosenCreatureTypeModificationSchema = z.strictObject({
  kind: z.literal('addChosenCreatureType'),
  /** Also applies to creature spells you control and creature cards you own that aren't on the battlefield (Arcane Adaptation). */
  allZones: z.literal(true).optional(),
});

/** CR 613.1d, layer 4: add this permanent's chosen basic land type to affected lands (Realmwright). */
export const AddChosenBasicLandTypeModificationSchema = z.strictObject({
  kind: z.literal('addChosenBasicLandType'),
});

/** CR 613.1f: creatures blocking or blocked by this creature have the named keyword (Alms Beast). */
export const GrantKeywordToCombatPartnersModificationSchema = z.strictObject({
  kind: z.literal('grantKeywordToCombatPartners'),
  keyword: KeywordSchema,
});

/** CR 613.1f, layer 6: remove a keyword ability (e.g. infect) from affected permanents. */
export const RemoveKeywordAbilityModificationSchema = z.strictObject({
  kind: z.literal('removeKeywordAbility'),
  keywordAbility: z.literal('infect'),
});

/** CR 510.1c: controller may have this creature assign combat damage as though it weren't blocked. */
export const AssignCombatDamageAsThoughUnblockedModificationSchema = z.strictObject({
  kind: z.literal('assignCombatDamageAsThoughUnblocked'),
});

/** CR 613.4c, layer 7c: gets +X/+Y where X is the linked exiled creature card's power and Y is its toughness. */
export const StatBonusFromLinkedExileModificationSchema = z.strictObject({
  kind: z.literal('statBonusFromLinkedExile'),
});

/** CR 613.4c, layer 7c: creatures you control of this permanent's chosen color get +power/+toughness. */
/** CR 613.4c: each legendary creature you control gets +P/+T for each other legendary creature you control (Heroes' Podium). */
const EachLegendaryCreatureGetsBonusPerOtherModificationSchema = z.strictObject({
  kind: z.literal('eachLegendaryCreatureGetsBonusPerOther'),
  power: z.int().min(1).max(10),
  toughness: z.int().min(1).max(10),
});

export const StatBonusOfChosenColorModificationSchema = z.strictObject({
  kind: z.literal('statBonusOfChosenColor'),
  power: z.int(),
  toughness: z.int(),
});

/**
 * CR 613.1f: grant the canonical five-color tap mana ability.
 *
 * The payload is intentionally closed rather than a second activated-ability
 * grammar. Chromatic Lantern is the source-attested capability: one tap, one
 * mana, and the WUBRG choice. The containing static scope supplies which lands
 * receive it, while model-facing static schemas remain unchanged.
 */
export const GrantAnyColorManaAbilityModificationSchema = z.strictObject({
  kind: z.literal('grantAnyColorManaAbility'),
});

const GrantManaAbilityModificationSchema = z.strictObject({
  kind: z.literal('grantManaAbility'),
  produces: z.union([
    z.tuple([z.literal('G')]),
    z.tuple([z.literal('W'), z.literal('U'), z.literal('B'), z.literal('R'), z.literal('G')]),
  ]),
  amount: z.int().min(2).max(4).optional(),
});

/**
 * The modifications that resolve inside the CR 613 layer walk. Each member
 * names a layer rather than inventing one: `statBonus` is layer 7c,
 * `grantKeyword` is layer 6, `definePt` is layer 7a, so each compiles to
 * exactly one `ContinuousEffect` the kernel's existing walk resolves.
 *
 * A schema of its own rather than the whole union because
 * `effectForModification` returns a `ContinuousEffect` and has nothing to
 * return for a combat restriction or replacement. Equipment and Auras narrow
 * their mixed attachment vocabularies to this union before calling it.
 *
 * Its `grantKeyword` is the wide one, and this is the union that decides that:
 * `effectForModification` takes a `LayeredStaticModification`, so a keyword the
 * layer walk is meant to grant has to be sayable here or it cannot reach layer 6
 * at all. Nothing model-facing reads this schema — `ModelAttachSchema` points at
 * its frozen schema below — so widening it addresses no fixture.
 */
export const StatBonusPerSharedCreatureTypeModificationSchema = z.strictObject({
  kind: z.literal('statBonusPerSharedCreatureType'),
  power: z.int().min(-10).max(10),
  toughness: z.int().min(-10).max(10),
});

export const ShuffleIntoLibraryInsteadOfGraveyardModificationSchema = z.strictObject({
  kind: z.literal('shuffleIntoLibraryInsteadOfGraveyard'),
});

export const CantAttackUnlessDefendingPlayerControlsLandTypeModificationSchema = z.strictObject({
  kind: z.literal('cantAttackUnlessDefendingPlayerControlsLandType'),
  landType: BasicLandTypeSchema,
});

export const LoseKeywordModificationSchema = z.strictObject({
  kind: z.literal('loseKeyword'),
  keyword: KeywordSchema,
});

export const PreventAllNoncombatDamageModificationSchema = z.strictObject({
  kind: z.literal('preventAllNoncombatDamage'),
});

const GainActivatedAbilitiesOfOtherCreaturesWithCounterSchema = z.strictObject({
  kind: z.literal('gainActivatedAbilitiesOfOtherCreaturesWithCounter'),
  counter: CounterKindSchema,
});

/** CR 613.1d / layer 4: grant an additional card type (e.g. Silverskin Armor: "is an artifact in addition to its other types"). */
const AddCardTypeModificationSchema = z.strictObject({
  kind: z.literal('addCardType'),
  cardType: z.literal('artifact'),
});

/** CR 607.2a: this permanent has all activated abilities of all cards exiled with it (e.g. Myr Welder). */
const HasActivatedAbilitiesOfLinkedExileModificationSchema = z.strictObject({
  kind: z.literal('hasActivatedAbilitiesOfLinkedExile'),
});

/** CR 614.6: if this permanent would die (or be put into a graveyard from anywhere), exile it instead (optionally with counters). */
export const ExileInsteadOfDyingModificationSchema = z.strictObject({
  kind: z.literal('exileInsteadOfDying'),
  fromAnywhere: z.literal(true).optional(),
  withCounters: z
    .strictObject({
      counter: CounterKindSchema,
      count: z.int().min(1).max(10),
    })
    .optional(),
});

/** CR 502.3: this permanent doesn't untap during your untap step. */
export const DoesNotUntapDuringUntapStepModificationSchema = z.strictObject({
  kind: z.literal('doesNotUntapDuringUntapStep'),
});

/** CR 615: if a creature would deal damage to you, prevent N of that damage. */
export const PreventDamageToYouFromCreaturesModificationSchema = z.strictObject({
  kind: z.literal('preventDamageToYouFromCreatures'),
  amount: z.int().min(1).max(9),
});

/** CR 613.1d / 613.4b: each other non-Aura enchantment you control is a creature with base P/T equal to its mana value. */
export const AnimateOtherNonAuraEnchantmentsModificationSchema = z.strictObject({
  kind: z.literal('animateOtherNonAuraEnchantments'),
});

const MayChooseNotToUntapModificationSchema = z.strictObject({
  kind: z.literal('mayChooseNotToUntap'),
});

const GainsActivatedAbilitiesFromAllGraveyardCreaturesModificationSchema = z.strictObject({
  kind: z.literal('gainsActivatedAbilitiesFromAllGraveyardCreatures'),
});

const LandsWithCounterAreCreaturesModificationSchema = z.strictObject({
  kind: z.literal('landsWithCounterAreCreatures'),
  counter: CounterKindSchema,
  power: z.int().nonnegative(),
  toughness: z.int().nonnegative(),
  color: ColorSchema,
  subtype: z.string().min(1).max(40),
});

/** CR 702.16: this permanent has protection from the color chosen as it entered (Order of the Stars, Voice of All). */
export const ProtectionFromChosenColorModificationSchema = z.strictObject({
  kind: z.literal('protectionFromChosenColor'),
});

/** CR 613.4c: live dynamic self P/T modifier (Death's Shadow, Omnath). */
export const DynamicSelfStatBonusModificationSchema = z.strictObject({
  kind: z.literal('dynamicSelfStatBonus'),
  basis: z.enum([
    'minusControllerLife',
    'unspentGreenMana',
    'controlledColors',
    'minusFourPerCardInHand',
    'plusOnePerOtherFlyingCreature',
  ]),
});

/** CR 613 / Gideon Blackblade: during your turn, this permanent is a P/T subtype(s) creature with keyword(s) that's still its printed type. */
export const AnimateSelfDuringYourTurnModificationSchema = z.strictObject({
  kind: z.literal('animateSelfDuringYourTurn'),
  power: z.int().min(0).max(20),
  toughness: z.int().min(0).max(20),
  subtypes: z
    .array(z.string().regex(/^[A-Z][a-z]+$/u))
    .min(1)
    .max(3),
  keywords: z.array(GrantableKeywordSchema).max(4),
  stillPlaneswalker: z.literal(true).optional(),
});

/** CR 615 / Gideon Blackblade: prevent all damage that would be dealt to this permanent during your turn. */
export const PreventAllDamageToSelfDuringYourTurnModificationSchema = z.strictObject({
  kind: z.literal('preventAllDamageToSelfDuringYourTurn'),
});

/** CR 613.4b / Duplicant: as long as a card exiled with this creature is a creature card, has its P/T and creature types while keeping a subtype. */
export const CopyLinkedExileCreatureStatsAndTypesKeepingSubtypeModificationSchema = z.strictObject({
  kind: z.literal('copyLinkedExileCreatureStatsAndTypesKeepingSubtype'),
  subtype: z.string().regex(/^[A-Z][a-z]+$/u),
});

/** CR 613.4c / Earth Surge: each land gets +2/+2 as long as it's a creature. */
export const EachLandGetsPlusTwoWhileCreatureModificationSchema = z.strictObject({
  kind: z.literal('eachLandGetsPlusTwoWhileCreature'),
});

/** CR 613 / Flaring Flame-Kin: as long as this creature is enchanted, it gets +2/+2, has trample, and has "{R}: This creature gets +1/+0 until end of turn." */
export const EnchantedFlameKinBuffModificationSchema = z.strictObject({
  kind: z.literal('enchantedFlameKinBuff'),
});

/** CR 613 / Gobhobbler Rats: Hellbent — as long as you have no cards in hand, this creature gets +1/+0 and has "{B}: Regenerate this creature." */
export const HellbentGobhobblerBuffModificationSchema = z.strictObject({
  kind: z.literal('hellbentGobhobblerBuff'),
});

/** CR 604.3 / Transguild Courier: this object is all colors in all zones. */
export const CharacteristicAllColorsModificationSchema = z.strictObject({
  kind: z.literal('characteristicAllColors'),
});

export const LayeredStaticModificationSchema = z.discriminatedUnion('kind', [
  StatBonusModificationSchema,
  GrantAnyKeywordModificationSchema,
  LoseAndCantHaveKeywordModificationSchema,
  GrantKeywordAbilitiesModificationSchema,
  DefinePtModificationSchema,
  StatBonusPerModificationSchema,
  StatBonusPerColorModificationSchema,
  AddSubtypeModificationSchema,
  AddCardTypeModificationSchema,
  BecomesArtifactCreatureModificationSchema,
  GrantAnyColorManaAbilityModificationSchema,
  GrantManaAbilityModificationSchema,
  HasActivatedAbilitiesOfLinkedExileModificationSchema,
  NotACreatureModificationSchema,
  AddChosenCreatureTypeModificationSchema,
  StatBonusPerSharedCreatureTypeModificationSchema,
  GainActivatedAbilitiesOfOtherCreaturesWithCounterSchema,
  AddColorsAndCreatureTypeModificationSchema,
  HasActivatedAbilitiesOfExiledCreatureCardsModificationSchema,
  AnimateOtherNonAuraEnchantmentsModificationSchema,
  AddChosenBasicLandTypeModificationSchema,
  GrantKeywordToCombatPartnersModificationSchema,
  MayChooseNotToUntapModificationSchema,
  GainsActivatedAbilitiesFromAllGraveyardCreaturesModificationSchema,
  LandsWithCounterAreCreaturesModificationSchema,
  RemoveKeywordAbilityModificationSchema,
  StatBonusFromLinkedExileModificationSchema,
  StatBonusOfChosenColorModificationSchema,
  EachLegendaryCreatureGetsBonusPerOtherModificationSchema,
  ProtectionFromChosenColorModificationSchema,
  DynamicSelfStatBonusModificationSchema,
  AnimateSelfDuringYourTurnModificationSchema,
  CopyLinkedExileCreatureStatsAndTypesKeepingSubtypeModificationSchema,
  EachLandGetsPlusTwoWhileCreatureModificationSchema,
  EnchantedFlameKinBuffModificationSchema,
  HellbentGobhobblerBuffModificationSchema,
  CharacteristicAllColorsModificationSchema,
]);

export type LayeredStaticModification = z.infer<typeof LayeredStaticModificationSchema>;

/**
 * The three combat-restriction leaves shared by statics and Auras. They are
 * declared before the attachment schema because Whispersilk Cloak's
 * source-proven Equip clause also reuses `cantBeBlocked` directly.
 */
export const CantAttackModificationSchema = z.strictObject({
  kind: z.literal('cantAttack'),
});

export const CantBlockModificationSchema = z.strictObject({
  kind: z.literal('cantBlock'),
});

export const CantBeBlockedModificationSchema = z.strictObject({
  kind: z.literal('cantBeBlocked'),
});

/** CR 509.1a: each instance adds `count` (default 1, or one per attached Equipment) to the creature's maximum simultaneous blocks. */
const CanBlockAdditionalCreatureModificationSchema = z.strictObject({
  kind: z.literal('canBlockAdditionalCreature'),
  perEquipment: z.literal(true).optional(),
  count: z.int().min(2).max(99).optional(),
});

/** One printed restriction that prohibits both combat roles. */
const CantAttackOrBlockModificationSchema = z.strictObject({
  kind: z.literal('cantAttackOrBlock'),
});

/** A declaration-level restriction that requires another participating creature. */
export const CantAttackOrBlockAloneModificationSchema = z.strictObject({
  kind: z.literal('cantAttackOrBlockAlone'),
  /** "Can't attack alone": the restriction covers attacking only, and blocking alone stays legal. */
  only: z.literal('attack').optional(),
});

/**
 * The three members the model-facing attachment clause may carry, frozen at
 * the exact schema bytes recorded before the engine grew source-proven grants.
 *
 * This is the union the paragraph above used to be, under the name above, and
 * the split is a fixture-hash fact rather than a taste: `ModelAttachSchema`
 * points here, a fixture key hashes the answer schema, and the model's equip
 * clause must keep hashing to what it always did. Same members in the same
 * order, so the emitted bytes are unchanged.
 *
 * `statBonusPer` is off it for a reason that outlives the hash, which is why
 * the split does not need revisiting when the fixtures are next re-recorded: a
 * rate read off the board, riding on a permanent that moves between creatures,
 * is an Equipment whose value depends on which lands its wielder's controller
 * happens to have out, and `checkEquipAbility` already refuses the CDA for the
 * neighboring reason. Every member of this frozen model schema is layered; the
 * engine's wider attachment schema below narrows before calling
 * `effectForModification`.
 */
const ModelAttachModificationSchema = z.discriminatedUnion('kind', [
  StatBonusModificationSchema,
  GrantKeywordModificationSchema,
  DefinePtModificationSchema,
]);

/**
 * Every hand-authored attachment modification the native engine can enforce.
 * Layered grants use the full engine keyword vocabulary; `cantBeBlocked` stays
 * live on the attachment relation because it is a combat-legality rule rather
 * than a characteristic change. The model schema above remains unchanged.
 */
const GrantSacrificeDamageAbilityModificationSchema = z.strictObject({
  kind: z.literal('grantSacrificeDamageAbility'),
  amount: z.int().min(1).max(10),
  /** Blazing Torch: "{T}, Sacrifice <Equipment>: <Equipment> deals N damage to any target." */
  tapAndSacrificeEquipment: z.literal(true).optional(),
});

/**
 * Avarice Amulet's quoted "At the beginning of your upkeep, draw a card." The
 * ability is fixed rather than carried as a payload for the reason the
 * sacrifice-damage grant above is: this file cannot import `effects.ts`, and a
 * second source-proven spelling is cheaper than a recursive schema.
 */
const GrantUpkeepDrawAbilityModificationSchema = z.strictObject({
  kind: z.literal('grantUpkeepDrawAbility'),
});

/** CR 122.1 / 101.2: counters cannot be put on the affected permanent (e.g. Melira's Keepers). */
const CantHaveCountersModificationSchema = z.strictObject({
  kind: z.literal('cantHaveCounters'),
});

/** CR 615: prevent all damage dealt to this creature and put that many -1/-1 counters on it (e.g. Phyrexian Hydra). */
const PreventDamagePutMinusOneCountersModificationSchema = z.strictObject({
  kind: z.literal('preventDamagePutMinusOneCounters'),
});

const AttachDoesNotUntapModificationSchema = z.strictObject({
  kind: z.literal('doesNotUntap'),
});

/** Equipment granting "{T}: This creature deals N damage to target ... [If this creature is a <Subtype>, it deals M damage instead.]" */
const GrantTapDamageAbilityModificationSchema = z.strictObject({
  kind: z.literal('grantTapDamageAbility'),
  amount: z.int().min(1).max(10),
  target: z.enum(['anyTarget', 'targetPlayerOrPlaneswalker']).optional(),
  subtypeBonus: z
    .strictObject({
      subtype: z.string().min(1),
      amount: z.int().min(1).max(10),
    })
    .optional(),
});

const GrantBecomesTargetOfSpellDamageAbilityModificationSchema = z.strictObject({
  kind: z.literal('grantBecomesTargetOfSpellDamageAbility'),
  amount: z.int().min(1).max(10),
});

const SetColorAndAddSubtypeModificationSchema = z.strictObject({
  kind: z.literal('setColorAndAddSubtype'),
  color: ColorSchema,
  subtype: z.string().min(1).max(40),
});

const StatBonusPerSameNameAsLinkedExileModificationSchema = z.strictObject({
  kind: z.literal('statBonusPerSameNameAsLinkedExile'),
  power: z.int(),
  toughness: z.int(),
  cardType: CardKindSchema,
});

/**
 * CR 702.3b's card-authored exception to defender's attack prohibition.
 *
 * This is a permission, not a keyword removal: the permanent still has
 * defender for every other rule that asks. It remains hand-authored-only and
 * is currently validated only on the source creature, matching the exact
 * reference capability without giving the generator a team-wide escape hatch.
 */
const CanAttackAsThoughNoDefenderModificationSchema = z.strictObject({
  kind: z.literal('canAttackAsThoughNoDefender'),
});

/** Equipment-side CR 509.1b evasion restriction (e.g., Prowler's Helm). */
const EquipCantBeBlockedExceptBySubtypeModificationSchema = z.strictObject({
  kind: z.literal('cantBeBlockedExceptBySubtype'),
  subtype: z.string(),
});

/** Equipment-side granted activated scry ability (e.g., Witches' Eye). */
const GrantScryAbilityModificationSchema = z.strictObject({
  kind: z.literal('grantScryAbility'),
  count: z.int().min(1).max(3),
  manaCost: ManaCostSchema,
});

/** Equipped creature has "{T}, Sacrifice [this Equipment]: [this Equipment] deals N damage to any target." */
const GrantSacrificeSourceDamageAbilityModificationSchema = z.strictObject({
  kind: z.literal('grantSacrificeSourceDamageAbility'),
  amount: z.int().min(1).max(10),
});

const CantBeBlockedBySubtypesModificationSchema = z.strictObject({
  kind: z.literal('cantBeBlockedBySubtypes'),
  subtypes: z.array(z.string()).min(1).max(4),
});

const NonbasicLandwalkModificationSchema = z.strictObject({
  kind: z.literal('nonbasicLandwalk'),
});

/** CR 613.4c: conditional layer-7c P/T bonus while equipped creature has a named subtype (Heavy Mattock). */
const EquippedSubtypeStatBonusModificationSchema = z.strictObject({
  kind: z.literal('equippedSubtypeStatBonus'),
  subtype: z.string().min(1).max(40),
  power: z.int(),
  toughness: z.int(),
});

/** CR 613.1f: grant one or two tap-for-damage activated abilities to the equipped creature (Wolfhunter's Quiver). */
const GrantTapDamageAbilitiesModificationSchema = z.strictObject({
  kind: z.literal('grantTapDamageAbilities'),
  abilities: z
    .array(
      z.strictObject({
        amount: z.int().min(1).max(20),
        targetSubtype: z.string().min(1).max(40).optional(),
      }),
    )
    .min(1)
    .max(2),
});

/** Equipment prevention shield: "If a source would deal damage to equipped creature, prevent N (or X = creatures you control) of that damage." */
const PreventDamageToEquippedModificationSchema = z.strictObject({
  kind: z.literal('preventDamageToEquipped'),
  amount: z.union([z.int().min(1).max(10), z.literal('creaturesYouControl')]),
});

/** CR 707.10: whenever a non-mana ability of equipped creature is activated, copy it (Illusionist's Bracers). */
const CopyEquippedNonManaActivatedAbilityModificationSchema = z.strictObject({
  kind: z.literal('copyEquippedNonManaActivatedAbility'),
});

const CantBeBlockedByFilterModificationSchema = z.strictObject({
  kind: z.literal('cantBeBlockedByFilter'),
  blocker: TargetFilterSchema.pick({
    allCardTypes: true,
    colors: true,
    excludeColors: true,
    keywords: true,
    excludeKeywords: true,
    minPower: true,
    maxPower: true,
    minToughness: true,
    maxToughness: true,
  }),
  printedExceptBy: z.literal(true).optional(),
  asBlocker: z.literal(true).optional(),
});

/** Dragon Throne of Tarkir's quoted "{2}, {T}: Other creatures you control gain trample and get +X/+X until end of turn, where X is this creature's power." */
const GrantPowerTeamPumpAbilityModificationSchema = z.strictObject({
  kind: z.literal('grantPowerTeamPumpAbility'),
  manaCost: ManaCostSchema,
  keyword: KeywordSchema,
  grantDefender: z.literal(true).optional(),
});

export const AttachModificationSchema = z.discriminatedUnion('kind', [
  StatBonusModificationSchema,
  GrantAnyKeywordModificationSchema,
  StatBonusPerModificationSchema,
  StatBonusPerColorModificationSchema,
  DefinePtModificationSchema,
  AddCardTypeModificationSchema,
  CantBlockModificationSchema,
  CantBeBlockedModificationSchema,
  CanBlockAdditionalCreatureModificationSchema,
  CantBeBlockedByFilterModificationSchema,
  CanAttackAsThoughNoDefenderModificationSchema,
  GrantKeywordAbilitiesModificationSchema,
  GrantSacrificeDamageAbilityModificationSchema,
  GrantSacrificeSourceDamageAbilityModificationSchema,
  GrantUpkeepDrawAbilityModificationSchema,
  LoseKeywordModificationSchema,
  PreventAllNoncombatDamageModificationSchema,
  AttacksEachCombatIfAbleModificationSchema,
  AddColorsAndCreatureTypeModificationSchema,
  GrantKeywordIfHostHasSubtypeModificationSchema,
  AttachDoesNotUntapModificationSchema,
  GrantTapDamageAbilityModificationSchema,
  GrantBecomesTargetOfSpellDamageAbilityModificationSchema,
  SetColorAndAddSubtypeModificationSchema,
  StatBonusPerSameNameAsLinkedExileModificationSchema,
  EquipCantBeBlockedExceptBySubtypeModificationSchema,
  GrantScryAbilityModificationSchema,
  NonbasicLandwalkModificationSchema,
  CantBeBlockedBySubtypesModificationSchema,
  EquippedSubtypeStatBonusModificationSchema,
  GrantTapDamageAbilitiesModificationSchema,
  PreventDamageToEquippedModificationSchema,
  z.strictObject({
    kind: z.literal('asLongAsEquippedCreatureIsSubtype'),
    subtype: z.string().regex(/^[A-Za-z][A-Za-z0-9-]*$/u),
    modification: z.discriminatedUnion('kind', [
      StatBonusModificationSchema,
      GrantAnyKeywordModificationSchema,
    ]),
    printedAdditional: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('doubleEquippedCombatDamage'),
  }),
  CopyEquippedNonManaActivatedAbilityModificationSchema,
  GrantPowerTeamPumpAbilityModificationSchema,
  z.strictObject({ kind: z.literal('allCreatureTypes') }),
  z.strictObject({ kind: z.literal('grantDefender') }),
  z.strictObject({
    kind: z.literal('addCreatureType'),
    subtype: z.string().regex(/^[A-Za-z][A-Za-z0-9-]*$/u),
  }),
  z.strictObject({
    kind: z.literal('yourTurnStatBonus'),
    power: z.int().min(-20).max(20),
    toughness: z.int().min(-20).max(20),
  }),
  z.strictObject({
    kind: z.literal('asLongAsEquippedHost'),
    condition: z.enum(['legendary', 'untapped', 'tapped', 'twoOrMoreEquipment']),
    modification: z.discriminatedUnion('kind', [
      StatBonusModificationSchema,
      GrantAnyKeywordModificationSchema,
    ]),
  }),
  z.strictObject({ kind: z.literal('redirectControllerDamageToEquipped') }),
  z.strictObject({
    kind: z.literal('statBonusPerSelfCounter'),
    power: z.int().min(-10).max(10),
    toughness: z.int().min(-10).max(10),
    counter: CounterKindSchema,
  }),
  z.strictObject({
    kind: z.literal('statBonusPerControlledColors'),
    power: z.int().min(1).max(5),
    toughness: z.int().min(1).max(5),
  }),
  z.strictObject({ kind: z.literal('opponentsCantCastDuringYourTurnWhileAttached') }),
  z.strictObject({
    kind: z.literal('statBonusPerEquipmentAttached'),
    power: z.int().min(0).max(5),
    toughness: z.int().min(0).max(5),
  }),
  z.strictObject({
    kind: z.literal('statBonusPerDynamicCount'),
    power: z.int().min(0).max(5),
    toughness: z.int().min(0).max(5),
    flatPower: z.int().min(0).max(5).optional(),
    flatToughness: z.int().min(0).max(5).optional(),
    countKind: z.enum([
      'artifactsYouControl',
      'equipmentYouControl',
      'swampsYouControl',
      'basicLandTypesYouControl',
      'sharedCreatureType',
      'opponents',
      'commanderMaxMv',
      'partySize',
    ]),
  }),
  z.strictObject({ kind: z.literal('mustBeBlockedByAll') }),
  z.strictObject({ kind: z.literal('cantBeBlockedByMoreThanOne') }),
  z.strictObject({
    kind: z.literal('cantBeBlockedByPowerRange'),
    maxPower: z.int().min(0).max(10).optional(),
    minPower: z.int().min(1).max(10).optional(),
  }),
  z.strictObject({
    kind: z.literal('addSubtypes'),
    subtypes: z
      .array(z.string().regex(/^[A-Za-z][A-Za-z0-9-]*$/u))
      .min(2)
      .max(3),
  }),
  z.strictObject({
    kind: z.literal('setBasePt'),
    power: z.int().min(0).max(20),
    toughness: z.int().min(0).max(20),
  }),
  z.strictObject({
    kind: z.literal('yourTurnOrOtherKeyword'),
    yourTurnKeyword: GrantableKeywordSchema,
    otherTurnKeyword: GrantableKeywordSchema,
  }),
  z.strictObject({
    kind: z.literal('conditionalOpponentGraveyardBonus'),
    minCards: z.int().min(1).max(20),
    basePower: z.int().min(-10).max(10),
    baseToughness: z.int().min(-10).max(10),
    bonusPower: z.int().min(-10).max(10),
    bonusToughness: z.int().min(-10).max(10),
  }),
  z.strictObject({ kind: z.literal('preventDamageAndPutPlusCounters') }),
  z.strictObject({ kind: z.literal('protectionOutsideCommanderIdentity') }),
  z.strictObject({ kind: z.literal('cantLoseAndOpponentsCantWin') }),
  z.strictObject({ kind: z.literal('playFromTopOfLibraryWhileAttached') }),
  z.strictObject({
    kind: z.literal('equippedCreaturesYouControlBonus'),
    power: z.int().min(0).max(5),
    toughness: z.int().min(0).max(5),
    keywords: z.array(GrantableKeywordSchema).max(3).optional(),
    yourTurnOnly: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('otherEquipCostsLess'),
    generic: z.int().min(1).max(5),
  }),
  z.strictObject({
    kind: z.literal('grantUnattachActivatedAbility'),
    manaCost: ManaCostSchema.optional(),
    tapSelf: z.literal(true).optional(),
    action: z.enum([
      'tapTargetCreature',
      'destroyTargetCreature',
      'dealOneAndReturnToHand',
      'preventCombatDamageToSelf',
    ]),
  }),
  z.strictObject({
    kind: z.literal('grantSacrificeEquipmentActivatedAbility'),
    manaCost: ManaCostSchema,
    tapSelf: z.literal(true).optional(),
    action: z.enum(['destroyArtifactOrEnchantment', 'dealDamage3AnyTarget']),
  }),
  z.strictObject({ kind: z.literal('grantTapManaAnyColor') }),
  z.strictObject({ kind: z.literal('grantTapSacrificeThreeMana') }),
]);

export type AttachModification = z.infer<typeof AttachModificationSchema>;

/**
 * CR 614: a damage event, doubled before it happens. With no filter this is
 * Furnace of Rath and is symmetric exactly as that card is. `sourceFilter` is
 * Fire Servant's narrower spell-source shape: a live controller-relative
 * filter over the spell's printed card types and colors.
 *
 * The source filter is deliberately a spell filter rather than a general
 * object filter. Its presence proves the source is a spell, which matters for
 * a red creature's activated ability, and its two lists use any-of semantics:
 * `['instant', 'sorcery']` means either type, just as `TargetFilter.cardTypes`
 * does. The controller is the source permanent's current controller in the
 * kernel, not the player who controlled it when it entered.
 *
 * No factor, and the fixed 2 is the containment: the kernel's
 * `multiplyDamage.factor` is a number, and every printed card that reaches it
 * from the DSL says the word in this member's name.
 */
const DamageSpellSourceFilterSchema = z.strictObject({
  controller: z.literal('you'),
  cardTypes: z.array(CardKindSchema).min(1),
  colors: z.array(ColorSchema).min(1),
});

const DoubleDamageModificationSchema = z.strictObject({
  kind: z.literal('doubleDamage'),
  sourceFilter: DamageSpellSourceFilterSchema.optional(),
  /** If set to 'you', doubles damage dealt by any source you control (Angrath's Marauders). */
  sourceController: z.literal('you').optional(),
});

/**
 * CR 614 again, on the other event: Rhox Faithmender's "If you would gain
 * life, you gain twice that much instead."
 *
 * Its controller is the player whose life gain is doubled, and unlike the
 * damage member that makes the registered record one-sided. The kernel bakes
 * the controller at registration, which is what `RegisteredCostModifier`
 * already does with the same field and for the same reason
 * (`packages/kernel/src/cost.ts`). Unlike Fire Servant, the record has no
 * source-relative player filter to re-evaluate after a control change.
 */
const DoubleLifeGainModificationSchema = z.strictObject({
  kind: z.literal('doubleLifeGain'),
});

/**
 * Corpsejack Menace's CR 614 counter-placement replacement. The recipient,
 * counter kind, and factor are all fixed by the member rather than exposed as
 * model-shaped parameters: this is the reusable exact envelope printed by
 * cards with that rule, not a general counter-replacement generator.
 */
const DoublePlusOnePlusOneCountersOnCreaturesYouControlModificationSchema = z.strictObject({
  kind: z.literal('doublePlusOnePlusOneCountersOnCreaturesYouControl'),
});

/**
 * CR 614.1a replacement: whenever one or more counters would be put on a
 * controlled permanent matching `cardTypes`, put `extra` more of each kind.
 * Hand-authored only.
 */
const AddCountersOnControlledPermanentsModificationSchema = z.strictObject({
  kind: z.literal('addCountersOnControlledPermanents'),
  cardTypes: z.array(z.enum(['artifact', 'creature', 'enchantment', 'land', 'planeswalker'])).min(1),
  extra: z.int().min(1),
});

/**
 * CR 614.1a replacement: whenever the source's controller would get one or
 * more counters, they get `extra` more of each kind instead. Hand-authored only.
 */
const AddCountersOnYouModificationSchema = z.strictObject({
  kind: z.literal('addCountersOnYou'),
  extra: z.int().min(1),
});

/**
 * A live CR 614 replacement that limits damage to the amount between the
 * source's controller's current life total and a floor. It is not prevention:
 * damage that cannot be prevented is still rewritten, while life loss never
 * enters the damage pipeline at all.
 */
const DamageCannotReduceControllerLifeBelowModificationSchema = z.strictObject({
  kind: z.literal('damageCannotReduceControllerLifeBelow'),
  minimum: z.int().min(1),
});

/**
 * Obstinate Baloth's hand-active CR 614 replacement. The containing static is
 * self-scoped, so the record needs no object filter: its own printed card is
 * the discard event's subject, and the kernel additionally requires the cause
 * to be a spell or ability controlled by the owner's opponent.
 *
 * This is hand-authored only. It is absent from
 * `ModelStaticModificationSchema` because generated sets have no reason to
 * synthesize zone-specific replacement text, while exact reference cards do.
 */
const DiscardedByOpponentEntersBattlefieldModificationSchema = z.strictObject({
  kind: z.literal('discardedByOpponentEntersBattlefield'),
});

/**
 * Dearly Departed's CR 614.1c replacement that functions from the graveyard:
 * "As long as this creature is in your graveyard, each Human creature you
 * control enters with an additional +1/+1 counter on it."
 *
 * The containing static is self-scoped and carries `printedSourceReference`
 * `thisCreature`; `subtype` names the entering creatures it reaches. It is
 * hand-authored only, absent from `ModelStaticModificationSchema`, for the
 * reason `discardedByOpponentEntersBattlefield` is.
 */
const CreaturesYouControlEnterWithPlusOnePlusOneCounterFromGraveyardModificationSchema = z.strictObject({
  kind: z.literal('creaturesYouControlEnterWithPlusOnePlusOneCounterFromGraveyard'),
  subtype: z.string(),
});

/**
 * CR 614.1c battlefield entry replacement: each other creature you control
 * enters with a number of additional +1/+1 counters equal to this creature's
 * current power and as an additional creature subtype (e.g. Mutant).
 */
const OtherCreaturesYouControlEnterWithCountersEqualToPowerModificationSchema = z.strictObject({
  kind: z.literal('otherCreaturesYouControlEnterWithCountersEqualToPower'),
  counter: z.literal('plusOnePlusOne'),
  subtype: z.string(),
});

/**
 * Guardian Seraph's live CR 615 prevention: "If a source an opponent controls would deal damage to
 * you, prevent 1 of that damage." The scope is the controller's side of the table, so the record
 * carries no object filter. It is rebuilt for each damage event from current abilities, so every
 * damage event is reduced by `amount` once and no pool is spent between events.
 */
const PreventDamageToYouFromOpponentSourcesModificationSchema = z.strictObject({
  kind: z.literal('preventDamageToYouFromOpponentSources'),
  amount: z.int().min(1).max(9),
});

/** CR 615.1: prevent N of each damage event from any source to you or a creature you control. */
const PreventDamageToYouAndCreaturesYouControlModificationSchema = z.strictObject({
  kind: z.literal('preventDamageToYouAndCreaturesYouControl'),
  amount: z.int().min(1).max(9),
});

/** CR 602.2b: reduce generic mana cost of activated abilities of scoped permanents, with an optional floor. */
const ReduceActivatedAbilityCostModificationSchema = z.strictObject({
  kind: z.literal('reduceActivatedAbilityCost'),
  amount: z.int().min(1).max(9),
  minMana: z.int().min(0).max(2),
  /** CR 702.142: restrict cost reduction to boast abilities you activate (Dragonkin Berserker). */
  boastOnly: z.literal(true).optional(),
  /** Multiply the reduction by the number of permanents you control with this subtype. */
  perControlledSubtype: z.string().min(1).max(40).optional(),
});

/** CR 302.6: permanent doesn't untap during its controller's untap step. */
const DoesNotUntapModificationSchema = z.strictObject({
  kind: z.literal('doesNotUntap'),
});

/** CR 509.1b: can't be blocked except by N or more creatures. */
const CantBeBlockedExceptByCountModificationSchema = z.strictObject({
  kind: z.literal('cantBeBlockedExceptByCount'),
  count: z.int().min(2).max(10),
});

/** CR 614.1c: creatures your opponents control enter the battlefield tapped. */
const OpponentsCreaturesEnterTappedModificationSchema = z.strictObject({
  kind: z.literal('opponentsCreaturesEnterTapped'),
});

/** CR 614.1a: add damage when a matching controlled source deals damage. */
export const AddDamageFromControlledSourcesModificationSchema = z.strictObject({
  kind: z.literal('addDamageFromControlledSources'),
  colors: z.array(ColorSchema).min(1).max(5).optional(),
  bonus: z.int().min(1).max(10).optional(),
  instantOrSorcerySpells: z.literal(true).optional(),
  planeswalkers: z.literal(true).optional(),
  amount: z.int().min(1).max(9).optional(),
  color: ColorSchema.optional(),
  excludeSelf: z.literal(true).optional(),
});

/** CR 509.1b: this creature can't block creatures with power `maxPower` or less (or `atLeast`: or greater). */
const CantBlockWithPowerAtMostModificationSchema = z.strictObject({
  kind: z.literal('cantBlockWithPowerAtMost'),
  maxPower: z.int().min(0).max(20),
  atLeast: z.literal(true).optional(),
});

/** Prevent all damage to the source, then remove up to that many named counters. */
const PreventDamageToSelfAndRemoveCountersModificationSchema = z.strictObject({
  kind: z.literal('preventDamageToSelfAndRemoveCounters'),
  counter: CounterKindSchema,
  /**
   * Unbreathing Horde: prevent the damage and remove one counter however much damage
   * was prevented (2011-09-22 ruling), instead of one per point.
   */
  removeOne: z.literal(true).optional(),
});

/**
 * CR 508/509's combat restrictions and requirements, generalized off the
 * source `AuraModification` already carries in `card.ts`.
 *
 * `cantAttack`, `cantBlock` and `cantBeBlocked` have no field of their own for
 * the same reason the Aura members that share their names don't: which
 * permanents they reach is the containing static ability's `scope` (and
 * `subtype`), read once at the ability level rather than repeated on every
 * modification a scoped ability can carry. `attacksEachCombatIfAble` and
 * `mustBeBlockedIfAble` are the same shape for the same reason, one CR
 * citation each (508.1d, 509.1c).
 *
 * `blockOnlyCreaturesWithKeyword` is the one member here with a field, because
 * CR 509.1b's restriction always names what the attacker must have — "can
 * block only creatures with flying" is the rule's own worked example — and a
 * keyword is the one vocabulary this codebase already has for "a thing a
 * creature either has or does not" (`vocabulary.ts`'s `KeywordSchema`).
 * Combined restrictions (a blocker under two such statics at once) AND, per
 * CR 509.1b: the attacker must satisfy every named keyword, not just one, and
 * `packages/kernel/src/combat.ts`'s `requiredBlockKeywords` implements it that
 * way.
 *
 * `cantBeBlockedBySubtype` (`mtg-nhyv.57`, Juggernaut's second line) is that
 * member's mirror and carries a field for the same reason, on the other side of
 * the relation. A CR 509.1b restriction names two permanents — the blocker it
 * is checked against and the attacker it is checked about — and `scope` reaches
 * exactly one of them. `blockOnlyCreaturesWithKeyword`'s scope names the
 * blocker and its field names the attacker; this one's scope names the attacker
 * ("Juggernaut", `scope: 'self'`) and its field names the blockers excluded, who
 * are on the other side of the table and therefore out of reach of all three
 * scopes — every one of them (`self`, `creaturesYouControl`,
 * `otherCreaturesYouControl`) is relative to the source's own controller. So
 * the docblock's "read it off the ability's scope" argument does not extend
 * here, and there is no scoped static in this vocabulary that says "can't be
 * blocked by Walls" without it.
 *
 * The field is a `subtype` rather than a `Keyword` because Juggernaut names a
 * creature type, and a bare capitalized word held to `SUBTYPE_PATTERN` is the
 * spelling this codebase already uses for one (`Card.subtypes`,
 * `StaticAbility.subtype`, a `sacrificeOther` cost's). The kernel answers it
 * with `hasSubtype`, which is the same function the scope filter and CR 205.3i's
 * basic-land-type fold already go through, so "this permanent is a Wall" has one
 * definition rather than two.
 *
 * Combined restrictions AND here too, and CR 509.1b is again the citation: no
 * restriction may be disobeyed, so an attacker printing two of these forbids the
 * *union* of the subtypes they name. The set operation differs from
 * `requiredBlockKeywords`'s intersection only because that member states a
 * permission and this one states a prohibition; the rule they implement is the
 * same sentence. `packages/kernel/src/combat.ts`'s `blockedBySubtypes` is where
 * it lands.
 */
// Exported (unlike this file's other leaf schemas) because `card.ts`'s
// `AuraCombatModificationSchema` reuses these three rather than redefining
// them: an Aura's "can't attack" and a plain static's are the identical rule,
// applied through two different live queries
// (`packages/kernel/src/attach.ts`'s `hasAuraModification`,
// `packages/kernel/src/combat.ts`'s `hasCombatModification`), and
// `AuraStaticModificationSchema` already sets the precedent of pointing at the
// shared object rather than a second literal that could drift from it.
const MustBeBlockedIfAbleModificationSchema = z.strictObject({
  kind: z.literal('mustBeBlockedIfAble'),
  printedSentence: z.literal('mustBeBlocked').optional(),
});

/**
 * CR 509.1a's exception to one block per creature.
 *
 * This is hand-authored-only card data. It stays outside
 * `ModelStaticModificationSchema`: generated sets have no demonstrated need
 * for an unbounded combat-capacity rule, while exact reference cards do.
 */
const CanBlockAnyNumberModificationSchema = z.strictObject({
  kind: z.literal('canBlockAnyNumber'),
});

export const BlockOnlyCreaturesWithKeywordModificationSchema = z.strictObject({
  kind: z.literal('blockOnlyCreaturesWithKeyword'),
  keyword: KeywordSchema,
});

/**
 * `subtype` is a free capitalized word rather than an enum for the reason
 * `Card.subtypes` and `StaticAbility.subtype` are: a generated set invents its
 * own creature types, so a pinned list would hand every subtype-keyed table a
 * member to grow by. `SUBTYPE_PATTERN` is what holds the shape, checked in
 * `validate/abilities.ts`'s `checkStaticModificationRecord` where a
 * `sacrificeOther` cost's subtype is already checked, so a malformed word
 * surfaces as `INVALID_SUBTYPE` with a path rather than as a rendered sentence
 * nobody can read.
 */
const CantBeBlockedBySubtypeModificationSchema = z.strictObject({
  kind: z.literal('cantBeBlockedBySubtype'),
  subtype: z.string(),
});

/** CR 509.1b: requires at least `minBlockers` blockers (e.g., three or more). */
const CantBeBlockedExceptByMinBlockersModificationSchema = z.strictObject({
  kind: z.literal('cantBeBlockedExceptByMinBlockers'),
  minBlockers: z.int().min(3).max(5),
});

/** CR 508.1c: can't attack unless defending player controls a permanent with `subtype`. */
const CantAttackUnlessDefendingControlsModificationSchema = z.strictObject({
  kind: z.literal('cantAttackUnlessDefendingControls'),
  subtype: z.string(),
});

/** CR 500.7 / 508.1c: can't attack during extra turns. */
const CantAttackDuringExtraTurnsModificationSchema = z.strictObject({
  kind: z.literal('cantAttackDuringExtraTurns'),
});

export const BecomesBasicLandTypeModificationSchema = z.strictObject({
  kind: z.literal('becomesBasicLandType'),
  landType: BasicLandTypeSchema,
});

const IfSelfWouldDiePutOnBottomOfLibraryModificationSchema = z.strictObject({
  kind: z.literal('ifSelfWouldDiePutOnBottomOfLibrary'),
});

const CantBeBlockedExceptBySubtypeModificationSchema = z.strictObject({
  kind: z.literal('cantBeBlockedExceptBySubtype'),
  subtype: z.string(),
});

/** CR 509.1b: cannot be blocked except by at least `count` creatures (e.g., Guile's three or more). */
const CantBeBlockedExceptByAtLeastModificationSchema = z.strictObject({
  kind: z.literal('cantBeBlockedExceptByAtLeast'),
  count: z.int().min(2).max(10),
});

/** One current ability that admits a creature through a global attack restriction. */
export const AttackAdmissionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('keyword'), keyword: KeywordSchema }),
  z.strictObject({ kind: z.literal('landwalk'), landType: BasicLandTypeSchema }),
]);

export type AttackAdmission = z.infer<typeof AttackAdmissionSchema>;

/**
 * CR 508.1c: creatures in the containing global scope may attack only when at
 * least one listed current ability admits them.
 *
 * The list is an OR because Stormtide Leviathan admits flying or Islandwalk.
 * Multiple simultaneous restrictions still combine as rules normally do: the
 * kernel requires a creature to satisfy each live restriction independently.
 */
const CantAttackWithoutAnyOfModificationSchema = z.strictObject({
  kind: z.literal('cantAttackWithoutAnyOf'),
  anyOf: z.array(AttackAdmissionSchema).min(1),
});

/**
 * The combat members of `StaticModification`, as their own union.
 *
 * A schema of its own for the reason `LayeredStaticModificationSchema` has
 * one: `classifyStaticModification`'s `'combat'` arm and its predicate
 * (`isCombatStaticModification`, `static-modification-class.ts`) need a type
 * to narrow to, and `renderStaticAbility`'s three-way dispatch
 * (`oracle.ts`) reads this name to pick its combat-sentence branch rather
 * than re-deriving the list at each call site.
 */
/** CR 508.1c: can't attack unless controller returns a permanent of `cardType` they control to owner's hand. */
const CantAttackUnlessReturnPermanentModificationSchema = z.strictObject({
  kind: z.literal('cantAttackUnlessReturnPermanent'),
  cardType: z.enum(['enchantment', 'creature', 'artifact', 'land']),
  printedReminder: z.literal(true).optional(),
});

/** CR 509.1b: can't be blocked unless all creatures defending player controls block it (Tromokratis). */
const CantBeBlockedUnlessAllBlockModificationSchema = z.strictObject({
  kind: z.literal('cantBeBlockedUnlessAllBlock'),
  printedReminder: z.literal(true).optional(),
});

/** CR 509.1b: creatures with power less than controlled `landType` count can't block this creature (Kraken of the Straits). */
const CantBeBlockedByPowerLessThanLandCountModificationSchema = z.strictObject({
  kind: z.literal('cantBeBlockedByPowerLessThanLandCount'),
  landType: BasicLandTypeSchema,
});

/** CR 508.1c: can't attack unless defending player controls an enchantment or an enchanted permanent (Godhunter Octopus). */
const CantAttackUnlessDefendingControlsEnchantmentOrEnchantedModificationSchema = z.strictObject({
  kind: z.literal('cantAttackUnlessDefendingControlsEnchantmentOrEnchanted'),
});

/** CR 509.1c: this creature blocks each combat if able (Spirespine). */
const BlocksEachCombatIfAbleModificationSchema = z.strictObject({
  kind: z.literal('blocksEachCombatIfAble'),
});

/** CR 509.1c: all creatures able to block this creature or enchanted creature do so (Noble Quarry). */
const MustBeBlockedByAllSelfOrEnchantedModificationSchema = z.strictObject({
  kind: z.literal('mustBeBlockedByAllSelfOrEnchanted'),
});

export const CombatModificationSchema = z.discriminatedUnion('kind', [
  CantAttackModificationSchema,
  CantBlockModificationSchema,
  CantBeBlockedModificationSchema,
  AttacksEachCombatIfAbleModificationSchema,
  MustBeBlockedIfAbleModificationSchema,
  CanBlockAnyNumberModificationSchema,
  AssignCombatDamageAsThoughUnblockedModificationSchema,
  CanBlockAdditionalCreatureModificationSchema,
  CanAttackAsThoughNoDefenderModificationSchema,
  BlockOnlyCreaturesWithKeywordModificationSchema,
  CantBeBlockedBySubtypeModificationSchema,
  CantBeBlockedExceptByMinBlockersModificationSchema,
  CantAttackUnlessDefendingControlsModificationSchema,
  CantAttackDuringExtraTurnsModificationSchema,
  CantBeBlockedBySubtypesModificationSchema,
  NonbasicLandwalkModificationSchema,
  CantBeBlockedExceptBySubtypeModificationSchema,
  CantBeBlockedByFilterModificationSchema,
  CantBeBlockedExceptByAtLeastModificationSchema,
  CantBeBlockedByLowerPowerThanSourceSchema,
  CantBeBlockedByMoreThanOneSchema,
  CantBeBlockedExceptByCountModificationSchema,
  CantAttackWithoutAnyOfModificationSchema,
  CantAttackOrBlockModificationSchema,
  CantAttackOrBlockAloneModificationSchema,
  CantAttackUnlessDefendingPlayerControlsLandTypeModificationSchema,
  CantBlockSubtypeModificationSchema,
  CantBeBlockedByKeywordModificationSchema,
  DoesNotUntapModificationSchema,
  ReduceActivatedAbilityCostModificationSchema,
  CantBlockWithPowerAtMostModificationSchema,
  DoesNotUntapDuringUntapStepModificationSchema,
  CantAttackUnlessReturnPermanentModificationSchema,
  CantBeBlockedUnlessAllBlockModificationSchema,
  CantBeBlockedByPowerLessThanLandCountModificationSchema,
  CantAttackUnlessDefendingControlsEnchantmentOrEnchantedModificationSchema,
  BlocksEachCombatIfAbleModificationSchema,
  MustBeBlockedByAllSelfOrEnchantedModificationSchema,
]);

export type CombatModification = z.infer<typeof CombatModificationSchema>;

/**
 * CR 615: a live scoped permanent prevents combat damage dealt to or by each
 * permanent in that scope. Unlike a turn-long Fog effect, this rule is read
 * from current battlefield abilities for every proposed damage event.
 * `onlyDealtTo` keeps the damage those permanents deal and prevents only the
 * damage dealt to them, so a creature it covers still hurts what it fights.
 */
export const DamagePreventionModificationSchema = z.strictObject({
  kind: z.literal('preventCombatDamage'),
  onlyDealtTo: z.literal(true).optional(),
  onlyFromBlockers: z.literal(true).optional(),
});

export type DamagePreventionModification = z.infer<typeof DamagePreventionModificationSchema>;

/** CR 701.28: live static prohibition preventing matching permanents from transforming (Immerwolf). */
export const TransformModificationSchema = z.strictObject({
  kind: z.literal('cantTransform'),
});

export type TransformModification = z.infer<typeof TransformModificationSchema>;

/** CR 502.3: live static rule preventing the permanent from untapping during its controller's untap step. */
export const UntapModificationSchema = z.strictObject({
  kind: z.literal('doesNotUntap'),
});

export type UntapModification = z.infer<typeof UntapModificationSchema>;

/**
 * What a static ability does, in full: the engine's own union and every
 * hand-authored ability's (`abilities.ts`'s `AbilitySchema`, `effects.ts`'s
 * `TokenAbilitySchema`, neither shown to a model).
 *
 * Layered modifications, CR 614 replacements, and CR 508/509 combat
 * modifications remain separate structural classes. The split is not cosmetic
 * and `LayeredStaticModificationSchema`'s docblock says where the first bites;
 * `STATIC_MODIFICATION_KINDS` (`vocabulary.ts`) argues why a replacement, and
 * now a combat restriction, is printed as a static ability at all.
 *
 * These hand-authored members are on no model-facing tier, and that is the one
 * place in this file where the containment rule is a design decision rather
 * than a fixture-hash one: a set whose generator can
 * print "this creature must be blocked if able" on every rare prints a format
 * where combat math stops being the player's decision, and no per-card check
 * can catch it, because the mistake is a property of the set. They remain
 * hand-authored, exactly where `addMana` sits and for the same stated reason.
 */
/** CR 707.2 / Essence of the Wild: creatures you control enter as a copy of this creature. */
export const CreaturesYouControlEnterAsCopyOfSelfModificationSchema = z.strictObject({
  kind: z.literal('creaturesYouControlEnterAsCopyOfSelf'),
});

/** CR 614.1a / Undead Alchemist: combat damage dealt by controlled <Subtype> to a player mills that many cards instead. */
export const SubtypeCombatDamageToPlayerMillsInsteadModificationSchema = z.strictObject({
  kind: z.literal('subtypeCombatDamageToPlayerMillsInstead'),
  subtype: z.string().regex(/^[A-Za-z][A-Za-z0-9-]*$/u),
});

/** CR 614.1a: if you would gain life, you gain that much life plus `amount` instead (Angel of Vitality, Knight of Dawn's Light). */
export const AddLifeGainModificationSchema = z.strictObject({
  kind: z.literal('addLifeGain'),
  amount: z.int().min(1).max(10),
});

/** CR 614.1a: if a creature dealt damage by this permanent this turn would die, exile it instead (Incendiary Oracle, Frostwielder). */
export const CreaturesDamagedBySelfExileIfDieModificationSchema = z.strictObject({
  kind: z.literal('creaturesDamagedBySelfExileIfDie'),
});

/** CR 615: prevent all noncombat damage that would be dealt to other creatures you control (Crystal Barricade, Tajic). */
export const PreventNoncombatDamageToOtherControlledCreaturesModificationSchema = z.strictObject({
  kind: z.literal('preventNoncombatDamageToOtherControlledCreatures'),
});

/** CR 615: prevent all damage that would be dealt to this creature by creatures it's blocking (Wall of Shadows, Wall of Vapor). */
export const PreventDamageFromBlockedCreaturesModificationSchema = z.strictObject({
  kind: z.literal('preventDamageFromBlockedCreatures'),
});

/** CR 614.1a: all damage that would be dealt to you is dealt to this creature instead (Empyrial Archangel, Protector of the Crown). */
export const RedirectAllDamageFromControllerToSelfModificationSchema = z.strictObject({
  kind: z.literal('redirectAllDamageFromControllerToSelf'),
});

/** CR 614.1c: if a nontoken creature would enter and it wasn't cast, exile it instead (Containment Priest). */
export const ExileNoncastNontokenCreaturesModificationSchema = z.strictObject({
  kind: z.literal('exileNoncastNontokenCreatures'),
});

/** CR 614.1a / Ghosts of the Innocent: if a source would deal damage to a permanent or player, it deals half rounded down instead. */
export const HalveAllDamageRoundedDownModificationSchema = z.strictObject({
  kind: z.literal('halveAllDamageRoundedDown'),
});

/** CR 615 / Light of Sanction: prevent all damage that would be dealt to creatures you control by sources you control. */
export const PreventDamageToControlledCreaturesFromControlledSourcesModificationSchema = z.strictObject({
  kind: z.literal('preventDamageToControlledCreaturesFromControlledSources'),
});

/** CR 615 / Indentured Oaf: prevent all damage that this creature would deal to red creatures. */
export const PreventDamageFromSelfToRedCreaturesModificationSchema = z.strictObject({
  kind: z.literal('preventDamageFromSelfToRedCreatures'),
});

/** CR 614.1a / Phytohydra: if damage would be dealt to this creature, put that many +1/+1 counters on it instead. */
export const DamageToSelfBecomesPlusOneCountersModificationSchema = z.strictObject({
  kind: z.literal('damageToSelfBecomesPlusOneCounters'),
});

/** CR 614.1a / Szadek, Lord of Secrets: if this creature would deal combat damage to a player, instead put that many +1/+1 counters on it and that player mills that many cards. */
export const SelfCombatDamageToPlayerCountersAndMillModificationSchema = z.strictObject({
  kind: z.literal('selfCombatDamageToPlayerCountersAndMill'),
});

export const StaticModificationSchema = z.discriminatedUnion('kind', [
  StatBonusModificationSchema,
  GrantAnyKeywordModificationSchema,
  LoseAndCantHaveKeywordModificationSchema,
  GrantKeywordAbilitiesModificationSchema,
  DefinePtModificationSchema,
  StatBonusPerModificationSchema,
  StatBonusPerColorModificationSchema,
  AddSubtypeModificationSchema,
  AddCardTypeModificationSchema,
  BecomesArtifactCreatureModificationSchema,
  GrantAnyColorManaAbilityModificationSchema,
  GrantManaAbilityModificationSchema,
  DoubleDamageModificationSchema,
  DoubleLifeGainModificationSchema,
  DoublePlusOnePlusOneCountersOnCreaturesYouControlModificationSchema,
  AddCountersOnControlledPermanentsModificationSchema,
  AddCountersOnYouModificationSchema,
  DamageCannotReduceControllerLifeBelowModificationSchema,
  DiscardedByOpponentEntersBattlefieldModificationSchema,
  CreaturesYouControlEnterWithPlusOnePlusOneCounterFromGraveyardModificationSchema,
  OtherCreaturesYouControlEnterWithCountersEqualToPowerModificationSchema,
  PreventDamageToSelfAndRemoveCountersModificationSchema,
  PreventDamageToYouFromOpponentSourcesModificationSchema,
  CantHaveCountersModificationSchema,
  PreventDamagePutMinusOneCountersModificationSchema,
  HasActivatedAbilitiesOfLinkedExileModificationSchema,
  PreventDamageToYouAndCreaturesYouControlModificationSchema,
  ReduceActivatedAbilityCostModificationSchema,
  OpponentsCreaturesEnterTappedModificationSchema,
  AddDamageFromControlledSourcesModificationSchema,
  CantAttackModificationSchema,
  CantBlockModificationSchema,
  CantBeBlockedModificationSchema,
  AttacksEachCombatIfAbleModificationSchema,
  MustBeBlockedIfAbleModificationSchema,
  CanBlockAnyNumberModificationSchema,
  AssignCombatDamageAsThoughUnblockedModificationSchema,
  CanBlockAdditionalCreatureModificationSchema,
  CanAttackAsThoughNoDefenderModificationSchema,
  BlockOnlyCreaturesWithKeywordModificationSchema,
  CantBeBlockedBySubtypeModificationSchema,
  CantBeBlockedExceptByMinBlockersModificationSchema,
  CantAttackUnlessDefendingControlsModificationSchema,
  CantAttackDuringExtraTurnsModificationSchema,
  CantBeBlockedBySubtypesModificationSchema,
  NonbasicLandwalkModificationSchema,
  BecomesBasicLandTypeModificationSchema,
  IfSelfWouldDiePutOnBottomOfLibraryModificationSchema,
  GrantSacrificeSourceDamageAbilityModificationSchema,
  CantBeBlockedExceptBySubtypeModificationSchema,
  CantBeBlockedByFilterModificationSchema,
  CantBeBlockedExceptByAtLeastModificationSchema,
  CantBeBlockedByLowerPowerThanSourceSchema,
  CantBeBlockedByMoreThanOneSchema,
  CantBeBlockedExceptByCountModificationSchema,
  CantAttackWithoutAnyOfModificationSchema,
  CantAttackOrBlockModificationSchema,
  CantAttackOrBlockAloneModificationSchema,
  DoesNotUntapModificationSchema,
  CantBlockWithPowerAtMostModificationSchema,
  DamagePreventionModificationSchema,
  TransformModificationSchema,
  NotACreatureModificationSchema,
  AddChosenCreatureTypeModificationSchema,
  StatBonusPerSharedCreatureTypeModificationSchema,
  ShuffleIntoLibraryInsteadOfGraveyardModificationSchema,
  CantAttackUnlessDefendingPlayerControlsLandTypeModificationSchema,
  GainActivatedAbilitiesOfOtherCreaturesWithCounterSchema,
  AddColorsAndCreatureTypeModificationSchema,
  CantBlockSubtypeModificationSchema,
  CantBeBlockedByKeywordModificationSchema,
  SelfDamageCantBePreventedModificationSchema,
  DoubleDamageToOpponentsAndPreventHalfToYouModificationSchema,
  PreventCombatDamageToSelfAndExileTopLibraryModificationSchema,
  HasActivatedAbilitiesOfExiledCreatureCardsModificationSchema,
  CreaturesYouControlEnterAsCopyOfSelfModificationSchema,
  SubtypeCombatDamageToPlayerMillsInsteadModificationSchema,
  AddChosenBasicLandTypeModificationSchema,
  GrantKeywordToCombatPartnersModificationSchema,
  ExileInsteadOfDyingModificationSchema,
  DoesNotUntapDuringUntapStepModificationSchema,
  PreventDamageToYouFromCreaturesModificationSchema,
  AnimateOtherNonAuraEnchantmentsModificationSchema,
  MayChooseNotToUntapModificationSchema,
  GainsActivatedAbilitiesFromAllGraveyardCreaturesModificationSchema,
  LandsWithCounterAreCreaturesModificationSchema,
  RemoveKeywordAbilityModificationSchema,
  StatBonusFromLinkedExileModificationSchema,
  StatBonusOfChosenColorModificationSchema,
  CantAttackUnlessReturnPermanentModificationSchema,
  CantBeBlockedUnlessAllBlockModificationSchema,
  CantBeBlockedByPowerLessThanLandCountModificationSchema,
  CantAttackUnlessDefendingControlsEnchantmentOrEnchantedModificationSchema,
  BlocksEachCombatIfAbleModificationSchema,
  MustBeBlockedByAllSelfOrEnchantedModificationSchema,
  EachLegendaryCreatureGetsBonusPerOtherModificationSchema,
  ProtectionFromChosenColorModificationSchema,
  AddLifeGainModificationSchema,
  CreaturesDamagedBySelfExileIfDieModificationSchema,
  PreventNoncombatDamageToOtherControlledCreaturesModificationSchema,
  PreventDamageFromBlockedCreaturesModificationSchema,
  RedirectAllDamageFromControllerToSelfModificationSchema,
  ExileNoncastNontokenCreaturesModificationSchema,
  DynamicSelfStatBonusModificationSchema,
  AnimateSelfDuringYourTurnModificationSchema,
  PreventAllDamageToSelfDuringYourTurnModificationSchema,
  CopyLinkedExileCreatureStatsAndTypesKeepingSubtypeModificationSchema,
  HalveAllDamageRoundedDownModificationSchema,
  PreventDamageToControlledCreaturesFromControlledSourcesModificationSchema,
  PreventDamageFromSelfToRedCreaturesModificationSchema,
  DamageToSelfBecomesPlusOneCountersModificationSchema,
  SelfCombatDamageToPlayerCountersAndMillModificationSchema,
  EachLandGetsPlusTwoWhileCreatureModificationSchema,
  EnchantedFlameKinBuffModificationSchema,
  HellbentGobhobblerBuffModificationSchema,
  CharacteristicAllColorsModificationSchema,
]);

export type StaticModification = z.infer<typeof StaticModificationSchema>;
export type StaticModificationOf<K extends StaticModification['kind']> = Extract<
  StaticModification,
  { kind: K }
>;

/**
 * Adds the one recursive layer-6 payload that cannot be declared in this file.
 *
 * `ability-shape.ts` deliberately does not import `effects.ts`: tokens contain
 * abilities and abilities contain effects, so that import would close the
 * module cycle this file exists to prevent. The concrete ability unions already
 * have their own exact triggered member, however. Supplying that member here
 * lets cards and both finite token tiers build the same static modification
 * without weakening its `ability` payload to `unknown` or duplicating an effect
 * union.
 */
function triggeredAbilityGrantSchema<T extends ZodType>(triggeredAbility: T) {
  return z.strictObject({
    kind: z.literal('grantTriggeredAbility'),
    ability: triggeredAbility,
  });
}

/**
 * The activated twin of `triggeredAbilityGrantSchema`: a layer-6 ability that a
 * static grants to the permanents it reaches (CR 613.1f). Supplied the same way
 * and for the same reason, because an activated ability contains effects.
 */
function activatedAbilityGrantSchema<T extends ZodType>(activatedAbility: T) {
  return z.strictObject({
    kind: z.literal('grantActivatedAbility'),
    ability: activatedAbility,
  });
}

/** The full engine static vocabulary: both recursively supplied grants. */
export function staticModificationsWithGrantedAbilities<T extends ZodType, A extends ZodType>(
  triggeredAbility: T,
  activatedAbility: A,
) {
  return z.discriminatedUnion('kind', [
    ...StaticModificationSchema.options,
    triggeredAbilityGrantSchema(triggeredAbility),
    activatedAbilityGrantSchema(activatedAbility),
  ]);
}

/** The CR 613-only view of `staticModificationsWithGrantedAbilities`. */
export function layeredStaticModificationsWithGrantedAbilities<T extends ZodType, A extends ZodType>(
  triggeredAbility: T,
  activatedAbility: A,
) {
  return z.discriminatedUnion('kind', [
    ...LayeredStaticModificationSchema.options,
    triggeredAbilityGrantSchema(triggeredAbility),
    activatedAbilityGrantSchema(activatedAbility),
  ]);
}

export function staticModificationsWithTriggeredAbility<T extends ZodType>(triggeredAbility: T) {
  return z.discriminatedUnion('kind', [
    ...StaticModificationSchema.options,
    triggeredAbilityGrantSchema(triggeredAbility),
  ]);
}

/** The CR 613-only view of the same recursively supplied modification. */
export function layeredStaticModificationsWithTriggeredAbility<T extends ZodType>(triggeredAbility: T) {
  return z.discriminatedUnion('kind', [
    ...LayeredStaticModificationSchema.options,
    triggeredAbilityGrantSchema(triggeredAbility),
  ]);
}

/**
 * `StaticModificationSchema` narrowed to the two kinds the set generator may
 * answer with — `abilitiesOver`'s default for the static member's
 * `modification` field, so every model-facing ability tier
 * (`ModelAbilitySchema`, `AttachingModelAbilitySchema`,
 * `MechanicModelAbilitySchema`, `AttachingMechanicModelAbilitySchema`) stays
 * narrowed without naming the field at each call site.
 *
 * `definePt` stays off this schema for the reason `putCounters` stays off
 * `ModelEffectSchema` (`effects.ts`): growing the shape shown to every
 * ability-bearing prompt renames every already-recorded fixture
 * (`packages/llm/src/schema.ts` hashes the answer schema) whether or not the
 * brief asked for a CDA, and no brief here does. So a characteristic-defining
 * P/T is expressible by hand and unreachable from the generator, exactly
 * where `putCounters` and a token's abilities already sit.
 */
export const ModelStaticModificationSchema = z.discriminatedUnion('kind', [
  StatBonusModificationSchema,
  GrantKeywordModificationSchema,
]);

/**
 * `StaticModificationSchema` narrowed to the two kinds an Aura may carry
 * (`card.ts`'s `AuraModificationSchema` unions this with the combat and
 * landwalk members).
 *
 * `definePt` is off it for a rule, not a policy: a CDA sets the *source's own*
 * power and toughness (CR 613.4a), and an Aura's modifications reach the
 * enchanted creature, a different permanent than the source. The Aura schema
 * used to admit the whole union and `checkAura` refused the member afterwards
 * with `DEFINE_PT_ILLEGAL_ON_SCOPE`, which meant `AuraModification` had an arm
 * no valid card could reach: every reader downstream — the oracle renderer, the
 * kernel's `attach`, the identity function in `validate/aura.ts` — had to carry
 * a branch for a shape the type admitted and the validator would not (`mtg-vmrp`).
 * Narrowing the schema deletes the branch and the violation together, and moves
 * the refusal from a rule the reader has to know to a parse error.
 *
 * The equip clause states the same rule the other way, at validation time
 * (`validate/abilities.ts`'s `checkEquipAbility`), and stays there: it reads
 * `AbilitySchema`'s one `attach.modifications` list, which is
 * `LayeredStaticModificationSchema` because a `self`-scoped static on the same
 * card is a legal CDA. An Aura has no such list to share.
 *
 * A separate schema rather than a reference to `ModelStaticModificationSchema`,
 * which happens to hold the same two members: that one answers "what may the
 * set generator write", this one answers "what may an Aura say", and a
 * hand-authored Aura is not a generated one. Collapsing them would tie an
 * Aura's vocabulary to a prompt-hash decision.
 */
export const AuraStaticModificationSchema = z.discriminatedUnion('kind', [
  StatBonusModificationSchema,
  GrantKeywordModificationSchema,
]);

/**
 * CR 702.6b: `Equip [cost]` means "[cost]: Attach this permanent to target
 * creature you control. Activate only as a sorcery."
 *
 * ## Why this is a field on the activated ability and not a fourth kind
 *
 * Equip *is* an activated ability, so a fourth member of `ABILITY_KINDS` would
 * be a second spelling of one the vocabulary already has, and every table keyed
 * by ability kind — the Forge transpiler's, the generator's prompt, the
 * kernel's `assertNever` — would grow a member to express a card that pays a
 * cost and puts something on the stack, which is what `activated` already
 * means. One optional field leaves `legal.ts` and `reduce.ts` enumerating and
 * paying for it through the code that already enumerates and pays for an
 * activation.
 *
 * ## Why the modifications ride here rather than in a static ability
 *
 * Equipment that modifies its host prints a static line such as "Equipped
 * creature gets +2/+0" beside "Equip {2}", and Magic models the first as a
 * static ability whose scope is the equipped creature. `STATIC_SCOPES` has no
 * such scope, and adding one is a change to two tables outside `@mtg/dsl` that
 * are keyed by it. It is also a scope no card can use without an equip ability,
 * so the two halves are one clause here: the ability that attaches states what
 * being attached does. A bare Equip ability leaves the list empty and prints
 * only its Equip line.
 *
 * ## Why a list, and what its bounds mean
 *
 * This field was singular until 2026-08-13, and the rationale printed here was
 * Decision 12 of the set design document — eight weapons, no
 * support structure — read as a budget of one modification per weapon. That
 * reading is retired. Decision 12 bounds how many weapons a set prints; it says
 * nothing about how many things one weapon does, and the singular field turned
 * a limit on the count of Equipment into a limit on their text. One-Hit
 * Obliterator is the card that made the difference visible: the playtester's design
 * for it is `+99/-3` *and* deathtouch, which is one clause about one weapon and
 * is unspellable as one modification.
 *
 * The list is bounded, and its spelling is the encoding rule:
 *
 *  - **The field is required and may be empty.** M13's Rings carry Equip while
 *    granting no continuous modification in the same clause. An empty list is
 *    their one spelling; an absent field is still invalid, so `canonicalJson`
 *    cannot see two shapes where the card has one.
 *  - **At most five**, the smallest source-attested ceiling that holds Sword
 *    of Vengeance's one bonus plus four keyword grants. This is an engine-only
 *    list: `ModelAttachSchema` remains one modification, so the wider bound
 *    does not enlarge or re-key the generator's answer space.
 *
 * Order is printed order and nothing else, exactly as an effect list's order
 * is: the renderer says the modifications in the order the card lists them, so
 * two orders are two card faces rather than two encodings of one. What the
 * *engine* does with them is decided by CR 613's layers and never by the index
 * — `grantKeyword` is layer 6 and `statBonus` is layer 7c, so a granted keyword
 * applies first however the card lists it (`packages/kernel/src/attach.ts`,
 * asserted in `packages/kernel/test/equip.test.ts`).
 *
 * Two entries that name the same thing are refused as `DUPLICATE_MODIFICATION`
 * (`validate/abilities.ts`), the way `DUPLICATE_EFFECT` refuses a repeated
 * effect.
 */
export const ATTACH_MODIFICATION_LIMITS = { min: 0, max: 5 } as const;

export const AttachSchema = z.strictObject({
  printedReminder: z.literal(true).optional(),
  printedKeywordReminder: z.enum(['standard', 'alternate', 'noMatterWhen']).optional(),
  /**
   * Distinguishes an explicitly printed `Equip {0}` (such as Lightning Greaves)
   * from an omitted activation fee. `ManaCostSchema` defaults every omitted
   * mana counter to 0, so a parsed zero `ManaCost` alone cannot tell whether a
   * caller intentionally wrote `{0}` or forgot the fee.
   *
   * Hand-authored only: `ModelAttachSchema` omits this field, keeping the set
   * generator unable to emit zero-cost Equipment without re-keying its prompt
   * fixtures. Validation requires this flag on a zero-mana Equip and refuses it
   * on any nonzero or X Equip so each card has one canonical spelling.
   */
  explicitZeroCost: z.literal(true).optional(),
  /** CR 702.6b: alternate filtered equip cost (e.g., "Equip legendary creature {3}"). */
  alternateEquip: z
    .strictObject({
      cost: ManaCostSchema,
      filter: TargetFilterSchema,
    })
    .optional(),
  /** CR 702.6a: non-mana or choice equip cost ("Equip—Discard a card.", "Equip—Pay {3} or discard a card.", "Equip—Remove a charge counter from this Equipment."). */
  equipCostAlternative: z
    .discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('discardCard') }),
      z.strictObject({ kind: z.literal('payManaOrDiscardCard'), mana: ManaCostSchema }),
      z.strictObject({ kind: z.literal('removeCounter'), counter: CounterKindSchema }),
      z.strictObject({ kind: z.literal('payLife'), life: z.int().min(1).max(20) }),
      z.strictObject({ kind: z.literal('sacrificeCreature') }),
      z.strictObject({ kind: z.literal('sacrificeAnotherNonland') }),
      z.strictObject({ kind: z.literal('payEnergy'), energy: z.int().min(1).max(10) }),
      z.strictObject({
        kind: z.literal('payManaOrEnergy'),
        mana: ManaCostSchema,
        energy: z.int().min(1).max(10),
      }),
      z.strictObject({
        kind: z.literal('payManaOrMana'),
        mana: ManaCostSchema,
        alternateMana: ManaCostSchema,
      }),
    ])
    .optional(),
  /** CR 702.151: Reconfigure [cost] — sorcery-speed attach/unattach; stops being a creature while attached. */
  reconfigure: z.literal(true).optional(),
  /** CR 602.5b: equip ability may be activated only once each turn (Shredder's Armor, Dark Knight's Greatsword). */
  activateOnlyOnceEachTurn: z.literal(true).optional(),
  /** CR 301.5c: can be attached only to a creature with power N or greater (O-Naginata). */
  hostMinPower: z.int().min(1).max(20).optional(),
  /** CR 301.5c: can be attached only to a creature with toughness N or greater (Gate Smasher). */
  hostMinToughness: z.int().min(1).max(20).optional(),
  /** CR 702.6a / CR 903.3: Equip commander {M} (Commander's Plate). */
  equipCommander: ManaCostSchema.optional(),
  modifications: z
    .array(AttachModificationSchema)
    .min(ATTACH_MODIFICATION_LIMITS.min)
    .max(ATTACH_MODIFICATION_LIMITS.max),
});

export type Attach = z.infer<typeof AttachSchema>;

/**
 * The equip clause the set generator may answer with: one modification, in the
 * field the model has always been shown.
 *
 * Deliberately not `AttachSchema`, and deliberately not derived from it. A
 * fixture key is `hash(system, prompt, schema)`, so the shape of this object is
 * a *recorded* fact: `packages/setgen/fixtures/llm/` holds eight request/response
 * pairs from the one real flagship set run whose schema carries this field by
 * name, and `recorded-set.test.ts` replays them. Renaming it to `modifications`
 * strands all eight, and getting them back is a live run.
 *
 * So the widening stops at the engine, and containment is left pointing the way
 * it has always pointed: the generator expresses *less* than the DSL. That is
 * the safe direction — a card the generator cannot reach is a card a designer
 * writes by hand, which is where `putCounters`, `sacrificeOther` and an optional
 * trigger already sit. The direction that fails is the other one, and nothing
 * here moves that way.
 *
 * `abilityFromModel` (`abilities.ts`) is the crossing, and its return type is
 * the compile-time proof that the crossing lands inside `Ability`.
 */
export const ModelAttachSchema = z.strictObject({
  modification: ModelAttachModificationSchema,
});

export type ModelAttach = z.infer<typeof ModelAttachSchema>;

/**
 * CR 603.3b's "you may": the trigger goes on the stack and its controller is
 * asked, as it resolves, whether to carry the effect out.
 *
 * Declining is a decision rather than a skip — the ability triggered, it was put
 * on the stack, both players had priority with it there, and the controller
 * answered. `packages/kernel/src/stack.ts` is where that answer is asked for and
 * `packages/kernel/src/legal.ts` is where it is enumerated as two options.
 *
 * `literal(true).optional()`, the spelling `TargetSpec.distinct` uses and for
 * the same reason: `optional: false` and an absent `optional` are the same
 * card, and one card must have one encoding or `canonicalJson` sees two shapes
 * where the design has one. It is also what keeps every ability written before
 * this field canonicalizing byte-identically after it, so no card fingerprint,
 * no recorded set and no pinned oracle text moved because the DSL learned a new
 * word.
 */
export const OptionalTriggerSchema = z
  .literal(true, {
    error:
      '"optional" is either set to true or left out; "false" is a second spelling of leaving it out, and one card must have one encoding',
  })
  .optional();

/**
 * The activated member's extra fields when a caller names none.
 *
 * Its *type* is what matters: `Record<string, never>` would spread into the
 * member as an index signature and widen every field on it, so the default is
 * the type of one empty object rather than a description of one.
 */
const NO_EXTRA_FIELDS = {};

/**
 * The three printed ability kinds, over a caller-chosen effect union.
 *
 * DSL v1 expresses three. The static ability is a continuous effect the CR 613
 * layer system already knows how to resolve
 * (`packages/kernel/src/continuous.ts`); the triggered ability is an object that
 * goes on the stack when its condition is met (CR 603,
 * `packages/kernel/src/triggers.ts`); the activated ability is the same kind of
 * stack object, put there by a player who paid for it (CR 602,
 * `packages/kernel/src/legal.ts` enumerates it and `reduce.ts` pays it). The
 * union is written with a hand-written `kind` literal per member, deliberately:
 * that is what gives `AbilityKindsCovered` (`exhaustive.ts`) teeth against
 * `ABILITY_KINDS`, and what makes the kernel's `assertNever` over
 * `Ability['kind']` fail to compile the moment the DSL grows a kind the engine
 * cannot run.
 *
 * Two unions are built from this, exactly as `effects.ts` builds two from one
 * list: `AbilitySchema` carries the full effect vocabulary, and a token's
 * ability list carries that vocabulary minus `createToken`.
 *
 * The activation cost is the second parameter for the same reason the effect
 * union is the first: the generator's ability union is built over a narrower
 * cost than a hand-written card's (`ModelActivationCostSchema`), and the
 * alternative was a second copy of the three-member union that would have to be
 * kept in step with this one by hand. The activated member's extra fields are
 * the third parameter for the same reason a third time: CR 702.6b's equip
 * clause belongs to the engine's union and to no other, and a shape spread in
 * by the caller is how a field can be absent rather than present and
 * unfillable. `abilities.ts` fills it; the generator's union and a token's
 * leave it empty.
 *
 * The fourth parameter is the triggered member's. It carries `optional`, and
 * may replace the ordinary one-effect floor when a hand-authored trigger has a
 * different validated payload, such as a retained stack-object counter clause.
 * Those fields are filled by the engine's union and, where applicable, by a
 * token's — a part in the flagship set is a token and Fuse is its printed
 * trigger — and left empty by the two the generator answers with, because a
 * field added to the schema the model is shown renames every recorded fixture keyed to it
 * (`packages/llm/src/schema.ts` hashes the answer schema). So an optional
 * trigger is expressible by hand and unreachable from the generator until a
 * setgen slice re-records, which is exactly where `putCounters` and a token's
 * abilities already sit. Nothing about *targeting* a trigger is gated that way:
 * the target spec was always on the effect, so the generator reaches targeted
 * triggers through `checkAbilities` alone, with no schema change at all.
 *
 * The fifth parameter is the static member's, added after the other four
 * rather than beside them so no positional call site silently swapped which
 * extras it was passing — `A`, `R` and this one share the identical structural
 * type, and TypeScript would not catch a call written before this parameter
 * existed suddenly binding its third argument to the wrong member. It exists
 * for `enabledWhile` (CR 611.2c's conditional continuous effect, "as long
 * as…"): the engine's union fills it and the generator's four leave it empty,
 * for the fixture-hash reason every other extra field here does.
 *
 * The sixth parameter is the static member's `modification` field itself,
 * and it defaults to `ModelStaticModificationSchema` rather than the full
 * `StaticModificationSchema` — the one parameter here whose *default* is the
 * narrow schema, because every model-facing caller (four of the five unions
 * built over this factory) wants the narrow one and none should have to name
 * it to get it. The two callers that need the full union with `definePt` —
 * `abilities.ts`'s `AbilitySchema` and `effects.ts`'s `TokenAbilitySchema`,
 * neither shown to a model — pass `StaticModificationSchema` explicitly.
 *
 * The seventh parameter is the trigger-condition schema. The engine and
 * tokens use the full tuple; model-facing unions pass their frozen subset so
 * adding a hand-authored condition does not silently widen a generated
 * fixture schema.
 */
export function abilitiesOver<
  T extends ZodType,
  C extends ZodType = typeof ActivationCostSchema,
  A extends Record<string, ZodType> = typeof NO_EXTRA_FIELDS,
  R extends Record<string, ZodType> = typeof NO_EXTRA_FIELDS,
  S extends Record<string, ZodType> = typeof NO_EXTRA_FIELDS,
  M extends ZodType = typeof ModelStaticModificationSchema,
  TCondition extends ZodType = typeof TriggerConditionSchema,
  TScope extends ZodType = typeof StaticScopeSchema,
>(
  effect: T,
  cost: C = ActivationCostSchema as unknown as C,
  activated: A = NO_EXTRA_FIELDS as A,
  triggered: R = NO_EXTRA_FIELDS as R,
  staticExtra: S = NO_EXTRA_FIELDS as S,
  staticModification: M = ModelStaticModificationSchema as unknown as M,
  triggerCondition: TCondition = TriggerConditionSchema as unknown as TCondition,
  staticScope: TScope = StaticScopeSchema as unknown as TScope,
) {
  return z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('static'),
      scope: staticScope,
      /**
       * Narrows the scope to one creature type, or `null` for all of it. A plain
       * string at the schema level for the reason `Card.subtypes` is one: a
       * malformed word surfaces as `INVALID_SUBTYPE` with a path a repair loop
       * can act on, not as an opaque parse failure. `checkAbilities` also holds
       * the rule that only the group scopes may carry one, because "this
       * permanent, if it is a Merfolk" narrows *which permanents the effect
       * reaches* rather than *whether it applies at all*, and a `self` scope is
       * exactly one permanent — there is nothing left to narrow.
       */
      subtype: z.string().nullable().default(null),
      modification: staticModification,
      // The caller's extra fields for this member, spread last for the reason
      // the activated and triggered members' are: `enabledWhile` belongs to the
      // engine's union and to neither union the generator answers with.
      ...staticExtra,
    }),
    z.strictObject({
      kind: z.literal('triggered'),
      condition: triggerCondition,
      /**
       * What the ability does when it resolves, in the same primitives a spell
       * uses, so `applyEffect` and `renderEffect` each stay one switch instead of
       * two. This is a per-ability resolution bound, independent of the three
       * abilities a hand-authored Card may carry. The caller may replace the
       * floor of one only when it also supplies a separately validated
       * resolution payload; the model-facing callers never do.
       *
       * These may target. CR 603.3d chooses a trigger's targets when the
       * ability is put on the stack, which is inside `settle`, so the kernel
       * stops there and asks: `packages/kernel/src/trigger-choice.ts` is the
       * question and `packages/kernel/src/reduce.ts` is the stop.
       * `checkAbilities` holds each effect to the same per-effect table a spell
       * obeys (`LEGAL_TARGETS`), which is the same rule an activated ability's
       * effects go through — the two kinds of ability differ in *when* the
       * choice is made, never in where an effect may point.
       */
      effects: z.array(effect).min(1).max(2),
      // The caller's extra fields for this member, spread last for the reason
      // the activated member's are: `optional` belongs to the engine's union
      // and a token's, and to neither union the generator answers with.
      ...triggered,
    }),
    z.strictObject({
      kind: z.literal('activated'),
      cost,
      /**
       * What the ability does when it resolves, in the same primitives a spell
       * uses. Two is the cap for the reason the trigger's list caps at two.
       *
       * These may target, and that is the whole difference from a trigger: CR
       * 601.2c chooses an activated ability's targets when the player activates
       * it, which is a decision the player is already making at a priority window
       * the kernel already stops at, so the targets ride along in the action the
       * way a cast's do. `checkAbilities` still holds each effect to the same
       * per-effect table a spell obeys (`LEGAL_TARGETS`), so no ability can aim
       * an effect somewhere the card type never could.
       *
       * The floor of one is what `abilities.ts` replaces when it builds the
       * engine's union, because an equip ability prints no effect at all: the
       * caller's shape is spread last, so a field it names wins.
       */
      effects: z.array(effect).min(1).max(2),
      // The caller's extra fields for this member, spread last so they can both
      // add and replace. `AbilitySchema` uses it for CR 702.6b's equip clause
      // and for the effect floor that clause needs; the model's union and a
      // token's pass nothing, which is what keeps the JSON schema `@mtg/setgen`
      // shows the model byte-identical to the one its fixtures were recorded
      // against — those keys hash the schema alongside the prompt.
      ...activated,
    }),
  ]);
}
