// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseCard } from '@mtg/dsl';
import type { Card as DslCard } from '@mtg/dsl';
import {
  DEFAULT_AUTO_PASS,
  humanSeat,
  pendingDecision,
  scenario,
  lookupObject,
  withObjects,
} from '@mtg/kernel';
import type { GameSession, GameState, ObjectId, PlayerId } from '@mtg/kernel';
import { describe, expect } from 'vitest';
import { Shell } from '../../src/app/Shell';
import { PlayView } from '../../src/routes/play/PlayView';
import { uiStyleSheet } from '../../src/styles/index';
import { browserIt, launchChrome, measurePage, reason, shutdownChrome } from '../support/chrome';

/** Plain authored cards: this regression measures places, not set content. */
function creature(id: string, name: string, collectorNumber: number): DslCard {
  return parseCard({
    kind: 'creature',
    id,
    name,
    rarity: 'common',
    set: { code: 'SLC', collectorNumber },
    manaCost: { generic: 2 },
    colors: [],
    power: 2,
    toughness: 2,
  });
}

const CREATURES = Array.from({ length: 8 }, (_unused, index) =>
  creature(
    `slc-attach-place-creature-${String(index + 1)}`,
    `Battlefield Creature ${String(index + 1)}`,
    index + 1,
  ),
);
const FIRST_CREATURE = CREATURES[0]!;

/** The one card that makes a tray. Its equip ability is never activated here:
 *  the attachment is staged on the object, so what is measured is the drawn
 *  arrangement rather than the kernel's route to it. */
const EDGE = parseCard({
  kind: 'artifact',
  id: 'slc-attach-place-edge',
  name: 'Brigand Edge',
  rarity: 'rare',
  set: { code: 'SLC', collectorNumber: 5 },
  colors: [],
  subtypes: ['Equipment'],
  manaCost: { generic: 4 },
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 2 } },
      effects: [],
      attach: { modifications: [{ kind: 'statBonus', power: 3, toughness: 3 }] },
    },
  ],
});

const AURA = parseCard({
  kind: 'enchantment',
  id: 'slc-attach-place-aura',
  name: 'Binding Light',
  rarity: 'common',
  set: { code: 'SLC', collectorNumber: 7 },
  manaCost: { W: 1 },
  colors: ['W'],
  subtypes: ['Aura'],
  aura: { enchant: 'creature', modifications: [{ kind: 'cantAttack' }] },
});

const PLAINS = parseCard({
  kind: 'land',
  id: 'slc-attach-place-plains',
  name: 'Plains',
  rarity: 'common',
  set: { code: 'SLC', collectorNumber: 6 },
  supertypes: ['basic'],
  basicLandType: 'Plains',
  producesMana: ['W'],
});

/** How many nonland places the near row draws. Eight is the count every
 *  crowded rule on the row is written against; four is a roomy row, where the
 *  host is sized by the row's width rather than by a crowded ceiling. */
const PLACE_COUNTS = [4, 8] as const;
type Places = (typeof PLACE_COUNTS)[number];

/** How far the host's face may be from a bare neighbor's on the same row. The
 *  0.3px of slack is the tray's keyline where the row's height caps the tray. */
const HOST_FACE_TOLERANCE_PX = 1;

const VIEWPORTS = [
  [1440, 900],
  [1280, 800],
  [1024, 768],
] as const;

/** The crowded-board name legibility floor, measured at the rendered face. */
const FACE_FLOOR_PX = 72;

type Eighth = 'bare' | 'tray';

/** Off combat the row is a size container; in combat it is not, and its zone
 *  body is (`../../src/styles/board/hand.ts`, at `--hand-slot`). Before that,
 *  a combat host read its face against its tray: 72px beside 105.5px
 *  neighbors at 1440x900 with four places, and 150.5px at 1920x1080. */
const PHASES = ['main', 'combat'] as const;
type Phase = (typeof PHASES)[number];

