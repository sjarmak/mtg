import { z } from 'zod';
import { CounterKindSchema } from '../counters';
import { TargetSpecSchema } from '../targets';
import { ColorSchema, GrantableKeywordSchema, KeywordSchema } from '../vocabulary';
import { defineEffectKind } from './family';

export const combatAndStackActionsFamily = [
  defineEffectKind({
    /**
     * Torment mechanic (HOU): target creature's controller, enchanted player, or
     * each opponent loses N life unless they sacrifice a nonland permanent of their
     * choice or discard a card (optionally repeated X times).
     */
    schema: z.strictObject({
      kind: z.literal('tormentChoice'),
      target: TargetSpecSchema,
      lifeLoss: z.int().min(1).max(20),
      repeat: z.union([z.int().min(1).max(20), z.literal('chosenX')]).optional(),
      excludeTargetPermanent: z.literal(true).optional(),
      recipient: z.enum(['targetController', 'eachOpponent', 'enchantedPlayer']),
    }),
    render: (effect) => {
      const another = effect.excludeTargetPermanent === true ? 'another ' : 'a ';
      if (effect.repeat === 'chosenX') {
        return `Repeat the following process X times. Each opponent loses ${String(effect.lifeLoss)} life unless that player sacrifices ${another}nonland permanent of their choice or discards a card.`;
      }
      if (effect.recipient === 'targetController') {
        return `Its controller loses ${String(effect.lifeLoss)} life unless they sacrifice ${another}nonland permanent of their choice or discard a card.`;
      }
      if (effect.recipient === 'enchantedPlayer') {
        return `That player loses ${String(effect.lifeLoss)} life unless they sacrifice ${another}nonland permanent of their choice or discard a card.`;
      }
      return `Each opponent loses ${String(effect.lifeLoss)} life unless that player sacrifices ${another}nonland permanent of their choice or discards a card.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['noTarget', 'thatCreaturesController'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * Until end of turn, creatures (targeted or creatures you control) optionally
     * gain a keyword and gain "Whenever this creature deals combat damage to a
     * player, draw a card / that player discards a card." (Driven // Despair, Open into Wonder).
     */
    schema: z.strictObject({
      kind: z.literal('grantCombatDamagePlayerTriggerUntilEndOfTurn'),
      target: TargetSpecSchema,
      selection: z.enum(['targeted', 'creaturesYouControl']),
      action: z.enum(['drawCard', 'thatPlayerDiscards']),
      alsoKeyword: z.enum(['trample', 'menace']).optional(),
    }),
    render: (effect) => {
      const triggerText =
        effect.action === 'drawCard'
          ? '"Whenever this creature deals combat damage to a player, draw a card."'
          : '"Whenever this creature deals combat damage to a player, that player discards a card."';
      const subject =
        effect.selection === 'creaturesYouControl' ? 'creatures you control' : 'those creatures';
      const kw = effect.alsoKeyword !== undefined ? `${effect.alsoKeyword} and ` : '';
      return `Until end of turn, ${subject} gain ${kw}${triggerText}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['noTarget', 'targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * CR 701.5a: counter target activated or triggered ability (optionally only one
     * you don't control; Nimble Obstructionist, Stifle).
     */
    schema: z.strictObject({
      kind: z.literal('counterAbility'),
      opponentsOnly: z.literal(true).optional(),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const base =
        effect.opponentsOnly === true
          ? "Counter target activated or triggered ability you don't control."
          : 'Counter target activated or triggered ability.';
      return effect.printedReminder === true ? `${base} (Mana abilities can't be targeted.)` : base;
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Return target spell on the stack to its owner's hand (Failure). */
    schema: z.strictObject({
      kind: z.literal('returnSpellToHand'),
    }),
    render: () => "Return target spell to its owner's hand.",
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Deal damage to target spell's controller equal to that spell's mana value (Refuse). */
    schema: z.strictObject({
      kind: z.literal('dealDamageToSpellControllerEqualToManaValue'),
    }),
    render: (_effect, ctx) =>
      `${ctx.cardName} deals damage to target spell's controller equal to that spell's mana value.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Each opponent chooses a creature they control. You gain control of those creatures (Riches). */
    schema: z.strictObject({
      kind: z.literal('eachOpponentChoosesCreatureGainControl'),
    }),
    render: () => 'Each opponent chooses a creature they control. You gain control of those creatures.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Each opponent chooses two cards in their graveyard and exiles the rest (Watchers of the Dead). */
    schema: z.strictObject({
      kind: z.literal('exileOpponentsGraveyardExceptTwo'),
    }),
    render: () => 'Each opponent chooses two cards in their graveyard and exiles the rest.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 701.5a: counter target spell unless its controller pays {1} for each card in your graveyard (Countervailing Winds). */
    schema: z.strictObject({
      kind: z.literal('counterSpellUnlessPayGraveyardCount'),
    }),
    render: () => 'Counter target spell unless its controller pays {1} for each card in your graveyard.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 613.1f: all creatures lose a keyword ability until end of turn (Hour of Devastation). */
    schema: z.strictObject({
      kind: z.literal('allCreaturesLoseKeywordUntilEndOfTurn'),
      keyword: z.union([KeywordSchema, GrantableKeywordSchema]),
    }),
    render: (effect) => `All creatures lose ${effect.keyword} until end of turn.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 120.3: deal damage to each creature and each planeswalker (optionally excluding a planeswalker subtype; Hour of Devastation). */
    schema: z.strictObject({
      kind: z.literal('dealDamageToCreaturesAndPlaneswalkers'),
      amount: z.int().min(1).max(20),
      excludePlaneswalkerSubtype: z.string().min(1).optional(),
    }),
    render: (effect, ctx) => {
      const pw =
        effect.excludePlaneswalkerSubtype !== undefined
          ? `each non-${effect.excludePlaneswalkerSubtype} planeswalker`
          : 'each planeswalker';
      return `${ctx.cardName} deals ${String(effect.amount)} damage to each creature and ${pw}.`;
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 701.8: the player dealt combat damage by the triggering creature discards that many cards (Dreamstealer). */
    schema: z.strictObject({
      kind: z.literal('targetPlayerDiscardsEqualToDamage'),
    }),
    render: () => 'That player discards that many cards.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 122.1: put one counter of a kind on target creature for each counter of that kind on this creature (LKI on dies; Soulstinger). */
    schema: z.strictObject({
      kind: z.literal('putCountersEqualToSourceCounters'),
      counter: CounterKindSchema,
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => {
      const label =
        effect.counter === 'minusOneMinusOne'
          ? '-1/-1'
          : effect.counter === 'plusOnePlusOne'
            ? '+1/+1'
            : effect.counter;
      return `Put a ${label} counter on ${ctx.who(effect.target)} for each ${label} counter on this creature.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 701.12a: enchanted creature fights target creature an opponent controls (Cartouche of Strength). */
    schema: z.strictObject({
      kind: z.literal('enchantedCreatureFightsTarget'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => `Enchanted creature fights ${ctx.who(effect.target)}.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureOpponentControls'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Remove a counter from a creature you control and put one on up to one target creature defending player controls (Decimator Beetle). */
    schema: z.strictObject({
      kind: z.literal('moveCounterBetweenCreatures'),
      counter: CounterKindSchema,
      target: TargetSpecSchema,
    }),
    render: (effect) => {
      const label =
        effect.counter === 'minusOneMinusOne'
          ? '-1/-1'
          : effect.counter === 'plusOnePlusOne'
            ? '+1/+1'
            : effect.counter;
      return `Remove a ${label} counter from target creature you control and put a ${label} counter on up to one target creature defending player controls.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Creatures target opponent controls attack this turn if able, and don't untap during their next untap step (Imaginary Threats). */
    schema: z.strictObject({
      kind: z.literal('forceOpponentsCreaturesToAttackAndSkipUntap'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "Creatures target opponent controls attack this turn if able. During that player's next untap step, creatures they control don't untap.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * Color-hoser spell with a bonus when the affected permanent/spell is a
     * matching planeswalker subtype (Chandra's/Gideon's/Jace's/Liliana's/Nissa's Defeat).
     */
    schema: z.strictObject({
      kind: z.literal('targetedColorHoser'),
      action: z.enum(['damage', 'destroy', 'exile', 'counter']),
      color: ColorSchema,
      amount: z.int().min(1).max(20).optional(),
      target: TargetSpecSchema,
      bonusSubtype: z.string().min(1),
      bonus: z.enum(['loot', 'gainLife5', 'scry2', 'loseLife3', 'draw1']),
    }),
    render: (effect, ctx) => {
      const actionLine =
        effect.action === 'damage'
          ? `${ctx.cardName} deals ${String(effect.amount ?? 0)} damage to ${ctx.who(effect.target)}.`
          : effect.action === 'destroy'
            ? `Destroy ${ctx.who(effect.target)}.`
            : effect.action === 'exile'
              ? `Exile ${ctx.who(effect.target)}.`
              : `Counter target spell.`;
      const bonusLine =
        effect.bonus === 'loot'
          ? `If that permanent is a ${effect.bonusSubtype} planeswalker, you may discard a card. If you do, draw a card.`
          : effect.bonus === 'gainLife5'
            ? `If it was a ${effect.bonusSubtype} planeswalker, you gain 5 life.`
            : effect.bonus === 'scry2'
              ? `If it was a ${effect.bonusSubtype} planeswalker, scry 2.`
              : effect.bonus === 'loseLife3'
                ? `If that permanent was a ${effect.bonusSubtype} planeswalker, her controller loses 3 life.`
                : `If that permanent was a ${effect.bonusSubtype} planeswalker, draw a card.`;
      return `${actionLine} ${bonusLine}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['noTarget', 'targetPermanent', 'targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Exile target creature; if it had the named subtype, its controller reveals hand and exiles same-name cards (Hour of Glory). */
    schema: z.strictObject({
      kind: z.literal('exileTargetAndHandCopiesIfSubtype'),
      target: TargetSpecSchema,
      subtype: z.string().min(1),
    }),
    render: (effect, ctx) =>
      `Exile ${ctx.who(effect.target)}. If that creature was a ${effect.subtype}, its controller reveals their hand and exiles all cards from it with the same name as that creature.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),
  defineEffectKind({
    /** Optional sacrifice of another creature you control; when you do, this creature deals damage equal to its power to any target (Heart-Piercer Manticore). */
    schema: z.strictObject({
      kind: z.literal('optionalSacrificeOtherCreatureDealPowerDamage'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `You may sacrifice another creature. When you do, this creature deals damage equal to that creature's power to ${ctx.who(effect.target)}.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['anyTarget'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),
  defineEffectKind({
    /** Untap up to N target creatures and give each +P/+T until end of turn (Synchronized Strike). */
    schema: z.strictObject({
      kind: z.literal('untapUpToAndPumpAll'),
      target: TargetSpecSchema,
      power: z.int(),
      toughness: z.int(),
    }),
    render: (effect) => {
      const p = effect.power >= 0 ? `+${String(effect.power)}` : String(effect.power);
      const t = effect.toughness >= 0 ? `+${String(effect.toughness)}` : String(effect.toughness);
      return `Untap up to ${String(effect.target.count ?? 2)} target creatures. They each get ${p}/${t} until end of turn.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
    listings: { targetCount: true },
  }),
] as const;
