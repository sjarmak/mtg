/**
 * Pareto 40A — CR-faithful DSL effect family for high-frequency `trigger.event`
 * clusters across attack, cast, combat-damage, enters, life-gain, discard,
 * dilemma, and CR 730 Day/Night transition triggers:
 * - `pareto40aTriggerCombatAndCounters`: attack buffs/grants/sac-rewards,
 *   doubling/loyalty/quest/rad/plan counters, mutual combat-damage lifegain,
 *   global creature untap (Intruder Alarm), and explore triggers.
 * - `pareto40aTriggerCastAndFlow`: Treasure/Spirit-Arcane/colorless/instant-sorcery
 *   cast payoffs, life-gain card draw (Marina Vendrell's Grimoire), discard exile
 *   (Bag of Holding, Containment Construct), Wrexial free graveyard cast, and
 *   Day/Night transition payoffs (Gavony Dawnguard, Celestus Sanctifier, etc.).
 */
import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import { GRANTABLE_KEYWORD_PRINT_NAMES, GrantableKeywordSchema } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const PARETO40A_HAND_TARGETS = [
  'noTarget',
  'anyTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetCreatureOpponentControls',
  'targetCreatureDefendingPlayerControls',
  'targetPermanent',
  'targetPlayer',
  'targetOpponent',
  'targetCardInOpponentsGraveyard',
] as const;

const SourceNounSchema = z.enum(['creature', 'artifact', 'enchantment', 'permanent', 'cardName']);

function sourceLabel(
  noun: 'creature' | 'artifact' | 'enchantment' | 'permanent' | 'cardName' | undefined,
  cardName: string,
): string {
  if (noun === 'cardName') return cardName;
  if (noun === 'artifact') return 'this artifact';
  if (noun === 'enchantment') return 'this enchantment';
  if (noun === 'permanent') return 'this permanent';
  return 'this creature';
}

