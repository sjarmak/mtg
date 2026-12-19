/**
 * Pareto 29A — General, CR-faithful token creation & tap-for-mana effect families:
 * - Generalized restricted / conditional / dynamic / rider tap-for-mana (`addManaWithSpendRule`)
 *   covering Guidelight Optimizer, Karfell Harbinger, Troyan, Scaled Nurturer, Tin Street Gossip,
 *   Bag End Banquet, Adarkar Unicorn, Woodland Weavemaster, Sage of the Unknowable, Rosheen
 *   Meanderer, Orbs of Dragonkind, Kydele, Star Compass, Accomplished Alchemist, Arbor Adherent,
 *   White Lotus Tile, Deathbloom Ritualist, Alena, Lavinia, same-name-land mana rocks, and utility lands.
 * - CR 702.147 Decayed tokens (`createDecayedToken`, `scheduleSelfSacrificeAtEndOfCombat`).
 * - Generalized dynamic / named / special-body / conditional token creation (`createDynamicToken`)
 *   covering Food, Clue, Treasure, Blood, Powerstone, Map, Planet, Lotus, Spirit, Goblin, Soldier,
 *   Saproling, Zombie, Wizard ping, Devil dies-ping, Pest, Rat, Mercenary, Construct, Eldrazi, etc.
 * - Dynamic & controller-targeted Investigate (`investigateDynamic`, CR 701.16).
 * - Generalized token copy creation (`createTokenCopyExtended`, CR 707.2 / 707.9).
 * - Dynamic Incubate (`incubateDynamic`, CR 701.53) and Amass (`amassDynamic`, CR 701.44).
 * - Optional-payment token / Role creation (`mayPayCreateToken`), Parley token creation
 *   (`parleyCreateTokenAndDraw`), and Tempting offer (`temptWithToken`).
 */
import { z } from 'zod';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import {
  COLOR_WORDS,
  COLORS,
  ColorSchema,
  KEYWORD_PRINT_NAMES,
  KeywordSchema,
  ManaColorSchema,
  SUBTYPE_PATTERN,
} from '../vocabulary';
import { defineEffectKind } from './family';
import { ROLE_TOKEN_DISPLAY, ROLE_TOKEN_KINDS } from './pareto26c-tokens-mana';

const noParams = () => [];

export const Pareto29aManaAmountSchema = z.union([
  z.int().min(1).max(6),
  z.literal('sourcePower'),
  z.literal('sourceToughness'),
  z.literal('cardsDrawnThisTurn'),
  z.literal('cardsInGraveyardCreatures'),
  z.literal('greatestCreaturePower'),
  z.literal('greatestCreaturePowerEnteredThisTurn'),
  z.literal('greatestOtherCreatureToughness'),
  z.literal('lifeGainedThisTurn'),
  z.literal('greatestCommanderManaValue'),
  z.literal('mostCommonCreatureType'),
  z.literal('controlledFoodCount'),
  z.literal('controlledPowerAtLeast4Count'),
  z.literal('sourceCounters'),
  z.literal('controlledUrzasLands'),
]);

export type Pareto29aManaAmount = z.infer<typeof Pareto29aManaAmountSchema>;

export const Pareto29aSpendRuleSchema = z.union([
  z.literal('artifactOrActivateAbility'),
  z.literal('foretellOrInstantOrSorcery'),
  z.literal('disturbOrInstantOrSorcery'),
  z.literal('instantOrSorceryOrKicked'),
  z.literal('mvAtLeast5OrHasX'),
  z.literal('costsContainingX'),
  z.literal('faceDownOrTurnFaceUp'),
  z.literal('turnPermanentsFaceUp'),
  z.literal('cumulativeUpkeep'),
  z.literal('colorlessOrActivateAbility'),
  z.literal('colorlessOrColorlessAbilityOrC'),
  z.literal('activateArtifactAbilities'),
  z.literal('activatePowerUpAbilities'),
  z.literal('enchantmentOrUnlockOrTurnFaceUp'),
  z.literal('creaturesWithNoAbilities'),
  z.literal('notFromHand'),
  z.literal('noncreatureSpells'),
  z.literal('activateAbilities'),
  z.literal('devoidSpell'),
  z.literal('kickedSpells'),
  z.literal('creatureSpellsOrAbilities'),
  z.literal('planeswalkerSpells'),
  z.strictObject({
    kind: z.literal('anyOfSubtypes'),
    subtypes: z.array(z.string().min(1).max(32)).min(1).max(6),
    includeAbilities: z.literal(true).optional(),
    includeFreerunning: z.literal(true).optional(),
    includePlaneswalkerSubtype: z.string().min(1).max(32).optional(),
  }),
]);

