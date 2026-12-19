/**
 * Pareto 26D general CR-faithful effect family for Commander & keyword clusters:
 * - `devourCountEffect` (CR 702.82: Skullmulcher, Tar Fiend, Marrow Chomper, Voracious Dragon)
 * - `conditionalForetellEffect` (CR 702.143 / CR 406: Poison the Cup, Delayed Blast Fireball,
 *   Starnheim Unleashed, Haunting Voyage, Return Upon the Tide, Ultimate Magic: Holy)
 * - `returnDiscardedOrMilledCardToHand` (Ghost of Ramirez DePietro)
 * - `krarkFlipReturnOrCopyTriggeringSpell` (Krark, the Thumbless)
 * - `returnPermanentFromGraveyardCopyIfCastFromGraveyard` (Sevinne's Reclamation)
 * - `scryThenRevealTopLandToBattlefieldOrDraw` (Thrasios, Triton Hero)
 * - `returnOpponentsCreaturesLessToughnessThanExploited` (Profaner of the Dead)
 * - `exileAllFlashbackFromTargetGraveyard` (Tombfire)
 * - `createTokensWithNonHandBonusCounters` (Antiquities on the Loose, Retrieve the Esper)
 * - `grantTeamLifelinkIndestructibleProtectionFromEachColor` (Akroma's Will)
 * - `blinkNonlegendaryWithControllerBranch` (Hallowed Respite)
 * - `destroyCreaturesWithManaValueEqualToSourceCounters` (Wave of Terror)
 */
import { z } from 'zod';
import { CounterKindSchema, counterName } from '../counters';
import { TargetSpecSchema } from '../targets';
import { capitalize, numberWord } from '../text-util';
import { COLOR_WORDS, ColorSchema, KEYWORD_PRINT_NAMES, KeywordSchema, SUBTYPE_PATTERN } from '../vocabulary';
import { defineEffectKind } from './family';

const TokenSpecSchema = z.strictObject({
  name: z.string().min(1),
  power: z.int().min(0).max(20),
  toughness: z.int().min(0).max(20),
  colors: z.array(ColorSchema),
  subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1),
  keywords: z.array(KeywordSchema),
  artifact: z.literal(true).optional(),
  legendary: z.literal(true).optional(),
});

const noParams = () => [];

function renderTokenDesc(token: z.infer<typeof TokenSpecSchema>, count: number): string {
  const colorList = token.colors.map((c) => COLOR_WORDS[c]);
  const colors =
    colorList.length === 0
      ? 'colorless'
      : colorList.length === 1
        ? colorList[0]!
        : `${colorList.slice(0, -1).join(', ')} and ${colorList.at(-1)!}`;
  const types = [...token.subtypes, ...(token.artifact === true ? ['artifact'] : []), 'creature'].join(' ');
  const noun = count === 1 ? 'token' : 'tokens';
  const kws = token.keywords.map((k) => KEYWORD_PRINT_NAMES[k]);
  const kwTail =
    kws.length === 0
      ? ''
      : kws.length === 1
        ? ` with ${kws[0]!}`
        : ` with ${kws.slice(0, -1).join(', ')} and ${kws.at(-1)!}`;
  const qty = count === 1 ? 'a' : numberWord(count);
  return `${qty} ${String(token.power)}/${String(token.toughness)} ${colors} ${types} ${noun}${kwTail}`;
}

