/**
 * Pareto 35B — General, CR-faithful DSL effect families for high-frequency
 * `token.create` patterns:
 *
 * 1. `createTokenGeneralized` — CR 111 token creation with dynamic counts
 *    (opponents' artifacts/enchantments, lands/creatures/subtypes controlled,
 *    counters on source, cards drawn, graveyard instants/sorceries, greatest P/T,
 *    excess damage, damage dealt to source, subtype died this turn, opponents
 *    with more lands, destroyed/returned counts, attached Equipment, triggering
 *    creature stats/counters, Treasure/Desert mana spent, Mounts/Vehicles entered,
 *    opponents count, graveyard creatures), predefined tokens (Treasure, Food,
 *    Clue, Blood, Map, Powerstone, Lander, Junk, Shard, Gold, Heartwood, Role),
 *    custom creature/artifact/enchantment/Vehicle tokens with quoted abilities,
 *    tapped / attacking / tapped-and-attacking states, conditional gates, and
 *    post-creation riders (haste, delayed sacrifice/exile, counters, draw,
 *    sacrifice self, team pump, bonus Finale tokens).
 * 2. `createTokenCopyGeneralized` — CR 707.2 token-copy creation (target, self,
 *    triggering permanent, for-each token/creature-token/entered-this-turn/nontoken
 *    you control, exiled-with-source) with nonlegendary/artifact/creature/P-T/
 *    color/subtype/keyword overrides, tapped-and-attacking, haste, delayed
 *    departure, and composite follow-ups (mill, draw, surveil, sacrifice).
 * 3. `tokenKeywordGeneralized` — CR keyword token actions (`investigate`,
 *    `incubate`, `populate`, `amass`, `mobilize`) with dynamic counts,
 *    conditional gates, and composite riders.
 */
import { z } from 'zod';
import { CounterKindSchema } from '../counters';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import {
  COLOR_WORDS,
  ColorSchema,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  GrantableKeywordSchema,
  KEYWORD_PRINT_NAMES,
  KeywordSchema,
  SUBTYPE_PATTERN,
} from '../vocabulary';
import { defineEffectKind } from './family';
import { ROLE_TOKEN_DISPLAY, ROLE_TOKEN_KINDS } from './pareto26c-tokens-mana';

const noParams = () => [];

function withArticle(noun: string): string {
  return /^[aeiou]/iu.test(noun) ? `an ${noun}` : `a ${noun}`;
}

