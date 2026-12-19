// @vitest-environment node
/**
 * Browser layout regressions for TestFlight Build 62 mobile feedback:
 * - Portrait Battle Box: LandStation row isolation, `You` pod life containment,
 *   and bottom ask-alert non-overlap with Game/Log/Pass chrome (#8, #11, #13)
 * - Landscape Battle Box: collapsible LandStation reclaiming battlefield height (#15)
 * - Attached Auras on battlefield & combat: non-sliver width/height & art (#12, #13, #14)
 * - Non-creature card type lines: single-line nowrap without mid-word breaks + visible art (#8, #9)
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect } from 'vitest';
import { basicLand, parseCard } from '@mtg/dsl';
import { BATTLE_BOX_LANDS } from '@mtg/kernel';
import type { BoardProps, BoardSide } from '../../src/board/Board';
import { Board } from '../../src/board/Board';
import { Shell } from '../../src/app/Shell';
import { uiStyleSheet } from '../../src/styles';
import { browserIt, launchChrome, measurePage, reason, shutdownChrome } from '../support/chrome';

const BEAR = parseCard({
  kind: 'creature',
  id: 'tf62-bear',
  name: 'Rakdos Guildmage',
  rarity: 'uncommon',
  set: { code: 'RAV', collectorNumber: 220 },
  manaCost: { B: 1, R: 1 },
  colors: ['B', 'R'],
  subtypes: ['Zombie', 'Shaman'],
  power: 2,
  toughness: 2,
});

const AURA = parseCard({
  kind: 'enchantment',
  id: 'tf62-aura',
  name: 'Battle Mastery',
  rarity: 'uncommon',
  set: { code: 'DTK', collectorNumber: 7 },
  manaCost: { generic: 2, W: 1 },
  colors: ['W'],
  subtypes: ['Aura'],
  aura: {
    enchant: 'creature',
    modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }],
  },
});

const ARTIFACT = parseCard({
  kind: 'artifact',
  id: 'tf62-bomb',
  name: 'Pyrite Spellbomb',
  rarity: 'common',
  set: { code: 'BBX', collectorNumber: 12 },
  manaCost: { generic: 1 },
  colors: [],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 1 }, tapSelf: true },
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    },
  ],
});

function buildFixtureHtml(openStation = true): string {
  const plains = basicLand('Plains', 'AKH', 250);
  const forest = basicLand('Forest', 'AKH', 254);

  const landCards = BATTLE_BOX_LANDS.slice(0, 8).map((card, i) => ({
    key: `ls-${String(i)}`,
    card,
    playable: i < 3,
    art: null,
  }));

  const oppSide: BoardSide = {
    status: {
      name: 'Bot',
      life: 20,
      handCount: 4,
      libraryCount: 54,
      graveyardCount: 0,
      mana: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
    },
    battlefield: {
      label: 'Battlefield',
      permanents: [
        { key: 'opp-bear', card: BEAR },
        { key: 'opp-aura', card: AURA, attachedTo: 'Rakdos Guildmage', attachedToKey: 'opp-bear' },
      ],
    },
    graveyard: { label: 'Graveyard', cards: [] },
    landStation: { label: 'Land Station', cards: landCards, total: 10, compact: true },
  };

  const youSide: BoardSide = {
    status: {
      name: 'You',
      life: 20,
      handCount: 4,
      libraryCount: 57,
      graveyardCount: 0,
      mana: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
      active: true,
    },
    battlefield: {
      label: 'Battlefield',
      permanents: [
        { key: 'you-host', card: BEAR },
        { key: 'you-aura', card: AURA, attachedTo: 'Rakdos Guildmage', attachedToKey: 'you-host' },
        { key: 'you-bomb', card: ARTIFACT },
        { key: 'you-land', card: plains },
        { key: 'you-land-2', card: forest },
      ],
    },
    hand: {
      label: 'Hand',
      cards: [
        { key: 'h1', card: AURA, playable: true },
        { key: 'h2', card: ARTIFACT, playable: true },
      ],
    },
    graveyard: { label: 'Graveyard', cards: [] },
    landStation: { label: 'Land Station', cards: landCards, total: 10 },
  };

  const boardProps: BoardProps = {
    askCollapsed: true,
    railCollapsed: true,
    askHead: h('div', { className: 'mtg-ask__head' }),
    railHead: h(
      'div',
      { className: 'mtg-rail__head' },
      h('button', { type: 'button', className: 'mtg-btn mtg-play-menu' }, 'Game'),
      h(
        'button',
        { type: 'button', className: 'mtg-btn mtg-rail__toggle' },
        h('span', { className: 'mtg-rail__chevron' }, '▸'),
      ),
    ),
    prompt: h(
      'div',
      { className: 'mtg-ask-alert', 'data-slot': 'decision' },
      h(
        'button',
        { type: 'button', className: 'mtg-btn mtg-ask-alert__button', 'data-variant': 'primary' },
        h('span', { className: 'mtg-ask-alert__eyebrow', 'aria-hidden': true }, 'Your move'),
        h('span', { className: 'mtg-ask-alert__detail', 'aria-hidden': true }, '13 moves'),
      ),
    ),
    podControls: h(
      'div',
      { className: 'mtg-priority' },
      h('button', { type: 'button', className: 'mtg-btn mtg-play__pass', 'data-variant': 'primary' }, 'Pass'),
      h('button', { type: 'button', className: 'mtg-btn mtg-undo' }, 'Undo'),
    ),
    opponent: oppSide,
    stack: { entries: [] },
    combat: undefined,
    you: youSide,
    steps: h('div', { className: 'mtg-phasebar' }, 'MAIN 1'),
  };

  let markup = renderToStaticMarkup(
    h(Shell, {
      mode: 'play',
      onSelectMode: () => undefined,
      children: h('div', { className: 'mtg-play', 'data-phone-play': 'true' }, h(Board, boardProps)),
    }),
  );
  if (!openStation) {
    markup = markup.replace('data-open="true"', 'data-open="false"');
  }
  const script = openStation
    ? ''
    : `<script>
        const btn = document.querySelector('.mtg-land-station__toggle');
        const section = document.querySelector('.mtg-land-station[data-seat="you"]');
        if (section) section.setAttribute('data-open', 'false');
      </script>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>TF62 Mobile UI</title><style>${uiStyleSheet()}html,body{margin:0;padding:0}</style></head><body>${markup}${script}</body></html>`;
}

const PORTRAIT_MEASURE = `(() => {
  const r = (v) => Math.round(v * 10) / 10;
  const box = (el) => {
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { x: r(b.left), y: r(b.top), w: r(b.width), h: r(b.height), right: r(b.right), bottom: r(b.bottom) };
  };
  const youPod = document.querySelector(".mtg-pod[data-seat='you']");
  const youLife = youPod?.querySelector('.mtg-pod__life');
  const alert = document.querySelector('.mtg-ask-alert');
  const gameBtn = document.querySelector('.mtg-play-menu');
  const station = document.querySelector(".mtg-land-station[data-seat='you']");
  const oppStation = document.querySelector(".mtg-land-station--compact[data-seat='opponent']");
  const tray = document.querySelector(".mtg-board__side[data-seat='you'] .mtg-board__spells .mtg-attach[data-holds='true']");
  const host = tray?.querySelector(':scope > .mtg-slot');
  const held = tray?.querySelector('.mtg-attach__held > .mtg-slot');
  return {
    youPod: box(youPod),
    youLife: box(youLife),
    alert: box(alert),
    gameBtn: box(gameBtn),
    station: box(station),
    oppStationDisplay: oppStation ? getComputedStyle(oppStation).display : 'none',
    host: box(host),
    held: box(held),
  };
})()`;

const LANDSCAPE_MEASURE = `(() => {
  const r = (v) => Math.round(v * 10) / 10;
  const box = (el) => {
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { x: r(b.left), y: r(b.top), w: r(b.width), h: r(b.height), right: r(b.right), bottom: r(b.bottom) };
  };
  const tray = document.querySelector(".mtg-board__side[data-seat='you'] .mtg-board__spells .mtg-attach[data-holds='true']");
  const host = tray?.querySelector(':scope > .mtg-slot');
  const held = tray?.querySelector('.mtg-attach__held > .mtg-slot');
  const bomb = [...document.querySelectorAll(".mtg-board__side[data-seat='you'] .mtg-board__spells .mtg-card")].find(
    (c) => c.querySelector('.mtg-card__name')?.textContent?.includes('Pyrite')
  );
  const bombArt = bomb?.querySelector("[data-region='art']");
  const bombType = bomb?.querySelector('.mtg-card__type');
  const bombTypeStyle = bombType ? getComputedStyle(bombType) : null;
  const spells = document.querySelector(".mtg-board__side[data-seat='you'] .mtg-board__spells");
  const station = document.querySelector(".mtg-land-station[data-seat='you']");
  const toggle = station?.querySelector('.mtg-land-station__toggle');
  return {
    host: box(host),
    held: box(held),
    bombArtH: bombArt ? r(bombArt.getBoundingClientRect().height) : 0,
    bombTypeWhiteSpace: bombTypeStyle?.whiteSpace ?? '',
    bombTypeScrollH: bombType ? r(bombType.scrollHeight) : 0,
    bombTypeLineH: bombTypeStyle ? r(parseFloat(bombTypeStyle.lineHeight) || 12) : 12,
    spellsH: spells ? r(spells.getBoundingClientRect().height) : 0,
    stationH: station ? r(station.getBoundingClientRect().height) : 0,
    toggle: box(toggle),
  };
})()`;

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly right: number;
  readonly bottom: number;
}

interface PortraitReading {
  readonly youPod: Box;
  readonly youLife: Box;
  readonly alert: Box;
  readonly gameBtn: Box;
  readonly station: Box;
  readonly oppStationDisplay: string;
  readonly host: Box;
  readonly held: Box;
}

interface LandscapeReading {
  readonly host: Box;
  readonly held: Box;
  readonly bombArtH: number;
  readonly bombTypeWhiteSpace: string;
  readonly bombTypeScrollH: number;
  readonly bombTypeLineH: number;
  readonly spellsH: number;
  readonly stationH: number;
  readonly toggle: Box;
}

describe('TestFlight Build 62 mobile portrait and landscape UI', () => {
  browserIt(
    'fixes portrait overlaps, held Aura visibility, non-creature landscape art, and collapsible LandStation space recovery',
    async () => {
      const dir = await mkdtemp(join(tmpdir(), 'mtg-tf62-ui-'));
      const openFile = join(dir, 'open.html');
      const collapsedFile = join(dir, 'collapsed.html');
      await writeFile(openFile, buildFixtureHtml(true), 'utf8');
      await writeFile(collapsedFile, buildFixtureHtml(false), 'utf8');

      let chrome: Awaited<ReturnType<typeof launchChrome>> | null = null;
      let err: unknown;
      try {
        chrome = await launchChrome(join(dir, 'chrome'));
        const portrait = (await measurePage(
          chrome.client,
          openFile,
          393,
          852,
          PORTRAIT_MEASURE,
          'portrait',
          '.mtg-pod',
          true,
          {
            mobile: true,
            pointer: 'coarse',
          },
        )) as unknown as PortraitReading;

        expect(portrait.oppStationDisplay).toBe('none');
        expect(portrait.station.w).toBeGreaterThanOrEqual(350);
        expect(portrait.youLife.right).toBeLessThanOrEqual(portrait.youPod.right + 0.5);
        expect(portrait.alert.right).toBeLessThanOrEqual(portrait.gameBtn.x + 1);
        expect(portrait.held.w).toBeGreaterThanOrEqual(30);
        expect(portrait.held.h).toBeGreaterThanOrEqual(45);
        expect(portrait.host.w).toBeGreaterThanOrEqual(40);

        const openLandscape = (await measurePage(
          chrome.client,
          openFile,
          852,
          393,
          LANDSCAPE_MEASURE,
          'open landscape',
          '.mtg-land-station',
          true,
          { mobile: true, pointer: 'coarse' },
        )) as unknown as LandscapeReading;

        expect(openLandscape.held.w).toBeGreaterThanOrEqual(30);
        expect(openLandscape.held.h).toBeGreaterThanOrEqual(40);
        expect(openLandscape.bombArtH).toBeGreaterThanOrEqual(16);
        expect(openLandscape.bombTypeWhiteSpace).toBe('nowrap');
        expect(openLandscape.bombTypeScrollH).toBeLessThanOrEqual(openLandscape.bombTypeLineH * 1.4);

        const shutLandscape = (await measurePage(
          chrome.client,
          collapsedFile,
          852,
          393,
          LANDSCAPE_MEASURE,
          'collapsed landscape',
          '.mtg-land-station',
          true,
          { mobile: true, pointer: 'coarse' },
        )) as unknown as LandscapeReading;

        expect(shutLandscape.stationH).toBe(0);
        expect(shutLandscape.toggle.w).toBeGreaterThanOrEqual(50);
        expect(shutLandscape.toggle.h).toBeGreaterThanOrEqual(20);
        expect(shutLandscape.spellsH).toBeGreaterThan(openLandscape.spellsH + 10);
      } catch (caught) {
        err = caught;
      }
      if (chrome !== null) {
        try {
          await shutdownChrome(chrome);
        } catch (closeErr) {
          if (err === undefined) err = closeErr;
        }
      }
      await rm(dir, { recursive: true, force: true }).catch((rmErr) => {
        if (err === undefined) err = new Error(reason(rmErr));
      });
      if (err !== undefined) throw err;
    },
    60_000,
  );
});
