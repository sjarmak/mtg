/**
 * Pareto 36B — Pure, universal CR-faithful DSL effect families for high-frequency
 * single-blocker `token.create` patterns:
 *
 * 1. `tokenCreateCompound` — CR 111 + CR 603.12 + CR 608.2c generalized token
 *    creation supporting optional trigger/spell costs (mana, life, sacrifice,
 *    discard, exile, counter removal, blight, exert), pre-actions (draw, loot,
 *    scry, surveil, counters, life, experience, energy, graveyard exile, damage,
 *    bounce, untap, destroy, pump, initiative, die roll), conditional gates
 *    (Morbid, Delirium, Threshold, Monarch, City's Blessing, commander, MV/P/T
 *    thresholds, excess damage, exile/destroy results, treasure/desert mana),
 *    dynamic counts, predefined/custom/Equipment/Land/Vehicle tokens with CR
 *    quoted abilities, alternate conditional counts, extra tokens, fallback
 *    tokens, counter placement, haste, delayed departure, and post-actions.
 * 2. `tokenCopyCompound` — CR 707.2 + CR 603.12 generalized token-copy creation
 *    with optional trigger/spell payment, pre-actions, conditions, target/self/
 *    triggering/exiled/for-each copy sources, CR 707.9 copy exceptions
 *    (nonlegendary, P/T, color, subtype, artifact/creature additions, name,
 *    keywords, toxic 1, quoted abilities, half counters), tapped-and-attacking,
 *    delayed next-end-step creation, haste, delayed departure, and riders.
 * 3. `tokenKeywordAction` — CR 701/702 keyword token actions (`investigate`,
 *    `incubate`, `populate`, `amass`, `endure`, `mobilize`) with dynamic counts,
 *    conditions, optional costs, pre-actions, and recipients.
 * 4. `grantTempTokenTriggerOrKeyword` — CR 613.6 + CR 603.7 temporary grants and
 *    delayed triggers/shields that create tokens (dies-return-and-create-token,
 *    combat-damage-create-Treasure, grant myriad, damaged-creature-dies token,
 *    until-EOT controlled-nontoken-dies / subtype-attacks / opponent-enters-copy,
 *    and next-draw token replacement shield).
 */
import { z } from 'zod';
import { CounterKindSchema } from '../counters';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import { COLOR_WORDS, ColorSchema, KEYWORD_PRINT_NAMES, KeywordSchema, SUBTYPE_PATTERN } from '../vocabulary';
import { defineEffectKind } from './family';
import { ROLE_TOKEN_DISPLAY, ROLE_TOKEN_KINDS } from './pareto26c-tokens-mana';

const noParams = () => [];

function withArticle(noun: string): string {
  return /^[aeiou]/iu.test(noun) ? `an ${noun}` : `a ${noun}`;
}

