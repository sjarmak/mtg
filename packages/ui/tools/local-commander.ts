import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from 'vite';
import { z } from 'zod';
import { BASIC_LANDS, CardSchema } from '@mtg/dsl';
import { createGame } from '@mtg/kernel';
import { CommanderDecks, type CommanderTable } from '../src/lab/commander-table';
import labViteConfig from '../vite.config';
import { readSetCards } from './set-file';

const TableFile = z.strictObject({
  setCode: z.string().min(1),
  setPaths: z.array(z.string().min(1)),
  cards: z.array(CardSchema),
  decks: z
    .array(
      z.strictObject({
        id: z.string().regex(/^[a-z0-9-]+$/),
        name: z.string().min(1),
        commander: z.string().min(1),
        /** Other cards that can lead this 99, such as a planeswalker printed "can be your commander". */
        alternativeCommanders: z.array(z.string().min(1)).optional(),
        cards: z.array(z.strictObject({ id: z.string().min(1), count: z.number().int().min(1).max(99) })),
      }),
    )
    .min(2),
});

export function readCommanderTable(path: string): CommanderTable {
  const table = TableFile.parse(JSON.parse(readFileSync(path, 'utf8')));
  const repo = fileURLToPath(new URL('../../../', import.meta.url));
  const pool = new Map(
    [
      ...BASIC_LANDS,
      ...table.setPaths.flatMap((file) => readSetCards(resolve(repo, file))),
      ...table.cards,
    ].map((card) => [card.id, card]),
  );
  function cardOf(id: string) {
    const card = pool.get(id);
    if (card === undefined) throw new Error(`${path}: unknown card ${id}`);
    return card;
  }
  const decks = CommanderDecks.parse(
    table.decks.map((deck) => ({
      id: deck.id,
      name: deck.name,
      commander: cardOf(deck.commander),
      alternativeCommanders: (deck.alternativeCommanders ?? []).map(cardOf),
      cards: deck.cards.flatMap(({ id, count }) => Array.from({ length: count }, () => cardOf(id))),
    })),
  );
  const seenIds = new Set<string>();
  for (const deck of decks) {
    if (seenIds.has(deck.id)) throw new Error(`${path}: expected decks with distinct IDs (${deck.id})`);
    seenIds.add(deck.id);
  }
  for (let i = 0; i < decks.length; i += 1) {
    const you = decks[i]!;
    const opponent = decks[(i + 1) % decks.length]!;
    for (const commander of [you.commander, ...you.alternativeCommanders]) {
      createGame({ seed: 'table-validation', decks: [{ ...you, commander }, opponent] });
    }
  }
  return { setCode: table.setCode, decks };
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, , path, portInput = '5321'] = process.argv;
  if (path === undefined)
    throw new Error('Usage: tsx packages/ui/tools/local-commander.ts <table.json> [port]');
  const port = z.coerce.number().int().min(1024).max(65535).parse(portInput);
  const { decks } = readCommanderTable(path);
  const root = fileURLToPath(new URL('../', import.meta.url));
  const html = readFileSync(resolve(root, 'index.html'), 'utf8')
    .replace('MTG Lab', 'Local Commander')
    .replace('/src/main.ts', '/src/local-commander.ts');
  const server = await createServer({
    ...labViteConfig,
    configFile: false,
    // Reuse the lab's browser aliases, not its feedback or shared game proxies.
    server: {
      host: '127.0.0.1',
      port,
      strictPort: true,
      allowedHosts: labViteConfig.server?.allowedHosts ?? [],
    },
    plugins: [
      ...(labViteConfig.plugins ?? []),
      {
        name: 'local-commander',
        configureServer(vite) {
          vite.middlewares.use((request, response, next) => {
            const url = new URL(request.url ?? '/', 'http://localhost');
            if (url.pathname === '/commander-table.json') {
              response.setHeader('Content-Type', 'application/json');
              response.end(JSON.stringify(decks));
            } else if (url.pathname === '/') {
              void vite.transformIndexHtml(url.pathname, html).then((page) => {
                response.setHeader('Content-Type', 'text/html; charset=utf-8');
                response.end(page);
              }, next);
            } else next();
          });
        },
      },
    ],
  });
  await server.listen();
  for (const deck of decks) {
    for (const commander of [deck.commander, ...deck.alternativeCommanders]) {
      const query = commander === deck.commander ? '' : `&commander=${commander.id}`;
      process.stdout.write(`${commander.name}: http://127.0.0.1:${String(port)}/?deck=${deck.id}${query}\n`);
    }
  }
}
