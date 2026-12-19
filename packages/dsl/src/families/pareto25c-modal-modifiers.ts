/**
 * Pareto 25C general CR-faithful effect family for:
 * - Ascend / City's Blessing conditional replacement & payoff effects (Golden Demise, Vona's Hunger,
 *   Expel from Orazca, Kumena's Awakening, Andúril, Twilight Prophet)
 * - Reusable creature modifier effects not expressible as a single pumpUntilEndOfTurn
 *   (pumpChooseKeywordUntilEndOfTurn, pumpWhileSourceTapped, pumpAdditionalIfControlledSubtype,
 *   pumpAndCreateTokenIfXAtLeast, returnGraveyardCreatureAndShrinkByToughness)
 * - Reusable modal / Entwine / Disguise / Morph effects (opponentSkipsNextUntapStep,
 *   creaturesDontUntapNextUntapStep, opponentLosesLifeEqualToLifeLostThisTurn,
 *   sacrificeArtifactForCounters, exileReturnIfControlledElseToken, maxTribalCountLifeEffect,
 *   destroyEnchantmentAndLoseManaValueLife, eachOpponentSacrificesEnchantment,
 *   putUpToTwoCreaturesFromHandOntoBattlefield, addManaLoseLifeUnlessCitysBlessing)
 */
import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { capitalize, numberWord } from '../text-util';
import {
  GRANTABLE_KEYWORD_PRINT_NAMES,
  GrantableKeywordSchema,
  ManaColorSchema,
  SUBTYPE_PATTERN,
} from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

