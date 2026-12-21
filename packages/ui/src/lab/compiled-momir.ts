import { cardManaValue, CardSchema, parseCard, type CreatureCard, type SetRef } from '@mtg/dsl';
import { z } from 'zod';

export type MomirVariant = 'momir' | 'mojho' | 'mojhosto';

export const COMPILED_MOMIR_STEM = 'compiled-momir';
export const COMPILED_MOMIR_FILE = 'compiled-momir.json';
export const MOMIR_AVATAR_ART_URL =
  'https://cards.scryfall.io/art_crop/front/f/5/f5ed5ad3-b970-4720-b23b-308a25f42887.jpg?1783944957';
export const JHOIRA_AVATAR_ART_URL =
  'https://cards.scryfall.io/art_crop/front/c/d/cd1c87eb-4974-4160-91bd-681e0a75a98e.jpg?1783944955';
export const STONEHEWER_AVATAR_ART_URL =
  'https://cards.scryfall.io/art_crop/front/d/5/d5cdf535-56fb-4f92-abf0-237aa6e081b0.jpg?1783944949';
export const DRYAD_ARBOR_ART_URL =
  'https://cards.scryfall.io/art_crop/front/e/3/e3ddbebf-72cd-4d1b-ba0d-d94934654ab7.jpg?1783909577';

/**
 * Hand-built Land Creature shell for Dryad Arbor (CR 305.9, MV 0, green color
 * indicator, Forest Dryad). Dryad Arbor is in the Global Momir pool but in no
 * printed catalog, so it enters the MV 0 bucket outside the catalog compiler.
 */
export function dryadArborCard(
  id = 'momir-dryad-arbor',
  set: SetRef = { code: 'FUT', collectorNumber: 174 },
): CreatureCard {
  return parseCard({
    id,
    name: 'Dryad Arbor',
    rarity: 'rare',
    set,
    kind: 'creature',
    land: true,
    colors: ['G'],
    manaCost: {},
    supertypes: [],
    subtypes: ['Forest', 'Dryad'],
    keywords: [],
    effects: [],
    abilities: [],
    costReduction: null,
    power: 1,
    toughness: 1,
  }) as CreatureCard;
}

export const CompiledMomirSchema = z
  .object({
    version: z.literal(1),
    contentCode: z.string().regex(/^momir-[a-f0-9]{64}$/),
    creatures: z.number().int().positive(),
    cards: z.array(CardSchema).min(1),
    jhoiraCards: z.array(CardSchema).optional(),
    stonehewerCards: z.array(CardSchema).optional(),
    art: z.record(z.string(), z.string().min(1)).optional(),
    backArt: z.record(z.string(), z.string().min(1)).optional(),
  })
  .refine(
    ({ cards, creatures }) => cards.length <= creatures && cards.every((card) => card.kind === 'creature'),
    'Expected compiled creatures no more numerous than the creatures in the catalogs',
  )
  .refine(
    ({ jhoiraCards }) =>
      jhoiraCards === undefined ||
      jhoiraCards.every((card) => card.kind === 'instant' || card.kind === 'sorcery'),
    'Expected Jhoira pool to contain only instants and sorceries',
  )
  .refine(
    ({ stonehewerCards }) =>
      stonehewerCards === undefined ||
      stonehewerCards.every((card) => card.kind === 'artifact' && card.subtypes.includes('Equipment')),
    'Expected Stonehewer pool to contain only Equipment artifacts',
  );

export type CompiledMomir = z.infer<typeof CompiledMomirSchema>;

export function compiledMomirName(pool: Pick<CompiledMomir, 'cards'>): string {
  const count = (n: number): string => n.toLocaleString('en-US');
  return `Momir (${count(pool.cards.length)} creatures)`;
}

export function emptyManaValues(cards: readonly Parameters<typeof cardManaValue>[0][]): readonly number[] {
  const present = new Set(cards.map((card) => cardManaValue(card)));
  const highest = Math.max(...present);
  return Array.from({ length: highest + 1 }, (_, value) => value).filter((value) => !present.has(value));
}

export function compiledMomirNote(cards: readonly Parameters<typeof cardManaValue>[0][]): string | null {
  const empty = emptyManaValues(cards);
  if (empty.length === 0) return null;
  return `No compiled creature has mana value ${empty.join(', ')}. Activating Momir there makes no token, as when no creature has that mana value.`;
}