export type Pareto29aSpendRule = z.infer<typeof Pareto29aSpendRuleSchema>;

export const Pareto29aSpentRiderSchema = z.union([
  z.strictObject({ kind: z.literal('dragonGainLife'), amount: z.int().min(1).max(10) }),
  z.strictObject({ kind: z.literal('dragonEntersPlusOneAndHexproof') }),
  z.strictObject({ kind: z.literal('dragonGainsHaste') }),
  z.strictObject({ kind: z.literal('dragonScry'), count: z.int().min(1).max(4) }),
  z.strictObject({ kind: z.literal('mvAtLeastDrawCard'), minMv: z.int().min(1).max(12) }),
  z.strictObject({ kind: z.literal('nonHumanCreatureEntersWithCounter') }),
  z.strictObject({ kind: z.literal('nextArtifactSpellGainsSunburst') }),
  z.strictObject({ kind: z.literal('nextXSpellDrawAndGainHalfX') }),
  z.strictObject({ kind: z.literal('exileResolvedInstantOrSorceryMvAtMost'), maxMv: z.int().min(1).max(10) }),
]);

export type Pareto29aSpentRider = z.infer<typeof Pareto29aSpentRiderSchema>;

export const Pareto29aManaSideEffectSchema = z.union([
  z.literal('eachPlayerLoses1Life'),
  z.literal('eachOpponentGains1Life'),
  z.literal('getTwoPoisonCounters'),
  z.literal('getOnePoisonCounter'),
  z.literal('targetOpponentGainsControl'),
  z.literal('returnToHandNextUntap'),
  z.strictObject({ kind: z.literal('putSelfCounter'), counter: z.string().min(1).max(32) }),
  z.strictObject({
    kind: z.literal('gainLifeIfControlOtherSubtype'),
    subtype: z.string().min(1).max(32),
    amount: z.int().min(1).max(10),
  }),
]);

export type Pareto29aManaSideEffect = z.infer<typeof Pareto29aManaSideEffectSchema>;

export const Pareto29aManaActivateConditionSchema = z.union([
  z.literal('opponentTurnOnly'),
  z.literal('threeLandsSameName'),
  z.literal('metalcraft'),
  z.literal('playedLandThisTurnSwap'),
  z.strictObject({
    kind: z.literal('controlsLandSubtype'),
    subtype: z.enum(['Plains', 'Island', 'Swamp', 'Mountain', 'Forest']),
  }),
  z.strictObject({
    kind: z.literal('selfHasCountersAtLeast'),
    counter: z.string().min(1).max(32),
    count: z.int().min(1).max(10),
  }),
]);

export const Pareto29aTokenAbilityPresetSchema = z.enum([
  'wizardPing',
  'devilDiesPing',
  'pestDiesLife',
  'pestAttacksLife',
  'ratCantBlock',
  'mercenaryPump',
  'karnstruct',
  'firebending1',
  'elfManaG',
  'skeletonRegenB',
  'sparkElemental',
  'dragonEgg',
  'eldraziSpawn',
  'eldraziScion',
]);

export type Pareto29aTokenAbilityPreset = z.infer<typeof Pareto29aTokenAbilityPresetSchema>;

