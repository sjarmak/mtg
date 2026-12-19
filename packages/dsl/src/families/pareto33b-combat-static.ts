/**
 * Pareto 33B general CR-faithful combat, static, and replacement effect family:
 * - Zero-field combat/keyword/replacement effects (automatically compacted via
 *   `ZeroFieldFamilyEffectKind`):
 *   - `untapAndRemoveSelfFromCombat` (CR 506.4 — Gustcloak)
 *   - `preventAllDamageByCreaturesThisTurn` (CR 615 — Ethereal Haze / Chant of Vitu-Ghazi)
 *   - `meleeAttackBonus` (CR 702.121 — Melee)
 *   - `dethroneCounter` (CR 702.105 — Dethrone)
 *   - `ingestExileTop` (CR 702.115 — Ingest)
 *   - `fadingUpkeep` (CR 702.32 — Fading upkeep counter removal / sacrifice)
 * - Target-only combat/replacement effects (automatically compacted via
 *   `TargetOnlyFamilyEffectKind`):
 *   - `preventCombatDamageByTargetCreature` (CR 615 — Fend Off / Falling Timber / Subdue)
 *   - `targetCreatureCantAttackThisTurn` (CR 508.1c — Martyred Rusalka / Change of Heart)
 *   - `modularMoveCounters` (CR 702.43 — Modular death counter transfer)
 * - Parameterized general combat & damage effects:
 *   - `bolster` (CR 701.32 — Bolster N)
 *   - `support` (CR 701.35 — Support N)
 *   - `biteDamage` (CR 120.3 — One-way power damage, standalone or referent, optional trample excess)
 *   - `pumpSelfPerBlockingCreature` (CR 702.23 Rampage N & per-blocker pump triggers)
 *   - `dealDamageToEachCreatureAndPlaneswalker` (CR 120.3 — Storm's Wrath / Underworld Fires)
 *   - `dealDamageToEachCreatureAndPlayer` (CR 120.3 — Sulfurous Blast / Psychotic Haze)
 */
import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { formatPtDelta, numberWord } from '../text-util';
import { defineEffectKind } from './family';

const noParams = () => [];

