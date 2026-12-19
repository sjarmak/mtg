// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BASIC_LANDS, exampleCard, parseCard } from '@mtg/dsl';
import type { Card as DslCard } from '@mtg/dsl';
import type { TableView } from '@mtg/engine';
import { humanSeat, pendingDecision, reduce, scenario } from '@mtg/kernel';
import type { GameSession, GameState, ObjectId, PlayerId } from '@mtg/kernel';
import { describe, expect } from 'vitest';
import { Shell } from '../../src/app/Shell';
import { Board } from '../../src/board/Board';
import { backendBoardPosition } from '../../src/routes/play/backend-position';
import { PlayView } from '../../src/routes/play/PlayView';
import { uiStyleSheet } from '../../src/styles/index';
import { browserIt, launchChrome, measurePage, reason, shutdownChrome } from '../support/chrome';

const FOREST = BASIC_LANDS.find((card) => card.name === 'Forest')!;
const SPELLS = [
  exampleCard('slc-skywatch-sentinel'),
  exampleCard('slc-windrider-drake'),
  exampleCard('slc-lifebound-cleric'),
  exampleCard('slc-emberflow-raider'),
] as const;

const AWAKENER = parseCard({
  kind: 'creature',
  id: 'm11-awakener-druid-browser',
  name: 'Awakener Druid',
  rarity: 'uncommon',
  set: { code: 'M11', collectorNumber: 163 },
  manaCost: { generic: 2, G: 1 },
  colors: ['G'],
  subtypes: ['Human', 'Druid'],
  power: 1,
  toughness: 1,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [
        {
          kind: 'animateLandWhileSourceOnBattlefield',
          power: 4,
          toughness: 5,
          colors: ['G'],
          subtypes: ['Treefolk'],
          target: { kind: 'targetPermanent', filter: { cardTypes: ['land'], subtypes: ['Forest'] } },
        },
      ],
    },
  ],
});

function resolveAnimatedBoard(
  permanentsPerSide: number,
  attacking: boolean,
): {
  readonly session: GameSession;
  readonly animatedOid: ObjectId;
  readonly plainOid: ObjectId;
} {
  const extraCount = permanentsPerSide - 5;
  const battlefield: {
    readonly card: DslCard;
    readonly controller: PlayerId;
    readonly summoningSick: boolean;
  }[] = [
    { card: FOREST, controller: 0, summoningSick: false },
    { card: FOREST, controller: 0, summoningSick: false },
    { card: FOREST, controller: 0, summoningSick: false },
    { card: FOREST, controller: 0, summoningSick: false },
    ...Array.from({ length: extraCount }, (_unused, index) => ({
      card: SPELLS[index % SPELLS.length] ?? SPELLS[0],
      controller: 0 as PlayerId,
      summoningSick: false,
    })),
    ...Array.from({ length: permanentsPerSide }, (_unused, index) => ({
      card: SPELLS[index % SPELLS.length] ?? SPELLS[0],
      controller: 1 as PlayerId,
      summoningSick: false,
    })),
  ];
  let state = scenario({
    battlefield,
    hands: [[AWAKENER], []],
    step: 'precombatMain',
    active: 0,
    turn: 4,
  }).state;
  const plainOid = state.battlefield[0]!;
  const animatedOid = state.battlefield[1]!;
  for (const oid of [plainOid, ...state.battlefield.slice(2, 4)]) {
    state = reduce(state, { type: 'activateManaAbility', player: 0, oid, color: 'G' }).state;
  }
  state = reduce(state, {
    type: 'castSpell',
    player: 0,
    oid: state.players[0].hand[0]!,
    targets: [],
  }).state;
  state = reduce(state, { type: 'passPriority', player: 0 }).state;
  state = reduce(state, { type: 'passPriority', player: 1 }).state;
  const triggerDecision = pendingDecision(state);
  if (triggerDecision?.kind !== 'triggerTargets') {
    throw new Error('Awakener Druid trigger did not ask for targets');
  }
  state = reduce(state, {
    type: 'chooseTriggerTargets',
    player: 0,
    oid: triggerDecision.oid,
    targets: [{ kind: 'permanent', oid: animatedOid }],
  }).state;
  state = reduce(state, { type: 'passPriority', player: 0 }).state;
  state = reduce(state, { type: 'passPriority', player: 1 }).state;
  const finalState: GameState = attacking
    ? {
        ...state,
        turn: { ...state.turn, step: 'declareBlockers' },
        combat: { ...state.combat, attacks: [{ oid: animatedOid, defender: 1 }] },
      }
    : state;
  const pending = pendingDecision(finalState);
  if (pending === null) throw new Error('expected pending decision on animated land board');
  return {
    session: {
      seats: [humanSeat('You'), humanSeat('Bot')],
      state: finalState,
      events: [],
      result: null,
      pending,
      choices: [],
      decisions: 0,
      beat: null,
      committed: null,
    },
    animatedOid,
    plainOid,
  };
}

