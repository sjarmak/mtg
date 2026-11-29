/**
 * The Decks tab opened on a built variation, the way the Cards gallery's link
 * opens it, mounted live so a rig can press `Deck details` (issue 107).
 *
 * `DeckLibrary` rather than `WorkbenchScreen`, because the frame's head is drawn
 * by the route and the rig asks about the head as much as the pane. The deck
 * server is a stubbed `fetch`, with one variation shaped like the build the
 * issue measured: fourteen rows, a plan, four shortfalls and a two-color mana
 * base. Card names are invented.
 */
import { createElement as h } from 'react';
import { mount } from '../../src/mount';
import { DeckLibrary } from '../../src/routes/deck/DeckLibrary';
import { deckOpenParam } from '../../src/routes/deck/open';

const SHARED = ['sets', 'colors', 'archetype'];

const spells = Array.from({ length: 14 }, (_, index) => ({
  id: `row-${String(index)}`,
  name: `Lantern Squire ${String(index + 1)}`,
  count: index % 3 === 0 ? 2 : 4,
  manaCost: index % 2 === 0 ? '{W}' : '{1}{R}',
  manaValue: 1 + (index % 4),
  typeLine: 'Creature — Human Soldier',
  criteria: [...SHARED, index % 2 === 0 ? 'theme:going wide' : 'theme:cheap creatures'],
  reason: 'a cheap body that attacks on the second turn and makes the board wider',
}));

const variation = {
  version: 1,
  id: 'v1',
  name: 'boros go wide',
  builtAt: '2026-11-20T12:00:00.000Z',
  parentId: null,
  criteria: {
    prompt: 'a fast boros deck',
    sets: ['XMP'],
    colors: ['W', 'R'],
    size: 60,
    maxCopies: 4,
    themes: [],
  },
  statedCriteria: [
    { id: 'sets', kind: 'structural', statement: 'printed in XMP' },
    { id: 'colors', kind: 'structural', statement: 'color identity within {W}{R}' },
    { id: 'archetype', kind: 'semantic', statement: 'supports the boros go-wide aggro archetype' },
    { id: 'theme:going wide', kind: 'semantic', statement: 'contributes to the going wide theme' },
    { id: 'theme:cheap creatures', kind: 'semantic', statement: 'contributes to the cheap creatures theme' },
  ],
  plan:
    'Flood the board with one- and two-drops, widen it with tokens on turns three and four, and close ' +
    'the game with a team pump before the opponent can stabilize behind blockers or a sweeper.',
  spells,
  lands: [],
  basics: [
    { color: 'W', count: 12, id: 'xmp-plains' },
    { color: 'R', count: 10, id: 'xmp-mountain' },
  ],
  manaBase: {
    totalLands: 22,
    nonBasicLands: 0,
    castabilityTarget: 0.9,
    heavyCastabilityTarget: 0.8,
    colors: [
      { color: 'W', pipCount: 24, sources: 12, sourceFloor: 11, castability: 0.92, meetsTarget: true },
      { color: 'R', pipCount: 18, sources: 10, sourceFloor: 11, castability: 0.86, meetsTarget: false },
    ],
    landReason: 'a low curve wants few lands, split by the pip demand of the two colors',
    landSource: 'model',
  },
  universeSize: 140,
  shortfalls: [
    'found only 7 cards that make tokens, against the 10 the going wide theme asked for',
    'the curve has no five-drop finisher: none in the pool met the power band',
    'red is two sources short of the floor its pips ask for',
    'no removal spell met both colors and the power band, so the deck has none',
  ],
};

const json = (body: unknown): Promise<Response> =>
  Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) } as Response);

globalThis.fetch = ((input: string): Promise<Response> => {
  const url = String(input);
  if (url.endsWith('/deck-api/sets')) {
    return json({ sets: [{ code: 'XMP', name: 'the flagship set', cardCount: 371 }], builds: true });
  }
  if (url.endsWith('/deck-api/variations')) {
    return json({
      variations: [
        {
          id: 'v1',
          name: variation.name,
          builtAt: variation.builtAt,
          parentId: null,
          prompt: variation.criteria.prompt,
          sets: ['XMP'],
          totalCards: 60,
          shortfallCount: variation.shortfalls.length,
        },
      ],
      unreadable: [],
    });
  }
  if (url.includes('/deck-api/variations/')) return json(variation);
  return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) } as Response);
}) as typeof globalThis.fetch;

mount(
  'root',
  h(
    'div',
    { className: 'mtg-shell' },
    h(
      'main',
      { className: 'mtg-shell__main' },
      h(DeckLibrary, { state: { status: 'absent' }, open: deckOpenParam({ kind: 'variation', id: 'v1' }) }),
    ),
  ),
);