export const pareto33bCombatStaticFamily = [
  // 1. CR 506.4: Gustcloak ("you may untap it and remove it from combat.")
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('untapAndRemoveSelfFromCombat'),
    }),
    render: () => 'Untap it and remove it from combat.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 2. CR 615: Prevent all damage that would be dealt by creatures this turn.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('preventAllDamageByCreaturesThisTurn'),
    }),
    render: () => 'Prevent all damage that would be dealt by creatures this turn.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 3. CR 702.121: Melee attack trigger.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('meleeAttackBonus'),
    }),
    render: () => 'It gets +1/+1 until end of turn for each opponent you attacked this combat.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 4. CR 702.105: Dethrone attack trigger.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dethroneCounter'),
    }),
    render: () =>
      'If this creature is attacking the player with the most life or tied for most life, put a +1/+1 counter on it.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 5. CR 702.115: Ingest combat damage trigger.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('ingestExileTop'),
    }),
    render: () => 'That player exiles the top card of their library.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 6. CR 702.32: Fading upkeep trigger.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('fadingUpkeep'),
    }),
    render: () => "Remove a fade counter from this permanent. If you can't, sacrifice it.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 7. CR 615: Prevent all combat damage target creature would deal this turn.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('preventCombatDamageByTargetCreature'),
      target: TargetSpecSchema,
    }),
    render: (_effect, ctx) =>
      `Prevent all combat damage ${_effect.target.kind === 'targetCreature' ? 'target creature' : ctx.who(_effect.target)} would deal this turn.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetCreatureOpponentControls'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'preventDamage' },
  }),

  // 8. CR 508.1c: Target creature can't attack this turn.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('targetCreatureCantAttackThisTurn'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `${ctx.who(effect.target).replace(/^[a-z]/u, (c) => c.toUpperCase())} can't attack this turn.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'targetCreature',
        'targetCreatureOpponentControls',
        'targetCreatureYouDontControl',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'preventDamage' },
  }),

  // 9. CR 702.43: Modular death trigger ("put its +1/+1 counters on target artifact creature").
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('modularMoveCounters'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => `Put this creature's +1/+1 counters on ${ctx.who(effect.target)}.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 10. CR 701.32: Bolster N.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('bolster'),
      amount: z.int().min(1).max(20),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const base = `Bolster ${String(effect.amount)}.`;
      if (effect.printedReminder !== true) return base;
      const counters =
        effect.amount === 1 ? 'a +1/+1 counter' : `${numberWord(effect.amount)} +1/+1 counters`;
      return `${base} (Choose a creature with the least toughness among creatures you control and put ${counters} on it.)`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 11. CR 701.35: Support N.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('support'),
      amount: z.int().min(1).max(10),
      target: TargetSpecSchema,
      excludeSource: z.literal(true).optional(),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const base = `Support ${String(effect.amount)}.`;
      if (effect.printedReminder !== true) return base;
      const other = effect.excludeSource === true ? 'other ' : '';
      const countText =
        effect.amount === 1
          ? `up to one ${other}target creature`
          : `each of up to ${numberWord(effect.amount)} ${other}target creatures`;
      return `${base} (Put a +1/+1 counter on ${countText}.)`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 12. CR 120.3: Bite / punch (one-way power damage from a controlled creature to a target).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('biteDamage'),
      fighter: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('targetCreatureYouControl') }),
        z.strictObject({ kind: z.literal('thatCreature') }),
      ]),
      target: TargetSpecSchema,
      trampleExcessToController: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const subject = effect.fighter.kind === 'thatCreature' ? 'It' : 'Target creature you control';
      const verb = effect.fighter.kind === 'thatCreature' ? 'deals' : 'deals';
      const base = `${subject} ${verb} damage equal to its power to ${ctx.who(effect.target)}.`;
      return effect.trampleExcessToController === true
        ? `${base} If the creature you control has trample, excess damage is dealt to that creature's controller instead.`
        : base;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'targetCreature',
        'targetCreatureYouDontControl',
        'targetCreatureOpponentControls',
        'targetPermanent',
        'targetPermanentYouDontControl',
        'targetPermanentOpponentControls',
        'anyTarget',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 13. CR 702.23 (Rampage N) & per-blocker pump triggers ("It gets +P/+T until end of turn for each creature blocking it [beyond the first].").
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pumpSelfPerBlockingCreature'),
      power: z.int().min(1).max(10),
      toughness: z.int().min(0).max(10),
      beyondFirst: z.literal(true).optional(),
    }),
    render: (effect) =>
      `It gets ${formatPtDelta(effect.power, effect.toughness)} until end of turn for each creature blocking it${effect.beyondFirst === true ? ' beyond the first' : ''}.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 14. CR 120.3: Deal N damage to each creature and each planeswalker.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageToEachCreatureAndPlaneswalker'),
      amount: z.int().min(1).max(20),
      exileIfDiesThisTurn: z.literal(true).optional(),
      sourceName: z.string().min(1).max(40).optional(),
    }),
    render: (effect) => {
      const src = effect.sourceName ?? 'This spell';
      const base = `${src} deals ${String(effect.amount)} damage to each creature and each planeswalker.`;
      return effect.exileIfDiesThisTurn === true
        ? `${base} If a creature or planeswalker dealt damage this way would die this turn, exile it instead.`
        : base;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 15. CR 120.3: Deal N damage to each creature and each player (optional main-phase enhanced amount).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageToEachCreatureAndPlayer'),
      amount: z.int().min(1).max(20),
      mainPhaseAmount: z.int().min(1).max(20).optional(),
      sourceName: z.string().min(1).max(40).optional(),
    }),
    render: (effect) => {
      const src = effect.sourceName ?? 'This spell';
      const base = `${src} deals ${String(effect.amount)} damage to each creature and each player.`;
      return effect.mainPhaseAmount !== undefined
        ? `${base} If you cast this spell during your main phase, ${src} deals ${String(effect.mainPhaseAmount)} damage to each creature and each player instead.`
        : base;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
] as const;
