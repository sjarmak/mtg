import { z } from 'zod';
import { ConditionSchema } from '../condition';
import { CounterKindSchema, COUNTER_DECLARATIONS } from '../counters';
import { TargetSpecSchema } from '../targets';
import { capitalize, numberWord, pluralize, withArticle } from '../text-util';
import {
  BasicLandTypeSchema,
  CardKindSchema,
  ColorSchema,
  COLOR_WORDS,
  GrantableKeywordSchema,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  ManaColorSchema,
} from '../vocabulary';
import { defineEffectKind } from './family';

const SubtypeSchema = z.string().regex(/^[A-Z][A-Za-z-]*$/u);

/** Leaf token shape for family effects (avoids circular import of `effects.ts` via `token.ts`). */
export const SimpleTokenSpecSchema = z.strictObject({
  name: z.string().min(1),
  power: z.int().min(0).max(20),
  toughness: z.int().min(0).max(20),
  colors: z.array(ColorSchema),
  subtypes: z.array(SubtypeSchema),
});

function pluralSubtype(subtype: string): string {
  if (subtype === 'Merfolk') return 'Merfolk';
  if (subtype === 'Elf') return 'Elves';
  if (subtype === 'Treefolk') return 'Treefolk';
  if (subtype.endsWith('y') && !/[aeiou]y$/u.test(subtype)) return `${subtype.slice(0, -1)}ies`;
  return pluralize(subtype, 2);
}

const CLASH_REMINDER =
  '(Each clashing player reveals the top card of their library, then puts that card on their choice of the top or bottom. A player wins if their card had a greater mana value.)';

export const ClashOutcomeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('putCounterOnSelf'), counter: CounterKindSchema }),
  z.strictObject({
    kind: z.literal('grantKeywordUntilEndOfTurn'),
    keyword: GrantableKeywordSchema,
    target: TargetSpecSchema,
  }),
  z.strictObject({
    kind: z.literal('selfPumpLoseDefender'),
    power: z.int(),
    toughness: z.int(),
  }),
  z.strictObject({ kind: z.literal('returnSelfToHand') }),
  z.strictObject({ kind: z.literal('opponentCreaturesSkipNextUntap') }),
  z.strictObject({ kind: z.literal('targetSpellControllerMills'), count: z.int().min(1).max(20) }),
  z.strictObject({ kind: z.literal('gainControlOfEnchantedOrOpponentDoes') }),
  z.strictObject({ kind: z.literal('delayedColorlessManaEqualTargetSpellMv') }),
  z.strictObject({ kind: z.literal('bounceOrMayTopLibrary'), target: TargetSpecSchema }),
  z.strictObject({
    kind: z.literal('repeatLoseLifeDraw'),
    lifeLoss: z.int().min(1).max(20),
    drawCount: z.int().min(1).max(10),
  }),
  z.strictObject({ kind: z.literal('gainLifeEqualTargetToughness') }),
  z.strictObject({ kind: z.literal('dealDamageToTargetController'), amount: z.int().min(1).max(20) }),
  z.strictObject({
    kind: z.literal('extraPumpAndKeyword'),
    power: z.int(),
    toughness: z.int(),
    keyword: GrantableKeywordSchema,
  }),
  z.strictObject({ kind: z.literal('createdTokensGainKeyword'), keyword: GrantableKeywordSchema }),
  z.strictObject({ kind: z.literal('destroyAllOpponentPermanentsOfType'), cardType: CardKindSchema }),
  z.strictObject({ kind: z.literal('untapAllSubtypeYouControl'), subtype: SubtypeSchema }),
]);

export type ClashOutcome = z.infer<typeof ClashOutcomeSchema>;

export const ThirdResolutionBonusSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('removeAllCountersAndDamageEach'),
    counter: CounterKindSchema,
  }),
  z.strictObject({
    kind: z.literal('teamGrantKeyword'),
    keyword: GrantableKeywordSchema,
  }),
  z.strictObject({
    kind: z.literal('mayAddMana'),
    color: ManaColorSchema,
    amount: z.int().min(1).max(20),
  }),
]);

export type ThirdResolutionBonus = z.infer<typeof ThirdResolutionBonusSchema>;

