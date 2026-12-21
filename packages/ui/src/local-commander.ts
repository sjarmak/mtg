import { createElement } from 'react';
import { strongBot } from '@mtg/sim/strong';
import { artResolver, readArtManifest } from './lab/art-manifest';
import {
  CommanderDecks,
  CommanderTableSchema,
  commanderTableName,
  seatedCommander,
} from './lab/commander-table';
import { mount } from './mount';
import { LiveGame } from './routes/play/LiveGame';
import { GlobalStyles } from './styles/index';
import { ROUTE_SCOPE_ATTRIBUTE, SUB_SCOPE_ATTRIBUTE } from './styles/tokens';

try {
  const location = (globalThis as { readonly location?: { readonly search: string } }).location;
  const query = new URLSearchParams(location?.search);
  const response = await fetch('/commander-table.json');
  if (!response.ok) throw new Error(`Table request failed (${String(response.status)})`);
  const rawTable: unknown = await response.json();
  const parsedTable = CommanderTableSchema.safeParse(rawTable);
  const decks = parsedTable.success ? parsedTable.data.decks : CommanderDecks.parse(rawTable);
  const tableName = commanderTableName(parsedTable.success ? parsedTable.data : { setCode: '', decks });
  const [first, second] = decks;
  if (first === undefined || second === undefined) {
    throw new Error('Commander table requires at least two decks');
  }
  const artResponse = await fetch('/commander-art.json');
  const art =
    artResponse.ok && artResponse.headers.get('content-type')?.includes('application/json')
      ? readArtManifest(await artResponse.json(), '/commander-art.json')
      : null;
  if (art !== null && !art.ok) console.warn(art.message);
  const chosen = query.get('deck') ?? first.id;
  if (chosen !== first.id && chosen !== second.id) throw new Error(`Unknown deck: ${chosen}`);
  const [mine, theirs] = chosen === first.id ? [first, second] : [second, first];
  const you = seatedCommander(mine, query.get('commander'));
  const opponent = seatedCommander(theirs, null);
  const links = createElement(
    'nav',
    { className: 'mtg-playhead', 'aria-label': 'Choose your commander' },
    createElement('strong', { className: 'mtg-playhead__name' }, tableName),
    createElement('span', { className: 'mtg-playhead__kind' }, 'Rule 0 · vs. bot'),
    ...[first, second].flatMap((deck) =>
      [deck.commander, ...deck.alternativeCommanders].map((commander) =>
        createElement(
          'a',
          {
            key: commander.id,
            href:
              commander === deck.commander
                ? `?deck=${deck.id}`
                : `?deck=${deck.id}&commander=${encodeURIComponent(commander.id)}`,
            'aria-current': deck.id === chosen && commander.id === you.commander.id ? 'page' : undefined,
          },
          commander.name,
        ),
      ),
    ),
  );
  mount(
    'root',
    createElement(
      'div',
      {
        className: 'mtg-shell',
        [ROUTE_SCOPE_ATTRIBUTE]: 'play',
        [SUB_SCOPE_ATTRIBUTE]: 'decks',
      },
      createElement(GlobalStyles),
      createElement(
        'main',
        { className: 'mtg-shell__main' },
        createElement(
          'div',
          { className: 'mtg-play-route' },
          links,
          createElement(LiveGame, {
            artFor: art?.ok === true ? artResolver(art.manifest) : null,
            report: null,
            config: {
              setup: { seed: query.get('seed') ?? 'local-commander', decks: [you, opponent] },
              seats: [
                { kind: 'human', name: 'You' },
                {
                  kind: 'bot',
                  agent: strongBot(opponent.name, {
                    ownDeck: [...opponent.cards, opponent.commander],
                    opponentPool: [...you.cards, you.commander],
                  }),
                },
              ],
              names: ['You', opponent.name],
              viewer: 0,
              botPolicy: 'strong',
              botThinks: true,
            },
          }),
        ),
      ),
    ),
  );
} catch (cause: unknown) {
  mount(
    'root',
    createElement('p', { role: 'alert' }, cause instanceof Error ? cause.message : String(cause)),
  );
}
