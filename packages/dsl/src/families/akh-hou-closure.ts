/**
 * General CR-faithful effect family closing Amonkhet / Hour of Devastation (`akh-hou`,
 * including Amonkhet Invocations and Planeswalker Deck exclusives) with reusable mechanics:
 * - Game-history cast-from-hand win or library-tuck + life gain (`winIfCastFromHandAndCastSameNameBeforeElseTuckAndGainLife`)
 * - Until-your-next-turn source damage prevention (`preventAllDamageFromTargetPermanentUntilNextTurn`)
 * - Triggered spell/ability counter (`counterTriggeringSpellOrAbility`)
 * - Graveyard reanimation with added color and subtype (`returnTargetCreatureFromGraveyardAsColorSubtype`)
 * - Top-of-library land or MV-bounded-by-source-counters creature put (`lookTopPutLandOrCreatureWithinSourceCounters`)
 * - Upkeep/triggered tap-self unless sacrificing matching permanent (`tapSelfUnlessSacrificeMatching`)
 * - Opponent library exile until nonland, free cast until EOT (`opponentExilesTopUntilNonlandCastFreeUntilEndOfTurn`)
 * - Mass opponent hand exile (`eachOpponentExilesFromHand`)
 * - Opponent-only any-target damage (`dealDamageToOpponentOrOpponentsCreatureOrPlaneswalker`)
 * - Top-of-library MV-match spell counter (`revealTopAndCounterTriggeringSpellIfSameManaValue`)
 * - Single-target spell retargeting (`changeSingleTargetOfTargetSpell`)
 * - Damage with recipient pay-to-copy chain (`dealDamageTargetMayPayToCopySpell`)
 * - Kicker-upgraded self-to-global sweeper (`destroyAllYourMatchingOrAllIfKicked`)
 */
import { z } from 'zod';
import { CardFilterSchema } from '../card-filter';
import { CounterKindSchema } from '../counters';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import { COLOR_WORDS, ColorSchema, SUBTYPE_PATTERN } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const ORDINAL_WORDS: readonly string[] = [
  '',
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
];

function ordinalWord(n: number): string {
  return ORDINAL_WORDS[n] ?? `${String(n)}th`;
}

function pluralTypeNoun(filter: z.infer<typeof CardFilterSchema>): string {
  const ct = filter.cardTypes?.[0];
  if (ct === 'land') return 'lands';
  if (ct === 'creature') return 'creatures';
  if (ct === 'artifact') return 'artifacts';
  if (ct === 'enchantment') return 'enchantments';
  if (ct === 'planeswalker') return 'planeswalkers';
  return 'permanents';
}

function singularTypeNoun(filter: z.infer<typeof CardFilterSchema>): string {
  const ct = filter.cardTypes?.[0];
  if (ct === 'land') return 'land';
  if (ct === 'creature') return 'creature';
  if (ct === 'artifact') return 'artifact';
  if (ct === 'enchantment') return 'enchantment';
  if (ct === 'planeswalker') return 'planeswalker';
  return 'permanent';
}

