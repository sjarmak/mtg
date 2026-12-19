/**
 * Pareto 32C general CR-faithful effect family:
 * - Surgical same-name exile after permanent exile or spell counter (CR 400.7 / 701.19:
 *   Deicide, Crumble to Dust, The End, Eradicate, Splinter, Sowing Salt, Test of Talents, Quash, Counterbore)
 * - Optional filtered discard into same-mana-value library search (CR 202.3 / 701.19:
 *   Disciple of Deceit — closes JOU Limited to 100%)
 * - Count-bounded library search (Beseech the Queen)
 * - Color-count card draw among controlled permanents (Karn, Gilded Guardian)
 * - X-permanent ETB helpers (Fractal Harness token+X counters+attach, Dune Drifter X-bounded reanimation)
 * - Target-only graveyard-to-library-top return (Monastery Messenger; compacts into TargetOnlyFamilyEffectKind)
 */
import { z } from 'zod';
import { CountCharacteristicsSchema, FilteredCountSchema } from '../amount';
import { CardFilterSchema } from '../card-filter';
import { SpellFilterSchema, TargetSpecSchema } from '../targets';
import { ColorSchema, COLOR_WORDS, SUBTYPE_PATTERN } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

function joinColors(colors: readonly ('W' | 'U' | 'B' | 'R' | 'G')[]): string {
  const words = colors.map((c) => COLOR_WORDS[c]);
  if (words.length === 0) return 'colorless';
  if (words.length === 1) return words[0]!;
  return `${words.slice(0, -1).join(', ')} and ${words.at(-1)!}`;
}