function formatSigned(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

export const Pareto35bCountSchema = z.union([
  z.int().min(1).max(20),
  z.literal('chosenX'),
  z.literal('thatMany'),
  z.literal('sourcePower'),
  z.literal('sourceToughness'),
  z.literal('opponentsArtifactsAndEnchantments'),
  z.literal('landsYouControl'),
  z.literal('creaturesYouControl'),
  z.literal('artifactsYouControl'),
  z.literal('enchantmentsYouControl'),
  z.literal('subtypeYouControl'),
  z.literal('countersOnSource'),
  z.literal('cardsDrawnThisTurn'),
  z.literal('instantsSorceriesInYourGraveyard'),
  z.literal('greatestToughnessAmongYourCreatures'),
  z.literal('greatestPowerAmongYourCreatures'),
  z.literal('excessDamageDealt'),
  z.literal('damageDealtToSourceThisTurn'),
  z.literal('subtypeDiedThisTurn'),
  z.literal('opponentsWithMoreLands'),
  z.literal('nontokenCreaturesDestroyedThisWay'),
  z.literal('permanentsReturnedThisWay'),
  z.literal('equipmentAttachedToSource'),
  z.literal('triggeringCreaturePower'),
  z.literal('triggeringCreatureToughness'),
  z.literal('triggeringCreatureManaValue'),
  z.literal('triggeringCounters'),
  z.literal('manaFromTreasureSpent'),
  z.literal('manaFromDesertSpent'),
  z.literal('mountsOrVehiclesEnteredThisTurn'),
  z.literal('opponentsCount'),
  z.literal('creaturesInYourGraveyard'),
  z.literal('cluesYouControl'),
  z.literal('creatureCardsMilledThisWay'),
  z.literal('tokensCreatedThisTurn'),
  z.literal('creaturesWithDefenderYouControl'),
  z.literal('cardTypesInYourGraveyard'),
  z.literal('triggeringSpellManaValue'),
  z.literal('permanentCardsInYourGraveyard'),
  z.literal('subtypeCardsInYourGraveyard'),
  z.literal('nonartifactCreaturesDestroyedThisWay'),
  z.literal('opponentsAttackedThisTurn'),
]);

export type Pareto35bCount = z.infer<typeof Pareto35bCountSchema>;

export const Pareto35bConditionSchema = z.enum([
  'ifOpponentsLost3OrMoreLifeThisTurn',
  'ifControlPower4OrGreater',
  'ifThreeOrMoreArtifactsEnteredThisTurn',
  'ifDidNotCastSpellThisTurn',
  'ifAttackedThisTurn',
  'ifDescendedThisTurn',
  'ifTwoOrMoreTappedCreatures',
  'ifTwoOrMoreCreaturesInGraveyard',
  'ifThreshold',
  'ifTriggeringPower3OrGreater',
  'ifTriggeringWasAttacking',
  'ifTriggeringWasDealtDamageThisTurn',
  'ifTriggeringMv4OrLess',
  'ifControlledTargetPermanent',
  'ifControlAnotherSubtype',
  'ifAnotherSubtypeEnteredThisTurn',
  'ifControlSubtype',
  'ifDontControlSubtypeToken',
  'ifMoreLifeThanOpponent',
  'ifMonarch',
  'ifSpentColorMana',
  'ifDiscardedCardThisTurn',
  'ifDidNotPlayFromExileThisTurn',
  'ifPutCounterOnCreatureThisTurn',
  'ifExcessDamageDealt',
  'ifCastNoncreatureSpellThisTurn',
  'ifControlCommander',
  'ifControlSevenOrMoreLandsOrSubtype',
  'ifOpponentDidNotCastCreatureThisTurn',
  'ifSourceHadNoTimeCounters',
  'ifControlSixOrMoreLands',
  'ifControlColorPermanent',
  'ifTriggeringIsNotToken',
  'ifTheyDo',
  'ifBargained',
]);

export type Pareto35bCondition = z.infer<typeof Pareto35bConditionSchema>;

export const Pareto35bPredefinedTokenSchema = z.enum([
  'Treasure',
  'Food',
  'Clue',
  'Blood',
  'Map',
  'Powerstone',
  'Lander',
  'Junk',
  'Shard',
  'Gold',
  'Heartwood',
  'Role',
]);

export const Pareto35bQuotedAbilitySchema = z.enum([
  'cantBlock',
  'canBlockOnlyFlying',
  'cantBeBlocked',
  'diesPing1',
  'diesMinus1Minus1',
  'diesCreateTreasure',
  'sacAddC',
  'regenerateB',
  'tapTargetW',
  'landfallPump10',
  'noncreaturePingEachOpponent1',
  'pumpB11',
  'cdaArtifactsAndCreatures',
  'getsPlus1PerBear',
  'getsPlus1PerNamedInGraveyards',
  'doctorSpellsCost1Less',
  'equip2Plus1Plus2',
  'attacksCreateTreasure',
  'cdaCreaturesYouControl',
]);

export const Pareto35bTokenBodySchema = z.strictObject({
  power: z.union([z.int().min(0).max(20), z.literal('X'), z.literal('star')]),
  toughness: z.union([z.int().min(0).max(20), z.literal('X'), z.literal('star')]),
  colors: z.array(ColorSchema).max(5),
  subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3),
  keywords: z.array(KeywordSchema).max(4),
  extraKeywords: z
    .array(
      z.enum([
        'defender',
        'hexproof',
        'shroud',
        'prowess',
        'decayed',
        'changeling',
        'plainswalk',
        'islandwalk',
        'swampwalk',
        'mountainwalk',
        'forestwalk',
        'unblockable',
      ]),
    )
    .min(1)
    .max(3)
    .optional(),
  name: z.string().min(1).max(60).optional(),
  legendary: z.literal(true).optional(),
  artifact: z.literal(true).optional(),
  enchantment: z.literal(true).optional(),
  vehicleCrew: z.int().min(1).max(6).optional(),
  quotedAbility: Pareto35bQuotedAbilitySchema.optional(),
  tapped: z.literal(true).optional(),
  attacking: z.literal(true).optional(),
  tappedAndAttacking: z.literal(true).optional(),
});

export type Pareto35bTokenBody = z.infer<typeof Pareto35bTokenBodySchema>;

export const Pareto35bTokenSpecSchema = z.union([
  z.strictObject({
    kind: z.literal('predefined'),
    predefined: Pareto35bPredefinedTokenSchema,
    roleKind: z.enum(ROLE_TOKEN_KINDS).optional(),
    tapped: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('body'),
    body: Pareto35bTokenBodySchema,
  }),
]);

export type Pareto35bTokenSpec = z.infer<typeof Pareto35bTokenSpecSchema>;

export const Pareto35bDelayedDepartureSchema = z.enum([
  'sacrificeEndStep',
  'exileEndStep',
  'sacrificeEndCombat',
  'exileEndCombat',
]);

