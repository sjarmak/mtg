/** Parameterized and engine-only keyword-ability records shared below Card. */
import { z } from 'zod';
import { ManaCostSchema } from './mana';
import { BasicLandTypeSchema, CardKindSchema, ColorSchema, GrantableKeywordSchema } from './vocabulary';

/** The bounded qualities Protection may name in the M11/M13 execution slice. */
export const ProtectionQualitySchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('color'), color: ColorSchema }),
  z.strictObject({ kind: z.literal('subtype'), subtype: z.string() }),
  z.strictObject({ kind: z.literal('cardType'), cardType: CardKindSchema }),
  z.strictObject({ kind: z.literal('chosenCreatureType') }),
  z.strictObject({ kind: z.literal('coloredSpells') }),
  z.strictObject({ kind: z.literal('multicolored') }),
  z.strictObject({ kind: z.literal('monocolored') }),
  z.strictObject({ kind: z.literal('colorless') }),
  z.strictObject({ kind: z.literal('everything') }),
]);

/**
 * Keyword abilities whose rules consequences are wider than layer-6's flat
 * evergreen vocabulary. They are engine-only card data: the set generator's
 * keyword and model answer schemas remain unchanged.
 */
export const KeywordAbilitySchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('defender') }),
  z.strictObject({ kind: z.literal('landwalk'), landType: BasicLandTypeSchema }),
  z.strictObject({ kind: z.literal('hexproof') }),
  z.strictObject({
    kind: z.literal('hexproofFrom'),
    color: z.union([ColorSchema, z.literal('eachColor')]),
    printedReminder: z.literal(true).optional(),
  }),
  z.strictObject({ kind: z.literal('indestructible') }),
  z.strictObject({ kind: z.literal('protection'), quality: ProtectionQualitySchema }),
  z.strictObject({ kind: z.literal('doubleStrike') }),
  z.strictObject({ kind: z.literal('shroud') }),
  z.strictObject({ kind: z.literal('flash') }),
  z.strictObject({ kind: z.literal('intimidate') }),
  z.strictObject({ kind: z.literal('fear') }),
  z.strictObject({ kind: z.literal('unleash') }),
  z.strictObject({ kind: z.literal('infect') }),
  z.strictObject({ kind: z.literal('changeling') }),
  z.strictObject({ kind: z.literal('cascade'), printedLast: z.literal(true).optional() }),
  z.strictObject({ kind: z.literal('artifactAffinity') }),
  z.strictObject({ kind: z.literal('livingWeapon') }),
  z.strictObject({ kind: z.literal('persist'), printedLast: z.literal(true).optional() }),
  z.strictObject({ kind: z.literal('undying'), printedLast: z.literal(true).optional() }),
  z.strictObject({
    kind: z.literal('suspend'),
    time: z.int().min(1).max(20),
    cost: ManaCostSchema,
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('evoke'),
    cost: ManaCostSchema,
    exileColor: ColorSchema.optional(),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('renown'),
    count: z.number().int().positive(),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('evolve'),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('annihilator'),
    count: z.number().int().positive(),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('dredge'),
    count: z.number().int().positive(),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('tribute'),
    count: z.number().int().positive(),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('haunt'),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('afflict'),
    count: z.number().int().positive(),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('crew'),
    power: z.number().int().min(0).max(20),
    alternativeLoyaltyRemoval: z.literal(true).optional(),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('morph'),
    cost: ManaCostSchema,
    /** CR 702.37b: Megamorph turns face up with a +1/+1 counter and prints as Megamorph. */
    megamorph: z.literal(true).optional(),
    /** CR 702.168a: Disguise casts face down as a 2/2 creature with ward {2} and prints as Disguise. */
    disguise: z.literal(true).optional(),
    /** CR 702.37a: non-mana morph cost revealing a card of this color in your hand. */
    revealColor: ColorSchema.optional(),
    /** CR 702.37a: non-mana morph cost discarding N cards (optionally matching a subtype). */
    discardCards: z.int().min(1).max(3).optional(),
    discardSubtype: z
      .string()
      .regex(/^[A-Z][A-Za-z-]*$/u)
      .optional(),
    /** CR 702.37a: non-mana morph cost sacrificing N permanents of a subtype. */
    sacrificeSubtype: z
      .strictObject({ subtype: z.string().regex(/^[A-Z][A-Za-z-]*$/u), count: z.int().min(1).max(3) })
      .optional(),
    /** CR 702.37a: non-mana morph cost returning N controlled permanents of a subtype to hand. */
    returnSubtypeToHand: z
      .strictObject({ subtype: z.string().regex(/^[A-Z][A-Za-z-]*$/u), count: z.int().min(1).max(3) })
      .optional(),
    /** CR 708.8 / CR 614.1c: counters placed as this permanent is turned face up. */
    asTurnedFaceUpCounters: z
      .strictObject({ counter: z.literal('plusOnePlusOne'), count: z.int().min(1).max(20) })
      .optional(),
    printedPronoun: z.literal('her').optional(),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('graft'),
    count: z.number().int().positive(),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('wither'),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('echo'),
    cost: ManaCostSchema,
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('vanishing'),
    count: z.number().int().min(1).max(20),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('ninjutsu'),
    cost: ManaCostSchema,
    subtype: z
      .string()
      .regex(/^[A-Z][a-z]+$/u)
      .optional(),
    printedAsActivatedAbility: z.literal(true).optional(),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /**
   * CR 702.21a: Ward [cost] — triggered ability countering an opponent's spell
   * or ability that targets this permanent unless its controller pays the cost.
   */
  z.strictObject({
    kind: z.literal('ward'),
    mana: ManaCostSchema.optional(),
    payLife: z.number().int().positive().max(20).optional(),
    discardCards: z.number().int().positive().max(5).optional(),
    sacrificePermanent: z
      .strictObject({
        kind: z.enum(['creature', 'permanent', 'nonlandPermanent', 'food']),
        count: z.int().min(1).max(3),
      })
      .optional(),
    printedReminder: z.literal(true).optional(),
    printedReminderNoun: z.literal('permanent').optional(),
    printedLast: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('champion'),
    filter: z.string().regex(/^(?:creature|[A-Z][A-Za-z-]*)$/u),
    printedReminder: z.literal(true).optional(),
    printedCreatureSelf: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('hideaway'),
    count: z.int().min(1).max(10),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.45a: Bushido N — whenever this creature blocks or becomes blocked, it gets +N/+N until end of turn. */
  z.strictObject({
    kind: z.literal('bushido'),
    count: z.int().min(1).max(20),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.164a: Toxic N — players dealt combat damage by this creature also get N poison counters. */
  z.strictObject({
    kind: z.literal('toxic'),
    count: z.int().min(1).max(20),
    printedReminder: z.literal(true).optional(),
    printedReminderExtended: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.46a: Soulshift N — when this creature dies, you may return target Spirit card with MV <= N from graveyard to hand. */
  z.strictObject({
    kind: z.literal('soulshift'),
    count: z.int().min(0).max(20),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.25a: Flanking — whenever a creature without flanking blocks this creature, the blocking creature gets -1/-1 until end of turn. */
  z.strictObject({
    kind: z.literal('flanking'),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.28a: Shadow — this creature can block or be blocked by only creatures with shadow. */
  z.strictObject({
    kind: z.literal('shadow'),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.31a: Horsemanship — this creature can't be blocked except by creatures with horsemanship. */
  z.strictObject({
    kind: z.literal('horsemanship'),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.118a: Skulk — this creature can't be blocked by creatures with greater power. */
  z.strictObject({
    kind: z.literal('skulk'),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.134a: Mentor — whenever this creature attacks, put a +1/+1 counter on target attacking creature with lesser power. */
  z.strictObject({
    kind: z.literal('mentor'),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.149a: Training — whenever this creature attacks with another creature with greater power, put a +1/+1 counter on this creature. */
  z.strictObject({
    kind: z.literal('training'),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.61a: Split second — as long as this spell is on the stack, players can't cast spells or activate non-mana abilities. */
  z.strictObject({
    kind: z.literal('splitSecond'),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.163a: For Mirrodin! — when this Equipment enters, create a 2/2 red Rebel creature token, then attach this to it. */
  z.strictObject({
    kind: z.literal('forMirrodin'),
    printedReminder: z.literal(true).optional(),
  }),
  /** Job select — when this Equipment enters, create a 1/1 colorless Hero creature token, then attach this to it. */
  z.strictObject({
    kind: z.literal('jobSelect'),
    printedReminder: z.literal(true).optional(),
  }),
  /** CR 702.145a: Daybound — front face of a daybound/nightbound transforming DFC. */
  z.strictObject({
    kind: z.literal('daybound'),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.145a: Nightbound — back face of a daybound/nightbound transforming DFC. */
  z.strictObject({
    kind: z.literal('nightbound'),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.131a: Ascend — if you control ten or more permanents, you get the city's blessing for the rest of the game. */
  z.strictObject({
    kind: z.literal('ascend'),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.135a: Afterlife N — when this creature dies, create N 1/1 white and black Spirit creature tokens with flying. */
  z.strictObject({
    kind: z.literal('afterlife'),
    count: z.int().min(1).max(10),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.116a: Myriad — whenever this creature attacks, create a tapped and attacking token copy for each other opponent, exiled at end of combat. */
  z.strictObject({
    kind: z.literal('myriad'),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.181a: Mobilize N — whenever this creature attacks, create N tapped and attacking 1/1 red Warrior creature tokens, sacrificed at next end step. */
  z.strictObject({
    kind: z.literal('mobilize'),
    count: z.int().min(1).max(10),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.175a: Offspring {cost} — optional additional cost; if paid, when this creature enters, create a 1/1 token copy of it. */
  z.strictObject({
    kind: z.literal('offspring'),
    cost: ManaCostSchema,
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.157a: Squad {cost} — repeatable optional additional cost; when this creature enters, create that many token copies of it. */
  z.strictObject({
    kind: z.literal('squad'),
    cost: ManaCostSchema,
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.124: Partner, Partner with [Name], and Partner—[Variant] (Friends forever, Character select, etc.). */
  z.strictObject({
    kind: z.literal('partner'),
    partnerWith: z.string().min(1).optional(),
    printedPartnerShortName: z.string().min(1).optional(),
    variant: z.string().min(1).optional(),
    printedReminder: z.literal(true).optional(),
    printedReminderThey: z.literal(true).optional(),
    printedBeforeCommander: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.24a: Cumulative upkeep [cost] — upkeep age-counter toll or sacrifice. */
  z.strictObject({
    kind: z.literal('cumulativeUpkeep'),
    cost: ManaCostSchema.optional(),
    eitherMana: z.tuple([ManaCostSchema, ManaCostSchema]).optional(),
    payLife: z.int().min(1).max(10).optional(),
    sacrificeCreature: z.literal(true).optional(),
    putMinusCounterOnSelf: z.literal(true).optional(),
    addMana: ManaCostSchema.optional(),
    drawCard: z.literal(true).optional(),
    opponentGainsLife: z.int().min(1).max(10).optional(),
    putPlusCounterOnOpponentCreature: z.literal(true).optional(),
    printedReminder: z.literal(true).optional(),
    printedReminderExplicitCost: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.82a: Devour N (or Devour [quality] N, or Devour X) — optional entry sacrifice for N * k +1/+1 counters. */
  z.strictObject({
    kind: z.literal('devour'),
    count: z.union([z.int().min(1).max(20), z.literal('X')]),
    quality: z.enum(['artifact', 'Food', 'land']).optional(),
    printedReminder: z.literal(true).optional(),
    printedReminderSelfCreature: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.110a: Exploit — when this creature enters, you may sacrifice a creature. */
  z.strictObject({
    kind: z.literal('exploit'),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.143a: Foretell [cost] — special action during your turn to pay {2} and exile face down; cast on a later turn for [cost]. */
  z.strictObject({
    kind: z.literal('foretell'),
    cost: ManaCostSchema,
    explicitZeroCost: z.literal(true).optional(),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.179a: Start your engines! — if you have no speed, it starts at 1; increases once per turn on opponent life loss up to max speed 4. */
  z.strictObject({
    kind: z.literal('startYourEngines'),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.147a: Decayed — this creature can't block; when it attacks, sacrifice it at end of combat. */
  z.strictObject({
    kind: z.literal('decayed'),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.35a: Madness [cost] — if discarded, exile instead and owner may cast for its madness cost. */
  z.strictObject({
    kind: z.literal('madness'),
    cost: ManaCostSchema,
    explicitZeroCost: z.literal(true).optional(),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.146a: Disturb [cost] — cast this transforming DFC from your graveyard transformed for its disturb cost. */
  z.strictObject({
    kind: z.literal('disturb'),
    cost: ManaCostSchema,
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.171a: Saddle N — tap any number of other creatures with total power N+ as a sorcery; Mount becomes saddled until EOT. */
  z.strictObject({
    kind: z.literal('saddle'),
    power: z.int().min(1).max(20),
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.109a: Dash [cost] — cast for dash cost; gains haste and returns to owner's hand at next end step. */
  z.strictObject({
    kind: z.literal('dash'),
    cost: ManaCostSchema,
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
  /** CR 702.140a: Mutate [cost] — cast over or under target non-Human creature you own. */
  z.strictObject({
    kind: z.literal('mutate'),
    cost: ManaCostSchema,
    printedReminder: z.literal(true).optional(),
    printedLast: z.literal(true).optional(),
  }),
]);

/** One ordered member of a bundled static keyword-ability grant. */
export const GrantedKeywordAbilitySchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('keyword'), keyword: GrantableKeywordSchema }),
  z.strictObject({ kind: z.literal('protection'), quality: ProtectionQualitySchema }),
  z.strictObject({ kind: z.literal('landwalk'), landType: BasicLandTypeSchema }),
  z.strictObject({ kind: z.literal('defender') }),
  z.strictObject({ kind: z.literal('ward'), mana: ManaCostSchema }),
]);

export type ProtectionQuality = z.infer<typeof ProtectionQualitySchema>;
export type KeywordAbility = z.infer<typeof KeywordAbilitySchema>;
