/**
 * Pareto 27B general CR-faithful effect family for:
 * - CR 709.5 Duskmourn Rooms & remaining split spells (manifestDread, dealDamageGainExcessLife,
 *   exileTopPlayUntilEndOfNextTurn, tapAndPutStunCounters, createSpiritTokenPerUnlockedDoor,
 *   millAndReturnCards, surveilAndWinIfUnlockedDoors, split-spell board/zone actions)
 * - High-Pareto ETB triggers (`trigger.entry`: connive, goadOpponentsCreaturesUntilNextTurn,
 *   detainOpponentNonlandsMaxMv, destroyUpToNAndCreateControllerTokens, exchangeControlByMaxPower,
 *   sacrificeSelfAndEffectTriggeringCreature, mayCostThenEffect, attachSelfOrEquipmentToCreature,
 *   castInstantOrSorceryFromGraveyardFreeExile, sacrificeSelfUnlessEscaped,
 *   suspectAndGoadTargetCreature)
 * - High-Pareto step triggers (`trigger.step`: removeAllChargeCountersAddAnyColorMana,
 *   shareControlledKeywordsUntilEot, triggeringPlayerStepAction, stepBoardAction)
 */
import { z } from 'zod';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import { GRANTABLE_KEYWORD_PRINT_NAMES, GrantableKeywordSchema, ManaColorSchema } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

function formatSigned(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

const MayCostSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('sacrifice'),
    filter: z.enum([
      'creature',
      'anotherCreature',
      'artifact',
      'anotherArtifact',
      'enchantment',
      'land',
      'permanent',
      'anotherPermanent',
      'artifactOrCreature',
      'anotherCreatureOrArtifact',
      'anotherCreatureOrEnchantment',
      'zombieUpToThree',
      'anyNumberOtherPermanents',
    ]),
  }),
  z.strictObject({
    kind: z.literal('discard'),
    filter: z.enum(['card', 'creatureCard', 'landCard', 'hand', 'oneOrMoreLandCards']),
  }),
  z.strictObject({
    kind: z.literal('exileFromGraveyard'),
    filter: z.enum(['card', 'creatureCard', 'instantOrSorceryCard']),
  }),
  z.strictObject({
    kind: z.literal('payMana'),
    mana: ManaCostSchema,
  }),
  z.strictObject({
    kind: z.literal('payLife'),
    life: z.int().min(1).max(20),
  }),
  z.strictObject({
    kind: z.literal('payEnergy'),
    energy: z.int().min(1).max(10),
  }),
  z.strictObject({
    kind: z.literal('returnToHand'),
    filter: z.enum(['anotherPermanent', 'enchantment', 'creature', 'land']),
  }),
  z.strictObject({
    kind: z.literal('sacrificeArtifactOrDiscardCard'),
  }),
  z.strictObject({
    kind: z.literal('sacrificeCreatureOrDiscardCreature'),
  }),
]);

const MayOutcomeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('drawCards'), count: z.int().min(1).max(7) }),
  z.strictObject({
    kind: z.literal('targetPlayerDrawsAndLosesLife'),
    draw: z.int().min(1).max(7),
    life: z.int().min(1).max(10),
  }),
  z.strictObject({
    kind: z.literal('destroyTarget'),
    targetKind: z.enum(['creature', 'creatureOpponentControls', 'nonlandPermanent', 'artifactOrEnchantment']),
  }),
  z.strictObject({
    kind: z.literal('dealDamage'),
    amount: z.int().min(1).max(10),
    targetKind: z.enum(['anyTarget', 'targetCreature', 'eachOpponent']),
  }),
  z.strictObject({ kind: z.literal('gainLife'), amount: z.int().min(1).max(10) }),
  z.strictObject({ kind: z.literal('putCountersOnUpToTwoTargets'), count: z.int().min(1).max(4) }),
  z.strictObject({
    kind: z.literal('putCounterAndGrantKeyword'),
    keyword: GrantableKeywordSchema,
  }),
  z.strictObject({
    kind: z.literal('pumpAndGrantKeyword'),
    power: z.int().min(-10).max(10),
    toughness: z.int().min(-10).max(10),
    keyword: GrantableKeywordSchema.optional(),
  }),
  z.strictObject({ kind: z.literal('untapSelf') }),
  z.strictObject({ kind: z.literal('drawAndCounterSelf') }),
  z.strictObject({
    kind: z.literal('returnFromGraveyardToHand'),
    filter: z.enum([
      'instantOrSorcery',
      'artifactOrEnchantment',
      'creature',
      'nonlandPermanent',
      'permanent',
    ]),
  }),
  z.strictObject({ kind: z.literal('searchBasicLandsTapped'), maxCount: z.int().min(1).max(3) }),
  z.strictObject({ kind: z.literal('searchCreatureToHand') }),
  z.strictObject({ kind: z.literal('searchEquipmentByXToBattlefield') }),
  z.strictObject({ kind: z.literal('pumpTargetPlusXPlusZero') }),
  z.strictObject({ kind: z.literal('eachOpponentSacrificesPerCount') }),
  z.strictObject({ kind: z.literal('drawPerCount') }),
  z.strictObject({ kind: z.literal('dinosaurBite') }),
  z.strictObject({ kind: z.literal('drawEqualToHandDiscarded') }),
  z.strictObject({ kind: z.literal('returnUpToDiscardedFromGraveyard') }),
  z.strictObject({ kind: z.literal('gainControlOpponentCreatureLessPowerUntapHaste') }),
  z.strictObject({ kind: z.literal('eachOpponentDiscards') }),
  z.strictObject({ kind: z.literal('bounceTargetCreature') }),
]);

function renderMayCost(cost: z.infer<typeof MayCostSchema>): string {
  switch (cost.kind) {
    case 'sacrifice': {
      const labels: Record<typeof cost.filter, string> = {
        creature: 'a creature',
        anotherCreature: 'another creature',
        artifact: 'an artifact',
        anotherArtifact: 'another artifact',
        enchantment: 'an enchantment',
        land: 'a land',
        permanent: 'a permanent',
        anotherPermanent: 'another permanent',
        artifactOrCreature: 'an artifact or creature',
        anotherCreatureOrArtifact: 'another creature or artifact',
        anotherCreatureOrEnchantment: 'another creature or enchantment',
        zombieUpToThree: 'up to three Zombies',
        anyNumberOtherPermanents: 'any number of other permanents',
      };
      return cost.filter === 'anyNumberOtherPermanents'
        ? `Sacrifice ${labels[cost.filter]}`
        : `You may sacrifice ${labels[cost.filter]}`;
    }
    case 'discard': {
      const labels: Record<typeof cost.filter, string> = {
        card: 'a card',
        creatureCard: 'a creature card',
        landCard: 'a land card',
        hand: 'all the cards in your hand',
        oneOrMoreLandCards: 'one or more land cards',
      };
      return `You may discard ${labels[cost.filter]}`;
    }
    case 'exileFromGraveyard': {
      const labels: Record<typeof cost.filter, string> = {
        card: 'a card',
        creatureCard: 'a creature card',
        instantOrSorceryCard: 'an instant or sorcery card',
      };
      return `You may exile ${labels[cost.filter]} from your graveyard`;
    }
    case 'payMana':
      return `You may pay ${formatManaCost(cost.mana)}`;
    case 'payLife':
      return `You may pay ${String(cost.life)} life`;
    case 'payEnergy':
      return `You may pay ${'{E}'.repeat(cost.energy)}`;
    case 'returnToHand': {
      const labels: Record<typeof cost.filter, string> = {
        anotherPermanent: 'another permanent you control',
        enchantment: 'an enchantment you control',
        creature: 'a creature you control',
        land: 'a land you control',
      };
      return `You may return ${labels[cost.filter]} to its owner's hand`;
    }
    case 'sacrificeArtifactOrDiscardCard':
      return 'You may sacrifice an artifact or discard a card';
    case 'sacrificeCreatureOrDiscardCreature':
      return 'You may sacrifice a creature or discard a creature card';
  }
}

