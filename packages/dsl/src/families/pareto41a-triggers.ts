/**
 * Pareto 41A — CR-faithful DSL effect family for high-frequency `trigger.event`,
 * `trigger.entry`, and `trigger.step` clusters across Scryfall 30k and Pinned Catalog:
 * - `pareto41aTriggerAttackAndCombat`: unblocked solo-attacker life-to-1,
 *   subtype-scaling attack pump, any-target counter+double, filtered creature counters/grants,
 *   flood-counter Island animation, rad/poison/goad/blink combat triggers, graveyard/exile
 *   free casts on attack, combat-damage life/draw/exile/extra-combat, and you-attack triggers.
 * - `pareto41aTriggerCastAndFlow`: spell-copy variants (chosen type, outlaw, exile, 2nd spell,
 *   nonlegendary, storm-count, mana-pay), counter-unless-sacrifice (Blood Funnel), loyalty/ki/
 *   quest/charge/MV-scaled counters, turn-scoped delayed triggers (Showdown of the Skalds,
 *   First Day of Class, Ondu Rising), scry/dilemma/dies/step/entry recursion and payoffs.
 */
import { z } from 'zod';
import { COUNTER_DECLARATIONS, CounterKindSchema } from '../counters';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { numberWord, withArticle } from '../text-util';
import { GRANTABLE_KEYWORD_PRINT_NAMES, GrantableKeywordSchema, SUBTYPE_PATTERN } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const PARETO41A_HAND_TARGETS = [
  'noTarget',
  'anyTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetCreatureOpponentControls',
  'targetCreatureYouDontControl',
  'targetPermanent',
  'targetPermanentOpponentControls',
  'targetNonlandPermanentOpponentControls',
  'targetPlayer',
  'targetOpponent',
  'targetCardInYourGraveyard',
  'targetCardInOpponentsGraveyard',
  'targetCardInAGraveyard',
] as const;

const SourceNounSchema = z.enum([
  'creature',
  'artifact',
  'enchantment',
  'permanent',
  'planeswalker',
  'cardName',
  'shortName',
]);

type SourceNoun41a = z.infer<typeof SourceNounSchema>;

function shortCardName(cardName: string): string {
  const comma = cardName.indexOf(',');
  if (comma > 0) return cardName.slice(0, comma);
  const theIdx = cardName.indexOf(' the ');
  if (theIdx > 0) return cardName.slice(0, theIdx);
  return cardName;
}

function sourceLabel(noun: SourceNoun41a | undefined, cardName: string): string {
  if (noun === 'cardName') return cardName;
  if (noun === 'shortName') return shortCardName(cardName);
  if (noun === 'artifact') return 'this artifact';
  if (noun === 'enchantment') return 'this enchantment';
  if (noun === 'permanent') return 'this permanent';
  if (noun === 'planeswalker') return 'this planeswalker';
  return 'this creature';
}

