/**
 * Pareto 30A general CR-faithful effect family for Starter Commander Decks (`scd`)
 * and reusable Commander patterns:
 * - Mass player goad (`goadTargetPlayersCreatures` — Geode Rager, CR 701.38)
 * - Landfall/trigger subtype-enhanced damage (`dealDamageEnhancedIfTriggeringPermanentSubtype` — Akoum Hellkite)
 * - Combat-damage impulse exile (`exileTopEqualToDamageAndCastUntilEndOfTurn` — Dream Pillager)
 * - Subtype-conditional mill drain & turn-scoped graveyard subtype casting
 *   (`millCardsAndDrainIfSubtypeMilled`, `grantCastSubtypeFromGraveyardThisTurn` — Liliana, Untouched by Death)
 * - Delayed end-step counters on triggering creature (`putCountersOnTriggeringCreatureAtNextEndStep` — Foe-Razer Regent)
 * - Graveyard-to-library targeted shuffle (`targetPlayerShufflesGraveyardCardsIntoLibrary` — Loaming Shaman)
 * - Board wipe + reanimate with added color/subtype + exile self
 *   (`destroyAllCreaturesReturnOneAsColorSubtypeAndExileSelf` — Necromantic Selection)
 * - Defending-player graveyard reanimation (`reanimateTargetCreatureFromDefendingPlayerGraveyard` — Rakshasa Debaser)
 * - Greatest-MV discard life loss (`eachOpponentDiscardsGreatestMvLosesLife` — Scythe Specter)
 * - Group-draw random-opponent damage (`drawAndEachOtherPlayerMayDrawDamageRandomOpponentPerDraw` — Explosion of Riches)
 * - Random-player graveyard instant/sorcery copy cast free
 *   (`randomPlayerExilesInstantOrSorceryCopyCastFree` — Wildfire Devils)
 * - Unblocked-attacker draw + control steal + untap (`triggeringPlayerDrawsGainsControlAndUntapsSelf` — Coveted Jewel)
 */
import { z } from 'zod';
import { CounterKindSchema } from '../counters';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import { COLOR_WORDS, ColorSchema, SUBTYPE_PATTERN } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

