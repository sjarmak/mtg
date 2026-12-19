import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { COLOR_WORDS, ColorSchema, KeywordSchema, sortColors } from '../vocabulary';
import { defineEffectKind } from './family';

const SimpleTokenSpecSchema = z.strictObject({
  name: z.string().min(1),
  power: z.int().min(0).max(20),
  toughness: z.int().min(1).max(20),
  colors: z.array(ColorSchema).min(0).max(5),
  subtypes: z.array(z.string().min(1)).min(1).max(4),
  keywords: z.array(KeywordSchema).max(4),
  entersTapped: z.literal(true).optional(),
});

function simpleTokenPhrase(token: z.infer<typeof SimpleTokenSpecSchema>): string {
  const colorWords = sortColors(token.colors).map((color) => COLOR_WORDS[color]);
  const colorPart =
    colorWords.length === 0
      ? ''
      : colorWords.length === 1
        ? `${colorWords[0]!} `
        : `${colorWords.join(' and ')} `;
  const tapped = token.entersTapped ? 'tapped ' : '';
  const lead = `${tapped}${token.power}/${token.toughness} ${colorPart}${token.subtypes.join(' ')} creature token`;
  const article = /^[aeiou]/iu.test(tapped || String(token.power)) ? 'an' : 'a';
  const kw = token.keywords.length === 0 ? '' : ` with ${token.keywords.join(', ')}`;
  return `${article} ${lead}${kw}`;
}