function kernelPageHtml(session: GameSession): string {
  const markup = renderToStaticMarkup(
    h(Shell, {
      mode: 'play',
      onSelectMode: () => undefined,
      children: h(PlayView, {
        session,
        viewer: 0,
        names: ['You', 'Bot'],
        onChoose: () => undefined,
        artFor: null,
      }),
    }),
  );
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Animated land geometry</title><style>${uiStyleSheet()}html,body{margin:0;padding:0}.mtg-slot > .mtg-zoom{display:block;visibility:hidden;position:fixed;inset-block-start:16px;inset-inline-start:16px;}</style></head><body>${markup}</body></html>`;
}

function forgeAttackingPageHtml(): string {
  const view: TableView = {
    version: 4,
    turn: { number: 4, active: 0, phase: 'combat', step: 'declareBlockers' },
    priority: 1,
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
          {
            oid: 'forge-plain-forest',
            name: 'Forest',
            typeLine: 'Basic Land — Forest',
            power: null,
            toughness: null,
            tapped: false,
            attacking: false,
            damage: 0,
            controller: 0,
            counters: {},
          },
          {
            oid: 'forge-animated-forest',
            name: 'Forest',
            typeLine: 'Basic Land — Forest',
            power: 4,
            toughness: 5,
            tapped: true,
            attacking: true,
            damage: 0,
            controller: 0,
            counters: {},
          },
        ],
      },
      {
        id: 1,
        name: 'Bot',
        life: 20,
        hand: null,
        handSize: 4,
        librarySize: 30,
        graveyard: [],
        exile: [],
        battlefield: [],
      },
    ],
  };
  const pos = backendBoardPosition(view, 0, []);
  const board = h(Board, {
    ...pos,
    you: { ...pos.you, battlefield: { ...pos.you.battlefield, playTable: true } },
    opponent: { ...pos.opponent, battlefield: { ...pos.opponent.battlefield, playTable: true } },
  });
  const markup = renderToStaticMarkup(
    h(Shell, { mode: 'play', onSelectMode: () => undefined, children: board }),
  );
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Forge animated land</title><style>${uiStyleSheet()}html,body{margin:0;padding:0}</style></head><body>${markup}</body></html>`;
}