export const akhHouClosureFamily = [
  // 1. Cast-from-hand game-history win, else tuck Nth from top and gain life (Approach of the Second Sun).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('winIfCastFromHandAndCastSameNameBeforeElseTuckAndGainLife'),
      libraryPositionFromTop: z.int().min(1).max(20),
      lifeGain: z.int().min(1).max(20),
    }),
    render: (effect, ctx) =>
      `If this spell was cast from your hand and you've cast another spell named ${ctx.cardName} this game, you win the game. Otherwise, put ${ctx.cardName} into its owner's library ${ordinalWord(effect.libraryPositionFromTop)} from the top and you gain ${String(effect.lifeGain)} life.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 2. Until your next turn, prevent all damage target permanent would deal (Gideon of the Trials +1).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('preventAllDamageFromTargetPermanentUntilNextTurn'),
      target: TargetSpecSchema,
    }),
    render: () => 'Until your next turn, prevent all damage target permanent would deal.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'preventDamage' },
  }),

  // 3. Counter the spell or ability that caused this trigger to fire (Glyph Keeper, Kira).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('counterTriggeringSpellOrAbility'),
    }),
    render: () => 'Counter that spell or ability.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 4. Return target creature card from your graveyard to the battlefield; it's a <color> <Subtype> in addition (Liliana, Death's Majesty -3).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnTargetCreatureFromGraveyardAsColorSubtype'),
      target: TargetSpecSchema,
      color: ColorSchema,
      subtype: z.string().regex(SUBTYPE_PATTERN),
    }),
    render: (effect) =>
      `Return target creature card from your graveyard to the battlefield. That creature is a ${COLOR_WORDS[effect.color]} ${effect.subtype} in addition to its other colors and types.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 5. Look at top card; if land or creature with MV <= source counters, may put onto battlefield (Nissa, Steward of Elements 0).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('lookTopPutLandOrCreatureWithinSourceCounters'),
      counter: CounterKindSchema,
    }),
    render: (effect, ctx) => {
      const actor = ctx.cardName.includes(',') ? ctx.cardName.split(',')[0]! : ctx.cardName;
      return `Look at the top card of your library. If it's a land card or a creature card with mana value less than or equal to the number of ${effect.counter} counters on ${actor}, you may put that card onto the battlefield.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  // 6. Tap this creature unless you sacrifice [another] matching permanent (Apocalypse Demon).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('tapSelfUnlessSacrificeMatching'),
      filter: CardFilterSchema,
      other: z.literal(true).optional(),
    }),
    render: (effect) => {
      const noun = singularTypeNoun(effect.filter);
      const art = effect.other === true ? 'another' : /^[aeiou]/u.test(noun) ? 'an' : 'a';
      return `Tap this creature unless you sacrifice ${art} ${noun}.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 7. Target opponent exiles from top of library until nonland; cast it free until EOT (Nicol Bolas, God-Pharaoh +2).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('opponentExilesTopUntilNonlandCastFreeUntilEndOfTurn'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Target opponent exiles cards from the top of their library until they exile a nonland card. Until end of turn, you may cast that card without paying its mana cost.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 8. Each opponent exiles N cards from their hand (Nicol Bolas, God-Pharaoh +1).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachOpponentExilesFromHand'),
      count: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Each opponent exiles ${numberWord(effect.count)} ${effect.count === 1 ? 'card' : 'cards'} from their hand.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 9. Deal N damage to target opponent, creature an opponent controls, or planeswalker an opponent controls (Nicol Bolas, God-Pharaoh -4).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageToOpponentOrOpponentsCreatureOrPlaneswalker'),
      amount: z.int().min(1).max(20),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => {
      const actor = ctx.cardName.includes(',') ? ctx.cardName.split(',')[0]! : ctx.cardName;
      return `${actor} deals ${String(effect.amount)} damage to target opponent, creature an opponent controls, or planeswalker an opponent controls.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['anyTarget'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  // 10. Reveal top card of library; if same MV as triggering spell, counter that spell (Counterbalance).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('revealTopAndCounterTriggeringSpellIfSameManaValue'),
    }),
    render: () =>
      'Reveal the top card of your library. If you do, counter that spell if it has the same mana value as the revealed card.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 11. Deal N damage to any target; recipient or controller may pay cost to copy and retarget (Chain Lightning).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageTargetMayPayToCopySpell'),
      amount: z.int().min(1).max(20),
      copyCost: ManaCostSchema,
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `${ctx.cardName} deals ${String(effect.amount)} damage to ${ctx.who(effect.target)}. Then that player or that permanent's controller may pay ${formatManaCost(effect.copyCost)}. If the player does, they may copy this spell and may choose a new target for that copy.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['anyTarget'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  // 13. Destroy all matching permanents you control; if kicked, destroy all matching permanents instead (Desolation Angel).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyAllYourMatchingOrAllIfKicked'),
      filter: CardFilterSchema,
    }),
    render: (effect) => {
      const plural = pluralTypeNoun(effect.filter);
      return `Destroy all ${plural} you control. If it was kicked, destroy all ${plural} instead.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
] as const;