function formatSigned(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

export const pareto40aTriggerEventFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto40aTriggerCombatAndCounters'),
      mode: z.enum([
        'putCounterAndDouble',
        'putCounterAttackingAndUntap',
        'grantAnotherAttackingKeywordUntilEot',
        'debuffAndLoseKeywordUntilNextTurn',
        'maySacAnotherForReward',
        'combatDamageMutualGainLife',
        'combatDamageRadCounters',
        'putLoyaltyCounterOnSelf',
        'scryAndPutCounterOnSelf',
        'untapAllCreatures',
        'triggeringCreatureExplores',
        'dilemmaCounterSelf',
      ]),
      target: TargetSpecSchema.optional(),
      excludeSourceTarget: z.literal(true).optional(),
      keyword: GrantableKeywordSchema.optional(),
      powerDelta: z.int().min(-20).max(20).optional(),
      toughnessDelta: z.int().min(-20).max(20).optional(),
      amount: z.int().min(1).max(20).optional(),
      counterCount: z.int().min(1).max(20).optional(),
      counterName: z
        .string()
        .regex(/^[a-z]{1,20}$/u)
        .optional(),
      sacFilter: z.enum(['creature', 'artifactOrCreature']).optional(),
      scaleBySacrificedPower: z.literal(true).optional(),
      may: z.literal(true).optional(),
      sourceNoun: SourceNounSchema.optional(),
    }),
    render(effect, ctx) {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      const who = effect.target !== undefined ? ctx.who(effect.target) : 'target creature';
      switch (effect.mode) {
        case 'putCounterAndDouble':
          return `put a +1/+1 counter on ${who}, then double the number of +1/+1 counters on that creature.`;
        case 'putCounterAttackingAndUntap':
          return 'put a +1/+1 counter on target attacking creature and untap it.';
        case 'grantAnotherAttackingKeywordUntilEot': {
          const kw = GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword ?? 'indestructible'];
          const scope =
            effect.target?.kind === 'targetCreatureYouControl'
              ? 'another target attacking creature you control'
              : 'another target attacking creature';
          return `${scope} gains ${kw} until end of turn.`;
        }
        case 'debuffAndLoseKeywordUntilNextTurn': {
          const kw = GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword ?? 'flying'];
          const p = formatSigned(effect.powerDelta ?? -2);
          const t = formatSigned(effect.toughnessDelta ?? 0);
          return `target creature defending player controls gets ${p}/${t} and loses ${kw} until your next turn.`;
        }
        case 'maySacAnotherForReward': {
          const sacNoun =
            effect.sacFilter === 'artifactOrCreature' ? 'another artifact or creature' : 'another creature';
          const parts: string[] = [];
          if (effect.scaleBySacrificedPower === true) {
            parts.push(`put a number of +1/+1 counters on ${self} equal to the sacrificed creature's power`);
          } else if (effect.counterCount !== undefined) {
            const n = effect.counterCount;
            parts.push(
              `put ${n === 1 ? 'a' : numberWord(n)} +1/+1 ${n === 1 ? 'counter' : 'counters'} on ${self}`,
            );
          } else if (effect.powerDelta !== undefined || effect.toughnessDelta !== undefined) {
            parts.push(
              `${self} gets ${formatSigned(effect.powerDelta ?? 0)}/${formatSigned(effect.toughnessDelta ?? 0)} until end of turn`,
            );
          }
          if (effect.keyword !== undefined) {
            const kw = GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword];
            parts.push(
              parts.length > 0 ? `it gains ${kw} until end of turn` : `${self} gains ${kw} until end of turn`,
            );
          }
          return `you may sacrifice ${sacNoun}. If you do, ${parts.join(' and ')}.`;
        }
        case 'combatDamageMutualGainLife':
          return 'you and that player each gain that much life.';
        case 'combatDamageRadCounters':
          return 'they get that many rad counters.';
        case 'putLoyaltyCounterOnSelf':
          return `put a loyalty counter on ${self}.`;
        case 'scryAndPutCounterOnSelf':
          return `scry ${String(effect.amount ?? 1)} and put a ${effect.counterName ?? 'plan'} counter on ${self}.`;
        case 'untapAllCreatures':
          return 'untap all creatures.';
        case 'triggeringCreatureExplores':
          return 'it explores.';
        case 'dilemmaCounterSelf':
          return `put a +1/+1 counter on ${self}.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO40A_HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto40aTriggerCastAndFlow'),
      mode: z.enum([
        'castTreasureDrawAndLoseLife',
        'castRevealHandDiscardMatchingMv',
        'castRevealTopLandsToHandRestBottom',
        'castGainLifeEqualSpellMv',
        'castTargetOpponentExilesTopLibrary',
        'castManifestTopCard',
        'castProtectionChosenColorUntilEot',
        'lifeGainedDrawThatMany',
        'discardExileCardFromGraveyard',
        'combatDamageCastOppGyInstantSorceryFree',
        'dayNightLookTopCreatureMvMaxToHand',
        'dayNightLookTopPutOneGraveyard',
        'dayNightTapOrUntapNonland',
        'dayNightEachOppDamageOrLifeLoss',
        'dayNightDiscardUpToTwoThenDrawThatMany',
        'dayNightGainLifeMayLoot',
      ]),
      target: TargetSpecSchema.optional(),
      amount: z.int().min(1).max(20).optional(),
      secondAmount: z.int().min(1).max(20).optional(),
      maxManaValue: z.int().min(0).max(20).optional(),
      may: z.literal(true).optional(),
      playableDuration: z.enum(['thisTurn', 'untilNextEndStep']).optional(),
      sourceNoun: SourceNounSchema.optional(),
    }),
    render(effect, ctx) {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      switch (effect.mode) {
        case 'castTreasureDrawAndLoseLife': {
          const d = effect.amount ?? 1;
          const l = effect.secondAmount ?? 1;
          const dTxt = d === 1 ? 'a card' : `${numberWord(d)} cards`;
          return `if mana from a Treasure was spent to cast it, you draw ${dTxt} and lose ${String(l)} life.`;
        }
        case 'castRevealHandDiscardMatchingMv':
          return "target player reveals their hand and discards all cards with that spell's mana value.";
        case 'castRevealTopLandsToHandRestBottom':
          return `reveal the top ${numberWord(effect.amount ?? 3)} cards of your library. Put all land cards revealed this way into your hand and the rest on the bottom of your library in any order.`;
        case 'castGainLifeEqualSpellMv':
          return effect.may
            ? "you may gain life equal to that spell's mana value."
            : "you gain life equal to that spell's mana value.";
        case 'castTargetOpponentExilesTopLibrary': {
          const n = effect.amount ?? 1;
          const cardTxt = n === 1 ? 'the top card' : `the top ${numberWord(n)} cards`;
          return `target opponent exiles ${cardTxt} of their library.`;
        }
        case 'castManifestTopCard':
          return 'manifest the top card of your library.';
        case 'castProtectionChosenColorUntilEot':
          return `${self} gains protection from the color of your choice until end of turn.`;
        case 'lifeGainedDrawThatMany':
          return 'draw that many cards.';
        case 'discardExileCardFromGraveyard': {
          const prefix = effect.may
            ? 'you may exile that card from your graveyard.'
            : 'exile that card from your graveyard.';
          if (effect.playableDuration === 'thisTurn') {
            return `${prefix} If you do, you may play that card this turn.`;
          }
          if (effect.playableDuration === 'untilNextEndStep') {
            return `${prefix} If you do, until the end of your next turn, you may play that card.`;
          }
          return prefix;
        }
        case 'combatDamageCastOppGyInstantSorceryFree':
          return "you may cast target instant or sorcery card from that player's graveyard without paying its mana cost. If that spell would be put into a graveyard, exile it instead.";
        case 'dayNightLookTopCreatureMvMaxToHand':
          return `look at the top ${numberWord(effect.amount ?? 4)} cards of your library. You may reveal a creature card with mana value ${String(effect.maxManaValue ?? 3)} or less from among them and put it into your hand. Put the rest on the bottom of your library in any order.`;
        case 'dayNightLookTopPutOneGraveyard':
          return `look at the top ${numberWord(effect.amount ?? 2)} cards of your library. Put one of them into your graveyard.`;
        case 'dayNightTapOrUntapNonland':
          return effect.may
            ? 'you may tap or untap target nonland permanent.'
            : 'tap or untap target nonland permanent.';
        case 'dayNightEachOppDamageOrLifeLoss':
          return `${self} deals ${String(effect.amount ?? 1)} damage to each opponent.`;
        case 'dayNightDiscardUpToTwoThenDrawThatMany':
          return `discard up to ${numberWord(effect.amount ?? 2)} cards, then draw that many cards.`;
        case 'dayNightGainLifeMayLoot':
          return `you gain ${String(effect.amount ?? 1)} life. You may draw a card. If you do, discard a card.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO40A_HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