export const Pareto29aTokenBodySchema = z.strictObject({
  power: z.union([z.int().min(0).max(20), z.literal('X')]),
  toughness: z.union([z.int().min(0).max(20), z.literal('X')]),
  colors: z.array(ColorSchema).max(5),
  subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3),
  keywords: z.array(KeywordSchema).max(4),
  extraKeywords: z
    .array(z.enum(['defender', 'hexproof', 'shroud', 'changeling', 'islandwalk', 'swampwalk', 'forestwalk']))
    .min(1)
    .max(3)
    .optional(),
  name: z.string().min(1).max(60).optional(),
  artifact: z.literal(true).optional(),
  enchantment: z.literal(true).optional(),
  legendary: z.literal(true).optional(),
  land: z.literal(true).optional(),
  tapped: z.literal(true).optional(),
  tappedAndAttacking: z.literal(true).optional(),
  ability: Pareto29aTokenAbilityPresetSchema.optional(),
});

export type Pareto29aTokenBody = z.infer<typeof Pareto29aTokenBodySchema>;

export const Pareto29aTokenKindSchema = z.union([
  z.enum(['Treasure', 'Food', 'Clue', 'Blood', 'Powerstone', 'Map', 'NewPlanet', 'Lotus', 'ReplicatedRing']),
  Pareto29aTokenBodySchema,
]);

export type Pareto29aTokenKind = z.infer<typeof Pareto29aTokenKindSchema>;

export const Pareto29aDynamicCountSchema = z.union([
  z.int().min(1).max(20),
  z.literal('chosenX'),
  z.literal('twiceChosenX'),
  z.literal('creaturesDiedThisTurn'),
  z.literal('otherCreaturesYouControl'),
  z.literal('creaturesOnBattlefield'),
  z.literal('creaturesOpponentsControl'),
  z.literal('opponentsYouHave'),
  z.literal('creaturesAttackingYou'),
  z.literal('landsInYourGraveyard'),
  z.literal('creaturesInYourGraveyard'),
  z.literal('sourcePlusOneCounters'),
  z.literal('sacrificedCreaturePower'),
  z.literal('castSpellManaValue'),
  z.literal('nontokenCreaturesEnteredYourControlThisTurn'),
  z.literal('defendingPlayerArtifacts'),
  z.literal('triggeringDamageAmount'),
  z.literal('opponentsControllingMoreCreatures'),
  z.literal('opponentsFourPlusHand'),
  z.literal('twoPlusNamedInGraveyard'),
  z.literal('controlledLands'),
  z.literal('nontokenCreaturesDiedThisTurn'),
  z.literal('sacrificedCreatureToughness'),
  z.literal('colorsAmongControlledPermanents'),
  z.literal('manaSpentToCast'),
  z.strictObject({
    kind: z.literal('controlledSubtypesOr'),
    subtypes: z.tuple([z.string().regex(SUBTYPE_PATTERN), z.string().regex(SUBTYPE_PATTERN)]),
  }),
]);

export type Pareto29aDynamicCount = z.infer<typeof Pareto29aDynamicCountSchema>;

export const Pareto29aTokenConditionSchema = z.enum([
  'yourTurn',
  'targetWasTapped',
  'noMatchingToken',
  'targetMvAtMost2',
  'creatureDiedThisTurn',
  'opponentMoreLands',
  'opponentMoreCreatures',
  'adamantW',
  'adamantU',
  'adamantB',
  'adamantR',
  'adamantG',
  'castFromHand',
  'paidColorless',
]);

export type Pareto29aTokenCondition = z.infer<typeof Pareto29aTokenConditionSchema>;

function renderColorWords(colors: readonly z.infer<typeof ColorSchema>[]): string {
  if (colors.length === 0) return 'colorless';
  if (colors.length === 1) return COLOR_WORDS[colors[0]!];
  if (colors.length === 2) return `${COLOR_WORDS[colors[0]!]} and ${COLOR_WORDS[colors[1]!]}`;
  const head = colors.slice(0, -1).map((c) => COLOR_WORDS[c]);
  return `${head.join(', ')}, and ${COLOR_WORDS[colors.at(-1)!]}`;
}

