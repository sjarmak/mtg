import { z } from 'zod';
import { CounterKindSchema } from '../counters';
import { TargetSpecSchema } from '../targets';
import { joinWithOr, numberWord } from '../text-util';
import { BasicLandTypeSchema, ColorSchema } from '../vocabulary';
import { defineEffectKind } from './family';

export const pareto23dLandsFamily = [
  defineEffectKind({
    /**
     * Storage-land variable color-combination mana production (Time Spiral cycle:
     * Saltcrusted Steppe, Calciform Pools, Dreadship Reef, Molten Slagheap, Fungal Reaches).
     */
    schema: z.strictObject({
      kind: z.literal('addManaAnyCombinationRemovedCounters'),
      produces: z.array(ColorSchema).min(2).max(2),
      counter: CounterKindSchema,
    }),
    render: (effect) => {
      const [a, b] = effect.produces;
      return `Add X mana in any combination of {${a!}} and/or {${b!}}.`;
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * Graveyard return targeting either a creature card of one subtype or a planeswalker card
     * of another subtype (Haven of the Spirit Dragon: Dragon creature card or Ugin planeswalker card).
     */
    schema: z.strictObject({
      kind: z.literal('returnSubtypeCreatureOrPlaneswalkerFromGraveyard'),
      creatureSubtype: z.string().min(1).max(40),
      planeswalkerSubtype: z.string().min(1).max(40),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Return target ${effect.creatureSubtype} creature card or ${effect.planeswalkerSubtype} planeswalker card from your graveyard to your hand.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * Basic-land fetch that untaps the fetched land if you control at least `landCount` lands
     * (Fabled Passage).
     */
    schema: z.strictObject({
      kind: z.literal('searchBasicLandTappedUntapIfLandsAtLeast'),
      landCount: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `Search your library for a basic land card, put it onto the battlefield tapped, then shuffle. Then if you control ${numberWord(effect.landCount)} or more lands, untap that land.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * Self-sacrificing ETB basic-subtype fetch with life gain (Streets of New Capenna fetchlands:
     * Cabaretti Courtyard, Maestros Theater, Riveteers Overlook, Brokers Hideout, Obscura Storefront).
     */
    schema: z.strictObject({
      kind: z.literal('searchBasicSubtypesTappedGainLife'),
      landTypes: z.array(BasicLandTypeSchema).min(1).max(5),
      life: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Sacrifice it. When you do, search your library for a basic ${joinWithOr(effect.landTypes)} card, put it onto the battlefield tapped, then shuffle and you gain ${String(effect.life)} life.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