function renderClashEffect(
  effect: {
    readonly outcome: ClashOutcome;
    readonly optional?: true | undefined;
    readonly printedReminder?: true | undefined;
    readonly printedDeathtouchReminder?: true | undefined;
  },
  ctx: {
    readonly cardName: string;
    readonly who: (target: z.infer<typeof TargetSpecSchema>) => string;
  },
): string {
  const lead = effect.optional ? 'You may clash with an opponent.' : 'Clash with an opponent.';
  const reminder =
    effect.printedDeathtouchReminder === true
      ? ' (Each clashing player reveals the top card of their library, then puts that card on their choice of the top or bottom. A player wins if their card had a greater mana value. Any amount of damage a creature with deathtouch deals to a creature is enough to destroy it.)'
      : effect.printedReminder === true
        ? ` ${CLASH_REMINDER}`
        : '';
  const o = effect.outcome;
  switch (o.kind) {
    case 'putCounterOnSelf': {
      const counterName = COUNTER_DECLARATIONS[o.counter].printName;
      return `${lead} If you win, put ${withArticle(counterName)} counter on this creature.${reminder}`;
    }
    case 'grantKeywordUntilEndOfTurn':
      return `${lead} If you win, ${ctx.who(o.target)} gains ${GRANTABLE_KEYWORD_PRINT_NAMES[o.keyword]} until end of turn.${reminder}`;
    case 'selfPumpLoseDefender': {
      const signP = o.power >= 0 ? `+${String(o.power)}` : String(o.power);
      const signT = o.toughness >= 0 ? `+${String(o.toughness)}` : String(o.toughness);
      return `${lead} If you win, this creature gets ${signP}/${signT} and loses defender until end of turn.${reminder}`;
    }
    case 'returnSelfToHand':
      return `${lead} If you win, return this card to its owner's hand.${reminder}`;
    case 'opponentCreaturesSkipNextUntap':
      return `${lead} If you win, creatures that player controls don't untap during the player's next untap step.${reminder}`;
    case 'targetSpellControllerMills':
      return `${lead} If you win, that spell's controller mills ${numberWord(o.count)} ${o.count === 1 ? 'card' : 'cards'}.${reminder}`;
    case 'gainControlOfEnchantedOrOpponentDoes':
      return `${lead} If you win, gain control of enchanted creature. Otherwise, that player gains control of enchanted creature.${reminder}`;
    case 'delayedColorlessManaEqualTargetSpellMv':
      return `${lead} If you win, at the beginning of your next main phase, you may add an amount of {C} equal to that spell's mana value.${reminder}`;
    case 'bounceOrMayTopLibrary':
      return `Clash with an opponent, then return ${ctx.who(o.target)} to its owner's hand. If you win, you may put that creature on top of its owner's library instead.${reminder}`;
    case 'repeatLoseLifeDraw':
      return `You lose ${String(o.lifeLoss)} life and draw ${numberWord(o.drawCount)} ${o.drawCount === 1 ? 'card' : 'cards'}, then clash with an opponent. If you win, repeat this process.${reminder}`;
    case 'gainLifeEqualTargetToughness':
      return `${lead} If you win, you gain life equal to that creature's toughness.${reminder}`;
    case 'dealDamageToTargetController':
      return `${lead} If you win, ${ctx.cardName} deals ${String(o.amount)} damage to that creature's controller.${reminder}`;
    case 'extraPumpAndKeyword': {
      const signP = o.power >= 0 ? `+${String(o.power)}` : String(o.power);
      const signT = o.toughness >= 0 ? `+${String(o.toughness)}` : String(o.toughness);
      return `${lead} If you win, that creature gets an additional ${signP}/${signT} and gains ${GRANTABLE_KEYWORD_PRINT_NAMES[o.keyword]} until end of turn.${reminder}`;
    }
    case 'createdTokensGainKeyword':
      return `${lead} If you win, those creatures gain ${GRANTABLE_KEYWORD_PRINT_NAMES[o.keyword]} until end of turn.${reminder}`;
    case 'destroyAllOpponentPermanentsOfType':
      return `${lead} If you win, destroy all ${pluralize(o.cardType, 2)} your opponents control.${reminder}`;
    case 'untapAllSubtypeYouControl':
      return `${lead} If you win, untap all ${pluralSubtype(o.subtype)} you control.${reminder}`;
  }
}