function formatSigned(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

export const pareto25cModalModifiersFamily = [
  // ---- Ascend / City's Blessing effects ----
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('ascendSweepPump'),
      power: z.int().min(-10).max(10),
      toughness: z.int().min(-10).max(10),
    }),
    render: (effect) => {
      const pt = `${formatSigned(effect.power)}/${formatSigned(effect.toughness)}`;
      return `All creatures get ${pt} until end of turn. If you have the city's blessing, instead only creatures your opponents control get ${pt} until end of turn.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('ascendEachOpponentSacrifices'),
    }),
    render: () =>
      "Each opponent sacrifices a creature of their choice. If you have the city's blessing, instead each opponent sacrifices half the creatures they control of their choice, rounded up.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('ascendBounceOrTopOfLibrary'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "Return target nonland permanent to its owner's hand. If you have the city's blessing, you may put that permanent on top of its owner's library instead.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('ascendUpkeepDraw'),
    }),
    render: () => "Each player draws a card. If you have the city's blessing, instead only you draw a card.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('ascendPutCountersOnTeam'),
      baseCount: z.int().min(1).max(4),
      blessingCount: z.int().min(1).max(6),
    }),
    render: (effect) => {
      const base =
        effect.baseCount === 1 ? 'a +1/+1 counter' : `${numberWord(effect.baseCount)} +1/+1 counters`;
      const upgraded =
        effect.blessingCount === 1 ? 'a +1/+1 counter' : `${numberWord(effect.blessingCount)} +1/+1 counters`;
      return `Put ${base} on each creature you control. If you have the city's blessing, put ${upgraded} on each creature you control instead.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('revealTopToHandAndDrainByManaValue'),
    }),
    render: () =>
      "Reveal the top card of your library and put it into your hand. Each opponent loses X life and you gain X life, where X is that card's mana value.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('addManaLoseLifeUnlessCitysBlessing'),
      produces: z.array(ManaColorSchema).min(2).max(5),
      lifeLoss: z.int().min(1).max(5),
    }),
    render: (effect) => {
      const pips = effect.produces.map((c) => `{${c}}`);
      const list =
        pips.length === 2
          ? `${pips[0]!} or ${pips[1]!}`
          : `${pips.slice(0, -1).join(', ')}, or ${pips.at(-1)!}`;
      return `Add ${list}. If you don't have the city's blessing, you lose ${String(effect.lifeLoss)} life.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // ---- Creature modifier effects ----
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pumpChooseKeywordUntilEndOfTurn'),
      target: TargetSpecSchema,
      power: z.int().min(-10).max(10),
      toughness: z.int().min(-10).max(10),
      firstKeyword: GrantableKeywordSchema,
      secondKeyword: GrantableKeywordSchema,
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const pt = `${formatSigned(effect.power)}/${formatSigned(effect.toughness)}`;
      const k1 = GRANTABLE_KEYWORD_PRINT_NAMES[effect.firstKeyword];
      const k2 = GRANTABLE_KEYWORD_PRINT_NAMES[effect.secondKeyword];
      const rem =
        effect.printedReminder === true &&
        effect.firstKeyword === 'deathtouch' &&
        effect.secondKeyword === 'lifelink'
          ? ' (Any amount of damage a creature with deathtouch deals to a creature is enough to destroy it. Damage dealt by a creature with lifelink also causes its controller to gain that much life.)'
          : '';
      return `Target creature gets ${pt} and gains your choice of ${k1} or ${k2} until end of turn.${rem}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pumpWhileSourceTapped'),
      target: TargetSpecSchema,
      power: z.int().min(-10).max(10),
      toughness: z.int().min(-10).max(10),
    }),
    render: (effect) => {
      const pt = `${formatSigned(effect.power)}/${formatSigned(effect.toughness)}`;
      return `Target creature gets ${pt} for as long as this artifact remains tapped.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pumpNegativeXWithSubtypeBonus'),
      target: TargetSpecSchema,
      subtype: z.string().regex(SUBTYPE_PATTERN),
      bonusPower: z.int().min(-10).max(10),
      bonusToughness: z.int().min(-10).max(10),
    }),
    render: (effect) => {
      const bonus = `${formatSigned(effect.bonusPower)}/${formatSigned(effect.bonusToughness)}`;
      const article = /^[AEIOU]/u.test(effect.subtype) ? 'an' : 'a';
      return `Target creature gets -X/-X until end of turn. That creature gets an additional ${bonus} until end of turn if you controlled ${article} ${effect.subtype} as you cast this spell.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pumpNegativeXAndCreateDemonIfThreshold'),
      target: TargetSpecSchema,
      threshold: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `Target creature gets -X/-X until end of turn. If X was ${String(effect.threshold)} or greater, create a 7/7 black and red Demon creature token.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnGraveyardCreatureAndShrinkByToughness'),
      target: TargetSpecSchema,
      graveyardTarget: z.literal('targetCreatureCardInYourGraveyard'),
    }),
    render: () =>
      'Return target creature card from your graveyard to your hand. Target creature gets -X/-X until end of turn, where X is the toughness of the card returned this way.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // ---- Modal / Entwine / Disguise / Morph reusable effects ----
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('opponentSkipsNextUntapStep'),
    }),
    render: () => 'Each opponent skips their next untap step.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('creaturesDontUntapNextUntapStep'),
      target: TargetSpecSchema,
    }),
    render: () => "Creatures don't untap during target player's next untap step.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('opponentLosesLifeEqualToLifeLostThisTurn'),
      target: TargetSpecSchema,
    }),
    render: () => 'Target opponent loses life equal to the amount of life they lost this turn.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('sacrificeArtifactForCounters'),
      count: z.int().min(1).max(6),
    }),
    render: (effect) => {
      const counters = effect.count === 1 ? 'a +1/+1 counter' : `${numberWord(effect.count)} +1/+1 counters`;
      return `Sacrifice an artifact. If you do, put ${counters} on this creature.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileReturnIfControlledElseDetective'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Exile another target nonland permanent. If you controlled it, return it to the battlefield tapped. Otherwise, its controller creates a 2/2 white and blue Detective creature token.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('maxTribalCountLifeEffect'),
      mode: z.enum(['eachOpponentLoses', 'youGain']),
    }),
    render: (effect) =>
      effect.mode === 'eachOpponentLoses'
        ? 'Each opponent loses X life, where X is the greatest number of creatures you control that have a creature type in common.'
        : 'You gain X life, where X is the greatest number of creatures you control that have a creature type in common.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyEnchantmentAndLoseManaValueLife'),
      target: TargetSpecSchema,
    }),
    render: () => 'Destroy target enchantment an opponent controls. You lose life equal to its mana value.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanentOpponentControls'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachOpponentSacrificesPermanentKind'),
      permanentKind: z.enum(['creature', 'enchantment', 'artifact']),
      who: z.enum(['eachOpponent', 'eachPlayer']),
    }),
    render: (effect) => {
      const subject = effect.who === 'eachOpponent' ? 'Each opponent' : 'Each player';
      const article = effect.permanentKind === 'creature' ? 'a' : 'an';
      return `${capitalize(subject)} sacrifices ${article} ${effect.permanentKind} of their choice.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putUpToNCreaturesFromHandOntoBattlefield'),
      maxCount: z.int().min(1).max(4),
    }),
    render: (effect) =>
      `Put up to ${numberWord(effect.maxCount)} creature cards from your hand onto the battlefield.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('combatDamageTriggersInvestigateUntilEot'),
    }),
    render: () =>
      'Until end of turn, whenever a creature you control deals combat damage to a player, investigate.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('addTwoManaAnyOneColorKeepUntilEot'),
    }),
    render: () =>
      "Add two mana of any one color. Until end of turn, you don't lose this mana as steps and phases end.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