export const pareto26dCommanderKeywordsFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('devourCountEffect'),
      mode: z.enum([
        'drawPerDevoured',
        'targetPlayerDiscardsPerDevoured',
        'gainLifePerDevoured',
        'damagePerDevouredSubtype',
      ]),
      multiplier: z.int().min(1).max(4).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'drawPerDevoured':
          return 'Draw a card for each creature it devoured.';
        case 'targetPlayerDiscardsPerDevoured':
          return 'Target player discards a card for each creature it devoured.';
        case 'gainLifePerDevoured':
          return `You gain ${String(effect.multiplier ?? 1)} life for each creature it devoured.`;
        case 'damagePerDevouredSubtype': {
          const mult = (effect.multiplier ?? 1) === 2 ? 'twice ' : '';
          const plural = `${effect.subtype ?? 'Goblin'}s`;
          return `This creature deals damage to any target equal to ${mult}the number of ${plural} it devoured.`;
        }
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'anyTarget'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('conditionalForetellEffect'),
      mode: z.enum([
        'destroyTargetThenIfForetoldScry',
        'damageEachOpponentAndTheirCreaturesCastFromExile',
        'createTokenOrXIfForetold',
        'chooseCreatureTypeReturnFromGraveyardIfForetoldAll',
        'returnCreatureFromGraveyardBonusTokensIfSubtype',
        'permanentsIndestructibleAndPreventDamageIfCastFromExile',
      ]),
      target: TargetSpecSchema.optional(),
      baseAmount: z.int().min(1).max(20).optional(),
      bonusAmount: z.int().min(1).max(20).optional(),
      scryCount: z.int().min(1).max(5).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      token: TokenSpecSchema.optional(),
      tokenCount: z.int().min(1).max(5).optional(),
    }),
    render: (effect, ctx) => {
      switch (effect.mode) {
        case 'destroyTargetThenIfForetoldScry':
          return `Destroy target creature. If this spell was foretold, scry ${String(effect.scryCount ?? 2)}.`;
        case 'damageEachOpponentAndTheirCreaturesCastFromExile':
          return `${ctx.cardName} deals ${String(effect.baseAmount ?? 2)} damage to each opponent and each creature they control. If this spell was cast from exile, it deals ${String(effect.bonusAmount ?? 5)} damage to each opponent and each creature they control instead.`;
        case 'createTokenOrXIfForetold': {
          const desc =
            effect.token !== undefined
              ? renderTokenDesc(effect.token, 1)
              : 'a 4/4 white Angel Warrior creature token with flying and vigilance';
          return `Create ${desc}. If this spell was foretold, create X of those tokens instead.`;
        }
        case 'chooseCreatureTypeReturnFromGraveyardIfForetoldAll':
          return `Choose a creature type. Return up to ${numberWord(effect.baseAmount ?? 2)} creature cards of that type from your graveyard to the battlefield. If this spell was foretold, return all creature cards of that type from your graveyard to the battlefield instead.`;
        case 'returnCreatureFromGraveyardBonusTokensIfSubtype': {
          const sub = effect.subtype ?? 'Elf';
          const article = /^[AEIOU]/u.test(sub) ? 'an' : 'a';
          const desc =
            effect.token !== undefined
              ? renderTokenDesc(effect.token, effect.tokenCount ?? 2)
              : 'two 1/1 green Elf Warrior creature tokens';
          return `Return target creature card from your graveyard to the battlefield. If it's ${article} ${sub}, create ${desc}.`;
        }
        case 'permanentsIndestructibleAndPreventDamageIfCastFromExile':
          return 'Permanents you control gain indestructible until end of turn. If this spell was cast from exile, prevent all damage that would be dealt to you this turn.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetCardInYourGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnDiscardedOrMilledCardToHand'),
    }),
    render: () =>
      "Choose up to one target card in a graveyard that was discarded or put there from a library this turn. Put that card into its owner's hand.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('krarkFlipReturnOrCopyTriggeringSpell'),
    }),
    render: () =>
      "Flip a coin. If you lose the flip, return that spell to its owner's hand. If you win the flip, copy that spell, and you may choose new targets for the copy.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnPermanentFromGraveyardCopyIfCastFromGraveyard'),
      target: TargetSpecSchema,
      maxManaValue: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Return target permanent card with mana value ${String(effect.maxManaValue)} or less from your graveyard to the battlefield. If this spell was cast from a graveyard, you may copy this spell and may choose a new target for the copy.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('scryThenRevealTopLandToBattlefieldOrDraw'),
      scryCount: z.int().min(1).max(4),
    }),
    render: (effect) =>
      `Scry ${String(effect.scryCount)}, then reveal the top card of your library. If it's a land card, put it onto the battlefield tapped. Otherwise, draw a card.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnOpponentsCreaturesLessToughnessThanExploited'),
    }),
    render: () =>
      "Return to their owners' hands all creatures your opponents control with toughness less than the exploited creature's toughness.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileAllFlashbackFromTargetGraveyard'),
      target: TargetSpecSchema,
    }),
    render: () => 'Target player exiles all cards with flashback from their graveyard.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createTokensWithNonHandBonusCounters'),
      token: TokenSpecSchema,
      count: z.int().min(1).max(4),
      conditionMode: z.enum(['castFromGraveyard', 'notCastFromHand']),
      bonusCounters: z.int().min(1).max(4),
      bonusTarget: z.enum(['thatToken', 'subtypeYouControl']),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    }),
    render: (effect) => {
      const desc = renderTokenDesc(effect.token, effect.count);
      const cond =
        effect.conditionMode === 'notCastFromHand'
          ? 'Then if this spell was cast from anywhere other than your hand'
          : 'Then if this spell was cast from a graveyard';
      const counters =
        effect.bonusCounters === 1 ? 'a +1/+1 counter' : `${numberWord(effect.bonusCounters)} +1/+1 counters`;
      const recipient =
        effect.bonusTarget === 'thatToken' ? 'that token' : `each ${effect.subtype ?? 'Spirit'} you control`;
      return `Create ${desc}. ${cond}, put ${counters} on ${recipient}.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('grantTeamLifelinkIndestructibleProtectionFromEachColor'),
    }),
    render: () =>
      'Creatures you control gain lifelink, indestructible, and protection from each color until end of turn.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('blinkNonlegendaryWithControllerBranch'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "Exile target nonlegendary creature, then return it to the battlefield under its owner's control. If it entered under your control, put a +1/+1 counter on it. Otherwise, tap it.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'blink' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyCreaturesWithManaValueEqualToSourceCounters'),
      counter: CounterKindSchema,
      sourceNoun: z.enum(['enchantment', 'artifact', 'creature', 'permanent']),
      cantBeRegenerated: z.literal(true).optional(),
    }),
    render: (effect) => {
      const tail = effect.cantBeRegenerated === true ? " They can't be regenerated." : '';
      return `${capitalize('destroy')} each creature with mana value equal to the number of ${counterName(effect.counter)} counters on this ${effect.sourceNoun}.${tail}`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
] as const;