function renderHideawayCondition(condition: z.infer<typeof ConditionSchema>): string {
  switch (condition.kind) {
    case 'eachPlayerHasNoCardsInHand':
      return 'each player has no cards in hand';
    case 'controlledCreaturesTotalPowerAtLeast':
      return `creatures you control have total power ${String(condition.threshold)} or greater`;
    case 'anyLibraryAtMost':
      return `a library has ${numberWord(condition.threshold)} or fewer cards in it`;
    case 'opponentDealtDamageThisTurnAtLeast':
      return `an opponent was dealt ${String(condition.threshold)} or more damage this turn`;
    case 'attackedWithCreaturesThisTurnAtLeast':
      return `you attacked with ${numberWord(condition.threshold)} or more creatures this turn`;
    default:
      return 'its condition is met';
  }
}

/**
 * General, CR-faithful effect primitives for Wave 20K (LRW Limited):
 * Clash, creature-type changing, P/T switching, Hideaway, Commands, tribal spells,
 * damage/combat rules, linked exile, and third-resolution triggers.
 */
export const wave20kLrwLimitedFamily = [
  defineEffectKind({
    /** CR 701.22: Clash with an opponent and apply a parameterized outcome on win/loss. */
    schema: z.strictObject({
      kind: z.literal('clashWithOpponent'),
      outcome: ClashOutcomeSchema,
      optional: z.literal(true).optional(),
      printedReminder: z.literal(true).optional(),
      printedDeathtouchReminder: z.literal(true).optional(),
    }),
    render: (effect, ctx) => renderClashEffect(effect, ctx),
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 613.1d / 613.4b / 613.1f: gain or lose all creature types until end of turn, with optional stat/keyword changes. */
    schema: z.strictObject({
      kind: z.literal('modifyCreatureTypesUntilEndOfTurn'),
      mode: z.enum(['gainAll', 'loseAll']),
      affected: z.enum([
        'targetCreature',
        'upToTwoTargetCreatures',
        'creaturesTargetPlayerControls',
        'creaturesYouControl',
      ]),
      target: TargetSpecSchema,
      powerDelta: z.int().optional(),
      toughnessDelta: z.int().optional(),
      basePower: z.union([z.int().nonnegative(), z.literal('chosenX')]).optional(),
      baseToughness: z.union([z.int().nonnegative(), z.literal('chosenX')]).optional(),
      grantKeyword: GrantableKeywordSchema.optional(),
    }),
    render: (effect, ctx) => {
      const typeVerb = 'all creature types';
      const pluralVerb = effect.mode === 'gainAll' ? 'gain' : 'lose';
      const singVerb = effect.mode === 'gainAll' ? 'gains' : 'loses';
      if (effect.basePower !== undefined && effect.baseToughness !== undefined) {
        const pt =
          effect.basePower === 'chosenX'
            ? 'X/X'
            : `${String(effect.basePower)}/${String(effect.baseToughness)}`;
        if (effect.affected === 'creaturesYouControl') {
          return `Until end of turn, creatures you control have base power and toughness ${pt} and ${pluralVerb} ${typeVerb}.`;
        }
        const kw =
          effect.grantKeyword !== undefined
            ? `, and gains ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.grantKeyword]}`
            : '';
        return `Until end of turn, ${ctx.who(effect.target)} has base power and toughness ${pt}, ${singVerb} ${typeVerb}${kw}.`;
      }
      if (effect.powerDelta !== undefined && effect.toughnessDelta !== undefined) {
        const dp = effect.powerDelta >= 0 ? `+${String(effect.powerDelta)}` : String(effect.powerDelta);
        const dt =
          effect.toughnessDelta >= 0
            ? effect.powerDelta < 0 && effect.toughnessDelta === 0
              ? '-0'
              : `+${String(effect.toughnessDelta)}`
            : String(effect.toughnessDelta);
        if (effect.affected === 'creaturesTargetPlayerControls') {
          return `Creatures ${ctx.who(effect.target)} controls get ${dp}/${dt} and ${pluralVerb} ${typeVerb} until end of turn.`;
        }
        if (effect.affected === 'upToTwoTargetCreatures') {
          return `Up to two target creatures each get ${dp}/${dt} and ${pluralVerb} ${typeVerb} until end of turn.`;
        }
        return `${capitalize(ctx.who(effect.target))} gets ${dp}/${dt} and ${singVerb} ${typeVerb} until end of turn.`;
      }
      return `${capitalize(ctx.who(effect.target))} ${singVerb} ${typeVerb} until end of turn.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetPlayer', 'noTarget'],
      checkParams: () => [],
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 707.10: copy the triggering activated ability on the stack; may choose new targets. */
    schema: z.strictObject({
      kind: z.literal('copyTriggeringActivatedAbility'),
    }),
    render: () => 'Copy that ability. You may choose new targets for the copy.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 119.5: each player's life total becomes the highest life total among all players. */
    schema: z.strictObject({
      kind: z.literal('eachPlayersLifeBecomesHighest'),
    }),
    render: () => "Each player's life total becomes the highest life total among all players.",
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 615.7: prevent all damage a source of the given color of your choice would deal this turn. */
    schema: z.strictObject({
      kind: z.literal('preventAllDamageFromChosenColorSourceThisTurn'),
      color: ColorSchema,
    }),
    render: (effect) =>
      `Prevent all damage a ${COLOR_WORDS[effect.color]} source of your choice would deal this turn.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Put 1, 2, and 3 +1/+1 counters on three distinct target creatures. */
    schema: z.strictObject({
      kind: z.literal('putIncrementalCounters'),
      counter: CounterKindSchema,
      target: TargetSpecSchema,
    }),
    render: (effect) => {
      const c = COUNTER_DECLARATIONS[effect.counter].printName;
      return `Put ${withArticle(c)} counter on target creature, two ${c} counters on another target creature, and three ${c} counters on a third target creature.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Reveal cards from the top of your library until you reveal N nonland cards; put them in hand, rest on bottom. */
    schema: z.strictObject({
      kind: z.literal('revealUntilNonlandCards'),
      count: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Reveal cards from the top of your library until you reveal ${numberWord(effect.count)} nonland cards. Put the nonland cards revealed this way into your hand, then put the rest of the revealed cards on the bottom of your library in any order.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 305.7: target land becomes a specified or chosen basic land type until end of turn. */
    schema: z.strictObject({
      kind: z.literal('setTargetLandBasicTypeUntilEndOfTurn'),
      landType: BasicLandTypeSchema.optional(),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      effect.landType === undefined
        ? `${capitalize(ctx.who(effect.target))} becomes the basic land type of your choice until end of turn.`
        : `${capitalize(ctx.who(effect.target))} becomes ${withArticle(effect.landType)} until end of turn.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 613: until end of turn, target land becomes an X/X creature of subtype in addition, where X = count of countSubtype you control. */
    schema: z.strictObject({
      kind: z.literal('animateTargetLandBySubtypeCount'),
      creatureSubtype: SubtypeSchema,
      countSubtype: SubtypeSchema,
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Until end of turn, ${ctx.who(effect.target)} becomes an X/X ${effect.creatureSubtype} creature in addition to its other types, where X is the number of ${pluralSubtype(effect.countSubtype)} you control.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Put a counter on target land; that land is an additional basic land type while it has that counter. */
    schema: z.strictObject({
      kind: z.literal('putCounterAndGrantLandType'),
      counter: CounterKindSchema,
      landType: BasicLandTypeSchema,
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => {
      const c = COUNTER_DECLARATIONS[effect.counter].printName;
      return `Put ${withArticle(c)} counter on ${ctx.who(effect.target)}. That land is ${withArticle(effect.landType)} in addition to its other types for as long as it has ${withArticle(c)} counter on it.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 707.2: target creature (e.g. Shapeshifter) becomes a copy of another target creature until your next turn. */
    schema: z.strictObject({
      kind: z.literal('becomeCopyUntilNextTurn'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `${capitalize(ctx.who(effect.target))} becomes a copy of target creature until your next turn.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetPermanent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 707.2: create a token copy of target creature with haste and delayed end-step exile. */
    schema: z.strictObject({
      kind: z.literal('createHasteCopyTokenExileAtEndStep'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Create a token that's a copy of ${ctx.who(effect.target)}, except it has haste and "At the beginning of the end step, exile this token."`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 701.8 / 121: each player discards all cards in their hand, then draws that many cards. */
    schema: z.strictObject({
      kind: z.literal('eachPlayerDiscardsHandThenDrawsSame'),
    }),
    render: () => 'Each player discards all the cards in their hand, then draws that many cards.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Track resolutions of this ability this turn; on the Nth resolution, execute the bonus. */
    schema: z.strictObject({
      kind: z.literal('thirdResolutionBonus'),
      threshold: z.int().min(2).max(10),
      bonus: ThirdResolutionBonusSchema,
      printedShortName: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const ord = effect.threshold === 3 ? 'third' : `${String(effect.threshold)}th`;
      const b = effect.bonus;
      switch (b.kind) {
        case 'removeAllCountersAndDamageEach': {
          const c = COUNTER_DECLARATIONS[b.counter].printName;
          const self = effect.printedShortName ? ctx.cardName.split(' ')[0]! : ctx.cardName;
          return `If this is the ${ord} time this ability has resolved this turn, remove all ${c} counters from ${self}, and it deals that much damage to each creature and each player.`;
        }
        case 'teamGrantKeyword':
          return `If this is the ${ord} time this ability has resolved this turn, creatures you control gain ${GRANTABLE_KEYWORD_PRINT_NAMES[b.keyword]} until end of turn.`;
        case 'mayAddMana':
          return `If this is the ${ord} time this ability has resolved this turn, you may add ${`{${b.color}}`.repeat(b.amount)}.`;
      }
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Return target creature card from your graveyard to the battlefield with a fragile counter (sacrifices when targeted). */
    schema: z.strictObject({
      kind: z.literal('returnCreatureWithFragileCounter'),
      counter: CounterKindSchema,
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => {
      const c = COUNTER_DECLARATIONS[effect.counter].printName;
      return `Return ${ctx.who(effect.target)} to the battlefield with ${withArticle(c)} counter on it. For as long as that creature has ${withArticle(c)} counter on it, it has "When this creature becomes the target of a spell or ability, sacrifice it."`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Sacrifice this permanent and attach the linked Aura to a legal creature or land you control. */
    schema: z.strictObject({
      kind: z.literal('sacrificeEnchantedAndReattachAura'),
    }),
    render: (_effect, ctx) =>
      `Sacrifice this permanent and attach ${ctx.cardName} to a creature or land you control.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Target player reveals X cards from their hand (X = count of subtype you control); you choose one to discard. */
    schema: z.strictObject({
      kind: z.literal('revealCountedHandCardsChooseDiscard'),
      subtype: SubtypeSchema,
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `${capitalize(ctx.who(effect.target))} reveals X cards from their hand, where X is the number of ${pluralSubtype(effect.subtype)} you control. You choose one of those cards. That player discards that card.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Choose a controlled creature of subtype; it deals damage equal to its power to target creature. */
    schema: z.strictObject({
      kind: z.literal('chooseControlledSubtypeDealsPowerDamage'),
      subtype: SubtypeSchema,
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Choose ${withArticle(effect.subtype)} creature you control. It deals damage equal to its power to ${ctx.who(effect.target)}.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 702.75: play the card exiled face down with this Hideaway permanent without paying its mana cost if condition holds. */
    schema: z.strictObject({
      kind: z.literal('playLinkedHideawayCardIf'),
      condition: ConditionSchema,
    }),
    render: (effect) =>
      `You may play the exiled card without paying its mana cost if ${renderHideawayCondition(effect.condition)}.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Cast a spell from your hand without paying its mana cost if it shares a name with a spell cast this turn. */
    schema: z.strictObject({
      kind: z.literal('castHandSpellMatchingCastNameFree'),
    }),
    render: () =>
      'You may cast a spell from your hand without paying its mana cost if it has the same name as a spell that was cast this turn.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Choose a card name, target player mills 1; if matching card milled, gain life equal to its mana value. */
    schema: z.strictObject({
      kind: z.literal('nameCardMillAndGainLife'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Choose a card name, then ${ctx.who(effect.target)} mills a card. If a card with the chosen name was milled this way, you gain life equal to its mana value.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 509.1c: target creature blocks another target creature this turn if able. */
    schema: z.strictObject({
      kind: z.literal('targetCreatureBlocksTargetCreatureThisTurn'),
      target: TargetSpecSchema,
    }),
    render: () => 'Target creature blocks target creature this turn if able.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Put a creature card from your hand onto the battlefield and attach this Equipment to it. */
    schema: z.strictObject({
      kind: z.literal('putCreatureFromHandAndAttachSource'),
    }),
    render: () => 'Put a creature card from your hand onto the battlefield and attach this Equipment to it.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Kaelen-exile the triggering graveyard card to this source permanent. */
    schema: z.strictObject({
      kind: z.literal('exileTriggeringCardLinked'),
    }),
    render: () => 'Exile it.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Sacrifice this permanent; if you do, return all cards exiled with it to the battlefield under their owners' control. */
    schema: z.strictObject({
      kind: z.literal('sacrificeSelfAndReturnLinkedExile'),
    }),
    render: () =>
      "Sacrifice it. If you do, return those cards to the battlefield under their owner's control.",
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Exile the top N cards of your library face down linked to this permanent. */
    schema: z.strictObject({
      kind: z.literal('exileTopCardsFaceDownLinked'),
      count: z.int().min(1).max(20),
    }),
    render: (effect) => `Exile the top ${numberWord(effect.count)} cards of your library face down.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Put any number of target creature cards from your graveyard on top of your library. */
    schema: z.strictObject({
      kind: z.literal('putAnyNumberGraveyardCreaturesOnTop'),
      target: TargetSpecSchema,
    }),
    render: () => 'Put any number of target creature cards from your graveyard on top of your library.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: () => [],
    },
    listings: { anyNumberTarget: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Target player shuffles their library (or their graveyard into their library). */
    schema: z.strictObject({
      kind: z.literal('targetPlayerShufflesLibrary'),
      includeGraveyard: z.literal(true).optional(),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      effect.includeGraveyard === true
        ? `${capitalize(ctx.who(effect.target))} shuffles their graveyard into their library.`
        : `${capitalize(ctx.who(effect.target))} shuffles their library.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Return target creature card from your graveyard to your hand; if it has subtype, source gains haste until EOT. */
    schema: z.strictObject({
      kind: z.literal('returnFromGraveyardGainHasteIfSubtype'),
      subtype: SubtypeSchema,
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Return ${ctx.who(effect.target)} to your hand. If that card is ${withArticle(effect.subtype)} card, this creature gains haste until end of turn.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: () => [],
    },
    listings: { anyNumberTarget: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Source deals N damage to each attacking or blocking creature target player controls. */
    schema: z.strictObject({
      kind: z.literal('damageAttackingOrBlockingOfTargetPlayer'),
      amount: z.int().min(1).max(20),
      target: TargetSpecSchema,
      printedShortName: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const self = effect.printedShortName ? ctx.cardName.split(',')[0]! : ctx.cardName;
      return `${self} deals ${String(effect.amount)} damage to each attacking or blocking creature ${ctx.who(effect.target)} controls.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Schedule delayed sacrifice of the targeted/retained creature at the beginning of the next end step. */
    schema: z.strictObject({
      kind: z.literal('sacrificeTargetAtNextEndStep'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Sacrifice ${effect.target.kind === 'thatCreature' ? 'that creature' : ctx.who(effect.target)} at the beginning of the next end step.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['thatCreature', 'targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Source deals damage equal to the number of subtype you control to each non-subtype creature. */
    schema: z.strictObject({
      kind: z.literal('dealDamageToEachNonSubtypeCreature'),
      subtype: SubtypeSchema,
    }),
    render: (effect) =>
      `It deals damage equal to the number of ${pluralSubtype(effect.subtype)} you control to each non-${effect.subtype} creature.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Tap target creature an opponent controls; if you won the clash, it doesn't untap during its controller's next untap step. */
    schema: z.strictObject({
      kind: z.literal('tapTargetAndFreezeIfWonClash'),
      target: TargetSpecSchema,
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect, ctx) =>
      `Tap ${ctx.who(effect.target)}. If you won, that creature doesn't untap during its controller's next untap step.${effect.printedReminder === true ? ' (This ability triggers after the clash ends.)' : ''}`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureOpponentControls'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Create a token; if you won the clash, that token gains haste until end of turn. */
    schema: z.strictObject({
      kind: z.literal('createTokenWithHasteIfWonClash'),
      token: SimpleTokenSpecSchema,
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const t = effect.token;
      const colorWords = t.colors.map((c) => COLOR_WORDS[c]).join(' and ');
      const subtypes = t.subtypes.join(' ');
      return `Create a ${String(t.power)}/${String(t.toughness)} ${colorWords} ${subtypes} creature token. If you won, that token gains haste until end of turn.${effect.printedReminder === true ? ' (This ability triggers after the clash ends.)' : ''}`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Tap all lands target player controls. */
    schema: z.strictObject({
      kind: z.literal('tapAllLandsTargetPlayerControls'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => `Tap all lands ${ctx.who(effect.target)} controls.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Tap all creatures your opponents control. */
    schema: z.strictObject({
      kind: z.literal('tapAllCreaturesOpponentsControl'),
    }),
    render: () => 'Tap all creatures your opponents control.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Destroy all creatures with mana value <= or >= threshold. */
    schema: z.strictObject({
      kind: z.literal('destroyAllCreaturesByManaValue'),
      comparison: z.enum(['LE', 'GE']),
      threshold: z.int().min(0).max(20),
    }),
    render: (effect) =>
      `Destroy all creatures with mana value ${String(effect.threshold)} or ${effect.comparison === 'LE' ? 'less' : 'greater'}.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** If you control a permanent with subtype, draw a card. */
    schema: z.strictObject({
      kind: z.literal('drawCardIfControlSubtype'),
      subtype: SubtypeSchema,
    }),
    render: (effect) => `If you control ${withArticle(effect.subtype)}, draw a card.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Return target creature card with mana value X or less from your graveyard to the battlefield. */
    schema: z.strictObject({
      kind: z.literal('returnCreatureFromGraveyardMvAtMostX'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Return target creature card with mana value X or less from your graveyard to the battlefield.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Up to X target creatures gain keyword until end of turn. */
    schema: z.strictObject({
      kind: z.literal('upToXTargetCreaturesGainKeyword'),
      keyword: GrantableKeywordSchema,
      target: TargetSpecSchema,
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const rem =
        effect.printedReminder === true && effect.keyword === 'fear'
          ? " (They can't be blocked except by artifact creatures and/or black creatures.)"
          : '';
      return `Up to X target creatures gain ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword]} until end of turn.${rem}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Source deals N damage to the previously targeted creature's controller. */
    schema: z.strictObject({
      kind: z.literal('damageTargetCreatureController'),
      amount: z.int().min(1).max(20),
    }),
    render: (effect, ctx) =>
      `${ctx.cardName} deals ${String(effect.amount)} damage to that creature's controller.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** You may sacrifice a permanent of subtype; if you do, take an extra turn after this one. */
    schema: z.strictObject({
      kind: z.literal('maySacrificeSubtypeForExtraTurn'),
      subtype: SubtypeSchema,
    }),
    render: (effect) =>
      `You may sacrifice ${withArticle(effect.subtype)}. If you do, take an extra turn after this one.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Source deals N damage to any target that was dealt damage this turn. */
    schema: z.strictObject({
      kind: z.literal('dealDamageToAnyTargetDealtDamageThisTurn'),
      amount: z.int().min(1).max(20),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `${ctx.cardName} deals ${String(effect.amount)} damage to any target that was dealt damage this turn.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['anyTarget'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Exile target creature; its controller creates a P/T colorless token with changeling (Crib Swap). */
    schema: z.strictObject({
      kind: z.literal('exileTargetCreateChangelingToken'),
      token: SimpleTokenSpecSchema,
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Exile target creature. Its controller creates a ${String(effect.token.power)}/${String(effect.token.toughness)} colorless ${effect.token.subtypes.join(' ')} creature token with changeling.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Exile another target creature and return it under its owner's control at the beginning of the next end step (Galepowder Mage). */
    schema: z.strictObject({
      kind: z.literal('exileAnotherReturnAtNextEndStep'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "Exile another target creature. Return that card to the battlefield under its owner's control at the beginning of the next end step.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Create a creature token that's tapped and attacking (Militia's Pride). */
    schema: z.strictObject({
      kind: z.literal('createTappedAttackingToken'),
      token: SimpleTokenSpecSchema,
    }),
    render: (effect) => {
      const t = effect.token;
      const colorWords = t.colors.map((c) => COLOR_WORDS[c]).join(' and ');
      return `Create a ${String(t.power)}/${String(t.toughness)} ${colorWords} ${t.subtypes.join(' ')} creature token that's tapped and attacking.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Triggering player draws N cards (Forced Fruition). */
    schema: z.strictObject({
      kind: z.literal('triggeringPlayerDrawsCards'),
      count: z.int().min(1).max(20),
    }),
    render: (effect) => `That player draws ${numberWord(effect.count)} cards.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Untap all permanents of a subtype you control (Merrow Commerce). */
    schema: z.strictObject({
      kind: z.literal('untapAllSubtypeYouControl'),
      subtype: SubtypeSchema,
    }),
    render: (effect) => `Untap all ${pluralSubtype(effect.subtype)} you control.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Target creature gets -X/-0 or -X/-X until end of turn, where X is the count of listed subtypes you control. */
    schema: z.strictObject({
      kind: z.literal('debuffBySubtypeCountUntilEndOfTurn'),
      subtypes: z.array(SubtypeSchema).min(1).max(2),
      includeToughness: z.boolean(),
      target: TargetSpecSchema,
    }),
    render: (effect) => {
      const subs = effect.subtypes.map(pluralSubtype).join(' and/or ');
      const delta = effect.includeToughness ? '-X/-X' : '-X/-0';
      return `Target creature gets ${delta} until end of turn, where X is the number of ${subs} you control.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Destroy target creature that has at least one counter of any kind on it (Hunter of Eyeblights). */
    schema: z.strictObject({
      kind: z.literal('destroyTargetCreatureWithAnyCounter'),
      target: TargetSpecSchema,
    }),
    render: () => 'Destroy target creature with a counter on it.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Untap target creature of subtype and gain control of it with haste until end of turn (Goatnapper). */
    schema: z.strictObject({
      kind: z.literal('threatenTargetSubtype'),
      subtype: SubtypeSchema,
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Untap target ${effect.subtype} and gain control of it until end of turn. It gains haste until end of turn.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Target subtype creature you control gets +P/+T and gains keyword until EOT; sacrifice at next end step (Lowland Oaf). */
    schema: z.strictObject({
      kind: z.literal('pumpGrantAndSacrificeAtNextEndStep'),
      subtype: SubtypeSchema,
      power: z.int(),
      toughness: z.int(),
      keyword: GrantableKeywordSchema,
      target: TargetSpecSchema,
    }),
    render: (effect) => {
      const dp = effect.power >= 0 ? `+${String(effect.power)}` : String(effect.power);
      const dt = effect.toughness >= 0 ? `+${String(effect.toughness)}` : String(effect.toughness);
      return `Target ${effect.subtype} creature you control gets ${dp}/${dt} and gains ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword]} until end of turn. Sacrifice that creature at the beginning of the next end step.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Add one mana of any color (used with non-standard tap-another-creature cost like Springleaf Drum). */
    schema: z.strictObject({
      kind: z.literal('addOneManaOfAnyColor'),
    }),
    render: () => 'Add one mana of any color.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Put a counter of the given kind on this permanent (Hoofprints of the Stag). */
    schema: z.strictObject({
      kind: z.literal('putCounterOnSelfPermanent'),
      counter: CounterKindSchema,
    }),
    render: (effect) => {
      const c = COUNTER_DECLARATIONS[effect.counter].printName;
      return `Put ${withArticle(c)} counter on this permanent.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
