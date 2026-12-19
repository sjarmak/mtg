/**
 * Pareto 29C general CR-faithful effect family for high-frequency `trigger.event`,
 * `trigger.step`, and `trigger.entry` templates:
 * - Delayed end-of-combat actions on retained combat creatures (Deathgazer, Ohran Viper, Wall of Tears)
 * - Retained triggering-player actions (discard, wheel, mill, draw, life loss, damage, sacrifice, bounce, reveal-until-lands)
 * - CR 118.8 triggering-player payment taxes (Rhystic Study, Spelltithe Enforcer, Aether Barrier, Death Charmer)
 * - Combat & cast event resolution actions (Laccolith, Ophidian, Siege Striker, Hydra Omnivore, Snapping Thragg,
 *   Murk Dwellers, Soltari Visionary, Mana Skimmer, Glyph Keeper, Gregor, April, Bounteous Kirin, Kaervek, Mana Cannons, Stalking Vengeance)
 * - Hand cycling wheel (Mindmoil, Arjun), reflexive trigger costs (Raff, Aziza, Guiding Hydra, Spined Tyrranax, Narset, Go-Shintai, Numot, Mirari, Dreamcatcher),
 *   self-animation until EOT (Jade Idol, Halcyon Glaze), chosen-color protection until EOT (Kami of the Painted Road),
 *   top-library reveal-all-matching (Elder Pine of Jukai), Lorehold Excavation, Shackle Slinger, Wanda's Vision, and Rundvelt Hordemaster.
 */
import { z } from 'zod';
import { COUNTER_DECLARATIONS, CounterKindSchema } from '../counters';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import { GRANTABLE_KEYWORD_PRINT_NAMES, GrantableKeywordSchema, SUBTYPE_PATTERN } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

function formatSigned(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

function withIndefiniteArticle(noun: string): string {
  return /^[aeiou]/iu.test(noun) ? `an ${noun}` : `a ${noun}`;
}

function sourceNounLabel(
  noun: 'creature' | 'artifact' | 'enchantment' | 'cardName' | undefined,
  cardName: string,
): string {
  if (noun === 'cardName') return cardName;
  if (noun === 'artifact') return 'this artifact';
  if (noun === 'enchantment') return 'this enchantment';
  return 'this creature';
}

const ReflexiveTriggerCostSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('tapUntappedCreatures'), count: z.int().min(1).max(6) }),
  z.strictObject({ kind: z.literal('removeSourceCounter'), counter: CounterKindSchema }),
  z.strictObject({ kind: z.literal('payMana'), mana: ManaCostSchema }),
  z.strictObject({ kind: z.literal('discardHand') }),
  z.strictObject({ kind: z.literal('sacrificeSelf') }),
]);

const ReflexiveTriggerOutcomeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('drawCards'), count: z.int().min(1).max(7) }),
  z.strictObject({ kind: z.literal('copyTriggeringSpell') }),
  z.strictObject({ kind: z.literal('putCounterOnEachOtherControlledCreature'), counter: CounterKindSchema }),
  z.strictObject({
    kind: z.literal('putCounterOnTargetAndGrantKeyword'),
    counter: CounterKindSchema,
    keyword: GrantableKeywordSchema,
  }),
  z.strictObject({
    kind: z.literal('putCounterPerSubtypeOnTarget'),
    subtype: z.string().regex(SUBTYPE_PATTERN),
  }),
  z.strictObject({ kind: z.literal('drawEqualToSpellsCastThisTurn') }),
  z.strictObject({ kind: z.literal('destroyUpToTwoTargetLands') }),
  z.strictObject({ kind: z.literal('destroyTargetCreature') }),
  z.strictObject({ kind: z.literal('gainLife'), amount: z.int().min(1).max(10) }),
  z.strictObject({ kind: z.literal('untapTargetPermanent') }),
  z.strictObject({
    kind: z.literal('pumpSelfAndGrantTeamKeyword'),
    power: z.int().min(-10).max(10),
    toughness: z.int().min(-10).max(10),
    keyword: GrantableKeywordSchema,
  }),
]);