function renderDynamicTokenNoun(token: Pareto29aTokenKind, plural: boolean, tapped?: true): string {
  if (typeof token === 'string') {
    const t = tapped === true ? 'tapped ' : '';
    if (token === 'NewPlanet') {
      return 'tapped Planet land token named New Planet with "{T}: Add one mana of any color."';
    }
    if (token === 'Lotus') {
      return 'colorless artifact token named Lotus with "{T}, Sacrifice this token: Add three mana of any one color."';
    }
    if (token === 'ReplicatedRing') {
      return `colorless snow artifact ${plural ? 'tokens' : 'token'} named Replicated Ring with "{T}: Add one mana of any color."`;
    }
    return `${t}${token} ${plural ? 'tokens' : 'token'}`;
  }
  const leg = token.legendary === true ? 'legendary ' : '';
  const tap = token.tapped === true || tapped === true ? 'tapped ' : '';
  const tapAtk = token.tappedAndAttacking === true ? 'tapped and attacking ' : '';
  const ench = token.enchantment === true ? 'enchantment ' : '';
  const art = token.artifact === true ? 'artifact ' : '';
  const land = token.land === true ? 'land ' : '';
  const kw =
    token.keywords.length === 0
      ? ''
      : ` with ${token.keywords.map((k) => KEYWORD_PRINT_NAMES[k]).join(' and ')}`;
  const named = token.name !== undefined ? ` named ${token.name}` : '';
  return `${leg}${tapAtk || tap}${String(token.power)}/${String(token.toughness)} ${renderColorWords(token.colors)} ${token.subtypes.join(' ')} ${ench}${art}${land}creature ${plural ? 'tokens' : 'token'}${kw}${named}`;
}

function renderSpendRule(rule: Pareto29aSpendRule): string {
  if (typeof rule !== 'string') {
    const subs = rule.subtypes.join(' or ');
    return rule.includeAbilities === true
      ? `Spend this mana only to cast ${subs} spells or activate abilities of ${subs} sources.`
      : `Spend this mana only to cast ${subs} spells.`;
  }
  switch (rule) {
    case 'artifactOrActivateAbility':
      return 'Spend this mana only to cast an artifact spell or activate an ability.';
    case 'foretellOrInstantOrSorcery':
      return 'Spend this mana only to foretell a card from your hand or cast an instant or sorcery spell.';
    case 'disturbOrInstantOrSorcery':
      return 'Spend this mana only to pay a disturb cost or cast an instant or sorcery spell.';
    case 'instantOrSorceryOrKicked':
      return 'Spend this mana only to cast an instant or sorcery spell or a kicked spell.';
    case 'mvAtLeast5OrHasX':
      return 'Spend this mana only to cast spells with mana value 5 or greater or spells with {X} in their mana costs.';
    case 'costsContainingX':
      return 'Spend this mana only on costs that contain {X}.';
    case 'faceDownOrTurnFaceUp':
      return 'Spend this mana only to cast face-down spells or to turn creatures face up.';
    case 'turnPermanentsFaceUp':
      return 'Spend this mana only to turn permanents face up.';
    case 'cumulativeUpkeep':
      return 'Spend this mana only to pay cumulative upkeep costs.';
    case 'colorlessOrActivateAbility':
      return 'Spend this mana only to cast a colorless spell or to activate an ability.';
    case 'colorlessOrColorlessAbilityOrC':
      return 'Spend this mana only to cast a colorless spell, activate an ability of a colorless permanent, or pay a cost that contains {C}.';
    case 'activateArtifactAbilities':
      return 'Spend this mana only to activate abilities of artifact sources.';
    case 'activatePowerUpAbilities':
      return 'Spend this mana only to activate power-up abilities.';
    case 'enchantmentOrUnlockOrTurnFaceUp':
      return 'Spend this mana only to cast an enchantment spell, unlock a door, or turn a permanent face up.';
    case 'creaturesWithNoAbilities':
      return 'Spend this mana only to cast creature spells with no abilities.';
    case 'notFromHand':
      return "This mana can't be spent to cast spells from your hand.";
    case 'noncreatureSpells':
      return 'Spend this mana only to cast noncreature spells.';
    case 'activateAbilities':
      return 'Spend this mana only to activate abilities.';
    case 'devoidSpell':
      return 'Spend this mana only to cast a spell with devoid.';
    case 'kickedSpells':
      return 'Spend this mana only to cast kicked spells.';
    case 'creatureSpellsOrAbilities':
      return 'Spend this mana only to cast creature spells or activate abilities of creature sources.';
    case 'planeswalkerSpells':
      return 'Spend this mana only to cast a planeswalker spell.';
  }
}

