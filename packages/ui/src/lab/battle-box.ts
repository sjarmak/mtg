import { CardSchema, type Card } from '@mtg/dsl';
import { createRng, shuffle, type DeckList } from '@mtg/kernel';
import { z } from 'zod';

export const COMPILED_BATTLE_BOX_FILE = 'compiled-battle-box.json';
export const TAPROOM_BATTLE_BOX_STEM = 'taproom-battle-box';
export const BEN_STARK_BATTLE_BOX_STEM = 'ben-stark-battle-box';

export type BattleBoxPresetId = typeof TAPROOM_BATTLE_BOX_STEM | typeof BEN_STARK_BATTLE_BOX_STEM;

export const BattleBoxPresetSchema = z
  .object({
    id: z.enum([TAPROOM_BATTLE_BOX_STEM, BEN_STARK_BATTLE_BOX_STEM]),
    name: z.string().min(1),
    subtitle: z.string().min(1),
    description: z.string().min(1),
    compiledCount: z.number().int().positive(),
    totalCount: z.number().int().positive(),
    contentCode: z.string().regex(/^battle-box-[a-f0-9]{64}$/),
    cards: z.array(CardSchema).min(20),
  })
  .refine(
    ({ cards, compiledCount, totalCount }) =>
      cards.length === compiledCount &&
      compiledCount <= totalCount &&
      cards.every((card) => card.kind !== 'land'),
    'Expected compiled nonland cards matching compiledCount <= totalCount',
  );

export type BattleBoxPreset = z.infer<typeof BattleBoxPresetSchema>;

export const CompiledBattleBoxSchema = z
  .object({
    version: z.literal(1),
    presets: z.array(BattleBoxPresetSchema).min(1),
    lands: z.array(CardSchema).length(10),
    art: z.record(z.string(), z.string().min(1)).optional(),
    backArt: z.record(z.string(), z.string().min(1)).optional(),
  })
  .refine(
    ({ lands }) => lands.every((card) => card.kind === 'land'),
    'Expected Battle Box land station to hold 10 land cards',
  );

export type CompiledBattleBox = z.infer<typeof CompiledBattleBoxSchema>;

export function battleBoxPresetChipName(
  preset: Pick<BattleBoxPreset, 'id' | 'name' | 'compiledCount' | 'totalCount'>,
): string {
  const count = (n: number): string => n.toLocaleString('en-US');
  if (preset.id === BEN_STARK_BATTLE_BOX_STEM) {
    return `${preset.name} (${count(preset.compiledCount)}/${count(preset.totalCount)})`;
  }
  return `${preset.name} (${count(preset.compiledCount)} spells)`;
}

/**
 * Splits a singleton Battle Box spell pool deterministically into two disjoint
 * spell-only libraries for a 2-player game (up to `maxLibrarySize` cards each).
 */
export function dealBattleBoxDecks(
  pool: readonly Card[],
  seed: string,
  names: readonly [string, string] = ['You', 'Opponent'],
  maxLibrarySize = 60,
): readonly [DeckList, DeckList] {
  const [shuffled] = shuffle(pool, createRng(`${seed}:battle-box-deal`));
  const perSeat = Math.min(maxLibrarySize, Math.floor(shuffled.length / 2));
  if (perSeat < 4) {
    throw new Error(`Battle Box pool needs at least 8 spells; got ${String(pool.length)}`);
  }
  return [
    { name: names[0], cards: shuffled.slice(0, perSeat) },
    { name: names[1], cards: shuffled.slice(perSeat, perSeat * 2) },
  ];
}
