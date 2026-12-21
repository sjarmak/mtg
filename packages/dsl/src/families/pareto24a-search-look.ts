/**
 * Pareto 24A general CR-faithful Library Search & Top-of-Library effect families.
 *
 * Covers capabilities not present in core `searchLibrary` or `selectFromTopLibrary`
 * without duplicating any existing DSL primitive:
 * - `searchLibraryToGraveyard`: CR 701.19 search putting found card(s) into graveyard
 *   (Entomb, Unmarked Grave, Buried Alive, Goblin Engineer, Disciples of Gix, Lotuslight Dancers).
 * - `searchLibraryConstrained`: CR 701.19 search with distinctiveness, shared land type,
 *   mana-value/toughness/total-MV/multicolored/all-types/devotion constraints, random discard,
 *   or multi-card/Nth-from-top library placement (Shared Summons, Three Dreams, Uncage the Menagerie,
 *   Myriad Landscape, Recruiter of the Guard, Protean Hulk, Supply // Demand, Sphinx Summoner,
 *   Congregation at Dawn, Goblin Recruiter, Long-Term Plans, Gamble, Grim Servant, Oreskos Explorer).
 * - `searchLibrarySameNameAsTarget`: targeted search matching target creature's name
 *   (Pack Hunt, Bifurcate).
 * - `searchLibraryAndGraveyard`: CR 701.19 search spanning library and/or graveyard to hand or
 *   battlefield, with optional X mana-value ceiling and Finale X>=10 payoff (Finale of Devastation,
 *   Delivery Moogle, The Five Doctors, Nissa's Encouragement, Journey for the Elixir).
 * - `lookTopSelect`: general Look/Reveal top N or X cards of your library, taking matching cards
 *   to battlefield/hand/top (including dual filters, secondary destinations, and rest destinations:
 *   Collected Company, Elvish Rejuvenator, Deploy the Gatewatch, Cartographer's Survey,
 *   Genesis Ultimatum, Turntimber Symbiosis, Uncovered Clues, Gift of the Gargantuan,
 *   Kruphix's Insight, Cavalier of Thorns, Bounty of Skemfar, Genesis Hydra, Thassa's Oracle,
 *   Machinate, Nessian Game Warden, Seismic Sense, Planar Genesis, Rosecot Knight, Silhana Wayfinder).
 * - `lookTopSplitZones`: multi-zone top-of-library splits (Expressive Iteration, Moment of Truth,
 *   Moonlight Bargain, Gutless Plunderer).
 * - `lookTargetPlayerTopLibrary`: look at top N/X cards of target player/opponent's library with
 *   graveyard/bottom/exile/reorder/shuffle actions (Eye Spy, Draugr Thought-Thief, Portent,
 *   Natural Selection, Visions, Wu Spy, Cruel Fate, Ransack, Dimir Machinations, Sealed Fate).
 * - `lookTopOneBranch`: look at the top card of your library and branch on a `CardFilter`
 *   (Lantern of Revealing, Traveling Botanist, N'Yami-Class Mother Ship).
 */
import { z } from 'zod';
import { AmountSchema, isLiteralAmount } from '../amount';
import { CardFilterSchema } from '../card-filter';
import { TargetSpecSchema } from '../targets';
import { numberWord, withArticle } from '../text-util';
import { CardKindSchema, ColorSchema } from '../vocabulary';
import { violation } from '../violations';
import { defineEffectKind } from './family';

const noParams = () => [];

const GraveyardSearchQuotaSchema = z.strictObject({
  filter: CardFilterSchema,
  count: z.int().min(1).max(10),
});

function positionWord(position: number): string {
  const words: Readonly<Record<number, string>> = {
    2: 'second',
    3: 'third',
    4: 'fourth',
    5: 'fifth',
    6: 'sixth',
    7: 'seventh',
  };
  return words[position] ?? `${String(position)}th`;
}

function renderCardFilterNoun(filter: z.infer<typeof CardFilterSchema>, plural: boolean): string {
  const parts: string[] = [];
  if (filter.supertypes?.length) parts.push(filter.supertypes.join(' '));
  if (filter.excludeSupertypes?.length) {
    parts.push(filter.excludeSupertypes.map((s) => `non${s}`).join(', '));
  }
  if (filter.colorless === true) parts.push('colorless');
  if (filter.excludeCardTypes?.length) {
    parts.push(filter.excludeCardTypes.map((t) => `non${t}`).join(', '));
  }
  if (filter.subtypes?.length) parts.push(filter.subtypes.join(' or '));
  if (filter.cardTypes?.length) parts.push(filter.cardTypes.join(' or '));
  const core = parts.length > 0 ? parts.join(' ') : '';
  const suffix = plural ? 'cards' : 'card';
  return core.length > 0 ? `${core} ${suffix}` : suffix;
}