function formatSigned(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

function cap(s: string): string {
  return s.length === 0 ? s : `${s[0]!.toUpperCase()}${s.slice(1)}`;
}

function renderColors(colors: readonly z.infer<typeof ColorSchema>[]): string {
  if (colors.length === 0) return 'colorless';
  if (colors.length === 5) return 'all colors';
  const words = colors.map((c) => COLOR_WORDS[c]);
  if (words.length === 1) return words[0]!;
  if (words.length === 2) return `${words[0]!} and ${words[1]!}`;
  return `${words.slice(0, -1).join(', ')}, and ${words[words.length - 1]!}`;
}

export const Pareto36bOptionalCostSchema = z.enum([
  'payMana',
  'payLife',
  'payXLife',
  'sacrificeAnotherCreature',
  'sacrificeCreature',
  'sacrificeNoncreatureArtifact',
  'sacrificeArtifact',
  'sacrificeLand',
  'sacrificeSelf',
  'sacrificeSubtype',
  'sacrificeAnotherCreatureOrArtifact',
  'discardCard',
  'discardLandCard',
  'discardCreatureCard',
  'exileTriggeringCard',
  'exileTargetGraveyardCard',
  'exileGraveyardEnchantment',
  'payManaAndSacrificeArtifact',
  'payManaAndSacrificeAttachedAura',
  'payManaAndExileTriggering',
  'payLifeAndExileTriggering',
  'removeCounterFromControlledPermanent',
  'removePlusOneFromSelf',
  'blight',
  'exertSelf',
]);

export type Pareto36bOptionalCost = z.infer<typeof Pareto36bOptionalCostSchema>;

export const Pareto36bConditionSchema = z.enum([
  'ifCreatureDiedThisTurn',
  'ifCreatureEnteredUnderYourControlThisTurn',
  'ifOpponentLostLifeThisTurn',
  'ifDelirium',
  'ifThreshold',
  'ifMonarch',
  'ifCitysBlessing',
  'ifControlCommander',
  'ifControlArtifactMv4OrGreater',
  'ifControlNoDecayedCreatures',
  'ifControlNoSubtype',
  'ifControlFiveOrMoreSubtype',
  'ifControlSixOrMoreLands',
  'ifControlSubtype',
  'ifTriggeringWasCreature',
  'ifTriggeringWasEnchanted',
  'ifTriggeringWasEquipped',
  'ifTriggeringWasEnchantedOrEquipped',
  'ifTriggeringPower4OrGreater',
  'ifTriggeringMv2OrLess',
  'ifTriggeringMv5OrGreater',
  'ifTriggeringAllColors',
  'ifTriggeringNotToken',
  'ifExcessDamageDealt',
  'ifArtifactDestroyed',
  'ifCreatureCardExiled',
  'ifLandCardExiled',
  'ifManaFromTreasureSpent',
  'ifManaFromDesertSpent',
  'ifSpent5OrMoreMana',
  'ifSpent4OrMoreMana',
  'ifYouLost2OrMoreLifeThisTurn',
  'ifYouCastIt',
  'ifControlAttackingModifiedCreature',
  'ifTotalPower8OrGreater',
  'ifControlMoreCreaturesThanOpponent',
  'ifSelfUntapped',
  'ifDiscardedCreatureCard',
  'ifSecondTimeThisTurn',
  'ifAttacking',
  'ifSacrificedToughness4OrGreater',
  'ifControlPrimeLandsAndLandEntered',
  'ifTriggeringEnteredFromGraveyard',
  'ifKicked',
  'ifTargetsSingleControlled',
  'ifTargetsOtherControlledPermanent',
  'ifSaddled',
  'ifHadTwoOrMorePlusOneCounters',
  'ifSevenOrMoreLandsInGraveyard',
  'ifNoCountersOnSource',
]);

export type Pareto36bCondition = z.infer<typeof Pareto36bConditionSchema>;

export const Pareto36bCountSchema = z.union([
  z.int().min(1).max(20),
  z.literal('chosenX'),
  z.literal('thatMany'),
  z.literal('tokensYouControl'),
  z.literal('artifactTokensYouControl'),
  z.literal('cardsInYourHand'),
  z.literal('noncreatureNonlandCardsInYourGraveyard'),
  z.literal('creaturesInYourGraveyard'),
  z.literal('instantsSorceriesInYourGraveyard'),
  z.literal('countersOnSource'),
  z.literal('experienceCountersYouHave'),
  z.literal('opponentsCount'),
  z.literal('playersBeingAttacked'),
  z.literal('cardsDiscardedThisTurn'),
  z.literal('cardTypesDiscardedThisWay'),
  z.literal('cardsExiledThisWay'),
  z.literal('twiceCardsExiledThisWay'),
  z.literal('sacrificedCreaturePower'),
  z.literal('creaturesSacrificedThisWay'),
  z.literal('creaturesYouControl'),
  z.literal('otherCreaturesYouControl'),
  z.literal('landsYouControl'),
  z.literal('artifactsYouControl'),
  z.literal('enchantmentsYouControl'),
  z.literal('subtypeYouControl'),
  z.literal('faceDownCreaturesYouControl'),
  z.literal('nontokenCreaturesYouControlledDiedThisTurn'),
  z.literal('tappedArtifactsAndCreaturesYouControl'),
  z.literal('vehiclesPlusEquipmentYouControl'),
  z.literal('mountsOrVehiclesEnteredThisTurn'),
  z.literal('damageDealtToYou'),
  z.literal('damageDealtToSource'),
  z.literal('excessDamageDealt'),
  z.literal('triggeringManaValue'),
  z.literal('triggeringPower'),
  z.literal('triggeringToughness'),
  z.literal('manaFromTreasureSpent'),
  z.literal('manaFromDesertSpent'),
  z.literal('equipmentAttachedToSource'),
  z.literal('dieResult'),
  z.literal('opponentsWithMoreCardsInHand'),
  z.literal('opponentsWithMoreLands'),
  z.literal('opponentsControlledReturnedThisWay'),
  z.literal('differentlyNamedCreatureTokensYouControl'),
  z.literal('instantSorceryCastThisTurnPlusOne'),
  z.literal('exiledCardsPower'),
  z.literal('eachOtherOpponent'),
  z.literal('devotion'),
  z.literal('sourcePower'),
  z.literal('nontokenCreaturesYouControl'),
  z.literal('nontokenCreaturesPutIntoYourGyFromBfThisTurn'),
  z.literal('manaSpentToCastThatSpell'),
  z.literal('permanentsYouPutCounterOnThisTurn'),
  z.literal('opponentsDealtDamage'),
]);

export type Pareto36bCount = z.infer<typeof Pareto36bCountSchema>;

export const Pareto36bPredefinedTokenSchema = z.enum([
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
  'ForestLand',
]);

export const Pareto36bQuotedAbilitySchema = z.enum([
  'cantBlock',
  'canBlockOnlyFlying',
  'cantBeBlocked',
  'cantBlockOrBeBlockedByNonSpirit',
  'crewsAsPowerPlus2',
  'saddlesAndCrewsAsPowerPlus2',
  'diesCreateFood',
  'diesCreateTreasure',
  'diesPing1',
  'diesMinus1Minus1',
  'diesDrawAndCreateVampireDemon',
  'sacAddC',
  'tapAddAnyColor',
  'tapSacAddAnyColor',
  'regenerateB',
  'pumpB11',
  'landfallPump10',
  'instantSorceryPing1',
  'noncreaturePingEachOpponent1',
  'combatDamageCreateTreasure',
  'combatDamageCreateThatManyTreasures',
  'getsPlus1PerConstruct',
  'rekindleUpkeepReturnNamed',
  'equipPlus1Plus0Equip2',
  'equipRockPing2Equip1',
  'counterNoncreatureUnlessPay1',
]);

export type Pareto36bQuotedAbility = z.infer<typeof Pareto36bQuotedAbilitySchema>;

export const Pareto36bExtraKeywordSchema = z.enum([
  'defender',
  'hexproof',
  'shroud',
  'prowess',
  'decayed',
  'changeling',
  'indestructible',
  'toxic1',
  'devour2',
  'unblockable',
  'plainswalk',
  'islandwalk',
  'swampwalk',
  'mountainwalk',
  'forestwalk',
]);

export const Pareto36bTokenBodySchema = z.strictObject({
  power: z.union([z.int().min(0).max(20), z.literal('X'), z.literal('star')]).optional(),
  toughness: z.union([z.int().min(0).max(20), z.literal('X'), z.literal('star')]).optional(),
  colors: z.array(ColorSchema).max(5),
  subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3),
  keywords: z.array(KeywordSchema).max(6),
  extraKeywords: z.array(Pareto36bExtraKeywordSchema).min(1).max(3).optional(),
  name: z.string().min(1).max(60).optional(),
  legendary: z.literal(true).optional(),
  artifact: z.literal(true).optional(),
  enchantment: z.literal(true).optional(),
  creature: z.literal(true).optional(),
  equipment: z.literal(true).optional(),
  vehicleCrew: z.int().min(1).max(6).optional(),
  quotedAbility: Pareto36bQuotedAbilitySchema.optional(),
  tapped: z.literal(true).optional(),
  attacking: z.literal(true).optional(),
  tappedAndAttacking: z.literal(true).optional(),
});