function boardSession(
  eighth: Eighth,
  places: Places,
  phase: Phase,
  phone: boolean,
  portrait: boolean,
): GameSession {
  const near = Array.from({ length: places }, (_unused, index) => ({
    card: CREATURES[index % CREATURES.length] ?? FIRST_CREATURE,
    controller: 0 as PlayerId,
    tapped: phone && index === 1,
    summoningSick: false,
  }));
  const far = Array.from({ length: portrait ? places : 3 }, (_unused, index) => ({
    card: CREATURES[index % CREATURES.length] ?? FIRST_CREATURE,
    controller: 1 as PlayerId,
    tapped: phone && index === 1,
    summoningSick: false,
  }));
  const lands = ([0, 1] as const).map((controller) => ({
    card: PLAINS,
    controller: controller as PlayerId,
    tapped: false,
    summoningSick: false,
  }));
  const built = scenario({
    seed: `ui/attached-place/${eighth}`,
    battlefield: [
      ...near,
      ...(eighth === 'tray' && !portrait
        ? [{ card: EDGE, controller: (phone ? 1 : 0) as PlayerId, tapped: false, summoningSick: false }]
        : []),
      ...far,
      // The far seat's attacker, so the near row being measured keeps its places.
      ...(phase === 'combat'
        ? [{ card: FIRST_CREATURE, controller: 1 as PlayerId, tapped: false, summoningSick: false }]
        : []),
      ...lands,
      ...lands,
    ],
    hands: [
      [FIRST_CREATURE, PLAINS],
      [CREATURES[1] ?? FIRST_CREATURE, PLAINS],
    ],
    ...(portrait ? { graveyards: [[], [AURA]] as const } : {}),
    active: phase === 'combat' ? 1 : 0,
    ...(phase === 'combat' ? { step: 'declareAttackers' as const } : {}),
    turn: 5,
  });
  let state: GameState = built.state;
  if (phase === 'combat') {
    const theirs = state.battlefield.filter((oid) => {
      const object = lookupObject(state.objects, oid);
      return object?.controller === 1 && object.card.kind === 'creature';
    });
    const attacker = theirs[theirs.length - 1];
    if (attacker === undefined) throw new Error('the combat arm has no attacker');
    state = { ...state, combat: { ...state.combat, attacks: [{ oid: attacker, defender: 0 as PlayerId }] } };
  }
  if (eighth === 'tray') {
    const mine = state.battlefield.filter(
      (oid) => lookupObject(state.objects, oid)?.controller === (phone ? 1 : 0),
    );
    const equipment = portrait
      ? state.players[1].graveyard[0]
      : mine.find((oid) => lookupObject(state.objects, oid)?.card.id === EDGE.id);
    const hosts = mine.filter((oid) => lookupObject(state.objects, oid)?.card.kind === 'creature');
    const host = hosts[phone ? 0 : places - 1];
    const object = equipment === undefined ? undefined : lookupObject(state.objects, equipment);
    if (equipment === undefined || host === undefined || object === undefined) {
      throw new Error('the tray arm could not find its Equipment and its eighth creature');
    }
    state = {
      ...state,
      ...(portrait
        ? {
            battlefield: [...state.battlefield, equipment],
            players: [state.players[0], { ...state.players[1], graveyard: [] }],
          }
        : {}),
      objects: withObjects(state.objects, {
        [equipment]: { ...object, zone: 'battlefield', attachedTo: host as ObjectId },
      }),
    };
  }
  return {
    seats: [humanSeat('You'), humanSeat('Bot')],
    state,
    events: built.events,
    result: null,
    pending: pendingDecision(state),
    choices: [],
    decisions: 0,
    beat: null,
    committed: null,
  };
}

