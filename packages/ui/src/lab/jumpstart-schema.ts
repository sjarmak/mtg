/**
 * Zod schemas for curated Jumpstart Two-Pack Mashup half-decks and bundle assets.
 */
import { CardSchema, ColorSchema } from '@mtg/dsl';
import { z } from 'zod';

export const JUMPSTART_PACK_CARD_COUNT = 20;
export const JUMPSTART_DECK_CARD_COUNT = 40;

export const JumpstartSlotSchema = z.strictObject({
  name: z.string().min(1),
  count: z.number().int().positive(),
  category: z.enum(['Creature', 'Instant', 'Sorcery', 'Enchantment', 'Artifact', 'Land']),
});
export type JumpstartSlot = Readonly<z.infer<typeof JumpstartSlotSchema>>;

export const JumpstartPackSchema = z
  .strictObject({
    id: z.string().min(1),
    name: z.string().min(1),
    subtitle: z.string().min(1),
    blurb: z.string().min(1),
    colors: z.array(ColorSchema).readonly(),
    style: z.enum(['Aggro', 'Control', 'Midrange', 'Ramp']),
    keyCards: z.array(z.string().min(1)).min(1).readonly(),
    slots: z.array(JumpstartSlotSchema).min(1).readonly(),
    cardIds: z.array(z.string().min(1)).length(JUMPSTART_PACK_CARD_COUNT).readonly(),
  })
  .superRefine((pack, ctx) => {
    const slotTotal = pack.slots.reduce((sum, slot) => sum + slot.count, 0);
    if (slotTotal !== JUMPSTART_PACK_CARD_COUNT) {
      ctx.addIssue({
        code: 'custom',
        message: `Jumpstart pack "${pack.id}" slots must sum to ${String(JUMPSTART_PACK_CARD_COUNT)}, got ${String(slotTotal)}`,
      });
    }
  });
export type JumpstartPack = Readonly<z.infer<typeof JumpstartPackSchema>>;

export const JumpstartBundleSchema = z
  .strictObject({
    version: z.literal(1),
    contentCode: z.string().regex(/^jumpstart-[a-f0-9]{64}$/),
    packs: z.array(JumpstartPackSchema).min(10).readonly(),
    cards: z.array(CardSchema).min(1).readonly(),
    art: z.record(z.string(), z.string().min(1)),
    backArt: z.record(z.string(), z.string().min(1)).optional(),
  })
  .superRefine((bundle, ctx) => {
    const cardIds = new Set(bundle.cards.map((card) => card.id));
    const packIds = new Set<string>();
    for (const pack of bundle.packs) {
      if (packIds.has(pack.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `Duplicate Jumpstart pack id "${pack.id}"`,
        });
      }
      packIds.add(pack.id);
      for (const cardId of pack.cardIds) {
        if (!cardIds.has(cardId)) {
          ctx.addIssue({
            code: 'custom',
            message: `Jumpstart pack "${pack.id}" references missing card "${cardId}"`,
          });
        }
        if (bundle.art[cardId] === undefined) {
          ctx.addIssue({
            code: 'custom',
            message: `Jumpstart card "${cardId}" is missing art`,
          });
        }
      }
    }
  });
export type JumpstartBundle = Readonly<z.infer<typeof JumpstartBundleSchema>>;