function renderMayOutcome(outcome: z.infer<typeof MayOutcomeSchema>): string {
  switch (outcome.kind) {
    case 'drawCards':
      return outcome.count === 1 ? 'draw a card.' : `draw ${numberWord(outcome.count)} cards.`;
    case 'targetPlayerDrawsAndLosesLife':
      return `target player draws ${outcome.draw === 1 ? 'a card' : `${numberWord(outcome.draw)} cards`} and loses ${String(outcome.life)} life.`;
    case 'destroyTarget': {
      const t: Record<typeof outcome.targetKind, string> = {
        creature: 'target creature',
        creatureOpponentControls: 'target creature an opponent controls',
        nonlandPermanent: 'target nonland permanent',
        artifactOrEnchantment: 'target artifact or enchantment',
      };
      return `destroy ${t[outcome.targetKind]}.`;
    }
    case 'dealDamage': {
      const t: Record<typeof outcome.targetKind, string> = {
        anyTarget: 'any target',
        targetCreature: 'target creature',
        eachOpponent: 'each opponent',
      };
      return `this creature deals ${String(outcome.amount)} damage to ${t[outcome.targetKind]}.`;
    }
    case 'gainLife':
      return `you gain ${String(outcome.amount)} life.`;
    case 'putCountersOnUpToTwoTargets':
      return `put ${outcome.count === 1 ? 'a +1/+1 counter' : `${numberWord(outcome.count)} +1/+1 counters`} on each of up to two target creatures.`;
    case 'putCounterAndGrantKeyword':
      return `put a +1/+1 counter on another target creature you control, and that creature gains ${GRANTABLE_KEYWORD_PRINT_NAMES[outcome.keyword]} until end of turn.`;
    case 'pumpAndGrantKeyword': {
      const pt = `${formatSigned(outcome.power)}/${formatSigned(outcome.toughness)}`;
      return outcome.keyword !== undefined
        ? `another target creature you control gets ${pt} and gains ${GRANTABLE_KEYWORD_PRINT_NAMES[outcome.keyword]} until end of turn.`
        : `another target creature you control gets ${pt} until end of turn.`;
    }
    case 'untapSelf':
      return 'untap this artifact.';
    case 'drawAndCounterSelf':
      return 'draw a card and put a +1/+1 counter on this creature.';
    case 'returnFromGraveyardToHand': {
      const f: Record<typeof outcome.filter, string> = {
        instantOrSorcery: 'instant or sorcery',
        artifactOrEnchantment: 'artifact or enchantment',
        creature: 'creature',
        nonlandPermanent: 'nonland permanent',
        permanent: 'permanent',
      };
      return `return target ${f[outcome.filter]} card from your graveyard to your hand.`;
    }
    case 'searchBasicLandsTapped':
      return `search your library for up to ${numberWord(outcome.maxCount)} basic land cards, put them onto the battlefield tapped, then shuffle.`;
    case 'searchCreatureToHand':
      return 'search your library for a creature card, reveal it, put it into your hand, then shuffle.';
    case 'searchEquipmentByXToBattlefield':
      return 'search your library for an Equipment card with mana value X or less, put that card onto the battlefield, then shuffle.';
    case 'pumpTargetPlusXPlusZero':
      return 'target creature gets +X/+0 until end of turn.';
    case 'eachOpponentSacrificesPerCount':
      return 'each opponent sacrifices that many creatures of their choice.';
    case 'drawPerCount':
      return 'draw that many cards.';
    case 'dinosaurBite':
      return 'target Dinosaur you control deals damage equal to its power to another target creature.';
    case 'drawEqualToHandDiscarded':
      return 'draw that many cards.';
    case 'returnUpToDiscardedFromGraveyard':
      return 'return up to that many target nonland permanent cards from your graveyard to your hand.';
    case 'gainControlOpponentCreatureLessPowerUntapHaste':
      return "gain control of target creature an opponent controls with power less than this creature's power until end of turn, untap that creature, and it gains haste until end of turn.";
    case 'eachOpponentDiscards':
      return 'each opponent discards a card.';
    case 'bounceTargetCreature':
      return "return target creature to its owner's hand.";
  }
}

