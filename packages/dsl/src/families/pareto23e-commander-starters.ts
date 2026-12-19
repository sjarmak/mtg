/**
 * General effect primitives introduced by Pareto 23E:
 * - Generalized `Choose a creature type.` spell/ability templates
 * - Generalized modal / command / confluence / Victimize / Amass templates
 * - Starter Commander Decks (`scd`) & `commander-precons` reusable templates
 */
import { z } from 'zod';
import { CounterKindSchema } from '../counters';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import {
  BasicLandTypeSchema,
  ColorSchema,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  GrantableKeywordSchema,
  KEYWORD_PRINT_NAMES,
  KeywordSchema,
} from '../vocabulary';
import { defineEffectKind } from './family';

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

function numberWord(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

function formatPt(p: number, t: number): string {
  const sp = p >= 0 ? `+${String(p)}` : String(p);
  const st = t >= 0 ? `+${String(t)}` : String(t);
  return `${sp}/${st}`;
}

const noParams = () => [];

export const pareto23eCommanderStartersFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('chooseCreatureTypeBoardEffect'),
      action: z.enum([
        'drawPerControlledPermanent',
        'drawPerControlledCreature',
        'gainLifePerControlledPermanent',
        'destroyNonMatchingCreatures',
        'returnNonMatchingCreaturesToHand',
        'pumpNonMatchingCreatures',
        'pumpMatchingCreatures',
        'returnAllMatchingFromGraveyard',
        'gainControlIfMost',
        'createHasteExileCopies',
        'revealUntilMatchingToBattlefield',
        'lookTopTakeMatching',
      ]),
      power: z.int().min(-10).max(10).optional(),
      toughness: z.int().min(-10).max(10).optional(),
      keyword: GrantableKeywordSchema.optional(),
      lifePer: z.int().min(1).max(10).optional(),
      count: z.int().min(1).max(10).optional(),
      affected: z.enum(['all', 'you']).optional(),
      singleCard: z.literal(true).optional(),
    }),
    render: (effect) => {
      switch (effect.action) {
        case 'drawPerControlledPermanent':
          return 'Choose a creature type. Draw a card for each permanent you control of that type.';
        case 'drawPerControlledCreature':
          return 'Choose a creature type. Draw a card for each creature you control of that type.';
        case 'gainLifePerControlledPermanent':
          return `Choose a creature type. You gain ${String(effect.lifePer ?? 2)} life for each permanent you control of that type.`;
        case 'destroyNonMatchingCreatures':
          return "Choose a creature type. Destroy all creatures that aren't of the chosen type.";
        case 'returnNonMatchingCreaturesToHand':
          return "Choose a creature type. Return all creatures that aren't of the chosen type to their owners' hands.";
        case 'pumpNonMatchingCreatures':
          return `Choose a creature type. Creatures that aren't of the chosen type get ${formatPt(effect.power ?? -3, effect.toughness ?? -3)} until end of turn.`;
        case 'pumpMatchingCreatures': {
          const subject =
            effect.affected === 'you'
              ? 'Creatures you control of the chosen type'
              : 'All creatures of that type';
          const pt = formatPt(effect.power ?? 1, effect.toughness ?? 0);
          return effect.keyword !== undefined
            ? `Choose a creature type. ${subject} get ${pt} and gain ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword]} until end of turn.`
            : `Choose a creature type. ${subject} get ${pt} until end of turn.`;
        }
        case 'returnAllMatchingFromGraveyard':
          return 'Choose a creature type. Return all creature cards of the chosen type from your graveyard to the battlefield.';
        case 'gainControlIfMost':
          return 'Choose a creature type. If you control more creatures of that type than each other player, you gain control of all creatures of that type.';
        case 'createHasteExileCopies':
          return "Choose a creature type. For each creature you control of the chosen type, create a token that's a copy of that creature. Those tokens gain haste. Exile them at the beginning of the next end step.";
        case 'revealUntilMatchingToBattlefield':
          return effect.singleCard === true
            ? 'Choose a creature type. Reveal cards from the top of your library until you reveal a creature card of that type. Put that card onto the battlefield and shuffle the rest into your library.'
            : 'Choose a creature type. Reveal cards from the top of your library until you reveal X creature cards of the chosen type, where X is the number of creatures you control of that type. Put those cards onto the battlefield, then shuffle the rest of the revealed cards into your library.';
        case 'lookTopTakeMatching':
          return `Choose a creature type. Look at the top ${numberWord(effect.count ?? 6)} cards of your library. You may reveal any number of cards of the chosen type from among them and put the revealed cards into your hand. Put the rest on the bottom of your library in a random order.`;
      }
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('chooseCreatureTypeTargetedEffect'),
      action: z.enum([
        'damagePerControlledPermanent',
        'pumpPerControlledPermanent',
        'targetPlayerDrawsAndLosesLifePerControlled',
        'revealHandDiscardAndDestroy',
      ]),
      target: TargetSpecSchema,
      powerPer: z.int().min(-10).max(10).optional(),
      toughnessPer: z.int().min(-10).max(10).optional(),
    }),
    render: (effect, ctx) => {
      switch (effect.action) {
        case 'damagePerControlledPermanent':
          return `Choose a creature type. ${ctx.cardName} deals damage to ${ctx.who(effect.target)} equal to the number of permanents you control of the chosen type.`;
        case 'pumpPerControlledPermanent':
          return `Choose a creature type. Target creature gets ${formatPt(effect.powerPer ?? -1, effect.toughnessPer ?? -1)} until end of turn for each permanent of the chosen type you control.`;
        case 'targetPlayerDrawsAndLosesLifePerControlled':
          return 'Choose a creature type. Target player draws X cards and loses X life, where X is the number of creatures they control of the chosen type.';
        case 'revealHandDiscardAndDestroy':
          return "Choose a creature type. Target player reveals their hand and discards all creature cards of that type. Then destroy all creatures of that type that player controls. They can't be regenerated.";
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['anyTarget', 'targetCreature', 'targetPlayer'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('victimizeReanimate'),
      target: TargetSpecSchema,
      tapped: z.literal(true).optional(),
    }),
    render: (effect) =>
      `Choose ${numberWord(effect.target.count ?? 2)} target creature cards in your graveyard. Sacrifice a creature. If you do, return the chosen cards to the battlefield${effect.tapped === true ? ' tapped' : ''}.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'reanimate' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchZonesForAuraAttachedToSelf'),
    }),
    render: () =>
      'You may search your graveyard, hand, and/or library for an Aura card and put it onto the battlefield attached to this creature. If you search your library this way, shuffle.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('amassKeywordAction'),
      subtype: z.string().min(1),
      count: z.int().min(1).max(10),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const plural = effect.subtype.endsWith('s') ? effect.subtype : `${effect.subtype}s`;
      const base = `Amass ${plural} ${String(effect.count)}.`;
      if (effect.printedReminder !== true) return base;
      const counters = effect.count === 1 ? 'a +1/+1 counter' : `${numberWord(effect.count)} +1/+1 counters`;
      return `${base} (Put ${counters} on an Army you control. It's also a ${effect.subtype}. If you don't control an Army, create a 0/0 black ${effect.subtype} Army creature token first.)`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('sacrificeSelfUnlessRemoveCounter'),
      counter: CounterKindSchema,
      count: z.int().min(1).max(5),
    }),
    render: (effect) => {
      const label = effect.counter === 'plusOnePlusOne' ? '+1/+1' : effect.counter;
      const qty = effect.count === 1 ? `a ${label} counter` : `${numberWord(effect.count)} ${label} counters`;
      return `Sacrifice this creature unless you remove ${qty} from it.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachCreatureDealsDamageToController'),
      amount: z.int().min(1).max(10),
    }),
    render: (effect) => `Each creature deals ${String(effect.amount)} damage to its controller.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pumpFilteredCombatCreaturesUntilEndOfTurn'),
      combat: z.enum(['attacking', 'blocking']),
      affected: z.enum(['all', 'you', 'otherYou']),
      keyword: KeywordSchema.optional(),
      power: z.int().min(-10).max(10),
      toughness: z.int().min(-10).max(10),
    }),
    render: (effect) => {
      const lead =
        effect.affected === 'otherYou'
          ? `Other ${effect.combat} creatures you control`
          : effect.affected === 'you'
            ? `${effect.combat[0]!.toUpperCase()}${effect.combat.slice(1)} creatures you control`
            : `${effect.combat[0]!.toUpperCase()}${effect.combat.slice(1)} creatures`;
      const kw = effect.keyword !== undefined ? ` with ${KEYWORD_PRINT_NAMES[effect.keyword]}` : '';
      return `${lead}${kw} get ${formatPt(effect.power, effect.toughness)} until end of turn.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('grantKeywordToTriggeringCreatureUntilEndOfTurn'),
      keyword: GrantableKeywordSchema,
    }),
    render: (effect) => `It gains ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword]} until end of turn.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyTargetAndLoseLifeEqualManaValue'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Destroy ${ctx.who(effect.target)}. You lose life equal to that permanent's mana value.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent', 'targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachOpponentSacrificesAndControllerCreatesTokens'),
      whose: z.enum(['eachOther', 'each']),
      sacrificeCount: z.int().min(1).max(10),
      mode: z.enum(['perSacrificedZombie', 'fixedTappedZombies', 'totalPowerDemon']),
      tokenCount: z.int().min(1).max(10).optional(),
    }),
    render: (effect) => {
      const who = effect.whose === 'eachOther' ? 'Each other player' : 'Each player';
      const sac =
        effect.sacrificeCount === 1
          ? 'a creature'
          : `${numberWord(effect.sacrificeCount)} creatures of their choice`;
      if (effect.mode === 'perSacrificedZombie') {
        return `${who} sacrifices ${sac}. You create a 2/2 black Zombie creature token for each creature sacrificed this way.`;
      }
      if (effect.mode === 'fixedTappedZombies') {
        return `${who} sacrifices ${sac}. You create ${numberWord(effect.tokenCount ?? 6)} tapped 2/2 black Zombie creature tokens.`;
      }
      return `${who} sacrifices a creature of their choice. Create an X/X black Demon creature token with flying, where X is the total power of the creatures sacrificed this way.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachOpponentDiscardsAndControllerDraws'),
      count: z.int().min(1).max(5),
    }),
    render: (effect) =>
      `Each other player discards ${effect.count === 1 ? 'a card' : `${numberWord(effect.count)} cards`}. You draw a card for each card discarded this way.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachOpponentSacrificesGreatestManaValue'),
    }),
    render: () =>
      'Each opponent sacrifices a creature or planeswalker with the greatest mana value among creatures and planeswalkers they control.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyAllCreaturesEachPlayerLosesLifePerDestroyed'),
    }),
    render: () =>
      'Destroy all creatures. Each player loses life equal to the number of creatures they controlled that were destroyed this way.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('doubleTargetCreaturePowerUntilEndOfTurn'),
      target: TargetSpecSchema,
    }),
    render: () => 'Double the power of target creature until end of turn.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('addManaPerOpponentTappedLand'),
      color: ColorSchema,
    }),
    render: (effect) => `Add {${effect.color}} for each tapped land your opponents control.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageAndIfCreaturePump'),
      target: TargetSpecSchema,
      amount: z.int().min(1).max(20),
      power: z.int().min(-10).max(10),
      toughness: z.int().min(-10).max(10),
    }),
    render: (effect, ctx) =>
      `${ctx.cardName} deals ${String(effect.amount)} damage to ${ctx.who(effect.target)}. If a creature is dealt damage this way, it gets ${formatPt(effect.power, effect.toughness)} until end of turn.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['anyTarget', 'targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnOwnCreatureThenDestroyAllCreatures'),
    }),
    render: () => "Return a creature you control to its owner's hand, then destroy all creatures.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachPlayerGainsControlOfOwnedCreatures'),
    }),
    render: () => 'Each player gains control of all creatures they own.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('drawCardsPerOpponent'),
      onlyFewerCreatures: z.literal(true).optional(),
    }),
    render: (effect) =>
      effect.onlyFewerCreatures === true
        ? 'Draw a card for each opponent who controls fewer creatures than you.'
        : 'Draw cards equal to the number of opponents you have.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('targetOpponentDrawsAndYouDraw'),
      target: TargetSpecSchema,
      opponentCount: z.int().min(1).max(5),
      controllerCount: z.int().min(1).max(5),
    }),
    render: (effect) =>
      `Target opponent draws ${effect.opponentCount === 1 ? 'a card' : `${numberWord(effect.opponentCount)} cards`} and you draw ${effect.controllerCount === 1 ? 'a card' : `${numberWord(effect.controllerCount)} cards`}.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('drawCardsForCreaturesDiedUnderYourControlThisTurn'),
    }),
    render: () => 'Draw X cards, where X is the number of creatures that died under your control this turn.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageUnlessSacrificeCreature'),
      target: TargetSpecSchema,
      amount: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `It deals ${String(effect.amount)} damage to target opponent unless that player sacrifices a creature of their choice.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageToOpponentFlyersAndTap'),
      amount: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `It deals ${String(effect.amount)} damage to each creature with flying your opponents control. Tap those creatures.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pumpTargetPlayerCreaturesAndUntap'),
      target: TargetSpecSchema,
      power: z.int().min(-10).max(10),
      toughness: z.int().min(-10).max(10),
    }),
    render: (effect) =>
      `Creatures target player controls get ${formatPt(effect.power, effect.toughness)} until end of turn. Untap them.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyTargetCreateSaprolingsEqualMv'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Destroy ${ctx.who(effect.target)}. Create X 1/1 green Saproling creature tokens, where X is that ${effect.target.filter?.cardTypes?.includes('enchantment') ? 'enchantment' : 'artifact'}'s mana value.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('chaosWarpShuffleAndRevealPermanent'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "The owner of target permanent shuffles it into their library, then reveals the top card of their library. If it's a permanent card, they put it onto the battlefield.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pumpXAndFightUpToOneOpponentCreature'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "Target creature you control gets +X/+X until end of turn. Then it fights up to one target creature you don't control.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('fieryConfluenceChooseThree'),
    }),
    render: (_effect, ctx) =>
      `Choose three. You may choose the same mode more than once.\n• ${ctx.cardName} deals 1 damage to each creature.\n• ${ctx.cardName} deals 2 damage to each opponent.\n• Destroy target artifact.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTopChooseOnePlayUntilNextTurn'),
      count: z.int().min(2).max(5),
      thisTurn: z.literal(true).optional(),
    }),
    render: (effect) =>
      effect.thisTurn === true
        ? `Exile the top ${numberWord(effect.count)} cards of your library, then choose one of them. You may play that card this turn.`
        : `Exile the top ${numberWord(effect.count)} cards of your library. Choose one of them. Until the end of your next turn, you may play that card.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('addManaAndRetainUntilEndOfTurn'),
      mana: ManaCostSchema,
    }),
    render: (effect) =>
      `Add ${formatManaCost(effect.mana)}. Until end of turn, you don't lose this mana as steps and phases end.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageToTargetAndUpToTwoOtherTargets'),
      target: TargetSpecSchema,
      primaryAmount: z.int().min(1).max(20),
      secondaryAmount: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `It deals ${String(effect.primaryAmount)} damage to any target and ${String(effect.secondaryAmount)} damage to each of up to two other targets.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['anyTarget'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dredgeTheMireEachOpponentChoosesGraveyardCreature'),
    }),
    render: () =>
      'Each opponent chooses a creature card in their graveyard. Put those cards onto the battlefield under your control.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('archfiendKeepUpToTwoSacrificeRest'),
      keepCount: z.int().min(1).max(5),
    }),
    render: (effect) =>
      `That player chooses up to ${numberWord(effect.keepCount)} creatures they control, then sacrifices the rest.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageEqualToSourceDamageReceivedToTargetOpponent'),
      target: TargetSpecSchema,
    }),
    render: () => 'It deals that much damage to target opponent.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('opponentsCantGainLifeThisTurn'),
    }),
    render: () => "Your opponents can't gain life this turn.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putLandFromHandOntoBattlefieldOptional'),
    }),
    render: () => 'You may put a land card from your hand onto the battlefield.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('sacrificePermanentThenDraw'),
      count: z.int().min(1).max(5),
    }),
    render: (effect) =>
      `Sacrifice a permanent, then draw ${effect.count === 1 ? 'a card' : `${numberWord(effect.count)} cards`}.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileAllOpponentsGraveyards'),
    }),
    render: () => "Exile all opponents' graveyards.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('targetPlayerDrawsAndDiscards'),
      target: TargetSpecSchema,
      drawCount: z.int().min(1).max(7),
      discardCount: z.int().min(1).max(7),
    }),
    render: (effect) =>
      `Target player draws ${effect.drawCount === 1 ? 'a card' : `${numberWord(effect.drawCount)} cards`}, then discards ${effect.discardCount === 1 ? 'a card' : `${numberWord(effect.discardCount)} cards`}.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('shamanicRevelationFerociousLife'),
      lifePer: z.int().min(1).max(10),
      minPower: z.int().min(1).max(10),
      ferociousWord: z.literal(true).optional(),
    }),
    render: (effect) =>
      `${effect.ferociousWord === true ? 'Ferocious — ' : ''}You gain ${String(effect.lifePer)} life for each creature you control with power ${String(effect.minPower)} or greater.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('youAndPermanentsGainHexproofUntilEndOfTurn'),
    }),
    render: () => 'You and permanents you control gain hexproof until end of turn.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageToCreatureAndGainEqualLife'),
      target: TargetSpecSchema,
      amount: z.int().min(1).max(20),
    }),
    render: (effect, ctx) =>
      `${ctx.cardName} deals ${String(effect.amount)} damage to target creature and you gain life equal to the damage dealt this way.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnOwnCreatureToHandAndSearchBasicLandTapped'),
      basicLandType: BasicLandTypeSchema,
    }),
    render: (effect) =>
      `Return it to its owner's hand. If you do, you may search your library for a ${effect.basicLandType} card, put it onto the battlefield tapped, then shuffle.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnSelfFromGraveyardToHand'),
    }),
    render: () => 'Return this card from your graveyard to your hand.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyAllNontokenCreatures'),
    }),
    render: () => 'Destroy all nontoken creatures.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
] as const;
