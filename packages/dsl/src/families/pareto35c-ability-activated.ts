/**
 * Pareto 35C — General, CR-faithful effect families for high-frequency
 * `ability.activated` patterns:
 *
 * 1. `pareto35cActivatedBuff` — CR 613.4c / 613.6 / 508 / 509 parameterized stat pumps,
 *    multi-keyword grants, landwalk, protection, subtype/base-P-T changes, combat
 *    restrictions, tap/untap/freeze, +1/+1 counters, self-damage riders, and delayed
 *    end-step sacrifice/destroy across self, target, and controlled-creature scopes.
 * 2. `pareto35cActivatedDamageShield` — CR 120 / CR 615 / CR 701.12 parameterized
 *    fixed/dynamic damage, life drain, chosen-source and target damage prevention
 *    shields, combat-damage prevention, and creature fighting.
 * 3. `pareto35cActivatedZoneAction` — CR 400–406 / 701.18 / 701.20 / 701.25
 *    parameterized top-of-library look/pick, Deceiver reveal-top bonuses, conditional
 *    draw/loot, graveyard return (target, self, random subtype, mass), library search
 *    (named permanent or basic land), artifact graveyard swap, mass flicker, transform,
 *    graveyard play-until-EOT, discover, explore, and manifest.
 * 4. `pareto35cActivatedControlAndCounter` — CR 122 / CR 613.1b / CR 701.5
 *    parameterized counter placement/removal with riders, destroy/exile removal,
 *    counter-MV board wipe, counterspell with rider, bounce-unless-pays, control
 *    donation + draw, monarch + damage, and until-EOT combat-damage draw triggers.
 */
import { z } from 'zod';
import { CardFilterSchema } from '../card-filter';
import { COUNTER_DECLARATIONS, CounterKindSchema } from '../counters';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import {
  BasicLandTypeSchema,
  COLOR_WORDS,
  ColorSchema,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  GrantableKeywordSchema,
  SUBTYPE_PATTERN,
} from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const ALL_HAND_AUTHORED_TARGETS = [
  'noTarget',
  'selfCreature',
  'selfPermanent',
  'anyTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetCreatureYouDontControl',
  'targetPlayer',
  'targetOpponent',
  'targetPermanent',
  'targetPermanentYouControl',
  'targetPermanentYouDontControl',
  'targetArtifactOrEnchantment',
  'targetArtifactYouControl',
  'targetArtifactYouDontControl',
  'targetCardInYourGraveyard',
  'targetCardInOpponentsGraveyard',
  'targetCardInAGraveyard',
] as const;