function renderColors(colors: readonly z.infer<typeof ColorSchema>[]): string {
  if (colors.length === 0) return 'colorless';
  if (colors.length === 5) return 'all colors';
  const words = colors.map((c) => COLOR_WORDS[c]);
  if (words.length === 1) return words[0]!;
  if (words.length === 2) return `${words[0]!} and ${words[1]!}`;
  return `${words.slice(0, -1).join(', ')}, and ${words[words.length - 1]!}`;
}

function renderQuotedAbility(ability: z.infer<typeof Pareto35bQuotedAbilitySchema>): string {
  switch (ability) {
    case 'cantBlock':
      return '"This token can\'t block."';
    case 'canBlockOnlyFlying':
      return '"This token can block only creatures with flying."';
    case 'cantBeBlocked':
      return '"This token can\'t be blocked."';
    case 'diesPing1':
      return '"When this token dies, it deals 1 damage to any target."';
    case 'diesMinus1Minus1':
      return '"When this token dies, target creature gets -1/-1 until end of turn."';
    case 'diesCreateTreasure':
      return '"When this token dies, create a Treasure token."';
    case 'sacAddC':
      return '"Sacrifice this token: Add {C}."';
    case 'regenerateB':
      return '"{B}: Regenerate this token."';
    case 'tapTargetW':
      return '"{W}, {T}: Tap target creature."';
    case 'landfallPump10':
      return '"Whenever a land you control enters, this token gets +1/+0 until end of turn."';
    case 'noncreaturePingEachOpponent1':
      return '"Whenever you cast a noncreature spell, this token deals 1 damage to each opponent."';
    case 'pumpB11':
      return '"{B}: This token gets +1/+1 until end of turn."';
    case 'cdaArtifactsAndCreatures':
      return '"This token\'s power and toughness are each equal to the number of artifacts and/or creatures you control."';
    case 'getsPlus1PerBear':
      return '"This creature gets +1/+1 for each Bear you control."';
    case 'getsPlus1PerNamedInGraveyards':
      return '"This token gets +1/+1 for each card with the same name in each graveyard."';
    case 'doctorSpellsCost1Less':
      return '"Doctor spells you cast cost {1} less to cast."';
    case 'equip2Plus1Plus2':
      return '"Equipped creature gets +1/+2." and equip {2}';
    case 'attacksCreateTreasure':
      return '"Whenever this token attacks, create a Treasure token."';
    case 'cdaCreaturesYouControl':
      return '"This token\'s power and toughness are each equal to the number of creatures you control."';
  }
}

function renderTokenSpec(spec: Pareto35bTokenSpec, plural: boolean): string {
  if (spec.kind === 'predefined') {
    const tappedPrefix = spec.tapped ? 'tapped ' : '';
    const base =
      spec.predefined === 'Role' && spec.roleKind !== undefined
        ? `${ROLE_TOKEN_DISPLAY[spec.roleKind]} Role`
        : spec.predefined;
    return `${tappedPrefix}${base} ${plural ? 'tokens' : 'token'}`;
  }
  const b = spec.body;
  const parts: string[] = [];
  if (b.tappedAndAttacking) parts.push('tapped and attacking');
  else if (b.tapped) parts.push('tapped');
  if (b.legendary) parts.push('legendary');
  const pt =
    b.power === 'star' && b.toughness === 'star' ? '*/*' : `${String(b.power)}/${String(b.toughness)}`;
  parts.push(pt);
  if (b.colors.length < 5) parts.push(renderColors(b.colors));
  parts.push(b.subtypes.join(' '));
  if (b.artifact) parts.push('artifact');
  if (b.enchantment) parts.push('enchantment');
  if (b.vehicleCrew !== undefined) {
    parts.push(`Vehicle ${plural ? 'tokens' : 'token'}`);
  } else {
    parts.push(`creature ${plural ? 'tokens' : 'token'}`);
  }
  let out = parts.join(' ');
  if (b.name !== undefined) out += ` named ${b.name}`;
  if (b.colors.length === 5) out += " that's all colors";
  const allKw = [
    ...b.keywords.map((k) => KEYWORD_PRINT_NAMES[k]),
    ...(b.extraKeywords ?? []).map((k) => (k === 'unblockable' ? "can't be blocked" : k)),
  ];
  const extras: string[] = [...allKw];
  if (b.vehicleCrew !== undefined) extras.push(`crew ${String(b.vehicleCrew)}`);
  if (b.quotedAbility !== undefined) extras.push(renderQuotedAbility(b.quotedAbility));
  if (extras.length > 0) {
    const joined =
      extras.length === 1
        ? extras[0]!
        : extras.length === 2
          ? `${extras[0]!} and ${extras[1]!}`
          : `${extras.slice(0, -1).join(', ')}, and ${extras[extras.length - 1]!}`;
    out += ` with ${joined}`;
  }
  if (b.attacking && !b.tappedAndAttacking) {
    out += plural ? ' that are attacking' : " that's attacking";
  }
  return out;
}

