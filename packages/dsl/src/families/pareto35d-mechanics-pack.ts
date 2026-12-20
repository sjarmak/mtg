/**
 * Pareto 35D mechanics-pack DSL effect family:
 * - `addActivatedMana`: CR 605 non-tap-cost activated mana production (fixed mana
 *   bundles or any-color mana) executed through the full `activateAbility` seam so
 *   `tapMatching`, `sacrificeSelf`, `discard`, `exileSelfFromHand`,
 *   `exileSelfFromGraveyard`, `removeCounter`, `payLife`, `returnSelfToHand`, and
 *   multi-ability mana artifacts (Ramos cycle, Attendant cycle, Heritage Druid,
 *   Seton, Simian/Elvish Spirit Guide, Jack-o'-Lantern, Overeager Apprentice, etc.)
 *   all work cleanly without overloading the minimal `(oid, color)` mana action.
 * - `backupTargetCreature`: CR 702.165 Backup N ETB effect — puts N +1/+1 counters
 *   on target creature, and if it's another creature, grants this creature's backup
 *   keywords and abilities until end of turn.
 * - `kickedDualEntryBonus`: CR 702.33 dual-kicker (`Kicker {A} and/or {B}`) branch
 *   entry bonus for Volver-style creatures (counters + keyword/ability granted when
 *   cast with the first or second kicker branch).
 */
import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import { GRANTABLE_KEYWORD_PRINT_NAMES, GrantableKeywordSchema } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

export const ActivatedManaBundleSchema = z.strictObject({
  W: z.int().min(0).max(5).optional(),
  U: z.int().min(0).max(5).optional(),
  B: z.int().min(0).max(5).optional(),
  R: z.int().min(0).max(5).optional(),
  G: z.int().min(0).max(5).optional(),
  C: z.int().min(0).max(5).optional(),
});

export type ActivatedManaBundle = z.infer<typeof ActivatedManaBundleSchema>;

export function formatActivatedManaBundle(bundle: ActivatedManaBundle): string {
  const order = ['C', 'W', 'U', 'B', 'R', 'G'] as const;
  let out = '';
  for (const sym of order) {
    const count = bundle[sym] ?? 0;
    for (let i = 0; i < count; i += 1) {
      out += `{${sym}}`;
    }
  }
  return out;
}

export function activatedManaBundleTotal(bundle: ActivatedManaBundle): number {
  return (
    (bundle.W ?? 0) + (bundle.U ?? 0) + (bundle.B ?? 0) + (bundle.R ?? 0) + (bundle.G ?? 0) + (bundle.C ?? 0)
  );
}

export const pareto35dMechanicsPackFamily = [
  // 1. CR 605 non-tap-cost activated mana production
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('addActivatedMana'),
      fixed: ActivatedManaBundleSchema.optional(),
      anyColor: z.int().min(1).max(5).optional(),
      printedColorlessReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      if (effect.anyColor !== undefined) {
        return effect.anyColor === 1
          ? 'Add one mana of any color.'
          : `Add ${numberWord(effect.anyColor)} mana of any one color.`;
      }
      const pips = effect.fixed !== undefined ? formatActivatedManaBundle(effect.fixed) : '{C}';
      const reminder = effect.printedColorlessReminder === true ? ' ({C} represents colorless mana.)' : '';
      return `Add ${pips}.${reminder}`;
    },
    rules: {
      generatableTargets: [],
      checkParams: (effect, path) => {
        const hasFixed = effect.fixed !== undefined && activatedManaBundleTotal(effect.fixed) > 0;
        const hasAny = effect.anyColor !== undefined;
        if (hasFixed === hasAny) {
          return [
            {
              code: 'EFFECT_PARAM_OUT_OF_RANGE',
              path,
              message: 'addActivatedMana must specify either a non-empty fixed bundle or anyColor',
            },
          ];
        }
        return [];
      },
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 2. CR 702.165 Backup N
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('backupTargetCreature'),
      amount: z.int().min(1).max(10),
      target: TargetSpecSchema,
      grantedKeywords: z.array(GrantableKeywordSchema).min(1).max(6).optional(),
      grantedCantBeBlockedByPowerMax: z.int().min(1).max(10).optional(),
      grantedAssignsCombatDamageByToughness: z.literal(true).optional(),
      grantedAbilityCount: z.int().min(1).max(4).optional(),
      pluralAbilities: z.literal(true).optional(),
      printedReminder: z.literal(true).optional(),
      printedReminderEbt: z.literal(true).optional(),
    }),
    render: (effect) => {
      if (effect.printedReminder !== true) {
        return `Backup ${String(effect.amount)}`;
      }
      const counterPhrase =
        effect.amount === 1 ? 'a +1/+1 counter' : `${numberWord(effect.amount)} +1/+1 counters`;
      const entersPhrase = effect.printedReminderEbt === true ? 'enters the battlefield' : 'enters';
      const abilityWord = effect.pluralAbilities === true ? 'abilities' : 'ability';
      return `Backup ${String(effect.amount)} (When this creature ${entersPhrase}, put ${counterPhrase} on target creature. If that's another creature, it gains the following ${abilityWord} until end of turn.)`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
  }),

  // 3. CR 702.33 Dual-kicker branch entry bonus (Volver cycle)
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('kickedDualEntryBonus'),
      branch: z.enum(['first', 'second']),
      counters: z.int().min(1).max(10),
      keyword: GrantableKeywordSchema.optional(),
      regeneratePayLife: z.int().min(1).max(10).optional(),
      damageLifelink: z.literal(true).optional(),
      costText: z.string().min(1).max(20),
    }),
    render: (effect) => {
      const counterPhrase =
        effect.counters === 1 ? 'a +1/+1 counter' : `${numberWord(effect.counters)} +1/+1 counters`;
      const grantPhrase =
        effect.keyword !== undefined
          ? GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword]
          : effect.regeneratePayLife !== undefined
            ? `"Pay ${String(effect.regeneratePayLife)} life: Regenerate this creature."`
            : effect.damageLifelink === true
              ? '"Whenever this creature deals damage, you gain that much life."'
              : '';
      return `If this creature was kicked with its ${effect.costText} kicker, it enters with ${counterPhrase} on it and with ${grantPhrase}.`;
    },
    rules: {
      generatableTargets: [],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