function formatSigned(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

export const pareto41aTriggerFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto41aTriggerAttackAndCombat'),
      mode: z.enum([
        'soloUnblockedLifeToOneAndNoCombatDamage',
        'selfPumpPerControlledSubtype',
        'putCounterAndDoubleAnyCreature',
        'putCountersOnFilteredCreatures',
        'floodCounterLandIsIsland',
        'eachPlayerRadCounters',
        'exileUpToOneOtherAndReturn',
        'payXAndDrawOrGain',
        'attackCollectEvidenceCounter',
        'attackCastFreeInstantSorceryFromGraveyardMvAtMostSelfPower',
        'attackCastFreeInstantSorceryFromLinkedExile',
        'attackSetOtherCreaturesBasePtToSelf',
        'attackControlledMinPowerPumpAndKeyword',
        'attackPumpAndDamageController',
        'combatDamagePlayerLosesGame',
        'combatDamageDestroyCantRegen',
        'combatDamageMutualDrawThatMany',
        'combatDamagePoisonCounters',
        'combatDamageGoadEachControlled',
        'combatDamageExileTopXCastFreeMvAtMostX',
        'combatDamageUntapLandsExtraCombatLandCreaturesOnly',
        'combatDamageExileTopFaceDownPlayable',
        'combatDamagePointCounterWinCheck',
        'returnDiedCardToBfUnderYourControl',
        'attackingControllerMillOrLoseLife',
        'youAttackSurveilAttackedOpponents',
        'youAttackGoadCantBlock',
        'youAttackDeathtouchAndDungeonBonus',
        'youAttackGrantProtCreaturesAndExplore',
      ]),
      target: TargetSpecSchema.optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      filterKind: z.enum(['landCreature', 'other', 'otherTokenOrSubtype', 'artifact']).optional(),
      keyword: GrantableKeywordSchema.optional(),
      secondKeyword: GrantableKeywordSchema.optional(),
      powerDelta: z.int().min(-20).max(20).optional(),
      toughnessDelta: z.int().min(-20).max(20).optional(),
      amount: z.int().min(1).max(20).optional(),
      secondAmount: z.int().min(1).max(20).optional(),
      manaCost: ManaCostSchema.optional(),
      printedColorOrder: z.string().max(30).optional(),
      may: z.literal(true).optional(),
      otherNoun: z.literal(true).optional(),
      landPronoun: z.enum(['that', 'it']).optional(),
      gainLifeToo: z.literal(true).optional(),
      putCounterIfCast: z.literal(true).optional(),
      becomesZombie: z.literal(true).optional(),
      anyColorCast: z.literal(true).optional(),
      sourceNoun: SourceNounSchema.optional(),
    }),
    render(effect, ctx) {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      const who = effect.target !== undefined ? ctx.who(effect.target) : 'target creature';
      switch (effect.mode) {
        case 'soloUnblockedLifeToOneAndNoCombatDamage':
          return "that player's life total becomes 1. This creature assigns no combat damage this combat.";
        case 'selfPumpPerControlledSubtype': {
          const p = formatSigned(effect.powerDelta ?? 1);
          const t = formatSigned(effect.toughnessDelta ?? 1);
          const other = effect.otherNoun ? 'other ' : '';
          return `it gets ${p}/${t} until end of turn for each ${other}${effect.subtype ?? 'Goblin'} you control.`;
        }
        case 'putCounterAndDoubleAnyCreature':
          return `put a +1/+1 counter on ${who}, then double the number of +1/+1 counters on that creature.`;
        case 'putCountersOnFilteredCreatures': {
          const n = effect.amount ?? 1;
          const cntTxt = n === 1 ? 'a +1/+1 counter' : `${numberWord(n)} +1/+1 counters`;
          if (effect.filterKind === 'landCreature') {
            return `put ${cntTxt} on each land creature you control.`;
          }
          if (effect.filterKind === 'otherTokenOrSubtype') {
            const sub = effect.subtype ?? 'Rabbit';
            const drawClause =
              effect.secondAmount !== undefined
                ? ` Then if creatures you control have total power ${String(effect.secondAmount)} or greater, draw a card.`
                : '';
            return `put ${cntTxt} on each other creature you control that's a token or a ${sub}.${drawClause}`;
          }
          const kw =
            effect.keyword !== undefined
              ? ` Those creatures gain ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword]} until end of turn.`
              : '';
          return `put ${cntTxt} on each other creature you control.${kw}`;
        }
        case 'floodCounterLandIsIsland': {
          const clause = effect.landPronoun === 'it' ? "It's" : 'That land is';
          return `put a flood counter on target land. ${clause} an Island in addition to its other types for as long as it has a flood counter on it.`;
        }
        case 'eachPlayerRadCounters': {
          const n = effect.amount ?? 1;
          const txt = n === 1 ? 'a rad counter' : `${numberWord(n)} rad counters`;
          return `each player gets ${txt}.`;
        }
        case 'exileUpToOneOtherAndReturn':
          return "exile up to one other target creature, then return it to the battlefield under its owner's control.";
        case 'payXAndDrawOrGain': {
          const costStr =
            effect.printedColorOrder ?? (effect.manaCost ? formatManaCost(effect.manaCost) : '{X}');
          const body = effect.gainLifeToo ? 'you gain X life and draw X cards.' : 'draw X cards.';
          return `you may pay ${costStr}. If you do, ${body}`;
        }
        case 'attackCollectEvidenceCounter':
          return `you may collect evidence ${String(effect.amount ?? 3)}. When you do, put a +1/+1 counter on target creature you control.`;
        case 'attackCastFreeInstantSorceryFromGraveyardMvAtMostSelfPower': {
          const bonus = effect.putCounterIfCast
            ? ` If you cast a spell this way, put a +1/+1 counter on ${self}.`
            : '';
          return `you may cast target instant or sorcery card with mana value less than or equal to ${self}'s power from your graveyard without paying its mana cost. If that spell would be put into your graveyard, exile it instead.${bonus}`;
        }
        case 'attackCastFreeInstantSorceryFromLinkedExile':
          return `you may cast an instant or sorcery spell from among cards exiled with ${self} without paying its mana cost.`;
        case 'attackSetOtherCreaturesBasePtToSelf':
          return `you may have the base power and toughness of other creatures you control become equal to ${self}'s power and toughness until end of turn.`;
        case 'attackControlledMinPowerPumpAndKeyword': {
          const p = formatSigned(effect.powerDelta ?? 1);
          const t = formatSigned(effect.toughnessDelta ?? 1);
          const kw = GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword ?? 'trample'];
          return `each creature you control with power ${String(effect.amount ?? 4)} or greater gets ${p}/${t} and gains ${kw} until end of turn.`;
        }
        case 'attackPumpAndDamageController': {
          const p = formatSigned(effect.powerDelta ?? 2);
          const t = formatSigned(effect.toughnessDelta ?? 0);
          return `it gets ${p}/${t} until end of turn and ${self} deals ${String(effect.amount ?? 1)} damage to you.`;
        }
        case 'combatDamagePlayerLosesGame':
          return 'that player loses the game.';
        case 'combatDamageDestroyCantRegen':
          return "destroy that creature. It can't be regenerated.";
        case 'combatDamageMutualDrawThatMany':
          return 'you and that player each draw that many cards.';
        case 'combatDamagePoisonCounters': {
          const n = effect.amount ?? 2;
          return `that player gets ${n === 1 ? 'a poison counter' : `${numberWord(n)} poison counters`}.`;
        }
        case 'combatDamageGoadEachControlled':
          return 'goad each creature that player controls.';
        case 'combatDamageExileTopXCastFreeMvAtMostX':
          return 'exile the top X cards of their library, where X is the amount of damage dealt. You may cast any number of spells with mana value X or less from among them without paying their mana costs.';
        case 'combatDamageUntapLandsExtraCombatLandCreaturesOnly':
          return 'untap all lands you control. After this phase, there is an additional combat phase. Only land creatures can attack during that combat phase.';
        case 'combatDamageExileTopFaceDownPlayable': {
          const spend = effect.anyColorCast ? ' Mana of any type can be spent to cast a spell this way.' : '';
          return `look at the top card of that player's library, then exile it face down. You may play it for as long as it remains exiled.${spend}`;
        }
        case 'combatDamagePointCounterWinCheck':
          return `put a point counter on ${self}. Then if it has ten or more point counters on it, remove them all and that player loses the game.`;
        case 'returnDiedCardToBfUnderYourControl': {
          const pay = effect.manaCost ? `pay ${formatManaCost(effect.manaCost)}. If you do, ` : '';
          const verb = effect.may ? 'you may ' : '';
          const ret = effect.becomesZombie
            ? "return that card to the battlefield under your control. If it's a creature, it's a Zombie in addition to its other creature types."
            : 'return that card to the battlefield under your control.';
          return `${verb}${pay}${ret}`;
        }
        case 'attackingControllerMillOrLoseLife':
          return effect.secondAmount !== undefined
            ? `that creature's controller mills ${numberWord(effect.secondAmount)} cards.`
            : `that creature's controller loses ${String(effect.amount ?? 1)} life.`;
        case 'youAttackSurveilAttackedOpponents':
          return 'surveil X, where X is the number of opponents being attacked.';
        case 'youAttackGoadCantBlock':
          return "goad target creature an opponent controls. It can't block this turn.";
        case 'youAttackDeathtouchAndDungeonBonus':
          return "target attacking creature gains deathtouch until end of turn. If you've completed a dungeon, that creature also gets +5/+0 and gains first strike and menace until end of turn.";
        case 'youAttackGrantProtCreaturesAndExplore':
          return 'target attacking Cleric, Rogue, Warrior, or Wizard gains protection from creatures until end of turn. It explores.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO41A_HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto41aTriggerCastAndFlow'),
      mode: z.enum([
        'copyTriggeringSpellWithOptions',
        'counterSpellUnlessSacrificeCreature',
        'putCounterOnSelfOrTarget',
        'putCountersEqualSpellMvOnTarget',
        'putCountersEqualSpellMvOnSelf',
        'grantTurnDelayedTrigger',
        'dilemmaEachOppLosesAndYouGain',
        'scryLookedCountersOrTap',
        'scryRevealTopLandToBfTapped',
        'scryOrSurveilCastTopFree',
        'councilDeliberationExileGyDraw',
        'diesReturnAtNextEndStep',
        'diesReturnWithCounterFlyingAngel',
        'diesSearchSameName',
        'diesCastInstantFromGraveyardExile',
        'diesDrawAndCounterSelf',
        'diesOppLosesAndYouGain',
        'diesSearchBasicLandTapped',
        'titanLittjaraDrawDiscard',
        'castNoncreatureBecomeArtifactCreature',
        'exileTopCardFaceDown',
        'exileTopLibraryOfTriggeringOppAndDraw',
        'stepDealDamageToTriggeringPlayer',
        'stepCollectEvidence',
        'stepBoreCounterAndTransform',
        'stepPayManaTransformSelf',
        'stepDealPlaneswalkerCountDamageEachOpp',
        'entryMillPickArtifactOrLand',
        'entryDevotionBounceOrRegrowth',
        'entryRevealHandRansom',
        'payManaDrawAndEachOppLosesLife',
        'damageSelfDealNToYou',
        'untapControlledPermanentsWithCounter',
        'selfEntersPreventAllDamageThisTurn',
        'preventedDamagePutCountersOnSelf',
        'castColorlessSpellSelfTrampleAndPumpMv',
        'exileTopLibraryOfTargetPlayer',
        'returnSelfFromGraveyardAction',
      ]),
      target: TargetSpecSchema.optional(),
      counter: CounterKindSchema.optional(),
      counterName: z
        .string()
        .regex(/^[a-z]{1,20}$/u)
        .optional(),
      amount: z.int().min(1).max(20).optional(),
      secondAmount: z.int().min(1).max(20).optional(),
      manaCost: ManaCostSchema.optional(),
      delayedKind: z
        .enum([
          'castSpellPutCounterTargetControlled',
          'creatureEntersPutCounterAndHaste',
          'creatureAttacksGainLifelink',
        ])
        .optional(),
      copyPronoun: z.enum(['thatSpell', 'it']).optional(),
      nonlegendary: z.literal(true).optional(),
      chooseNewTargets: z.literal(true).optional(),
      grantHasteEndStepSac: z.literal(true).optional(),
      stormPreviousInstantSorcery: z.literal(true).optional(),
      unlessMana: ManaCostSchema.optional(),
      printedCopyReminder: z.enum(['permanentToken', 'permanentTokens']).optional(),
      may: z.literal(true).optional(),
      eachOpponent: z.literal(true).optional(),
      scryOp: z.enum(['counters', 'tap']).optional(),
      destination: z.enum(['hand', 'battlefield']).optional(),
      devotionColors: z.enum(['jeskai', 'sultai']).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      sourceNoun: SourceNounSchema.optional(),
    }),
    render(effect, ctx) {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      const who = effect.target !== undefined ? ctx.who(effect.target) : 'target creature';
      switch (effect.mode) {
        case 'copyTriggeringSpellWithOptions': {
          const noun = effect.copyPronoun === 'it' ? 'it' : 'that spell';
          const nonleg = effect.nonlegendary ? ", except the copy isn't legendary" : '';
          const may = effect.may ? 'you may ' : '';
          const storm = effect.stormPreviousInstantSorcery
            ? " for each other instant and sorcery spell you've cast before it this turn"
            : '';
          const unlessPrefix = effect.unlessMana
            ? `they may pay ${formatManaCost(effect.unlessMana)}. If they don't, `
            : '';
          const targets = effect.chooseNewTargets
            ? effect.stormPreviousInstantSorcery
              ? ' You may choose new targets for the copies.'
              : ' You may choose new targets for the copy.'
            : '';
          const hasteSac = effect.grantHasteEndStepSac
            ? ' If it\'s a permanent spell, the copy gains haste and "At the beginning of the end step, sacrifice this permanent."'
            : '';
          const rem =
            effect.printedCopyReminder === 'permanentToken'
              ? ' (A copy of a permanent spell becomes a token.)'
              : effect.printedCopyReminder === 'permanentTokens'
                ? ' (Copies of permanent spells become tokens.)'
                : '';
          return `${unlessPrefix}${may}copy ${noun}${storm}${nonleg}.${targets}${hasteSac}${rem}`;
        }
        case 'counterSpellUnlessSacrificeCreature':
          return 'counter that spell unless you sacrifice a creature.';
        case 'putCounterOnSelfOrTarget': {
          const n = effect.amount ?? 1;
          const cntWord =
            effect.counterName ?? (effect.counter ? COUNTER_DECLARATIONS[effect.counter].printName : '+1/+1');
          const phrase = n === 1 ? `${withArticle(cntWord)} counter` : `${numberWord(n)} ${cntWord} counters`;
          const recipient = effect.target !== undefined && effect.target.kind !== 'noTarget' ? who : self;
          const verb = effect.may ? 'you may put' : 'put';
          return `${verb} ${phrase} on ${recipient}.`;
        }
        case 'putCountersEqualSpellMvOnTarget':
          return `put X +1/+1 counters on ${who}, where X is that spell's mana value.`;
        case 'putCountersEqualSpellMvOnSelf': {
          const cntWord =
            effect.counterName ??
            (effect.counter ? COUNTER_DECLARATIONS[effect.counter].printName : 'charge');
          return `put a number of ${cntWord} counters on ${self} equal to that spell's mana value.`;
        }
        case 'grantTurnDelayedTrigger': {
          if (effect.delayedKind === 'creatureEntersPutCounterAndHaste') {
            return 'Whenever a creature you control enters this turn, put a +1/+1 counter on it and it gains haste until end of turn.';
          }
          if (effect.delayedKind === 'creatureAttacksGainLifelink') {
            return 'Whenever a creature attacks this turn, it gains lifelink until end of turn.';
          }
          return 'Whenever you cast a spell this turn, put a +1/+1 counter on target creature you control.';
        }
        case 'dilemmaEachOppLosesAndYouGain': {
          const n = effect.amount ?? 1;
          return `each opponent loses ${String(n)} life and you gain ${String(n)} life.`;
        }
        case 'scryLookedCountersOrTap':
          return effect.scryOp === 'tap'
            ? 'tap up to X target nonland permanents, where X is the number of cards looked at while scrying this way.'
            : 'put a +1/+1 counter on each of up to X target creatures, where X is the number of cards looked at while scrying this way.';
        case 'scryRevealTopLandToBfTapped':
          return 'you may reveal the top card of your library. If a land card is revealed this way, put it onto the battlefield tapped.';
        case 'scryOrSurveilCastTopFree':
          return 'look at the top card of your library. You may cast that card without paying its mana cost.';
        case 'councilDeliberationExileGyDraw':
          return 'you may exile this card from your graveyard. If you do, draw a card.';
        case 'diesReturnAtNextEndStep':
          return 'return that card to the battlefield under your control at the beginning of the next end step.';
        case 'diesReturnWithCounterFlyingAngel':
          return "return that card to the battlefield under its owner's control with a +1/+1 counter on it. It has flying and is an Angel in addition to its other types.";
        case 'diesSearchSameName':
          return 'you may search your library for a card with the same name as that creature, reveal it, put it into your hand, then shuffle.';
        case 'diesCastInstantFromGraveyardExile':
          return 'you may cast target instant card from your graveyard. If that spell would be put into a graveyard, exile it instead.';
        case 'diesDrawAndCounterSelf':
          return `draw a card and put a +1/+1 counter on ${self}.`;
        case 'diesOppLosesAndYouGain': {
          const n = effect.amount ?? 1;
          const opp = effect.eachOpponent ? 'each opponent' : 'target opponent';
          return `${opp} loses ${String(n)} life and you gain ${String(n)} life.`;
        }
        case 'diesSearchBasicLandTapped':
          return 'you may search your library for a basic land card, put that card onto the battlefield tapped, then shuffle.';
        case 'titanLittjaraDrawDiscard':
          return 'you may draw a card for each other creature you control that shares a creature type with it. If you do, discard a card.';
        case 'castNoncreatureBecomeArtifactCreature':
          return `you may have ${self} become an artifact creature until end of turn.`;
        case 'exileTopCardFaceDown':
          return 'exile the top card of your library face down.';
        case 'exileTopLibraryOfTriggeringOppAndDraw': {
          const n = effect.amount ?? 2;
          return `that player exiles the top ${numberWord(n)} cards of their library and you draw ${numberWord(n)} cards.`;
        }
        case 'stepDealDamageToTriggeringPlayer':
          return `${self} deals ${String(effect.amount ?? 2)} damage to them.`;
        case 'stepCollectEvidence':
          return `you may collect evidence ${String(effect.amount ?? 4)}.`;
        case 'stepBoreCounterAndTransform':
          return `put a bore counter on ${self}. Then if there are three or more bore counters on it, remove those counters and transform it.`;
        case 'stepPayManaTransformSelf':
          return `you may pay ${effect.manaCost ? formatManaCost(effect.manaCost) : '{G}'}. If you do, transform ${self}.`;
        case 'stepDealPlaneswalkerCountDamageEachOpp':
          return `${self} deals X damage to each opponent, where X is the number of planeswalkers you control.`;
        case 'entryMillPickArtifactOrLand': {
          const n = effect.amount ?? 3;
          return `mill ${numberWord(n)} cards, then you may put an artifact or land card from among the milled cards into your hand.`;
        }
        case 'entryDevotionBounceOrRegrowth':
          return effect.devotionColors === 'sultai'
            ? 'you may return target card from your graveyard with mana value X or less to your hand where X is your devotion to Sultai.'
            : 'you may return target creature an opponent controls with mana value X or less to its owners hand, where X is your devotion to Jeskai.';
        case 'entryRevealHandRansom':
          return 'target opponent reveals their hand. Choose a nonland card from it. Ransom that card.';
        case 'payManaDrawAndEachOppLosesLife':
          return `you may pay ${effect.manaCost ? formatManaCost(effect.manaCost) : '{1}'}. If you do, draw a card and each opponent loses ${String(effect.amount ?? 1)} life.`;
        case 'damageSelfDealNToYou':
          return `${self} deals ${String(effect.amount ?? 1)} damage to you.`;
        case 'untapControlledPermanentsWithCounter':
          return 'untap each permanent you control with a counter on it.';
        case 'selfEntersPreventAllDamageThisTurn':
          return 'prevent all damage that would be dealt to you this turn.';
        case 'preventedDamagePutCountersOnSelf':
          return `put that many +1/+1 counters on ${self}.`;
        case 'castColorlessSpellSelfTrampleAndPumpMv':
          return `until end of turn, ${self} gains trample and gets +X/+X, where X is that spell's mana value.`;
        case 'exileTopLibraryOfTargetPlayer':
          return "exile the top card of target player's library.";
        case 'returnSelfFromGraveyardAction': {
          const dest = effect.destination === 'battlefield' ? 'the battlefield' : 'your hand';
          const may = effect.may ? 'you may ' : '';
          if (effect.manaCost !== undefined) {
            return `you may pay ${formatManaCost(effect.manaCost)}. If you do, return this card from your graveyard to ${dest}.`;
          }
          return `${may}return this card from your graveyard to ${dest}.`;
        }
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO41A_HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
