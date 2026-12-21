/**
 * General CR-faithful DSL effect family for Wave 21 Commander precon mechanics
 * (Invent Superiority — Breya, Etherium Shaper & Mardu Surge — Zurgo Stormrender):
 * - Draw X, then discard a card unless you sacrifice a permanent for each card drawn (Read the Runes)
 * - Draw equal to hand size, then discard a card for each card drawn (Ancient Excavation)
 * - Destroy target creature; draw X and lose X life equal to counters on that creature (Parting Thoughts)
 * - Dies trigger: draw X and lose X life equal to counters on self (Bone Devourer)
 * - Combat-damage-to-opponent trigger: triggering creature's controller may pay life to draw (Gix, Yawgmoth Praetor)
 * - Exile top X cards of target opponent's library; play lands and cast spells free (Gix, Yawgmoth Praetor)
 * - Put counter on up to one target creature token you control (Kaya, Geist Hunter +1)
 * - Exile all graveyards and create a flying creature token per exiled card (Kaya, Geist Hunter -6)
 */
import { z } from 'zod';
import { CounterKindSchema } from '../counters';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import { COLOR_WORDS, ColorSchema, KEYWORD_PRINT_NAMES, KeywordSchema, SUBTYPE_PATTERN } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const WAVE21_HAND_TARGETS = [
  'noTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetOpponent',
  'targetPlayer',
] as const;

export const wave21CommanderPreconsFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('wave21CommanderAction'),
      mode: z.enum([
        'drawXThenDiscardUnlessSacrifice',
        'drawEqualToHandSizeThenDiscardSame',
        'destroyTargetCreatureAndDrawLoseLifeEqualToCounters',
        'drawAndLoseLifeEqualToSelfCounters',
        'triggeringCreatureControllerMayPayLifeDraw',
        'exileTopXOpponentLibraryPlayFree',
        'putCounterOnUpToOneToken',
        'exileAllGraveyardsCreateSpiritPerCard',
      ]),
      target: TargetSpecSchema,
      counter: CounterKindSchema.optional(),
      count: z.int().min(1).max(20).optional(),
      life: z.int().min(1).max(20).optional(),
      draw: z.int().min(1).max(10).optional(),
      tokenPower: z.int().min(0).max(20).optional(),
      tokenToughness: z.int().min(0).max(20).optional(),
      tokenColor: ColorSchema.optional(),
      tokenSubtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3).optional(),
      tokenKeywords: z.array(KeywordSchema).max(4).optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'drawXThenDiscardUnlessSacrifice':
          return 'Draw X cards. For each card drawn this way, discard a card unless you sacrifice a permanent.';
        case 'drawEqualToHandSizeThenDiscardSame':
          return 'Draw cards equal to the number of cards in your hand, then discard a card for each card drawn this way.';
        case 'destroyTargetCreatureAndDrawLoseLifeEqualToCounters':
          return 'Destroy target creature. You draw X cards and you lose X life, where X is the number of counters on that creature.';
        case 'drawAndLoseLifeEqualToSelfCounters': {
          const counter = effect.counter ?? 'plusOnePlusOne';
          const label =
            counter === 'plusOnePlusOne' ? '+1/+1' : counter === 'minusOneMinusOne' ? '-1/-1' : counter;
          return `You draw X cards and you lose X life, where X is the number of ${label} counters on it.`;
        }
        case 'triggeringCreatureControllerMayPayLifeDraw': {
          const life = effect.life ?? 1;
          const draw = effect.draw ?? 1;
          const drawText = draw === 1 ? 'a card' : `${numberWord(draw)} cards`;
          return `Its controller may pay ${String(life)} life. If they do, they draw ${drawText}.`;
        }
        case 'exileTopXOpponentLibraryPlayFree':
          return "Exile the top X cards of target opponent's library. You may play lands and cast spells from among cards exiled this way without paying their mana costs.";
        case 'putCounterOnUpToOneToken': {
          const counter = effect.counter ?? 'plusOnePlusOne';
          const count = effect.count ?? 1;
          const label =
            counter === 'plusOnePlusOne' ? '+1/+1' : counter === 'minusOneMinusOne' ? '-1/-1' : counter;
          const qty = count === 1 ? 'a' : numberWord(count);
          return `Put ${qty} ${label} ${count === 1 ? 'counter' : 'counters'} on up to one target creature token you control.`;
        }
        case 'exileAllGraveyardsCreateSpiritPerCard': {
          const p = effect.tokenPower ?? 1;
          const t = effect.tokenToughness ?? 1;
          const color = COLOR_WORDS[effect.tokenColor ?? 'W'];
          const subtypes = (effect.tokenSubtypes ?? ['Spirit']).join(' ');
          const kws = (effect.tokenKeywords ?? ['flying']).map((k) => KEYWORD_PRINT_NAMES[k]);
          const withKws = kws.length > 0 ? ` with ${kws.join(' and ')}` : '';
          return `Exile all cards from all graveyards, then create a ${String(p)}/${String(t)} ${color} ${subtypes} creature token${withKws} for each card exiled this way.`;
        }
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: WAVE21_HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