export type Pareto36bTokenBody = z.infer<typeof Pareto36bTokenBodySchema>;

export const Pareto36bTokenSpecSchema = z.union([
  z.strictObject({
    kind: z.literal('predefined'),
    predefined: Pareto36bPredefinedTokenSchema,
    roleKind: z.enum(ROLE_TOKEN_KINDS).optional(),
    tapped: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('body'),
    body: Pareto36bTokenBodySchema,
  }),
]);

export type Pareto36bTokenSpec = z.infer<typeof Pareto36bTokenSpecSchema>;

export const Pareto36bDelayedDepartureSchema = z.enum([
  'sacrificeEndStep',
  'exileEndStep',
  'sacrificeEndCombat',
  'exileEndCombat',
]);

export const Pareto36bPreActionSchema = z.enum([
  'draw1',
  'draw2',
  'drawX',
  'draw2Discard1',
  'drawXDiscardX',
  'scry1',
  'scry2',
  'surveil1',
  'putPlusOneOnSelf',
  'putTwoPlusOneOnSelf',
  'gainLifeX',
  'loseLife1',
  'getExperienceCounter',
  'getEnergy2',
  'exileTargetGraveyardCard',
  'exileTargetGraveyardCreature',
  'exileTargetGraveyardCreatureWithCounter',
  'exileAllGraveyardCreatures',
  'exileTargetPlayerGraveyard',
  'dealXDamageAnyTarget',
  'dealXDamageEachCreature',
  'dealTwiceXDamageTargetCreature',
  'returnTargetCreatureMvX',
  'untapTargetCreature',
  'destroyTargetArtifact',
  'destroyTargetArtifactOrEnchantment',
  'destroyTargetPermanentOpponentControls',
  'destroyTriggeringCreature',
  'pumpSelf11UntilEot',
  'pumpTargetMinus30UntilEot',
  'takeInitiative',
  'rollD4',
  'rollD6',
  'doubleCountersOnTriggering',
  'gainControlUntapHaste',
]);

export type Pareto36bPreAction = z.infer<typeof Pareto36bPreActionSchema>;

export const Pareto36bPostActionSchema = z.enum([
  'scry1',
  'draw1',
  'drawPerDifferentlyNamedToken',
  'eachOpponentMills2',
  'pumpSubtype20If5',
  'destroyAllOtherCreaturesIfX5',
  'destroyAllNoncreatureNonlandsIfX6',
  'pumpSelfX0PerArtifacts',
  'tokensIndestructibleAndGainLife',
  'exileSelf',
  'sacrificeSelf',
  'putCounterOnControlledCreature',
  'getEnergy2',
  'rollD6',
  'gainLife3Else',
  'drawCardIfOpponentCreated',
  'investigate',
  'createForEachOpponentWhoDid',
]);

export type Pareto36bPostAction = z.infer<typeof Pareto36bPostActionSchema>;

