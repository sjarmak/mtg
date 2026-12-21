/**
 * Pareto 33A general CR-faithful effect family for Classic Standard unlocks,
 * Traps, Commander free spells, and top `ability.activated` templates:
 * - Dual-target conditional burn (`dealDamageToPlayerOrPlaneswalkerAndControlledCreature` — Searing Blaze)
 * - CR 615.1 / 615.7 chosen-source damage prevention & retaliation
 *   (`preventNextDamageFromChosenSourceToYouAndPermanentsAndRetaliate` — Refraction Trap)
 * - Opponent-creatures damage prevention (`preventAllDamageByOpponentsCreaturesThisTurn` — Obscuring Haze)
 * - Trap / delayed-departure token creation (`exileTargetAndCreateDelayedExileTokenCopy` — Nemesis Trap,
 *   `createTokenExileAtYourNextEndStep` — Stone Idol Trap)
 * - Hand-cheat with delayed end-step sacrifice (`putCardFromHandWithDelayedSacrifice` — Planebound Accomplice)
 * - High-leverage activated ability templates (`pumpAttackingCreaturesDynamicUntilEot` — Jazal Goldmane / Rabble-Rouser,
 *   `grantProtectionFromColorlessOrChosenColorUntilEot` — Giver of Runes,
 *   `grantCastTargetGraveyardCardThisTurn` — Emry, Lurker of the Loch,
 *   `setControlledCreaturesBasePtEqualToHandSizeUntilEot` — Jolrael, Mwonvuli Recluse,
 *   `millThenOpponentReturnsNonlandFromYourGraveyardToHand` — Tasigur, the Golden Fang,
 *   `lookAtTopMayPutMatchingCreatureOntoBattlefield` — Mayael the Anima,
 *   `lookAtTopOfTargetOpponentsLibraryExileOne` — Thoughtpicker Witch,
 *   `targetPlayerLosesLifeAndRevealsHand` — Thoughtcutter Agent / Hired Torturer,
 *   `creaturesWithManaValueXCantAttackOrBlockThisTurn` — Droning Bureaucrats,
 *   `redirectNextDamageFromSelfToTargetCreatureThisTurn` — en-Kor cycle)
 */
import { z } from 'zod';
import { CardFilterSchema } from '../card-filter';
import { ConditionSchema } from '../condition';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import { COLOR_WORDS, ColorSchema, KEYWORD_PRINT_NAMES, KeywordSchema, SUBTYPE_PATTERN } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

function capitalize(text: string): string {
  return text.length === 0 ? text : `${text[0]!.toUpperCase()}${text.slice(1)}`;
}

const DelayedTokenSpecSchema = z.strictObject({
  name: z.string().min(1).max(40),
  power: z.int().min(0).max(20),
  toughness: z.int().min(0).max(20),
  colors: z.array(ColorSchema).max(5),
  subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3),
  keywords: z.array(KeywordSchema).max(3),
  artifact: z.literal(true).optional(),
});

function renderDelayedTokenPhrase(spec: z.infer<typeof DelayedTokenSpecSchema>): string {
  const colorText =
    spec.colors.length === 0 ? 'colorless' : spec.colors.map((c) => COLOR_WORDS[c]).join(' and ');
  const artText = spec.artifact === true ? ' artifact' : '';
  const kwText =
    spec.keywords.length === 0
      ? ''
      : ` with ${spec.keywords.map((k) => KEYWORD_PRINT_NAMES[k]).join(' and ')}`;
  return `a ${String(spec.power)}/${String(spec.toughness)} ${colorText} ${spec.subtypes.join(' ')}${artText} creature token${kwText}`;
}

