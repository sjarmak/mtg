import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { numberWord, pluralize } from '../text-util';
import { defineEffectKind } from './family';

function pluralCreatureSubtype(subtype: string): string {
  if (subtype.endsWith('lf')) return `${subtype.slice(0, -2)}lves`;
  return pluralize(subtype, 2);
}

/**
 * General, CR-faithful effect primitives unlocked for M10 Limited coverage:
 * Djinn of Wishes, Lurking Predators, Dragon Whelp, Stone Giant, Capricious Efreet,
 * Master of the Wild Hunt, Mirror of Fate, Hive Mind, and Warp World.
 */
export const wave17fM10LimitedFamily = [
  defineEffectKind({
    /** CR 401.2 / 608.2g: reveal top card of library; may play it without paying its mana cost, else exile it. */
    schema: z.strictObject({
      kind: z.literal('revealTopPlayFreeOrExile'),
    }),
    render: () =>
      "Reveal the top card of your library. You may play that card without paying its mana cost. If you don't, exile it.",
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Reveal top card of library; if creature card put onto battlefield, else optionally put on bottom. */
    schema: z.strictObject({
      kind: z.literal('revealTopCreatureToBattlefieldOrMayBottom'),
    }),
    render: () =>
      "Reveal the top card of your library. If it's a creature card, put it onto the battlefield. Otherwise, you may put that card on the bottom of your library.",
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 603.7: schedule a delayed self-sacrifice at the next end step once activated at least `atLeast` times this turn. */
    schema: z.strictObject({
      kind: z.literal('sacrificeSelfAtEndStepIfActivatedAtLeast'),
      atLeast: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `If this ability has been activated ${numberWord(effect.atLeast)} or more times this turn, sacrifice this creature at the beginning of the next end step.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 603.7: schedule a delayed destruction of the retained or targeted permanent at the next end step. */
    schema: z.strictObject({
      kind: z.literal('destroyTargetAtNextEndStep'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Destroy ${effect.target.kind === 'thatCreature' ? 'that creature' : ctx.who(effect.target)} at the beginning of the next end step.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['thatCreature', 'targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),
  defineEffectKind({
    /** CR 115 / 608.2b: choose a primary target and secondary target group, then destroy one legal target at random. */
    schema: z.strictObject({
      kind: z.literal('destroyOneOfTargetsAtRandom'),
      target: TargetSpecSchema,
      secondaryTarget: TargetSpecSchema,
    }),
    render: (effect, ctx) => {
      const secondaryCount = effect.secondaryTarget.count ?? 1;
      const secondaryPhrase =
        effect.secondaryTarget.kind === 'targetNonlandPermanentYouDontControl'
          ? `up to ${numberWord(secondaryCount)} target nonland permanents you don't control`
          : ctx.who(effect.secondaryTarget);
      return `Choose ${ctx.who(effect.target)} and ${secondaryPhrase}. Destroy one of them at random.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanentYouControl', 'targetPermanent', 'targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),
  defineEffectKind({
    /** Tap all untapped controlled creatures of a subtype; each deals power damage to target, which divides its power back. */
    schema: z.strictObject({
      kind: z.literal('tapSubtypeDealDamageAndBacklash'),
      subtype: z.string().regex(/^[A-Za-z][A-Za-z0-9-]*$/u),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Tap all untapped ${effect.subtype} creatures you control. Each ${effect.subtype} tapped this way deals damage equal to its power to ${ctx.who(effect.target)}. That creature deals damage equal to its power divided as its controller chooses among any number of those ${pluralCreatureSubtype(effect.subtype)}.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),
  defineEffectKind({
    /** Choose up to `maxCards` face-up exiled cards you own, exile your library, put the chosen cards on top. */
    schema: z.strictObject({
      kind: z.literal('exileLibraryPutExiledOnTop'),
      maxCards: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `Choose up to ${numberWord(effect.maxCards)} face-up exiled cards you own. Exile all the cards from your library, then put the chosen cards on top of your library.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 707.10: each other player copies the triggering spell and may choose new targets for their copy. */
    schema: z.strictObject({
      kind: z.literal('eachOtherPlayerCopiesSpell'),
    }),
    render: () =>
      'Each other player copies that spell. Each of those players may choose new targets for their copy.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Shuffle all owned permanents into library, reveal that many cards, put artifacts/creatures/lands then enchantments onto battlefield, rest on bottom. */
    schema: z.strictObject({
      kind: z.literal('shuffleOwnedPermanentsRevealToBattlefield'),
    }),
    render: () =>
      "Each player shuffles all permanents they own into their library, then reveals that many cards from the top of their library. Each player puts all artifact, creature, and land cards revealed this way onto the battlefield, then does the same for enchantment cards, then puts all cards revealed this way that weren't put onto the battlefield on the bottom of their library.",
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