export const wave18dM14LimitedFamily = [
  defineEffectKind({
    /** CR 122.1 / 701.9: double +1/+1 counters on each creature its controller controls. */
    schema: z.strictObject({
      kind: z.literal('doublePlusOnePlusOneCountersOnEachControlledCreature'),
    }),
    render: () => 'Double the number of +1/+1 counters on each creature you control.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Destroy each nonland permanent whose mana value equals the charge counters on this source. */
    schema: z.strictObject({
      kind: z.literal('destroyNonlandPermanentsManaValueSourceChargeCounters'),
      printedSourceNoun: z.enum(['artifact', 'permanent']).optional(),
    }),
    render: (effect) =>
      `Destroy each nonland permanent with mana value equal to the number of charge counters on this ${effect.printedSourceNoun ?? 'artifact'}.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Return the resolving instant or sorcery spell itself to its owner's hand (e.g. coin-flip win). */
    schema: z.strictObject({
      kind: z.literal('returnResolvingSpellToOwnerHand'),
    }),
    render: (_effect, ctx) => `Return ${ctx.cardName} to its owner's hand.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 115.7d / 707.10: optionally choose new targets for target instant/sorcery spell, then copy it. */
    schema: z.strictObject({
      kind: z.literal('redirectAndCopyInstantOrSorcerySpell'),
    }),
    render: () =>
      'You may choose new targets for target instant or sorcery spell. Then copy that spell. You may choose new targets for the copy.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Remove defender and grant trample indefinitely to the source permanent. */
    schema: z.strictObject({
      kind: z.literal('loseDefenderAndGainTrample'),
    }),
    render: () => 'It loses defender and gains trample.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Deal damage to target player or planeswalker and up to one creature they control; that creature can't block this turn. */
    schema: z.strictObject({
      kind: z.literal('damageTargetAndControlledCreatureCantBlock'),
      amount: z.int().min(1).max(10),
    }),
    render: (effect, ctx) =>
      `${ctx.cardName.split(',')[0] ?? ctx.cardName} deals ${effect.amount} damage to target player or planeswalker and ${effect.amount} damage to up to one target creature that player or that planeswalker's controller controls. That creature can't block this turn.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  defineEffectKind({
    /** Exile top N cards of library, choose one instant or sorcery exiled this way, copy it M times, cast copies free. */
    schema: z.strictObject({
      kind: z.literal('exileTopChooseInstantOrSorceryCopyAndCast'),
      count: z.int().min(1).max(20),
      copies: z.int().min(1).max(5),
    }),
    render: (effect) => {
      const countWord = effect.count === 10 ? 'ten' : String(effect.count);
      const copyWord = effect.copies === 3 ? 'three' : String(effect.copies);
      return `Exile the top ${countWord} cards of your library. Choose an instant or sorcery card exiled this way and copy it ${copyWord} times. You may cast the copies without paying their mana costs.`;
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  defineEffectKind({
    /** CR 615: choose a source as this resolves and prevent all damage it would deal this turn. */
    schema: z.strictObject({
      kind: z.literal('preventAllDamageFromChosenSourceThisTurn'),
    }),
    render: () => 'Prevent all damage a source of your choice would deal this turn.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Look at the top card of your library; if it's a land card, you may put it onto the battlefield. */
    schema: z.strictObject({
      kind: z.literal('lookAtTopMayPutLandOntoBattlefield'),
    }),
    render: () =>
      "Look at the top card of your library. If it's a land card, you may put it onto the battlefield.",
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  defineEffectKind({
    /** Exile target card from a graveyard; if it was a creature card, put a +1/+1 counter on source and gain life. */
    schema: z.strictObject({
      kind: z.literal('exileGraveyardCardIfCreatureCounterAndGainLife'),
      target: TargetSpecSchema,
      life: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Exile target card from a graveyard. If it was a creature card, put a +1/+1 counter on this creature and you gain ${effect.life} life.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInAGraveyard'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'targetedGraveyard', targetScoring: 'graveyardExile' },
  }),

  defineEffectKind({
    /** Target opponent mills N cards; you may cast an instant or sorcery from among them without paying its mana cost. */
    schema: z.strictObject({
      kind: z.literal('millAndMayCastInstantOrSorceryWithoutPaying'),
      target: TargetSpecSchema,
      count: z.int().min(1).max(20),
    }),
    render: (effect) => {
      const countWord = effect.count === 5 ? 'five' : String(effect.count);
      return `Target opponent mills ${countWord} cards. You may cast an instant or sorcery spell from among them without paying its mana cost.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'mill' },
  }),

  defineEffectKind({
    /** Tap any number of untapped creatures you control; create one token for each creature tapped this way. */
    schema: z.strictObject({
      kind: z.literal('tapAnyNumberCreaturesCreateTokens'),
      token: SimpleTokenSpecSchema,
    }),
    render: (effect) =>
      `Tap any number of untapped creatures you control. Create ${simpleTokenPhrase(effect.token)} for each creature tapped this way.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Create a token; if the triggering enchantment is an Aura, you may attach it to that token. */
    schema: z.strictObject({
      kind: z.literal('createTokenWithOptionalAuraAttach'),
      token: SimpleTokenSpecSchema,
    }),
    render: (effect) =>
      `Create ${simpleTokenPhrase(effect.token)}. If that enchantment is an Aura, you may attach it to the token.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** The next creature spell you cast this turn has flash, can't be countered, and enters with an additional +1/+1 counter. */
    schema: z.strictObject({
      kind: z.literal('nextCreatureSpellFlashUncounterableCounter'),
    }),
    render: () =>
      "The next creature spell you cast this turn can be cast as though it had flash. That spell can't be countered. That creature enters with an additional +1/+1 counter on it.",
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Exile an instant card from your hand linked to the resolving source. */
    schema: z.strictObject({
      kind: z.literal('exileInstantFromHandLinked'),
    }),
    render: () => 'Exile an instant card from your hand.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Copy the card linked to this source in exile; you may cast the copy without paying its mana cost. */
    schema: z.strictObject({
      kind: z.literal('copyAndCastLinkedExiledCard'),
    }),
    render: () =>
      'Copy the exiled card. You may cast the copy without paying its mana cost. X is the mana value of the exiled card.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 707.10: copy target triggered ability you control on the stack; may choose new targets. */
    schema: z.strictObject({
      kind: z.literal('copyTargetTriggeredAbility'),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) =>
      `Copy target triggered ability you control. You may choose new targets for the copy.${effect.printedReminder ? ' (A triggered ability uses the words "when," "whenever," or "at.")' : ''}`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Distribute N +1/+1 counters (from this source's last-known count) among any number of creatures you control. */
    schema: z.strictObject({
      kind: z.literal('distributeLastKnownCounters'),
    }),
    render: () =>
      'Distribute a number of +1/+1 counters equal to the number of +1/+1 counters on this creature among any number of creatures you control.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Destroy the creature currently attached to the Equipment this Aura enchants. */
    schema: z.strictObject({
      kind: z.literal('destroyAttachedEquipmentCreature'),
    }),
    render: () => 'Destroy that creature.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Return the exact departed source incarnation to the battlefield tapped under its owner's control. */
    schema: z.strictObject({
      kind: z.literal('returnDepartedSourceToOwnerBattlefieldTapped'),
    }),
    render: () => "Return it to the battlefield tapped under its owner's control.",
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 702.16: choose a color; creatures you control of the named color gain protection from the chosen color until end of turn. */
    schema: z.strictObject({
      kind: z.literal('grantColorCreaturesProtectionFromChosenColorUntilEndOfTurn'),
      color: ColorSchema,
    }),
    render: (effect) => {
      const colorWord = COLOR_WORDS[effect.color];
      const cap = `${colorWord[0]!.toUpperCase()}${colorWord.slice(1)}`;
      return `Choose a color. ${cap} creatures you control gain protection from the chosen color until end of turn.`;
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'grantKeyword' },
  }),

  defineEffectKind({
    /** CR 508.1d: each creature attacks this turn if able. */
    schema: z.strictObject({
      kind: z.literal('allCreaturesAttackThisTurnIfAble'),
    }),
    render: () => 'Each creature attacks this turn if able.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'forceAttack' },
  }),

  defineEffectKind({
    /** Return target creature card from a graveyard that was put there from the battlefield this turn onto the battlefield under your control. */
    schema: z.strictObject({
      kind: z.literal('returnCreatureCardDiedThisTurnFromGraveyard'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Choose target creature card in a graveyard that was put there from the battlefield this turn. Put that card onto the battlefield under your control.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInAGraveyard'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'reanimate' },
  }),
] as const;
