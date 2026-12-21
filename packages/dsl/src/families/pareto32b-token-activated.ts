/**
 * Pareto 32B — General, CR-faithful effect families for remaining high-leverage
 * `token.create` and `ability.activated` templates:
 *
 * 1. `createTokenExtended` — Generalized CR 111 token creation with dynamic counts
 *    (Domain basic land types, Converge colors spent, attacking/tapped/dead creatures,
 *    damage dealt, graveyard counts, devotion/chroma, life gained, +1/+1 counters put,
 *    sacrificed creature P/T, triggering MV, named-copy counts, Clues, etc.), rich token
 *    bodies (Vehicle/Equipment/Artifact/Enchantment/Legendary/named/quoted-ability tokens),
 *    predefined/special tokens (Treasure, Food, Clue, Blood, Powerstone, Map, Gold, Junk,
 *    Shard, Banana, Heartwood, Vibranium, Mutavault, SturdyShield, Role), conditional gates,
 *    and post-creation riders (haste, delayed sacrifice/exile, counters, attachments).
 * 2. `createTokenCopyAction` — Generalized CR 707.2 / 701.30 token-copy creation (target,
 *    self, triggering permanent, populate, myriad, opponent-creatures, hand/graveyard exile)
 *    with nonlegendary/haste/P-T/color/subtype/keyword overrides and delayed departure.
 * 3. `spellCompositeTokenAction` — Generalized CR multi-step token spells and triggers
 *    coupling zone/combat/destruction actions to token creation.
 * 4. `tokenKeywordAction` — Generalized CR keyword actions (`populate`, `amass`, `incubate`,
 *    `investigate`, `mobilize`) with dynamic counts and riders.
 * 5. `activatedCombatEvasion` — Generalized CR 509.1b / 508.1d evasion, blocking,
 *    defender-waiver, goad, landwalk, and combat restrictions.
 * 6. `activatedDamageShield` — Generalized CR 615 damage prevention, redirection (en-Kor,
 *    Daughter of Autumn, Hazduhr, Razia, Shimian Night Stalker, Shield Dancer, Samite
 *    Alchemist, Cephalid Illusionist, Cho-Arrim Alchemist), and damage doubling.
 * 7. `activatedDynamicPumpOrBurn` — Generalized CR 613.4c / CR 120 dynamic stat pumps,
 *    power/toughness doubling and switching, sacrificed/revealed/defender scaling, life
 *    exchange, and turn-skipping pumps.
 * 8. `activatedPermanentManipulation` — Generalized CR 613 protection, color/type/land
 *    changes, land/token animation, Equipment attachment, control changes/exchanges,
 *    tap-freeze, counter manipulation, face-down, flicker, and dies-return triggers.
 * 9. `activatedCardZoneAction` — Generalized CR 400–406 hand-to-battlefield, library
 *    look/reveal/mill, graveyard-return activations, Advocate graveyard-return bonuses,
 *    spell/ability copying, looting, random discard, Herald tutors, and SNC exile-from-hand
 *    land-fixing activations.
 * 10. `activatedManaExtended` — Generalized CR 605 activated mana abilities with dynamic
 *     counting, activation-count caps/sacrifices, color-matching, or spell-copy riders.
 */
import { z } from 'zod';
import { CardFilterSchema } from '../card-filter';
import { COUNTER_DECLARATIONS, CounterKindSchema } from '../counters';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import {
  BasicLandTypeSchema,
  COLOR_WORDS,
  ColorSchema,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  GrantableKeywordSchema,
  KEYWORD_PRINT_NAMES,
  KeywordSchema,
  ManaColorSchema,
  SUBTYPE_PATTERN,
} from '../vocabulary';
import { defineEffectKind } from './family';
import { ROLE_TOKEN_DISPLAY, ROLE_TOKEN_KINDS } from './pareto26c-tokens-mana';

const noParams = () => [];