export const pareto27bTriggersSplitFamily = [
  // ---- CR 709.5 Rooms & Split Spells ----
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('manifestDread'),
      plusOneCounters: z.int().min(1).max(6).optional(),
      trampleCounter: z.literal(true).optional(),
    }),
    render: (effect) => {
      if (effect.plusOneCounters === undefined && effect.trampleCounter !== true) {
        return 'Manifest dread.';
      }
      const p1 =
        effect.plusOneCounters === undefined
          ? ''
          : effect.plusOneCounters === 1
            ? 'a +1/+1 counter'
            : `${numberWord(effect.plusOneCounters)} +1/+1 counters`;
      const trample = effect.trampleCounter === true ? 'a trample counter' : '';
      const counters = [p1, trample].filter(Boolean).join(' and ');
      return `Manifest dread, then put ${counters} on that creature.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageGainExcessLife'),
      target: TargetSpecSchema,
      amount: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `This Room deals ${String(effect.amount)} damage to target creature an opponent controls. You gain life equal to the excess damage dealt this way.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureOpponentControls', 'targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTopPlayUntilEndOfNextTurn'),
      count: z.int().min(1).max(5),
    }),
    render: (effect) =>
      effect.count === 1
        ? 'Exile the top card of your library. You may play it until the end of your next turn.'
        : `Exile the top ${numberWord(effect.count)} cards of your library. You may play them until the end of your next turn.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('tapAndPutStunCounters'),
      target: TargetSpecSchema,
      count: z.int().min(1).max(6),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const counters = effect.count === 1 ? 'a stun counter' : `${numberWord(effect.count)} stun counters`;
      const targetText =
        effect.target.kind === 'targetCreatureOpponentControls'
          ? 'target creature an opponent controls'
          : effect.target.minimum === 0
            ? 'up to one target creature'
            : 'target creature';
      const rem =
        effect.printedReminder === true
          ? ' (If a permanent with a stun counter would become untapped, remove one from it instead.)'
          : '';
      return `Tap ${targetText} and put ${counters} on it.${rem}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetCreatureOpponentControls'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createSpiritTokenPerUnlockedDoor'),
    }),
    render: () =>
      'Create an X/X blue Spirit creature token with flying, where X is the number of unlocked doors among Rooms you control.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('millAndReturnCards'),
      millCount: z.int().min(1).max(10),
      maxReturn: z.int().min(1).max(4),
      filter: z.enum(['permanent', 'creature']),
      toZone: z.enum(['hand', 'battlefield']),
      fromMilledOnly: z.literal(true).optional(),
    }),
    render: (effect) => {
      const mill = effect.millCount === 1 ? 'mill a card' : `mill ${numberWord(effect.millCount)} cards`;
      const dest = effect.toZone === 'hand' ? 'to your hand' : 'to the battlefield';
      if (effect.fromMilledOnly === true) {
        return `${mill[0]!.toUpperCase()}${mill.slice(1)}, then return up to ${numberWord(effect.maxReturn)} ${effect.filter} cards from among them ${dest}.`;
      }
      return `${mill[0]!.toUpperCase()}${mill.slice(1)}, then return a ${effect.filter} card from your graveyard ${dest}.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('surveilAndWinIfUnlockedDoors'),
      surveilCount: z.int().min(1).max(4),
      threshold: z.int().min(2).max(12),
    }),
    render: (effect) =>
      `Surveil ${String(effect.surveilCount)}. You win the game if there are ${numberWord(effect.threshold)} or more different names among unlocked doors of Rooms you control.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // ---- High-Pareto Entry Trigger Effects ----
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('connive'),
      count: z.int().min(1).max(5),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const verb = effect.count === 1 ? 'connives' : `connives ${String(effect.count)}`;
      const rem =
        effect.printedReminder === true
          ? ' (Draw a card, then discard a card. If you discarded a nonland card, put a +1/+1 counter on this creature.)'
          : '';
      return `It ${verb}.${rem}`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('goadOpponentsCreaturesUntilNextTurn'),
    }),
    render: () =>
      'Until your next turn, creatures your opponents control attack each combat if able and attack a player other than you if able.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('detainOpponentNonlandsMaxMv'),
      maxManaValue: z.int().min(0).max(10),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const rem =
        effect.printedReminder === true
          ? " (Until your next turn, those permanents can't attack or block and their activated abilities can't be activated.)"
          : '';
      return `Detain each nonland permanent your opponents control with mana value ${String(effect.maxManaValue)} or less.${rem}`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyUpToNAndCreateControllerTokens'),
      target: TargetSpecSchema.optional(),
      maxTargets: z.int().min(1).max(5),
      tokenPower: z.int().min(1).max(10),
      tokenToughness: z.int().min(1).max(10),
      tokenColor: z.enum(['W', 'U', 'B', 'R', 'G']),
      tokenSubtype: z.string().min(1).max(40),
    }),
    render: (effect) => {
      const colorWord = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' }[effect.tokenColor];
      return `You may destroy up to ${numberWord(effect.maxTargets)} target noncreature permanents. For each permanent put into a graveyard this way, its controller creates a ${String(effect.tokenPower)}/${String(effect.tokenToughness)} ${colorWord} ${effect.tokenSubtype} creature token.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exchangeControlByMaxPower'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "You may exchange control of target creature you control and target creature with power less than or equal to that creature's power an opponent controls.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('sacrificeSelfAndEffectTriggeringCreature'),
      mode: z.enum(['damage', 'destroy']),
      damage: z.int().min(1).max(20).optional(),
      sourceNoun: z.enum(['creature', 'enchantment']).optional(),
    }),
    render: (effect) => {
      const noun = effect.sourceNoun ?? 'creature';
      if (effect.mode === 'destroy') {
        return `Sacrifice this ${noun}. If you do, destroy that creature.`;
      }
      return `Sacrifice this ${noun}. If you do, this ${noun} deals ${String(effect.damage ?? 1)} damage to that creature.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('mayCostThenEffect'),
      cost: MayCostSchema,
      reflexiveWord: z.enum(['When', 'If']).optional(),
      outcome: MayOutcomeSchema,
      target: TargetSpecSchema.optional(),
    }),
    render: (effect) => {
      const costText = renderMayCost(effect.cost);
      const outcomeText = renderMayOutcome(effect.outcome);
      if (effect.cost.kind === 'sacrifice' && effect.cost.filter === 'anyNumberOtherPermanents') {
        return `${costText}, then ${outcomeText}`;
      }
      if (effect.cost.kind === 'sacrifice' && effect.cost.filter === 'zombieUpToThree') {
        return `${costText}. When you sacrifice one or more Zombies this way, ${outcomeText}`;
      }
      const word = effect.reflexiveWord ?? 'If';
      return `${costText}. ${word} you do, ${outcomeText}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'targetCreature',
        'targetCreatureYouControl',
        'targetCreatureOpponentControls',
        'targetPermanent',
        'targetPlayer',
        'anyTarget',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('attachSelfOrEquipmentToCreature'),
      mode: z.enum(['attachSelfToTarget', 'attachAllAurasAndEquipmentToSelf']),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect) =>
      effect.mode === 'attachSelfToTarget'
        ? 'Attach it to target creature you control.'
        : 'You may attach any number of Auras and Equipment you control to it.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('castInstantOrSorceryFromGraveyardFreeExile'),
      maxManaValue: z.int().min(1).max(10).optional(),
      graveyardScope: z.enum(['your', 'any']),
    }),
    render: (effect) => {
      const mv =
        effect.maxManaValue === undefined ? '' : ` with mana value ${String(effect.maxManaValue)} or less`;
      const gy = effect.graveyardScope === 'your' ? 'your graveyard' : 'a graveyard';
      return `You may cast target instant or sorcery card${mv} from ${gy} without paying its mana cost. If that spell would be put into a graveyard, exile it instead.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('sacrificeSelfUnlessEscaped'),
    }),
    render: () => 'Sacrifice it unless it escaped.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('suspectAndGoadTargetCreature'),
      target: TargetSpecSchema,
      goadWhileSourceOnBattlefield: z.literal(true).optional(),
    }),
    render: (effect) =>
      effect.goadWhileSourceOnBattlefield === true
        ? 'Suspect target creature an opponent controls. As long as this enchantment remains on the battlefield, that creature is also goaded.'
        : 'Suspect target creature an opponent controls.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureOpponentControls', 'targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // ---- High-Pareto Step Trigger Effects ----
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('removeAllChargeCountersAddAnyColorMana'),
    }),
    render: () =>
      'Remove all charge counters from this artifact. Add one mana of any color for each charge counter removed this way.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('shareControlledKeywordsUntilEot'),
      recipient: z.enum(['self', 'creaturesYouControl']),
      keywords: z.array(GrantableKeywordSchema).min(2).max(15),
    }),
    render: (effect) => {
      const first = GRANTABLE_KEYWORD_PRINT_NAMES[effect.keywords[0]!];
      const rest = effect.keywords.slice(1).map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k]);
      const restList = rest.length === 1 ? rest[0]! : `${rest.slice(0, -1).join(', ')}, and ${rest.at(-1)!}`;
      const subject = effect.recipient === 'self' ? 'This creature gains' : 'Creatures you control gain';
      return `${subject} ${first} until end of turn if you control a creature with ${first}. The same is true for ${restList}.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('triggeringPlayerStepAction'),
      mode: z.enum([
        'handMinusThresholdDamage',
        'thresholdMinusHandDamage',
        'sacrificeOrConsequence',
        'addFixedMana',
        'addManaPerControlledArtifact',
        'addManaPerSourceChargeCounter',
        'loseLifeAndDraw',
        'drawPerSourcePlusOneCounter',
        'drawAdditional',
        'discardCard',
        'dealDamage',
        'millPerCardsPutInGraveyardThisTurn',
        'putCardFromHandOntoBattlefield',
        'revealUntilCreatureOntoBattlefield',
      ]),
      amount: z.int().min(0).max(20).optional(),
      secondaryAmount: z.int().min(0).max(20).optional(),
      color: ManaColorSchema.optional(),
      permanentFilter: z
        .enum(['creature', 'creatureOrPlaneswalker', 'nonlandPermanent', 'untappedLand', 'nonElfCreature'])
        .optional(),
      orDiscard: z.literal(true).optional(),
      fallback: z.enum(['none', 'loseLife', 'dealDamage', 'sacrificeSelf']).optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment']).optional(),
    }),
    render: (effect) => {
      const noun = `this ${effect.sourceNoun ?? 'enchantment'}`;
      switch (effect.mode) {
        case 'handMinusThresholdDamage':
          return `${noun[0]!.toUpperCase()}${noun.slice(1)} deals X damage to that player, where X is the number of cards in their hand minus ${String(effect.amount ?? 4)}.`;
        case 'thresholdMinusHandDamage':
          return `${noun[0]!.toUpperCase()}${noun.slice(1)} deals X damage to that player, where X is ${String(effect.amount ?? 3)} minus the number of cards in their hand.`;
        case 'sacrificeOrConsequence': {
          const permMap = {
            creature: 'a creature',
            creatureOrPlaneswalker: 'a creature or planeswalker',
            nonlandPermanent: 'a nonland permanent',
            untappedLand: 'an untapped land',
            nonElfCreature: 'a non-Elf creature',
          } as const;
          const perm = permMap[effect.permanentFilter ?? 'creature'];
          if (effect.fallback === 'dealDamage') {
            return `${noun[0]!.toUpperCase()}${noun.slice(1)} deals ${String(effect.amount ?? 2)} damage to that player unless they sacrifice ${perm} of their choice.`;
          }
          if (effect.fallback === 'loseLife' && effect.orDiscard === true) {
            return `That player loses ${String(effect.amount ?? 3)} life unless they sacrifice ${perm} of their choice or discard a card.`;
          }
          if (effect.fallback === 'loseLife') {
            return `That player sacrifices ${perm} of their choice. If the player can't, they lose ${String(effect.amount ?? 5)} life.`;
          }
          if (effect.fallback === 'sacrificeSelf') {
            return `That player sacrifices ${perm} of their choice. If the player can't, sacrifice ${noun}.`;
          }
          return `That player sacrifices ${perm} of their choice.`;
        }
        case 'addFixedMana': {
          const pips = `{${effect.color ?? 'G'}}`.repeat(effect.amount ?? 2);
          return `That player adds ${pips}.`;
        }
        case 'addManaPerControlledArtifact':
          return `That player adds {${effect.color ?? 'C'}} for each artifact they control.`;
        case 'addManaPerSourceChargeCounter':
          return `Add {${effect.color ?? 'B'}} for each charge counter on ${noun}.`;
        case 'loseLifeAndDraw': {
          const drawText =
            (effect.secondaryAmount ?? 1) === 1
              ? 'draws a card'
              : `draws ${numberWord(effect.secondaryAmount ?? 1)} cards`;
          return `That player loses ${String(effect.amount ?? 2)} life and ${drawText}.`;
        }
        case 'drawPerSourcePlusOneCounter':
          return `That player draws a card for each +1/+1 counter on ${noun}.`;
        case 'drawAdditional':
          return (effect.amount ?? 1) === 1
            ? 'That player draws an additional card.'
            : `That player draws ${numberWord(effect.amount ?? 2)} additional cards.`;
        case 'discardCard':
          return 'That player discards a card.';
        case 'dealDamage':
          return `${noun[0]!.toUpperCase()}${noun.slice(1)} deals ${String(effect.amount ?? 2)} damage to that player.`;
        case 'millPerCardsPutInGraveyardThisTurn':
          return 'Enchanted player mills X cards, where X is the number of cards put into their graveyard from anywhere this turn.';
        case 'putCardFromHandOntoBattlefield':
          return 'That player may put an artifact, creature, or land card from their hand onto the battlefield.';
        case 'revealUntilCreatureOntoBattlefield':
          return 'That player reveals cards from the top of their library until they reveal a creature card. Put that card onto the battlefield under your control. That player puts the rest of the revealed cards into their graveyard.';
      }
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('stepBoardAction'),
      mode: z.enum([
        'eachOpponentNoHandLosesLife',
        'eachPlayerDiscardsHand',
        'discardHandEachOpponentSacrificesPerCard',
        'eachPlayerRegainsOwnedNontokens',
        'doubleTeamPtUntilEot',
        'eachOpponentLosesLifeLostThisTurn',
        'putCounterOnTeamAndLoyaltyOnWalkers',
        'damageEachPlaneswalker',
        'creaturesCantBlockThisTurn',
        'eachPlayerSacrificesEachCardType',
        'animateAllControlledLandsUntilEot',
        'triggerOnCreatureEntersThisTurnDraw',
        'doubleLifeTotal',
        'gainControlAllGoadedOrSuspectedUntilEot',
        'unholyAnnexEndStep',
        'dealDamageEachOpponentPerPlaneswalker',
        'scryPerPlaneswalker',
        'loyaltyCounterOnAnotherTargetPlaneswalker',
        'divideDamageAmongTargets',
        'returnOwnGraveyardPermanentPutThereThisTurn',
        'removeAllPlusOneCountersAndDraw',
        'reanimateAndLoseManaValueLife',
        'reanimateFromAnyGraveyardWithHaste',
        'exileGraveyardCreaturePutPowerCounters',
        'sacrificePermanentAndDamageManaValue',
        'searchOpponentLibraryExileGainLife',
        'returnCreaturesBlockingOrBlockedByTarget',
        'switchPtUpToTwoCreatures',
        'dealDamageToTargetAndController',
        'castFromGraveyardThisTurnExileReplacement',
        'returnAllCreaturesFromYourGraveyard',
        'createCopyTokenAsReflection',
        'putCountersEqualCastSpellMvOnTarget',
        'turnFaceUpOrPutPlusOneCounter',
        'biteAnyTarget',
        'pumpAttackersPerOtherAttacker',
        'reanimateOpponentCreatureOrEnchantment',
      ]),
      amount: z.int().min(0).max(20).optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'eachOpponentNoHandLosesLife':
          return `Each opponent with no cards in hand loses ${String(effect.amount ?? 10)} life.`;
        case 'eachPlayerDiscardsHand':
          return 'Each player discards their hand.';
        case 'discardHandEachOpponentSacrificesPerCard':
          return 'Discard your hand. Each opponent sacrifices a creature of their choice for each card discarded this way.';
        case 'eachPlayerRegainsOwnedNontokens':
          return 'Each player gains control of all nontoken permanents they own.';
        case 'doubleTeamPtUntilEot':
          return 'Double the power and toughness of each creature you control until end of turn.';
        case 'eachOpponentLosesLifeLostThisTurn':
          return 'Each opponent loses life equal to the life that player lost this turn.';
        case 'putCounterOnTeamAndLoyaltyOnWalkers':
          return 'Put a +1/+1 counter on each creature you control and a loyalty counter on each planeswalker you control.';
        case 'damageEachPlaneswalker':
          return `This enchantment deals ${String(effect.amount ?? 5)} damage to each planeswalker.`;
        case 'creaturesCantBlockThisTurn':
          return effect.target !== undefined
            ? "Creatures target player controls can't block this turn."
            : "Creatures can't block this turn.";
        case 'eachPlayerSacrificesEachCardType':
          return 'Each player sacrifices an artifact, a creature, an enchantment, a land, and a planeswalker of their choice.';
        case 'animateAllControlledLandsUntilEot':
          return "All lands you control become 1/1 creatures until end of turn. They're still lands.";
        case 'triggerOnCreatureEntersThisTurnDraw':
          return 'Whenever a creature enters this turn, you may draw a card.';
        case 'doubleLifeTotal':
          return 'Double your life total.';
        case 'gainControlAllGoadedOrSuspectedUntilEot':
          return 'Gain control of all goaded and/or suspected creatures until end of turn. Untap them. They gain haste until end of turn.';
        case 'unholyAnnexEndStep':
          return 'Draw a card. If you control a Demon, each opponent loses 2 life and you gain 2 life. Otherwise, you lose 2 life.';
        case 'dealDamageEachOpponentPerPlaneswalker':
          return 'This creature deals X damage to each opponent, where X is the number of planeswalkers you control.';
        case 'scryPerPlaneswalker':
          return 'Scry X, where X is the number of planeswalkers you control.';
        case 'loyaltyCounterOnAnotherTargetPlaneswalker':
          return 'Put a loyalty counter on another target planeswalker you control.';
        case 'divideDamageAmongTargets':
          return `It deals ${String(effect.amount ?? 5)} damage divided as you choose among any number of target creatures and/or planeswalkers your opponents control.`;
        case 'returnOwnGraveyardPermanentPutThereThisTurn':
          return 'Choose target permanent card in your graveyard that was put there from anywhere this turn. Return it to your hand.';
        case 'removeAllPlusOneCountersAndDraw':
          return 'Remove all +1/+1 counters from target creature you control. Draw that many cards.';
        case 'reanimateAndLoseManaValueLife':
          return 'Return target creature card from your graveyard to the battlefield. You lose life equal to its mana value.';
        case 'reanimateFromAnyGraveyardWithHaste':
          return 'Put a creature card from a graveyard onto the battlefield under your control. It gains haste until end of turn.';
        case 'exileGraveyardCreaturePutPowerCounters':
          return 'Exile target creature card from a graveyard. Put X +1/+1 counters on target creature, where X is the power of the card you exiled.';
        case 'sacrificePermanentAndDamageManaValue':
          return "Target player sacrifices an artifact or creature of their choice. This spell deals damage to that player equal to that permanent's mana value.";
        case 'searchOpponentLibraryExileGainLife':
          return "Search target opponent's library for a card and exile it. You gain life equal to its mana value. Then that player shuffles.";
        case 'returnCreaturesBlockingOrBlockedByTarget':
          return "Return all creatures blocking or blocked by target creature to their owner's hand.";
        case 'switchPtUpToTwoCreatures':
          return 'Switch the power and toughness of each of up to two target creatures until end of turn.';
        case 'dealDamageToTargetAndController':
          return `This spell deals ${String(effect.amount ?? 1)} damage to target creature or planeswalker and ${String(effect.amount ?? 1)} damage to that permanent's controller.`;
        case 'castFromGraveyardThisTurnExileReplacement':
          return 'You may cast spells from your graveyard this turn, and if a card would be put into your graveyard from anywhere this turn, exile it instead.';
        case 'returnAllCreaturesFromYourGraveyard':
          return 'Return all creature cards from your graveyard to the battlefield.';
        case 'createCopyTokenAsReflection':
          return "Create a token that's a copy of target creature you control, except it's a Reflection in addition to its other creature types.";
        case 'putCountersEqualCastSpellMvOnTarget':
          return "Put a number of +1/+1 counters equal to that spell's mana value on up to one target creature.";
        case 'turnFaceUpOrPutPlusOneCounter':
          return 'Turn that creature face up or put a +1/+1 counter on it.';
        case 'biteAnyTarget':
          return 'Target creature you control deals damage equal to its power to any target.';
        case 'pumpAttackersPerOtherAttacker':
          return 'Attacking creatures you control get +1/+0 until end of turn for each other attacking creature.';
        case 'reanimateOpponentCreatureOrEnchantment':
          return "Put target creature or enchantment card from an opponent's graveyard onto the battlefield under your control.";
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'targetCreature',
        'targetCreatureYouControl',
        'targetCreatureOpponentControls',
        'targetPermanent',
        'targetPlayer',
        'targetOpponent',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