export const pareto29aTokensManaFamily = [
  defineEffectKind({
    /**
     * Generalized CR 605 tap-for-mana effect supporting spend restrictions,
     * dynamic counts, spent-mana riders, side effects, and activation gates.
     */
    schema: z.strictObject({
      kind: z.literal('addManaWithSpendRule'),
      produces: z.array(ManaColorSchema).min(1).max(6),
      amount: Pareto29aManaAmountSchema,
      distribution: z.enum(['fixed', 'anyCombinationOfColors']).optional(),
      orProduce: z.array(ManaColorSchema).min(1).max(3).optional(),
      landCouldProduceBasic: z.literal(true).optional(),
      commanderColorIdentity: z.literal(true).optional(),
      swapProduces: z.array(ManaColorSchema).min(1).max(5).optional(),
      spendRule: Pareto29aSpendRuleSchema.optional(),
      spentRider: Pareto29aSpentRiderSchema.optional(),
      sideEffect: Pareto29aManaSideEffectSchema.optional(),
      activateCondition: Pareto29aManaActivateConditionSchema.optional(),
    }),
    render: (effect) => {
      let head: string;
      if (effect.landCouldProduceBasic === true) {
        head = 'Add one mana of any color that a basic land you control could produce.';
      } else if (effect.commanderColorIdentity === true) {
        head = "Add one mana of any color in your commander's color identity.";
      } else if (typeof effect.amount === 'number') {
        if (effect.distribution === 'fixed') {
          head = `Add ${effect.produces.map((c) => `{${c}}`).join('')}.`;
        } else if (effect.distribution === 'anyCombinationOfColors') {
          head = `Add ${numberWord(effect.amount)} mana in any combination of colors.`;
        } else if (effect.orProduce !== undefined) {
          head = `Add ${effect.produces.map((c) => `{${c}}`).join('')} or ${effect.orProduce.map((c) => `{${c}}`).join('')}.`;
        } else if (effect.produces.length === 1) {
          head = `Add ${`{${effect.produces[0]!}}`.repeat(effect.amount)}.`;
        } else if (
          effect.produces.length === COLORS.length &&
          COLORS.every((c) => effect.produces.includes(c))
        ) {
          head =
            effect.amount === 1
              ? 'Add one mana of any color.'
              : `Add ${numberWord(effect.amount)} mana of any one color.`;
        } else {
          head = `Add ${effect.produces.map((c) => `{${c}}`).join(' or ')}.`;
        }
      } else {
        const anyOne =
          effect.produces.length === COLORS.length && COLORS.every((c) => effect.produces.includes(c));
        head = anyOne
          ? `Add X mana of any one color, where X is ${effect.amount}.`
          : `Add {${effect.produces[0]!}} for each ${effect.amount}.`;
      }
      const parts = [head];
      if (effect.spendRule !== undefined) parts.push(renderSpendRule(effect.spendRule));
      if (effect.activateCondition === 'playedLandThisTurnSwap' && effect.swapProduces !== undefined) {
        parts.push(`If you played a land this turn, add {${effect.swapProduces[0]!}} instead.`);
      }
      if (effect.sideEffect === 'eachPlayerLoses1Life') parts.push('Each player loses 1 life.');
      if (effect.sideEffect === 'eachOpponentGains1Life') parts.push('Each opponent gains 1 life.');
      if (effect.sideEffect === 'getTwoPoisonCounters') parts.push('You get two poison counters.');
      if (effect.sideEffect === 'getOnePoisonCounter') parts.push('You get a poison counter.');
      if (effect.sideEffect === 'targetOpponentGainsControl') {
        parts.push('Target opponent gains control of this creature.');
      }
      if (effect.sideEffect === 'returnToHandNextUntap') {
        parts.push(
          "During your next untap step, as you untap your permanents, return this land to its owner's hand.",
        );
      }
      if (typeof effect.sideEffect === 'object' && effect.sideEffect.kind === 'putSelfCounter') {
        parts.push(`Put a ${effect.sideEffect.counter} counter on this permanent.`);
      }
      if (
        typeof effect.sideEffect === 'object' &&
        effect.sideEffect.kind === 'gainLifeIfControlOtherSubtype'
      ) {
        parts.push(
          `If you control another ${effect.sideEffect.subtype}, you gain ${String(effect.sideEffect.amount)} life.`,
        );
      }
      if (effect.activateCondition === 'opponentTurnOnly')
        parts.push("Activate only during an opponent's turn.");
      if (effect.activateCondition === 'threeLandsSameName') {
        parts.push('Activate only if you control three or more lands with the same name.');
      }
      if (effect.activateCondition === 'metalcraft') {
        parts.push('Activate only if you control three or more artifacts.');
      }
      return parts.join(' ');
    },
    rules: { generatableTargets: [], checkParams: noParams },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'mana' },
  }),

  defineEffectKind({
    /** CR 702.147: Create 2/2 black Zombie creature token(s) with decayed. */
    schema: z.strictObject({
      kind: z.literal('createDecayedToken'),
      count: z.union([z.int().min(1).max(10), z.literal('chosenX'), z.literal('twiceChosenX')]),
      printedYouCreate: z.literal(true).optional(),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const lead = effect.printedYouCreate === true ? 'You create' : 'Create';
      const qty =
        effect.count === 'chosenX'
          ? 'X'
          : effect.count === 'twiceChosenX'
            ? 'twice X'
            : effect.count === 1
              ? 'a'
              : numberWord(effect.count);
      const noun = effect.count === 1 ? 'token' : 'tokens';
      const base = `${lead} ${qty} 2/2 black Zombie creature ${noun} with decayed.`;
      return effect.printedReminder === true
        ? `${base} (It can't block. When it attacks, sacrifice it at end of combat.)`
        : base;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 702.147: Helper effect scheduled by a decayed creature's attack trigger. */
    schema: z.strictObject({
      kind: z.literal('scheduleSelfSacrificeAtEndOfCombat'),
    }),
    render: () => 'Sacrifice this creature at end of combat.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /**
     * Generalized dynamic-count, conditional, named, legendary, or special-body
     * token creation covering predefined artifact tokens, land tokens, and
     * creature tokens with presets or dynamic counts.
     */
    schema: z.strictObject({
      kind: z.literal('createDynamicToken'),
      token: Pareto29aTokenKindSchema,
      count: Pareto29aDynamicCountSchema,
      tapped: z.literal(true).optional(),
      who: z.enum(['you', 'youAndTargetOpponent', 'eachOpponent', 'targetOpponent']).optional(),
      target: TargetSpecSchema.optional(),
      tokenGate: Pareto29aTokenConditionSchema.optional(),
      delayedDeparture: z
        .enum(['sacrificeAtNextEndStep', 'exileAtNextEndStep', 'exileAtEndOfCombat'])
        .optional(),
      atNextEndStep: z.literal(true).optional(),
      grantHasteUntilEndOfTurn: z.literal(true).optional(),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const plural = typeof effect.count !== 'number' || effect.count > 1;
      const qty =
        typeof effect.count === 'number'
          ? effect.count === 1
            ? 'a'
            : numberWord(effect.count)
          : effect.count === 'twiceChosenX'
            ? 'twice X'
            : 'X';
      const desc = renderDynamicTokenNoun(effect.token, plural, effect.tapped);
      const subject =
        effect.who === 'youAndTargetOpponent'
          ? 'You and target opponent each create'
          : effect.who === 'eachOpponent'
            ? 'Each opponent creates'
            : effect.who === 'targetOpponent'
              ? 'Target opponent creates'
              : 'Create';
      const end = effect.atNextEndStep === true ? ' at the beginning of the next end step.' : '.';
      return `${subject} ${qty} ${desc}${end}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['noTarget', 'targetOpponent', 'targetPlayer', 'targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 701.16: Dynamic-count or target-controller Investigate. */
    schema: z.strictObject({
      kind: z.literal('investigateDynamic'),
      count: z.enum([
        'one',
        'chosenX',
        'opponentsYouHave',
        'nontokenAttackingCreatures',
        'triggeringDamageAmount',
      ]),
      who: z.enum(['you', 'targetController']),
      investigateGate: z.enum(['youControlledTarget', 'creatureDiedThisTurn']).optional(),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const base =
        effect.who === 'targetController'
          ? 'Its controller investigates.'
          : effect.count === 'one'
            ? 'Investigate.'
            : effect.count === 'chosenX'
              ? 'Investigate X times.'
              : effect.count === 'triggeringDamageAmount'
                ? 'Investigate that many times.'
                : effect.count === 'opponentsYouHave'
                  ? 'Investigate X times, where X is the number of opponents you have.'
                  : 'Investigate once for each nontoken attacking creature.';
      return effect.investigateGate === 'youControlledTarget'
        ? `If you controlled it, ${base.toLowerCase()}`
        : effect.investigateGate === 'creatureDiedThisTurn'
          ? `If a creature died this turn, ${base.toLowerCase()}`
          : base;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /**
     * Generalized CR 707.2 / 707.9 token copy creation with full exception
     * modifiers, graveyard/triggering/sweep subjects, optional mana payment,
     * and delayed departure.
     */
    schema: z.strictObject({
      kind: z.literal('createTokenCopyExtended'),
      subject: z.enum([
        'target',
        'triggeringObject',
        'self',
        'eachCreatureTargetPlayerControls',
        'eachCreatureTargetOpponentControls',
        'eachCreatureOpponentsControl',
        'graveyardTarget',
      ]),
      target: TargetSpecSchema,
      count: z.int().min(1).max(6).optional(),
      notLegendary: z.literal(true).optional(),
      grantHaste: z.literal(true).optional(),
      hasteUntilEndOfTurn: z.literal(true).optional(),
      tappedAndAttacking: z.literal(true).optional(),
      addArtifact: z.literal(true).optional(),
      addEnchantment: z.literal(true).optional(),
      addKeyword: KeywordSchema.optional(),
      overridePower: z.int().min(0).max(20).optional(),
      overrideToughness: z.int().min(0).max(20).optional(),
      addSubtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3).optional(),
      delayedDeparture: z
        .enum(['sacrificeAtNextEndStep', 'exileAtNextEndStep', 'exileAtEndOfCombat'])
        .optional(),
      copySelfPlusOneCounters: z.literal(true).optional(),
      exileOtherCreatedTokens: z.literal(true).optional(),
      onlyIfXAtLeast: z.int().min(1).max(20).optional(),
      mayPayMana: ManaCostSchema.optional(),
    }),
    render: (effect, ctx) => {
      const lead =
        effect.mayPayMana !== undefined
          ? `You may pay ${formatManaCost(effect.mayPayMana)}. If you do, create`
          : 'Create';
      const who =
        effect.subject === 'self'
          ? 'this permanent'
          : effect.subject === 'triggeringObject'
            ? 'that permanent'
            : effect.subject === 'eachCreatureTargetPlayerControls'
              ? 'each creature target player controls'
              : effect.subject === 'eachCreatureTargetOpponentControls'
                ? 'each creature target opponent controls'
                : effect.subject === 'eachCreatureOpponentsControl'
                  ? 'each creature your opponents control'
                  : ctx.who(effect.target);
      const qty =
        effect.count !== undefined && effect.count > 1
          ? `${numberWord(effect.count)} tokens that are copies of`
          : "a token that's a copy of";
      return `${lead} ${qty} ${who}.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'noTarget',
        'targetCreature',
        'targetCreatureYouControl',
        'targetPermanentYouControl',
        'targetCardInYourGraveyard',
        'targetCardInAGraveyard',
        'targetPlayer',
        'targetOpponent',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'copyNext' },
    listings: { targetCount: true },
  }),

  defineEffectKind({
    /** CR 701.53: Dynamic-count Incubate (lands you control, cast spell MV, creatures in graveyard). */
    schema: z.strictObject({
      kind: z.literal('incubateDynamic'),
      count: z.enum(['controlledLands', 'castSpellManaValue', 'creaturesInYourGraveyard']),
      times: z.int().min(1).max(2),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) =>
      effect.times === 2
        ? `Incubate X twice, where X is ${effect.count}.`
        : `Incubate X, where X is ${effect.count}.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 701.44: Dynamic-count Amass (attached Equipment, excess damage, graveyard instants/sorceries, creature power). */
    schema: z.strictObject({
      kind: z.literal('amassDynamic'),
      subtype: z.string().regex(SUBTYPE_PATTERN),
      count: z.enum([
        'attachedEquipment',
        'excessDamage',
        'targetGraveyardInstantsSorceries',
        'targetCreaturePower',
      ]),
      who: z.enum(['you', 'targetController']).optional(),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => `Amass ${effect.subtype}s X, where X is ${effect.count}.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Optional-payment reflexive token or Role token creation (Spellbook Vendor, Merry Bards, Unassuming Sage, Killer Service, Ashnod). */
    schema: z.strictObject({
      kind: z.literal('mayPayCreateToken'),
      manaCost: ManaCostSchema.optional(),
      sacrificeKind: z.enum(['token', 'anotherCreature', 'anotherPermanent']).optional(),
      role: z.enum(ROLE_TOKEN_KINDS).optional(),
      roleTarget: TargetSpecSchema.optional(),
      token: Pareto29aTokenKindSchema.optional(),
      count: z.int().min(1).max(6).optional(),
      tapped: z.literal(true).optional(),
    }),
    render: (effect) => {
      const costParts: string[] = [];
      if (effect.manaCost !== undefined) costParts.push(`pay ${formatManaCost(effect.manaCost)}`);
      if (effect.sacrificeKind === 'token') costParts.push('sacrifice a token');
      if (effect.sacrificeKind === 'anotherCreature') costParts.push('sacrifice another creature');
      const reward =
        effect.role !== undefined
          ? `create a ${ROLE_TOKEN_DISPLAY[effect.role].name} Role token attached to target creature you control.`
          : effect.token !== undefined
            ? `create ${effect.count === undefined || effect.count === 1 ? 'a' : numberWord(effect.count)} ${renderDynamicTokenNoun(effect.token, (effect.count ?? 1) > 1, effect.tapped)}.`
            : 'create a token.';
      return `You may ${costParts.join(' and ')}. If you do, ${reward}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['noTarget', 'targetCreature', 'targetCreatureYouControl', 'thatCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Parley — each player reveals top card; for each nonland card revealed, create token; then each player draws a card. */
    schema: z.strictObject({
      kind: z.literal('parleyCreateTokenAndDraw'),
      token: z.enum(['Map', 'Treasure']),
      tapped: z.literal(true).optional(),
    }),
    render: (effect) =>
      `Each player reveals the top card of their library. For each nonland card revealed this way, you create a ${effect.tapped === true ? 'tapped ' : ''}${effect.token} token. Then each player draws a card.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Tempting offer — create X tokens with haste; each opponent may create X; for each who does, create X more. */
    schema: z.strictObject({
      kind: z.literal('temptWithToken'),
      token: Pareto29aTokenBodySchema,
    }),
    render: (effect) =>
      `Create X ${renderDynamicTokenNoun(effect.token, true)}. Each opponent may create X ${renderDynamicTokenNoun(effect.token, true)}. For each opponent who does, create X ${renderDynamicTokenNoun(effect.token, true)}.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