function renderConditionPrefix(
  cond: Pareto35bCondition,
  condSubtype: string | undefined,
  condColor: z.infer<typeof ColorSchema> | undefined,
): string {
  switch (cond) {
    case 'ifOpponentsLost3OrMoreLifeThisTurn':
      return 'If an opponent lost 3 or more life this turn, ';
    case 'ifControlPower4OrGreater':
      return 'If you control a creature with power 4 or greater, ';
    case 'ifThreeOrMoreArtifactsEnteredThisTurn':
      return 'If three or more artifacts entered the battlefield under your control this turn, ';
    case 'ifDidNotCastSpellThisTurn':
      return "If you didn't cast a spell this turn, ";
    case 'ifAttackedThisTurn':
      return 'If you attacked this turn, ';
    case 'ifDescendedThisTurn':
      return 'If you descended this turn, ';
    case 'ifTwoOrMoreTappedCreatures':
      return 'If you control two or more tapped creatures, ';
    case 'ifTwoOrMoreCreaturesInGraveyard':
      return 'If there are two or more creature cards in your graveyard, ';
    case 'ifThreshold':
      return 'If there are seven or more cards in your graveyard, ';
    case 'ifTriggeringPower3OrGreater':
      return 'If its power was 3 or greater, ';
    case 'ifTriggeringWasAttacking':
      return 'If it was attacking, ';
    case 'ifTriggeringWasDealtDamageThisTurn':
      return 'If it was dealt damage this turn, ';
    case 'ifTriggeringMv4OrLess':
      return 'If its mana value was 4 or less, ';
    case 'ifControlledTargetPermanent':
      return 'If you controlled that permanent, ';
    case 'ifControlAnotherSubtype':
      return `If you control another ${condSubtype ?? 'creature'}, `;
    case 'ifAnotherSubtypeEnteredThisTurn':
      return `If another ${condSubtype ?? 'creature'} entered the battlefield under your control this turn, `;
    case 'ifControlSubtype':
      return `If you control ${withArticle(condSubtype ?? 'creature')}, `;
    case 'ifDontControlSubtypeToken':
      return `If you don't control ${withArticle(condSubtype ?? 'creature')} token, `;
    case 'ifMoreLifeThanOpponent':
      return 'If you have more life than an opponent, ';
    case 'ifMonarch':
      return "If you're the monarch, ";
    case 'ifSpentColorMana':
      return `If {${condColor ?? 'W'}} was spent to cast this spell, `;
    case 'ifDiscardedCardThisTurn':
      return 'If you discarded a card this turn, ';
    case 'ifDidNotPlayFromExileThisTurn':
      return "If you didn't play a card from exile this turn, ";
    case 'ifPutCounterOnCreatureThisTurn':
      return 'If you put a counter on a creature this turn, ';
    case 'ifExcessDamageDealt':
      return 'If excess damage was dealt this way, ';
    case 'ifCastNoncreatureSpellThisTurn':
      return "If you've cast a noncreature spell this turn, ";
    case 'ifControlCommander':
      return 'If you control a commander, ';
    case 'ifControlSevenOrMoreLandsOrSubtype':
      return `If you control seven or more lands and/or ${condSubtype ?? 'Treefolk'}, `;
    case 'ifOpponentDidNotCastCreatureThisTurn':
      return "If that player didn't cast a creature spell this turn, ";
    case 'ifSourceHadNoTimeCounters':
      return 'If it had no time counters on it, ';
    case 'ifControlSixOrMoreLands':
      return 'If you control six or more lands, ';
    case 'ifControlColorPermanent':
      return `If you control a ${COLOR_WORDS[condColor ?? 'U']} permanent, `;
    case 'ifTriggeringIsNotToken':
      return "If it isn't a token, ";
    case 'ifTheyDo':
      return 'If they do, ';
    case 'ifBargained':
      return 'If it was bargained, ';
  }
}