function formatSigned(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

function withArticle(noun: string): string {
  return /^[aeiou]/iu.test(noun) ? `an ${noun}` : `a ${noun}`;
}

function formatKeywordList(keywords: readonly (keyof typeof GRANTABLE_KEYWORD_PRINT_NAMES)[]): string {
  const names = keywords.map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k]);
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]!} and ${names[1]!}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]!}`;
}

// ---------------------------------------------------------------------------
// 1. pareto35cActivatedBuff
// ---------------------------------------------------------------------------

export const Pareto35cBuffScopeSchema = z.enum([
  'self',
  'target',
  'controlledCreatures',
  'otherControlledCreatures',
  'controlledTokens',
  'controlledSubtype',
  'otherControlledSubtype',
  'attackingControlled',
  'attackingControlledSubtype',
  'controlledMaxPower',
]);

export const pareto35cActivatedBuffDeclaration = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto35cActivatedBuff'),
    buffScope: Pareto35cBuffScopeSchema,
    target: TargetSpecSchema.optional(),
    subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    maxPower: z.int().min(0).max(20).optional(),
    powerDelta: z.int().min(-20).max(20).optional(),
    toughnessDelta: z.int().min(-20).max(20).optional(),
    scaleBy: z.enum(['sourcePlusOneCounters', 'controlledCreatures', 'sacrificedPower']).optional(),
    keywords: z.array(GrantableKeywordSchema).min(1).max(4).optional(),
    landwalk: BasicLandTypeSchema.optional(),
    protectionFrom: z.enum(['instantsAndSorceries', 'chosenColor']).optional(),
    becomesSubtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3).optional(),
    basePower: z.int().min(0).max(20).optional(),
    baseToughness: z.int().min(0).max(20).optional(),
    cantBlock: z.literal(true).optional(),
    cantBeBlocked: z.literal(true).optional(),
    canAttackAsThoughNoDefender: z.literal(true).optional(),
    doesntUntapNextUntap: z.literal(true).optional(),
    tapAffected: z.literal(true).optional(),
    untapAffected: z.literal(true).optional(),
    putPlusOneCounter: z.int().min(1).max(10).optional(),
    selfDamage: z.int().min(1).max(20).optional(),
    delayedEndStep: z.enum(['sacrificeSelf', 'destroySelf', 'sacrificeTarget']).optional(),
    untilEndOfTurn: z.boolean().default(true),
  }),
  rules: {
    generatableTargets: [],
    handAuthoredTargets: ALL_HAND_AUTHORED_TARGETS,
    checkParams: noParams,
  },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  render: (effect) => {
    const subject =
      effect.buffScope === 'self'
        ? 'This creature'
        : effect.buffScope === 'target'
          ? 'Target creature'
          : effect.buffScope === 'controlledCreatures'
            ? 'Creatures you control'
            : effect.buffScope === 'otherControlledCreatures'
              ? 'Other creatures you control'
              : effect.buffScope === 'controlledTokens'
                ? 'Creature tokens you control'
                : effect.buffScope === 'controlledSubtype'
                  ? `${effect.subtype ?? 'Creature'}s you control`
                  : effect.buffScope === 'otherControlledSubtype'
                    ? `Other ${effect.subtype ?? 'Creature'}s you control`
                    : effect.buffScope === 'attackingControlled'
                      ? 'Attacking creatures you control'
                      : effect.buffScope === 'attackingControlledSubtype'
                        ? `Attacking ${effect.subtype ?? 'Creature'}s you control`
                        : `Creatures you control with power ${String(effect.maxPower ?? 2)} or less`;
    const plural = effect.buffScope !== 'self' && effect.buffScope !== 'target';
    const clauses: string[] = [];
    if (effect.putPlusOneCounter !== undefined) {
      const n = effect.putPlusOneCounter;
      clauses.push(
        `Put ${n === 1 ? 'a' : numberWord(n)} +1/+1 counter${n === 1 ? '' : 's'} on ${subject.toLowerCase()}.`,
      );
    }
    const parts: string[] = [];
    if (effect.powerDelta !== undefined || effect.toughnessDelta !== undefined) {
      const p = formatSigned(effect.powerDelta ?? 0);
      const t = formatSigned(effect.toughnessDelta ?? 0);
      const scaleText =
        effect.scaleBy === 'sourcePlusOneCounters'
          ? ' for each +1/+1 counter on this creature'
          : effect.scaleBy === 'controlledCreatures'
            ? ' for each creature you control'
            : '';
      parts.push(`${plural ? 'get' : 'gets'} ${p}/${t}${scaleText}`);
    }
    if (effect.keywords !== undefined && effect.keywords.length > 0) {
      parts.push(`${plural ? 'gain' : 'gains'} ${formatKeywordList(effect.keywords)}`);
    }
    if (effect.landwalk !== undefined) {
      parts.push(`${plural ? 'gain' : 'gains'} ${effect.landwalk.toLowerCase()}walk`);
    }
    if (effect.protectionFrom === 'instantsAndSorceries') {
      parts.push(`${plural ? 'gain' : 'gains'} protection from instants and from sorceries`);
    } else if (effect.protectionFrom === 'chosenColor') {
      parts.push(`${plural ? 'gain' : 'gains'} protection from the chosen color`);
    }
    if (effect.becomesSubtypes !== undefined && effect.becomesSubtypes.length > 0) {
      parts.push(`${plural ? 'become' : 'becomes'} ${withArticle(effect.becomesSubtypes.join(' '))}`);
    }
    if (effect.cantBlock) {
      parts.push("can't block");
    }
    if (effect.cantBeBlocked) {
      parts.push("can't be blocked");
    }
    if (parts.length > 0) {
      const suffix = effect.untilEndOfTurn ? ' until end of turn' : '';
      clauses.push(`${subject} ${parts.join(' and ')}${suffix}.`);
    }
    if (effect.canAttackAsThoughNoDefender) {
      clauses.push("It can attack this turn as though it didn't have defender.");
    }
    if (effect.doesntUntapNextUntap) {
      clauses.push("It doesn't untap during your next untap step.");
    }
    if (effect.tapAffected) {
      clauses.push('Tap it.');
    }
    if (effect.untapAffected) {
      clauses.push('Untap it.');
    }
    if (effect.selfDamage !== undefined) {
      clauses.push(`This creature deals ${String(effect.selfDamage)} damage to you.`);
    }
    if (effect.delayedEndStep === 'sacrificeSelf') {
      clauses.push('Sacrifice it at the beginning of the next end step.');
    } else if (effect.delayedEndStep === 'destroySelf') {
      clauses.push('Destroy it at the beginning of the next end step.');
    } else if (effect.delayedEndStep === 'sacrificeTarget') {
      clauses.push('Sacrifice that creature at the beginning of the next end step.');
    }
    return clauses.join(' ') || `${subject} gains an activated effect.`;
  },
});

// ---------------------------------------------------------------------------
// 2. pareto35cActivatedDamageShield
// ---------------------------------------------------------------------------

export const pareto35cActivatedDamageShieldDeclaration = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto35cActivatedDamageShield'),
    mode: z.enum([
      'dealDamageToTarget',
      'eachOpponentLosesLifeAndYouGain',
      'preventNextFromChosenSourceToYou',
      'preventNextFromChosenSourceToTarget',
      'preventNextToTarget',
      'preventAllCombatByTarget',
      'preventAllCombatByColors',
      'preventNextToAll',
      'preventNextFromSelfToActivator',
      'fightTarget',
    ]),
    target: TargetSpecSchema.optional(),
    secondTarget: TargetSpecSchema.optional(),
    amount: z.int().min(1).max(30).optional(),
    countSource: z
      .enum([
        'creaturesYouControl',
        'artifactsYouControl',
        'landsYouControl',
        'sourcePower',
        'clericsOnBattlefield',
      ])
      .optional(),
    gainLife: z.int().min(1).max(30).optional(),
    selfDamage: z.int().min(1).max(20).optional(),
    ifGreenBonus: z.int().min(1).max(10).optional(),
    targetOpponentMayDraw: z.literal(true).optional(),
    untapTarget: z.literal(true).optional(),
    alsoPreventToTarget: z.literal(true).optional(),
    tapBoth: z.literal(true).optional(),
    colors: z.array(ColorSchema).min(1).max(5).optional(),
  }),
  rules: {
    generatableTargets: [],
    handAuthoredTargets: ALL_HAND_AUTHORED_TARGETS,
    checkParams: noParams,
  },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  render: (effect) => {
    switch (effect.mode) {
      case 'dealDamageToTarget': {
        const amt =
          effect.countSource === 'creaturesYouControl'
            ? 'damage equal to the number of creatures you control'
            : effect.countSource === 'artifactsYouControl'
              ? 'damage equal to the number of artifacts you control'
              : effect.countSource === 'landsYouControl'
                ? 'damage equal to the number of lands you control'
                : effect.countSource === 'sourcePower'
                  ? 'damage equal to its power'
                  : `${String(effect.amount ?? 1)} damage`;
        return `This permanent deals ${amt} to any target.`;
      }
      case 'eachOpponentLosesLifeAndYouGain':
        return effect.gainLife !== undefined
          ? `Each opponent loses ${String(effect.amount ?? 1)} life and you gain ${String(effect.gainLife)} life.`
          : `Each opponent loses ${String(effect.amount ?? 1)} life.`;
      case 'preventNextFromChosenSourceToYou':
        return 'The next time a source of your choice would deal damage to you this turn, prevent that damage.';
      case 'preventNextFromChosenSourceToTarget':
        return 'The next time a source of your choice would deal damage to target permanent or player this turn, prevent that damage.';
      case 'preventNextToTarget': {
        const amt =
          effect.countSource === 'clericsOnBattlefield'
            ? 'X damage, where X is the number of Clerics on the battlefield'
            : `${String(effect.amount ?? 1)} damage`;
        return `Prevent the next ${amt} that would be dealt to target permanent or player this turn.`;
      }
      case 'preventAllCombatByTarget':
        return `${effect.untapTarget ? 'Untap target creature. ' : ''}Prevent all combat damage that would be dealt ${effect.alsoPreventToTarget ? 'to and ' : ''}by target creature this turn.`;
      case 'preventAllCombatByColors': {
        const cNames = (effect.colors ?? ['U']).map((c) => `${COLOR_WORDS[c]} creatures`).join(' and ');
        return `Prevent all combat damage ${cNames} would deal this turn.`;
      }
      case 'preventNextToAll':
        return `Prevent the next ${String(effect.amount ?? 1)} damage that would be dealt to each creature and each player this turn.`;
      case 'preventNextFromSelfToActivator':
        return 'The next time this creature would deal damage to you this turn, prevent that damage.';
      case 'fightTarget':
        return effect.tapBoth
          ? 'Tap both target creatures. Those creatures fight each other.'
          : 'Target creature fights another creature.';
    }
  },
});

// ---------------------------------------------------------------------------
// 3. pareto35cActivatedZoneAction
// ---------------------------------------------------------------------------

export const pareto35cActivatedZoneActionDeclaration = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto35cActivatedZoneAction'),
    mode: z.enum([
      'lookTopPick',
      'revealTopIfLandBonus',
      'drawWithLandBonus',
      'bothDraw',
      'drawAndPutPlusOneCounter',
      'lootWithCreatureUnblockable',
      'returnFromGraveyard',
      'searchNamedToBattlefield',
      'searchBasicLandToHand',
      'goblinWelderSwap',
      'exileAllCreaturesReturnEndStep',
      'exileSelfReturnTransformed',
      'playFromGraveyardUntilEot',
      'discover',
      'exploreSelf',
      'manifestTop',
    ]),
    target: TargetSpecSchema.optional(),
    secondTarget: TargetSpecSchema.optional(),
    lookCount: z.union([z.int().min(1).max(12), z.literal('chosenX')]).optional(),
    pickCount: z.int().min(1).max(4).optional(),
    cardFilter: CardFilterSchema.optional(),
    destination: z.enum(['hand', 'battlefield']).optional(),
    restDestination: z.enum(['bottom', 'graveyard']).optional(),
    maxMvEqualsLands: z.literal(true).optional(),
    powerDelta: z.int().min(-10).max(10).optional(),
    toughnessDelta: z.int().min(-10).max(10).optional(),
    keyword: GrantableKeywordSchema.optional(),
    untapSelf: z.literal(true).optional(),
    baseDraw: z.int().min(1).max(5).optional(),
    landThreshold: z.int().min(1).max(12).optional(),
    bonusDraw: z.int().min(1).max(5).optional(),
    counterCount: z.int().min(1).max(5).optional(),
    who: z.enum(['target', 'self', 'randomSubtype', 'allMatching']).optional(),
    tapped: z.literal(true).optional(),
    tappedAndAttacking: z.literal(true).optional(),
    plusOneCounters: z.int().min(1).max(5).optional(),
    finalityCounter: z.literal(true).optional(),
    gainHaste: z.literal(true).optional(),
    subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    colors: z.array(ColorSchema).min(1).max(5).optional(),
    cardName: z.string().min(1).max(80).optional(),
    exileInstead: z.literal(true).optional(),
    amount: z.int().min(1).max(12).optional(),
  }),
  rules: {
    generatableTargets: [],
    handAuthoredTargets: ALL_HAND_AUTHORED_TARGETS,
    checkParams: noParams,
  },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  render: (effect, ctx) => {
    switch (effect.mode) {
      case 'lookTopPick': {
        const n = effect.lookCount === 'chosenX' ? 'X' : numberWord(effect.lookCount ?? 2);
        const dest = effect.destination === 'battlefield' ? 'onto the battlefield' : 'into your hand';
        const rest =
          effect.restDestination === 'graveyard' ? 'into your graveyard' : 'on the bottom of your library';
        const mvClause =
          effect.maxMvEqualsLands === true
            ? ' with mana value less than or equal to the number of lands you control'
            : '';
        if (effect.cardFilter !== undefined) {
          const phrase = ctx.cardFilterPhrase(effect.cardFilter);
          const pickCount = effect.pickCount ?? 1;
          const pluralPhrase = phrase.replace(/^an? /u, '').replace(/\bcard\b/u, 'cards');
          const pickWord = pickCount === 1 ? phrase : `up to ${numberWord(pickCount)} ${pluralPhrase}`;
          return `Look at the top ${n} cards of your library. You may reveal ${pickWord}${mvClause} from among them and put ${pickCount === 1 ? 'it' : 'them'} ${dest}. Put the rest ${rest}.`;
        }
        const pickCount = effect.pickCount ?? 1;
        const pickPhrase =
          effect.lookCount === 'chosenX'
            ? `up to ${numberWord(pickCount)} of them`
            : `${numberWord(pickCount)} of them`;
        return `Look at the top ${n} cards of your library. Put ${pickPhrase}${mvClause} ${dest} and the rest ${rest}.`;
      }
      case 'revealTopIfLandBonus':
        return 'Reveal the top card of your library. If it is a land card, this creature gets a combat bonus until end of turn.';
      case 'drawWithLandBonus':
        return `Draw ${numberWord(effect.baseDraw ?? 1)} card. If you control ${numberWord(effect.landThreshold ?? 8)} or more lands, draw ${numberWord(effect.bonusDraw ?? 2)} cards instead.`;
      case 'bothDraw':
        return `You and target opponent each draw ${numberWord(effect.baseDraw ?? 1)} card${(effect.baseDraw ?? 1) === 1 ? '' : 's'}.`;
      case 'drawAndPutPlusOneCounter':
        return `Draw ${numberWord(effect.baseDraw ?? 1)} card and put ${numberWord(effect.counterCount ?? 1)} +1/+1 counter on this creature.`;
      case 'lootWithCreatureUnblockable':
        return "Draw a card, then discard a card. If you discard a creature card this way, a creature you control can't be blocked this turn.";
      case 'returnFromGraveyard': {
        const dest = effect.destination === 'hand' ? 'to your hand' : 'to the battlefield';
        if (effect.who === 'self') return `Return this card from your graveyard ${dest}.`;
        if (effect.who === 'randomSubtype') {
          return `Return a ${effect.subtype ?? 'Creature'} card at random from your graveyard ${dest}.`;
        }
        if (effect.who === 'allMatching') {
          const colorPrefix =
            effect.colors !== undefined && effect.colors.length > 0
              ? `${effect.colors.map((c) => COLOR_WORDS[c]).join(' or ')} `
              : '';
          const subPrefix = effect.subtype !== undefined ? `${effect.subtype} ` : '';
          return `Each player returns all ${colorPrefix}${subPrefix}creature cards from their graveyard ${dest}.`;
        }
        return `Return target card from your graveyard ${dest}.`;
      }
      case 'searchNamedToBattlefield':
        return `Search your library for a card named ${effect.cardName ?? 'a card'}, put it onto the battlefield, then shuffle.`;
      case 'searchBasicLandToHand':
        return 'Search your library for a basic land card, reveal it, put it into your hand, then shuffle.';
      case 'goblinWelderSwap':
        return "Choose target artifact a player controls and target artifact card in that player's graveyard. That player sacrifices the artifact and returns the artifact card to the battlefield.";
      case 'exileAllCreaturesReturnEndStep':
        return "Exile all creatures. Return them to the battlefield under their owners' control at the beginning of the next end step.";
      case 'exileSelfReturnTransformed':
        return "Exile this permanent, then return it to the battlefield transformed under its owner's control.";
      case 'playFromGraveyardUntilEot':
        return 'Until end of turn, you may play lands and cast spells from your graveyard.';
      case 'discover':
        return `Discover ${String(effect.amount ?? 3)}.`;
      case 'exploreSelf':
        return 'This creature explores.';
      case 'manifestTop':
        return 'Manifest the top card of your library.';
    }
  },
});

// ---------------------------------------------------------------------------
// 4. pareto35cActivatedControlAndCounter
// ---------------------------------------------------------------------------

export const pareto35cActivatedControlAndCounterDeclaration = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto35cActivatedControlAndCounter'),
    mode: z.enum([
      'putCountersWithRider',
      'removeCounterWithBonus',
      'destroyOrExileTarget',
      'destroyNonlandWithMvEqualCounters',
      'counterSpellWithRider',
      'bounceUnlessPays',
      'giveControlAndDraw',
      'becomeMonarchAndDamage',
      'untilEotCombatDamageDraw',
    ]),
    target: TargetSpecSchema.optional(),
    secondTarget: TargetSpecSchema.optional(),
    counter: CounterKindSchema.optional(),
    count: z.int().min(1).max(10).optional(),
    tapTarget: z.literal(true).optional(),
    grantKeyword: GrantableKeywordSchema.optional(),
    drawCard: z.literal(true).optional(),
    allEnteredThisTurn: z.literal(true).optional(),
    gainLife: z.int().min(1).max(20).optional(),
    plusOneOnSelf: z.int().min(1).max(5).optional(),
    exile: z.literal(true).optional(),
    cantRegenerate: z.literal(true).optional(),
    gainLifePerCreatureExiled: z.literal(true).optional(),
    unlessPaysGeneric: z.int().min(1).max(10).optional(),
    controllerDraws: z.literal(true).optional(),
    damage: z.int().min(1).max(20).optional(),
    maxPower: z.int().min(0).max(20).optional(),
  }),
  rules: {
    generatableTargets: [],
    handAuthoredTargets: ALL_HAND_AUTHORED_TARGETS,
    checkParams: noParams,
  },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  render: (effect) => {
    switch (effect.mode) {
      case 'putCountersWithRider': {
        const cName = COUNTER_DECLARATIONS[effect.counter ?? 'plusOnePlusOne'].printName;
        const n = effect.count ?? 1;
        return `Put ${n === 1 ? withArticle(cName) : `${numberWord(n)} ${cName}`} counter${n === 1 ? '' : 's'} on target permanent.`;
      }
      case 'removeCounterWithBonus': {
        const cName = COUNTER_DECLARATIONS[effect.counter ?? 'minusOneMinusOne'].printName;
        return `Remove ${withArticle(cName)} counter from target permanent.`;
      }
      case 'destroyOrExileTarget':
        return `${effect.exile ? 'Exile' : 'Destroy'} target permanent.${effect.cantRegenerate ? " It can't be regenerated." : ''}`;
      case 'destroyNonlandWithMvEqualCounters': {
        const cName = COUNTER_DECLARATIONS[effect.counter ?? 'oil'].printName;
        return `Destroy each nonland permanent with mana value equal to the number of ${cName} counters on this permanent.`;
      }
      case 'counterSpellWithRider':
        return `Counter target spell${effect.unlessPaysGeneric !== undefined ? ` unless its controller pays {${String(effect.unlessPaysGeneric)}}` : ''}.${effect.controllerDraws ? ' Its controller draws a card.' : ''}`;
      case 'bounceUnlessPays':
        return `Return target creature to its owner's hand unless its controller pays {${String(effect.unlessPaysGeneric ?? 1)}}.`;
      case 'giveControlAndDraw':
        return 'Target opponent gains control of target permanent you control. You draw a card.';
      case 'becomeMonarchAndDamage':
        return `Target player becomes the monarch. This permanent deals ${String(effect.damage ?? 3)} damage to any target.`;
      case 'untilEotCombatDamageDraw':
        return effect.maxPower !== undefined
          ? `Until end of turn, whenever a creature you control with power ${String(effect.maxPower)} or less deals combat damage to a player, draw a card.`
          : 'Until end of turn, whenever a creature you control deals combat damage to a player, draw a card.';
    }
  },
});

export const pareto35cAbilityActivatedFamily = [
  pareto35cActivatedBuffDeclaration,
  pareto35cActivatedDamageShieldDeclaration,
  pareto35cActivatedZoneActionDeclaration,
  pareto35cActivatedControlAndCounterDeclaration,
] as const;
