import { z } from 'zod';
import { SharedFilterSchema } from './targets';

const ControllerSchema = z.enum(['you', 'opponent']);
const SubjectSchema = z.strictObject({
  controller: ControllerSchema.optional(),
  other: z.literal(true).optional(),
  self: z.literal(true).optional(),
  filter: SharedFilterSchema,
});

export const StructuredTriggerSchema = z
  .discriminatedUnion('kind', [
    z.strictObject({
      kind: z.enum(['enters', 'dies', 'leaves', 'casts', 'attacks', 'blocks', 'becomesBlocked', 'taps']),
      subject: SubjectSchema,
    }),
    z.strictObject({
      kind: z.literal('phase'),
      step: z.enum(['upkeep', 'draw', 'beginCombat', 'end']),
      controller: ControllerSchema.optional(),
    }),
    z.strictObject({ kind: z.literal('attackersDeclared'), controller: ControllerSchema }),
    z.strictObject({
      kind: z.literal('combatDamageToPlayer'),
      subject: SubjectSchema,
      recipient: z.literal('opponent').optional(),
    }),
    z.strictObject({
      kind: z.literal('damageReceived'),
      combatOnly: z.literal(true).optional(),
    }),
  ])
  .superRefine((event, ctx) => {
    if (!('subject' in event)) return;
    const { filter, self, other, controller } = event.subject;
    // Only admit words that the renderer, kernel and Forge selector all preserve.
    if (
      (self &&
        (other || controller !== undefined || Object.keys(filter).length > 0 || event.kind === 'casts')) ||
      (filter.orSelf && (!other || event.kind === 'casts' || Object.keys(filter).length === 1)) ||
      filter.subtypes?.some((subtype) => !/^[A-Za-z][A-Za-z0-9-]*$/.test(subtype)) ||
      filter.allCardTypes !== undefined ||
      filter.combat !== undefined ||
      filter.dealtDamageThisTurn !== undefined ||
      (event.kind === 'casts' &&
        (filter.cardTypes?.includes('land') ||
          filter.excludeCardTypes?.includes('land') ||
          filter.keywords !== undefined ||
          filter.excludeKeywords !== undefined)) ||
      (event.kind !== 'casts' &&
        (filter.cardTypes?.some((kind) => kind === 'instant' || kind === 'sorcery') ||
          filter.excludeCardTypes?.some((kind) => kind === 'instant' || kind === 'sorcery')))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['subject', 'filter'],
        message: 'Unsupported filter for this trigger event',
      });
    }
  });

export type StructuredTrigger = z.infer<typeof StructuredTriggerSchema>;