function renderQuotedAbility(ability: Pareto36bQuotedAbility): string {
  switch (ability) {
    case 'cantBlock':
      return '"This token can\'t block."';
    case 'canBlockOnlyFlying':
      return '"This token can block only creatures with flying."';
    case 'cantBeBlocked':
      return '"This token can\'t be blocked."';
    case 'cantBlockOrBeBlockedByNonSpirit':
      return '"This token can\'t block or be blocked by non-Spirit creatures."';
    case 'crewsAsPowerPlus2':
      return '"This token crews Vehicles as though its power were 2 greater."';
    case 'saddlesAndCrewsAsPowerPlus2':
      return '"This token saddles Mounts and crews Vehicles as though its power were 2 greater."';
    case 'diesCreateFood':
      return '"When this token dies, create a Food token."';
    case 'diesCreateTreasure':
      return '"When this token dies, create a Treasure token."';
    case 'diesPing1':
      return '"When this token dies, it deals 1 damage to any target."';
    case 'diesMinus1Minus1':
      return '"When this token dies, target creature gets -1/-1 until end of turn."';
    case 'diesDrawAndCreateVampireDemon':
      return '"When this token dies, draw a card and create a tapped 4/3 white and black Vampire Demon creature token with flying."';
    case 'sacAddC':
      return '"Sacrifice this token: Add {C}."';
    case 'tapAddAnyColor':
      return '"{T}: Add one mana of any color."';
    case 'tapSacAddAnyColor':
      return '"{T}, Sacrifice this token: Add one mana of any color."';
    case 'regenerateB':
      return '"{B}: Regenerate this token."';
    case 'pumpB11':
      return '"{B}: This token gets +1/+1 until end of turn."';
    case 'landfallPump10':
      return '"Whenever a land you control enters, this token gets +1/+0 until end of turn."';
    case 'instantSorceryPing1':
      return '"Whenever you cast an instant or sorcery spell, this token deals 1 damage to any target."';
    case 'noncreaturePingEachOpponent1':
      return '"Whenever you cast a noncreature spell, this token deals 1 damage to each opponent."';
    case 'combatDamageCreateTreasure':
      return '"Whenever this token deals combat damage to a player, create a Treasure token."';
    case 'combatDamageCreateThatManyTreasures':
      return '"Whenever this token deals combat damage to a player or planeswalker, create that many Treasure tokens."';
    case 'getsPlus1PerConstruct':
      return '"This token gets +1/+1 for each Construct you control."';
    case 'rekindleUpkeepReturnNamed':
      return '"At the beginning of your upkeep, sacrifice this token and return that card from your graveyard to the battlefield."';
    case 'equipPlus1Plus0Equip2':
      return '"Equipped creature gets +1/+0" and equip {2}';
    case 'equipRockPing2Equip1':
      return '"Equipped creature has \'{1}, {T}, Sacrifice Rock: This creature deals 2 damage to any target\'" and equip {1}';
    case 'counterNoncreatureUnlessPay1':
      return '"{1}, Sacrifice this token: Counter target noncreature spell unless its controller pays {1}."';
  }
}

function renderTokenSpec(spec: Pareto36bTokenSpec, plural: boolean): string {
  if (spec.kind === 'predefined') {
    const tap = spec.tapped ? 'tapped ' : '';
    if (spec.predefined === 'Role') {
      const display = spec.roleKind !== undefined ? ROLE_TOKEN_DISPLAY[spec.roleKind] : 'Role';
      return `${tap}${display} token${plural ? 's' : ''}`;
    }
    if (spec.predefined === 'ForestLand') {
      return `${tap}Forest land token${plural ? 's' : ''}`;
    }
    return `${tap}${spec.predefined} token${plural ? 's' : ''}`;
  }
  const b = spec.body;
  const parts: string[] = [];
  if (b.tappedAndAttacking) parts.push('tapped and attacking');
  else if (b.tapped) parts.push('tapped');
  if (b.legendary) parts.push('legendary');
  if (b.power !== undefined && b.toughness !== undefined) {
    const pStr = b.power === 'star' ? '*' : String(b.power);
    const tStr = b.toughness === 'star' ? '*' : String(b.toughness);
    parts.push(`${pStr}/${tStr}`);
  }
  parts.push(renderColors(b.colors));
  parts.push(...b.subtypes);
  if (b.artifact) parts.push('artifact');
  if (b.enchantment) parts.push('enchantment');
  if (!b.equipment) parts.push('creature');
  parts.push(plural ? 'tokens' : 'token');
  let out = parts.join(' ');
  if (b.name !== undefined) out += ` named ${b.name}`;
  const traits: string[] = [
    ...b.keywords.map((k) => KEYWORD_PRINT_NAMES[k]),
    ...(b.extraKeywords ?? []).map((ek) =>
      ek === 'toxic1' ? 'toxic 1' : ek === 'devour2' ? 'devour 2' : ek,
    ),
  ];
  if (b.vehicleCrew !== undefined) traits.push(`crew ${String(b.vehicleCrew)}`);
  if (b.quotedAbility !== undefined) traits.push(renderQuotedAbility(b.quotedAbility));
  if (traits.length > 0) out += ` with ${traits.join(' and ')}`;
  if (b.attacking && !b.tappedAndAttacking) {
    out += plural ? ' that are attacking' : " that's attacking";
  }
  return out;
}

