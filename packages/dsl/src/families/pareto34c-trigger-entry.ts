/**
 * Pareto 34C general CR-faithful effect family for high-frequency `trigger.entry`
 * ETB templates across Scryfall Paper 30k and pinned catalogs:
 * - Optional-cost & reflexive ETB triggers (`entryOptionalCostAction`)
 * - Free graveyard spell casting ETBs (`entryCastFromGraveyardFree`)
 * - Top-of-library reveal/look & multi-pick ETBs (`entryRevealTopPickToHand`)
 * - Hand-reveal disruption & linked exile ETBs (`entryHandDisruptionAction`)
 * - Exile-top free-cast & play-while-control ETBs (`entryExileTopFreeCast`)
 * - Source-control-duration ETBs (`entryControlDurationAction`)
 * - Board sweeps, per-opponent targeted ETBs, bounce-spell-or-permanent & airbend (`entryBoardSweepOrMultiTargetAction`)
 * - Zone, tutor, reanimation, mill-pick & discard-draw ETBs (`entryZoneOrLibraryAction`)
 * - Multi-pay Adversary ETBs (`entryAdversaryMultiPayAction`)
 */
import { z } from 'zod';
import { COUNTER_DECLARATIONS, CounterKindSchema } from '../counters';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import {
  COLOR_WORDS,
  ColorSchema,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  GrantableKeywordSchema,
  SUBTYPE_PATTERN,
} from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

function cap(s: string): string {
  return s.length === 0 ? s : s[0]!.toUpperCase() + s.slice(1);
}

function withArticle(noun: string): string {
  return /^[aeiou]/iu.test(noun) ? `an ${noun}` : `a ${noun}`;
}

function sourceLabel(noun: 'creature' | 'cardName' | undefined, cardName: string): string {
  return noun === 'cardName' ? cardName : 'this creature';
}

const EntryOptionalCostSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('eldraziProcess') }),
  z.strictObject({ kind: z.literal('forage') }),
  z.strictObject({ kind: z.literal('blight'), count: z.int().min(1).max(6) }),
  z.strictObject({ kind: z.literal('payMana'), mana: ManaCostSchema }),
  z.strictObject({ kind: z.literal('payLife'), life: z.int().min(1).max(20) }),
  z.strictObject({
    kind: z.literal('sacrifice'),
    what: z.enum([
      'token',
      'creature',
      'otherCreature',
      'artifact',
      'creatureOrLand',
      'creatureOrVehicle',
      'artifactOrCreature',
      'otherNonlandPermanent',
    ]),
  }),
  z.strictObject({
    kind: z.literal('exileFromGraveyard'),
    count: z.union([z.int().min(1).max(10), z.literal('oneOrMore')]),
    filter: z.enum(['card', 'creature']),
  }),
  z.strictObject({
    kind: z.literal('exileTargetFromGraveyard'),
    filter: z.enum(['creature', 'card']),
  }),
  z.strictObject({
    kind: z.literal('returnControlledPermanent'),
    filter: z.enum(['otherNonland', 'otherCreature']),
  }),
  z.strictObject({
    kind: z.literal('putTargetFromGraveyardOnTop'),
    filter: z.enum(['enchantment', 'creature', 'artifact']),
  }),
  z.strictObject({
    kind: z.literal('discard'),
    count: z.union([z.int().min(1).max(10), z.literal('anyNumber')]),
    filter: z.enum(['card', 'land']),
  }),
  z.strictObject({ kind: z.literal('tapSelf') }),
  z.strictObject({
    kind: z.literal('selfDealDamage'),
    amount: z.int().min(1).max(20),
    to: z.enum(['you', 'otherControlledCreature']),
  }),
  z.strictObject({
    kind: z.literal('removeCountersFromControlled'),
    counter: CounterKindSchema,
  }),
  z.strictObject({
    kind: z.literal('revealSubtypeFromHandOrControl'),
    subtype: z.string().regex(SUBTYPE_PATTERN),
  }),
]);

const EntryOptionalOutcomeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('eachOpponentDiscards'), count: z.int().min(1).max(5) }),
  z.strictObject({
    kind: z.literal('returnTargetFromGraveyardToHand'),
    filter: z.enum(['instantOrSorcery', 'permanent', 'creature']),
  }),
  z.strictObject({
    kind: z.literal('returnTargetFromGraveyardToBattlefield'),
    filter: z.enum(['creature']),
  }),
  z.strictObject({
    kind: z.literal('pumpTarget'),
    power: z.int().min(-20).max(20),
    toughness: z.int().min(-20).max(20),
    upToCount: z.literal(true).optional(),
  }),
  z.strictObject({ kind: z.literal('bounceTarget') }),
  z.strictObject({
    kind: z.literal('exileTarget'),
    untilSelfLeaves: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('destroyTarget'),
    cantRegenerate: z.literal(true).optional(),
  }),
  z.strictObject({ kind: z.literal('scry'), count: z.int().min(1).max(10) }),
  z.strictObject({ kind: z.literal('draw'), count: z.int().min(1).max(10) }),
  z.strictObject({
    kind: z.literal('gainLife'),
    amount: z.union([z.int().min(1).max(20), z.literal('paidMv')]),
  }),
  z.strictObject({
    kind: z.literal('gainLifeAndDraw'),
    amount: z.literal('sacrificedPower'),
  }),
  z.strictObject({
    kind: z.literal('putCountersSelf'),
    counter: CounterKindSchema,
    count: z.union([z.int().min(1).max(10), z.literal('paidCount'), z.literal('twicePaidCount')]),
    thenScry: z.int().min(1).max(5).optional(),
    thenDrawPaid: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('putCountersTarget'),
    counter: CounterKindSchema,
    count: z.int().min(1).max(10),
    thenDraw: z.int().min(1).max(5).optional(),
  }),
  z.strictObject({ kind: z.literal('tapTargetAndStun'), count: z.int().min(1).max(5) }),
  z.strictObject({ kind: z.literal('tapAllOpponentCreaturesAndStun'), count: z.int().min(1).max(5) }),
  z.strictObject({ kind: z.literal('dealDamageTarget'), amount: z.int().min(1).max(20) }),
  z.strictObject({ kind: z.literal('proliferate') }),
  z.strictObject({ kind: z.literal('allOtherCreaturesPumpMinusPaid') }),
  z.strictObject({ kind: z.literal('blight'), count: z.int().min(1).max(6) }),
  z.strictObject({
    kind: z.literal('searchLibraryToHand'),
    cardType: z.enum(['enchantment', 'artifact', 'creature']),
  }),
]);