function measureScript(animatedKey: string, plainKey: string): string {
  return `(() => {
    const round = (v) => Math.round(v * 100) / 100;
    const rect = (el) => {
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { width: round(b.width), height: round(b.height), left: round(b.left), right: round(b.right), top: round(b.top), bottom: round(b.bottom) };
    };
    const overlap = (a, b) => !!a && !!b && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    const animSlot = document.querySelector('[data-permanent-key="${animatedKey}"]');
    const plainSlot = document.querySelector('[data-permanent-key="${plainKey}"]');
    const animFace = animSlot?.querySelector(':scope > .mtg-card');
    const plainFace = plainSlot?.querySelector(':scope > .mtg-card');
    const animArt = animFace?.querySelector('.mtg-art');
    const animPt = animFace?.querySelector('.mtg-card__pt');
    const animMana = animFace?.querySelector('.mtg-card__mana');
    const animPending = animFace?.querySelector('.mtg-art__pending-label');
    const zoomPt = animSlot?.querySelector('.mtg-zoom .mtg-card__pt');
    const zoomLines = [...(animSlot?.querySelectorAll('.mtg-zoom .mtg-card__line') ?? [])].map(rect);
    return {
      inLands: !!animSlot?.closest('.mtg-lands'),
      inSpells: !!animSlot?.closest('.mtg-board__spells'),
      inCombat: !!animSlot?.closest('.mtg-combat__strip'),
      plainInLands: !!plainSlot?.closest('.mtg-lands'),
      plainSize: plainFace?.getAttribute('data-size') ?? null,
      plainHasPt: !!plainFace?.querySelector('.mtg-card__pt'),
      plainManaRect: rect(plainFace?.querySelector('.mtg-card__mana')),
      plainArtRect: rect(plainFace?.querySelector('.mtg-art')),
      animSize: animFace?.getAttribute('data-size') ?? null,
      ptText: animPt?.textContent ?? null,
      ptDecoration: animPt ? getComputedStyle(animPt).textDecorationLine : null,
      ptRect: rect(animPt),
      manaRect: rect(animMana),
      pendingRect: rect(animPending),
      artRect: rect(animArt),
      ptOverlapsMana: overlap(rect(animPt), rect(animMana)),
      ptOverlapsPending: overlap(rect(animPt), rect(animPending)),
      manaOverlapsPending: overlap(rect(animMana), rect(animPending)),
      zoomPtText: zoomPt?.textContent ?? null,
      zoomPtOverlapsRules: zoomLines.some((line) => overlap(rect(zoomPt), line)),
    };
  })()`;
}