function renderOptionalCost(
  cost: Pareto36bOptionalCost,
  manaCost?: z.infer<typeof ManaCostSchema>,
  amount?: number,
  subtype?: string,
): string {
  switch (cost) {
    case 'payMana':
      return `You may pay ${manaCost !== undefined ? formatManaCost(manaCost) : '{1}'}. If you do, `;
    case 'payLife':
      return `You may pay ${String(amount ?? 1)} life. If you do, `;
    case 'payXLife':
      return 'You may pay X life. If you do, ';
    case 'sacrificeAnotherCreature':
      return 'You may sacrifice another creature. If you do, ';
    case 'sacrificeCreature':
      return 'You may sacrifice a creature. If you do, ';
    case 'sacrificeNoncreatureArtifact':
      return 'You may sacrifice a noncreature artifact. If you do, ';
    case 'sacrificeArtifact':
      return 'You may sacrifice an artifact. If you do, ';
    case 'sacrificeLand':
      return 'You may sacrifice a land. If you do, ';
    case 'sacrificeSelf':
      return 'Sacrifice this permanent. If you do, ';
    case 'sacrificeSubtype':
      return `You may sacrifice ${withArticle(subtype ?? 'creature')}. If you do, `;
    case 'sacrificeAnotherCreatureOrArtifact':
      return 'You may sacrifice another creature or an artifact. If you do, ';
    case 'discardCard':
      return 'You may discard a card. If you do, ';
    case 'discardLandCard':
      return 'You may discard a land card. If you do, ';
    case 'discardCreatureCard':
      return 'You may discard a creature card. If you do, ';
    case 'exileTriggeringCard':
      return 'You may exile it. If you do, ';
    case 'exileTargetGraveyardCard':
      return 'You may exile target card from a graveyard. If you do, ';
    case 'exileGraveyardEnchantment':
      return 'You may exile an enchantment card from your graveyard. If you do, ';
    case 'payManaAndSacrificeArtifact':
      return `You may pay ${manaCost !== undefined ? formatManaCost(manaCost) : '{1}'} and sacrifice an artifact. If you do, `;
    case 'payManaAndSacrificeAttachedAura':
      return `You may pay ${manaCost !== undefined ? formatManaCost(manaCost) : '{2}'} and sacrifice an Aura attached to this creature. If you do, `;
    case 'payManaAndExileTriggering':
      return `You may pay ${manaCost !== undefined ? formatManaCost(manaCost) : '{1}'} and exile it. If you do, `;
    case 'payLifeAndExileTriggering':
      return `You may pay ${String(amount ?? 2)} life and exile it. If you do, `;
    case 'removeCounterFromControlledPermanent':
      return 'You may remove a counter from a permanent you control. If you do, ';
    case 'removePlusOneFromSelf':
      return 'Remove a +1/+1 counter from this creature. If you do, ';
    case 'blight':
      return `You may blight ${String(amount ?? 1)}. If you do, `;
    case 'exertSelf':
      return 'You may exert this creature as it attacks. When you do, ';
  }
}

function renderConditionPrefix(cond: Pareto36bCondition, subtype?: string): string {
  switch (cond) {
    case 'ifCreatureDiedThisTurn':
      return 'if a creature died this turn, ';
    case 'ifCreatureEnteredUnderYourControlThisTurn':
      return 'if a creature entered under your control this turn, ';
    case 'ifOpponentLostLifeThisTurn':
      return 'if an opponent lost life this turn, ';
    case 'ifDelirium':
      return 'if there are four or more card types among cards in your graveyard, ';
    case 'ifThreshold':
      return 'if there are seven or more cards in your graveyard, ';
    case 'ifMonarch':
      return "if you're the monarch, ";
    case 'ifCitysBlessing':
      return "if you have the city's blessing, ";
    case 'ifControlCommander':
      return 'if you control your commander, ';
    case 'ifControlArtifactMv4OrGreater':
      return 'if you control an artifact with mana value 4 or greater, ';
    case 'ifControlNoDecayedCreatures':
      return 'if you control no creatures with decayed, ';
    case 'ifControlNoSubtype':
      return `if you don't control ${withArticle(subtype ?? 'Food')}, `;
    case 'ifControlFiveOrMoreSubtype':
      return `if you control five or more ${subtype ?? 'Rat'}s, `;
    case 'ifControlSixOrMoreLands':
      return 'if you control six or more lands, ';
    case 'ifControlSubtype':
      return `if you control ${withArticle(subtype ?? 'Plains')}, `;
    case 'ifTriggeringWasCreature':
      return 'if it was a creature, ';
    case 'ifTriggeringWasEnchanted':
      return 'if it was enchanted, ';
    case 'ifTriggeringWasEquipped':
      return 'if it was equipped, ';
    case 'ifTriggeringWasEnchantedOrEquipped':
      return "if it's enchanted or equipped, ";
    case 'ifTriggeringPower4OrGreater':
      return 'if its power was 4 or greater, ';
    case 'ifTriggeringMv2OrLess':
      return 'if its mana value was 2 or less, ';
    case 'ifTriggeringMv5OrGreater':
      return "if that spell's mana value is 5 or greater, ";
    case 'ifTriggeringAllColors':
      return 'if that spell was all colors, ';
    case 'ifTriggeringNotToken':
      return "if it isn't a token, ";
    case 'ifExcessDamageDealt':
      return 'if excess damage was dealt this way, ';
    case 'ifArtifactDestroyed':
      return 'if an artifact is destroyed this way, ';
    case 'ifCreatureCardExiled':
      return 'if a creature card was exiled this way, ';
    case 'ifLandCardExiled':
      return 'if a land card was exiled this way, ';
    case 'ifManaFromTreasureSpent':
      return 'if mana from a Treasure was spent to cast it, ';
    case 'ifManaFromDesertSpent':
      return 'if mana from a Desert was spent to cast it, ';
    case 'ifSpent5OrMoreMana':
      return 'if five or more mana was spent to cast that spell, ';
    case 'ifSpent4OrMoreMana':
      return 'if at least four mana was spent to cast it, ';
    case 'ifYouLost2OrMoreLifeThisTurn':
      return 'if you lost 2 or more life this turn, ';
    case 'ifYouCastIt':
      return 'if you cast it, ';
    case 'ifControlAttackingModifiedCreature':
      return 'if you control an attacking modified creature, ';
    case 'ifTotalPower8OrGreater':
      return 'if creatures you control have total power 8 or greater, ';
    case 'ifControlMoreCreaturesThanOpponent':
      return 'if target opponent controls more creatures than you, ';
    case 'ifSelfUntapped':
      return 'if this creature is untapped, ';
    case 'ifDiscardedCreatureCard':
      return 'if the discarded card was a creature card, ';
    case 'ifSecondTimeThisTurn':
      return 'if this is the second time this ability has resolved this turn, ';
    case 'ifAttacking':
      return "if it's attacking, ";
    case 'ifSacrificedToughness4OrGreater':
      return "if the sacrificed creature's toughness was 4 or greater, ";
    case 'ifControlPrimeLandsAndLandEntered':
      return 'if a land entered under your control this turn and you control a prime number of lands, ';
    case 'ifTriggeringEnteredFromGraveyard':
      return 'if it entered or was cast from a graveyard, ';
    case 'ifKicked':
      return 'if this spell was kicked, ';
    case 'ifTargetsSingleControlled':
      return 'if it targets only a single artifact or creature you control, ';
    case 'ifTargetsOtherControlledPermanent':
      return 'if it targets one or more other permanents you control, ';
    case 'ifSaddled':
      return "if it's saddled, ";
    case 'ifHadTwoOrMorePlusOneCounters':
      return 'if it had two or more +1/+1 counters on it, ';
    case 'ifSevenOrMoreLandsInGraveyard':
      return 'if seven or more land cards are in your graveyard, ';
    case 'ifNoCountersOnSource':
      return 'if this permanent has no counters on it, ';
  }
}