export const pareto30aScdCommanderFamily = [
  // 1. CR 701.38: Goad each creature target player controls (Geode Rager).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('goadTargetPlayersCreatures'),
      target: TargetSpecSchema,
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const rem =
        effect.printedReminder === true
          ? ' (Until your next turn, those creatures attack each combat if able and attack a player other than you if able.)'
          : '';
      return `Goad each creature target player controls.${rem}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 2. Conditional enhanced damage if triggering permanent has a subtype (Akoum Hellkite).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageEnhancedIfTriggeringPermanentSubtype'),
      amount: z.int().min(1).max(20),
      enhancedAmount: z.int().min(1).max(20),
      subtype: z.string().regex(SUBTYPE_PATTERN),
      target: TargetSpecSchema,
      sourceNoun: z.enum(['creature', 'enchantment', 'artifact']).optional(),
    }),
    render: (effect, ctx) => {
      const noun = `this ${effect.sourceNoun ?? 'creature'}`;
      return `${noun} deals ${String(effect.amount)} damage to ${ctx.who(effect.target)}. If that land is a ${effect.subtype}, ${noun} deals ${String(effect.enhancedAmount)} damage instead.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['anyTarget', 'targetCreature', 'targetPlayer', 'targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 3. Exile top cards equal to combat damage dealt; cast spells (or play cards) until end of turn (Dream Pillager).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTopEqualToDamageAndCastUntilEndOfTurn'),
      allowPlayLands: z.literal(true).optional(),
    }),
    render: (effect) =>
      effect.allowPlayLands === true
        ? 'Exile that many cards from the top of your library. Until end of turn, you may play cards from among those exiled cards.'
        : 'Exile that many cards from the top of your library. Until end of turn, you may cast spells from among those exiled cards.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 4. Mill N cards; if at least one <Subtype> card is milled, each opponent loses M life and you gain M life (Liliana, Untouched by Death +1).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('millCardsAndDrainIfSubtypeMilled'),
      count: z.int().min(1).max(20),
      subtype: z.string().regex(SUBTYPE_PATTERN),
      life: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `Mill ${numberWord(effect.count)} ${effect.count === 1 ? 'card' : 'cards'}. If at least one ${effect.subtype} card is milled this way, each opponent loses ${String(effect.life)} life and you gain ${String(effect.life)} life.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 5. Turn-scoped permission to cast spells of a creature subtype from your graveyard (Liliana, Untouched by Death -3).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('grantCastSubtypeFromGraveyardThisTurn'),
      subtype: z.string().regex(SUBTYPE_PATTERN),
    }),
    render: (effect) => `You may cast ${effect.subtype} spells from your graveyard this turn.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 6. Delayed end-step counters on the triggering creature (Foe-Razer Regent).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putCountersOnTriggeringCreatureAtNextEndStep'),
      counter: CounterKindSchema,
      count: z.int().min(1).max(10),
    }),
    render: (effect) => {
      const label = effect.counter === 'plusOnePlusOne' ? '+1/+1' : effect.counter;
      const qty = effect.count === 1 ? `a ${label} counter` : `${numberWord(effect.count)} ${label} counters`;
      return `Put ${qty} on it at the beginning of the next end step.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 7. Target player shuffles any number of target cards from their graveyard into their library (Loaming Shaman).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('targetPlayerShufflesGraveyardCardsIntoLibrary'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Target player shuffles any number of target cards from their graveyard into their library.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 8. Destroy all creatures, return one put into a graveyard this way as a <color> <Subtype> in addition, exile self (Necromantic Selection).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyAllCreaturesReturnOneAsColorSubtypeAndExileSelf'),
      color: ColorSchema,
      subtype: z.string().regex(SUBTYPE_PATTERN),
    }),
    render: (effect, ctx) =>
      `Destroy all creatures, then return a creature card put into a graveyard this way to the battlefield under your control. It's a ${COLOR_WORDS[effect.color]} ${effect.subtype} in addition to its other colors and types. Exile ${ctx.cardName}.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 9. Put target creature card from defending player's graveyard onto the battlefield under your control (Rakshasa Debaser).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('reanimateTargetCreatureFromDefendingPlayerGraveyard'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "Put target creature card from defending player's graveyard onto the battlefield under your control.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInOpponentsGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 10. Each opponent discards a card; each player who discarded greatest MV loses that much life (Scythe Specter).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachOpponentDiscardsGreatestMvLosesLife'),
    }),
    render: () =>
      'Each opponent discards a card. Each player who discarded a card with the greatest mana value among cards discarded this way loses life equal to that mana value.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 11. Draw a card, each other player may draw, deal N damage to random opponent per draw (Explosion of Riches).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('drawAndEachOtherPlayerMayDrawDamageRandomOpponentPerDraw'),
      damage: z.int().min(1).max(20),
    }),
    render: (effect, ctx) =>
      `Draw a card, then each other player may draw a card. Whenever a card is drawn this way, ${ctx.cardName} deals ${String(effect.damage)} damage to target opponent chosen at random from among your opponents.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 12. Choose a player at random; they exile an instant or sorcery from their graveyard, copy it, you may cast free (Wildfire Devils).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('randomPlayerExilesInstantOrSorceryCopyCastFree'),
    }),
    render: () =>
      'Choose a player at random. That player exiles an instant or sorcery card from their graveyard. Copy that card. You may cast the copy without paying its mana cost.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 13. Triggering player draws N cards and gains control of source permanent; untap it (Coveted Jewel).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('triggeringPlayerDrawsGainsControlAndUntapsSelf'),
      drawCount: z.int().min(1).max(10),
      sourceNoun: z.enum(['artifact', 'permanent']).optional(),
    }),
    render: (effect) =>
      `That player draws ${numberWord(effect.drawCount)} ${effect.drawCount === 1 ? 'card' : 'cards'} and gains control of this ${effect.sourceNoun ?? 'artifact'}. Untap it.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
] as const;