export const pareto32cCloseJouCdaFamily = [
  /**
   * CR 400.7 / 701.19: exile a target permanent and (optionally conditioned on the exiled card's
   * subtype) search its controller's graveyard, hand, and library for cards with the same name
   * and exile them, then shuffle (optionally drawing per card exiled from hand).
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTargetAndSurgicalSameName'),
      target: TargetSpecSchema,
      requireSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      allMatches: z.literal(true).optional(),
      drawPerHandExiled: z.literal(true).optional(),
      printedNoun: z.enum(['card', 'land', 'artifact', 'creature', 'permanent']).optional(),
    }),
    render: (effect, ctx) => {
      const noun = effect.printedNoun ?? 'card';
      const qty = effect.allMatches === true ? 'all' : 'any number of';
      const cond =
        effect.requireSubtype !== undefined
          ? `If the exiled card is a ${effect.requireSubtype} card, search`
          : 'Search';
      const tail =
        effect.drawPerHandExiled === true
          ? 'That player shuffles, then draws a card for each card exiled from their hand this way.'
          : 'Then that player shuffles.';
      return `Exile ${ctx.who(effect.target)}. ${cond} its controller's graveyard, hand, and library for ${qty} cards with the same name as that ${noun} and exile them. ${tail}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'targetPermanent',
        'targetCreature',
        'targetArtifactOrEnchantment',
        'targetPermanentOpponentControls',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'exile' },
  }),

  /**
   * CR 701.5a / 701.19: counter a target spell and search its controller's graveyard, hand, and
   * library for cards with the same name as that spell and exile them, then shuffle (optionally
   * drawing per card exiled from hand).
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('counterSpellAndSurgicalSameName'),
      spellFilter: SpellFilterSchema.optional(),
      allMatches: z.literal(true).optional(),
      drawPerHandExiled: z.literal(true).optional(),
    }),
    render: (effect) => {
      const qty = effect.allMatches === true ? 'all' : 'any number of';
      const filterWords = effect.spellFilter?.cardTypes?.length
        ? `${effect.spellFilter.cardTypes.join(' or ')} `
        : '';
      const tail =
        effect.drawPerHandExiled === true
          ? 'That player shuffles, then draws a card for each card exiled from their hand this way.'
          : 'Then that player shuffles.';
      return `Counter target ${filterWords}spell. Search its controller's graveyard, hand, and library for ${qty} cards with the same name as that spell and exile them. ${tail}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'counterSpell' },
  }),

  /**
   * CR 202.3 / 701.19: optional filtered discard from hand; if discarded, search library for a
   * matching card with the same mana value as the discarded card, reveal it, put it into hand,
   * then shuffle (Disciple of Deceit).
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('mayDiscardSearchSameManaValue'),
      discardFilter: CardFilterSchema,
      searchFilter: CardFilterSchema.optional(),
    }),
    render: (effect) => {
      const discardPhrase =
        effect.discardFilter.excludeCardTypes?.includes('land') === true
          ? 'a nonland card'
          : effect.discardFilter.cardTypes?.length === 1
            ? `a ${effect.discardFilter.cardTypes[0]!} card`
            : 'a card';
      const searchPhrase =
        effect.searchFilter?.cardTypes?.length === 1
          ? `a ${effect.searchFilter.cardTypes[0]!} card`
          : 'a card';
      return `You may discard ${discardPhrase}. If you do, search your library for ${searchPhrase} with the same mana value as that card, reveal it, put it into your hand, then shuffle.`;
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /**
   * CR 701.19: search your library for a card with mana value less than or equal to a dynamic
   * filtered count, reveal it, put it into your hand (or onto the battlefield), then shuffle
   * (Beseech the Queen).
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibraryMaxManaValueEqualCount'),
      count: FilteredCountSchema,
      destination: z.enum(['hand', 'battlefield']),
      reveal: z.literal(true).optional(),
      filter: CardFilterSchema.optional(),
    }),
    render: (effect) => {
      const rev = effect.reveal === true ? 'reveal it, ' : '';
      const dest = effect.destination === 'hand' ? 'into your hand' : 'onto the battlefield';
      return `Search your library for a card with mana value less than or equal to the number of lands you control, ${rev}put it ${dest}, then shuffle.`;
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /**
   * CR 105.2 / 121.1: draw a card for each distinct color among controlled permanents matching a
   * filter (optionally excluding the source permanent — Karn, Gilded Guardian).
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('drawForEachColorAmongControlled'),
      filter: CountCharacteristicsSchema,
      excludeSource: z.literal(true).optional(),
    }),
    render: (effect) => {
      const other = effect.excludeSource === true ? 'other ' : '';
      const noun = effect.filter.cardTypes?.length === 1 ? `${effect.filter.cardTypes[0]!}s` : 'permanents';
      return `Draw a card for each color among ${other}${noun} you control.`;
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /**
   * CR 111.1 / 122.1 / 701.3: create a 0/0 creature token, put X +1/+1 counters on it (from the
   * resolving ability's announced X), and attach the source Equipment to it (Fractal Harness).
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createZeroZeroTokenWithXCountersAndAttach'),
      tokenName: z.string().min(1),
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1),
      colors: z.array(ColorSchema),
    }),
    render: (effect) =>
      `Create a 0/0 ${joinColors(effect.colors)} ${effect.subtypes.join(' ')} creature token. Put X +1/+1 counters on it and attach this Equipment to it.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /**
   * CR 107.3i / 400.7: return a target card from your graveyard to the battlefield if its mana
   * value is X or less (using the resolving trigger/spell's announced X — Dune Drifter).
   * Compacts into TargetOnlyFamilyEffectKind.
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnFromGraveyardMaxManaValueX'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Return ${ctx.who(effect.target)} with mana value X or less from your graveyard to the battlefield.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /**
   * CR 401.2: put a targeted card from a graveyard on top of its owner's library (compacts into
   * TargetOnlyFamilyEffectKind — Monastery Messenger and general graveyard-to-top triggers).
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putGraveyardCardOnTopOfLibrary'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => `Put ${ctx.who(effect.target)} on top of your library.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard', 'targetCardInAGraveyard'],
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
