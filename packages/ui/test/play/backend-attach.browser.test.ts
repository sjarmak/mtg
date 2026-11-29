// @vitest-environment node
/**
 * An Aura on a Forge-backed table, drawn on the shared board (issue 342).
 *
 * The playtester cast Pacifism on the opponent's Sengir Vampire and the Pacifism was
 * drawn in her own row with nothing saying what it enchanted. MTGO draws an
 * Aura attached to the permanent it enchants, on that permanent's side of the
 * table, whoever controls the Aura, which is what the kernel table already does
 * through the `.mtg-attach` tray (`styles/board/attach.ts`). This rig renders an
 * observed `TableView` holding all three arrangements at once and asks Chrome
 * where each Aura landed:
 *
 * - the viewer's Pacifism on the opponent's Sengir Vampire,
 * - the opponent's Pacifism on the viewer's Grizzly Bears,
 * - the viewer's Holy Strength on the viewer's own Llanowar Elves.
 *
 * Each must sit inside its host's tray, in its host's row, with a foot line and
 * a group name that say what it enchants and, across controllers, who controls
 * it. Measured at 1440x900, 1024x768 and 390x844.
 *
 * | arrangement                | before (main 42d6e07003)               | after                     |
 * | -------------------------- | -------------------------------------- | ------------------------- |
 * | your Aura, their creature  | your row, no tray, no foot line        | their row, in host's tray |
 * | their Aura, your creature  | their row, no tray, no foot line       | your row, in host's tray  |
 * | your Aura, your creature   | your row, no tray, no foot line        | your row, in host's tray  |
 *
 * No art, per the rule for these rigs: the catalog rows carry no images, so
 * every face draws its pending frame and nothing measured depends on a disk.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ObjectView, TableView } from '@mtg/engine';
import { DEFAULT_AUTO_PASS } from '@mtg/kernel';
import type { PrintedCardCatalogEntry } from '@mtg/printed-card';
import { describe, expect } from 'vitest';
import { Shell } from '../../src/app/Shell';
import { Board } from '../../src/board/Board';
import { backendBoardPosition } from '../../src/routes/play/backend-position';
import { stepBar } from '../../src/routes/play/toolbar';
import { uiStyleSheet } from '../../src/styles/index';
import { browserIt, launchChrome, measurePage, reason, shutdownChrome } from '../support/chrome';

interface Printed {
  readonly position: number;
  readonly name: string;
  readonly manaCost: string;
  readonly typeLine: string;
  readonly oracleText: string;
  readonly power: string | null;
  readonly toughness: string | null;
  readonly colors: readonly ('W' | 'G' | 'B')[];
}

function catalogEntry(card: Printed): PrintedCardCatalogEntry {
  const digits = String(card.position).padStart(12, '0');
  return {
    physicalId: `m10:${String(card.position)}:00000000-0000-0000-0000-${digits}`,
    position: card.position,
    sourceName: card.name,
    correctedName: card.name,
    name: card.name,
    oracleId: `00000000-0000-0000-0001-${digits}`,
    scryfallId: `00000000-0000-0000-0000-${digits}`,
    forgeScript: `${card.name.toLowerCase().replaceAll(' ', '_')}.txt`,
    forgeScriptSha256: '0'.repeat(64),
    layout: 'normal',
    manaCost: card.manaCost,
    manaValue: 2,
    typeLine: card.typeLine,
    oracleText: card.oracleText,
    power: card.power,
    toughness: card.toughness,
    loyalty: null,
    colors: [...card.colors],
    colorIdentity: [...card.colors],
    faces: [
      {
        name: card.name,
        manaCost: card.manaCost,
        typeLine: card.typeLine,
        oracleText: card.oracleText,
        power: card.power,
        toughness: card.toughness,
        loyalty: null,
        colors: [...card.colors],
      },
    ],
    art: {
      status: 'missing',
      source: 'scryfall',
      scryfallId: `00000000-0000-0000-0000-${digits}`,
      reason: 'not fetched in a browser rig',
    },
  };
}

const PACIFISM: Printed = {
  position: 1,
  name: 'Pacifism',
  manaCost: '{1}{W}',
  typeLine: 'Enchantment — Aura',
  oracleText: "Enchant creature\nEnchanted creature can't attack or block.",
  power: null,
  toughness: null,
  colors: ['W'],
};
const HOLY_STRENGTH: Printed = {
  position: 2,
  name: 'Holy Strength',
  manaCost: '{W}',
  typeLine: 'Enchantment — Aura',
  oracleText: 'Enchant creature\nEnchanted creature gets +1/+2.',
  power: null,
  toughness: null,
  colors: ['W'],
};
const SENGIR: Printed = {
  position: 3,
  name: 'Sengir Vampire',
  manaCost: '{3}{B}{B}',
  typeLine: 'Creature — Vampire',
  oracleText:
    'Flying\nWhenever a creature dealt damage by Sengir Vampire this turn dies, put a +1/+1 counter on Sengir Vampire.',
  power: '4',
  toughness: '4',
  colors: ['B'],
};
const BEARS: Printed = {
  position: 4,
  name: 'Grizzly Bears',
  manaCost: '{1}{G}',
  typeLine: 'Creature — Bear',
  oracleText: '',
  power: '2',
  toughness: '2',
  colors: ['G'],
};
const ELVES: Printed = {
  position: 5,
  name: 'Llanowar Elves',
  manaCost: '{G}',
  typeLine: 'Creature — Elf Druid',
  oracleText: '{T}: Add {G}.',
  power: '1',
  toughness: '1',
  colors: ['G'],
};
const CATALOG = [PACIFISM, HOLY_STRENGTH, SENGIR, BEARS, ELVES].map(catalogEntry);

function observed(oid: string, card: Printed, controller: 0 | 1, attachedTo?: string): ObjectView {
  return {
    oid,
    name: card.name,
    // Forge reports a hyphen, while the printed catalog uses an em dash.
    typeLine: card.typeLine.replace(' — ', ' - '),
    power: card.power === null ? null : Number(card.power),
    toughness: card.toughness === null ? null : Number(card.toughness),
    tapped: false,
    attacking: false,
    damage: 0,
    controller,
    counters: {},
    keywords: [],
    ...(attachedTo === undefined ? {} : { attachedTo }),
  };
}

/**
 * The battlefields the way the bridge lists them: each permanent in its
 * controller's seat, in arrival order, the Aura after what it enchants or
 * before it. Placing them in the right rows is the adapter's job.
 */