function renderDynamicCountClause(
  count: Pareto35bCount,
  countSubtype: string | undefined,
  countCounter: string | undefined,
): string {
  if (typeof count === 'number') return '';
  switch (count) {
    case 'chosenX':
    case 'thatMany':
      return '';
    case 'sourcePower':
      return ", where X is this creature's power";
    case 'sourceToughness':
      return ", where X is this creature's toughness";
    case 'opponentsArtifactsAndEnchantments':
      return ', where X is the number of artifacts and enchantments your opponents control';
    case 'landsYouControl':
      return ', where X is the number of lands you control';
    case 'creaturesYouControl':
      return ', where X is the number of creatures you control';
    case 'artifactsYouControl':
      return ', where X is the number of artifacts you control';
    case 'enchantmentsYouControl':
      return ', where X is the number of enchantments you control';
    case 'subtypeYouControl':
      return `, where X is the number of ${countSubtype ?? 'creatures'} you control`;
    case 'countersOnSource':
      return `, where X is the number of ${countCounter ?? 'charge'} counters on this permanent`;
    case 'cardsDrawnThisTurn':
      return ", where X is the number of cards you've drawn this turn";
    case 'instantsSorceriesInYourGraveyard':
      return ', where X is the number of instant and sorcery cards in your graveyard';
    case 'greatestToughnessAmongYourCreatures':
      return ', where X is the greatest toughness among creatures you control';
    case 'greatestPowerAmongYourCreatures':
      return ', where X is the greatest power among creatures you control';
    case 'excessDamageDealt':
      return ', where X is the amount of excess damage dealt this way';
    case 'damageDealtToSourceThisTurn':
      return ', where X is the amount of damage dealt to it this turn';
    case 'subtypeDiedThisTurn':
      return `, where X is the number of ${countSubtype ?? 'creatures'} that died this turn`;
    case 'opponentsWithMoreLands':
      return ', where X is the number of opponents who control more lands than you';
    case 'nontokenCreaturesDestroyedThisWay':
      return ', where X is the number of nontoken creatures destroyed this way';
    case 'permanentsReturnedThisWay':
      return ", where X is the number of permanents returned to their owners' hands this way";
    case 'equipmentAttachedToSource':
      return ', where X is the number of Equipment attached to this creature';
    case 'triggeringCreaturePower':
      return ", where X is that creature's power";
    case 'triggeringCreatureToughness':
      return ", where X is that creature's toughness";
    case 'triggeringCreatureManaValue':
      return ", where X is that creature's mana value";
    case 'triggeringCounters':
      return ', where X is the number of counters it had on it';
    case 'manaFromTreasureSpent':
      return ', where X is the amount of mana from a Treasure spent to cast it';
    case 'manaFromDesertSpent':
      return ', where X is the amount of mana from a Desert spent to cast this spell';
    case 'mountsOrVehiclesEnteredThisTurn':
      return ', where X is the number of Mounts and/or Vehicles that entered under your control this turn';
    case 'opponentsCount':
      return ', where X is the number of opponents you have';
    case 'creaturesInYourGraveyard':
      return ', where X is the number of creature cards in your graveyard';
    case 'cluesYouControl':
      return ', where X is the number of Clues you control';
    case 'creatureCardsMilledThisWay':
      return ', where X is the number of creature cards milled this way';
    case 'tokensCreatedThisTurn':
      return ', where X is the number of tokens you created this turn';
    case 'creaturesWithDefenderYouControl':
      return ', where X is the number of creatures with defender you control';
    case 'cardTypesInYourGraveyard':
      return ', where X is the number of card types among cards in your graveyard';
    case 'triggeringSpellManaValue':
      return ', where X is the mana value of that spell';
    case 'permanentCardsInYourGraveyard':
      return ', where X is the number of permanent cards in your graveyard';
    case 'subtypeCardsInYourGraveyard':
      return `, where X is the number of ${countSubtype ?? 'creature'} cards in your graveyard`;
    case 'nonartifactCreaturesDestroyedThisWay':
      return ', where X is the number of nonartifact creatures destroyed this way';
    case 'opponentsAttackedThisTurn':
      return ', where X is the number of opponents you attacked this turn';
  }
}

function renderDeparture(dep: z.infer<typeof Pareto35bDelayedDepartureSchema>, plural: boolean): string {
  const pronoun = plural ? 'them' : 'it';
  switch (dep) {
    case 'sacrificeEndStep':
      return ` Sacrifice ${pronoun} at the beginning of the next end step.`;
    case 'exileEndStep':
      return ` Exile ${pronoun} at the beginning of the next end step.`;
    case 'sacrificeEndCombat':
      return ` Sacrifice ${pronoun} at end of combat.`;
    case 'exileEndCombat':
      return ` Exile ${pronoun} at end of combat.`;
  }
}

