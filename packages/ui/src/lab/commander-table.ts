import { CardSchema } from '@mtg/dsl';
import { z } from 'zod';

const Deck = z.object({
  id: z.string(),
  name: z.string(),
  commander: CardSchema,
  alternativeCommanders: z.array(CardSchema),
  cards: z.array(CardSchema),
});

export const CommanderDecks = z.tuple([Deck, Deck]);

export interface CommanderTable {
  readonly setCode: string;
  readonly decks: z.infer<typeof CommanderDecks>;
}

export function seatedCommander(deck: z.infer<typeof Deck>, commanderId: string | null) {
  const commander =
    [deck.commander, ...deck.alternativeCommanders].find((card) => card.id === commanderId) ?? deck.commander;
  return { name: deck.name, commander, cards: deck.cards };
}