const VIEW: TableView = {
  version: 4,
  turn: { number: 6, active: 0, phase: 'Main 1', step: 'Main 1' },
  priority: 0,
  stack: [],
  seats: [
    {
      id: 0,
      name: 'You',
      life: 20,
      hand: [],
      handSize: 0,
      librarySize: 30,
      graveyard: [],
      exile: [],
      battlefield: [
        observed('forge-card-11', BEARS, 0),
        observed('forge-card-12', HOLY_STRENGTH, 0, 'forge-card-13'),
        observed('forge-card-13', ELVES, 0),
        observed('forge-card-14', PACIFISM, 0, 'forge-card-21'),
      ],
    },
    {
      id: 1,
      name: 'Forge AI',
      life: 20,
      hand: null,
      handSize: 4,
      librarySize: 30,
      graveyard: [],
      exile: [],
      battlefield: [
        observed('forge-card-21', SENGIR, 1),
        observed('forge-card-22', PACIFISM, 1, 'forge-card-11'),
      ],
    },
  ],
};

function attachPage(): string {
  const position = backendBoardPosition(VIEW, 0, CATALOG);
  const markup = renderToStaticMarkup(
    h(Shell, {
      mode: 'play',
      onSelectMode: () => undefined,
      children: h(
        'div',
        { className: 'mtg-live' },
        h(
          'div',
          { className: 'mtg-play' },
          h(
            'div',
            { className: 'mtg-play__table', role: 'region', 'aria-label': 'Game table' },
            h(Board, {
              ...position,
              prompt: h('p', null, 'Main phase.'),
              steps: stepBar({
                step: 'precombatMain',
                turnText: 'Turn 6: You',
                stepText: 'Main 1',
                autoPass: DEFAULT_AUTO_PASS,
                onAutoPass: () => undefined,
                canYield: false,
              }),
              rail: h('p', null, 'Game log.'),
            }),
          ),
        ),
      ),
    }),
  );
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Observed Auras</title><style>${uiStyleSheet()}html,body{margin:0;padding:0}</style></head><body>${markup}</body></html>`;
}

const MEASURE = `(() => {
  const box = (node) => {
    const rect = node.getBoundingClientRect();
    return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
  };
  const aura = (key) => {
    const slot = document.querySelector('[data-permanent-key="' + key + '"]');
    if (slot === null) return null;
    const seat = slot.closest('[data-seat]');
    const tray = slot.closest('.mtg-attach[data-holds="true"]');
    const host = tray?.querySelector(':scope > [data-permanent-key]') ?? null;
    return {
      seat: seat?.getAttribute('data-seat') ?? null,
      held: slot.parentElement?.classList.contains('mtg-attach__held') ?? false,
      host: host?.getAttribute('data-permanent-key') ?? null,
      group: tray?.getAttribute('aria-label') ?? null,
      foot: slot.querySelector('.mtg-card__collector')?.textContent ?? null,
      slot: box(slot),
      tray: tray === null ? null : box(tray),
      hostBox: host === null ? null : box(host),
    };
  };
  return {
    viewport: [window.innerWidth, window.innerHeight],
    documentWidth: document.documentElement.scrollWidth,
    yoursOnTheirs: aura('forge-card-14'),
    theirsOnYours: aura('forge-card-22'),
    yoursOnYours: aura('forge-card-12'),
  };
})()`;

const VIEWPORTS = [
  [1440, 900],
  [1024, 768],
  [390, 844],
] as const;

interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

interface Placed {
  readonly seat: string | null;
  readonly held: boolean;
  readonly host: string | null;
  readonly group: string | null;
  readonly foot: string | null;
  readonly slot: Box;
  readonly tray: Box | null;
  readonly hostBox: Box | null;
}

function expectHeld(
  placed: Placed | null,
  expected: { seat: string; host: string; group: string; foot: string },
  where: string,
): void {
  expect(placed, where).not.toBeNull();
  if (placed === null) return;
  expect({ seat: placed.seat, held: placed.held, host: placed.host }, where).toEqual({
    seat: expected.seat,
    held: true,
    host: expected.host,
  });
  expect(placed.group, where).toBe(expected.group);
  expect(placed.foot, where).toBe(expected.foot);
  const tray = placed.tray;
  const host = placed.hostBox;
  expect(tray, where).not.toBeNull();
  expect(host, where).not.toBeNull();
  if (tray === null || host === null) return;
  // Drawn inside the keyline with its host, and beside it on the row.
  for (const inner of [placed.slot, host]) {
    expect(inner.left, where).toBeGreaterThanOrEqual(tray.left - 0.5);
    expect(inner.right, where).toBeLessThanOrEqual(tray.right + 0.5);
    expect(inner.top, where).toBeGreaterThanOrEqual(tray.top - 0.5);
    expect(inner.bottom, where).toBeLessThanOrEqual(tray.bottom + 0.5);
  }
  expect(placed.slot.left, where).toBeGreaterThanOrEqual(host.right);
  expect(placed.slot.right - placed.slot.left, where).toBeGreaterThan(0);
}

describe('an Aura on an observed table', () => {
  browserIt(
    'is drawn in the tray of the permanent it enchants, on that permanent’s side, whoever controls it',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'mtg-backend-attach-'));
      const file = join(directory, 'attach.html');
      await writeFile(file, attachPage(), 'utf8');
      let chrome: Awaited<ReturnType<typeof launchChrome>> | null = null;
      let bodyError: unknown;
      try {
        chrome = await launchChrome(join(directory, 'chrome'));
        for (const [width, height] of VIEWPORTS) {
          const where = `${String(width)}x${String(height)}`;
          const result = await measurePage(chrome.client, file, width, height, MEASURE, 'observed Auras');
          expect(result['viewport']).toEqual([width, height]);
          expect(result['documentWidth'], where).toBeLessThanOrEqual(width);
          expectHeld(
            result['yoursOnTheirs'] as Placed | null,
            {
              seat: 'opponent',
              host: 'forge-card-21',
              group: 'Sengir Vampire, enchanted by Pacifism, controlled by you',
              foot: 'Enchanting Sengir Vampire · controlled by you',
            },
            `${where} your Pacifism on their Sengir Vampire`,
          );
          expectHeld(
            result['theirsOnYours'] as Placed | null,
            {
              seat: 'you',
              host: 'forge-card-11',
              group: 'Grizzly Bears, enchanted by Pacifism, controlled by Forge AI',
              foot: 'Enchanting Grizzly Bears · controlled by Forge AI',
            },
            `${where} their Pacifism on your Grizzly Bears`,
          );
          expectHeld(
            result['yoursOnYours'] as Placed | null,
            {
              seat: 'you',
              host: 'forge-card-13',
              group: 'Llanowar Elves, enchanted by Holy Strength',
              foot: 'Enchanting Llanowar Elves',
            },
            `${where} your Holy Strength on your Llanowar Elves`,
          );
        }
      } catch (error) {
        bodyError = error;
      }

      const cleanupErrors: Error[] = [];
      if (chrome !== null) {
        try {
          await shutdownChrome(chrome);
        } catch (error) {
          cleanupErrors.push(error instanceof Error ? error : new Error(String(error)));
        }
      }
      try {
        await rm(directory, { recursive: true, force: true });
      } catch (error) {
        cleanupErrors.push(new Error(`could not remove Chrome fixture ${directory}: ${reason(error)}`));
      }
      if (bodyError !== undefined) {
        cleanupErrors.unshift(bodyError instanceof Error ? bodyError : new Error(String(bodyError)));
      }
      if (cleanupErrors.length > 0) {
        throw new AggregateError(
          cleanupErrors,
          `observed Aura Chrome run or cleanup failed: ${cleanupErrors.map((error) => error.message).join('; ')}`,
        );
      }
    },
    120_000,
  );
});