export const createTokenGeneralizedEffect = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('createTokenGeneralized'),
    token: Pareto35bTokenSpecSchema,
    count: Pareto35bCountSchema,
    countSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    countCounter: CounterKindSchema.optional(),
    dynamicPt: Pareto35bCountSchema.optional(),
    condition: Pareto35bConditionSchema.optional(),
    condSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    condColor: ColorSchema.optional(),
    optional: z.literal(true).optional(),
    recipient: z
      .enum(['controller', 'targetPlayer', 'targetOpponent', 'eachOpponent', 'defendingPlayer'])
      .optional(),
    tapped: z.literal(true).optional(),
    tappedAndAttacking: z.literal(true).optional(),
    putPlusOneCounters: Pareto35bCountSchema.optional(),
    grantHasteToTokens: z.literal(true).optional(),
    grantHasteToYourCreatures: z.literal(true).optional(),
    delayedDeparture: Pareto35bDelayedDepartureSchema.optional(),
    bonusTokenIfXAtLeast10: Pareto35bTokenSpecSchema.optional(),
    secondToken: Pareto35bTokenSpecSchema.optional(),
    alsoDrawCard: z.literal(true).optional(),
    alsoSacrificeSource: z.literal(true).optional(),
    alsoPumpYourCreatures: z
      .strictObject({
        power: z.int().min(-10).max(10),
        toughness: z.int().min(-10).max(10),
      })
      .optional(),
    alsoGainLifeEqualToArtifacts: z.literal(true).optional(),
    alsoGainLifeEqualToCreatures: z.literal(true).optional(),
    alsoPutPlusOneOnEachYourCreature: z.literal(true).optional(),
    alsoExileSelf: z.literal(true).optional(),
    alsoPutCounterOnTarget: CounterKindSchema.optional(),
    alsoPutPlusOneOnSource: z.literal(true).optional(),
    attachToTarget: z.literal(true).optional(),
    target: TargetSpecSchema.optional(),
    printedReminder: z.string().min(1).max(320).optional(),
  }),
  render: (e, ctx) => {
    const plural = typeof e.count === 'number' ? e.count > 1 : true;
    const countPrefix =
      e.count === 1
        ? withArticle(renderTokenSpec(e.token, false))
        : typeof e.count === 'number'
          ? `${numberWord(e.count)} ${renderTokenSpec(e.token, true)}`
          : e.count === 'thatMany'
            ? `that many ${renderTokenSpec(e.token, true)}`
            : `X ${renderTokenSpec(e.token, true)}`;
    const verb =
      e.recipient === 'eachOpponent'
        ? 'each opponent creates'
        : e.recipient === 'defendingPlayer'
          ? 'defending player creates'
          : e.recipient === 'targetPlayer' || e.recipient === 'targetOpponent'
            ? `${e.target !== undefined ? ctx.who(e.target) : 'target player'} creates`
            : e.optional
              ? 'you may create'
              : 'create';
    let clause = `${verb} ${countPrefix}`;
    if (e.secondToken !== undefined) {
      clause += ` and ${withArticle(renderTokenSpec(e.secondToken, false))}`;
    }
    if (e.attachToTarget && e.target !== undefined) {
      clause += ` attached to ${ctx.who(e.target)}`;
    }
    const whereClause = renderDynamicCountClause(e.dynamicPt ?? e.count, e.countSubtype, e.countCounter);
    if (whereClause.length > 0) clause += whereClause;
    const period = clause.endsWith('."') ? '' : '.';
    if (e.condition !== undefined) {
      const condPrefix = renderConditionPrefix(e.condition, e.condSubtype, e.condColor);
      clause = `${condPrefix}${clause}${period}`;
    } else {
      clause = `${clause[0]!.toUpperCase()}${clause.slice(1)}${period}`;
    }
    if (e.putPlusOneCounters !== undefined) {
      const n = typeof e.putPlusOneCounters === 'number' ? numberWord(e.putPlusOneCounters) : 'X';
      clause += ` Put ${n} +1/+1 counters on ${plural ? 'each of them' : 'it'}${renderDynamicCountClause(e.putPlusOneCounters, e.countSubtype, e.countCounter)}.`;
    }
    if (e.grantHasteToTokens) {
      clause += plural ? ' They gain haste until end of turn.' : ' It gains haste until end of turn.';
    }
    if (e.grantHasteToYourCreatures) {
      clause += ' Creatures you control gain haste until end of turn.';
    }
    if (e.delayedDeparture !== undefined) {
      clause += renderDeparture(e.delayedDeparture, plural);
    }
    if (e.bonusTokenIfXAtLeast10 !== undefined) {
      clause += ` If X is 10 or more, also create X ${renderTokenSpec(e.bonusTokenIfXAtLeast10, true)}.`;
    }
    if (e.alsoDrawCard) clause += ' Draw a card.';
    if (e.alsoSacrificeSource) clause += ` Sacrifice ${ctx.cardName}.`;
    if (e.alsoPumpYourCreatures !== undefined) {
      clause += ` Creatures you control get ${formatSigned(e.alsoPumpYourCreatures.power)}/${formatSigned(e.alsoPumpYourCreatures.toughness)} until end of turn.`;
    }
    if (e.alsoGainLifeEqualToArtifacts) {
      clause += ' You gain life equal to the number of artifacts you control.';
    }
    if (e.alsoGainLifeEqualToCreatures) {
      clause += ' You gain 1 life for each creature you control.';
    }
    if (e.alsoPutPlusOneOnEachYourCreature) {
      clause += ' Put a +1/+1 counter on each creature you control.';
    }
    if (e.alsoExileSelf) clause += ` Exile ${ctx.cardName}.`;
    if (e.alsoPutCounterOnTarget !== undefined && e.target !== undefined) {
      clause += ` Put a ${e.alsoPutCounterOnTarget} counter on ${ctx.who(e.target)}.`;
    }
    if (e.alsoPutPlusOneOnSource) {
      clause += ` Put a +1/+1 counter on ${ctx.cardName}.`;
    }
    if (e.printedReminder !== undefined) {
      clause += ` ${e.printedReminder}`;
    }
    return clause;
  },
  rules: {
    generatableTargets: [],
    handAuthoredTargets: [
      'targetCreature',
      'targetCreatureYouControl',
      'targetCreatureOpponentControls',
      'targetPermanent',
      'targetPlayer',
      'targetOpponent',
      'anyTarget',
    ],
    checkParams: noParams,
  },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
});