export const pareto33aClassicStandardUnlocksFamily = [
  // 1. Searing Blaze & general Landfall/condition dual-target burn
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageToPlayerOrPlaneswalkerAndControlledCreature'),
      target: TargetSpecSchema,
      amount: z.int().min(1).max(20),
      enhancedAmount: z.int().min(1).max(20).optional(),
      enhancedCondition: ConditionSchema.optional(),
      abilityWord: z.string().min(1).max(40).optional(),
      upToOne: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const upTo = effect.upToOne === true ? 'up to one ' : '';
      const base = `${ctx.cardName} deals ${String(effect.amount)} damage to target player or planeswalker and ${String(effect.amount)} damage to ${upTo}target creature that player or that planeswalker's controller controls.`;
      if (effect.enhancedAmount === undefined || effect.enhancedCondition === undefined) {
        return base;
      }
      const prefix = effect.abilityWord === undefined ? '' : `${effect.abilityWord} — `;
      const condText = ctx.conditionPhrase(effect.enhancedCondition);
      return `${base}\n${prefix}If ${condText}, ${ctx.cardName} deals ${String(effect.enhancedAmount)} damage to that player or planeswalker and ${String(effect.enhancedAmount)} damage to that creature instead.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayerOrPlaneswalker'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  // 2. Refraction Trap: CR 615.1 / 615.7 chosen-source damage prevention & retaliation
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('preventNextDamageFromChosenSourceToYouAndPermanentsAndRetaliate'),
      amount: z.int().min(1).max(20),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Prevent the next ${String(effect.amount)} damage that a source of your choice would deal to you and/or permanents you control this turn. If damage is prevented this way, ${ctx.cardName} deals that much damage to ${ctx.who(effect.target)}.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['anyTarget', 'targetCreature', 'targetPlayerOrPlaneswalker'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  // 3. Obscuring Haze (Zero-field): prevent all damage by creatures opponents control this turn
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('preventAllDamageByOpponentsCreaturesThisTurn'),
    }),
    render: () => 'Prevent all damage that would be dealt this turn by creatures your opponents control.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'preventDamage' },
  }),

  // 4. Nemesis Trap (Target-only): exile target attacking creature, create token copy, exile at next end step
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTargetAndCreateDelayedExileTokenCopy'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Exile ${ctx.who(effect.target)}. Create a token that's a copy of that creature. Exile it at the beginning of the next end step.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),

  // 5. Stone Idol Trap: create token and exile it at the beginning of your next end step
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createTokenExileAtYourNextEndStep'),
      token: DelayedTokenSpecSchema,
    }),
    render: (effect) =>
      `Create ${renderDelayedTokenPhrase(effect.token)}. Exile it at the beginning of your next end step.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 6. Planebound Accomplice & general hand-cheat with delayed end-step sacrifice
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putCardFromHandWithDelayedSacrifice'),
      filter: CardFilterSchema,
      optional: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const lead = effect.optional === true ? 'You may put' : 'Put';
      return `${lead} ${ctx.cardFilterPhrase(effect.filter)} from your hand onto the battlefield. Sacrifice it at the beginning of the next end step.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 7. Jazal Goldmane / Rabble-Rouser: dynamic attacking-creature pump until end of turn
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pumpAttackingCreaturesDynamicUntilEot'),
      whose: z.enum(['you', 'all']),
      amountSource: z.enum(['attackingCreatures', 'sourcePower']),
      pumpToughness: z.boolean(),
    }),
    render: (effect) => {
      const subject = effect.whose === 'you' ? 'Attacking creatures you control' : 'Attacking creatures';
      const delta = effect.pumpToughness ? '+X/+X' : '+X/+0';
      const clause =
        effect.amountSource === 'attackingCreatures'
          ? 'where X is the number of attacking creatures'
          : "where X is this creature's power";
      return `${subject} get ${delta} until end of turn, ${clause}.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 8. Giver of Runes (Target-only): protection from colorless or chosen color until end of turn
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('grantProtectionFromColorlessOrChosenColorUntilEot'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `${capitalize(ctx.who(effect.target))} gains protection from colorless or from the color of your choice until end of turn.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
  }),

  // 9. Emry, Lurker of the Loch (Target-only): cast target matching card from your graveyard this turn
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('grantCastTargetGraveyardCardThisTurn'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Choose ${ctx.who(effect.target)}. You may cast that card this turn. (You still pay its costs. Timing rules still apply.)`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 10. Jolrael, Mwonvuli Recluse (Zero-field): creatures you control have base P/T X/X = hand size until EOT
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('setControlledCreaturesBasePtEqualToHandSizeUntilEot'),
    }),
    render: () =>
      'Until end of turn, creatures you control have base power and toughness X/X, where X is the number of cards in your hand.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 11. Tasigur, the Golden Fang: mill N, then return a nonland card of an opponent's choice from graveyard to hand
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('millThenOpponentReturnsNonlandFromYourGraveyardToHand'),
      millCount: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Mill ${numberWord(effect.millCount)} ${effect.millCount === 1 ? 'card' : 'cards'}, then return a nonland card of an opponent's choice from your graveyard to your hand.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 12. Mayael the Anima: look at top N, may put creature card with power >= M onto battlefield, rest bottom
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('lookAtTopMayPutMatchingCreatureOntoBattlefield'),
      count: z.int().min(1).max(10),
      minPower: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `Look at the top ${numberWord(effect.count)} cards of your library. You may put a creature card with power ${String(effect.minPower)} or greater from among them onto the battlefield. Put the rest on the bottom of your library in any order.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 13. Thoughtpicker Witch: look at top N of target opponent's library, exile one
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('lookAtTopOfTargetOpponentsLibraryExileOne'),
      count: z.int().min(1).max(10),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Look at the top ${numberWord(effect.count)} cards of ${ctx.who(effect.target)}'s library, then exile one of them.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent', 'targetPlayer'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 14. Thoughtcutter Agent & Hired Torturer: target player/opponent loses N life and reveals hand / random card
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('targetPlayerLosesLifeAndRevealsHand'),
      amount: z.int().min(1).max(20),
      target: TargetSpecSchema,
      randomCard: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const subject = capitalize(ctx.who(effect.target));
      if (effect.randomCard === true) {
        return `${subject} loses ${String(effect.amount)} life, then reveals a card at random from their hand.`;
      }
      return `${subject} loses ${String(effect.amount)} life and reveals their hand.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 15. Droning Bureaucrats (Zero-field): each creature with mana value X can't attack or block this turn
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('creaturesWithManaValueXCantAttackOrBlockThisTurn'),
    }),
    render: () => "Each creature with mana value X can't attack or block this turn.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 16. En-Kor cycle: redirect next N damage from this creature to target creature you control this turn
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('redirectNextDamageFromSelfToTargetCreatureThisTurn'),
      amount: z.int().min(1).max(20),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `The next ${String(effect.amount)} damage that would be dealt to this creature this turn is dealt to ${ctx.who(effect.target)} instead.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl', 'targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'preventDamage' },
  }),
] as const;