export const pareto29cTriggerEventsFamily = [
  /** CR 511 / 603.7: schedule a delayed end-of-combat action on the retained triggering creature. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('endOfCombatTriggeringCreatureAction'),
      mode: z.enum(['destroy', 'returnToHand', 'exile']),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'destroy':
          return 'Destroy that creature at end of combat.';
        case 'returnToHand':
          return "Return that creature to its owner's hand at end of combat.";
        case 'exile':
          return 'Exile that creature at end of combat.';
      }
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** General action targeting the retained triggering player (damaged, defending, casting, or permanent controller). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('triggeringPlayerAction'),
      mode: z.enum([
        'discardCards',
        'discardHandAndDrawThatMany',
        'millCards',
        'drawCards',
        'loseLife',
        'loseLifeEqualToDamage',
        'loseLifePerGraveyard',
        'dealDamagePerHand',
        'dealDamagePerControlledType',
        'dealDamage',
        'dealDamageToCreatureAndController',
        'sacrificePermanent',
        'returnCreatureToHand',
        'eachOpponentMayDraw',
        'dealDamageEqualToNoncreatureSpellsCast',
        'revealUntilLandsToGraveyard',
      ]),
      amount: z.int().min(1).max(20).optional(),
      cardType: z.enum(['artifact', 'creature', 'enchantment', 'land']).optional(),
      permanentKind: z.enum(['permanent', 'creature', 'land', 'nonlandPermanent']).optional(),
      alsoYouGain: z.literal(true).optional(),
      subjectPhrase: z
        .enum([
          'thatPlayer',
          'defendingPlayer',
          'thatOpponent',
          'creatureController',
          'itsController',
          'they',
          'attackingPlayer',
          'them',
        ])
        .optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment', 'cardName']).optional(),
    }),
    render: (effect, ctx) => {
      const subject =
        effect.subjectPhrase === 'defendingPlayer'
          ? 'Defending player'
          : effect.subjectPhrase === 'thatOpponent'
            ? 'That opponent'
            : effect.subjectPhrase === 'creatureController'
              ? "That creature's controller"
              : effect.subjectPhrase === 'itsController'
                ? 'Its controller'
                : effect.subjectPhrase === 'they'
                  ? 'They'
                  : effect.subjectPhrase === 'attackingPlayer'
                    ? 'Attacking player'
                    : 'That player';
      const n = effect.amount ?? 1;
      const src = sourceNounLabel(effect.sourceNoun, ctx.cardName);
      const srcCap = src[0]!.toUpperCase() + src.slice(1);
      switch (effect.mode) {
        case 'discardCards':
          return `${subject} discards ${n === 1 ? 'a card' : `${numberWord(n)} cards`}.`;
        case 'discardHandAndDrawThatMany':
          return `${subject} discards all the cards in their hand, then draws that many cards.`;
        case 'millCards':
          return `${subject} mills ${n === 1 ? 'a card' : `${numberWord(n)} cards`}.`;
        case 'drawCards':
          return `${subject} draws ${n === 1 ? 'a card' : `${numberWord(n)} cards`}.`;
        case 'loseLife':
          return `${subject} ${effect.subjectPhrase === 'they' ? 'lose' : 'loses'} ${String(n)} life.`;
        case 'loseLifeEqualToDamage':
          return effect.alsoYouGain === true
            ? `You gain that much life and ${subject.toLowerCase()} loses that much life.`
            : `${subject} loses that much life.`;
        case 'loseLifePerGraveyard':
          return `${subject} loses 1 life for each card in their graveyard.`;
        case 'dealDamagePerHand':
          return `${srcCap} deals damage to that player equal to the number of cards in that player's hand.`;
        case 'dealDamagePerControlledType':
          return `${srcCap} deals damage to that player equal to the number of ${effect.cardType ?? 'artifact'}s they control.`;
        case 'dealDamage': {
          const recipient =
            effect.subjectPhrase === 'creatureController'
              ? "that creature's controller"
              : effect.subjectPhrase === 'them'
                ? 'them'
                : 'that player';
          return `${srcCap} deals ${String(n)} damage to ${recipient}.`;
        }
        case 'dealDamageToCreatureAndController':
          return `${srcCap} deals ${String(n)} damage to that creature and ${String(n)} damage to that creature's controller.`;
        case 'sacrificePermanent': {
          const kindLabel =
            effect.permanentKind === 'nonlandPermanent'
              ? 'a nonland permanent'
              : withIndefiniteArticle(effect.permanentKind ?? 'permanent');
          return `${subject} sacrifices ${kindLabel} of their choice.`;
        }
        case 'returnCreatureToHand':
          return `${subject} returns a creature they control to its owner's hand.`;
        case 'eachOpponentMayDraw':
          return "Each of that player's opponents may draw a card.";
        case 'dealDamageEqualToNoncreatureSpellsCast':
          return `${srcCap} deals damage to that player equal to the number of noncreature spells they've cast this turn.`;
        case 'revealUntilLandsToGraveyard':
          return `That player reveals cards from the top of their library until they reveal ${numberWord(n)} land cards, then puts those cards into their graveyard.`;
      }
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 118.8: triggering player may pay a mana cost to prevent an effect (Rhystic Study, Spelltithe Enforcer, Aether Barrier, Death Charmer). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('unlessTriggeringPlayerPays'),
      cost: ManaCostSchema,
      action: z.enum(['youMayDraw', 'sacrificePermanent', 'sacrificeCreature', 'loseLife']),
      amount: z.int().min(1).max(20).optional(),
      subjectPhrase: z.enum(['thatPlayer', 'creatureController']).optional(),
    }),
    render: (effect) => {
      const fee = formatManaCost(effect.cost);
      const subject =
        effect.subjectPhrase === 'creatureController' ? "That creature's controller" : 'That player';
      switch (effect.action) {
        case 'youMayDraw':
          return `You may draw a card unless that player pays ${fee}.`;
        case 'sacrificePermanent':
          return `${subject} sacrifices a permanent of their choice unless they pay ${fee}.`;
        case 'sacrificeCreature':
          return `${subject} sacrifices a creature of their choice unless they pay ${fee}.`;
        case 'loseLife':
          return `${subject} loses ${String(effect.amount ?? 1)} life unless they pay ${fee}.`;
      }
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** Generalized combat & event trigger resolution actions (Laccolith, Ophidian, Siege Striker, Hydra Omnivore, Snapping Thragg, etc.). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('triggeringCombatAction'),
      mode: z.enum([
        'selfAssignsNoCombatDamageAndDealPowerToTarget',
        'selfAssignsNoCombatDamageAndDraw',
        'selfAssignsNoCombatDamageAndDestroyTargetArtifact',
        'tapAnyNumberCreaturesPumpSelf',
        'dealDamageEqualToDamageToEachOtherOpponent',
        'mayDealDamageToTargetCreatureThatPlayerControls',
        'selfGetsPumpUntilEndOfCombat',
        'destroyTargetControlledByTriggeringPlayer',
        'tapTargetControlledByTriggeringPlayerFreeze',
        'counterTriggeringSpellOrAbility',
        'drawCardsEqualToSelfPower',
        'drawEqualToDamageThenDiscard',
        'gainLifeEqualToTriggeringSpellMv',
        'dealDamageEqualToTriggeringSpellMv',
        'dealDamageEqualToTriggeringSpellColors',
        'triggeringCreatureDealsPowerDamage',
      ]),
      amount: z.int().min(1).max(20).optional(),
      power: z.int().min(-10).max(10).optional(),
      toughness: z.int().min(-10).max(10).optional(),
      cardType: z.enum(['enchantment', 'artifact', 'creature', 'land']).optional(),
      spellsOnly: z.literal(true).optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect, ctx) => {
      switch (effect.mode) {
        case 'selfAssignsNoCombatDamageAndDealPowerToTarget':
          return 'You may have it deal damage equal to its power to target creature. If you do, this creature assigns no combat damage this turn.';
        case 'selfAssignsNoCombatDamageAndDraw':
          return 'You may draw a card. If you do, this creature assigns no combat damage this turn.';
        case 'selfAssignsNoCombatDamageAndDestroyTargetArtifact':
          return 'You may destroy target artifact defending player controls. If you do, this creature assigns no combat damage this turn.';
        case 'tapAnyNumberCreaturesPumpSelf':
          return `You may tap any number of untapped creatures you control. This creature gets ${formatSigned(effect.power ?? 1)}/${formatSigned(effect.toughness ?? 1)} until end of turn for each creature tapped this way.`;
        case 'dealDamageEqualToDamageToEachOtherOpponent':
          return 'It deals that much damage to each other opponent.';
        case 'mayDealDamageToTargetCreatureThatPlayerControls':
          return `You may have it deal ${String(effect.amount ?? 1)} damage to target creature that player controls.`;
        case 'selfGetsPumpUntilEndOfCombat':
          return `It gets ${formatSigned(effect.power ?? 0)}/${formatSigned(effect.toughness ?? 0)} until end of combat.`;
        case 'destroyTargetControlledByTriggeringPlayer':
          return `Destroy target ${effect.cardType ?? 'enchantment'} that player controls.`;
        case 'tapTargetControlledByTriggeringPlayerFreeze': {
          const noun = effect.cardType ?? 'land';
          return `Tap target ${noun} that player controls. That ${noun} doesn't untap during its controller's next untap step.`;
        }
        case 'counterTriggeringSpellOrAbility':
          return effect.spellsOnly === true ? 'Counter that spell.' : 'Counter that spell or ability.';
        case 'drawCardsEqualToSelfPower':
          return 'Draw cards equal to its power.';
        case 'drawEqualToDamageThenDiscard':
          return `Draw that many cards, then discard ${effect.amount === 1 || effect.amount === undefined ? 'a card' : `${numberWord(effect.amount)} cards`}.`;
        case 'gainLifeEqualToTriggeringSpellMv':
          return "You may gain life equal to that spell's mana value.";
        case 'dealDamageEqualToTriggeringSpellMv':
          return `${ctx.cardName} deals damage equal to that spell's mana value to ${effect.target ? ctx.who(effect.target) : 'any target'}.`;
        case 'dealDamageEqualToTriggeringSpellColors':
          return `This enchantment deals X damage to ${effect.target ? ctx.who(effect.target) : 'any target'}, where X is the number of colors that spell is.`;
        case 'triggeringCreatureDealsPowerDamage':
          return `It deals damage equal to its power to ${effect.target ? ctx.who(effect.target) : 'target player or planeswalker'}.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'targetCreature',
        'targetCreatureOpponentControls',
        'targetPermanent',
        'anyTarget',
        'targetPlayerOrPlaneswalker',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 701.8 / 121: put hand on bottom of library in any order, then draw that many cards (Mindmoil, Arjun). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('bottomHandAndDrawThatMany'),
    }),
    render: () =>
      'Put the cards in your hand on the bottom of your library in any order, then draw that many cards.',
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Reflexive optional-cost trigger actions (tap creatures, remove counter, pay mana, discard hand, sacrifice self). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('reflexiveTriggerCostAction'),
      cost: ReflexiveTriggerCostSchema,
      outcome: ReflexiveTriggerOutcomeSchema,
      target: TargetSpecSchema.optional(),
      reflexiveWord: z.enum(['If', 'When']).optional(),
    }),
    render: (effect, ctx) => {
      const refWord = effect.reflexiveWord ?? 'If';
      let costText: string;
      switch (effect.cost.kind) {
        case 'tapUntappedCreatures':
          costText = `You may tap ${numberWord(effect.cost.count)} untapped creatures you control`;
          break;
        case 'removeSourceCounter':
          costText = `You may remove ${withIndefiniteArticle(COUNTER_DECLARATIONS[effect.cost.counter].printName)} counter from this creature`;
          break;
        case 'payMana':
          costText = `You may pay ${formatManaCost(effect.cost.mana)}`;
          break;
        case 'discardHand':
          costText = 'You may discard your hand';
          break;
        case 'sacrificeSelf':
          costText = 'You may sacrifice this creature';
          break;
      }
      let outText: string;
      switch (effect.outcome.kind) {
        case 'drawCards':
          outText =
            effect.outcome.count === 1 ? 'draw a card.' : `draw ${numberWord(effect.outcome.count)} cards.`;
          break;
        case 'copyTriggeringSpell':
          outText = 'copy that spell. You may choose new targets for the copy.';
          break;
        case 'putCounterOnEachOtherControlledCreature':
          outText = `put ${withIndefiniteArticle(COUNTER_DECLARATIONS[effect.outcome.counter].printName)} counter on each other creature you control.`;
          break;
        case 'putCounterOnTargetAndGrantKeyword':
          outText = `put ${withIndefiniteArticle(COUNTER_DECLARATIONS[effect.outcome.counter].printName)} counter on target creature. That creature gains ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.outcome.keyword]} until end of turn.`;
          break;
        case 'putCounterPerSubtypeOnTarget':
          outText = `put a +1/+1 counter on target ${effect.outcome.subtype} for each ${effect.outcome.subtype} you control.`;
          break;
        case 'drawEqualToSpellsCastThisTurn':
          outText = "draw cards equal to the number of spells you've cast this turn.";
          break;
        case 'destroyUpToTwoTargetLands':
          outText = 'destroy up to two target lands.';
          break;
        case 'destroyTargetCreature':
          outText = 'destroy target creature.';
          break;
        case 'gainLife':
          outText = `you gain ${String(effect.outcome.amount)} life.`;
          break;
        case 'untapTargetPermanent':
          outText = 'untap target permanent.';
          break;
        case 'pumpSelfAndGrantTeamKeyword':
          outText = `${ctx.cardName} gets ${formatSigned(effect.outcome.power)}/${formatSigned(effect.outcome.toughness)} and creatures you control gain ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.outcome.keyword]} until end of turn.`;
          break;
      }
      return `${costText}. ${refWord} you do, ${outText}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetPermanent', 'noTarget'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Self animation until end of turn on a noncreature artifact or enchantment (Jade Idol, Halcyon Glaze). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('selfAnimateUntilEot'),
      power: z.int().min(0).max(20),
      toughness: z.int().min(0).max(20),
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3),
      alsoArtifact: z.literal(true).optional(),
      inAdditionToOtherTypes: z.literal(true).optional(),
      keywords: z.array(GrantableKeywordSchema).min(1).max(3).optional(),
      sourceNoun: z.enum(['artifact', 'enchantment']),
    }),
    render: (effect) => {
      const noun = effect.sourceNoun === 'artifact' ? 'This artifact' : 'This enchantment';
      const typeTail = effect.alsoArtifact === true ? 'artifact creature' : 'creature';
      const kw =
        effect.keywords && effect.keywords.length > 0
          ? ` with ${effect.keywords.map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k]).join(' and ')}`
          : '';
      const add = effect.inAdditionToOtherTypes === true ? ' in addition to its other types' : '';
      return `${noun} becomes a ${String(effect.power)}/${String(effect.toughness)} ${effect.subtypes.join(' ')} ${typeTail}${kw}${add} until end of turn.`;
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 702.16: source creature gains protection from the color of your choice until end of turn (Kami of the Painted Road). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('selfGainProtectionFromChosenColorUntilEot'),
    }),
    render: () => 'This creature gains protection from the color of your choice until end of turn.',
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Reveal top N cards; put all cards matching type into hand and the rest on bottom in any order (Elder Pine of Jukai). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('revealTopCardTypeToHandRestBottom'),
      count: z.int().min(1).max(7),
      cardType: z.enum(['land', 'creature', 'instant', 'sorcery', 'artifact', 'enchantment']),
    }),
    render: (effect) =>
      `Reveal the top ${numberWord(effect.count)} cards of your library. Put all ${effect.cardType} cards revealed this way into your hand and the rest on the bottom of your library in any order.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Mill a card; if a land card was milled, gain life, otherwise deal damage to each opponent (Lorehold Excavation). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('millCardIfLandGainLifeElseDamageEachOpponent'),
      life: z.int().min(1).max(10),
      damage: z.int().min(1).max(10),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment']).optional(),
    }),
    render: (effect) =>
      `Mill a card. If a land card was milled this way, you gain ${String(effect.life)} life. Otherwise, this ${effect.sourceNoun ?? 'enchantment'} deals ${String(effect.damage)} damage to each opponent.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Choose target creature an opponent controls; if tapped put a stun counter, else tap it (Shackle Slinger). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('tapOrPutStunCounterOnTarget'),
      target: TargetSpecSchema,
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) =>
      `Choose target creature an opponent controls. If it's tapped, put a stun counter on it. Otherwise, tap it.${
        effect.printedReminder === true
          ? ' (If a permanent with a stun counter would become untapped, remove one from it instead.)'
          : ''
      }`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureOpponentControls', 'targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'tap' },
  }),

  /** Exile cards from top of library until a nonland card is exiled; you may cast it without paying its mana cost (Wanda's Vision). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTopUntilNonlandMayCastFree'),
    }),
    render: () =>
      'Exile cards from the top of your library until you exile a nonland card. You may cast that card without paying its mana cost.',
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Exile the top card of your library; if it's a matching subtype creature card, you may cast it until end of next turn (Rundvelt Hordemaster). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTopIfSubtypeMayCastUntilNextTurn'),
      subtype: z.string().regex(SUBTYPE_PATTERN),
    }),
    render: (effect) =>
      `Exile the top card of your library. If it's ${withIndefiniteArticle(effect.subtype)} creature card, you may cast that card until the end of your next turn.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