function renderDeparture(dep: z.infer<typeof Pareto36bDelayedDepartureSchema>, plural: boolean): string {
  const obj = plural ? 'them' : 'it';
  switch (dep) {
    case 'sacrificeEndStep':
      return ` Sacrifice ${obj} at the beginning of the next end step.`;
    case 'exileEndStep':
      return ` Exile ${obj} at the beginning of the next end step.`;
    case 'sacrificeEndCombat':
      return ` Sacrifice ${obj} at end of combat.`;
    case 'exileEndCombat':
      return ` Exile ${obj} at end of combat.`;
  }
}

const HAND_TARGETS = [
  'anyTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetCreatureOpponentControls',
  'targetCreatureYouDontControl',
  'targetCreatureDefendingPlayerControls',
  'targetPermanent',
  'targetPermanentYouControl',
  'targetPermanentOpponentControls',
  'targetPermanentYouDontControl',
  'targetArtifactYouControl',
  'targetArtifactYouDontControl',
  'targetArtifactOrEnchantment',
  'targetPlayer',
  'targetOpponent',
  'targetCardInYourGraveyard',
  'targetCardInAGraveyard',
  'targetCardInOpponentsGraveyard',
  'noTarget',
] as const;

export const tokenCreateCompoundEffect = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('tokenCreateCompound'),
    token: Pareto36bTokenSpecSchema,
    count: Pareto36bCountSchema,
    countSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    countCounter: CounterKindSchema.optional(),
    optional: z.literal(true).optional(),
    optionalCost: Pareto36bOptionalCostSchema.optional(),
    optionalMana: ManaCostSchema.optional(),
    optionalAmount: z.int().min(1).max(20).optional(),
    optionalSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    preAction: Pareto36bPreActionSchema.optional(),
    condition: Pareto36bConditionSchema.optional(),
    condSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    altCount: z.int().min(2).max(10).optional(),
    altCondition: Pareto36bConditionSchema.optional(),
    extraTokens: z.array(Pareto36bTokenSpecSchema).min(1).max(2).optional(),
    elseToken: Pareto36bTokenSpecSchema.optional(),
    putPlusOneCountersOnTokens: z
      .union([
        z.int().min(1).max(20),
        z.literal('chosenX'),
        z.literal('thatMany'),
        z.literal('greatestLeftGyMv'),
      ])
      .optional(),
    postCounterKind: CounterKindSchema.optional(),
    attachToTarget: z.literal(true).optional(),
    grantHasteToTokens: z.literal(true).optional(),
    delayedDeparture: Pareto36bDelayedDepartureSchema.optional(),
    postAction: Pareto36bPostActionSchema.optional(),
    postSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    recipient: z
      .enum(['you', 'targetOpponent', 'eachOpponent', 'eachPlayer', 'triggeringPlayer', 'itsController'])
      .optional(),
    target: TargetSpecSchema.optional(),
  }),
  render: (e) => {
    const parts: string[] = [];
    if (e.preAction !== undefined) {
      parts.push(`${cap(e.preAction)}.`);
    }
    const plural = typeof e.count !== 'number' || e.count > 1;
    const countLabel =
      e.count === 1
        ? withArticle(renderTokenSpec(e.token, false))
        : typeof e.count === 'number'
          ? `${numberWord(e.count)} ${renderTokenSpec(e.token, true)}`
          : e.count === 'chosenX'
            ? `X ${renderTokenSpec(e.token, true)}`
            : e.count === 'thatMany'
              ? `that many ${renderTokenSpec(e.token, true)}`
              : `${withArticle(renderTokenSpec(e.token, false))} for each ${e.count}`;
    let createClause = e.optional ? `you may create ${countLabel}` : `create ${countLabel}`;
    if (e.extraTokens !== undefined) {
      for (const extra of e.extraTokens) {
        createClause += ` and ${withArticle(renderTokenSpec(extra, false))}`;
      }
    }
    if (e.recipient !== undefined && e.recipient !== 'you') {
      createClause = `${e.recipient} creates ${countLabel}`;
    }
    if (e.condition !== undefined) {
      createClause = `${renderConditionPrefix(e.condition, e.condSubtype)}${createClause}`;
    }
    if (e.optionalCost !== undefined) {
      createClause = `${renderOptionalCost(e.optionalCost, e.optionalMana, e.optionalAmount, e.optionalSubtype)}${createClause}`;
    }
    parts.push(`${cap(createClause)}.`);
    if (e.altCount !== undefined && e.altCondition !== undefined) {
      parts.push(
        `${cap(renderConditionPrefix(e.altCondition, e.condSubtype))}create ${numberWord(e.altCount)} of those tokens instead.`,
      );
    }
    if (e.elseToken !== undefined) {
      parts.push(`Otherwise, create ${withArticle(renderTokenSpec(e.elseToken, false))}.`);
    }
    if (e.putPlusOneCountersOnTokens !== undefined) {
      parts.push(`Put ${String(e.putPlusOneCountersOnTokens)} +1/+1 counters on it.`);
    }
    if (e.grantHasteToTokens) parts.push(plural ? 'They gain haste.' : 'It gains haste.');
    if (e.delayedDeparture !== undefined) parts.push(renderDeparture(e.delayedDeparture, plural).trim());
    if (e.postAction !== undefined) parts.push(`${cap(e.postAction)}.`);
    return parts.join(' ');
  },
  rules: {
    generatableTargets: [],
    handAuthoredTargets: [...HAND_TARGETS],
    checkParams: noParams,
  },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
});