export const pareto34cTriggerEntryFamily = [
  /** CR 603.12 / 118.12: optional-cost and reflexive ETB triggers. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('entryOptionalCostAction'),
      cost: EntryOptionalCostSchema,
      polarity: z.enum(['ifYouDo', 'whenYouDo', 'ifYouDont']).optional(),
      outcome: EntryOptionalOutcomeSchema,
      target: TargetSpecSchema.optional(),
      sourceNoun: z.enum(['creature', 'cardName']).optional(),
    }),
    render: (effect, ctx) => {
      const src = sourceLabel(effect.sourceNoun, ctx.cardName);
      let costText: string;
      switch (effect.cost.kind) {
        case 'eldraziProcess':
          costText = "put a card an opponent owns from exile into that player's graveyard";
          break;
        case 'forage':
          costText = 'forage';
          break;
        case 'blight':
          costText = `blight ${String(effect.cost.count)}`;
          break;
        case 'payMana':
          costText = `pay ${formatManaCost(effect.cost.mana)}`;
          break;
        case 'payLife':
          costText = `pay ${String(effect.cost.life)} life`;
          break;
        case 'sacrifice': {
          const whatMap: Record<typeof effect.cost.what, string> = {
            token: 'a token',
            creature: 'a creature',
            otherCreature: 'another creature',
            artifact: 'an artifact',
            creatureOrLand: 'a creature or land',
            creatureOrVehicle: 'a creature or Vehicle',
            artifactOrCreature: 'an artifact or creature',
            otherNonlandPermanent: 'another nonland permanent',
          };
          costText = `sacrifice ${whatMap[effect.cost.what]}`;
          break;
        }
        case 'exileFromGraveyard': {
          const noun = effect.cost.filter === 'creature' ? 'creature card' : 'card';
          if (effect.cost.count === 'oneOrMore') {
            costText = `exile one or more ${noun}s from your graveyard`;
          } else {
            costText =
              effect.cost.count === 1
                ? `exile ${withArticle(noun)} from your graveyard`
                : `exile ${numberWord(effect.cost.count)} ${noun}s from your graveyard`;
          }
          break;
        }
        case 'exileTargetFromGraveyard':
          costText =
            effect.cost.filter === 'creature'
              ? 'exile target creature card from a graveyard'
              : 'exile target card from a graveyard';
          break;
        case 'returnControlledPermanent':
          costText =
            effect.cost.filter === 'otherNonland'
              ? "return another target nonland permanent you control to its owner's hand"
              : "return another target creature you control to its owner's hand";
          break;
        case 'putTargetFromGraveyardOnTop':
          costText = `put target ${effect.cost.filter} card from your graveyard on top of your library`;
          break;
        case 'discard': {
          const noun = effect.cost.filter === 'land' ? 'land card' : 'card';
          if (effect.cost.count === 'anyNumber') {
            costText = `discard any number of ${noun}s`;
          } else {
            costText =
              effect.cost.count === 1
                ? `discard ${withArticle(noun)}`
                : `discard ${numberWord(effect.cost.count)} ${noun}s`;
          }
          break;
        }
        case 'tapSelf':
          costText = 'tap it';
          break;
        case 'selfDealDamage':
          costText =
            effect.cost.to === 'you'
              ? `have ${src} deal ${String(effect.cost.amount)} damage to you`
              : `have ${src} deal ${String(effect.cost.amount)} damage to another creature you control`;
          break;
        case 'removeCountersFromControlled': {
          const cname = COUNTER_DECLARATIONS[effect.cost.counter].printName;
          costText = `remove any number of ${cname} counters from among creatures you control`;
          break;
        }
        case 'revealSubtypeFromHandOrControl':
          costText = `reveal ${withArticle(effect.cost.subtype)} card from your hand`;
          break;
      }

      const bridge =
        effect.cost.kind === 'revealSubtypeFromHandOrControl'
          ? `If you do or if you control another ${effect.cost.subtype},`
          : effect.polarity === 'whenYouDo'
            ? 'When you do,'
            : effect.polarity === 'ifYouDont'
              ? "If you don't,"
              : 'If you do,';

      let outcomeText: string;
      const o = effect.outcome;
      switch (o.kind) {
        case 'eachOpponentDiscards':
          outcomeText =
            o.count === 1
              ? 'each opponent discards a card'
              : `each opponent discards ${numberWord(o.count)} cards`;
          break;
        case 'returnTargetFromGraveyardToHand':
          outcomeText =
            o.filter === 'instantOrSorcery'
              ? 'return target instant or sorcery card from your graveyard to your hand'
              : `return target ${o.filter} card from your graveyard to your hand`;
          break;
        case 'returnTargetFromGraveyardToBattlefield':
          outcomeText = 'return target creature card from your graveyard to the battlefield';
          break;
        case 'pumpTarget': {
          const pt = `${o.power >= 0 ? '+' : ''}${String(o.power)}/${o.toughness >= 0 ? '+' : ''}${String(o.toughness)}`;
          outcomeText = o.upToCount
            ? `up to that many target creatures each get ${pt} until end of turn`
            : `target creature gets ${pt} until end of turn`;
          break;
        }
        case 'bounceTarget':
          outcomeText = "return target creature to its owner's hand";
          break;
        case 'exileTarget':
          outcomeText = o.untilSelfLeaves
            ? `exile target permanent until ${src} leaves the battlefield`
            : 'exile target permanent';
          break;
        case 'destroyTarget':
          outcomeText = o.cantRegenerate
            ? "destroy target creature and it can't be regenerated"
            : 'destroy target permanent';
          break;
        case 'scry':
          outcomeText = `scry ${String(o.count)}`;
          break;
        case 'draw':
          outcomeText = o.count === 1 ? 'draw a card' : `draw ${numberWord(o.count)} cards`;
          break;
        case 'gainLife':
          outcomeText =
            o.amount === 'paidMv'
              ? 'you gain life equal to its mana value'
              : `you gain ${String(o.amount)} life`;
          break;
        case 'gainLifeAndDraw':
          outcomeText = "you gain X life and draw X cards, where X is that creature's power";
          break;
        case 'putCountersSelf': {
          const cname = COUNTER_DECLARATIONS[o.counter].printName;
          const cntStr =
            o.count === 'paidCount'
              ? `that many ${cname} counters`
              : o.count === 'twicePaidCount'
                ? `twice that many ${cname} counters`
                : o.count === 1
                  ? `${withArticle(cname)} counter`
                  : `${numberWord(o.count)} ${cname} counters`;
          outcomeText = `put ${cntStr} on ${src}`;
          if (o.thenScry !== undefined) outcomeText += `, then scry ${String(o.thenScry)}`;
          if (o.thenDrawPaid) outcomeText += ' and draw that many cards';
          break;
        }
        case 'putCountersTarget': {
          const cname = COUNTER_DECLARATIONS[o.counter].printName;
          const cntStr =
            o.count === 1 ? `${withArticle(cname)} counter` : `${numberWord(o.count)} ${cname} counters`;
          outcomeText = `put ${cntStr} on target creature`;
          if (o.thenDraw !== undefined) {
            outcomeText +=
              o.thenDraw === 1 ? ' and draw a card' : ` and draw ${numberWord(o.thenDraw)} cards`;
          }
          break;
        }
        case 'tapTargetAndStun':
          outcomeText =
            o.count === 1
              ? 'tap target creature an opponent controls and put a stun counter on it'
              : `tap target creature an opponent controls and put ${numberWord(o.count)} stun counters on it`;
          break;
        case 'tapAllOpponentCreaturesAndStun':
          outcomeText =
            o.count === 1
              ? 'tap all creatures your opponents control, then put a stun counter on each of those creatures'
              : `tap all creatures your opponents control, then put ${numberWord(o.count)} stun counters on each of those creatures`;
          break;
        case 'dealDamageTarget':
          outcomeText = `${src} deals ${String(o.amount)} damage to target creature or player`;
          break;
        case 'proliferate':
          outcomeText = 'proliferate';
          break;
        case 'allOtherCreaturesPumpMinusPaid':
          outcomeText =
            'each other creature gets -X/-X until end of turn, where X is the number of cards exiled this way';
          break;
        case 'blight':
          outcomeText = `blight ${String(o.count)}`;
          break;
        case 'searchLibraryToHand':
          outcomeText = `search your library for ${withArticle(o.cardType)} card, reveal it, put it into your hand, then shuffle`;
          break;
      }

      if (
        effect.cost.kind === 'discard' &&
        effect.cost.count === 'anyNumber' &&
        effect.outcome.kind === 'putCountersSelf'
      ) {
        return `You may ${costText}. ${cap(outcomeText)}.`;
      }
      return `You may ${costText}. ${bridge} ${outcomeText}.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'targetCreature',
        'targetCreatureYouControl',
        'targetCreatureOpponentControls',
        'targetPermanent',
        'targetPermanentYouControl',
        'targetPermanentOpponentControls',
        'anyTarget',
        'targetPlayer',
        'targetCardInYourGraveyard',
        'targetCardInAGraveyard',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 601.2 / 707.12: cast a matching spell from a graveyard without paying its mana cost (exile replacement). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('entryCastFromGraveyardFree'),
      cardTypes: z
        .array(z.enum(['instant', 'sorcery', 'artifact', 'nonland']))
        .min(1)
        .max(3),
      maxManaValue: z.union([z.int().min(0).max(15), z.literal('controlledSubtypeCount'), z.literal('none')]),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      whoseGraveyard: z.enum(['your', 'any']),
      exileAndCopy: z.literal(true).optional(),
      exileInsteadOfGraveyard: z.boolean(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect) => {
      const typesText = effect.cardTypes.join(' or ');
      const mvText =
        effect.maxManaValue === 'none'
          ? ''
          : effect.maxManaValue === 'controlledSubtypeCount'
            ? ` with mana value less than or equal to the number of ${effect.subtype ?? 'Spirit'}s you control`
            : ` with mana value ${String(effect.maxManaValue)} or less`;
      const gyText = effect.whoseGraveyard === 'your' ? 'from your graveyard' : 'from a graveyard';
      if (effect.exileAndCopy) {
        return `Exile target ${typesText} card${mvText} ${gyText}. Copy it, then you may cast the copy without paying its mana cost.`;
      }
      const exileClause = effect.exileInsteadOfGraveyard
        ? ' If that spell would be put into a graveyard, exile it instead.'
        : '';
      return `You may cast target ${typesText} card${mvText} ${gyText} without paying its mana cost.${exileClause}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard', 'targetCardInAGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 701.16: reveal/look at top N cards of your library and pick matching cards into your hand. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('entryRevealTopPickToHand'),
      count: z.int().min(1).max(15),
      lookInsteadOfReveal: z.literal(true).optional(),
      pickMode: z.enum([
        'onePerColorPair',
        'onePerCardType',
        'anyNumberMatching',
        'oneOfEachSubtype',
        'upToOneMatching',
      ]),
      cardTypes: z
        .array(z.enum(['creature', 'land', 'artifact', 'enchantment', 'instant', 'sorcery', 'planeswalker']))
        .min(1)
        .max(4)
        .optional(),
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(4).optional(),
    }),
    render: (effect) => {
      const verb = effect.lookInsteadOfReveal ? 'Look at' : 'Reveal';
      const head = `${verb} the top ${numberWord(effect.count)} cards of your library.`;
      let pick: string;
      switch (effect.pickMode) {
        case 'onePerColorPair':
          pick =
            'For each color pair, choose a card that is exactly those colors from among them. Put the chosen cards into your hand and the rest on the bottom of your library in a random order.';
          break;
        case 'onePerCardType':
          pick =
            'For each card type, you may put a card of that type from among the revealed cards into your hand. Put the rest on the bottom of your library in a random order.';
          break;
        case 'anyNumberMatching':
          pick = `Put any number of ${(effect.cardTypes ?? ['creature']).join(' and/or ')} cards from among them into your hand and the rest on the bottom of your library in a random order.`;
          break;
        case 'oneOfEachSubtype':
          pick = `You may reveal ${(effect.subtypes ?? []).map((s) => `${withArticle(s)} card`).join(', and/or ')} from among them and put them into your hand. Put the rest on the bottom of your library in a random order.`;
          break;
        case 'upToOneMatching':
          pick = `Put ${(effect.subtypes ?? []).map((s) => withArticle(s)).join(', or ')} card from among them into your hand and the rest on the bottom of your library in a random order.`;
          break;
      }
      return `${head} ${pick}`;
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 607.2 / 701.16: hand-reveal disruption ETBs (Vendilion Clique, Valki, Zero). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('entryHandDisruptionAction'),
      mode: z.enum([
        'tuckNonlandAndDraw',
        'eachOpponentExileCreatureUntilSelfLeaves',
        'exileNonlandTaxedPlay',
      ]),
      target: TargetSpecSchema.optional(),
      taxGeneric: z.int().min(0).max(5).optional(),
    }),
    render: (effect, ctx) => {
      switch (effect.mode) {
        case 'tuckNonlandAndDraw':
          return "Look at target player's hand. You may choose a nonland card from it. If you do, that player reveals the chosen card, puts it on the bottom of their library, then draws a card.";
        case 'eachOpponentExileCreatureUntilSelfLeaves':
          return `Each opponent reveals their hand. For each opponent, exile a creature card they revealed this way until ${ctx.cardName} leaves the battlefield.`;
        case 'exileNonlandTaxedPlay':
          return `Look at target opponent's hand. You may exile a nonland card from it. For as long as that card remains exiled, its owner may play it. A spell cast this way costs {${String(effect.taxGeneric ?? 2)}} more to cast.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 601.2 / 607.2: exile-top free-cast (Etali) and exile-play-while-control ETBs (Gwen Stacy, Victor Mancha). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('entryExileTopFreeCast'),
      mode: z.enum([
        'eachPlayerExileUntilNonlandCastFree',
        'exileTopPlayWhileControl',
        'exileTargetGraveyardPlayWhileControl',
      ]),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect, ctx) => {
      switch (effect.mode) {
        case 'eachPlayerExileUntilNonlandCastFree':
          return 'Each player exiles cards from the top of their library until they exile a nonland card. You may cast any number of spells from among the nonland cards exiled this way without paying their mana costs.';
        case 'exileTopPlayWhileControl':
          return `Exile the top card of your library. You may play that card for as long as you control ${ctx.cardName}.`;
        case 'exileTargetGraveyardPlayWhileControl':
          return `Exile target card from your graveyard. You may play it for as long as you control ${ctx.cardName}.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard', 'targetCardInAGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 611.2b: ETB continuous effects lasting for as long as you control the source permanent. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('entryControlDurationAction'),
      mode: z.enum([
        'tapCantUntapWhileControl',
        'grantIndestructibleWhileControl',
        'gainControlAndOptionalAttachEquipment',
      ]),
      target: TargetSpecSchema,
      sourceNoun: z.enum(['creature', 'cardName']).optional(),
    }),
    render: (effect, ctx) => {
      const src = sourceLabel(effect.sourceNoun, ctx.cardName);
      switch (effect.mode) {
        case 'tapCantUntapWhileControl':
          return `Tap target creature. It doesn't untap during its controller's untap step for as long as you control ${src}.`;
        case 'grantIndestructibleWhileControl':
          return `Another target permanent gains indestructible for as long as you control ${src}.`;
        case 'gainControlAndOptionalAttachEquipment':
          return `Gain control of target noncreature artifact for as long as you control ${src}. Then you may attach an Equipment you control to ${src}.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetCreatureOpponentControls', 'targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 701: generalized board sweeps, per-opponent targeted ETBs, Venser bounce, Airbend, and keyword-counter ETBs. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('entryBoardSweepOrMultiTargetAction'),
      mode: z.enum([
        'destroyAllOpponentMatchingGainLife',
        'forEachOpponentUpToOneTarget',
        'doubleOtherControlledPowerAndKeyword',
        'returnOtherNonlandEnteredThisTurn',
        'eachPlayerSacrificeHalfNonSubtype',
        'flipCoinDestroyNonSubtypes',
        'gainControlAndUntapAllSubtype',
        'subtypeCreaturesGainKeywordUntilEot',
        'targetPermanentKeywordAndTypeCounter',
        'tuckTargetSecondOrBottom',
        'exileAnyNumberControlledReturnEndStepLandsTapped',
        'targetLosesAbilitiesAndKeywordCounters',
        'suspectTarget',
        'airbendTarget',
        'bounceTargetSpellOrPermanent',
      ]),
      target: TargetSpecSchema.optional(),
      amount: z.int().min(0).max(20).optional(),
      keyword: GrantableKeywordSchema.optional(),
      keywords: z.array(GrantableKeywordSchema).min(1).max(5).optional(),
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(4).optional(),
      filterKind: z.enum(['tappedCreatures', 'artifactsAndEnchantments']).optional(),
      subAction: z
        .enum(['minusCountersGreatestGyMv', 'tapAndStun', 'damage', 'threatenSubtypeHaste'])
        .optional(),
      maxManaValue: z.int().min(0).max(10).optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'destroyAllOpponentMatchingGainLife':
          return effect.filterKind === 'artifactsAndEnchantments'
            ? 'Destroy all artifacts and enchantments your opponents control. You gain 1 life for each permanent destroyed this way.'
            : 'Destroy all tapped creatures your opponents control. You gain 1 life for each creature destroyed this way.';
        case 'forEachOpponentUpToOneTarget':
          switch (effect.subAction) {
            case 'minusCountersGreatestGyMv':
              return 'For each opponent, put X -1/-1 counters on up to one target creature that player controls, where X is the greatest mana value among cards in your graveyard.';
            case 'tapAndStun':
              return 'For each opponent, tap up to one target creature that player controls. Put a stun counter on each of those creatures.';
            case 'damage':
              return `For each opponent, this creature deals ${String(effect.amount ?? 3)} damage to up to one target creature that player controls.`;
            case 'threatenSubtypeHaste':
            default:
              return `For each opponent, gain control of up to one target creature that player controls with mana value ${String(effect.maxManaValue ?? 3)} or less until end of turn. Untap those creatures. Until end of turn, they become ${effect.subtypes?.[0] ?? 'Warrior'}s in addition to their other types and gain haste.`;
          }
        case 'doubleOtherControlledPowerAndKeyword':
          return `Double the power of each other creature you control until end of turn. Those creatures gain ${effect.keyword ? GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword] : 'vigilance'} until end of turn.`;
        case 'returnOtherNonlandEnteredThisTurn':
          return "Return each other nonland permanent that entered this turn to its owner's hand.";
        case 'eachPlayerSacrificeHalfNonSubtype':
          return `Each player sacrifices half the non-${effect.subtypes?.[0] ?? 'God'} creatures they control of their choice, rounded down.`;
        case 'flipCoinDestroyNonSubtypes':
          return `Flip a coin for each creature that isn't ${(effect.subtypes ?? ['Demon']).map(withArticle).join(', ')}. Destroy each creature whose coin comes up tails.`;
        case 'gainControlAndUntapAllSubtype':
          return `Gain control of all ${effect.subtypes?.[0] ?? 'Dragon'}s, then untap all ${effect.subtypes?.[0] ?? 'Dragon'}s.`;
        case 'subtypeCreaturesGainKeywordUntilEot':
          return `${(effect.subtypes ?? []).map((s) => `${s}s`).join(' and ')} you control gain ${effect.keyword ? GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword] : 'indestructible'} until end of turn.`;
        case 'targetPermanentKeywordAndTypeCounter':
          return `Target permanent you control gains ${effect.keyword ? GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword] : 'hexproof'} until end of turn. Put a +1/+1 counter on it if it's a creature. Put a loyalty counter on it if it's a planeswalker.`;
        case 'tuckTargetSecondOrBottom':
          return "Target permanent's owner puts it into their library second from the top or on the bottom.";
        case 'exileAnyNumberControlledReturnEndStepLandsTapped':
          return "Exile any number of other target permanents you control. Return those cards to the battlefield under their owner's control at the beginning of the next end step. If a land enters this way, it enters tapped.";
        case 'targetLosesAbilitiesAndKeywordCounters':
          return `Up to one other target creature loses all abilities. Put ${(effect.keywords ?? []).map((k) => `${withArticle(GRANTABLE_KEYWORD_PRINT_NAMES[k])} counter`).join(', ')} on that creature.`;
        case 'suspectTarget':
          return 'Suspect up to one target creature.';
        case 'airbendTarget':
          return 'Airbend up to one other target creature or spell.';
        case 'bounceTargetSpellOrPermanent':
          return "Return target spell or permanent to its owner's hand.";
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'targetCreature',
        'targetCreatureOpponentControls',
        'targetPermanent',
        'targetPermanentYouControl',
        'anyTarget',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 701: generalized zone, tutor, reanimation, mill-pick, counter-manipulation, and discard-draw ETBs. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('entryZoneOrLibraryAction'),
      mode: z.enum([
        'returnGyCreatureAndCountersPerCreature',
        'returnGyPermanentDiedThisTurnAndRingTempts',
        'counterTargetThenCounterEachWithCounter',
        'bounceControlledIfArtifactCounterSelf',
        'millThenDoubleGyCreatureCountersSelf',
        'returnGyCreatureHandOrBattlefieldIfGainedLife',
        'searchBasicLandTopOrBattlefieldIfSubtype',
        'searchArtifactHandIfSubtypeElseTop',
        'optionalDiscardHandDrawDevotion',
        'optionalDiscardHandDrawDamageToTargetOpponent',
        'searchLibraryOrGyForNamedToHand',
        'searchLibraryOrGyForVanillaCreatureToHand',
        'searchLibraryAnyNumberSubtypeToGy',
        'eachOpponentMayPutLegendaryCreatureFromHand',
        'removeUpToNCountersTarget',
        'putAnyNumberCreaturesFromHand',
        'putAuraOrEquipmentFromHandOrGyAttached',
        'putCreatureFromHandOrGyHasteBounceEndStep',
        'putCommanderFromCommandZoneHasteReturnEndStep',
        'drawUpToHandSize',
        'millAndReturnOneOfTypeToHand',
        'drawThenDelayedUpkeepRandomDiscard',
        'searchUpToNDifferentNamedSubtypeToHand',
        'countersOnTargetLandBecomeCreature',
        'returnTargetGyCardToHandExcludeSubtype',
        'targetPlayerLosesLifeEqualSelfCounters',
      ]),
      target: TargetSpecSchema.optional(),
      amount: z.int().min(1).max(15).optional(),
      maxManaValue: z.int().min(0).max(10).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      cardName: z.string().min(1).max(80).optional(),
      color: ColorSchema.optional(),
      cardType: z.enum(['enchantment', 'creature', 'artifact', 'historic']).optional(),
      counter: CounterKindSchema.optional(),
    }),
    render: (effect, ctx) => {
      switch (effect.mode) {
        case 'returnGyCreatureAndCountersPerCreature':
          return `Return up to one target creature card with mana value ${String(effect.maxManaValue ?? 3)} or less from your graveyard to the battlefield. Then put a +1/+1 counter on ${ctx.cardName} for each creature you control.`;
        case 'returnGyPermanentDiedThisTurnAndRingTempts':
          return 'Choose up to one target permanent card in your graveyard that was put there from the battlefield this turn. Return it to your hand. Then the Ring tempts you.';
        case 'counterTargetThenCounterEachWithCounter':
          return 'Put a +1/+1 counter on target creature. Then put a +1/+1 counter on each creature you control with a counter on it.';
        case 'bounceControlledIfArtifactCounterSelf':
          return `Return up to one other target artifact or creature you control to its owner's hand. If it was an artifact, put a +1/+1 counter on ${ctx.cardName}.`;
        case 'millThenDoubleGyCreatureCountersSelf':
          return `Mill ${numberWord(effect.amount ?? 3)} cards. Then put X +1/+1 counters on ${ctx.cardName}, where X is twice the number of creature cards in your graveyard.`;
        case 'returnGyCreatureHandOrBattlefieldIfGainedLife':
          return `Return target creature card with mana value ${String(effect.maxManaValue ?? 3)} or less from your graveyard to your hand. If you gained life this turn, return that card to the battlefield instead.`;
        case 'searchBasicLandTopOrBattlefieldIfSubtype':
          return `You may search your library for a basic land card, reveal it, then shuffle and put that card on top. If you control ${withArticle(effect.subtype ?? 'Dragon')}, put that card onto the battlefield tapped instead.`;
        case 'searchArtifactHandIfSubtypeElseTop':
          return `You may search your library for an artifact card, reveal it, then shuffle. Put that card into your hand if you control ${withArticle(effect.subtype ?? 'Assassin')}. Otherwise, put that card on top of your library.`;
        case 'optionalDiscardHandDrawDevotion':
          return `You may discard your hand, then draw cards equal to your devotion to ${COLOR_WORDS[effect.color ?? 'R']}.`;
        case 'optionalDiscardHandDrawDamageToTargetOpponent':
          return 'You may discard your hand and draw cards equal to the damage dealt to target opponent this turn.';
        case 'searchLibraryOrGyForNamedToHand':
          return `You may search your library and/or graveyard for a card named ${effect.cardName ?? ctx.cardName}, reveal it, then put it into your hand. If you search your library this way, shuffle.`;
        case 'searchLibraryOrGyForVanillaCreatureToHand':
          return 'You may search your library and/or graveyard for a creature card with no abilities, reveal it, and put it into your hand. If you search your library this way, shuffle.';
        case 'searchLibraryAnyNumberSubtypeToGy':
          return `You may search your library for any number of ${effect.subtype ?? 'Spirit'} cards, put them into your graveyard, then shuffle.`;
        case 'eachOpponentMayPutLegendaryCreatureFromHand':
          return 'Each opponent may put a legendary creature card from their hand onto the battlefield.';
        case 'removeUpToNCountersTarget':
          return effect.amount === 1
            ? 'You may remove a counter from target permanent.'
            : `Remove up to ${numberWord(effect.amount ?? 3)} counters from another target creature or planeswalker.`;
        case 'putAnyNumberCreaturesFromHand':
          return 'Put any number of creature cards from your hand onto the battlefield.';
        case 'putAuraOrEquipmentFromHandOrGyAttached':
          return `You may put an Aura or Equipment card from your hand or graveyard onto the battlefield attached to ${ctx.cardName}.`;
        case 'putCreatureFromHandOrGyHasteBounceEndStep':
          return `You may put a creature card with mana value ${String(effect.maxManaValue ?? 3)} or less from your hand or graveyard onto the battlefield. That creature gains haste. Return it to your hand at the beginning of the next end step.`;
        case 'putCommanderFromCommandZoneHasteReturnEndStep':
          return 'You may put a commander you own from the command zone onto the battlefield. It gains haste. Return it to the command zone at the beginning of the next end step.';
        case 'drawUpToHandSize':
          return `If you have fewer than ${numberWord(effect.amount ?? 4)} cards in hand, draw cards equal to the difference.`;
        case 'millAndReturnOneOfTypeToHand':
          return `Mill ${numberWord(effect.amount ?? 5)} cards. Put up to one ${effect.cardType ?? 'enchantment'} card milled this way into your hand.`;
        case 'drawThenDelayedUpkeepRandomDiscard':
          return `Draw ${numberWord(effect.amount ?? 3)} cards. At the beginning of your next upkeep, discard ${numberWord(effect.amount ?? 3)} cards at random.`;
        case 'searchUpToNDifferentNamedSubtypeToHand':
          return `Search your library for up to ${numberWord(effect.amount ?? 5)} ${effect.subtype ?? 'Dragon'} cards not named ${ctx.cardName} that each have different names, reveal them, put them into your hand, then shuffle.`;
        case 'countersOnTargetLandBecomeCreature':
          return `You may put ${numberWord(effect.amount ?? 3)} +1/+1 counters on target land you control. If you do, that land becomes a 0/0 ${effect.subtype ?? 'Elemental'} creature with haste that's still a land.`;
        case 'returnTargetGyCardToHandExcludeSubtype':
          return `Return target ${effect.cardType ?? 'enchantment'} card that isn't ${withArticle(effect.subtype ?? 'God')} from your graveyard to your hand.`;
        case 'targetPlayerLosesLifeEqualSelfCounters':
          return `Target player loses life equal to the number of ${COUNTER_DECLARATIONS[effect.counter ?? 'plusOnePlusOne'].printName} counters on it.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'targetCreature',
        'targetPermanent',
        'targetPermanentYouControl',
        'targetPlayer',
        'targetOpponent',
        'targetCardInYourGraveyard',
        'targetCardInAGraveyard',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 603.12: Midnight Hunt Adversary multi-pay ETB cycle. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('entryAdversaryMultiPayAction'),
      mana: ManaCostSchema,
      mode: z.enum(['animateLands', 'phaseOutPermanents', 'exileCopyCastGySpells']),
      power: z.int().min(0).max(10).optional(),
      toughness: z.int().min(0).max(10).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      maxManaValue: z.int().min(0).max(10).optional(),
    }),
    render: (effect) => {
      const costStr = formatManaCost(effect.mana);
      const tail =
        effect.mode === 'animateLands'
          ? `up to that many target lands you control become ${String(effect.power ?? 3)}/${String(effect.toughness ?? 3)} ${effect.subtype ?? 'Wolf'} creatures with haste that are still lands`
          : effect.mode === 'phaseOutPermanents'
            ? 'up to that many other target artifacts, creatures, and/or enchantments phase out'
            : `exile up to that many target instant and/or sorcery cards with mana value ${String(effect.maxManaValue ?? 3)} or less from your graveyard and copy them. You may cast any number of the copies without paying their mana costs`;
      return `You may pay ${costStr} any number of times. When you pay this cost one or more times, put that many +1/+1 counters on this creature, then ${tail}.`;
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
