import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import { COLOR_WORDS, ColorSchema } from '../vocabulary';
import { defineEffectKind } from './family';

function formatColorList(colors: readonly z.infer<typeof ColorSchema>[]): string {
  const words = colors.map((c) => COLOR_WORDS[c]);
  if (words.length === 1) return words[0]!;
  return words.join(' and ');
}

export const tokenCopyFamily = [
  defineEffectKind({
    /**
     * CR 707.2 / 707.9 / 702.128 / 702.129: create one or more token copies of
     * a targeted creature (when `source` is omitted) or a creature card (either
     * this card exiled as part of Embalm/Eternalize, or one or X creature cards
     * exiled from a graveyard), with optional copy-layer overrides (color,
     * subtypes, P/T, no mana cost, haste until end of turn).
     */
    schema: z.strictObject({
      kind: z.literal('createTokenCopy'),
      source: z
        .enum(['self', 'exileTargetFromGraveyard', 'exileFromYourGraveyard', 'exileXFromYourGraveyard'])
        .optional(),
      target: TargetSpecSchema,
      count: z.int().min(1).max(20).optional(),
      colors: z.array(ColorSchema).min(1).optional(),
      addSubtypes: z.array(z.string().min(1)).min(1).optional(),
      power: z.int().min(0).max(20).optional(),
      toughness: z.int().min(0).max(20).optional(),
      removeManaCost: z.literal(true).optional(),
      hasteUntilEndOfTurn: z.literal(true).optional(),
      grantHaste: z.literal(true).optional(),
      delayedDeparture: z.enum(['sacrificeAtNextEndStep', 'exileAtNextEndStep']).optional(),
      notLegendary: z.literal(true).optional(),
      fromPaidExile: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      if (effect.fromPaidExile === true) {
        return "Create a token that's a copy of that card.";
      }
      if (effect.source === undefined) {
        const count = effect.count ?? 1;
        const base =
          count === 1
            ? `Create a token that's a copy of ${ctx.who(effect.target)}`
            : `Create ${numberWord(count)} tokens that are copies of ${ctx.who(effect.target)}`;
        const exceptions: string[] = [];
        if (effect.notLegendary === true) exceptions.push("it isn't legendary");
        if (effect.grantHaste === true) exceptions.push('it has haste');
        const exceptPart = exceptions.length > 0 ? `, except ${exceptions.join(' and ')}` : '';
        const departure =
          effect.delayedDeparture === 'sacrificeAtNextEndStep'
            ? count === 1
              ? ' Sacrifice it at the beginning of the next end step.'
              : ' Sacrifice them at the beginning of the next end step.'
            : effect.delayedDeparture === 'exileAtNextEndStep'
              ? count === 1
                ? ' Exile it at the beginning of the next end step.'
                : ' Exile them at the beginning of the next end step.'
              : '';
        return `${base}${exceptPart}.${departure}`;
      }
      const traits: string[] = [];
      if (effect.power !== undefined && effect.toughness !== undefined) {
        traits.push(`${String(effect.power)}/${String(effect.toughness)}`);
      }
      if (effect.colors !== undefined) traits.push(formatColorList(effect.colors));
      if (effect.addSubtypes !== undefined) traits.push(effect.addSubtypes.join(' '));
      const exceptClause =
        traits.length === 0
          ? ''
          : `, except it's a ${traits.join(' ')}${effect.removeManaCost === true ? ' with no mana cost' : ''}`;
      const haste = effect.hasteUntilEndOfTurn === true ? ' It gains haste until end of turn.' : '';
      switch (effect.source) {
        case 'self':
          return `Create a token that's a copy of it${exceptClause}.${haste}`;
        case 'exileTargetFromGraveyard':
          return `Exile target creature card from a graveyard. Create a token that's a copy of it${exceptClause}.${haste}`;
        case 'exileFromYourGraveyard':
          return `You may exile a creature card from your graveyard. If you do, create a token that's a copy of that card${exceptClause}.${haste}`;
        case 'exileXFromYourGraveyard':
          return `Exile X target creature cards from your graveyard. For each card exiled this way, create a token that's a copy of that card${exceptClause}.${haste}`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'noTarget',
        'targetCreature',
        'targetCreatureYouControl',
        'targetPermanentYouControl',
        'targetCardInAGraveyard',
        'targetCardInYourGraveyard',
      ],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'copyNext' },
    listings: { targetCount: true },
  }),
  defineEffectKind({
    /**
     * CR 707.2: this permanent becomes a copy of target artifact, creature,
     * enchantment, or land until end of turn (e.g. Mirage Mirror, Tilonalli's Skinshifter).
     */
    schema: z.strictObject({
      kind: z.literal('becomeCopyOfTargetUntilEndOfTurn'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => {
      if (effect.target.kind === 'targetCreature' && effect.target.excludeSource === true) {
        return 'It becomes a copy of another target nonlegendary attacking creature until end of turn.';
      }
      const noun =
        ctx.sourceKind === 'artifact'
          ? 'This artifact'
          : ctx.sourceKind === 'creature'
            ? 'This creature'
            : ctx.cardName;
      return `${noun} becomes a copy of ${ctx.who(effect.target)} until end of turn.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetPermanent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
