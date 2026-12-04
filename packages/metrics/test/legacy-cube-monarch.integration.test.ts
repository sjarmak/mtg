import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createInstalledForgeBotRunner, renderDeck } from '@mtg/forge-export';
import { parsePrintedCardCatalog } from '@mtg/printed-card';
import { planLegacyCubeCampaign } from '../src/legacy-cube-calibration/campaign';

const forgeIt = process.env['MTG_REQUIRE_FORGE_BOTS'] === '1' ? it : it.skip;

forgeIt(
  'completes matched games after the Monarch changes hands and returns',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'mtg-monarch-regression-'));
    const runner = createInstalledForgeBotRunner();
    try {
      const catalog = parsePrintedCardCatalog(
        JSON.parse(
          await readFile(
            new URL('../../data/data/legacy-cube-2021-card-catalog-v1.json', import.meta.url),
            'utf8',
          ),
        ),
      );
      const plan = planLegacyCubeCampaign(catalog, {
        seed: 'issue-23-eligibility-913',
        split: 'tuning',
        pods: 1,
        opponents: 1,
        gamesPerOrder: 1,
        policies: ['power', 'current', 'flexible'],
      });
      for (const game of plan.games.filter(
        (game) =>
          (game.policy === 'power' && game.candidateSeat === 1) ||
          (game.policy === 'current' && game.candidateSeat === 0),
      )) {
        const paths = await Promise.all(
          game.decks.map(async (deck, seat) => {
            const path = join(root, `${game.policy}-${String(seat)}.dck`);
            await writeFile(
              path,
              renderDeck({
                name: 'Monarch regression',
                entries: deck.ref.cards.map((card) => ({ cardName: card.name, count: card.count })),
              }),
            );
            return path;
          }),
        );
        const result = await runner.run({
          deckA: paths[0]!,
          deckB: paths[1]!,
          seed: Number.parseInt(game.seed.slice(0, 12), 16),
        });
        expect(result.status, result.error ?? result.stderr).toBe('completed');
        const played = result.report!.games[0]!;
        expect(played.outcome).toBe('AllOpponentsLost');
        expect(played.log.some((line) => line.includes('its controller becomes the monarch'))).toBe(true);
        if (game.policy === 'power') {
          expect(played.log).toContain('STACK_ADD: Alpha triggered The Monarch');
          expect(played.log).toContain('STACK_ADD: Beta triggered The Monarch');
        }
      }
    } finally {
      runner.dispose();
      await rm(root, { recursive: true, force: true });
    }
  },
  120000,
);