export const createTokenCopyGeneralizedEffect = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('createTokenCopyGeneralized'),
    source: z.enum([
      'target',
      'self',
      'triggeringPermanent',
      'forEachTokenYouControl',
      'forEachCreatureTokenYouControl',
      'forEachCreatureTokenEnteredThisTurn',
      'forEachNontokenCreatureYouControl',
      'exiledWithSource',
    ]),
    count: z.union([z.int().min(1).max(20), z.literal('chosenX')]),
    optional: z.literal(true).optional(),
    condition: Pareto35bConditionSchema.optional(),
    condSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    condColor: ColorSchema.optional(),
    notLegendary: z.literal(true).optional(),
    alsoArtifact: z.literal(true).optional(),
    alsoCreature: z.literal(true).optional(),
    overridePt: z
      .strictObject({
        power: z.int().min(0).max(20),
        toughness: z.int().min(0).max(20),
      })
      .optional(),
    overrideColors: z.array(ColorSchema).max(5).optional(),
    overrideSubtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3).optional(),
    overrideKeywords: z.array(KeywordSchema).min(1).max(4).optional(),
    tapped: z.literal(true).optional(),
    tappedAndAttacking: z.literal(true).optional(),
    gainHaste: z.literal(true).optional(),
    delayedDeparture: Pareto35bDelayedDepartureSchema.optional(),
    alsoMill: z.int().min(1).max(10).optional(),
    alsoDraw: z.int().min(1).max(10).optional(),
    alsoSurveil: z.int().min(1).max(10).optional(),
    alsoSacrificeArtifactOrCreature: z.literal(true).optional(),
    target: TargetSpecSchema.optional(),
  }),
  render: (e, ctx) => {
    const plural = e.count === 'chosenX' || e.count > 1;
    const countText =
      e.count === 1
        ? e.tappedAndAttacking
          ? 'a tapped and attacking token'
          : e.tapped
            ? 'a tapped token'
            : 'a token'
        : `${e.count === 'chosenX' ? 'X' : numberWord(e.count)}${e.tappedAndAttacking ? ' tapped and attacking' : e.tapped ? ' tapped' : ''} tokens`;
    const copyPhrase = plural ? `${countText} that are copies` : `${countText} that's a copy`;
    let prefix = '';
    let subject = 'it';
    switch (e.source) {
      case 'target':
        subject = e.target !== undefined ? ctx.who(e.target) : 'target permanent';
        break;
      case 'self':
        subject = ctx.cardName;
        break;
      case 'triggeringPermanent':
        subject = 'that permanent';
        break;
      case 'forEachTokenYouControl':
        prefix = 'For each token you control, ';
        subject = 'that permanent';
        break;
      case 'forEachCreatureTokenYouControl':
        prefix = 'For each creature token you control, ';
        subject = 'that creature';
        break;
      case 'forEachCreatureTokenEnteredThisTurn':
        prefix = 'For each creature token you control that entered this turn, ';
        subject = 'that token';
        break;
      case 'forEachNontokenCreatureYouControl':
        prefix = 'For each nontoken creature you control, ';
        subject = 'that creature';
        break;
      case 'exiledWithSource':
        subject = `the exiled card`;
        break;
    }
    const verb = e.optional ? 'you may create' : 'create';
    let clause = `${prefix}${verb} ${copyPhrase} of ${subject}`;
    const exceptions: string[] = [];
    if (e.notLegendary) exceptions.push("it isn't legendary");
    if (e.overridePt !== undefined) {
      const colorText = e.overrideColors !== undefined ? `${renderColors(e.overrideColors)} ` : '';
      const subText = e.overrideSubtypes !== undefined ? `${e.overrideSubtypes.join(' ')} ` : '';
      exceptions.push(
        `it's a ${String(e.overridePt.power)}/${String(e.overridePt.toughness)} ${colorText}${subText}creature${e.alsoArtifact ? ' artifact' : ''}`,
      );
    } else if (e.alsoArtifact) {
      exceptions.push("it's an artifact in addition to its other types");
    }
    if (e.overrideKeywords !== undefined && e.overrideKeywords.length > 0) {
      exceptions.push(`it has ${e.overrideKeywords.map((k) => KEYWORD_PRINT_NAMES[k]).join(' and ')}`);
    }
    if (exceptions.length > 0) {
      clause += `, except ${exceptions.join(' and ')}`;
    }
    if (e.condition !== undefined) {
      clause = `${renderConditionPrefix(e.condition, e.condSubtype, e.condColor)}${clause}.`;
    } else {
      clause = `${clause[0]!.toUpperCase()}${clause.slice(1)}.`;
    }
    if (e.alsoSurveil !== undefined) clause = `Surveil ${String(e.alsoSurveil)}. ${clause}`;
    if (e.gainHaste) clause += plural ? ' They gain haste.' : ' It gains haste.';
    if (e.delayedDeparture !== undefined) clause += renderDeparture(e.delayedDeparture, plural);
    if (e.alsoMill !== undefined) clause += ` Mill ${numberWord(e.alsoMill)} cards.`;
    if (e.alsoDraw !== undefined)
      clause += ` Draw ${numberWord(e.alsoDraw)} ${e.alsoDraw === 1 ? 'card' : 'cards'}.`;
    if (e.alsoSacrificeArtifactOrCreature) clause += ' Sacrifice an artifact or creature.';
    return clause;
  },
  rules: {
    generatableTargets: [],
    handAuthoredTargets: [
      'targetPermanent',
      'targetPermanentYouControl',
      'targetCreature',
      'targetCreatureYouControl',
      'targetArtifactYouControl',
      'targetCardInYourGraveyard',
    ],
    checkParams: noParams,
  },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
});

