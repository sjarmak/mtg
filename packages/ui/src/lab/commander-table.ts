import { CardSchema } from '@mtg/dsl';
import { z } from 'zod';

const Deck = z.object({
  id: z.string(),
  name: z.string(),
  commander: CardSchema,
  alternativeCommanders: z.array(CardSchema),
  cards: z.array(CardSchema),
});

export const CommanderDecks = z.array(Deck).min(2);

export const CommanderTableSchema = z.object({
  setCode: z.string().min(1),
  decks: CommanderDecks,
  art: z.record(z.string(), z.string()).optional(),
  backArt: z.record(z.string(), z.string()).optional(),
});

export interface CommanderTable {
  readonly setCode: string;
  readonly decks: z.infer<typeof CommanderDecks>;
  readonly art?: Readonly<Record<string, string>>;
  readonly backArt?: Readonly<Record<string, string>>;
}

const CARL_NAME_PATTERN = /\bcarl\b/i;
const PRINCESS_DONUT_PATTERN = /princess\s+donut/i;

function deckContainsDccLead(deck: z.infer<typeof Deck>): boolean {
  const names = [deck.name, deck.commander.name, ...deck.alternativeCommanders.map((card) => card.name)];
  return names.some((name) => CARL_NAME_PATTERN.test(name) || PRINCESS_DONUT_PATTERN.test(name));
}

/** Derives a human-readable Commander table name from table metadata. */
export function commanderTableName(
  table: Pick<CommanderTable, 'setCode' | 'decks'> | null | undefined,
): string {
  if (table === null || table === undefined) return 'Commander Table';
  const code = table.setCode.trim().toUpperCase();
  if (code === 'DCC' || table.decks.some(deckContainsDccLead)) return 'Dungeon Crawler Carl';
  if (code === 'XMP') return 'the flagship set';
  return table.setCode.trim() || 'Commander Table';
}

export function seatedCommander(deck: z.infer<typeof Deck>, commanderId: string | null) {
  const commander =
    [deck.commander, ...deck.alternativeCommanders].find((card) => card.id === commanderId) ?? deck.commander;
  return { name: deck.name, commander, cards: deck.cards };
}