export const tokenCopyCompoundEffect = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('tokenCopyCompound'),
    source: z.enum([
      'self',
      'target',
      'triggeringPermanent',
      'triggeringCard',
      'triggeringSpell',
      'exiledThisWay',
      'exiledWithSource',
      'forEachTokenEnteredThisTurn',
      'forEachOpponentTokenEntered',
      'forEachAttachedNontoken',
      'forEachExiledWithCounter',
      'forEachTargetOfX',
      'nonlegendaryEnchantmentYouControl',
      'forEachOtherAttackingCreature',
    ]),
    count: Pareto36bCountSchema,
    optional: z.literal(true).optional(),
    optionalCost: Pareto36bOptionalCostSchema.optional(),
    optionalMana: ManaCostSchema.optional(),
    optionalAmount: z.int().min(1).max(20).optional(),
    preAction: Pareto36bPreActionSchema.optional(),
    condition: Pareto36bConditionSchema.optional(),
    condSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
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
    addSubtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3).optional(),
    overrideName: z.string().min(1).max(60).optional(),
    overrideKeywords: z.array(KeywordSchema).min(1).max(4).optional(),
    grantToxic1: z.literal(true).optional(),
    grantQuotedAbility: Pareto36bQuotedAbilitySchema.optional(),
    enterWithHalfCountersRoundedDown: z.literal(true).optional(),
    ifNotCreatureBecomes22RobotVillain: z.literal(true).optional(),
    tapped: z.literal(true).optional(),
    attacking: z.literal(true).optional(),
    tappedAndAttacking: z.literal(true).optional(),
    attachToTriggering: z.literal(true).optional(),
    createAtNextEndStep: z.literal(true).optional(),
    gainHaste: z.literal(true).optional(),
    gainHasteUntilNextTurn: z.literal(true).optional(),
    delayedDeparture: Pareto36bDelayedDepartureSchema.optional(),
    postAction: Pareto36bPostActionSchema.optional(),
    elseCreateToken: Pareto36bTokenSpecSchema.optional(),
    repeatOnce: z.literal(true).optional(),
    target: TargetSpecSchema.optional(),
  }),
  render: (e, ctx) => {
    const plural = typeof e.count !== 'number' || e.count > 1;
    const subject =
      e.source === 'self'
        ? ctx.cardName
        : e.source === 'target' && e.target !== undefined
          ? ctx.who(e.target)
          : e.source;
    let clause = `${e.optional ? 'you may create' : 'create'} ${plural ? 'tokens that are copies' : "a token that's a copy"} of ${subject}`;
    if (e.notLegendary) clause += ", except it isn't legendary";
    if (e.condition !== undefined) {
      clause = `${renderConditionPrefix(e.condition, e.condSubtype)}${clause}`;
    }
    if (e.optionalCost !== undefined) {
      clause = `${renderOptionalCost(e.optionalCost, e.optionalMana, e.optionalAmount)}${clause}`;
    }
    const parts = [e.preAction !== undefined ? `${cap(e.preAction)}.` : '', `${cap(clause)}.`].filter(
      Boolean,
    );
    if (e.gainHaste) parts.push(plural ? 'They gain haste.' : 'It gains haste.');
    if (e.delayedDeparture !== undefined) parts.push(renderDeparture(e.delayedDeparture, plural).trim());
    if (e.elseCreateToken !== undefined) {
      parts.push(`Otherwise, create ${withArticle(renderTokenSpec(e.elseCreateToken, false))}.`);
    }
    if (e.postAction !== undefined) parts.push(`${cap(e.postAction)}.`);
    return parts.join(' ');
  },
  rules: {
    generatableTargets: [],
    handAuthoredTargets: [...HAND_TARGETS],
    checkParams: noParams,
  },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
});