export const tokenKeywordGeneralizedEffect = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('tokenKeywordGeneralized'),
    action: z.enum(['investigate', 'incubate', 'populate', 'amass', 'mobilize']),
    count: Pareto35bCountSchema,
    amassSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    condition: Pareto35bConditionSchema.optional(),
    condSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    condColor: ColorSchema.optional(),
    alsoGrantSubtypeKeywords: z
      .strictObject({
        subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3),
        keywords: z.array(GrantableKeywordSchema).min(1).max(3),
      })
      .optional(),
    thenCreateElementalWithClueCounters: z.literal(true).optional(),
    printedReminder: z.string().min(1).max(320).optional(),
  }),
  render: (e) => {
    const countLabel = typeof e.count === 'number' ? String(e.count) : 'X';
    let core: string;
    switch (e.action) {
      case 'investigate':
        core = e.count === 1 ? 'investigate' : `investigate ${countLabel} times`;
        break;
      case 'incubate':
        core = `incubate ${countLabel}`;
        break;
      case 'populate':
        core = e.count === 1 ? 'populate' : `populate ${countLabel} times`;
        break;
      case 'amass':
        core = `amass ${e.amassSubtype ?? 'Orcs'} ${countLabel}`;
        break;
      case 'mobilize':
        core = `mobilize ${countLabel}`;
        break;
    }
    const whereClause = renderDynamicCountClause(e.count, undefined, undefined);
    if (whereClause.length > 0) core += whereClause;
    let out =
      e.condition !== undefined
        ? `${renderConditionPrefix(e.condition, e.condSubtype, e.condColor)}${core}.`
        : `${core[0]!.toUpperCase()}${core.slice(1)}.`;
    if (e.alsoGrantSubtypeKeywords !== undefined) {
      out += ` ${e.alsoGrantSubtypeKeywords.subtypes.join(' and ')} you control gain ${e.alsoGrantSubtypeKeywords.keywords.map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k]).join(' and ')} until end of turn.`;
    }
    if (e.thenCreateElementalWithClueCounters) {
      out +=
        ' Create a 0/0 blue Elemental creature token. Put +1/+1 counters on that token equal to the number of Clues you control.';
    }
    if (e.printedReminder !== undefined) out += ` ${e.printedReminder}`;
    return out;
  },
  rules: {
    generatableTargets: [],
    checkParams: noParams,
  },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
});

export const pareto35bTokenCreateFamily = [
  createTokenGeneralizedEffect,
  createTokenCopyGeneralizedEffect,
  tokenKeywordGeneralizedEffect,
] as const;