function page(eighth: Eighth, places: Places, phase: Phase, phone?: 'left' | 'right' | 'portrait'): string {
  let markup = renderToStaticMarkup(
    h(Shell, {
      mode: 'play',
      onSelectMode: () => undefined,
      children: h(PlayView, {
        session: boardSession(eighth, places, phase, phone !== undefined, phone === 'portrait'),
        viewer: 0,
        names: ['You', 'Bot'],
        onChoose: () => undefined,
        autoPass: DEFAULT_AUTO_PASS,
        onAutoPass: () => undefined,
        onYield: () => undefined,
      }),
    }),
  );
  if (phone !== undefined) markup = markup.replace('data-rail="open"', 'data-rail="shut"');
  if (phone === 'portrait') markup = markup.replace('data-ask="open"', 'data-ask="shut"');
  // Headless Chrome does not emulate the cutout. At the screenshot-sized
  // viewport, give the table the inset without taking it out of the viewport.
  const inset =
    phone === 'left' || phone === 'right'
      ? `@media (max-width: 730px) { .mtg-board { --table-safe-${phone}: 59px !important; } }`
      : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>Attached place</title><style>${uiStyleSheet()}html,body{margin:0;padding:0}${inset}</style></head><body>${markup}</body></html>`;
}

const MEASURE = `(() => {
  const round = (value) => Math.round(value * 10) / 10;
  const box = (element) => {
    if (element === null) return null;
    const rect = element.getBoundingClientRect();
    return { width: round(rect.width), height: round(rect.height), left: round(rect.left), right: round(rect.right) };
  };
  const board = document.querySelector('.mtg-board');
  const row = document.querySelector(".mtg-board__side[data-seat='opponent'] .mtg-board__spells:has(.mtg-attach__held)")
    ?? document.querySelector(".mtg-board__side[data-seat='you'] .mtg-board__spells");
  const tray = row.querySelector(":scope > .mtg-attach[data-holds='true']");
  const host = tray?.querySelector(':scope > .mtg-slot > .mtg-card');
  const held = tray?.querySelector('.mtg-attach__held > .mtg-slot > .mtg-card');
  const tapped = row.querySelector(":scope > .mtg-attach > .mtg-slot[data-tapped='true'] > .mtg-card");
  const withinLane = (face) => {
    if (!face) return false;
    const item = face.getBoundingClientRect(), lane = row.getBoundingClientRect();
    return item.top >= lane.top - 1 && item.bottom <= lane.bottom + 1;
  };
  const mat = board.getBoundingClientRect();
  const hand = document.querySelector(".mtg-board__side[data-seat='you'] .mtg-zone[data-tone='rail']");
  const title = hand.querySelector('.mtg-card__name');
  const titleStyle = getComputedStyle(title);
  return {
    edges: [mat.left, mat.top, innerWidth - mat.right, innerHeight - mat.bottom],
    handGap: mat.right - hand.getBoundingClientRect().right,
    handBodyGap: mat.right - hand.querySelector('.mtg-zone__body').getBoundingClientRect().right,
    controlsStart: board.querySelector('.mtg-board__pods').getBoundingClientRect().left,
    phaseLabel: [...board.querySelectorAll('[data-step="firstStrikeDamage"] .mtg-phasebar__text')]
      .find((label) => label.clientWidth > 0)?.textContent,
    titleWrap: [titleStyle.overflowWrap, titleStyle.whiteSpace, titleStyle.textOverflow],
    overlap: host && held ? host.getBoundingClientRect().right - held.getBoundingClientRect().left : 0,
    heldArtHeight: held?.querySelector('[data-region="art"]').getBoundingClientRect().height ?? 0,
    unboxed: tray !== null && getComputedStyle(tray).borderTopWidth === '0px',
    whole: [host, held, tapped].map(withinLane),
    titleLines: [...row.querySelectorAll('.mtg-slot[data-slot="play"] > .mtg-card[data-size="board"] .mtg-card__name')].map((name) => {
      const style = getComputedStyle(name);
      return name.offsetHeight / parseFloat(style.lineHeight);
    }),
    combat: document.querySelector(".mtg-board__divider[data-combat='true']") !== null,
    cap: getComputedStyle(board).getPropertyValue('--hand-face-cap').trim(),
    faceMax: getComputedStyle(row).getPropertyValue('--board-face-max').trim(),
    places: row.children.length,
    bare: box(row.querySelector(":scope > .mtg-attach[data-holds='false'] > .mtg-slot")),
    bareFace: box(row.querySelector(":scope > .mtg-attach[data-holds='false'] > .mtg-slot > .mtg-card")),
    tray: box(tray),
    neighborFace: box(row.querySelector(":scope > .mtg-attach[data-holds='false'] > .mtg-slot:not([data-tapped='true']) > .mtg-card")),
    host: box(tray === null ? null : tray.querySelector(':scope > .mtg-slot')),
    hostFace: box(tray === null ? null : tray.querySelector(':scope > .mtg-slot > .mtg-card')),
    held: box(tray === null ? null : tray.querySelector('.mtg-attach__held > .mtg-slot')),
  };
})()`;

interface Box {
  readonly width: number;
  readonly height: number;
  readonly left: number;
  readonly right: number;
}

interface Reading {
  readonly edges: readonly number[];
  readonly handGap: number;
  readonly handBodyGap: number;
  readonly titleWrap: readonly string[];
  readonly overlap: number;
  readonly heldArtHeight: number;
  readonly controlsStart: number;
  readonly phaseLabel: string;
  readonly unboxed: boolean;
  readonly whole: readonly boolean[];
  readonly titleLines: readonly number[];
  readonly combat: boolean;
  readonly cap: string;
  readonly faceMax: string;
  readonly places: number;
  readonly bare: Box;
  readonly bareFace: Box;
  readonly tray: Box | null;
  readonly neighborFace: Box | null;
  readonly host: Box | null;
  readonly hostFace: Box | null;
  readonly held: Box | null;
}

function present<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`the tray arm drew no ${what}`);
  return value;
}

describe('a battlefield row whose eighth place is holding an Equipment', () => {
  browserIt(
    'counts the tray as a place and draws its host the size of a bare neighbor',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'mtg-attached-place-'));
      const file = (eighth: Eighth, places: Places, phase: Phase): string =>
        join(directory, `${eighth}-${String(places)}-${phase}.html`);
      const phone = { left: join(directory, 'phone-left.html'), right: join(directory, 'phone-right.html') };
      for (const side of ['left', 'right'] as const) {
        await writeFile(phone[side], page('tray', 4, 'main', side), 'utf8');
      }
      for (const phase of PHASES) {
        for (const places of PLACE_COUNTS) {
          for (const eighth of ['bare', 'tray'] as const) {
            await writeFile(file(eighth, places, phase), page(eighth, places, phase), 'utf8');
          }
        }
      }
      let chrome: Awaited<ReturnType<typeof launchChrome>> | null = null;
      let bodyError: unknown;
      try {
        const launched = await launchChrome(join(directory, 'chrome'));
        chrome = launched;
        for (const places of PLACE_COUNTS) {
          const portrait = join(directory, `portrait-${String(places)}.html`);
          await writeFile(portrait, page('tray', places, 'main', 'portrait'), 'utf8');
          const reading = (await measurePage(
            launched.client,
            portrait,
            390,
            844,
            MEASURE,
            'portrait Aura',
            '.mtg-attach__held .mtg-card',
            true,
            { mobile: true, pointer: 'coarse' },
          )) as unknown as Reading;
          const detail = `portrait at ${String(places)} places: ${JSON.stringify(reading)}`;
          expect(reading.unboxed, detail).toBe(false);
          expect(reading.whole, detail).toEqual([true, true, true]);
          expect(reading.overlap, detail).toBeLessThanOrEqual(1);
          expect(present(reading.held, 'held slot').width, detail).toBeGreaterThanOrEqual(35);
          expect(reading.heldArtHeight, detail).toBeGreaterThan(12);
          expect(Math.max(...reading.titleLines), detail).toBeLessThan(2.2);
          expect(
            Math.abs(
              present(reading.hostFace, 'host face').width -
                present(reading.neighborFace, 'neighbor face').width,
            ),
            detail,
          ).toBeLessThanOrEqual(HOST_FACE_TOLERANCE_PX);
        }
        for (const [width, height, side] of [
          [844, 390, 'right'],
          [725, 331, 'right'],
          [725, 331, 'left'],
        ] as const) {
          const reading = (await measurePage(
            launched.client,
            phone[side],
            width,
            height,
            MEASURE,
            'phone attachment',
            '.mtg-attach__held .mtg-card',
            true,
            { mobile: true, pointer: 'coarse' },
          )) as unknown as Reading;
          const detail = `${String(width)}×${String(height)} ${JSON.stringify(reading)}`;
          expect(reading.edges.map(Math.abs), detail).toEqual([0, 0, 0, 0]);
          expect(reading.handGap, detail).toBeCloseTo(width === 725 && side === 'right' ? 59 : 0, 0);
          expect(reading.controlsStart, detail).toBe(width === 725 && side === 'left' ? 59 : 0);
          expect(reading.handBodyGap - reading.handGap, detail).toBeGreaterThanOrEqual(1);
          expect(reading.phaseLabel, detail).toBe('1st hit');
          expect(reading.titleWrap, detail).toEqual(['normal', 'nowrap', 'ellipsis']);
          expect(reading.unboxed, detail).toBe(false);
          expect(reading.whole, detail).toEqual([true, true, true]);
          expect(reading.overlap, detail).toBeLessThanOrEqual(1);
          expect(present(reading.held, 'held slot').width, detail).toBeGreaterThanOrEqual(35);
          expect(reading.heldArtHeight, detail).toBeGreaterThan(12);
          expect(
            Math.abs(
              present(reading.hostFace, 'host face').width -
                present(reading.neighborFace, 'neighbor face').width,
            ),
            detail,
          ).toBeLessThanOrEqual(HOST_FACE_TOLERANCE_PX);
        }
        for (const [phase, places, width, height] of PHASES.flatMap((phase) =>
          PLACE_COUNTS.flatMap((count) => VIEWPORTS.map(([w, h]) => [phase, count, w, h] as const)),
        )) {
          const read = async (eighth: Eighth): Promise<Reading> =>
            (await measurePage(
              launched.client,
              file(eighth, places, phase),
              width,
              height,
              MEASURE,
              `attached place ${eighth}`,
            )) as unknown as Reading;
          const bare = await read('bare');
          const tray = await read('tray');
          const at = `${phase}, ${String(places)} places at ${String(width)}x${String(height)}`;
          const detail = `${at} ${JSON.stringify({ bare, tray })}`;

          // Both arms draw the same number of places, which is what makes the
          // rest of these comparable at all.
          expect(bare.places, `bare places ${detail}`).toBe(places);
          expect(tray.places, `tray places ${detail}`).toBe(places);
          expect(tray.tray, `tray element ${detail}`).not.toBeNull();
          expect(tray.combat, `combat band ${detail}`).toBe(phase === 'combat');

          // The crowded ceilings are about how many places are on the row, and
          // a tray is one of them.
          expect(tray.cap, `hand cap ${detail}`).toBe(bare.cap);
          expect(tray.faceMax, `board ceiling ${detail}`).toBe(bare.faceMax);
          // The held card adds real width pressure, so the tray arm may choose
          // a smaller fit than the bare control. It may not take that pressure
          // out of the host below the battlefield legibility floor.
          const host = present(tray.host, 'host slot');
          const hostFace = present(tray.hostFace, 'host face');
          const held = present(tray.held, 'held slot');
          const trayBox = present(tray.tray, 'tray');
          // Face against face rather than face against slot box: a bare slot is
          // stated at `--board-face` wide and lets its card letterbox inside it
          // when the row's height share is the tighter bound, so its box is the
          // wrong subject on exactly the viewport this comparison is hardest on.
          expect(hostFace.width, `host face width ${detail}`).toBeGreaterThanOrEqual(FACE_FLOOR_PX);
          // And the host is drawn at its neighbors' size on its own row. The
          // bare arm is not the subject: the held card is real width on the row,
          // so the tray arm may draw every place a little smaller than it.
          const neighborFace = present(tray.neighborFace, 'neighbor face');
          expect(
            Math.abs(hostFace.width - neighborFace.width),
            `host against neighbor ${detail}`,
          ).toBeLessThanOrEqual(HOST_FACE_TOLERANCE_PX);
          expect(host.left, `host inside tray ${detail}`).toBeGreaterThanOrEqual(trayBox.left - 1);
          expect(held.right, `held inside tray ${detail}`).toBeLessThanOrEqual(trayBox.right + 1);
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
          `attached place Chrome run or cleanup failed: ${cleanupErrors.map((error) => error.message).join('; ')}`,
        );
      }
    },
    60_000,
  );
});