export const tokenKeywordCompoundEffect = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('tokenKeywordCompound'),
    action: z.enum(['investigate', 'incubate', 'populate', 'amass', 'endure', 'mobilize']),
    count: Pareto36bCountSchema,
    amassSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    condition: Pareto36bConditionSchema.optional(),
    condSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    optionalCost: Pareto36bOptionalCostSchema.optional(),
    optionalMana: ManaCostSchema.optional(),
    optionalAmount: z.int().min(1).max(20).optional(),
    preAction: Pareto36bPreActionSchema.optional(),
    recipient: z.enum(['you', 'itsController']).optional(),
    target: TargetSpecSchema.optional(),
  }),
  render: (e) => {
    const countLabel = typeof e.count === 'number' ? String(e.count) : 'X';
    const verb =
      e.action === 'amass'
        ? `amass ${e.amassSubtype ?? 'Orcs'} ${countLabel}`
        : e.action === 'investigate'
          ? e.count === 1
            ? 'investigate'
            : `investigate ${countLabel} times`
          : e.action === 'populate'
            ? e.count === 1
              ? 'populate'
              : `populate ${countLabel} times`
            : `${e.action} ${countLabel}`;
    let clause = verb;
    if (e.condition !== undefined) clause = `${renderConditionPrefix(e.condition, e.condSubtype)}${clause}`;
    if (e.optionalCost !== undefined) {
      clause = `${renderOptionalCost(e.optionalCost, e.optionalMana, e.optionalAmount)}${clause}`;
    }
    const parts = [e.preAction !== undefined ? `${cap(e.preAction)}.` : '', `${cap(clause)}.`].filter(
      Boolean,
    );
    return parts.join(' ');
  },
  rules: {
    generatableTargets: [],
    handAuthoredTargets: [...HAND_TARGETS],
    checkParams: noParams,
  },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
});

export const grantTempTokenTriggerOrKeywordEffect = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('grantTempTokenTriggerOrKeyword'),
    mode: z.enum([
      'diesReturnTappedAndCreateToken',
      'combatDamageCreateToken',
      'grantMyriad',
      'delayedDamagedCreatureDiesToken',
      'delayedControlledNontokenDiesToken',
      'delayedSubtypeAttacksToken',
      'delayedOpponentNontokenEntersCopy',
      'nextDrawCreateTokenInstead',
    ]),
    token: Pareto36bTokenSpecSchema.optional(),
    powerDelta: z.int().min(-10).max(10).optional(),
    toughnessDelta: z.int().min(-10).max(10).optional(),
    grantHaste: z.literal(true).optional(),
    populateInstead: z.literal(true).optional(),
    subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    attachRole: z.literal(true).optional(),
    target: TargetSpecSchema.optional(),
  }),
  render: (e, ctx) => {
    const subject = e.target !== undefined ? ctx.who(e.target) : 'target creature';
    switch (e.mode) {
      case 'diesReturnTappedAndCreateToken': {
        const pt =
          e.powerDelta !== undefined || e.toughnessDelta !== undefined
            ? `gets ${formatSigned(e.powerDelta ?? 0)}/${formatSigned(e.toughnessDelta ?? 0)} and `
            : '';
        const tok = e.token !== undefined ? withArticle(renderTokenSpec(e.token, false)) : 'a Treasure token';
        return `Until end of turn, ${subject} ${pt}gains "When this creature dies, return it to the battlefield tapped under its owner's control and create ${tok}."`;
      }
      case 'combatDamageCreateToken': {
        const haste = e.grantHaste ? 'haste and ' : '';
        return `Until end of turn, ${subject} gains ${haste}"Whenever this creature deals combat damage to a player, create a Treasure token."`;
      }
      case 'grantMyriad': {
        const haste = e.grantHaste ? 'haste and ' : '';
        return `Until end of turn, ${subject} gains ${haste}myriad.`;
      }
      case 'delayedDamagedCreatureDiesToken':
        return e.populateInstead
          ? 'Whenever a creature dealt damage this way dies this turn, populate.'
          : `When a creature dealt damage this way dies this turn, create ${e.token !== undefined ? withArticle(renderTokenSpec(e.token, false)) : 'a creature token'}.`;
      case 'delayedControlledNontokenDiesToken':
        return `Until end of turn, whenever a nontoken creature you control dies, create ${e.token !== undefined ? withArticle(renderTokenSpec(e.token, false)) : 'a creature token'} for each point of its power.`;
      case 'delayedSubtypeAttacksToken':
        return `Whenever ${withArticle(e.subtype ?? 'creature')} you control attacks this turn, create ${e.token !== undefined ? withArticle(renderTokenSpec(e.token, false)) : 'a creature token'}.`;
      case 'delayedOpponentNontokenEntersCopy':
        return "Whenever a nontoken creature an opponent controls enters this turn, create a token that's a copy of that creature.";
      case 'nextDrawCreateTokenInstead':
        return `The next time you would draw a card this turn, create ${e.token !== undefined ? withArticle(renderTokenSpec(e.token, false)) : 'a 2/2 green Bear creature token'} instead.`;
    }
  },
  rules: {
    generatableTargets: [],
    handAuthoredTargets: [...HAND_TARGETS],
    checkParams: noParams,
  },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
});

export const pareto36bTokenCreateFamily = [
  tokenCreateCompoundEffect,
  tokenCopyCompoundEffect,
  tokenKeywordCompoundEffect,
  grantTempTokenTriggerOrKeywordEffect,
] as const;