interface Box {
  readonly width: number;
  readonly height: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

interface AnimatedReading {
  readonly inLands: boolean;
  readonly inSpells: boolean;
  readonly inCombat: boolean;
  readonly plainInLands: boolean;
  readonly plainSize: string | null;
  readonly plainHasPt: boolean;
  readonly plainManaRect: Box | null;
  readonly plainArtRect: Box | null;
  readonly animSize: string | null;
  readonly ptText: string | null;
  readonly ptDecoration: string | null;
  readonly ptRect: Box | null;
  readonly manaRect: Box | null;
  readonly pendingRect: Box | null;
  readonly artRect: Box | null;
  readonly ptOverlapsMana: boolean;
  readonly ptOverlapsPending: boolean;
  readonly manaOverlapsPending: boolean;
  readonly zoomPtText: string | null;
  readonly zoomPtOverlapsRules: boolean;
}

const VIEWPORTS = [
  [390, 844],
  [844, 390],
  [1024, 768],
  [1280, 800],
  [1440, 900],
] as const;

const EPS = 0.75;

function expectInside(inner: Box | null, outer: Box | null, label: string): void {
  if (inner === null || outer === null) throw new Error(`${label}: missing element box`);
  expect(inner.width, `${label}: width`).toBeGreaterThan(0);
  expect(inner.height, `${label}: height`).toBeGreaterThan(0);
  expect(inner.left, `${label}: left`).toBeGreaterThanOrEqual(outer.left - EPS);
  expect(inner.top, `${label}: top`).toBeGreaterThanOrEqual(outer.top - EPS);
  expect(inner.right, `${label}: right`).toBeLessThanOrEqual(outer.right + EPS);
  expect(inner.bottom, `${label}: bottom`).toBeLessThanOrEqual(outer.bottom + EPS);
}

describe('animated land browser geometry', () => {
  browserIt(
    'renders animated lands with 4/5 outside the land strip and lifts attackers into combat across viewports and densities',
    async () => {
      const dir = await mkdtemp(join(tmpdir(), 'mtg-animated-land-'));
      const resting4 = resolveAnimatedBoard(5, false);
      const resting12 = resolveAnimatedBoard(12, false);
      const combat4 = resolveAnimatedBoard(5, true);

      const files = {
        resting4: join(dir, 'resting4.html'),
        resting12: join(dir, 'resting12.html'),
        combat4: join(dir, 'combat4.html'),
        forgeCombat: join(dir, 'forge-combat.html'),
      } as const;
      await writeFile(files.resting4, kernelPageHtml(resting4.session), 'utf8');
      await writeFile(files.resting12, kernelPageHtml(resting12.session), 'utf8');
      await writeFile(files.combat4, kernelPageHtml(combat4.session), 'utf8');
      await writeFile(files.forgeCombat, forgeAttackingPageHtml(), 'utf8');

      let chrome: Awaited<ReturnType<typeof launchChrome>> | null = null;
      let bodyError: unknown;
      try {
        chrome = await launchChrome(join(dir, 'chrome'));
        for (const [width, height] of VIEWPORTS) {
          const where = `${String(width)}x${String(height)}`;
          for (const [name, file, animKey, plainKey, expectCombat] of [
            ['resting4', files.resting4, resting4.animatedOid, resting4.plainOid, false],
            ['resting12', files.resting12, resting12.animatedOid, resting12.plainOid, false],
            ['combat4', files.combat4, combat4.animatedOid, combat4.plainOid, true],
          ] as const) {
            const seen = (await measurePage(
              chrome.client,
              file,
              width,
              height,
              measureScript(animKey, plainKey),
              `${name} at ${where}`,
            )) as unknown as AnimatedReading;
            const at = `${where} ${name}`;
            expect(seen.inLands, `${at}: animated left land strip`).toBe(false);
            expect(seen.inSpells, `${at}: in spells row`).toBe(!expectCombat);
            expect(seen.inCombat, `${at}: in combat band`).toBe(expectCombat);
            expect(seen.plainInLands, `${at}: plain land stays in land strip`).toBe(true);
            expect(seen.plainSize, `${at}: plain land stays art size`).toBe('art');
            expect(seen.plainHasPt, `${at}: plain land has no P/T`).toBe(false);
            expectInside(seen.plainManaRect, seen.plainArtRect, `${at}: plain land mana pip`);
            expect(seen.animSize, `${at}: animated land uses board size`).toBe('board');
            expect(seen.ptText, `${at}: animated P/T text`).toBe('4/5');
            expect(seen.ptDecoration, `${at}: dotted underline`).toContain('underline');
            expectInside(seen.ptRect, seen.artRect, `${at}: P/T inside art`);
            expectInside(seen.manaRect, seen.artRect, `${at}: mana pip inside art`);
            expect(seen.ptOverlapsMana, `${at}: P/T clear of mana pip`).toBe(false);
            expect(seen.ptOverlapsPending, `${at}: P/T clear of pending label`).toBe(false);
            expect(seen.manaOverlapsPending, `${at}: mana pip clear of pending label`).toBe(false);
            expect(seen.zoomPtText, `${at}: zoom P/T text`).toBe('4/5');
            expect(seen.zoomPtOverlapsRules, `${at}: zoom P/T clear of rules text`).toBe(false);
          }

          const forgeSeen = (await measurePage(
            chrome.client,
            files.forgeCombat,
            width,
            height,
            measureScript('forge-animated-forest', 'forge-plain-forest'),
            `forgeCombat at ${where}`,
          )) as unknown as AnimatedReading;
          const atForge = `${where} forgeCombat`;
          expect(forgeSeen.inLands, atForge).toBe(false);
          expect(forgeSeen.inCombat, atForge).toBe(true);
          expect(forgeSeen.plainInLands, atForge).toBe(true);
          expect(forgeSeen.plainSize, atForge).toBe('art');
          expect(forgeSeen.plainHasPt, atForge).toBe(false);
          expect(forgeSeen.animSize, atForge).toBe('board');
          expect(forgeSeen.ptText, atForge).toBe('4/5');
          expectInside(forgeSeen.ptRect, forgeSeen.artRect, `${atForge}: P/T inside art`);
        }
      } catch (error) {
        bodyError = error;
      }

      const cleanupErrors: Error[] = [];
      if (chrome !== null) {
        try {
          await shutdownChrome(chrome);
        } catch (error) {
          cleanupErrors.push(new Error(`Chrome shutdown failed: ${reason(error)}`));
        }
      }
      try {
        await rm(dir, { recursive: true, force: true });
      } catch (error) {
        cleanupErrors.push(new Error(`could not remove Chrome fixture ${dir}: ${reason(error)}`));
      }
      if (bodyError !== undefined) {
        cleanupErrors.unshift(bodyError instanceof Error ? bodyError : new Error(String(bodyError)));
      }
      if (cleanupErrors.length > 0) {
        throw new AggregateError(
          cleanupErrors,
          `animated land browser geometry failed:\n${cleanupErrors.map((e) => e.message).join('\n')}`,
        );
      }
    },
    120_000,
  );
});