function formatSigned(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

function withArticle(noun: string): string {
  return /^[aeiou]/iu.test(noun) ? `an ${noun}` : `a ${noun}`;
}

export const Pareto32bDynamicCountSchema = z.union([
  z.int().min(1).max(20),
  z.literal('chosenX'),
  z.literal('twiceChosenX'),
  z.literal('thatMany'),
  z.literal('basicLandTypes'),
  z.literal('colorsOfManaSpent'),
  z.literal('attackingCreatures'),
  z.literal('creaturesDiedThisTurn'),
  z.literal('tappedCreaturesYouControl'),
  z.literal('opponentsYouHave'),
  z.literal('sourcePower'),
  z.literal('sourceToughness'),
  z.literal('damageDealtToSourceThisTurn'),
  z.literal('artifactsYouControl'),
  z.literal('creaturesYouControl'),
  z.literal('landsYouControl'),
  z.literal('enchantmentsYouControl'),
  z.literal('artifactsAndCreaturesInGraveyard'),
  z.literal('creatureCardsInYourGraveyard'),
  z.literal('landsInYourGraveyard'),
  z.literal('otherCreaturesNamedSelf'),
  z.literal('nontokenSubtypeYouControl'),
  z.literal('lifeGainedThisTurn'),
  z.literal('plusOneCountersPutThisTurn'),
  z.literal('devotionToColor'),
  z.literal('sacrificedCreaturePower'),
  z.literal('sacrificedCreatureToughness'),
  z.literal('triggeringCreatureManaValue'),
  z.literal('cluesYouControl'),
  z.literal('greatestInstantSorceryMvCastThisTurn'),
  z.literal('commanderTax'),
]);

export type Pareto32bDynamicCount = z.infer<typeof Pareto32bDynamicCountSchema>;

export const Pareto32bTokenAbilityPresetSchema = z.enum([
  'cantBlock',
  'canBlockOnlyFlying',
  'cantBeBlocked',
  'regenerateB',
  'diesGain1Life',
  'diesPing1',
  'diesCreateTreasure',
  'tapTargetW',
  'landfallPump10',
  'attackMayMill1',
  'combatDamageDraw1',
  'sacAddC',
  'tapAddG',
  'tapAddRG',
  'tapAddAny',
  'getsPlus1PerBear',
  'returnExiledSelf',
  'doctorSpellsCost1Less',
  'equip2Plus1Plus2',
]);

export type Pareto32bTokenAbilityPreset = z.infer<typeof Pareto32bTokenAbilityPresetSchema>;

export const Pareto32bTokenBodySchema = z.strictObject({
  power: z.union([z.int().min(0).max(20), z.literal('X')]),
  toughness: z.union([z.int().min(0).max(20), z.literal('X')]),
  colors: z.array(ColorSchema).max(5),
  subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3),
  keywords: z.array(KeywordSchema).max(4),
  extraKeywords: z
    .array(
      z.enum([
        'defender',
        'hexproof',
        'shroud',
        'changeling',
        'plainswalk',
        'islandwalk',
        'swampwalk',
        'mountainwalk',
        'forestwalk',
        'training',
        'decayed',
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
  tapped: z.literal(true).optional(),
  tappedAndAttacking: z.literal(true).optional(),
  ability: Pareto32bTokenAbilityPresetSchema.optional(),
  abilityRefName: z.string().min(1).max(60).optional(),
});

export type Pareto32bTokenBody = z.infer<typeof Pareto32bTokenBodySchema>;

export const Pareto32bPredefinedTokenSchema = z.enum([
  'Treasure',
  'Food',
  'Clue',
  'Blood',
  'Powerstone',
  'Map',
  'Gold',
  'Junk',
  'Shard',
  'Banana',
  'Heartwood',
  'Vibranium',
  'Mutavault',
  'SturdyShield',
]);

export type Pareto32bPredefinedToken = z.infer<typeof Pareto32bPredefinedTokenSchema>;

export const Pareto32bTokenSpecSchema = z.union([
  Pareto32bPredefinedTokenSchema,
  z.strictObject({ kind: z.literal('role'), role: z.enum(ROLE_TOKEN_KINDS) }),
  Pareto32bTokenBodySchema,
]);

export type Pareto32bTokenSpec = z.infer<typeof Pareto32bTokenSpecSchema>;

export const Pareto32bTokenConditionSchema = z.enum([
  'controlEquipment',
  'controlTwoOrMorePlains',
  'controlTwoOrMoreIslands',
  'controlTwoOrMoreSwamps',
  'controlTwoOrMoreMountains',
  'controlTwoOrMoreForests',
  'creatureDiedThisTurn',
  'opponentControlsMoreLands',
  'opponentControlsMoreCreatures',
  'dontControlPestToken',
  'castTwoOrMoreSpellsThisTurn',
  'spellKicked',
  'noSpellFromHandThisTurn',
  'opponentCreatureEnteredThisTurn',
  'permanentLeftUnderYourControlThisTurn',
  'controlCreaturePowerGtBase',
  'planeswalkerEnteredThisTurn',
  'playerDiscardedThisTurn',
  'gainedLifeThisTurn',
  'castInstantOrSorceryThisTurn',
  'castNoncreatureThisTurn',
  'noTimeCountersOnSource',
]);

export type Pareto32bTokenCondition = z.infer<typeof Pareto32bTokenConditionSchema>;

function renderTokenSpec(spec: Pareto32bTokenSpec, plural: boolean): string {
  if (typeof spec === 'string') {
    return `${spec} ${plural ? 'tokens' : 'token'}`;
  }
  if ('role' in spec) {
    return `${ROLE_TOKEN_DISPLAY[spec.role]} Role ${plural ? 'tokens' : 'token'}`;
  }
  const colorStr =
    spec.colors.length === 0
      ? 'colorless'
      : spec.colors.length === 1
        ? COLOR_WORDS[spec.colors[0]!]
        : spec.colors.length === 2
          ? `${COLOR_WORDS[spec.colors[0]!]} and ${COLOR_WORDS[spec.colors[1]!]}`
          : `${spec.colors
              .slice(0, -1)
              .map((c) => COLOR_WORDS[c])
              .join(', ')}, and ${COLOR_WORDS[spec.colors.at(-1)!]}`;
  const pt = `${String(spec.power)}/${String(spec.toughness)}`;
  const prefix = `${spec.tapped === true ? 'tapped ' : ''}${spec.legendary === true ? 'legendary ' : ''}`;
  const typeWords = [
    ...(spec.enchantment === true ? ['enchantment'] : []),
    ...(spec.artifact === true ? ['artifact'] : []),
    ...(spec.vehicleCrew !== undefined ? [] : ['creature']),
  ].join(' ');
  const kws = [...spec.keywords.map((k) => KEYWORD_PRINT_NAMES[k]), ...(spec.extraKeywords ?? [])];
  const kwStr = kws.length > 0 ? ` with ${kws.join(', ')}` : '';
  const nameStr = spec.name !== undefined ? ` named ${spec.name}` : '';
  const attackingStr = spec.tappedAndAttacking === true ? ' that are tapped and attacking' : '';
  return `${prefix}${pt} ${colorStr} ${spec.subtypes.join(' ')} ${typeWords} ${plural ? 'tokens' : 'token'}${nameStr}${kwStr}${attackingStr}`;
}

export const pareto32bTokenActivatedFamily = [
  /** 1. Generalized CR 111 token creation with dynamic counts, rich token specs, conditions, and riders. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createTokenExtended'),
      token: Pareto32bTokenSpecSchema,
      orToken: Pareto32bPredefinedTokenSchema.optional(),
      count: Pareto32bDynamicCountSchema,
      countSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      countColor: ColorSchema.optional(),
      dynamicPt: Pareto32bDynamicCountSchema.optional(),
      recipient: z
        .enum(['you', 'targetPlayer', 'targetOpponent', 'eachOpponent', 'eachPlayer', 'triggeringController'])
        .optional(),
      tapped: z.literal(true).optional(),
      tappedAndAttacking: z.literal(true).optional(),
      gainHasteUntilEot: z.literal(true).optional(),
      delayedDeparture: z
        .enum(['sacrificeNextEndStep', 'exileNextEndStep', 'exileEndOfCombat', 'exileWhenSourceLeaves'])
        .optional(),
      putCounterOnTokens: CounterKindSchema.optional(),
      putCounterCount: z
        .union([z.int().min(1).max(10), z.literal('colorsOfManaSpent'), z.literal('cluesYouControl')])
        .optional(),
      thenSourcePlusOneCounter: z.int().min(1).max(4).optional(),
      thenEachOpponentLosesLifePerSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      ifXAtLeast5DestroyOtherCreatures: z.literal(true).optional(),
      attachToSource: z.literal(true).optional(),
      attachToTarget: z.literal(true).optional(),
      tokenCondition: Pareto32bTokenConditionSchema.optional(),
      optional: z.literal(true).optional(),
      printedReminder: z.literal(true).optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect) => {
      const plural = typeof effect.count === 'number' ? effect.count !== 1 : true;
      const countText =
        typeof effect.count === 'number'
          ? effect.count === 1
            ? withArticle(renderTokenSpec(effect.token, false))
            : `${numberWord(effect.count)} ${renderTokenSpec(effect.token, true)}`
          : `X ${renderTokenSpec(effect.token, plural)}`;
      const orClause =
        effect.orToken !== undefined ? ` or ${withArticle(renderTokenSpec(effect.orToken, false))}` : '';
      const lead = effect.optional === true ? 'You may create' : 'Create';
      const haste = effect.gainHasteUntilEot === true ? ' It gains haste until end of turn.' : '';
      const dep =
        effect.delayedDeparture === 'sacrificeNextEndStep'
          ? ' Sacrifice it at the beginning of the next end step.'
          : effect.delayedDeparture === 'exileNextEndStep'
            ? ' Exile it at the beginning of the next end step.'
            : effect.delayedDeparture === 'exileEndOfCombat'
              ? ' Exile it at end of combat.'
              : effect.delayedDeparture === 'exileWhenSourceLeaves'
                ? ' Exile those tokens when this permanent leaves the battlefield.'
                : '';
      return `${lead} ${countText}${orClause}.${haste}${dep}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'noTarget',
        'targetCreature',
        'targetCreatureYouControl',
        'targetCreatureYouDontControl',
        'targetPermanent',
        'targetPermanentYouControl',
        'targetPlayer',
        'targetOpponent',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** 2. Generalized CR 707.2 / 701.30 token-copy creation with characteristic overrides and delayed departure. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createTokenCopyAction'),
      source: z.enum([
        'target',
        'self',
        'triggeringObject',
        'populateCreatureToken',
        'eachCreatureTargetPlayerControls',
        'eachOpponentTargetCreature',
        'exileRandomGraveyardPermanent',
        'exileFromHandArtifactOrCreature',
        'triggeringTokenForOtherPlayer',
      ]),
      count: z.union([z.int().min(1).max(6), z.literal('chosenX'), z.literal('myriadOpponents')]),
      target: TargetSpecSchema.optional(),
      tapped: z.literal(true).optional(),
      tappedAndAttacking: z.literal(true).optional(),
      notLegendary: z.literal(true).optional(),
      gainHaste: z.literal(true).optional(),
      extraKeywords: z.array(GrantableKeywordSchema).min(1).max(3).optional(),
      overridePower: z.int().min(0).max(20).optional(),
      overrideToughness: z.int().min(0).max(20).optional(),
      overrideColors: z.array(ColorSchema).max(5).optional(),
      overrideSubtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3).optional(),
      alsoArtifact: z.literal(true).optional(),
      alsoCreature: z.literal(true).optional(),
      delayedDeparture: z.enum(['sacrificeNextEndStep', 'exileNextEndStep', 'exileEndOfCombat']).optional(),
      onlyIfXAtLeast5: z.literal(true).optional(),
      optionalPayMana: ManaCostSchema.optional(),
      repeatIfLand: z.literal(true).optional(),
      drawCardFirst: z.literal(true).optional(),
    }),
    render: (effect) => {
      const countText =
        effect.count === 'chosenX'
          ? 'X tokens that are copies'
          : effect.count === 1
            ? "a token that's a copy"
            : `${numberWord(typeof effect.count === 'number' ? effect.count : 1)} tokens that are copies`;
      const pay =
        effect.optionalPayMana !== undefined
          ? `You may pay ${formatManaCost(effect.optionalPayMana)}. If you do, create `
          : 'Create ';
      const haste = effect.gainHaste === true ? ' That token gains haste.' : '';
      const dep =
        effect.delayedDeparture === 'sacrificeNextEndStep'
          ? ' Sacrifice it at the beginning of the next end step.'
          : effect.delayedDeparture === 'exileNextEndStep'
            ? ' Exile it at the beginning of the next end step.'
            : effect.delayedDeparture === 'exileEndOfCombat'
              ? ' Exile it at end of combat.'
              : '';
      return `${pay}${countText}.${haste}${dep}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'noTarget',
        'targetCreature',
        'targetCreatureYouControl',
        'targetCreatureYouDontControl',
        'targetPermanent',
        'targetPermanentYouControl',
        'targetPlayer',
        'targetOpponent',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** 3. Generalized multi-step token spells and triggers coupling zone/combat actions to token creation. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('spellCompositeTokenAction'),
      mode: z.enum([
        'eachPlayerMillsXCreateZombiePerCreature',
        'exileXTargetGyCreaturesCreateZombiePerExiled',
        'destroyAllCreaturesCreateTokenPerYourNontoken',
        'destroyTargetFlyingIfColorCreateToken',
        'damageTargetCreatureExcessCreateToken',
        'damageTargetCreatureDelayedDiesCreateToken',
        'eachOpponentSacCreatureCreateTokenPerSac',
        'bounceNonlandIfAttackingCreateToken',
        'loseXLifeCreateXTappedPowerstonesPumpAllMinusArtifacts',
        'destroyUpToXArtifactsIf5CopyDestroyed',
        'gainControlMvXIf5Copy',
        'damagePlayerSacCreatureOrCreateToken',
        'investigateXThenCreateElementalWithClueCounters',
        'preventCombatDamageCreateToken',
        'destroyDamagingCreatureAndCreateToken',
        'millThreeExileTwoCreaturesCreateTotalPowerZombie',
        'exileTargetGyCardCreateToken',
        'gainControlEquipmentCreateGermAttach',
        'damageEachOpponentAndCreateToken',
        'bezaCatchup',
        'convergeTwoFractalsAndLife',
        'dragTheCanal',
        'gnawingCrescendo',
        'destroyCreatureExileInsteadCreateToken',
        'tapTargetCreatureAndCreateToken',
      ]),
      target: TargetSpecSchema.optional(),
      amount: z.int().min(1).max(20).optional(),
      token: Pareto32bTokenSpecSchema.optional(),
      colors: z.array(ColorSchema).min(1).max(5).optional(),
      asCopyZombie33: z.literal(true).optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'eachPlayerMillsXCreateZombiePerCreature':
          return 'Each player mills X cards. For each creature card put into a graveyard this way, you create a tapped 2/2 black Zombie creature token.';
        case 'exileXTargetGyCreaturesCreateZombiePerExiled':
          return 'Exile X target creature cards from your graveyard. For each creature card exiled this way, create a 2/2 black Zombie creature token.';
        case 'destroyAllCreaturesCreateTokenPerYourNontoken':
          return 'Destroy all creatures. Then create a token for each nontoken creature you controlled that was destroyed this way.';
        case 'destroyTargetFlyingIfColorCreateToken':
          return 'Destroy target creature with flying. If that creature was a matching color, create a token.';
        case 'damageTargetCreatureExcessCreateToken':
          return `Deal ${String(effect.amount ?? 4)} damage to target creature. Create tokens equal to excess damage dealt.`;
        case 'damageTargetCreatureDelayedDiesCreateToken':
          return `Deal ${String(effect.amount ?? 3)} damage to target creature. When a creature dealt damage this way dies this turn, create a token.`;
        case 'eachOpponentSacCreatureCreateTokenPerSac':
          return 'Each opponent sacrifices a creature of their choice. Create a token for each creature sacrificed this way.';
        case 'bounceNonlandIfAttackingCreateToken':
          return "Return target nonland permanent to its owner's hand. If it was attacking, create a token.";
        case 'loseXLifeCreateXTappedPowerstonesPumpAllMinusArtifacts':
          return 'You lose X life and create X tapped Powerstone tokens. Then all creatures get -1/-1 until end of turn for each artifact you control.';
        case 'destroyUpToXArtifactsIf5CopyDestroyed':
          return "Destroy up to X target artifacts. If X is 5 or more, for each artifact destroyed this way, create a token that's a copy of it with haste and exile it at the beginning of the next end step.";
        case 'gainControlMvXIf5Copy':
          return "Gain control of target creature with mana value X or less. If X is 5 or more, create a token that's a copy of that creature.";
        case 'damagePlayerSacCreatureOrCreateToken':
          return "That player sacrifices a creature of their choice. If the player can't, you create a token.";
        case 'investigateXThenCreateElementalWithClueCounters':
          return 'Investigate X times, then create a 0/0 blue Elemental creature token with +1/+1 counters equal to the number of Clues you control.';
        case 'preventCombatDamageCreateToken':
          return 'Prevent all combat damage that would be dealt this turn. Create a token.';
        case 'destroyDamagingCreatureAndCreateToken':
          return 'Destroy that creature. Create a token.';
        case 'millThreeExileTwoCreaturesCreateTotalPowerZombie':
          return 'Each player mills three cards. Exile up to two creature cards put into graveyards this way. Create an X/X blue Zombie creature token, where X is their total power.';
        case 'exileTargetGyCardCreateToken':
          return 'Exile target card from a graveyard. Create a token.';
        case 'gainControlEquipmentCreateGermAttach':
          return 'Gain control of target Equipment, then create a 0/0 black Phyrexian Germ creature token and attach that Equipment to it.';
        case 'damageEachOpponentAndCreateToken':
          return `Deal ${String(effect.amount ?? 2)} damage to each opponent. Create a token.`;
        case 'bezaCatchup':
          return 'Create a Treasure token if an opponent controls more lands than you, gain 4 life if an opponent has more life than you, create two 1/1 blue Fish creature tokens if an opponent controls more creatures than you, and draw a card if an opponent has more cards in hand than you.';
        case 'convergeTwoFractalsAndLife':
          return 'Create two 0/0 green and blue Fractal creature tokens. Put X +1/+1 counters on each of them and you gain X life, where X is the number of colors of mana spent to cast this spell.';
        case 'dragTheCanal':
          return 'Create a 2/2 white and blue Detective creature token. If a creature died this turn, you gain 2 life, surveil 2, then investigate.';
        case 'gnawingCrescendo':
          return 'Creatures you control get +2/+0 until end of turn. Whenever a nontoken creature you control dies this turn, create a 1/1 black Rat creature token that cannot block.';
        case 'destroyCreatureExileInsteadCreateToken':
          return 'Exile that creature and create a token.';
        case 'tapTargetCreatureAndCreateToken':
          return 'Tap this creature and create a token.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'noTarget',
        'targetCreature',
        'targetCreatureYouControl',
        'targetCreatureYouDontControl',
        'targetPermanent',
        'targetPermanentYouControl',
        'targetArtifactOrEnchantment',
        'targetPlayer',
        'targetOpponent',
        'targetCardInYourGraveyard',
        'anyTarget',
      ],
      checkParams: noParams,
    },
    listings: { anyNumberTarget: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** 4. Generalized CR keyword actions (`populate`, `amass`, `incubate`, `investigate`, `mobilize`). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('tokenKeywordAction'),
      action: z.enum(['populate', 'amass', 'incubate', 'investigate', 'mobilize']),
      count: z.union([
        z.int().min(1).max(20),
        z.literal('chosenX'),
        z.literal('equipmentAttached'),
        z.literal('instantSorceryInGy'),
        z.literal('creaturesInGy'),
        z.literal('excessDamage'),
      ]),
      amassSubtype: z.enum(['Orc', 'Zombie', 'Sliver']).optional(),
      tappedAndAttacking: z.literal(true).optional(),
      gainHaste: z.literal(true).optional(),
      sacrificeAtEndStep: z.literal(true).optional(),
      onlyIfCreatureDiedThisTurn: z.literal(true).optional(),
      millFirst: z.int().min(1).max(6).optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect) => {
      const n = typeof effect.count === 'number' ? String(effect.count) : 'X';
      switch (effect.action) {
        case 'populate':
          return effect.count === 1 ? 'Populate.' : `Populate ${n} times.`;
        case 'amass':
          return `Amass ${effect.amassSubtype ?? 'Orc'}s ${n}.`;
        case 'incubate':
          return `Incubate ${n}.`;
        case 'investigate':
          return effect.count === 1 ? 'Investigate.' : `Investigate ${n} times.`;
        case 'mobilize':
          return `Mobilize ${n}.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'noTarget',
        'targetPlayer',
        'targetOpponent',
        'targetCreature',
        'targetPermanent',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** 5. Generalized CR 509.1b / 508.1d evasion, blocking, defender-waiver, goad, and landwalk activations. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('activatedCombatEvasion'),
      mode: z.enum([
        'cantBeBlockedByPowerOrLess',
        'cantBeBlockedThisTurn',
        'pumpAndCanAttackAsThoughNoDefender',
        'loseDefenderAndBecomeSubtype',
        'creaturesWithMvXCantAttackOrBlock',
        'creaturesTargetPlayerControlsAttackIfAble',
        'loseKeywordUntilEot',
        'goadAndDrawWhenAttacksOpponent',
        'creaturesWithToughnessGtPowerCantBlock',
        'mustBlockSourceIfAble',
        'gainLandwalkUntilEot',
        'tapTargetBlockingSource',
      ]),
      target: TargetSpecSchema.optional(),
      maxPower: z.int().min(0).max(10).optional(),
      orWalls: z.literal(true).optional(),
      power: z.int().min(-10).max(10).optional(),
      toughness: z.int().min(-10).max(10).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      keyword: GrantableKeywordSchema.optional(),
      landType: BasicLandTypeSchema.optional(),
      chosenBasicLandTypeNextUpkeep: z.literal(true).optional(),
      sacrificedLandTypes: z.literal(true).optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'cantBeBlockedByPowerOrLess':
          return `Can't be blocked by creatures with power ${String(effect.maxPower ?? 2)} or less${effect.orWalls === true ? ' and/or Walls' : ''} this turn.`;
        case 'cantBeBlockedThisTurn':
          return "Can't be blocked this turn.";
        case 'pumpAndCanAttackAsThoughNoDefender':
          return `This creature gets ${formatSigned(effect.power ?? 0)}/${formatSigned(effect.toughness ?? 0)} until end of turn and can attack this turn as though it didn't have defender.`;
        case 'loseDefenderAndBecomeSubtype':
          return `This creature loses defender and becomes ${withArticle(effect.subtype ?? 'Human')} until end of turn.`;
        case 'creaturesWithMvXCantAttackOrBlock':
          return "Each creature with mana value X can't attack or block this turn.";
        case 'creaturesTargetPlayerControlsAttackIfAble':
          return 'Creatures target player controls attack this turn if able.';
        case 'loseKeywordUntilEot':
          return `This creature loses ${effect.keyword !== undefined ? GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword] : 'trample'} until end of turn.`;
        case 'goadAndDrawWhenAttacksOpponent':
          return 'Goad target creature. Whenever that creature attacks one of your opponents this turn, you draw a card.';
        case 'creaturesWithToughnessGtPowerCantBlock':
          return "Each creature with toughness greater than its power can't block this turn.";
        case 'mustBlockSourceIfAble':
          return 'Target creature blocks this creature this turn if able.';
        case 'gainLandwalkUntilEot':
          return `Gains ${effect.landType !== undefined ? `${effect.landType.toLowerCase()}walk` : 'landwalk'} until end of turn.`;
        case 'tapTargetBlockingSource':
          return 'Tap target creature blocking this creature.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'noTarget',
        'selfCreature',
        'targetCreature',
        'targetCreatureYouControl',
        'targetCreatureYouDontControl',
        'targetPlayer',
        'targetOpponent',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** 6. Generalized CR 615 damage prevention, redirection (en-Kor, Razia, Alchemist), and damage doubling. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('activatedDamageShield'),
      mode: z.enum([
        'redirectNextDamageFromSelfToTarget',
        'redirectNextDamageFromTargetToSelf',
        'redirectNextDamageFromTargetToTarget',
        'redirectAllDamageFromTargetAttackerToSelf',
        'reflectNextCombatDamageFromAttackerToItself',
        'preventNextDamageToTargetAndTapFreezing',
        'preventAllCombatDamageToAndByTarget',
        'preventNextDamageFromChosenSourceGainLife',
        'doubleDamageToOpponentsThisTurn',
      ]),
      amount: z.union([z.int().min(1).max(20), z.literal('chosenX')]).optional(),
      target: TargetSpecSchema.optional(),
      secondTarget: TargetSpecSchema.optional(),
    }),
    render: (effect) => {
      const amt = effect.amount === 'chosenX' ? 'X' : String(effect.amount ?? 1);
      switch (effect.mode) {
        case 'redirectNextDamageFromSelfToTarget':
          return `The next ${amt} damage that would be dealt to this creature this turn is dealt to target creature you control instead.`;
        case 'redirectNextDamageFromTargetToSelf':
          return `The next ${amt} damage that would be dealt to target creature this turn is dealt to this creature instead.`;
        case 'redirectNextDamageFromTargetToTarget':
          return `The next ${amt} damage that would be dealt to target creature you control this turn is dealt to another target creature instead.`;
        case 'redirectAllDamageFromTargetAttackerToSelf':
          return 'All damage that would be dealt to you this turn by target attacking creature is dealt to this creature instead.';
        case 'reflectNextCombatDamageFromAttackerToItself':
          return 'The next time target attacking creature would deal combat damage to this creature this turn, that creature deals that damage to itself instead.';
        case 'preventNextDamageToTargetAndTapFreezing':
          return `Prevent the next ${amt} damage that would be dealt this turn to target creature you control. Tap that creature. It doesn't untap during your next untap step.`;
        case 'preventAllCombatDamageToAndByTarget':
          return 'Prevent all combat damage that would be dealt to and dealt by target creature you control this turn.';
        case 'preventNextDamageFromChosenSourceGainLife':
          return 'The next time a source of your choice would deal damage to you this turn, prevent that damage. You gain life equal to the damage prevented this way.';
        case 'doubleDamageToOpponentsThisTurn':
          return 'If a source you control would deal damage to an opponent this turn, it deals double that damage to that player instead.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'noTarget',
        'selfCreature',
        'targetCreature',
        'targetCreatureYouControl',
        'targetCreatureYouDontControl',
        'targetPermanent',
        'targetPlayer',
        'targetOpponent',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** 7. Generalized CR 613.4c / CR 120 dynamic stat pumps, doubling/switching, burn, and life exchange. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('activatedDynamicPumpOrBurn'),
      mode: z.enum([
        'doubleSelfPt',
        'doubleSelfPower',
        'switchAllCreaturesPt',
        'pumpSelfPerCount',
        'pumpAttackingPerCount',
        'pumpSubtypeUntilEot',
        'dealDamageEqualToSourcePower',
        'dealDamageEqualToSacrificedPower',
        'dealDamagePerRevealedColorInHand',
        'eachOpponentLosesLifePerCount',
        'sacrificedColorConditionalDamageOrDraw',
        'randomDiscardConditionalDamage',
        'targetPlayerLosesLifeAndRevealsHand',
        'exchangeOpponentLifeWithSelfToughness',
        'targetDamagedBySelfLosesLife',
        'pumpSelfOrCountersIfControlNames',
        'pumpSelfAndSkipNextTurn',
        'dealDamageAndGainLife',
        'dealDamagePerSubtype',
      ]),
      countSource: z
        .enum([
          'cardsInHand',
          'permanentCardsInGy',
          'sacrificedPower',
          'attackingCreatures',
          'sourcePower',
          'creaturesWithDefenderYouControl',
          'shrinesYouControl',
        ])
        .optional(),
      power: z.int().min(-10).max(10).optional(),
      toughness: z.int().min(-10).max(10).optional(),
      amount: z.int().min(1).max(20).optional(),
      altAmount: z.int().min(1).max(20).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      color: ColorSchema.optional(),
      attackingOnly: z.literal(true).optional(),
      youControlOnly: z.literal(true).optional(),
      revealRandomCard: z.literal(true).optional(),
      requiredNames: z.array(z.string().min(1).max(60)).min(1).max(3).optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'doubleSelfPt':
          return "Double this creature's power and toughness until end of turn.";
        case 'doubleSelfPower':
          return "Double this creature's power until end of turn.";
        case 'switchAllCreaturesPt':
          return "Switch each creature's power and toughness until end of turn.";
        case 'pumpSelfPerCount':
          return 'This creature gets +X/+0 or +X/+X until end of turn.';
        case 'pumpAttackingPerCount':
          return 'Attacking creatures get +X/+0 or +X/+X until end of turn.';
        case 'pumpSubtypeUntilEot':
          return `${effect.attackingOnly === true ? 'Attacking ' : ''}${effect.subtype ?? 'Dragon'} creatures get ${formatSigned(effect.power ?? 1)}/${formatSigned(effect.toughness ?? 1)} until end of turn.`;
        case 'dealDamageEqualToSourcePower':
          return 'This creature deals damage equal to its power to target.';
        case 'dealDamageEqualToSacrificedPower':
          return "This creature deals damage equal to the sacrificed creature's power to any target.";
        case 'dealDamagePerRevealedColorInHand':
          return 'Reveal any number of matching cards in your hand. This creature deals X damage to any target.';
        case 'eachOpponentLosesLifePerCount':
          return 'Each opponent loses X life.';
        case 'sacrificedColorConditionalDamageOrDraw':
          return 'Deal 2 damage to any target if the sacrificed creature was red. Draw a card if it was black.';
        case 'randomDiscardConditionalDamage':
          return `Deal ${String(effect.amount ?? 2)} damage to any target, or ${String(effect.altAmount ?? 4)} if the discarded card was multicolored.`;
        case 'targetPlayerLosesLifeAndRevealsHand':
          return `Target player loses ${String(effect.amount ?? 1)} life and reveals ${effect.revealRandomCard === true ? 'a card at random from ' : ''}their hand.`;
        case 'exchangeOpponentLifeWithSelfToughness':
          return "Exchange target opponent's life total with this creature's toughness.";
        case 'targetDamagedBySelfLosesLife':
          return `Target player dealt damage by this creature this turn loses ${String(effect.amount ?? 1)} life.`;
        case 'pumpSelfOrCountersIfControlNames':
          return `This creature gets ${formatSigned(effect.power ?? 2)}/${formatSigned(effect.toughness ?? 2)} until end of turn, or put two +1/+1 counters on it instead.`;
        case 'pumpSelfAndSkipNextTurn':
          return `This creature gets ${formatSigned(effect.power ?? 3)}/${formatSigned(effect.toughness ?? 3)} until end of turn. You skip your next turn.`;
        case 'dealDamageAndGainLife':
          return `Deal ${String(effect.amount ?? 2)} damage to target creature. You gain ${String(effect.altAmount ?? 2)} life.`;
        case 'dealDamagePerSubtype':
          return `Deal X damage to target, where X is the number of ${effect.subtype ?? 'Shrine'}s you control.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'noTarget',
        'selfCreature',
        'anyTarget',
        'targetCreature',
        'targetCreatureYouControl',
        'targetCreatureYouDontControl',
        'targetPermanent',
        'targetPlayer',
        'targetOpponent',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** 8. Generalized CR 613 permanent manipulation: protection, colors/types, animation, control, freeze, counters, flicker. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('activatedPermanentManipulation'),
      mode: z.enum([
        'gainProtectionUntilEot',
        'gainProtectionFromEverythingUntilNextTurn',
        'becomeColorUntilEot',
        'becomeArtifactIndefinitely',
        'becomeBasicLandTypeIndefinitely',
        'animateTargetLand',
        'animateTargetToken',
        'attachTargetEquipmentToSelf',
        'targetPlayerGainsControlOfTarget',
        'exchangeControlOfTwoTargets',
        'gainControlWhileEnchanted',
        'tapUnlessPaysLife',
        'tapFreezeWhileSourceTapped',
        'buffWhileSourceTapped',
        'destroyAllWithSameMvAsSacrificed',
        'putCounterOnTargetAndGrantAbility',
        'removeCounterFromTarget',
        'putSelfFaceDown',
        'regenerateAndPutMinusOneCounter',
        'returnSelfAndTargetGySubtypeToHand',
        'returnToBattlefieldWhenDiesThisTurn',
        'flickerTargetTapped',
        'putOnTopOfLibrary',
        'returnTargetLandYouControlToHand',
        'coinFlipBounceOrSacrifice',
        'arcumDagsson',
        'untapTargetPermanent',
        'regenerateTarget',
        'putLoyaltyCounterOnPlaneswalker',
        'destroyAllExceptSelfNoRegen',
      ]),
      target: TargetSpecSchema.optional(),
      secondTarget: TargetSpecSchema.optional(),
      color: ColorSchema.optional(),
      chosenColor: z.literal(true).optional(),
      chosenCardType: z.literal(true).optional(),
      fromPermanentColors: z.literal(true).optional(),
      inAddition: z.literal(true).optional(),
      basicLandType: BasicLandTypeSchema.optional(),
      power: z.int().min(0).max(20).optional(),
      toughness: z.int().min(0).max(20).optional(),
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3).optional(),
      keywords: z.array(GrantableKeywordSchema).min(1).max(4).optional(),
      counter: CounterKindSchema.optional(),
      lifeAmount: z.int().min(1).max(10).optional(),
      tappedReturn: z.literal(true).optional(),
      untilEndOfTurn: z.literal(true).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      grantedAbilityPreset: z
        .enum(['cantLoseGame', 'removeMatrixRegenerate', 'doublePlusOneCounters', 'combatDamageDestroy'])
        .optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'gainProtectionUntilEot':
          return `Gains protection from ${effect.color !== undefined ? COLOR_WORDS[effect.color] : effect.chosenCardType === true ? 'the card type of your choice' : 'the color of your choice'} until end of turn.`;
        case 'gainProtectionFromEverythingUntilNextTurn':
          return 'You gain protection from everything until your next turn.';
        case 'becomeColorUntilEot':
          return `Becomes ${effect.color !== undefined ? COLOR_WORDS[effect.color] : 'blue'}${effect.inAddition === true ? ' in addition to its other colors' : ''} until end of turn.`;
        case 'becomeArtifactIndefinitely':
          return 'Target permanent becomes an artifact in addition to its other types.';
        case 'becomeBasicLandTypeIndefinitely':
          return `Target land becomes ${withArticle(effect.basicLandType ?? 'Forest')}.`;
        case 'animateTargetLand':
          return `Target land becomes a ${String(effect.power ?? 2)}/${String(effect.toughness ?? 2)} creature${effect.untilEndOfTurn === true ? ' until end of turn' : ''}. It's still a land.`;
        case 'animateTargetToken':
          return `Until end of turn, target token you control becomes a ${String(effect.power ?? 4)}/${String(effect.toughness ?? 4)} creature in addition to its other colors and types.`;
        case 'attachTargetEquipmentToSelf':
          return 'Attach target Equipment you control to this creature.';
        case 'targetPlayerGainsControlOfTarget':
          return 'Target player gains control of target artifact, creature, or land you control.';
        case 'exchangeControlOfTwoTargets':
          return 'Exchange control of two target nonlegendary creatures.';
        case 'gainControlWhileEnchanted':
          return 'Gain control of target creature for as long as that creature is enchanted.';
        case 'tapUnlessPaysLife':
          return `Tap target creature unless its controller pays ${String(effect.lifeAmount ?? 2)} life.`;
        case 'tapFreezeWhileSourceTapped':
          return "Tap target permanent. It doesn't untap during its controller's untap step for as long as this creature remains tapped.";
        case 'buffWhileSourceTapped':
          return `Target creature gets ${formatSigned(effect.power ?? 2)}/${formatSigned(effect.toughness ?? 2)} for as long as this creature remains tapped.`;
        case 'destroyAllWithSameMvAsSacrificed':
          return 'Destroy each creature with the same mana value as the sacrificed creature.';
        case 'putCounterOnTargetAndGrantAbility':
          return 'Put a counter on target permanent and grant it an ability.';
        case 'removeCounterFromTarget':
          return `Remove a ${effect.counter !== undefined ? COUNTER_DECLARATIONS[effect.counter].printName : '-1/-1'} counter from target creature.`;
        case 'putSelfFaceDown':
          return 'Turn this creature face down.';
        case 'regenerateAndPutMinusOneCounter':
          return 'Regenerate this creature. When it regenerates this way, put a -1/-1 counter on it.';
        case 'returnSelfAndTargetGySubtypeToHand':
          return `Return this creature to its owner's hand and return target ${effect.subtype ?? 'Griffin'} card from your graveyard to your hand.`;
        case 'returnToBattlefieldWhenDiesThisTurn':
          return `When target creature dies this turn, return that card to the battlefield${effect.tappedReturn === true ? ' tapped' : ''} under your control.`;
        case 'flickerTargetTapped':
          return "Exile another target creature, then return it to the battlefield tapped under its owner's control.";
        case 'putOnTopOfLibrary':
          return "Put target creature on top of its owner's library.";
        case 'returnTargetLandYouControlToHand':
          return "Return a tapped land you control to its owner's hand.";
        case 'coinFlipBounceOrSacrifice':
          return "Flip a coin. If you win the flip, return this creature to its owner's hand. If you lose the flip, sacrifice this creature.";
        case 'arcumDagsson':
          return "Target artifact creature's controller sacrifices it. That player may search their library for a noncreature artifact card, put it onto the battlefield, then shuffle.";
        case 'untapTargetPermanent':
          return 'Untap target permanent.';
        case 'regenerateTarget':
          return 'Regenerate target creature.';
        case 'putLoyaltyCounterOnPlaneswalker':
          return 'Put a loyalty counter on target planeswalker.';
        case 'destroyAllExceptSelfNoRegen':
          return "Destroy all creatures except this creature. They can't be regenerated.";
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'noTarget',
        'selfCreature',
        'selfPermanent',
        'targetCreature',
        'targetCreatureYouControl',
        'targetCreatureYouDontControl',
        'targetPermanent',
        'targetPermanentYouControl',
        'targetArtifactOrEnchantment',
        'targetCardInYourGraveyard',
        'targetPlayer',
        'targetOpponent',
      ],
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** 9. Generalized CR 400–406 hand, library, graveyard, exile, and stack-copy activated zone actions. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('activatedCardZoneAction'),
      mode: z.enum([
        'putCardFromHandOntoBattlefield',
        'lookTopMayExile',
        'targetOpponentExilesTopMayPlayThisTurn',
        'lookTopOfTargetPlayerLibrary',
        'lookTopRevealMatchingToHandRestBottom',
        'lookTopXPutBackAnyOrder',
        'revealUntilBasicLandToHandRestGy',
        'millOneLandToHandLessonGainLife',
        'returnSelfFromGraveyard',
        'returnRandomSubtypeFromGyToBattlefield',
        'returnTargetExiledFlashbackToHand',
        'returnGyPermanentsPutThereThisTurn',
        'returnOpponentGyCardsAndBonus',
        'copyTargetSpell',
        'copyTargetAbility',
        'targetPlayerDrawsAndDiscards',
        'targetPlayerDiscardsXAtRandom',
        'targetPlayerSearchesBasicLandTapped',
        'heraldSearchNamedToBattlefield',
        'counterTargetAbility',
        'nextInstantOrSorceryCostsXLess',
        'endTheTurn',
        'priestOfForgottenGods',
        'exileFromHandGrantLandTripleMana',
        'castTargetInstantOrSorceryFromGy',
      ]),
      count: z.int().min(1).max(10).optional(),
      secondCount: z.int().min(1).max(10).optional(),
      cardFilter: CardFilterSchema.optional(),
      snowOnly: z.literal(true).optional(),
      manaColors: z.array(ManaColorSchema).min(1).max(5).optional(),
      target: TargetSpecSchema.optional(),
      secondTarget: TargetSpecSchema.optional(),
      cardName: z.string().min(1).max(60).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      destination: z.enum(['battlefield', 'hand']).optional(),
      tapped: z.literal(true).optional(),
      plusOneCounters: z.int().min(1).max(5).optional(),
      finalityCounter: z.literal(true).optional(),
      sacrificeNextEndStep: z.literal(true).optional(),
      returnSelfToHandIfDo: z.literal(true).optional(),
      mvEqualsX: z.literal(true).optional(),
      exileOne: z.literal(true).optional(),
      toBattlefield: z.literal(true).optional(),
      bonus: z
        .enum(['destroyTargetAttacking', 'returnOwnGyCreature', 'destroyTargetArtifactOrEnchantment'])
        .optional(),
    }),
    render: (effect, ctx) => {
      switch (effect.mode) {
        case 'putCardFromHandOntoBattlefield': {
          const cardPhrase =
            effect.cardFilter === undefined ? 'a card' : ctx.cardFilterPhrase(effect.cardFilter);
          const mvClause = effect.mvEqualsX === true ? ' with mana value X' : '';
          const sacClause =
            effect.sacrificeNextEndStep === true
              ? ' Sacrifice it at the beginning of the next end step.'
              : '';
          const returnClause =
            effect.returnSelfToHandIfDo === true
              ? ` If you do, return this ${ctx.sourceKind ?? 'creature'} to its owner's hand.`
              : '';
          return `You may put ${cardPhrase}${mvClause} from your hand onto the battlefield.${sacClause}${returnClause}`;
        }
        case 'lookTopMayExile':
          return 'Look at the top card of your library. You may exile that card.';
        case 'targetOpponentExilesTopMayPlayThisTurn':
          return 'Target opponent exiles the top card of their library. Until end of turn, you may play that card.';
        case 'lookTopOfTargetPlayerLibrary':
          return `Look at the top ${numberWord(effect.count ?? 3)} cards of target player's library${effect.exileOne === true ? ', then exile one of them' : ''}.`;
        case 'lookTopRevealMatchingToHandRestBottom':
          return `Look at the top ${numberWord(effect.count ?? 3)} cards of your library. You may reveal a matching card from among them and put it into your ${effect.toBattlefield === true ? 'battlefield' : 'hand'}.`;
        case 'lookTopXPutBackAnyOrder':
          return 'Look at the top X cards of your library, then put them back in any order.';
        case 'revealUntilBasicLandToHandRestGy':
          return 'Reveal cards from the top of your library until you reveal a basic land card. Put that card into your hand and all other cards revealed this way into your graveyard.';
        case 'millOneLandToHandLessonGainLife':
          return 'Mill a card. You may put a land card milled this way into your hand. You gain 2 life if a Lesson card is milled this way.';
        case 'returnSelfFromGraveyard':
          return effect.destination === 'hand'
            ? 'Return this card from your graveyard to your hand.'
            : `Return this card from your graveyard to the battlefield${effect.tapped === true ? ' tapped' : ''}.`;
        case 'returnRandomSubtypeFromGyToBattlefield':
          return `Return a ${effect.subtype ?? 'Zombie'} creature card at random from your graveyard to the battlefield.`;
        case 'returnTargetExiledFlashbackToHand':
          return 'Return target card with flashback you own from exile to your hand.';
        case 'returnGyPermanentsPutThereThisTurn':
          return 'Return to the battlefield tapped all artifact, creature, enchantment, and land cards in your graveyard that were put there from the battlefield this turn.';
        case 'returnOpponentGyCardsAndBonus':
          return `Return ${numberWord(effect.count ?? 2)} target cards from an opponent's graveyard to their hand.`;
        case 'copyTargetSpell':
          return 'Copy target instant or sorcery spell. You may choose new targets for the copy.';
        case 'copyTargetAbility':
          return 'Copy target activated or triggered ability you control. You may choose new targets for the copy.';
        case 'targetPlayerDrawsAndDiscards':
          return `Target player draws ${numberWord(effect.count ?? 2)} cards, then discards ${numberWord(effect.secondCount ?? 2)} cards.`;
        case 'targetPlayerDiscardsXAtRandom':
          return 'Target player discards X cards at random.';
        case 'targetPlayerSearchesBasicLandTapped':
          return 'Target player searches their library for a basic land card, puts it onto the battlefield tapped, then shuffles.';
        case 'heraldSearchNamedToBattlefield':
          return `Search your library for a card named ${effect.cardName ?? 'Empyrial Archangel'}, put it onto the battlefield, then shuffle.`;
        case 'counterTargetAbility':
          return 'Counter target activated ability.';
        case 'nextInstantOrSorceryCostsXLess':
          return 'The next instant or sorcery spell you cast this turn costs {X} less to cast.';
        case 'endTheTurn':
          return 'The player whose turn it is may end the turn.';
        case 'priestOfForgottenGods':
          return 'Any number of target players each lose 2 life and sacrifice a creature of their choice. You add {B}{B} and draw a card.';
        case 'exileFromHandGrantLandTripleMana':
          return 'Target land gains a mana ability until this card is cast from exile. You may cast this card for as long as it remains exiled.';
        case 'castTargetInstantOrSorceryFromGy':
          return 'You may cast target instant or sorcery card from your graveyard this turn.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'noTarget',
        'targetCreature',
        'targetCreatureYouControl',
        'targetPermanent',
        'targetPermanentYouControl',
        'targetArtifactOrEnchantment',
        'targetPlayer',
        'targetOpponent',
        'targetCardInYourGraveyard',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** 10. Generalized CR 605 activated mana abilities with dynamic counting, caps, or riders. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('activatedManaExtended'),
      mode: z.enum([
        'addColorForEachDifferentPower',
        'addManaSacrificeIfFourActivations',
        'addManaUpToNTimes',
        'addOneAnyColorAndBecomeThatColor',
        'addXInColorCombinationOfSourcePower',
        'revealPower5FromHandAddGPerCard',
        'millCardAddManaPerColoredPips',
        'exileSelfAddManaAndCopyNextSpell',
        'addThreeAnyOneColorAfterTurnSix',
      ]),
      colors: z.array(ManaColorSchema).min(1).max(5).optional(),
      maxActivations: z.int().min(1).max(10).optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'addColorForEachDifferentPower':
          return 'Choose a color. Add one mana of that color for each different power among creatures you control.';
        case 'addManaSacrificeIfFourActivations':
          return `Add {${effect.colors?.[0] ?? 'B'}}. If this ability has been activated four or more times this turn, sacrifice this creature at the beginning of the next end step.`;
        case 'addManaUpToNTimes':
          return `Add ${(effect.colors ?? ['B', 'R']).map((c) => `{${c}}`).join(' or ')}.`;
        case 'addOneAnyColorAndBecomeThatColor':
          return 'Add one mana of any color. This creature becomes that color until end of turn.';
        case 'addXInColorCombinationOfSourcePower':
          return `Add X mana in any combination of ${(effect.colors ?? ['U', 'R']).map((c) => `{${c}}`).join(' and/or ')}, where X is this creature's power.`;
        case 'revealPower5FromHandAddGPerCard':
          return 'Reveal any number of creature cards with power 5 or greater from your hand. Add {G} for each card revealed this way.';
        case 'millCardAddManaPerColoredPips':
          return "For each colored mana symbol in the milled card's mana cost, add one mana of that color.";
        case 'exileSelfAddManaAndCopyNextSpell':
          return `Add {${effect.colors?.[0] ?? 'U'}}. When you next cast an instant or sorcery spell this turn, copy that spell.`;
        case 'addThreeAnyOneColorAfterTurnSix':
          return 'Add three mana of any one color.';
      }
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