export const pareto24aSearchLookFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibraryToGraveyard'),
      filter: CardFilterSchema.optional(),
      filterQuotas: z.array(GraveyardSearchQuotaSchema).min(2).max(10).optional(),
      count: z.int().min(1).max(10).optional(),
      upTo: z.literal(true).optional(),
      hasKeywordAbility: z.enum(['defender', 'flash', 'flashback', 'instantOrFlash']).optional(),
      printedThatCard: z.literal(true).optional(),
      printedClause: z.string().min(1).max(300).optional(),
    }),
    render: (effect) => {
      if (effect.printedClause !== undefined) return effect.printedClause;
      const count = effect.count ?? 1;
      const plural = count > 1;
      const noun = effect.filter ? renderCardFilterNoun(effect.filter, plural) : plural ? 'cards' : 'card';
      const qty =
        count === 1
          ? withArticle(noun)
          : `${effect.upTo === true ? 'up to ' : ''}${numberWord(count)} ${noun}`;
      const pronoun = plural ? 'them' : effect.printedThatCard === true ? 'that card' : 'it';
      return `Search your library for ${qty}, put ${pronoun} into your graveyard, then shuffle.`;
    },
    rules: {
      generatableTargets: [],
      checkParams: (effect, path) => {
        if ((effect.filter === undefined) === (effect.filterQuotas === undefined)) {
          return [
            violation(
              'ILLEGAL_CARD_FILTER',
              path,
              'searchLibraryToGraveyard requires exactly one of filter or filterQuotas',
            ),
          ];
        }
        return [];
      },
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibraryConstrained'),
      filter: CardFilterSchema,
      filterQuotas: z.array(GraveyardSearchQuotaSchema).min(2).max(10).optional(),
      count: AmountSchema.optional(),
      anyNumber: z.literal(true).optional(),
      upTo: z.literal(true).optional(),
      destination: z.enum(['hand', 'battlefield', 'battlefieldTapped', 'exile', 'libraryTop']),
      reveal: z.boolean().optional(),
      differentNames: z.literal(true).optional(),
      differentPowers: z.literal(true).optional(),
      shareLandType: z.literal(true).optional(),
      exactManaValueFromChosenX: z.literal(true).optional(),
      maxManaValueFromDevotion: ColorSchema.optional(),
      maxToughness: z.int().min(0).max(20).optional(),
      minPowerOrToughness: z.int().min(1).max(20).optional(),
      totalManaValueAtMost: z.int().min(1).max(20).optional(),
      multicolored: z.literal(true).optional(),
      allCardTypes: z.array(CardKindSchema).min(2).max(4).optional(),
      hasKeywordAbility: z.enum(['defender', 'flash', 'flashback', 'instantOrFlash']).optional(),
      hasManaAbilityOrBasicLand: z.literal(true).optional(),
      sameNameAsControlledCreature: z.literal(true).optional(),
      countFromPlayersWithMoreLands: z.int().min(1).max(4).optional(),
      discardAtRandom: z.literal(true).optional(),
      orderTop: z.literal(true).optional(),
      positionFromTop: z.int().min(2).max(10).optional(),
      printedClause: z.string().min(1).max(400).optional(),
    }),
    render: (effect) => {
      if (effect.printedClause !== undefined) return effect.printedClause;
      const isPlural =
        effect.anyNumber === true ||
        (effect.count !== undefined && (!isLiteralAmount(effect.count) || effect.count > 1));
      const noun = renderCardFilterNoun(effect.filter, isPlural);
      const qty =
        effect.anyNumber === true
          ? `any number of ${noun}`
          : effect.count === undefined
            ? withArticle(noun)
            : isLiteralAmount(effect.count)
              ? `${effect.upTo === true ? 'up to ' : ''}${numberWord(effect.count)} ${noun}`
              : `${effect.upTo === true ? 'up to ' : ''}X ${noun}`;
      const rev = effect.reveal === true ? (isPlural ? 'reveal them, ' : 'reveal it, ') : '';
      if (effect.destination === 'libraryTop') {
        if (effect.positionFromTop !== undefined) {
          return `Search your library for ${qty}, then shuffle and put that card ${positionWord(effect.positionFromTop)} from the top.`;
        }
        return `Search your library for ${qty}, ${rev}then shuffle and put ${isPlural ? 'those cards' : 'that card'} on top${effect.orderTop === true ? ' in any order' : ''}.`;
      }
      const destPhrase =
        effect.destination === 'hand'
          ? 'into your hand'
          : effect.destination === 'exile'
            ? 'into exile'
            : effect.destination === 'battlefieldTapped'
              ? 'onto the battlefield tapped'
              : 'onto the battlefield';
      const discardTail = effect.discardAtRandom === true ? ', discard a card at random' : '';
      return `Search your library for ${qty}, ${rev}put ${isPlural ? 'them' : 'it'} ${destPhrase}${discardTail}, then shuffle.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibrarySameNameAsTarget'),
      target: TargetSpecSchema,
      count: z.int().min(1).max(6).optional(),
      upTo: z.literal(true).optional(),
      permanentOnly: z.literal(true).optional(),
      destination: z.enum(['hand', 'battlefield']),
      reveal: z.boolean().optional(),
      printedClause: z.string().min(1).max(300).optional(),
    }),
    render: (effect) => {
      if (effect.printedClause !== undefined) return effect.printedClause;
      const count = effect.count ?? 1;
      const plural = count > 1;
      const cardPhrase = effect.permanentOnly === true ? 'permanent card' : plural ? 'cards' : 'card';
      const qty =
        count === 1
          ? `a ${cardPhrase}`
          : `${effect.upTo === true ? 'up to ' : ''}${numberWord(count)} ${cardPhrase}`;
      const rev = effect.reveal === true ? (plural ? 'reveal them, ' : 'reveal it, ') : '';
      const dest = effect.destination === 'hand' ? 'into your hand' : 'onto the battlefield';
      return `Search your library for ${qty} with the same name as target creature, ${rev}put ${plural ? 'them' : 'that card'} ${dest}, then shuffle.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibraryAndGraveyard'),
      filter: CardFilterSchema.optional(),
      names: z.array(z.string().min(1).max(80)).min(1).max(5).optional(),
      count: z.int().min(1).max(10).optional(),
      upTo: z.literal(true).optional(),
      maxManaValueFromChosenX: z.literal(true).optional(),
      destination: z.enum(['hand', 'battlefield', 'battlefieldTapped']),
      reveal: z.boolean().optional(),
      optional: z.literal(true).optional(),
      finalePumpIfXAtLeastTen: z.literal(true).optional(),
      printedClause: z.string().min(1).max(400).optional(),
    }),
    render: (effect) => {
      if (effect.printedClause !== undefined) return effect.printedClause;
      const count = effect.count ?? effect.names?.length ?? 1;
      const plural = count > 1;
      const targetPhrase = effect.names
        ? effect.names.map((n) => `a card named ${n}`).join(', ')
        : `${effect.upTo === true ? 'up to ' : ''}${count === 1 ? withArticle(renderCardFilterNoun(effect.filter ?? {}, false)) : `${numberWord(count)} ${renderCardFilterNoun(effect.filter ?? {}, true)}`}`;
      const mvClause = effect.maxManaValueFromChosenX === true ? ' with mana value X or less' : '';
      const rev = effect.reveal === true ? (plural ? ', reveal them,' : ', reveal it,') : '';
      const dest =
        effect.destination === 'hand'
          ? 'into your hand'
          : effect.destination === 'battlefieldTapped'
            ? 'onto the battlefield tapped'
            : 'onto the battlefield';
      const finale =
        effect.finalePumpIfXAtLeastTen === true
          ? ' If X is 10 or more, creatures you control get +X/+X and gain haste until end of turn.'
          : '';
      const searchLead = effect.optional === true ? 'You may search' : 'Search';
      return `${searchLead} your library and/or graveyard for ${targetPhrase}${mvClause}${rev} and put ${plural ? 'them' : 'it'} ${dest}. If you search your library this way, shuffle.${finale}`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('lookTopSelect'),
      count: AmountSchema,
      revealAll: z.literal(true).optional(),
      filter: CardFilterSchema,
      take: z.union([z.int().min(1).max(10), z.literal('any'), z.literal('chosenX')]),
      optional: z.boolean().optional(),
      revealChosen: z.boolean().optional(),
      destination: z.enum(['hand', 'battlefield', 'battlefieldTapped', 'top']),
      rest: z.enum(['bottom', 'randomBottom', 'graveyard', 'hand', 'shuffle', 'top']),
      secondFilter: CardFilterSchema.optional(),
      secondDestination: z.enum(['hand', 'battlefield', 'battlefieldTapped']).optional(),
      maxManaValueFromChosenX: z.literal(true).optional(),
      bonusIfPutMvAtMost: z
        .strictObject({
          maxMv: z.int().min(0).max(15),
          plusOneCounters: z.int().min(1).max(10),
        })
        .optional(),
      fallbackCounterOnSelf: z.literal(true).optional(),
      fallbackPutAnyToHand: z.literal(true).optional(),
      winIfCountAtLeastLibrary: z.literal(true).optional(),
      chooseCreatureOrLand: z.literal(true).optional(),
      printedClause: z.string().min(1).max(500).optional(),
    }),
    render: (effect, ctx) => {
      if (effect.printedClause !== undefined) return effect.printedClause;
      const verb = effect.revealAll === true ? 'Reveal' : 'Look at';
      const windowPhrase = isLiteralAmount(effect.count)
        ? effect.count === 1
          ? 'card'
          : `${numberWord(effect.count)} cards`
        : 'X cards';
      const hasFilter = Object.keys(effect.filter).length > 0;
      const singularPhrase = hasFilter ? ctx.cardFilterPhrase(effect.filter) : 'a card';
      const pluralPhrase = singularPhrase.replace(/^an? /u, '').replace(/\bcard\b/u, 'cards');
      const mvClause = effect.maxManaValueFromChosenX === true ? ' with mana value X or less' : '';
      const destPhrase = (dest: 'hand' | 'battlefield' | 'battlefieldTapped' | 'top') =>
        dest === 'hand'
          ? 'into your hand'
          : dest === 'top'
            ? 'on top of your library'
            : dest === 'battlefieldTapped'
              ? 'onto the battlefield tapped'
              : 'onto the battlefield';
      const takePlural = effect.take === 'any' || effect.take === 'chosenX' || effect.take > 1;
      const qtyPhrase =
        effect.take === 'any'
          ? `any number of ${pluralPhrase}`
          : effect.take === 'chosenX'
            ? `up to X ${pluralPhrase}`
            : effect.take === 1
              ? singularPhrase
              : `up to ${numberWord(effect.take)} ${pluralPhrase}`;
      const primaryDest = destPhrase(effect.destination);
      const secondPart =
        effect.secondFilter === undefined
          ? ''
          : effect.secondDestination !== undefined && effect.secondDestination !== effect.destination
            ? ` ${primaryDest} and ${ctx.cardFilterPhrase(effect.secondFilter)} from among them ${destPhrase(effect.secondDestination)}`
            : ` and/or ${ctx.cardFilterPhrase(effect.secondFilter)}`;
      const singleDestPart =
        effect.secondFilter !== undefined &&
        effect.secondDestination !== undefined &&
        effect.secondDestination !== effect.destination
          ? ''
          : ` ${primaryDest}`;
      const revealAction =
        effect.revealChosen === true
          ? `reveal ${qtyPhrase}${mvClause}${secondPart} from among them and put ${takePlural || effect.secondFilter !== undefined ? 'them' : 'it'}${singleDestPart}`
          : `put ${qtyPhrase}${mvClause}${secondPart} from among them${singleDestPart}`;
      const lead = effect.optional === true ? 'You may ' : '';
      const pickClause =
        lead.length > 0
          ? `${lead}${revealAction}.`
          : `${revealAction[0]!.toUpperCase()}${revealAction.slice(1)}.`;
      const restPhrase =
        effect.rest === 'graveyard'
          ? 'Put the rest into your graveyard.'
          : effect.rest === 'hand'
            ? 'Put the rest into your hand.'
            : effect.rest === 'shuffle'
              ? 'Then shuffle the rest into your library.'
              : effect.rest === 'top'
                ? 'Put the rest back on top of your library in any order.'
                : `Put the rest on the bottom of your library in ${effect.rest === 'randomBottom' ? 'a random' : 'any'} order.`;
      return `${verb} the top ${windowPhrase} of your library. ${pickClause} ${restPhrase}`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('lookTopSplitZones'),
      mode: z.enum(['expressiveIteration', 'handGraveyardBottom', 'moonlightBargain', 'oneTopRestGraveyard']),
      count: z.int().min(2).max(7),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'expressiveIteration':
          return 'Look at the top three cards of your library. Put one of them into your hand, put one of them on the bottom of your library, and exile one of them. You may play the exiled card this turn.';
        case 'handGraveyardBottom':
          return 'Look at the top three cards of your library. Put one of those cards into your hand, one into your graveyard, and one on the bottom of your library.';
        case 'moonlightBargain':
          return 'Look at the top five cards of your library. For each card, put that card into your graveyard unless you pay 2 life. Then put the rest into your hand.';
        case 'oneTopRestGraveyard':
          return `Look at the top ${numberWord(effect.count)} cards of your library. You may put one of those cards back on top of your library. Put the rest into your graveyard.`;
      }
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('lookTargetPlayerTopLibrary'),
      target: TargetSpecSchema,
      count: AmountSchema,
      action: z.enum([
        'mayGraveyard',
        'mayBottom',
        'oneGraveyardRestTop',
        'exileAnyRestTop',
        'exileOneRestTop',
        'reorderMayShuffle',
        'mayShuffle',
        'bottomAnyRestTop',
      ]),
      printedClause: z.string().min(1).max(350).optional(),
    }),
    render: (effect, ctx) => {
      if (effect.printedClause !== undefined) return effect.printedClause;
      const who = ctx.who(effect.target);
      const windowPhrase = isLiteralAmount(effect.count)
        ? effect.count === 1
          ? 'card'
          : `${numberWord(effect.count)} cards`
        : 'X cards';
      switch (effect.action) {
        case 'mayGraveyard':
          return `Look at the top ${windowPhrase} of ${who}'s library. You may put that card into their graveyard.`;
        case 'mayBottom':
          return `Look at the top ${windowPhrase} of ${who}'s library. You may put that card on the bottom of that player's library.`;
        case 'oneGraveyardRestTop':
          return `Look at the top ${windowPhrase} of ${who}'s library. Put one of those cards into that player's graveyard and the rest on top of their library in any order.`;
        case 'exileAnyRestTop':
          return `Look at the top ${windowPhrase} of ${who}'s library. Exile any number of those cards, then put the rest back in any order.`;
        case 'exileOneRestTop':
          return `Look at the top ${windowPhrase} of ${who}'s library. Exile one of those cards and put the rest back on top of that player's library in any order.`;
        case 'reorderMayShuffle':
          return `Look at the top ${windowPhrase} of ${who}'s library, then put them back in any order. You may have that player shuffle.`;
        case 'mayShuffle':
          return `Look at the top ${windowPhrase} of ${who}'s library. You may then have that player shuffle that library.`;
        case 'bottomAnyRestTop':
          return `Look at the top ${windowPhrase} of ${who}'s library. Put any number of them on the bottom of that library in any order and the rest on top of the library in any order.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('lookTopOneBranch'),
      filter: CardFilterSchema,
      matchDestination: z.enum(['hand', 'battlefield', 'battlefieldTapped']),
      revealOnMatch: z.literal(true).optional(),
      elseDestination: z.enum(['bottom', 'graveyard', 'hand', 'none']),
      elseOptional: z.literal(true).optional(),
      printedClause: z.string().min(1).max(350).optional(),
    }),
    render: (effect) => {
      if (effect.printedClause !== undefined) return effect.printedClause;
      const noun = withArticle(renderCardFilterNoun(effect.filter, false));
      const matchDest =
        effect.matchDestination === 'hand'
          ? 'put it into your hand'
          : effect.matchDestination === 'battlefieldTapped'
            ? 'put it onto the battlefield tapped'
            : 'put it onto the battlefield';
      const matchAction =
        effect.revealOnMatch === true ? `you may reveal it and ${matchDest}` : `you may ${matchDest}`;
      if (effect.elseDestination === 'none') {
        return `Look at the top card of your library. If it's ${noun}, ${matchAction}.`;
      }
      const elseAction =
        effect.elseDestination === 'bottom'
          ? 'put it on the bottom of your library'
          : effect.elseDestination === 'graveyard'
            ? 'put it into your graveyard'
            : 'put it into your hand';
      const may = effect.elseOptional === true ? 'you may ' : '';
      return `Look at the top card of your library. If it's ${noun}, ${matchAction}. Otherwise, ${may}${elseAction}.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),
] as const;
